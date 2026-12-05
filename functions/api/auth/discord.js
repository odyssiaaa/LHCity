/** Discord OAuth2 authorization redirect. State is single-use, random, HttpOnly and SameSite=Lax. */
import { buildOAuthStateCookieHeader } from '../../_auth.js';
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const sessionSecret = env.ADMIN_SESSION_SECRET || env.JWT_SECRET || env.DISCORD_CLIENT_SECRET;
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || String(sessionSecret || '').trim().length < 32) {
    return Response.redirect(new URL('/?auth_error=discord_not_configured', url.origin), 302);
  }
  const state = crypto.randomUUID();
  const redirectUri = `${url.origin}/api/auth/callback`;
  const target = new URL('https://discord.com/oauth2/authorize');
  target.searchParams.set('client_id', env.DISCORD_CLIENT_ID);
  target.searchParams.set('redirect_uri', redirectUri);
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('scope', 'identify');
  target.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { Location: target.toString(), 'Cache-Control': 'no-store', 'Set-Cookie': buildOAuthStateCookieHeader(state, request.url) } });
}
