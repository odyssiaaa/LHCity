/** Discord OAuth2 callback: validate state, exchange code server-side, and issue a signed HttpOnly session. */
import { buildAdminCookieHeader, clearOAuthStateCookieHeader, getAdminDiscordIds, isFounderDiscordId, signToken } from '../../_auth.js';
import { upsertDiscordUser } from '../../_db.js';
function cookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('='); if (i >= 0 && part.slice(0, i).trim() === name) { try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ''; } }
  }
  return '';
}
function failure(url, reason, request) {
  return new Response(null, { status: 302, headers: { Location: new URL(`/?auth_error=${encodeURIComponent(reason)}`, url.origin).toString(), 'Cache-Control': 'no-store', 'Set-Cookie': clearOAuthStateCookieHeader(request.url) } });
}
function avatarUrl(user) {
  if (user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`;
  return `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(user.id) >> 22n) % 6}.png`;
}
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url); const code = url.searchParams.get('code'); const state = url.searchParams.get('state');
  if (url.searchParams.has('error') || !code) return failure(url, 'cancelled', request);
  const expected = cookie(request, 'lh_discord_oauth_state');
  if (!state || !expected || state.length > 128 || state !== expected) return failure(url, 'invalid_oauth_state', request);
  const clientId = String(env.DISCORD_CLIENT_ID || '').trim();
  const clientSecret = String(env.DISCORD_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) return failure(url, 'discord_not_configured', request);
  const redirectUri = `${url.origin}/api/auth/callback`;
  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri }) });
    if (!tokenRes.ok) return failure(url, 'token_exchange_failed', request);
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) return failure(url, 'token_exchange_failed', request);
    const userRes = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: 'application/json' } });
    if (!userRes.ok) return failure(url, 'user_fetch_failed', request);
    const user = await userRes.json();
    if (!/^\d{17,20}$/.test(String(user.id || ''))) return failure(url, 'invalid_discord_user', request);
    const id = String(user.id); const displayName = String(user.global_name || user.username || 'Discord User').slice(0, 100); const avatar = avatarUrl(user);
    const envAdmin = getAdminDiscordIds(env).includes(id);
    let role = envAdmin ? 'admin' : 'member';
    if (env.DB) role = await upsertDiscordUser(env.DB, { id, username: displayName, avatar, role, forceAdmin: envAdmin });
    const isAdmin = envAdmin || ['admin', 'founder'].includes(role);
    const isFounder = isFounderDiscordId(id, env);
    const token = await signToken({ username: displayName, discordId: id, avatarUrl: avatar, authType: 'discord', role: isFounder ? 'founder' : isAdmin ? 'admin' : 'member', iat: Date.now(), exp: Date.now() + 12 * 60 * 60 * 1000 }, env);
    const headers = new Headers({ Location: new URL('/', url.origin).toString(), 'Cache-Control': 'no-store' });
    headers.append('Set-Cookie', clearOAuthStateCookieHeader(request.url));
    headers.append('Set-Cookie', buildAdminCookieHeader(token, request.url));
    return new Response(null, { status: 302, headers });
  } catch {
    return failure(url, 'server_error', request);
  }
}
