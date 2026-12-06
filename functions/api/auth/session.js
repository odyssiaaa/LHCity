/** Session introspection. Never returns the signed credential to browser JavaScript. */
import { extractTokenFromRequest, isDiscordAdmin, isDiscordStaff, isFounderDiscordId, jsonResponse, verifyTokenPayload } from '../../_auth.js';
export async function onRequestGet({ request, env }) {
  const token = extractTokenFromRequest(request);
  const payload = await verifyTokenPayload(token, env);
  if (!payload || payload.authType !== 'discord') return jsonResponse({ authenticated: false, isAdmin: false }, 401);
  const isFounder = isFounderDiscordId(payload.discordId, env);
  const isStaff = await isDiscordStaff(payload.discordId, env);
  const isAdmin = isFounder || isStaff || await isDiscordAdmin(payload.discordId, env);
  return jsonResponse({
    authenticated: true,
    isAdmin,
    isStaff,
    isFounder,
    user: {
      id: payload.discordId,
      username: payload.username,
      displayName: payload.username,
      avatarUrl: payload.avatarUrl || '',
    },
  });
}
