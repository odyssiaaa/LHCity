/** Clear the browser's server session. SameSite plus strict same-origin checks protect this state-changing request. */
import { clearAdminCookieHeader, isAllowedOriginRequest, jsonResponse } from '../../_auth.js';
export async function onRequestPost({ request }) {
  if (!isAllowedOriginRequest(request)) return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  return jsonResponse({ success: true }, 200, { 'Set-Cookie': clearAdminCookieHeader(request.url), 'Cache-Control': 'no-store' });
}
