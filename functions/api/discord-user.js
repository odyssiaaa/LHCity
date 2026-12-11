/**
 * LogHorizon City — Cloudflare Pages Function: /api/discord-user
 * Mengambil profil & URL avatar Discord asli dari D1 discord_users atau Discord Bot API (DISCORD_BOT_TOKEN).
 */

import { isAllowedOriginRequest, jsonResponse, verifyAdminRequestSession } from '../_auth.js';
import { ensureTables } from '../_db.js';

function buildDiscordAvatarUrl(user) {
  if (!user || !user.id) return '';
  if (user.avatar) {
    const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
  }
  try {
    const index = Number(BigInt(user.id) >> 22n) % 6;
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    return '';
  }
}

export async function resolveDiscordProfiles(ids = [], env = {}) {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => String(id || '').trim())
        .filter((id) => /^\d{17,20}$/.test(id))
    )
  );

  const profiles = {};
  if (cleanIds.length === 0) return profiles;

  // 1. Cek cache tabel discord_users di D1 terlebih dahulu
  if (env.DB) {
    try {
      await ensureTables(env.DB);
      const { results } = await env.DB
        .prepare('SELECT id, username, avatar FROM discord_users')
        .all();
      (Array.isArray(results) ? results : []).forEach((row) => {
        const id = String(row?.id || '').trim();
        if (cleanIds.includes(id)) {
          profiles[id] = {
            id,
            username: row.username || '',
            displayName: row.username || '',
            avatarUrl: row.avatar || '',
          };
        }
      });
    } catch {
      // Abaikan error query D1
    }
  }

  // 2. Jika DISCORD_BOT_TOKEN tersedia, ambil data profil & avatar terbaru langsung dari Discord API
  if (env.DISCORD_BOT_TOKEN) {
    await Promise.all(
      cleanIds.map(async (id) => {
        try {
          const res = await fetch(`https://discord.com/api/v10/users/${id}`, {
            headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
          });
          if (!res.ok) return;
          const user = await res.json();
          const avatarUrl = buildDiscordAvatarUrl(user);
          profiles[id] = {
            id,
            username: user.username || profiles[id]?.username || '',
            displayName: user.global_name || user.username || profiles[id]?.displayName || '',
            avatarUrl: avatarUrl || profiles[id]?.avatarUrl || '',
          };
        } catch {
          // Abaikan error per-user
        }
      })
    );
  }

  return profiles;
}

export async function onRequestGet({ request, env }) {
  const auth = await verifyAdminRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  const idsParam = url.searchParams.get('ids') || '';
  const ids = [id, ...idsParam.split(',')].filter(Boolean);

  if (ids.length === 0) {
    return jsonResponse({ success: false, message: 'Parameter id atau ids wajib diisi.' }, 400);
  }

  const users = await resolveDiscordProfiles(ids, env);
  return jsonResponse({ success: true, users });
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  const ids = Array.isArray(body?.ids) ? body.ids : body?.id ? [body.id] : [];
  const users = await resolveDiscordProfiles(ids, env);
  return jsonResponse({ success: true, users, hasBotToken: Boolean(env.DISCORD_BOT_TOKEN) });
}
