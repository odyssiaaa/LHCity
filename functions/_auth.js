/**
 * LogHorizon City — Cloudflare Pages auth and security helpers.
 * Secrets and authorization policy are resolved only from the Worker environment / D1.
 */
import { ensureTables, resolveCanonicalStaffRole } from './_db.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

function isSecureRequest(requestUrl) {
  if (!requestUrl) return true;
  try {
    return new URL(requestUrl).protocol === 'https:';
  } catch {
    return true;
  }
}

export const ADMIN_PANEL_ALLOWED_ROLES = new Set([
  'Founder',
  'Lead Developer',
  'Developer',
  'Head Admin',
  'Admin',
  'Pengurus',
  'Head Staff & Helper',
]);

function isAdminLevelRoleLabel(roleText, divisionText = '') {
  const combined = `${String(roleText || '')} ${String(divisionText || '')}`.trim();
  if (!combined) return false;
  if (/^(?:Head|Lead)\b/i.test(String(roleText || '').trim())) return true;
  if (/\b(?:Founder|Owner|Developer|Head Admin|Admin|Pengurus|Head Staff|Kepala)\b/i.test(combined)) return true;
  return false;
}

export const FINANCE_APPROVER_ROLES = new Set([
  'Founder',
  'Lead Developer',
  'Developer',
]);

export const FINANCE_SUBMITTER_ROLES = new Set([
  'Head Admin',
  'Admin',
]);

function getStaffCanonicalRoles(staffEntry) {
  if (!staffEntry || typeof staffEntry !== 'object') return [];
  const roles = [resolveCanonicalStaffRole(staffEntry.role, staffEntry.division).role];
  if (Array.isArray(staffEntry.extraRoles)) {
    for (const er of staffEntry.extraRoles) {
      if (!er || typeof er !== 'object') continue;
      roles.push(resolveCanonicalStaffRole(er.role || er.key, er.division).role);
    }
  }
  return [...new Set(roles)];
}

export function hasAdminPanelStaffRole(staffEntry) {
  if (!staffEntry || typeof staffEntry !== 'object') return false;
  if (getStaffCanonicalRoles(staffEntry).some((r) => ADMIN_PANEL_ALLOWED_ROLES.has(r))) return true;
  if (isAdminLevelRoleLabel(staffEntry.role, staffEntry.division)) return true;
  if (Array.isArray(staffEntry.extraRoles)) {
    return staffEntry.extraRoles.some((er) => er && isAdminLevelRoleLabel(er.role || er.key, er.division));
  }
  return false;
}

export async function getUserFinancePermission(id, env = {}) {
  const uid = String(id || '').trim();
  const denied = { canAccess: false, isFinanceApprover: false, isFinanceSubmitter: false, roleLabel: '' };
  if (!/^\d{17,20}$/.test(uid)) return denied;

  if (isFounderDiscordId(uid, env)) {
    return { canAccess: true, isFinanceApprover: true, isFinanceSubmitter: true, roleLabel: 'Founder' };
  }

  const staffProfile = await getStaffProfileForDiscordId(uid, env);
  if (!staffProfile.canAccessAdminPanel) {
    return denied;
  }

  let matchedStaff = [];
  if (env.DB) {
    try {
      await ensureTables(env.DB);
      const row = await env.DB.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data').first();
      if (row?.value) {
        const siteData = JSON.parse(row.value);
        if (Array.isArray(siteData.staff)) {
          matchedStaff = siteData.staff.filter(
            (s) => String(s?.discordId || s?.discord_id || s?.id || '').trim() === uid
          );
        }
      }
    } catch (error) {
      console.warn('[Auth] Unable to check D1 staff finance permission:', error?.message || error);
    }
  }

  const allRoles = matchedStaff.flatMap(getStaffCanonicalRoles);
  const approverRole = allRoles.find((r) => FINANCE_APPROVER_ROLES.has(r));
  if (approverRole) {
    return { canAccess: true, isFinanceApprover: true, isFinanceSubmitter: true, roleLabel: approverRole };
  }

  const submitterRole = allRoles.find((r) => FINANCE_SUBMITTER_ROLES.has(r));
  if (submitterRole) {
    return { canAccess: true, isFinanceApprover: false, isFinanceSubmitter: true, roleLabel: submitterRole };
  }

  if (allRoles.length > 0) {
    return denied;
  }

  if (getAdminDiscordIds(env).includes(uid) || staffProfile.role === 'admin') {
    return { canAccess: true, isFinanceApprover: false, isFinanceSubmitter: true, roleLabel: 'Admin' };
  }

  return denied;
}

