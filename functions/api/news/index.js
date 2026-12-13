/**
 * LogHorizon City — Cloudflare Pages Function: /api/news
 * API Koran Digital LHNews publik: daftar berita terbit (GET), baca artikel + views++ (GET ?slug=), & reaksi warga (POST).
 */

import { jsonResponse } from '../../_auth.js';
import {
  getCityNewsByIdOrSlug,
  getCityNewsFromDb,
  incrementCityNewsReaction,
  incrementCityNewsViews,
} from '../../_db.js';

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
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }
  const url = new URL(request.url);
  const slugOrId = String(url.searchParams.get('slug') || url.searchParams.get('id') || '').trim();

  if (slugOrId) {
    const article = await getCityNewsByIdOrSlug(env.DB, slugOrId, { onlyPublished: true });
    if (!article) {
      return noStoreJson({ success: false, message: 'Artikel berita tidak ditemukan.' }, 404);
    }
    const nextViews = await incrementCityNewsViews(env.DB, article.id);
    return noStoreJson({
      success: true,
      article: {
        ...article,
        views: nextViews || article.views + 1,
      },
    });
  }

  const category = String(url.searchParams.get('category') || '').trim();
  const query = String(url.searchParams.get('q') || url.searchParams.get('search') || '').trim();
  const limit = Number(url.searchParams.get('limit') || 50);

  const articles = await getCityNewsFromDb(env.DB, {
    onlyPublished: true,
    category,
    query,
    limit,
  });

  return noStoreJson({
    success: true,
    articles,
    breaking: articles.filter((a) => a.is_breaking),
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const action = String(body?.action || '').trim().toLowerCase();
  const id = Number(body?.id || 0);
  if (!Number.isFinite(id) || id <= 0) {
    return jsonResponse({ success: false, message: 'ID berita tidak valid.' }, 400);
  }

  try {
    if (action === 'view') {
      const views = await incrementCityNewsViews(env.DB, id);
      return noStoreJson({ success: true, views });
    }
    if (action === 'react') {
      const reaction = String(body?.reaction || '').trim().toLowerCase();
      const reactions = await incrementCityNewsReaction(env.DB, id, reaction);
      return noStoreJson({ success: true, reactions });
    }
    return jsonResponse({ success: false, message: 'Aksi tidak dikenali.' }, 400);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memproses interaksi berita.' }, 400);
  }
}
