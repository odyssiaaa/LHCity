/**
 * LogHorizon City — Cloudflare Pages Function: /api/site-data
 * Membaca konfigurasi CMS dari Cloudflare D1 (env.DB) dengan isolasi data sensitif:
 * - Pengunjung publik hanya menerima data publik (tanpa discordUsers).
 * - Admin terautentikasi (Bearer token valid) menerima data lengkap termasuk discordUsers.
 */

import { getAdminDiscordIds, verifyTokenPayload } from '../_auth.js';
import { getSiteDataFromDb } from '../_db.js';

function noStoreJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}

async function isAuthorizedAdminRequest(request, siteData, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return false;

  const payload = await verifyTokenPayload(bearer, env);
  if (!payload) return false;

  if (payload.authType !== 'discord') {
    return true;
  }

  const uid = String(payload.discordId || '');
  if (getAdminDiscordIds(env).includes(uid)) return true;

  const list = Array.isArray(siteData?.discordUsers) ? siteData.discordUsers : [];
  return Boolean(list.find((u) => String(u.id) === uid && u.role === 'admin'));
}

export async function onRequestGet({ request, env }) {
  try {
    let data = null;
    let source = 'static-fallback';

    if (env.DB) {
      data = await getSiteDataFromDb(env.DB, request, env);
      if (data) {
        source = 'd1';
      }
    }

    if (!data) {
      const url = new URL(request.url);
      const staticUrl = `${url.origin}/data/site-data.json`;
      const res = env.ASSETS
        ? await env.ASSETS.fetch(new Request(staticUrl))
        : await fetch(staticUrl);

      if (!res.ok) {
        return noStoreJson({ error: 'Gagal memuat data website.', _source: 'error' }, res.status);
      }
      data = await res.json();
    }

    const isAdmin = await isAuthorizedAdminRequest(request, data, env);
    if (!isAdmin) {
      const publicPayload = { ...data, _source: source };
      delete publicPayload.discordUsers;
      return noStoreJson(publicPayload, 200);
    }

    return noStoreJson({ ...data, _source: source }, 200);
  } catch (err) {
    return noStoreJson(
      { error: `Kesalahan server saat membaca data: ${err.message}`, _source: 'error' },
      500
    );
  }
}
