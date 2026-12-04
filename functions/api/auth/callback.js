/**
 * LogHorizon City — Cloudflare Pages Function: /api/auth/callback
 * Menukar OAuth2 code, mencatat/memperbarui user langsung di Cloudflare D1 (discord_users),
 * dan membuat token sesi CMS jika role === 'admin' atau ada di ADMIN_DISCORD_IDS
 */

import {
  buildAdminCookieHeader,
  clearOAuthStateCookieHeader,
  getAdminDiscordIds,
  isFounderDiscordId,
  signToken,
  utf8ToBase64Url,
} from '../../_auth.js';
import { upsertDiscordUser } from '../../_db.js';

function getDiscordAvatarUrl(user) {
  if (user.avatar) {
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
  }
  const index = Number(BigInt(user.id) >> 22n) % 6;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

function getCookie(request, name) {
  const cookies = request.headers.get('Cookie') || '';
  for (const cookie of cookies.split(';')) {
    const index = cookie.indexOf('=');
    if (index >= 0 && cookie.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(cookie.slice(index + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

function redirectToAuthError(origin, reason) {
  const headers = new Headers({ Location: `${origin}/?auth_error=${encodeURIComponent(reason)}` });
  headers.set('Set-Cookie', clearOAuthStateCookieHeader());
  return new Response(null, { status: 302, headers });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const oauthError = url.searchParams.get('error');
  const state = url.searchParams.get('state');

  if (oauthError || !code) {
    return redirectToAuthError(url.origin, 'cancelled');
  }

  const expectedState = getCookie(request, 'lh_discord_oauth_state');
  if (!state || !expectedState || state !== expectedState) {
    return redirectToAuthError(url.origin, 'invalid_oauth_state');
  }

  const clientId = env.DISCORD_CLIENT_ID;
  const clientSecret = env.DISCORD_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return redirectToAuthError(url.origin, 'discord_not_configured');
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
      return redirectToAuthError(url.origin, 'token_exchange_failed');
    }

    const tokenData = await tokenRes.json();
    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    });

    if (!userRes.ok) {
      return redirectToAuthError(url.origin, 'user_fetch_failed');
    }

    const user = await userRes.json();
    const userId = String(user.id);
    const displayName = user.global_name || user.username;
    const avatarUrl = getDiscordAvatarUrl(user);
    const isFounder = isFounderDiscordId(userId);
    const isEnvAdmin = isFounder || getAdminDiscordIds(env).includes(userId);
    let userRole = isEnvAdmin ? 'admin' : 'member';

    // Catat atau perbarui user di tabel discord_users pada Cloudflare D1 (env.DB)
    if (env.DB) {
      try {
        userRole = await upsertDiscordUser(env.DB, {
          id: userId,
          username: displayName,
          avatar: avatarUrl,
          role: userRole,
          forceAdmin: isEnvAdmin,
        });
      } catch {
        // Tetap lanjutkan login meskipun pencatatan D1 gagal sementara
      }
    }

    const isAdmin = userRole === 'admin' || isEnvAdmin;
    let cmsToken = null;
    if (isAdmin) {
      cmsToken = await signToken(
        {
          username: displayName,
          discordId: userId,
          authType: 'discord',
          role: isFounder ? 'founder' : 'admin',
          isFounder,
          iat: Date.now(),
          exp: Date.now() + 12 * 60 * 60 * 1000,
        },
        env
      );
    }

    const sessionPayload = {
      discordUser: {
        id: userId,
        username: user.username,
        displayName,
        avatarUrl,
        role: isFounder ? 'founder' : isAdmin ? 'admin' : 'member',
      },
      isFounder,
      isAdmin,
      cmsToken,
    };

    const encodedSession = utf8ToBase64Url(JSON.stringify(sessionPayload));
    const headers = new Headers({ Location: `${url.origin}/#discord_auth=${encodedSession}` });
    headers.set('Set-Cookie', clearOAuthStateCookieHeader());
    if (cmsToken) {
      headers.append('Set-Cookie', buildAdminCookieHeader(cmsToken, request.url));
    }
    return new Response(null, { status: 302, headers });
  } catch {
    return redirectToAuthError(url.origin, 'server_error');
  }
}
