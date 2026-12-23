/**
 * LogHorizon City — Multi-device active session listing & revocation endpoint.
 */
import {
  SESSION_TTL_MS,
  buildAdminCookieHeader,
  extractTokenFromRequest,
  isAllowedOriginRequest,
  isCitizenSessionPayload,
  isDiscordAdmin,
  isFounderDiscordId,
  jsonResponse,
  signToken,
  verifyTokenPayload,
} from '../../_auth.js';
import {
  getUserSessionVersion,
  getUserSessionsFromDb,
  maskIpHint,
  revokeOtherUserSessions,
  upsertUserSession,
} from '../../_db.js';

export async function onRequestGet({ request, env }) {
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!isCitizenSessionPayload(payload)) {
      return jsonResponse({ success: false, authenticated: false, message: 'Silakan login terlebih dahulu.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: true, sessions: [] });
    }

    const dbSv = await getUserSessionVersion(env.DB, payload.discordId);
    const tokenSv = Number(payload.sv) || 1;
    if (tokenSv < dbSv) {
      return jsonResponse({ success: false, authenticated: false, revoked: true, message: 'Sesi Anda telah dicabut dari perangkat lain.' }, 401);
    }

    const currentSid = String(payload.sid || '');
    let sessions = await getUserSessionsFromDb(env.DB, payload.discordId);
    if (currentSid && !sessions.some((s) => s.session_id === currentSid)) {
      await upsertUserSession(env.DB, {
        sessionId: currentSid,
        discordId: payload.discordId,
        userAgent: request.headers.get('User-Agent') || '',
        ipHint: maskIpHint(request.headers.get('CF-Connecting-IP') || ''),
      });
      sessions = await getUserSessionsFromDb(env.DB, payload.discordId);
    }

    return jsonResponse({
      success: true,
      sessions: sessions.map((s) => ({
        session_id: s.session_id,
        device_label: s.device_label || 'Perangkat Web',
        browser_label: s.browser_label || 'Browser',
        ip_hint: s.ip_hint || '-',
        created_at: s.created_at || '',
        last_active_at: s.last_active_at || '',
        isCurrent: Boolean(currentSid && s.session_id === currentSid),
      })),
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat daftar sesi.' }, 500);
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
      return jsonResponse({ success: false, authenticated: false, message: 'Sesi tidak valid atau sudah berakhir.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    const dbSv = await getUserSessionVersion(env.DB, payload.discordId);
    const tokenSv = Number(payload.sv) || 1;
    if (tokenSv < dbSv) {
      return jsonResponse({ success: false, authenticated: false, revoked: true, message: 'Sesi Anda sudah dicabut.' }, 401);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
    }

    if (body?.action !== 'revoke_others') {
      return jsonResponse({ success: false, message: 'Aksi tidak dikenal.' }, 400);
    }

    const currentSid = String(payload.sid || crypto.randomUUID());
    await upsertUserSession(env.DB, {
      sessionId: currentSid,
      discordId: payload.discordId,
      userAgent: request.headers.get('User-Agent') || '',
      ipHint: maskIpHint(request.headers.get('CF-Connecting-IP') || ''),
    });

    const nextSv = await revokeOtherUserSessions(env.DB, payload.discordId, currentSid);
    const isDiscord = payload.authType === 'discord';
    const isFounder = isDiscord && isFounderDiscordId(payload.discordId, env);
    const isAdmin = isFounder || (isDiscord && await isDiscordAdmin(payload.discordId, env));
    const now = Date.now();
    const freshToken = await signToken({
      username: payload.username,
      discordId: payload.discordId,
      avatarUrl: payload.avatarUrl || '',
      authType: payload.authType,
      role: isFounder ? 'founder' : isAdmin ? 'admin' : 'user',
      sid: currentSid,
      sv: nextSv,
      iat: now,
      exp: now + SESSION_TTL_MS,
    }, env);

    const sessions = await getUserSessionsFromDb(env.DB, payload.discordId);
    return jsonResponse(
      {
        success: true,
        revokedOthers: true,
        message: 'Semua sesi di perangkat lain berhasil dikeluarkan.',
        sessions: sessions.map((s) => ({
          session_id: s.session_id,
          device_label: s.device_label || 'Perangkat Web',
          browser_label: s.browser_label || 'Browser',
          ip_hint: s.ip_hint || '-',
          created_at: s.created_at || '',
          last_active_at: s.last_active_at || '',
          isCurrent: s.session_id === currentSid,
        })),
      },
      200,
      { 'Set-Cookie': buildAdminCookieHeader(freshToken, request.url) }
    );
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal mencabut sesi perangkat lain.' }, 500);
  }
}
