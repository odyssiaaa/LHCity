/**
 * LogHorizon City — Cloudflare Pages Function: /api/promo/validate
 * Validasi real-time kode promo & referral streamer terhadap Cloudflare D1.
 */

import { jsonResponse } from '../../_auth.js';
import { validateVoucherCode } from '../../_db.js';

async function runPromoValidation(env, rawCode, rawPrice) {
  if (!env.DB) {
    return jsonResponse({ success: false, valid: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }
  const code = String(rawCode || '').trim();
  const price = Math.max(0, Number(rawPrice) || 0);
  if (!code) {
    return jsonResponse({ success: false, valid: false, message: 'Masukkan kode promo atau referral terlebih dahulu.' }, 400);
  }

  try {
    const result = await validateVoucherCode(env.DB, code, price);
    return jsonResponse({
      success: Boolean(result.valid),
      ...result,
      promo: result.voucher || null,
    }, result.valid ? 200 : 400);
  } catch (err) {
    return jsonResponse({ success: false, valid: false, message: err?.message || 'Gagal memvalidasi kode promo.' }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  return runPromoValidation(env, url.searchParams.get('code'), url.searchParams.get('price'));
}

export async function onRequestPost({ request, env }) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, valid: false, message: 'Payload JSON tidak valid.' }, 400);
  }
  return runPromoValidation(env, body?.code, body?.price);
}
