/**
 * LogHorizon City — Cloudflare Pages Function: /api/profile
 * Pengaturan Profil & Akun Warga (hanya dapat dibaca & diubah oleh pemilik discord_id pada cookie sesi).
 */

import {
  extractTokenFromRequest,
  isAllowedOriginRequest,
  isCitizenSessionPayload,
  isDiscordAdmin,
  isDiscordStaff,
  isFounderDiscordId,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';
import {
  calculateSpenderTier,
  getBugReportsFromDb,
  getDefaultSiteData,
  getDonationHistoryFromDb,
  getDonationOrdersFromDb,
  getJakartaMonthKey,
  getRegisteredUserById,
  getTopSpendersFromDb,
  getUserSessionVersion,
  updateRegisteredUserProfile,
  upsertDiscordUser,
  upsertRegisteredUser,
} from '../_db.js';

const BANNER_PRESETS = new Set(['obsidian', 'indigo-slate', 'midnight-steel', 'amber-noir']);

function computeUnlockedFrames({ allTimeTotal = 0, isFounder = false, isStaff = false } = {}) {
  const frames = ['default', 'indigo'];
  if (allTimeTotal >= 60000) frames.push('silver');
  if (allTimeTotal >= 125000) frames.push('bronze');
  if (allTimeTotal >= 500000) frames.push('sultan');
  if (isFounder || isStaff) frames.push('founder');
  return frames;
}

async function resolveRoleAndSummary(db, payload, env, profile) {
  const isDiscord = payload.authType === 'discord';
  const [allSpenders, orders, history, isStaff, isAdmin] = await Promise.all([
    getTopSpendersFromDb(db, null, { currentMonthOnly: true }),
    getDonationOrdersFromDb(db, { discordId: payload.discordId, limit: 30 }),
    getDonationHistoryFromDb(db, { discordId: payload.discordId, limit: 50 }),
    isDiscord ? isDiscordStaff(payload.discordId, env) : Promise.resolve(false),
    isDiscord ? isDiscordAdmin(payload.discordId, env) : Promise.resolve(false),
  ]);
  const isFounder = isDiscord && isFounderDiscordId(payload.discordId, env);

  const currentMonth = getJakartaMonthKey();
  const matchUser = (s) =>
    (s.discord_id && String(s.discord_id) === String(payload.discordId)) ||
    (profile?.username &&
      String(s.discord_username || '').replace(/^@/, '').toLowerCase() === String(profile.username).toLowerCase());

  const monthlyRow = allSpenders.find((s) => s.periode === 'monthly' && s.month_key === currentMonth && matchUser(s));
  const allTimeRow = allSpenders.find((s) => s.periode === 'all_time' && matchUser(s));
  const monthlyTotal = Number(monthlyRow?.total_donasi || 0);
  const allTimeTotal = Math.max(Number(allTimeRow?.total_donasi || 0), Number(profile?.total_donated || 0), monthlyTotal);

  const roleBadgeLabel = isFounder
    ? 'Founder'
    : isStaff
      ? 'Staff Kota'
      : isAdmin
        ? 'Administrator'
        : 'WARGA KOTA LHRP';

  return {
    summary: {
      monthlyTotal,
      allTimeTotal,
      currentMonthKey: currentMonth,
      currentTier: allTimeTotal > 0 ? calculateSpenderTier(allTimeTotal) : 'Warga Reguler',
    },
    roleInfo: { isFounder, isAdmin: Boolean(isFounder || isStaff || isAdmin), isStaff, roleBadgeLabel },
    unlockedFrames: computeUnlockedFrames({ allTimeTotal, isFounder, isStaff }),
    orders,
    history,
  };
}

async function getOfficialFactionNames(db) {
  const fallback = (getDefaultSiteData().factions || []).map((f) => String(f?.name || '').trim()).filter(Boolean);
  if (!db) return fallback;
  try {
    const row = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data').first();
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed.factions) && parsed.factions.length > 0) {
        return parsed.factions.map((f) => String(f?.name || '').trim()).filter(Boolean);
      }
    }
  } catch {}
  return fallback;
}

