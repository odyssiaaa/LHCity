/** Clear the browser's server session. SameSite plus strict same-origin checks protect this state-changing request. */
import {
  clearAdminCookieHeader,
  extractTokenFromRequest,
  isAllowedOriginRequest,
  jsonResponse,
  verifyTokenPayload,
} from '../../_auth.js';
import { deleteUserSessionById } from '../../_db.js';
export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (env?.DB && payload?.sid) {
      await deleteUserSessionById(env.DB, payload.sid);
    }
    if (env?.DB && payload?.discordId) {
      await env.DB
        .prepare("UPDATE registered_users SET session_token = '', session_expires_at = '' WHERE discord_id = ?")
        .bind(String(payload.discordId))
        .run()
        .catch(() => {});
    }
  } catch {}
  return jsonResponse({ success: true }, 200, { 'Set-Cookie': clearAdminCookieHeader(request.url), 'Cache-Control': 'no-store, no-cache, must-revalidate' });
}
