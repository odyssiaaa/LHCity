/** Discord OAuth2 authorization redirect. State is single-use, random, HttpOnly and SameSite=Lax. */
import {
  buildOAuthNextCookieHeader,
  buildOAuthStateCookieHeader,
  getDiscordRedirectUri,
  sanitizeNextPath,
} from '../../_auth.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.hostname.toLowerCase() === 'www.logcity.web.id') {
    return Response.redirect(`https://logcity.web.id/api/auth/discord${url.search}`, 302);
  }

  const clientId = String(env.DISCORD_CLIENT_ID || '').trim();
  const clientSecret = String(env.DISCORD_CLIENT_SECRET || '').trim();
  const sessionSecret = env.ADMIN_SESSION_SECRET || env.JWT_SECRET || clientSecret;
  if (!clientId || !clientSecret || String(sessionSecret || '').trim().length < 32) {
    return Response.redirect(new URL('/?auth_error=discord_not_configured', url.origin), 302);
  }

  const state = crypto.randomUUID();
  const redirectUri = getDiscordRedirectUri(request.url, env);
  if (/[\r\n]/.test(redirectUri)) {
    return Response.redirect(new URL('/?auth_error=invalid_redirect_uri', url.origin), 302);
  }

  const nextPath = sanitizeNextPath(url.searchParams.get('next'));
  const target = new URL('https://discord.com/oauth2/authorize');
  target.searchParams.set('client_id', clientId);
  target.searchParams.set('redirect_uri', redirectUri.trim());
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('scope', 'identify');
  target.searchParams.set('state', state);

  const headers = new Headers({
    Location: target.toString(),
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  });
  headers.append('Set-Cookie', buildOAuthStateCookieHeader(state, request.url));
  headers.append('Set-Cookie', buildOAuthNextCookieHeader(nextPath, request.url));

  return new Response(null, { status: 302, headers });
}
