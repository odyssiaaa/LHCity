/**
 * LogHorizon City — Cloudflare Pages Function: /api/discord-avatars
 * Mengambil foto profil (PP) Discord terbaru untuk jajaran Tim Pengelola
 */

import { jsonResponse } from '../_auth.js';

function buildAvatarUrl(user) {
  if (user.avatar) {
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
  }
  const index = Number(BigInt(user.id) >> 22n) % 6;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  let siteData = null;

  try {
    const dataUrl = `${url.origin}/data/site-data.json`;
    const res = env.ASSETS
      ? await env.ASSETS.fetch(new Request(dataUrl))
      : await fetch(dataUrl);
    if (res.ok) {
      siteData = await res.json();
    }
  } catch {
    siteData = null;
  }

  if (!siteData) {
    return jsonResponse({ avatars: {} }, 200, { 'Cache-Control': 'public, max-age=300' });
  }

  const ids = new Set();
  (siteData.divisionHeads || []).forEach((h) => {
    if (h.discordId && /^\d{17,20}$/.test(String(h.discordId).trim())) {
      ids.add(String(h.discordId).trim());
    }
  });
  (siteData.staff || []).forEach((s) => {
    if (s.discordId && /^\d{17,20}$/.test(String(s.discordId).trim())) {
      ids.add(String(s.discordId).trim());
    }
  });

  const botToken = env.DISCORD_BOT_TOKEN;
  if (!botToken || ids.size === 0) {
    return jsonResponse({ avatars: {} }, 200, { 'Cache-Control': 'public, max-age=3600' });
  }

  const avatars = {};
  await Promise.all(
    Array.from(ids).map(async (id) => {
      try {
        const uRes = await fetch(`https://discord.com/api/v10/users/${id}`, {
          headers: {
            Authorization: `Bot ${botToken}`,
          },
        });
        if (!uRes.ok) return;
        const user = await uRes.json();
        avatars[id] = buildAvatarUrl(user);
      } catch {
        // Abaikan jika gagal mengambil satu user
      }
    })
  );

  return jsonResponse({ avatars }, 200, { 'Cache-Control': 'public, max-age=3600' });
}