export const FOUNDER_IDS = [
  '706661230835925042', // odyssia
  '567958892399689758', // Allegrio
  '855444922958479400', // Abbasta
];

function parseIds(value) {
  return String(value || '').split(',').map((id) => id.trim()).filter((id) => /^\d{17,20}$/.test(id));
}
export function getAdminDiscordIds(env = {}) { return [...new Set([...FOUNDER_IDS, ...parseIds(env.ADMIN_DISCORD_IDS)])]; }
export function isFounderDiscordId(id, env = {}) {
  const uid = String(id || '').trim();
  return [...FOUNDER_IDS, ...parseIds(env.FOUNDER_DISCORD_IDS)].includes(uid);
}
export function isTokenFounder(payload, env = {}) {
  return Boolean(payload && payload.authType === 'discord' && isFounderDiscordId(payload.discordId, env));
}
export function getDiscordRedirectUri(requestUrl, env = {}) {
  const configured = String(env.DISCORD_REDIRECT_URI || '').trim();
  if (configured) return configured;
  const parsed = new URL(requestUrl);
  if (['logcity.web.id', 'www.logcity.web.id'].includes(parsed.hostname.toLowerCase())) {
    return 'https://logcity.web.id/api/auth/callback';
  }
  return `${parsed.origin}/api/auth/callback`;
}

export async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(input || '')));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function sanitizeNextPath(rawNext) {
  const clean = String(rawNext || '').trim().split('?')[0].split('#')[0];
  if (clean === '/admin' || clean === '/admin.html') return '/admin';
  if (clean === '/staff' || clean === '/staff.html' || clean === '/helper' || clean === '/helper.html') return '/staff';
  if (clean === '/news-panel' || clean === '/news-panel.html') return '/news-panel';
  if (clean === '/news' || clean === '/news.html') return '/news';
  if (clean === '/settings' || clean === '/settings.html') return '/settings';
  return '/';
}

export function buildOAuthNextCookieHeader(nextPath, requestUrl) {
  const secure = isSecureRequest(requestUrl) ? '; Secure' : '';
  return `lh_oauth_next=${encodeURIComponent(sanitizeNextPath(nextPath))}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=600`;
}

export function clearOAuthNextCookieHeader(requestUrl) {
  const secure = isSecureRequest(requestUrl) ? '; Secure' : '';
  return `lh_oauth_next=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0`;
}

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function fromBase64Url(value) {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const raw = atob(b64);
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}
export function base64ToUtf8(value) { return decoder.decode(Uint8Array.from(atob(String(value || '').replace(/\s+/g, '')), (ch) => ch.charCodeAt(0))); }

export function removeSensitiveFields(value) {
  if (Array.isArray(value)) return value.map(removeSensitiveFields);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/(?:token|secret|password|credential|authorization|api.?key|private.?key)/i.test(key))
      .map(([key, child]) => [key, removeSensitiveFields(child)])
  );
}

