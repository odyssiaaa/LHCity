/**
 * LogHorizon City — Cloudflare Pages Function: /api/auth/callback
 * Menukar OAuth2 code, memeriksa ADMIN_DISCORD_IDS, dan membuat sesi Discord + CMS Admin
 */

import { getAdminDiscordIds, signToken, utf8ToBase64Url } from '../../_auth.js';

function getDiscordAvatarUrl(user) {
  if (user.avatar) {
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
  }
  const index = Number(BigInt(user.id) >> 22n) % 6;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const oauthError = url.searchParams.get('error');

  if (oauthError || !code) {
    return Response.redirect(`${url.origin}/?auth_error=cancelled`, 302);
  }

  const clientId = env.DISCORD_CLIENT_ID;
  const clientSecret = env.DISCORD_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return Response.redirect(`${url.origin}/?auth_error=discord_not_configured`, 302);
  }

  const redirectUri = `${url.origin}/api/auth/callback`;

  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      return Response.redirect(`${url.origin}/?auth_error=token_exchange_failed`, 302);
    }

    const tokenData = await tokenRes.json();
    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    });

    if (!userRes.ok) {
      return Response.redirect(`${url.origin}/?auth_error=user_fetch_failed`, 302);
    }

    const user = await userRes.json();
    const adminIds = getAdminDiscordIds(env);
    const isAdmin = adminIds.includes(String(user.id));

    let cmsToken = null;
    if (isAdmin) {
      cmsToken = await signToken(
        {
          username: user.global_name || user.username,
          discordId: String(user.id),
          authType: 'discord',
          iat: Date.now(),
          exp: Date.now() + 12 * 60 * 60 * 1000,
        },
        env
      );
    }

    const sessionPayload = {
      discordUser: {
        id: String(user.id),
        username: user.username,
        displayName: user.global_name || user.username,
        avatarUrl: getDiscordAvatarUrl(user),
      },
      isAdmin,
      cmsToken,
    };

    const encodedSession = utf8ToBase64Url(JSON.stringify(sessionPayload));
    return Response.redirect(`${url.origin}/#discord_auth=${encodedSession}`, 302);
  } catch {
    return Response.redirect(`${url.origin}/?auth_error=server_error`, 302);
  }
}
