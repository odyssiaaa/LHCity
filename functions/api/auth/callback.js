/**
 * LogHorizon City — Cloudflare Pages Function: /api/auth/callback
 * Menukar OAuth2 code, mencatat/memperbarui user di data/site-data.json (discordUsers),
 * dan membuat token sesi CMS jika role === 'admin' atau ada di ADMIN_DISCORD_IDS
 */

import {
  base64ToUtf8,
  DEFAULT_ADMIN_IDS,
  getAdminDiscordIds,
  signToken,
  utf8ToBase64,
  utf8ToBase64Url,
} from '../../_auth.js';

const GITHUB_OWNER = 'odyssiaaa';
const GITHUB_REPO = 'LHCity';
const FILE_PATH = 'data/site-data.json';
const TARGET_BRANCH = 'main';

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
    const isDefaultFounderDiscord =
      DEFAULT_ADMIN_IDS.includes(userId) || rawUsername === '.odyssia' || rawUsername === 'odyssia';
    const isEnvAdmin = isDefaultFounderDiscord || getAdminDiscordIds(env).includes(userId);
    let userRole = isEnvAdmin ? 'admin' : 'member';

    // Catat atau perbarui user di data/site-data.json (discordUsers) via GitHub API
    if (env.GITHUB_TOKEN) {
      const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${FILE_PATH}`;
      const ghHeaders = {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'LogHorizon-City-OAuth',
        'Content-Type': 'application/json',
      };

      try {
        const getRes = await fetch(`${apiUrl}?ref=${TARGET_BRANCH}`, {
          method: 'GET',
          headers: ghHeaders,
        });

        if (getRes.ok) {
          const existingFile = await getRes.json();
          const siteData = JSON.parse(base64ToUtf8(existingFile.content));
          if (!Array.isArray(siteData.discordUsers)) {
            siteData.discordUsers = [];
          }

          const nowIso = new Date().toISOString();
          const existingUser = siteData.discordUsers.find((u) => String(u.id) === userId);

          if (existingUser) {
            existingUser.username = displayName;
            existingUser.avatar = avatarUrl;
            existingUser.lastLogin = nowIso;
            if (isEnvAdmin) {
              existingUser.role = 'admin';
            }
            userRole = existingUser.role === 'admin' ? 'admin' : 'member';
          } else {
            siteData.discordUsers.push({
              id: userId,
              username: displayName,
              avatar: avatarUrl,
              role: userRole,
              lastLogin: nowIso,
            });
          }

          await fetch(apiUrl, {
            method: 'PUT',
            headers: ghHeaders,
            body: JSON.stringify({
              message: `Auth: Update Discord user login (${user.username})`,
              content: utf8ToBase64(JSON.stringify(siteData, null, 2) + '\n'),
              sha: existingFile.sha,
              branch: TARGET_BRANCH,
            }),
          });
        }
      } catch {
        // Tetap lanjutkan login meskipun pencatatan GitHub gagal sementara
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
          role: 'admin',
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
        role: isAdmin ? 'admin' : 'member',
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