export async function onRequestGet({ request, env }) {
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!isCitizenSessionPayload(payload)) {
      return jsonResponse({ success: false, authenticated: false, message: 'Silakan login terlebih dahulu.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    const dbSv = await getUserSessionVersion(env.DB, payload.discordId);
    if ((Number(payload.sv) || 1) < dbSv) {
      return jsonResponse({ success: false, authenticated: false, revoked: true, message: 'Sesi Anda telah dicabut dari perangkat lain.' }, 401);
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

    const url = new URL(request.url);
    const includes = String(url.searchParams.get('include') || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    const includeTickets = includes.includes('tickets') || includes.includes('all');

    const [{ summary, roleInfo, unlockedFrames, orders, history }, factions, tickets] = await Promise.all([
      resolveRoleAndSummary(env.DB, payload, env, profile),
      getOfficialFactionNames(env.DB),
      includeTickets
        ? getBugReportsFromDb(env.DB, { discordId: payload.discordId, limit: 50, includeReplies: true })
        : Promise.resolve(undefined),
    ]);

    const responseBody = {
      success: true,
      authenticated: true,
      profile,
      summary,
      roleInfo,
      unlockedFrames,
      orders,
      history,
      factions,
    };
    if (includeTickets) {
      responseBody.tickets = Array.isArray(tickets) ? tickets : [];
    }

    return jsonResponse(responseBody);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat profil warga.' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!isCitizenSessionPayload(payload)) {
      return jsonResponse({ success: false, message: 'Sesi login tidak valid atau sudah berakhir.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    const dbSv = await getUserSessionVersion(env.DB, payload.discordId);
    if ((Number(payload.sv) || 1) < dbSv) {
      return jsonResponse({ success: false, authenticated: false, revoked: true, message: 'Sesi Anda telah dicabut.' }, 401);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
    }

    const ucpName = String(body?.ucp_name ?? '').trim();
    const icName = String(body?.ic_name ?? '').trim();
    const factionName = String(body?.faction_name ?? '').trim().slice(0, 60);
    const platform = (body?.platform || body?.device) === 'Android' ? 'Android' : 'PC';
    const bio = String(body?.bio ?? '').trim().slice(0, 120);
    const rawBanner = String(body?.banner_preset ?? 'obsidian').trim();
    const bannerPreset = BANNER_PRESETS.has(rawBanner) ? rawBanner : 'obsidian';
    const rawAvatar = body?.custom_avatar_url !== undefined ? String(body.custom_avatar_url || '').trim() : undefined;

    if (ucpName && !/^[a-zA-Z0-9_.-]{3,32}$/.test(ucpName)) {
      return jsonResponse({ success: false, message: 'Username UCP harus 3–32 karakter (huruf, angka, _, ., -).' }, 400);
    }
    if (icName && !/^[A-Za-z]+_[A-Za-z]+$/.test(icName)) {
      return jsonResponse({ success: false, message: 'Nama Karakter (IC) harus berformat Firstname_Lastname (contoh: Budi_Santoso).' }, 400);
    }
    if (rawAvatar !== undefined && rawAvatar !== '') {
      const isMediaPath = /^\/api\/media\?id=img_[A-Za-z0-9_-]{6,40}$/.test(rawAvatar);
      const isDataImg = rawAvatar.length <= 220000 && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(rawAvatar);
      let isHttpsImg = false;
      if (!isMediaPath && !isDataImg) {
        try {
          const u = new URL(rawAvatar);
          isHttpsImg = u.protocol === 'https:' && !u.username && !u.password && rawAvatar.length <= 400;
        } catch {}
      }
      if (!isMediaPath && !isDataImg && !isHttpsImg) {
        return jsonResponse({ success: false, message: 'Format atau ukuran foto profil tidak valid (wajib HTTPS, upload media, atau WebP/PNG/JPEG terkompresi).' }, 400);
      }
    }

    let existing = await getRegisteredUserById(env.DB, payload.discordId);
    if (!existing) {
      await upsertRegisteredUser(env.DB, {
        discordId: payload.discordId,
        username: payload.username,
        globalName: payload.username,
        avatarUrl: payload.avatarUrl || '',
      });
      existing = await getRegisteredUserById(env.DB, payload.discordId);
    }

    const { unlockedFrames } = await resolveRoleAndSummary(env.DB, payload, env, existing);
    const requestedFrame = String(body?.avatar_frame ?? existing?.avatar_frame ?? 'default').trim();
    const avatarFrame = unlockedFrames.includes(requestedFrame) ? requestedFrame : 'default';
    const isAnonInput = typeof body?.is_anonymous_spender === 'boolean'
      ? body.is_anonymous_spender
      : typeof body?.is_anonymous_sultan === 'boolean'
        ? body.is_anonymous_sultan
        : undefined;

    const updated = await updateRegisteredUserProfile(env.DB, payload.discordId, {
      ucp_name: ucpName,
      ic_name: icName,
      faction_name: factionName,
      platform,
      bio,
      banner_preset: bannerPreset,
      avatar_frame: avatarFrame,
      ...(rawAvatar !== undefined ? { custom_avatar_url: rawAvatar } : {}),
      ...(isAnonInput !== undefined ? { is_anonymous_spender: isAnonInput } : {}),
      ...(typeof body?.show_online_status === 'boolean' ? { show_online_status: body.show_online_status } : {}),
      ...(typeof body?.notify_popup === 'boolean' ? { notify_popup: body.notify_popup } : {}),
      ...(typeof body?.notify_sound === 'boolean' ? { notify_sound: body.notify_sound } : {}),
      ...(typeof body?.compact_mobile_ui === 'boolean' ? { compact_mobile_ui: body.compact_mobile_ui } : {}),
    });

    return jsonResponse({
      success: true,
      message: 'Profil & pengaturan akun berhasil disimpan!',
      profile: updated,
      unlockedFrames,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan profil.' }, 500);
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
      return jsonResponse({ success: false, message: 'Sesi login tidak valid atau sudah berakhir.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    const dbSv = await getUserSessionVersion(env.DB, payload.discordId);
    if ((Number(payload.sv) || 1) < dbSv) {
      return jsonResponse({ success: false, authenticated: false, revoked: true, message: 'Sesi Anda telah dicabut.' }, 401);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
    }

    if (body?.action !== 'sync_role') {
      return jsonResponse({ success: false, message: 'Aksi tidak didukung.' }, 400);
    }

    if (payload.authType === 'discord') {
      await upsertRegisteredUser(env.DB, {
        discordId: payload.discordId,
        username: payload.username,
        globalName: payload.username,
        avatarUrl: payload.avatarUrl || '',
      });
    }
    const profile = await getRegisteredUserById(env.DB, payload.discordId);
    const { roleInfo, unlockedFrames } = await resolveRoleAndSummary(env.DB, payload, env, profile);

    if (payload.authType === 'discord') {
      await upsertDiscordUser(env.DB, {
        id: payload.discordId,
        username: payload.username,
        avatar: payload.avatarUrl || '',
        role: roleInfo.isFounder ? 'founder' : roleInfo.isAdmin ? 'admin' : 'member',
      });
    }

    return jsonResponse({
      success: true,
      syncedAt: new Date().toISOString(),
      roleInfo,
      unlockedFrames,
      message: `Status role berhasil disinkronkan: ${roleInfo.roleBadgeLabel}`,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyinkronkan role.' }, 500);
  }
}
