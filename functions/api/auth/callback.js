/** Discord OAuth2 callback: validate state, exchange code server-side, and issue a signed HttpOnly session. */
import {
  SESSION_TTL_MS,
  buildAdminCookieHeader,
  clearOAuthStateCookieHeader,
  getAdminDiscordIds,
  getDiscordRedirectUri,
  isDiscordAdmin,
  isFounderDiscordId,
  signToken,
} from '../../_auth.js';
import {
  getUserSessionVersion,
  maskIpHint,
  upsertDiscordUser,
  upsertRegisteredUser,
  upsertUserSession,
} from '../../_db.js';

function cookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i >= 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function failure(url, code, request) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: new URL(`/?auth_error=${encodeURIComponent(code)}`, url.origin).toString(),
      'Cache-Control': 'no-store',
      'Set-Cookie': clearOAuthStateCookieHeader(request.url),
    },
  });
}

function avatarUrl(user) {
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`;
  }
  return `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(user.id) >> 22n) % 6}.png`;
}

async function logDiscordFailure(stage, response) {
  const detail = (await response.text()).slice(0, 1000);
  console.error(`[Discord OAuth] ${stage} returned HTTP ${response.status}: ${detail}`);
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = String(url.searchParams.get('code') || '').trim();
  const state = String(url.searchParams.get('state') || '').trim();
  if (url.searchParams.has('error') || !code) return failure(url, 'oauth_cancelled', request);

  const expected = cookie(request, 'lh_discord_oauth_state');
  if (!state || !expected || state.length > 128 || state !== expected) {
    return failure(url, 'invalid_oauth_state', request);
  }

  const clientId = String(env.DISCORD_CLIENT_ID || '').trim();
  const clientSecret = String(env.DISCORD_CLIENT_SECRET || '').trim();
  const redirectUri = String(getDiscordRedirectUri(request.url, env) || '').trim();
  if (!clientId || !clientSecret) return failure(url, 'discord_not_configured', request);
  if (!redirectUri || /[\r\n]/.test(redirectUri)) return failure(url, 'invalid_redirect_uri', request);

  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });
    if (!tokenRes.ok) {
      await logDiscordFailure('token_exchange_failed', tokenRes);
      return failure(url, 'token_exchange_failed', request);
    }

    let tokenData;
    try {
      tokenData = await tokenRes.json();
    } catch (error) {
      console.error('[Discord OAuth] token_exchange_invalid_json:', error?.message || error);
      return failure(url, 'token_exchange_invalid_json', request);
    }
    const accessToken = String(tokenData?.access_token || '').trim();
    if (!accessToken) {
      console.error('[Discord OAuth] token_exchange_missing_access_token');
      return failure(url, 'token_exchange_missing_access_token', request);
    }

    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!userRes.ok) {
      await logDiscordFailure('user_fetch_failed', userRes);
      return failure(url, 'user_fetch_failed', request);
    }

    let user;
    try {
      user = await userRes.json();
    } catch (error) {
      console.error('[Discord OAuth] user_response_invalid_json:', error?.message || error);
      return failure(url, 'user_response_invalid_json', request);
    }
    if (!/^\d{17,20}$/.test(String(user?.id || ''))) {
      console.error('[Discord OAuth] user_response_invalid_id');
      return failure(url, 'invalid_discord_user', request);
    }

    const id = String(user.id);
    const displayName = String(user.global_name || user.username || 'Discord User').slice(0, 100);
    const avatar = avatarUrl(user);
    const envAdmin = getAdminDiscordIds(env).includes(id);

    if (env.DB) {
      try {
        await upsertDiscordUser(env.DB, {
          id,
          username: displayName,
          avatar,
          role: envAdmin ? 'admin' : 'member',
          forceAdmin: envAdmin,
        });
        await upsertRegisteredUser(env.DB, {
          discordId: id,
          username: user.username || displayName,
          globalName: displayName,
          avatarUrl: avatar,
        });
      } catch (error) {
        console.error('[Discord OAuth] D1 user upsert failed; continuing with signed session:', error?.message || error);
      }
    }

    const isAdmin = envAdmin || await isDiscordAdmin(id, env);
    const isFounder = isFounderDiscordId(id, env);
    const sessionId = crypto.randomUUID();
    const sessionVersion = env.DB ? await getUserSessionVersion(env.DB, id) : 1;
    if (env.DB) {
      try {
        await upsertUserSession(env.DB, {
          sessionId,
          discordId: id,
          userAgent: request.headers.get('User-Agent') || '',
          ipHint: maskIpHint(request.headers.get('CF-Connecting-IP') || ''),
        });
      } catch (err) {
        console.warn('[Discord OAuth] Failed to record user session:', err?.message || err);
      }
    }
    const token = await signToken({
      username: displayName,
      discordId: id,
      avatarUrl: avatar,
      authType: 'discord',
      role: isFounder ? 'founder' : isAdmin ? 'admin' : 'member',
      sid: sessionId,
      sv: sessionVersion,
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
    }, env);
    const headers = new Headers({
      Location: new URL('/', url.origin).toString(),
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', clearOAuthStateCookieHeader(request.url));
    headers.append('Set-Cookie', buildAdminCookieHeader(token, request.url));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error('[Discord OAuth] callback_internal_error:', error?.stack || error?.message || error);
    return failure(url, 'callback_internal_error', request);
  }
}
