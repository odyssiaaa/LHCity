/**
 * LogHorizon City — Cloudflare Pages Function: /api/auth/discord
 * Mengarahkan pengguna ke halaman otorisasi Discord OAuth2 (scope: identify)
 */

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const clientId = env.DISCORD_CLIENT_ID;

  if (!clientId) {
    return Response.redirect(`${url.origin}/?auth_error=discord_not_configured`, 302);
  }

  const redirectUri = `${url.origin}/api/auth/callback`;
  const authUrl = new URL('https://discord.com/api/oauth2/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'identify');

  return Response.redirect(authUrl.toString(), 302);
}
