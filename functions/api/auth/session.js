/** Session introspection. Never returns the signed credential to browser JavaScript. */
import { extractTokenFromRequest, getUserFinancePermission, isDiscordAdmin, isDiscordStaff, isFounderDiscordId, jsonResponse, verifyTokenPayload } from '../../_auth.js';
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
  });
}
