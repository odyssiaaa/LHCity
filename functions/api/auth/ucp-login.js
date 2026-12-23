/**
 * LogHorizon City — Cloudflare Pages Function: POST /api/auth/ucp-login
 * Jalur masuk / daftar instan warga menggunakan Username UCP & PIN/Password (ringan SHA-256 Web Crypto).
 * Keamanan ketat: akun UCP SELALU ber-role 'user' (tidak pernah bisa mengakses panel Admin/Staff/Owner/LHNews).
 */

import {
  SESSION_TTL_MS,
  buildAdminCookieHeader,
  isAllowedOriginRequest,
  jsonResponse,
  sha256Hex,
  signToken,
} from '../../_auth.js';
import { ensureTables, maskIpHint, parseDeviceFromUserAgent } from '../../_db.js';

const DEFAULT_UCP_AVATAR = '/assets/Logo%20LHC.png';

function randomSaltHex(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualStr(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i += 1) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function hashUcpPin(salt, pin) {
  return sha256Hex(`lhc-ucp-v1:${salt}:${pin}`);
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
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

  const mode = String(body?.mode || 'login').trim().toLowerCase() === 'register' ? 'register' : 'login';
  const ucpClean = String(body?.ucp_username || body?.ucp_name || '').trim();
  const pin = String(body?.password || body?.pin || '').trim();
  const rawIc = String(body?.ic_name || '').trim();
  const safePlat = body?.platform === 'Android' ? 'Android' : 'PC';

  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(ucpClean)) {
    return jsonResponse(
      { success: false, message: 'Username UCP harus 3–32 karakter (huruf, angka, titik, strip, atau underscore).' },
      400
    );
  }
  if (pin.length < 4 || pin.length > 64) {
    return jsonResponse(
      { success: false, message: 'PIN / Password harus terdiri dari 4 hingga 64 karakter.' },
      400
    );
  }
  if (rawIc && !/^[A-Za-z]+_[A-Za-z]+$/.test(rawIc)) {
    return jsonResponse(
      { success: false, message: 'Nama Karakter (IC) harus berformat Firstname_Lastname (contoh: Budi_Santoso).' },
      400
    );
  }

  const accountId = `ucp:${ucpClean.toLowerCase()}`;

  try {
    await ensureTables(env.DB);
    const existing = await env.DB
      .prepare(
        `SELECT discord_id, username, global_name, avatar_url, ucp_name, ic_name, platform,
                session_version, ucp_password_hash, ucp_password_salt
         FROM registered_users
         WHERE discord_id = ? LIMIT 1`
      )
      .bind(accountId)
      .first();

    const nowMs = Date.now();
    const expMs = nowMs + SESSION_TTL_MS;
    const nowIso = new Date(nowMs).toISOString();
    const sessionExpiresAt = new Date(expMs).toISOString();
    const sessionId = crypto.randomUUID();
    const ua = String(request.headers.get('User-Agent') || '').slice(0, 250);
    const { deviceLabel, browserLabel } = parseDeviceFromUserAgent(ua);
    const ipHint = maskIpHint(request.headers.get('CF-Connecting-IP') || '');

    let displayName = ucpClean;
    let savedIc = rawIc;
    let savedPlat = safePlat;
    let sessionVersion = 1;

    if (mode === 'register') {
      if (existing) {
        return jsonResponse(
          { success: false, message: 'Username UCP sudah terdaftar. Silakan pilih tab Masuk UCP atau gunakan username lain.' },
          409
        );
      }
      const salt = randomSaltHex(16);
      const pinHash = await hashUcpPin(salt, pin);
      const token = await signToken(
        {
          username: displayName,
          discordId: accountId,
          avatarUrl: DEFAULT_UCP_AVATAR,
          authType: 'ucp',
          role: 'user',
          sid: sessionId,
          sv: 1,
          iat: nowMs,
          exp: expMs,
        },
        env
      );
      const tokenHash = await sha256Hex(token);

      await env.DB.batch([
        env.DB
          .prepare(
            `INSERT INTO registered_users (
               discord_id, username, global_name, avatar, avatar_url,
               ucp_name, ic_name, platform, device,
               role, can_access_admin_panel, is_lhnews, permission_managed,
               ucp_password_hash, ucp_password_salt,
               session_version, session_token, session_expires_at,
               created_at, updated_at, last_login_at
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', 0, 0, 1, ?, ?, 1, ?, ?, ?, ?, ?)`
          )
          .bind(
            accountId,
            ucpClean,
            ucpClean,
            DEFAULT_UCP_AVATAR,
            DEFAULT_UCP_AVATAR,
            ucpClean,
            rawIc,
            safePlat,
            safePlat,
            pinHash,
            salt,
            tokenHash,
            sessionExpiresAt,
            nowIso,
            nowIso,
            nowIso
          ),
        env.DB
          .prepare(
            `INSERT INTO user_sessions (session_id, discord_id, user_agent, device_label, browser_label, ip_hint, created_at, last_active_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(sessionId, accountId, ua, deviceLabel, browserLabel, ipHint, nowIso, nowIso),
      ]);

      return jsonResponse(
        {
          success: true,
          authenticated: true,
          authType: 'ucp',
          message: `Akun UCP "${ucpClean}" berhasil dibuat dan langsung masuk!`,
          user: {
            id: accountId,
            discord_id: accountId,
            username: ucpClean,
            global_name: ucpClean,
            displayName: ucpClean,
            avatar: DEFAULT_UCP_AVATAR,
            avatarUrl: DEFAULT_UCP_AVATAR,
            ucp_name: ucpClean,
            ic_name: rawIc,
            platform: safePlat,
            role: 'user',
            authType: 'ucp',
          },
        },
        200,
        { 'Set-Cookie': buildAdminCookieHeader(token, request.url) }
      );
    }

    // Login mode
    if (!existing || !existing.ucp_password_hash || !existing.ucp_password_salt) {
      return jsonResponse(
        { success: false, message: 'Akun UCP tidak ditemukan. Jika warga baru, silakan pilih tab Daftar Baru.' },
        401
      );
    }
    const candidateHash = await hashUcpPin(existing.ucp_password_salt, pin);
    if (!timingSafeEqualStr(candidateHash, existing.ucp_password_hash)) {
      return jsonResponse({ success: false, message: 'Username UCP atau PIN/Password salah.' }, 401);
    }

    displayName = String(existing.global_name || existing.username || ucpClean);
    savedIc = String(existing.ic_name || '');
    savedPlat = existing.platform === 'Android' ? 'Android' : 'PC';
    sessionVersion = Math.max(1, Number(existing.session_version) || 1);

    const token = await signToken(
      {
        username: displayName,
        discordId: accountId,
        avatarUrl: existing.avatar_url || DEFAULT_UCP_AVATAR,
        authType: 'ucp',
        role: 'user',
        sid: sessionId,
        sv: sessionVersion,
        iat: nowMs,
        exp: expMs,
      },
      env
    );
    const tokenHash = await sha256Hex(token);

    await env.DB.batch([
      env.DB
        .prepare(
          `UPDATE registered_users
           SET session_token = ?, session_expires_at = ?, last_login_at = ?, updated_at = ?
           WHERE discord_id = ?`
        )
        .bind(tokenHash, sessionExpiresAt, nowIso, nowIso, accountId),
      env.DB
        .prepare(
          `INSERT INTO user_sessions (session_id, discord_id, user_agent, device_label, browser_label, ip_hint, created_at, last_active_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(sessionId, accountId, ua, deviceLabel, browserLabel, ipHint, nowIso, nowIso),
    ]);

    return jsonResponse(
      {
        success: true,
        authenticated: true,
        authType: 'ucp',
        message: `Selamat datang kembali, ${displayName}!`,
        user: {
          id: accountId,
          discord_id: accountId,
          username: displayName,
          global_name: displayName,
          displayName,
          avatar: existing.avatar_url || DEFAULT_UCP_AVATAR,
          avatarUrl: existing.avatar_url || DEFAULT_UCP_AVATAR,
          ucp_name: existing.ucp_name || ucpClean,
          ic_name: savedIc,
          platform: savedPlat,
          role: 'user',
          authType: 'ucp',
        },
      },
      200,
      { 'Set-Cookie': buildAdminCookieHeader(token, request.url) }
    );
  } catch (err) {
    console.error('[auth/ucp-login] error:', err?.message || err);
    return jsonResponse({ success: false, message: 'Gagal memproses login UCP. Coba beberapa saat lagi.' }, 500);
  }
}
