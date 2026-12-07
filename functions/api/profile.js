/**
 * LogHorizon City — Cloudflare Pages Function: /api/profile
 * Pengaturan Profil & Akun Warga (hanya dapat dibaca & diubah oleh pemilik discord_id pada cookie sesi).
 */

import {
  extractTokenFromRequest,
  isAllowedOriginRequest,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';
import {
  calculateSpenderTier,
  getDonationHistoryFromDb,
  getDonationOrdersFromDb,
  getJakartaMonthKey,
  getRegisteredUserById,
  getTopSpendersFromDb,
  updateRegisteredUserProfile,
  upsertRegisteredUser,
} from '../_db.js';

export async function onRequestGet({ request, env }) {
  const token = extractTokenFromRequest(request);
  const payload = await verifyTokenPayload(token, env);
  if (!payload || payload.authType !== 'discord') {
    return jsonResponse({ success: false, authenticated: false, message: 'Silakan Login Discord terlebih dahulu.' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  let profile = await getRegisteredUserById(env.DB, payload.discordId);
  if (!profile) {
    await upsertRegisteredUser(env.DB, {
      discordId: payload.discordId,
      username: payload.username,
      globalName: payload.username,
      avatarUrl: payload.avatarUrl || '',
    });
    profile = await getRegisteredUserById(env.DB, payload.discordId);
  }

  const [allSpenders, orders, history] = await Promise.all([
    getTopSpendersFromDb(env.DB, null, { currentMonthOnly: true }),
    getDonationOrdersFromDb(env.DB, { discordId: payload.discordId, limit: 30 }),
    getDonationHistoryFromDb(env.DB, { discordId: payload.discordId, limit: 50 }),
  ]);

  const currentMonth = getJakartaMonthKey();
  const matchUser = (s) =>
    (s.discord_id && String(s.discord_id) === String(payload.discordId)) ||
    (profile?.username &&
      String(s.discord_username || '').replace(/^@/, '').toLowerCase() === String(profile.username).toLowerCase());

  const monthlyRow = allSpenders.find((s) => s.periode === 'monthly' && s.month_key === currentMonth && matchUser(s));
  const allTimeRow = allSpenders.find((s) => s.periode === 'all_time' && matchUser(s));
  const monthlyTotal = Number(monthlyRow?.total_donasi || 0);
  const allTimeTotal = Math.max(Number(allTimeRow?.total_donasi || 0), Number(profile?.total_donated || 0), monthlyTotal);

  return jsonResponse({
    success: true,
    authenticated: true,
    profile,
    summary: {
      monthlyTotal,
      allTimeTotal,
      currentMonthKey: currentMonth,
      currentTier: allTimeTotal > 0 ? calculateSpenderTier(allTimeTotal) : 'Warga Reguler',
    },
    orders,
    history,
  });
}

export async function onRequestPut({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  const token = extractTokenFromRequest(request);
  const payload = await verifyTokenPayload(token, env);
  if (!payload || payload.authType !== 'discord') {
    return jsonResponse({ success: false, message: 'Sesi Discord tidak valid atau sudah berakhir.' }, 401);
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

  const ucpName = String(body?.ucp_name ?? '').trim();
  const icName = String(body?.ic_name ?? '').trim();
  const platform = body?.platform === 'Android' ? 'Android' : 'PC';
  const bio = String(body?.bio ?? '').trim().slice(0, 120);

  if (ucpName && !/^[a-zA-Z0-9_.-]{3,32}$/.test(ucpName)) {
    return jsonResponse({ success: false, message: 'Username UCP harus 3–32 karakter (huruf, angka, _, ., -).' }, 400);
  }
  if (icName && !/^[A-Za-z]+_[A-Za-z]+$/.test(icName)) {
    return jsonResponse({ success: false, message: 'Nama Karakter (IC) harus berformat Firstname_Lastname (contoh: Budi_Santoso).' }, 400);
  }

  let existing = await getRegisteredUserById(env.DB, payload.discordId);
  if (!existing) {
    await upsertRegisteredUser(env.DB, {
      discordId: payload.discordId,
      username: payload.username,
      globalName: payload.username,
      avatarUrl: payload.avatarUrl || '',
    });
  }

  const updated = await updateRegisteredUserProfile(env.DB, payload.discordId, {
    ucp_name: ucpName,
    ic_name: icName,
    platform,
    bio,
    ...(typeof body?.is_anonymous_spender === 'boolean' ? { is_anonymous_spender: body.is_anonymous_spender } : {}),
    ...(typeof body?.notify_popup === 'boolean' ? { notify_popup: body.notify_popup } : {}),
    ...(typeof body?.notify_sound === 'boolean' ? { notify_sound: body.notify_sound } : {}),
  });

  return jsonResponse({
    success: true,
    message: 'Profil & pengaturan akun berhasil disimpan!',
    profile: updated,
  });
}
