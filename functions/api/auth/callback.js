/**
 * LogHorizon City — Cloudflare Pages Function: /api/auth/callback
 * Menukar OAuth2 code, mencatat/memperbarui user langsung di Cloudflare D1 (discord_users),
 * dan membuat token sesi CMS jika role === 'admin' atau ada di ADMIN_DISCORD_IDS
 */

import {
  buildAdminCookieHeader,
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
    const userId = String(user.id);
    const rawUsername = String(user.username || '').toLowerCase();
    const displayName = user.global_name || user.username;
    const avatarUrl = getDiscordAvatarUrl(user);
    const isFounder =
      isFounderDiscordId(userId) || rawUsername === '.odyssia' || rawUsername === 'odyssia';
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
    if (cmsToken) {
      headers.set('Set-Cookie', buildAdminCookieHeader(cmsToken, request.url));
    }
    return new Response(null, { status: 302, headers });
  } catch {
    return Response.redirect(`${url.origin}/?auth_error=server_error`, 302);
  }
}
