/**
 * LogHorizon City — Cloudflare Pages Function: /api/top-spenders
 * CRUD & Leaderboard API untuk Hall of Fame Top Spender (GET/POST/PUT/DELETE).
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  accumulateTopSpenderDonation,
  calculateSpenderTier,
  createFinanceTransaction,
  ensureTables,
  getDefaultSiteData,
  getDonationHistoryFromDb,
  getJakartaMonthKey,
  getTopSpendersFromDb,
  incrementVehicleSoldInDb,
  normalizeTopSpender,
  recordAdminAuditLog,
  recordDonationHistory,
} from '../_db.js';

function addRanksAndMask(list, includePrivate = false, limit = 10) {
  const sorted = [...list].sort((a, b) => {
    const diff = Number(b.total_donasi || 0) - Number(a.total_donasi || 0);
    if (diff !== 0) return diff;
    const orderDiff = Number(a.sort_order || 0) - Number(b.sort_order || 0);
    if (orderDiff !== 0) return orderDiff;
    return Number(a.id || 0) - Number(b.id || 0);
  });

  const sliced = limit > 0 ? sorted.slice(0, limit) : sorted;
  return sliced.map((item, idx) => {
    const masked = !includePrivate && item.is_anonymous;
    return {
      ...item,
      rank: idx + 1,
      nama_ic: masked ? 'Anonymous Sultan' : item.nama_ic,
      discord_id: masked ? '' : item.discord_id || '',
      discord_username: masked ? 'Disamarkan' : item.discord_username,
      avatar: masked ? '' : item.avatar || '',
    };
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const periodeParam = url.searchParams.get('periode') || 'all';
  const limitParam = Number(url.searchParams.get('limit') || 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(50, limitParam) : 10;

  let isAdmin = false;
  if (request.headers.get('Cookie') || request.headers.get('Authorization')) {
    const auth = await verifyAdminRequestSession(request, env);
    isAdmin = auth.ok;
  }

  let allItems = [];
  let source = 'd1';

  if (env.DB) {
    try {
      allItems = await getTopSpendersFromDb(env.DB, null, { currentMonthOnly: true });
    } catch {
      source = 'fallback';
    }
  } else {
    source = 'fallback';
  }

  if (source === 'fallback') {
    const defaults = getDefaultSiteData();
    allItems = Array.isArray(defaults?.topSpenders)
      ? defaults.topSpenders.map((item) => normalizeTopSpender(item))
      : [];
  }

  const monthly = addRanksAndMask(
    allItems.filter((i) => i.periode !== 'all_time'),
    isAdmin,
    limit
  );
  const allTime = addRanksAndMask(
    allItems.filter((i) => i.periode === 'all_time'),
    isAdmin,
    limit
  );

  const items =
    periodeParam === 'monthly'
      ? monthly
      : periodeParam === 'all_time'
      ? allTime
      : [...monthly, ...allTime];

  return jsonResponse({
    success: true,
    source,
    periode: periodeParam,
    currentMonthKey: getJakartaMonthKey(),
    items,
    monthly,
    all_time: allTime,
  });
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  try {
    const auth = await verifyAdminRequestSession(request, env, { body });
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }

    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
    }

    const item = normalizeTopSpender(body);
    if (!item.nama_ic) {
      return jsonResponse({ success: false, message: 'nama_ic wajib diisi.' }, 400);
    }

    const saved = await accumulateTopSpenderDonation(env.DB, {
      ...item,
      amount: item.total_donasi,
      item_name: body?.vehicle_name || body?.item_name || 'Donasi Paket / Custom',
      badge_title: body?.badge_title || item.badge_title,
      auto_tier: body?.auto_tier !== false,
      sync_all_time: body?.sync_all_time !== false,
      mode: body?.mode === 'set' ? 'set' : 'add',
    });

    if (body?.increment_vehicle_slot && (body?.vehicle_id || body?.vehicle_name)) {
      try {
        await incrementVehicleSoldInDb(env.DB, {
          vehicle_id: body.vehicle_id,
          vehicle_name: body.vehicle_name,
        });
      } catch {}
    }

    if (item.total_donasi > 0 && body?.mode !== 'set') {
      try {
        await createFinanceTransaction(env.DB, {
          type: 'income',
          category: 'Donasi & VIP',
          title: `Donasi ${body?.vehicle_name || body?.item_name || 'Paket'} — ${item.nama_ic}`,
          amount: item.total_donasi,
          description: `Auto-catat dari Top Spender CMS (${item.periode === 'all_time' ? 'All-Time' : 'Bulanan'})`,
          status: 'approved',
          submitted_by_id: auth.payload?.discordId || 'system',
          submitted_by_name: auth.payload?.username || 'Admin Top Spender',
          approved_by_id: auth.payload?.discordId || 'system',
          approved_by_name: auth.payload?.username || 'Auto-ACC Top Spender',
          month_key: getJakartaMonthKey(),
        });
      } catch {}
    }

    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'TOP_SPENDER_ADD',
      target: item.nama_ic,
      summary: `Tambah/akumulasi Top Spender ${item.nama_ic} sebesar Rp ${Number(item.total_donasi || 0).toLocaleString('id-ID')} (${item.periode})`,
      source: 'manual',
    });

    const [allItems, donationHistory] = await Promise.all([
      getTopSpendersFromDb(env.DB, null, { currentMonthOnly: true }),
      getDonationHistoryFromDb(env.DB, { limit: 300 }),
    ]);
    return jsonResponse({
      success: true,
      message: saved.accumulated
        ? `Donasi berhasil diakumulasikan (Total: Rp ${Number(saved.total_donasi || 0).toLocaleString('id-ID')}, Tier: ${saved.badge_title}).`
        : 'Data Top Spender berhasil ditambahkan.',
      id: saved.id,
      currentMonthKey: getJakartaMonthKey(),
      monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
      all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
      donationHistory,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan data Top Spender.' }, 500);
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

  try {
    const auth = await verifyAdminRequestSession(request, env, { body });
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }

    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
    }

    await ensureTables(env.DB);
    const nowIso = new Date().toISOString();

    // Batch reorder support
    if (body?.action === 'reorder' && Array.isArray(body.orders)) {
      for (const entry of body.orders) {
        const id = Number(entry?.id);
        const sortOrder = Number(entry?.sort_order ?? 0);
        if (!Number.isFinite(id)) continue;
        await env.DB
          .prepare('UPDATE top_spenders SET sort_order = ?, updated_at = ? WHERE id = ?')
          .bind(sortOrder, nowIso, id)
          .run();
      }
      const allItems = await getTopSpendersFromDb(env.DB);
      return jsonResponse({
        success: true,
        message: 'Urutan Top Spender diperbarui.',
        monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
        all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
      });
    }

    const id = Number(body?.id);
    if (!Number.isFinite(id) || id <= 0) {
      return jsonResponse({ success: false, message: 'ID Top Spender tidak valid.' }, 400);
    }

    const existing = await env.DB
      .prepare('SELECT * FROM top_spenders WHERE id = ? LIMIT 1')
      .bind(id)
      .first();

    if (!existing) {
      return jsonResponse({ success: false, message: 'Data Top Spender tidak ditemukan.' }, 404);
    }

    const addAmount = Number(body?.add_amount || 0);
    if (Number.isFinite(addAmount) && addAmount > 0) {
      const nextTotal = (Number(existing.total_donasi) || 0) + Math.round(addAmount);
      const nextBadge = calculateSpenderTier(nextTotal);
      await env.DB
        .prepare('UPDATE top_spenders SET total_donasi = ?, badge_title = ?, updated_at = ? WHERE id = ?')
        .bind(nextTotal, nextBadge, nowIso, id)
        .run();

      if (existing.periode === 'monthly' && body?.sync_all_time !== false) {
        await accumulateTopSpenderDonation(env.DB, {
          nama_ic: existing.nama_ic,
          discord_id: existing.discord_id || '',
          discord_username: existing.discord_username || '',
          avatar: existing.avatar || '',
          item_name: body?.item_name || `Tambah Cepat (+Rp ${Math.round(addAmount).toLocaleString('id-ID')})`,
          amount: Math.round(addAmount),
          periode: 'all_time',
          auto_tier: true,
          sync_all_time: false,
          mode: 'add',
        });
      } else if (existing.periode === 'all_time') {
        await recordDonationHistory(env.DB, {
          discord_id: existing.discord_id || '',
          username: existing.discord_username || '',
          ic_name: existing.nama_ic,
          item_name: body?.item_name || `Tambah Cepat (+Rp ${Math.round(addAmount).toLocaleString('id-ID')})`,
          amount: Math.round(addAmount),
          month_key: getJakartaMonthKey(),
        });
      }

      try {
        await createFinanceTransaction(env.DB, {
          type: 'income',
          category: 'Donasi & VIP',
          title: `Donasi Tambahan — ${existing.nama_ic}`,
          amount: Math.round(addAmount),
          description: `Auto-catat dari Tambah Cepat Top Spender (${body?.item_name || 'Custom'})`,
          status: 'approved',
          submitted_by_id: auth.payload?.discordId || 'system',
          submitted_by_name: auth.payload?.username || 'Admin Top Spender',
          approved_by_id: auth.payload?.discordId || 'system',
          approved_by_name: auth.payload?.username || 'Auto-ACC Top Spender',
          month_key: getJakartaMonthKey(),
        });
      } catch {}

      await recordAdminAuditLog(env.DB, {
        actorDiscordId: auth.payload?.discordId,
        actorName: auth.payload?.username,
        actorRole: auth.payload?.role || 'Admin',
        actionType: 'TOP_SPENDER_QUICK_ADD',
        target: existing.nama_ic,
        summary: `Tambah cepat Top Spender ${existing.nama_ic} sebesar +Rp ${Math.round(addAmount).toLocaleString('id-ID')} (${existing.periode})`,
        source: 'manual',
      });

      const [allItems, donationHistory] = await Promise.all([
        getTopSpendersFromDb(env.DB, null, { currentMonthOnly: true }),
        getDonationHistoryFromDb(env.DB, { limit: 300 }),
      ]);
      return jsonResponse({
        success: true,
        message: `Donasi +Rp ${Math.round(addAmount).toLocaleString('id-ID')} diakumulasikan (Tier: ${nextBadge}).`,
        currentMonthKey: getJakartaMonthKey(),
        monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
        all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
        donationHistory,
      });
    }

    const merged = normalizeTopSpender({
      ...existing,
      ...body,
      id,
    });
    if (body?.auto_tier === true || body?.badge_title === '__auto__') {
      merged.badge_title = calculateSpenderTier(merged.total_donasi);
    }

    await env.DB
      .prepare(
        `UPDATE top_spenders
         SET nama_ic = ?, discord_id = ?, discord_username = ?, total_donasi = ?, badge_title = ?, periode = ?, month_key = ?, is_anonymous = ?, avatar = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        merged.nama_ic,
        merged.discord_id,
        merged.discord_username,
        merged.total_donasi,
        merged.badge_title,
        merged.periode,
        merged.month_key,
        merged.is_anonymous ? 1 : 0,
        merged.avatar,
        merged.sort_order,
        nowIso,
        id
      )
      .run();

    if (body?.increment_vehicle_slot && (body?.vehicle_id || body?.vehicle_name)) {
      try {
        await incrementVehicleSoldInDb(env.DB, {
          vehicle_id: body.vehicle_id,
          vehicle_name: body.vehicle_name,
        });
      } catch {}
    }

    if (merged.total_donasi > 0 && body?.mode !== 'set' && Number(merged.total_donasi) !== Number(existing.total_donasi)) {
      const diff = Math.max(0, Number(merged.total_donasi) - Number(existing.total_donasi));
      if (diff > 0) {
        try {
          await createFinanceTransaction(env.DB, {
            type: 'income',
            category: 'Donasi & VIP',
            title: `Donasi ${body?.vehicle_name || body?.item_name || 'Paket'} — ${merged.nama_ic}`,
            amount: diff,
            description: `Auto-catat dari Top Spender CMS (${merged.periode === 'all_time' ? 'All-Time' : 'Bulanan'})`,
            status: 'approved',
            submitted_by_id: auth.payload?.discordId || 'system',
            submitted_by_name: auth.payload?.username || 'Admin Top Spender',
            approved_by_id: auth.payload?.discordId || 'system',
            approved_by_name: auth.payload?.username || 'Auto-ACC Top Spender',
            month_key: getJakartaMonthKey(),
          });
        } catch {}
      }
    }

    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'TOP_SPENDER_UPDATE',
      target: merged.nama_ic,
      summary: `Edit Top Spender ${merged.nama_ic} (Rp ${Number(merged.total_donasi || 0).toLocaleString('id-ID')})`,
      source: 'manual',
    });

    const allItems = await getTopSpendersFromDb(env.DB, null, { currentMonthOnly: true });
    return jsonResponse({
      success: true,
      message: 'Data Top Spender berhasil diperbarui.',
      currentMonthKey: getJakartaMonthKey(),
      monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
      all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memperbarui data Top Spender.' }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  const url = new URL(request.url);
  let body = null;
  try {
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json();
    }
  } catch {
    body = null;
  }

  try {
    const auth = await verifyAdminRequestSession(request, env, { body });
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }

    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
    }

    const id = Number(url.searchParams.get('id') || body?.id);
    if (!Number.isFinite(id) || id <= 0) {
      return jsonResponse({ success: false, message: 'Parameter id wajib diisi untuk menghapus.' }, 400);
    }

    await ensureTables(env.DB);
    await env.DB.prepare('DELETE FROM top_spenders WHERE id = ?').bind(id).run();
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'TOP_SPENDER_DELETE',
      target: `spender:#${id}`,
      summary: `Menghapus entri Top Spender #${id}`,
      source: 'manual',
    });

    const allItems = await getTopSpendersFromDb(env.DB);
    return jsonResponse({
      success: true,
      message: 'Data Top Spender berhasil dihapus.',
      monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
      all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus data Top Spender.' }, 500);
  }
}