async function getHmacKey(env = {}) {
  const configuredSecret = String(env.ADMIN_SESSION_SECRET || env.JWT_SECRET || '').trim();
  const discordClientSecret = String(env.DISCORD_CLIENT_SECRET || '').trim();
  const secret = configuredSecret || discordClientSecret;
  if (secret.length < 32) {
    throw new Error('Configure ADMIN_SESSION_SECRET, JWT_SECRET, or a Discord client secret with at least 32 characters.');
  }
  const keyMaterial = configuredSecret
    ? encoder.encode(secret)
    : await crypto.subtle.digest(
        'SHA-256',
        encoder.encode(`LogHorizonCity:admin-session:v1:${discordClientSecret}`)
      );
  return crypto.subtle.importKey('raw', keyMaterial, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signToken(payload, env = {}) {
  const key = await getHmacKey(env);
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return `${body}.${toBase64Url(signature)}`;
}
export function isValidCitizenId(id) {
  const uid = String(id || '').trim();
  return /^\d{17,20}$/.test(uid) || /^ucp:[a-z0-9_.-]{3,32}$/.test(uid);
}

export function isCitizenSessionPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const uid = String(payload.discordId || '').trim();
  if (payload.authType === 'discord') return /^\d{17,20}$/.test(uid);
  if (payload.authType === 'ucp') return /^ucp:[a-z0-9_.-]{3,32}$/.test(uid);
  return false;
}

export async function verifyTokenPayload(token, env = {}) {
  if (!token || typeof token !== 'string' || token.length > 8192) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra) return null;
  try {
    const valid = await crypto.subtle.verify('HMAC', await getHmacKey(env), fromBase64Url(signature), encoder.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(fromBase64Url(body)));
    if (!payload?.username || !Number.isFinite(payload.exp) || Date.now() >= payload.exp) return null;
    return isCitizenSessionPayload(payload) ? payload : null;
  } catch { return null; }
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...extraHeaders,
    },
  });
}
function getCookie(request, name) {
  for (const item of (request.headers.get('Cookie') || '').split(';')) {
    const i = item.indexOf('=');
    if (i >= 0 && item.slice(0, i).trim() === name) {
      try { return decodeURIComponent(item.slice(i + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}
export function extractTokenFromRequest(request, body = null) {
  // Cookie takes precedence: browser sessions are HttpOnly and must not be overridable by a client token.
  const cookie = getCookie(request, 'lh_admin_token');
  if (cookie) return cookie;
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return String(body?.adminToken || body?.token || '').trim();
}
export function buildAdminCookieHeader(token, requestUrl) {
  const secure = isSecureRequest(requestUrl) ? '; Secure' : '';
  const expires = new Date(Date.now() + SESSION_TTL_MS).toUTCString();
  return `lh_admin_token=${encodeURIComponent(token)}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}; Expires=${expires}`;
}
export function clearAdminCookieHeader(requestUrl) {
  const secure = isSecureRequest(requestUrl) ? '; Secure' : '';
  return `lh_admin_token=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}
export function buildOAuthStateCookieHeader(state, requestUrl) {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  return `lh_discord_oauth_state=${encodeURIComponent(state)}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=600`;
}
export function clearOAuthStateCookieHeader(requestUrl) {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  return `lh_discord_oauth_state=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0`;
}
export function isAllowedOriginRequest(request) {
  const origin = request.headers.get('Origin');
  if (!origin || origin === 'null') return false;
  try {
    const source = new URL(origin); const target = new URL(request.url);
    if (source.origin === target.origin) return true;
    return ['logcity.web.id', 'www.logcity.web.id'].includes(source.hostname.toLowerCase()) && source.protocol === 'https:';
  } catch { return false; }
}

export async function isDiscordStaff(id, env = {}) {
  const uid = String(id || '');
  if (!/^\d{17,20}$/.test(uid)) return false;
  if (!env.DB) return false;
  try {
    await ensureTables(env.DB);
    const row = await env.DB.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data').first();
    if (!row?.value) return false;
    const siteData = JSON.parse(row.value);
    return Array.isArray(siteData.staff) && siteData.staff.some((staff) =>
      String(staff?.discordId || staff?.discord_id || staff?.id || '').trim() === uid &&
      hasAdminPanelStaffRole(staff)
    );
  } catch (error) {
    console.warn('[Auth] Unable to check D1 staff access:', error?.message || error);
    return false;
  }
}
export async function isDiscordAdmin(id, env = {}) {
  const uid = String(id || '');
  if (!/^\d{17,20}$/.test(uid)) return false;
  const profile = await getStaffProfileForDiscordId(uid, env);
  return Boolean(profile.canAccessAdminPanel);
}

export async function getStaffProfileForDiscordId(id, env = {}) {
  const uid = String(id || '').trim();
  const baseProfile = {
    role: 'user',
    can_access_admin_panel: 0,
    canAccessAdminPanel: false,
    canAccessStaffPanel: false,
    isOwner: false,
    isFounder: false,
    isCoreAdmin: false,
    isAdmin: false,
    isAnyStaff: false,
    isHelperOnly: false,
    panelType: 'none',
    staffRole: 'Warga',
    staffDivision: '',
    staffAvatar: '',
    profile: null,
  };
  if (!/^\d{17,20}$/.test(uid)) return baseProfile;

  let matchedStaff = [];
  if (env.DB) {
    try {
      await ensureTables(env.DB);
      const row = await env.DB.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data').first();
      if (row?.value) {
        const siteData = JSON.parse(row.value);
        if (Array.isArray(siteData.staff)) {
          matchedStaff = siteData.staff.filter(
            (s) => String(s?.discordId || s?.discord_id || s?.id || '').trim() === uid
          );
        }
      }
    } catch {}
  }

  let regRow = null;
  if (env.DB) {
    try {
      regRow = await env.DB
        .prepare(
          `SELECT role, can_access_admin_panel, is_lhnews, permission_managed, ucp_name, ic_name, faction_name,
                  platform, device, bio, is_anonymous_spender, is_anonymous_sultan,
                  total_donated, total_donation_month, total_donation_all,
                  avatar, avatar_url, custom_avatar_url
           FROM registered_users WHERE discord_id = ? LIMIT 1`
        )
        .bind(uid)
        .first();
    } catch {
      try {
        regRow = await env.DB
          .prepare('SELECT ucp_name, ic_name, faction_name, platform, avatar_url, custom_avatar_url FROM registered_users WHERE discord_id = ? LIMIT 1')
          .bind(uid)
          .first();
      } catch {}
    }
  }

  const profileMeta = regRow
    ? {
        ucp_name: String(regRow.ucp_name || ''),
        ic_name: String(regRow.ic_name || ''),
        faction_name: String(regRow.faction_name || ''),
        platform: String(regRow.platform || regRow.device || 'PC'),
        device: String(regRow.device || regRow.platform || 'PC'),
        bio: String(regRow.bio || ''),
        is_anonymous_spender: Boolean(regRow.is_anonymous_spender || regRow.is_anonymous_sultan),
        is_anonymous_sultan: Boolean(regRow.is_anonymous_spender || regRow.is_anonymous_sultan) ? 1 : 0,
        total_donation_month: Number(regRow.total_donation_month || 0),
        total_donation_all: Math.max(Number(regRow.total_donation_all || 0), Number(regRow.total_donated || 0)),
        avatar: String(regRow.avatar || regRow.avatar_url || ''),
        avatar_url: String(regRow.avatar_url || regRow.avatar || ''),
        custom_avatar_url: String(regRow.custom_avatar_url || ''),
      }
    : null;

  const allRoles = matchedStaff.flatMap(getStaffCanonicalRoles);
  const rawRoleStrings = matchedStaff.map((s) => `${String(s?.role || '')} ${String(s?.division || '')}`.trim());
  const staffAvatar = String(matchedStaff[0]?.avatarUrl || matchedStaff[0]?.avatar || regRow?.avatar_url || '').trim();

  if (isFounderDiscordId(uid, env)) {
    return {
      role: 'owner',
      can_access_admin_panel: 1,
      is_lhnews: 1,
      canAccessAdminPanel: true,
      canAccessStaffPanel: true,
      canAccessNewsPanel: true,
      isLhNews: true,
      isOwner: true,
      isFounder: true,
      isCoreAdmin: true,
      isAdmin: true,
      isAnyStaff: true,
      isHelperOnly: false,
      panelType: 'admin',
      staffRole: 'Founder / Owner',
      staffDivision: 'Founder',
      staffAvatar,
      profile: profileMeta,
    };
  }

  let dbRole = '';
  if (env.DB) {
    try {
      const row = await env.DB.prepare('SELECT role FROM discord_users WHERE id = ? LIMIT 1').bind(uid).first();
      dbRole = String(row?.role || '').toLowerCase();
    } catch {}
  }

  const regRoleRaw = String(regRow?.role || '').trim().toLowerCase();
  const isManaged = Number(regRow?.permission_managed) === 1;

  let resolvedRole = 'user';
  let canAccessAdminPanel = false;
  let canAccessStaffPanel = false;

  if (regRow && isManaged) {
    if (regRoleRaw === 'owner' || regRoleRaw === 'founder') {
      resolvedRole = 'owner';
      canAccessAdminPanel = true;
      canAccessStaffPanel = true;
    } else if (regRoleRaw === 'admin') {
      resolvedRole = 'admin';
      canAccessAdminPanel = Number(regRow.can_access_admin_panel) === 1;
      canAccessStaffPanel = true;
    } else if (regRoleRaw === 'staff' || regRoleRaw === 'helper') {
      resolvedRole = 'staff';
      canAccessAdminPanel = Number(regRow.can_access_admin_panel) === 1;
      canAccessStaffPanel = true;
    } else if (regRoleRaw === 'lhnews' || regRoleRaw === 'news' || regRoleRaw === 'journalist' || regRoleRaw === 'pewarta') {
      resolvedRole = 'lhnews';
      canAccessAdminPanel = false;
      canAccessStaffPanel = false;
    } else {
      resolvedRole = 'user';
      canAccessAdminPanel = false;
      canAccessStaffPanel = false;
    }
  } else {
    const isEnvAdmin = getAdminDiscordIds(env).includes(uid);
    const hasCoreRole =
      allRoles.some((r) => ADMIN_PANEL_ALLOWED_ROLES.has(r)) ||
      rawRoleStrings.some((txt) => isAdminLevelRoleLabel(txt));
    const hasAdmin = isEnvAdmin || dbRole === 'founder' || dbRole === 'admin' || regRoleRaw === 'admin' || hasCoreRole;
    const hasStaff = hasAdmin || matchedStaff.length > 0 || dbRole === 'staff' || regRoleRaw === 'staff';
    if (dbRole === 'founder' || allRoles.includes('Founder')) {
      resolvedRole = 'owner';
      canAccessAdminPanel = true;
      canAccessStaffPanel = true;
    } else if (hasAdmin) {
      resolvedRole = 'admin';
      canAccessAdminPanel = regRow && regRow.can_access_admin_panel !== undefined && isManaged
        ? Number(regRow.can_access_admin_panel) === 1
        : true;
      canAccessStaffPanel = true;
    } else if (hasStaff) {
      resolvedRole = 'staff';
      canAccessAdminPanel = false;
      canAccessStaffPanel = true;
    } else if (regRoleRaw === 'lhnews' || Number(regRow?.is_lhnews) === 1) {
      resolvedRole = 'lhnews';
      canAccessAdminPanel = false;
      canAccessStaffPanel = false;
    }
  }

  const isOwner = resolvedRole === 'owner';
  const isLhNews = isOwner || resolvedRole === 'lhnews' || Number(regRow?.is_lhnews) === 1;
  const canAccessNewsPanel = isLhNews;

  let staffRole = 'Warga';
  let staffDivision = '';
  if (resolvedRole === 'owner') {
    staffRole = 'Founder / Owner';
    staffDivision = 'Founder';
  } else if (allRoles.length > 0 && resolvedRole !== 'user') {
    staffRole = allRoles[0];
    staffDivision = String(matchedStaff[0]?.division || allRoles[0] || '');
  } else if (resolvedRole === 'admin') {
    staffRole = 'Administrator';
    staffDivision = 'Admin';
  } else if (resolvedRole === 'staff') {
    staffRole = 'Staff';
    staffDivision = 'Staff';
  } else if (isLhNews) {
    staffRole = 'Pewarta Berita Kota (LHNews)';
    staffDivision = 'LHNews';
  }

  const isAdmin = resolvedRole === 'owner' || resolvedRole === 'admin';
  const isAnyStaff = canAccessStaffPanel;
  const isCoreAdmin = canAccessAdminPanel;
  const isHelperOnly = canAccessStaffPanel && !canAccessAdminPanel;
  const panelType = canAccessAdminPanel ? 'admin' : canAccessStaffPanel ? 'staff' : canAccessNewsPanel ? 'news' : 'none';

  return {
    role: resolvedRole,
    can_access_admin_panel: canAccessAdminPanel ? 1 : 0,
    is_lhnews: isLhNews ? 1 : 0,
    canAccessAdminPanel,
    canAccessStaffPanel,
    canAccessNewsPanel,
    isLhNews,
    isOwner,
    isFounder: isOwner,
    isCoreAdmin,
    isAdmin,
    isAnyStaff,
    isHelperOnly,
    panelType,
    staffRole,
    staffDivision,
    staffAvatar,
    profile: profileMeta,
  };
}

export async function verifyStaffRequestSession(request, env = {}, { body = null } = {}) {
  const token = extractTokenFromRequest(request, body);
  if (!token) return { ok: false, status: 401, message: 'Unauthorized: Sesi Discord tidak valid atau sudah berakhir.' };
  const payload = await verifyTokenPayload(token, env);
  if (!payload) return { ok: false, status: 401, message: 'Unauthorized: Sesi Discord tidak valid atau sudah berakhir.' };
  if (payload.authType !== 'discord') return { ok: false, status: 403, message: 'Akses panel staff hanya tersedia melalui Discord OAuth.' };
  const staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);
  if (!staffProfile.canAccessStaffPanel) {
    return { ok: false, status: 403, message: 'Akses ditolak. Akun Anda tidak terdaftar sebagai jajaran Staff LogHorizon City.' };
  }
  return { ok: true, payload, token, staffProfile };
}

export async function verifyAdminRequestSession(request, env = {}, { body = null } = {}) {
  const token = extractTokenFromRequest(request, body);
  if (!token) return { ok: false, status: 401, message: 'Unauthorized: Sesi Discord tidak valid atau sudah berakhir.' };
  const payload = await verifyTokenPayload(token, env);
  if (!payload) return { ok: false, status: 401, message: 'Unauthorized: Sesi Discord tidak valid atau sudah berakhir.' };
  if (payload.authType !== 'discord') return { ok: false, status: 403, message: 'Akses admin hanya tersedia melalui Discord OAuth.' };
  const staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);
  if (!staffProfile.canAccessAdminPanel) {
    return {
      ok: false,
      status: 403,
      message: staffProfile.canAccessStaffPanel
        ? 'Akses Admin Panel Anda sedang dinonaktifkan oleh Owner. Silakan gunakan Staff Panel.'
        : 'Akses ditolak. Role Anda tidak memiliki izin masuk ke Admin Panel.',
      staffProfile,
    };
  }
  return { ok: true, payload, token, staffProfile };
}

export async function verifyOwnerRequestSession(request, env = {}, { body = null } = {}) {
  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) return auth;
  if (!auth.staffProfile?.isOwner && !isFounderDiscordId(auth.payload.discordId, env)) {
    return {
      ok: false,
      status: 403,
      message: 'Akses ditolak. Hanya Owner / Founder yang memiliki izin untuk tindakan ini.',
      staffProfile: auth.staffProfile,
    };
  }
  return auth;
}

export async function verifyNewsroomRequestSession(request, env = {}, { body = null } = {}) {
  const token = extractTokenFromRequest(request, body);
  if (!token) return { ok: false, status: 401, message: 'Unauthorized: Silakan Login Discord terlebih dahulu.' };
  const payload = await verifyTokenPayload(token, env);
  if (!payload) return { ok: false, status: 401, message: 'Unauthorized: Sesi Discord tidak valid atau sudah berakhir.' };
  if (payload.authType !== 'discord') return { ok: false, status: 403, message: 'Akses Redaksi LHNews hanya tersedia melalui Discord OAuth.' };
  const staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);
  if (!staffProfile.canAccessNewsPanel && !staffProfile.isOwner && !isFounderDiscordId(payload.discordId, env)) {
    return {
      ok: false,
      status: 403,
      message: 'Akses ditolak. Halaman ini khusus Jurnalis LHNews atau Founder.',
      staffProfile,
    };
  }
  return { ok: true, payload, token, staffProfile };
}
