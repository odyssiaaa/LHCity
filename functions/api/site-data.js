/**
 * LogHorizon City — Cloudflare Pages Function: /api/site-data
 * Membaca konfigurasi CMS dari Cloudflare D1 (env.DB) dengan fallback ke ./data/site-data.json
 */

import { getSiteDataFromDb } from '../_db.js';

function noStoreJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

export async function onRequestGet({ request, env }) {
  try {
    if (env.DB) {
      const dbData = await getSiteDataFromDb(env.DB, request, env);
      if (dbData) {
        return noStoreJson(dbData, 200);
      }
    }

    // Fallback ke file statis jika binding D1 belum disetel
    const url = new URL(request.url);
    const staticUrl = `${url.origin}/data/site-data.json`;
    const res = env.ASSETS
      ? await env.ASSETS.fetch(new Request(staticUrl))
      : await fetch(staticUrl);

    if (!res.ok) {
      return noStoreJson({ error: 'Gagal memuat data website.' }, res.status);
    }

    const staticData = await res.json();
    return noStoreJson(staticData, 200);
  } catch (err) {
    return noStoreJson(
      { error: `Kesalahan server saat membaca data: ${err.message}` },
      500
    );
  }
}
