/** Session introspection with sliding 30-day renewal. Never returns the signed credential to browser JavaScript. */
import { SESSION_TTL_MS, buildAdminCookieHeader, extractTokenFromRequest, getUserFinancePermission, isDiscordAdmin, isDiscordStaff, isFounderDiscordId, jsonResponse, signToken, verifyTokenPayload } from '../../_auth.js';
import { upsertRegisteredUser } from '../../_db.js';
export async function onRequestGet({ request, env }) {
  const token = extractTokenFromRequest(request);
  const payload = await verifyTokenPayload(token, env);
  if (!payload || payload.authType !== 'discord') return jsonResponse({ authenticated: false, isAdmin: false }, 401);
  if (env.DB) {
    try {
      await upsertRegisteredUser(env.DB, {
        discordId: payload.discordId,
        username: payload.username,
        globalName: payload.username,
        avatarUrl: payload.avatarUrl || '',
      });
    } catch {}
  }
  const isFounder = isFounderDiscordId(payload.discordId, env);
  const isStaff = await isDiscordStaff(payload.discordId, env);
  const isAdmin = isFounder || isStaff || await isDiscordAdmin(payload.discordId, env);
  const financePerm = await getUserFinancePermission(payload.discordId, env);
  const extraHeaders = {};
  try {
    const now = Date.now();
    const refreshedToken = await signToken({
      username: payload.username,
      discordId: payload.discordId,
      avatarUrl: payload.avatarUrl || '',
      authType: 'discord',
      role: isFounder ? 'founder' : isAdmin ? 'admin' : 'member',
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
