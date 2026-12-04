/**
 * LogHorizon City — Cloudflare Edge Web Crypto Auth & UTF-8 Base64 Helper
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function getAdminAccounts(env = {}) {
  const accounts = [];

  if (env.ADMIN_USERNAME && env.ADMIN_PASSWORD) {
    accounts.push({
      username: String(env.ADMIN_USERNAME).trim(),
      password: String(env.ADMIN_PASSWORD),
    });
  }

  return accounts;
}

export const FOUNDER_IDS = [
  '706661230835925042', // odyssia
  '567958892399689758', // Allegrio
  '855444922958479400', // Abbasta
];

export const DEFAULT_ADMIN_IDS = FOUNDER_IDS;

export function isFounderDiscordId(id) {
  return FOUNDER_IDS.includes(String(id || '').trim());
}

export function isTokenFounder(payload) {
  if (!payload) return false;
  if (payload.authType !== 'discord') return true;
  return isFounderDiscordId(payload.discordId);
}

export function getAdminDiscordIds(env = {}) {
  const raw = String(env.ADMIN_DISCORD_IDS || '').trim();
  const envIds = raw
    ? raw
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    : [];
  return Array.from(new Set([...DEFAULT_ADMIN_IDS, ...envIds]));
}

function toBase64Url(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function utf8ToBase64(str) {
  const bytes = encoder.encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUtf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return decoder.decode(bytes);
}

export function utf8ToBase64Url(str) {
  return toBase64Url(encoder.encode(str));
}

async function getHmacKey(env = {}) {
  const secret = String(env.ADMIN_SESSION_SECRET || '').trim();
  if (secret.length < 32) {
    throw new Error('ADMIN_SESSION_SECRET must be configured with at least 32 characters.');
  }
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signToken(payload, env = {}) {
  const key = await getHmacKey(env);
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(signature)}`;
}

export async function verifyTokenPayload(token, env = {}) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return null;
  }

  const [encodedPayload, encodedSig] = token.split('.');
  if (!encodedPayload || !encodedSig) return null;

  try {
    const key = await getHmacKey(env);
    const sigBytes = fromBase64Url(encodedSig);
    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      encoder.encode(encodedPayload)
    );
    if (!isValid) return null;

    const payload = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
    if (!payload || !payload.username || !payload.exp || Date.now() > payload.exp) {
      return null;
    }

    if (payload.authType === 'discord') {
      return payload;
    }

    const validAccounts = getAdminAccounts(env);
    const isAllowed = validAccounts.some((acc) => acc.username === payload.username);
    return isAllowed ? payload : null;
  } catch {
    return null;
  }
}

export async function verifyToken(token, env = {}) {
  const payload = await verifyTokenPayload(token, env);
  return payload ? payload.username : null;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

export function extractTokenFromRequest(request, body = null) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (bearer) return bearer;

  const bodyToken = String((body && (body.adminToken || body.token)) || '').trim();
  if (bodyToken) return bodyToken;

  const cookieHeader = request.headers.get('Cookie') || '';
  if (cookieHeader) {
    const cookies = cookieHeader.split(';');
    for (const c of cookies) {
      const idx = c.indexOf('=');
      if (idx === -1) continue;
      const k = c.slice(0, idx).trim();
      const v = c.slice(idx + 1).trim();
      if (k === 'lh_admin_token' && v) {
        try {
          return decodeURIComponent(v);
        } catch {
          return '';
        }
      }
    }
  }
  return '';
}

export function buildAdminCookieHeader(token, requestUrl) {
  return `lh_admin_token=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`;
}

export function isAllowedOriginRequest(request) {
  const origin = request.headers.get('Origin');
  const referer = request.headers.get('Referer');
  const value = origin || referer;
  if (!value || value === 'null') return false;

  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'logcity.web.id' || hostname === 'www.logcity.web.id') {
      return url.protocol === 'https:';
    }
    return (
      ['localhost', '127.0.0.1', '[::1]'].includes(hostname) &&
      (url.protocol === 'http:' || url.protocol === 'https:')
    );
  } catch {
    return false;
  }
}

export function buildOAuthStateCookieHeader(state) {
  return `lh_discord_oauth_state=${encodeURIComponent(state)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}

export function clearOAuthStateCookieHeader() {
  return 'lh_discord_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

export async function verifyAdminRequestSession(request, env = {}, { body = null } = {}) {
  const token = extractTokenFromRequest(request, body);
  if (!token) {
    return { ok: false, status: 401, message: 'Unauthorized: Sesi admin tidak valid atau sudah berakhir.' };
  }

  const tokenPayload = await verifyTokenPayload(token, env);
  if (!tokenPayload) {
    return { ok: false, status: 401, message: 'Unauthorized: Sesi admin tidak valid atau sudah berakhir.' };
  }

  if (tokenPayload.authType === 'discord') {
    const uid = String(tokenPayload.discordId || '');
    const isEnvAdmin = getAdminDiscordIds(env).includes(uid);
    let isDbAdmin = false;
    if (!isEnvAdmin && env.DB) {
      try {
        const row = await env.DB
          .prepare('SELECT role FROM discord_users WHERE id = ? LIMIT 1')
          .bind(uid)
          .first();
        isDbAdmin = Boolean(row && (row.role === 'admin' || row.role === 'founder'));
      } catch {
        // ignore
      }
    }

    if (!uid || (!isEnvAdmin && !isDbAdmin)) {
      return { ok: false, status: 403, message: 'Akses ditolak. Role Discord Anda bukan Admin.' };
    }
  }

  return { ok: true, payload: tokenPayload, token };
}
