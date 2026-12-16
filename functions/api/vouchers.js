/**
 * LogHorizon City — Cloudflare Pages Function: /api/vouchers
 * Validasi Kode Voucher / Referral Streamer (GET publik) & CRUD Admin (GET scope=admin, POST, PUT, DELETE).
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  deleteVoucher,
  getVouchersWithStatsFromDb,
  recordAdminAuditLog,
  upsertVoucher,
  validateVoucherCode,
} from '../_db.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope') || '';

    if (scope === 'admin') {
      const auth = await verifyAdminRequestSession(request, env);
      if (!auth.ok) {
        return jsonResponse({ success: false, message: auth.message }, auth.status);
      }
      const vouchers = await getVouchersWithStatsFromDb(env.DB);
      return jsonResponse({ success: true, vouchers });
    }

    const code = String(url.searchParams.get('code') || '').trim();
    const price = Number(url.searchParams.get('price') || 0);
    if (!code) {
      return jsonResponse({ success: false, valid: false, message: 'Masukkan kode voucher terlebih dahulu.' }, 400);
    }

    const result = await validateVoucherCode(env.DB, code, price);
    return jsonResponse({
      success: result.valid,
      ...result,
    }, result.valid ? 200 : 400);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memproses permintaan voucher.' }, 500);
  }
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

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const voucher = await upsertVoucher(env.DB, body);
    const vouchers = await getVouchersWithStatsFromDb(env.DB);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'VOUCHER_UPSERT',
      target: voucher.code,
      summary: `Menyimpan kode voucher ${voucher.code} (${voucher.discount_type === 'fixed' ? `Rp ${voucher.discount_value.toLocaleString('id-ID')}` : `${voucher.discount_value}%`}${voucher.streamer_name ? ` • Streamer: ${voucher.streamer_name}` : ''})`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: `Kode voucher ${voucher.code} berhasil disimpan.`,
      voucher,
      vouchers,
    }, 201);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan kode voucher.' }, 400);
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
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const voucher = await upsertVoucher(env.DB, body);
    const vouchers = await getVouchersWithStatsFromDb(env.DB);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'VOUCHER_UPDATE',
      target: voucher.code,
      summary: `Memperbarui voucher ${voucher.code} (${voucher.is_active ? 'Aktif' : 'Nonaktif'})`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: `Voucher ${voucher.code} diperbarui.`,
      voucher,
      vouchers,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memperbarui voucher.' }, 400);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  let body = null;
  try {
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json();
    }
  } catch {}

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id') || body?.id);
  try {
    await deleteVoucher(env.DB, id);
    const vouchers = await getVouchersWithStatsFromDb(env.DB);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'VOUCHER_DELETE',
      target: `voucher:#${id}`,
      summary: `Menghapus kode voucher #${id}`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: 'Kode voucher dihapus.',
      vouchers,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus voucher.' }, 400);
  }
}
