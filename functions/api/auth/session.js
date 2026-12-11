/** Session introspection with sliding 30-day renewal. Strictly read-only & non-DDL on the hot path. */
import {
  SESSION_TTL_MS,
  buildAdminCookieHeader,
  extractTokenFromRequest,
  getAdminDiscordIds,
  getStaffProfileForDiscordId,
  getUserFinancePermission,
  isFounderDiscordId,
  jsonResponse,
  signToken,
  verifyTokenPayload,
} from '../../_auth.js';
import { getUserSessionVersion } from '../../_db.js';

export async function onRequestGet({ request, env, waitUntil }) {
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!payload || payload.authType !== 'discord') {
      return jsonResponse({ authenticated: false, isAdmin: false }, 401);
    }

    let dbSv = 1;
    const sessionId = String(payload.sid || crypto.randomUUID());
    if (env.DB) {
      try {
        dbSv = await getUserSessionVersion(env.DB, payload.discordId);
        const tokenSv = Number(payload.sv) || 1;
        if (tokenSv < dbSv) {
          return jsonResponse({ authenticated: false, isAdmin: false, revoked: true }, 401);
        }
        const touchPromise = env.DB
          .prepare('UPDATE user_sessions SET last_active_at = ? WHERE session_id = ?')
          .bind(new Date().toISOString(), sessionId)
          .run()
          .catch(() => {});
        if (typeof waitUntil === 'function') {
          waitUntil(touchPromise);
        }
      } catch (err) {
        console.warn('[Auth] Session version check degraded cleanly:', err?.message || err);
      }
    }

    const fallbackFounder = isFounderDiscordId(payload.discordId, env);
    const fallbackAdmin = fallbackFounder || getAdminDiscordIds(env).includes(String(payload.discordId || ''));
    let staffProfile = {
      isFounder: fallbackFounder,
      isCoreAdmin: fallbackAdmin,
      isAnyStaff: fallbackAdmin,
      isHelperOnly: false,
      panelType: fallbackAdmin ? 'admin' : 'none',
      staffRole: fallbackFounder ? 'Founder / Owner' : fallbackAdmin ? 'Administrator' : 'Warga',
      staffDivision: fallbackFounder ? 'Founder' : fallbackAdmin ? 'Admin' : '',
    };
    try {
      staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);
    } catch (err) {
      console.warn('[Auth] Staff profile lookup degraded cleanly:', err?.message || err);
    }

    let financePerm = {
      canAccess: fallbackFounder,
      isFinanceApprover: fallbackFounder,
      isFinanceSubmitter: fallbackAdmin,
      roleLabel: fallbackFounder ? 'Founder' : fallbackAdmin ? 'Admin' : '',
    };
    try {
      financePerm = await getUserFinancePermission(payload.discordId, env);
    } catch (err) {
      console.warn('[Auth] Finance permission lookup degraded cleanly:', err?.message || err);
    }

    const isFounder = Boolean(staffProfile.isFounder);
    const isStaff = Boolean(staffProfile.isAnyStaff);
    const isAdmin = Boolean(staffProfile.isCoreAdmin);
    const isHelperOnly = Boolean(staffProfile.isHelperOnly);
    const panelType = staffProfile.panelType || (isAdmin ? 'admin' : isStaff ? 'helper' : 'none');
    const panelUrl = isAdmin ? '/admin' : isStaff ? '/helper' : '/';
    const canAccessAdminPanel = isAdmin;
    const canAccessHelperPanel = isStaff;
    const canAccessCoreCms = isAdmin;
    const extraHeaders = {};
    try {
      const now = Date.now();
      const refreshedToken = await signToken({
        username: payload.username,
        discordId: payload.discordId,
        avatarUrl: payload.avatarUrl || '',
        authType: 'discord',
        role: isFounder ? 'founder' : isAdmin ? 'admin' : isStaff ? 'staff' : 'member',
        sid: sessionId,
        sv: dbSv,
        iat: now,
        exp: now + SESSION_TTL_MS,
      }, env);
      extraHeaders['Set-Cookie'] = buildAdminCookieHeader(refreshedToken, request.url);
    } catch (err) {
      console.warn('[Auth] Sliding session refresh skipped:', err?.message || err);
    }
    return jsonResponse({
      authenticated: true,
      isAdmin,
      isStaff,
      isFounder,
      isHelperOnly,
      panelType,
      panelUrl,
      canAccessAdminPanel,
      canAccessHelperPanel,
      canAccessCoreCms,
      staffRole: staffProfile.staffRole,
      staffDivision: staffProfile.staffDivision,
      canAccessFinance: Boolean(financePerm.canAccess),
      isFinanceApprover: Boolean(financePerm.isFinanceApprover),
      isFinanceSubmitter: Boolean(financePerm.isFinanceSubmitter),
      financeRoleLabel: financePerm.roleLabel || '',
      user: {
        id: payload.discordId,
        username: payload.username,
        displayName: payload.username,
        avatarUrl: payload.avatarUrl || '',
      },
    }, 200, extraHeaders);
  } catch (err) {
    console.error('[auth/session] Unhandled error:', err);
    return jsonResponse(
      {
        authenticated: false,
        isAdmin: false,
        error: err?.message || 'Auth verification error',
        message: 'Gagal memverifikasi sesi dari server.',
      },
      500
    );
  }
}
