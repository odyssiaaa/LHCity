/** Session introspection with sliding 30-day renewal. Never returns the signed credential to browser JavaScript. */
import { SESSION_TTL_MS, buildAdminCookieHeader, extractTokenFromRequest, getStaffProfileForDiscordId, getUserFinancePermission, jsonResponse, signToken, verifyTokenPayload } from '../../_auth.js';
import {
  getUserSessionVersion,
  maskIpHint,
  upsertRegisteredUser,
  upsertUserSession,
} from '../../_db.js';
export async function onRequestGet({ request, env }) {
  const token = extractTokenFromRequest(request);
  const payload = await verifyTokenPayload(token, env);
  if (!payload || payload.authType !== 'discord') return jsonResponse({ authenticated: false, isAdmin: false }, 401);

  let dbSv = 1;
  const sessionId = String(payload.sid || crypto.randomUUID());
  if (env.DB) {
    try {
      dbSv = await getUserSessionVersion(env.DB, payload.discordId);
      const tokenSv = Number(payload.sv) || 1;
      if (tokenSv < dbSv) {
        return jsonResponse({ authenticated: false, isAdmin: false, revoked: true }, 401);
      }
      await upsertRegisteredUser(env.DB, {
        discordId: payload.discordId,
        username: payload.username,
        globalName: payload.username,
        avatarUrl: payload.avatarUrl || '',
      });
      await upsertUserSession(env.DB, {
        sessionId,
        discordId: payload.discordId,
        userAgent: request.headers.get('User-Agent') || '',
        ipHint: maskIpHint(request.headers.get('CF-Connecting-IP') || ''),
      });
    } catch {}
  }
  const staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);
  const isFounder = staffProfile.isFounder;
  const isStaff = staffProfile.isAnyStaff;
  const isAdmin = staffProfile.isCoreAdmin;
  const isHelperOnly = Boolean(staffProfile.isHelperOnly);
  const panelType = staffProfile.panelType || (isAdmin ? 'admin' : isStaff ? 'helper' : 'none');
  const panelUrl = isAdmin ? '/admin' : isStaff ? '/helper' : '/';
  const canAccessAdminPanel = isAdmin;
  const canAccessHelperPanel = isStaff;
  const canAccessCoreCms = isAdmin;
  const financePerm = await getUserFinancePermission(payload.discordId, env);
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
}
