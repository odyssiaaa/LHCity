/**
 * LogHorizon City — Cloudflare Pages Function: /api/orders
 * Pencatatan order donasi kendaraan dari warga (POST) & 1-Click Konfirmasi Admin (GET/PUT).
 */

import {
  extractTokenFromRequest,
  isAllowedOriginRequest,
  isCitizenSessionPayload,
  jsonResponse,
  verifyAdminRequestSession,
  verifyTokenPayload,
} from '../_auth.js';
import {
  approveDonationOrder,
  createDonationOrder,
  ensureTables,
  getDefaultSiteData,
  getDonationHistoryFromDb,
  getDonationOrdersFromDb,
  getJakartaMonthKey,
  getSiteDataFromDb,
  getTopSpendersFromDb,
  getVouchersWithStatsFromDb,
  incrementVoucherUsage,
  recordAdminAuditLog,
  resolveVehicleEffectivePricing,
  validateVoucherCode,
} from '../_db.js';

export async function onRequestGet({ request, env }) {
  try {
    const auth = await verifyAdminRequestSession(request, env);
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }
    const orders = await getDonationOrdersFromDb(env.DB, { limit: 100 });
    return jsonResponse({ success: true, orders });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat daftar order donasi.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!isCitizenSessionPayload(payload)) {
      return jsonResponse({ success: false, message: 'Silakan login terlebih dahulu untuk membuat order.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
    }

    const ucpName = String(body?.ucp_name || '').trim();
    const icName = String(body?.ic_name || '').trim();
    const vehicleId = String(body?.vehicle_id || body?.item_id || '').trim();
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(ucpName) || !/^[A-Za-z]+_[A-Za-z]+$/.test(icName)) {
      return jsonResponse({ success: false, message: 'Nama UCP dan Nama Karakter (Firstname_Lastname) wajib valid.' }, 400);
    }

    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const vehicles = Array.isArray(siteData?.vehicles) ? siteData.vehicles : [];
    const vehicle =
      (vehicleId === 'custom-property'
        ? { id: 'custom-property', name: 'Rumah & Properti Custom', modelId: 0, category: 'Properti Eksklusif', price: 0 }
        : null) ||
      vehicles.find((v) => String(v.id || '') === vehicleId) ||
      vehicles.find((v) => Number(v.modelId) === Number(body?.model_id));

    if (!vehicle) {
      return jsonResponse({ success: false, message: 'Kendaraan tidak ditemukan di katalog.' }, 404);
    }

    const pricing = resolveVehicleEffectivePricing(vehicle);
    let finalPrice = pricing.effectivePrice;
    let appliedVoucher = null;
    let voucherDiscount = 0;

    const rawVoucher = String(body?.promo_code || body?.voucher_code || '').trim();
    if (rawVoucher) {
      const vCheck = await validateVoucherCode(env.DB, rawVoucher, pricing.effectivePrice);
      if (!vCheck.valid) {
        return jsonResponse({ success: false, message: vCheck.message }, 400);
      }
      appliedVoucher = vCheck.voucher;
      voucherDiscount = Number(vCheck.discountAmount || 0);
      finalPrice = Number(vCheck.finalPrice ?? pricing.effectivePrice);
    }

    const orderId = await createDonationOrder(env.DB, {
      discord_id: payload.discordId,
      discord_username: payload.username,
      ucp_name: ucpName,
      ic_name: icName,
      item_type: vehicle.id === 'custom-property' || vehicle.category === 'Rumah / Properti' ? 'property' : 'vehicle',
      item_id: vehicle.id,
      item_name: vehicle.name,
      vehicle_id: vehicle.id,
      vehicle_name: vehicle.name,
      model_id: vehicle.modelId,
      base_price: pricing.effectivePrice,
      final_price: finalPrice,
      price: finalPrice,
      promo_code: appliedVoucher?.code || '',
      voucher_code: appliedVoucher?.code || '',
      streamer_name: appliedVoucher?.streamer_name || '',
      discount_amount: voucherDiscount,
    });

    if (appliedVoucher?.code) {
      try { await incrementVoucherUsage(env.DB, appliedVoucher.code); } catch {}
    }

    return jsonResponse({
      success: true,
      message: 'Order dicatat ke antrian konfirmasi admin.',
      orderId,
      pricing: {
        ...pricing,
        voucherCode: appliedVoucher?.code || '',
        voucherType: appliedVoucher?.promo_type || 'promo',
        voucherStreamer: appliedVoucher?.streamer_name || '',
        voucherBonusItem: appliedVoucher?.bonus_item || '',
        voucherDiscount,
        finalPrice,
      },
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal mencatat order donasi.' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const id = Number(body?.id);
  const action = body?.action === 'reject' ? 'reject' : 'approve';
  if (!Number.isFinite(id) || id <= 0) {
    return jsonResponse({ success: false, message: 'ID Order tidak valid.' }, 400);
  }

  try {
    await ensureTables(env.DB);
    if (action === 'reject') {
      await env.DB
        .prepare("UPDATE donation_orders SET status = 'rejected', updated_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), id)
        .run();
    } else {
      await approveDonationOrder(env.DB, id, {
        discordId: auth.payload?.discordId || '',
        name: auth.payload?.username || 'Admin',
      });
    }

    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: action === 'reject' ? 'ORDER_REJECT' : 'ORDER_APPROVE',
      target: `order:#${id}`,
      summary: `${action === 'reject' ? 'Menolak' : 'Mengonfirmasi (ACC)'} order donasi #${id}`,
      source: 'manual',
    });

    const [orders, allSpenders, siteData, donationHistory, promos] = await Promise.all([
      getDonationOrdersFromDb(env.DB, { limit: 100 }),
      getTopSpendersFromDb(env.DB, null, { currentMonthOnly: true }),
      getSiteDataFromDb(env.DB, { includeAdminData: false }),
      getDonationHistoryFromDb(env.DB, { limit: 300 }),
      getVouchersWithStatsFromDb(env.DB),
    ]);

    return jsonResponse({
      success: true,
      message: action === 'reject' ? 'Order ditolak.' : 'Donasi dikonfirmasi! Top Spender, Tier, dan Slot Kendaraan otomatis diperbarui.',
      orders,
      currentMonthKey: getJakartaMonthKey(),
      monthly: allSpenders.filter((i) => i.periode !== 'all_time'),
      all_time: allSpenders.filter((i) => i.periode === 'all_time'),
      vehicles: siteData?.vehicles || [],
      donationHistory,
      promos,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memproses order.' }, 400);
  }
}
