/**
 * LogHorizon City — Cloudflare Pages Function: /api/discord-avatars
 * Mengambil foto profil (PP) Discord terbaru dari D1 + Discord Bot API untuk jajaran Tim Pengelola.
 */

import { jsonResponse } from '../_auth.js';
import { getDefaultSiteData, getSiteDataFromDb } from '../_db.js';

function buildAvatarUrl(user) {
  if (user && user.avatar) {
    const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
  }
  if (user && user.id) {
    try {
      const index = Number(BigInt(user.id) >> 22n) % 6;
      return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
    } catch {
      return '';
    }
  }
  return '';
}

export async function onRequestGet({ request, env }) {
  try {
  const url = new URL(request.url);
  let siteData = null;

  if (env.DB) {
    try {
      siteData = await getSiteDataFromDb(env.DB, { includeAdminData: false });
    } catch {
      siteData = null;
    }
  }

  if (!siteData) {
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
  }

  if (!siteData) {
    siteData = getDefaultSiteData();
  }

  const allowedStaffIds = new Set();
  const avatars = {};

  (siteData.staff || []).forEach((s) => {
    const id = String(s?.discordId || '').trim();
    if (/^\d{17,20}$/.test(id)) {
      allowedStaffIds.add(id);
      if (s.avatar && /^https:\/\//i.test(String(s.avatar))) {
        avatars[id] = String(s.avatar);
      }
    }
  });

  (siteData.divisionHeads || []).forEach((h) => {
    const id = String(h?.discordId || '').trim();
    if (/^\d{17,20}$/.test(id)) {
      allowedStaffIds.add(id);
      if (h.avatar && /^https:\/\//i.test(String(h.avatar)) && !avatars[id]) {
        avatars[id] = String(h.avatar);
      }
    }
  });

  const ids = new Set(allowedStaffIds);
  const requestedIds = String(url.searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{17,20}$/.test(s) && allowedStaffIds.has(s))
    .slice(0, 25);
  if (requestedIds.length > 0) {
    ids.clear();
    requestedIds.forEach((id) => ids.add(id));
  }

  const botToken = env.DISCORD_BOT_TOKEN;
  if (botToken && ids.size > 0) {
    await Promise.all(
      Array.from(ids).slice(0, 25).map(async (id) => {
        try {
          const uRes = await fetch(`https://discord.com/api/v10/users/${id}`, {
            headers: {
              Authorization: `Bot ${botToken}`,
            },
          });
          if (!uRes.ok) return;
          const user = await uRes.json();
          const built = buildAvatarUrl(user);
          if (built) avatars[id] = built;
        } catch {
          // Abaikan jika gagal mengambil satu user
        }
      })
    );
  }

  return jsonResponse({ avatars }, 200, { 'Cache-Control': 'no-store, no-cache, must-revalidate' });
  } catch (err) {
    return jsonResponse({ avatars: {}, success: false, message: err?.message || 'Gagal memuat avatar Discord.' }, 500);
  }
}
