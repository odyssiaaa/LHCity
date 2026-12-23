/**
 * LogHorizon City — Cloudflare Pages Function: /api/news
 * API Koran Digital LHNews publik: daftar berita terbit (GET), baca artikel + views terdeduplikasi (GET ?slug=), & reaksi warga anti-spam (POST).
 */

import {
  extractTokenFromRequest,
  isAllowedOriginRequest,
  isCitizenSessionPayload,
  jsonResponse,
  sha256Hex,
  verifyTokenPayload,
} from '../../_auth.js';
import {
  getCityNewsByIdOrSlug,
  getCityNewsFromDb,
  getUserNewsReaction,
  recordUniqueCityNewsView,
  stripPublicNewsFields,
  toggleCityNewsReaction,
} from '../../_db.js';

const VALID_REACTIONS = new Set(['like', 'shock', 'laugh']);

async function resolveNewsActorKey(request, env) {
  const token = extractTokenFromRequest(request);
  if (token) {
    const payload = await verifyTokenPayload(token, env);
    if (isCitizenSessionPayload(payload)) {
      return { userKey: `${payload.authType}:${payload.discordId}`, isAuthenticated: true };
    }
  }
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const ua = String(request.headers.get('User-Agent') || '').slice(0, 160);
  const hash = await sha256Hex(`lhc-news-v1|${ip}|${ua}`);
  return { userKey: `guest:${hash.slice(0, 32)}`, isAuthenticated: false };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }
  try {
    const url = new URL(request.url);
    const slugOrId = String(url.searchParams.get('slug') || url.searchParams.get('id') || '').trim();

    if (slugOrId) {
      const article = await getCityNewsByIdOrSlug(env.DB, slugOrId, { onlyPublished: true });
      if (!article) {
        return jsonResponse({ success: false, message: 'Artikel berita tidak ditemukan.' }, 404);
      }
      const { userKey } = await resolveNewsActorKey(request, env);
      const [viewRes, userReaction] = await Promise.all([
        recordUniqueCityNewsView(env.DB, article.id, userKey),
        getUserNewsReaction(env.DB, article.id, userKey),
      ]);
      return jsonResponse({
        success: true,
        article: {
          ...stripPublicNewsFields(article),
          views: Number.isFinite(viewRes?.views) ? viewRes.views : article.views,
          userReaction,
        },
        userReaction,
      }, 200, { 'Cache-Control': 'no-store, no-cache, must-revalidate' });
    }

    const category = String(url.searchParams.get('category') || '').trim();
    const query = String(url.searchParams.get('q') || url.searchParams.get('search') || '').trim();
    const limit = Number(url.searchParams.get('limit') || 50);

    const rawArticles = await getCityNewsFromDb(env.DB, {
      onlyPublished: true,
      category,
      query,
      limit,
    });
    const articles = rawArticles.map(stripPublicNewsFields);

    return jsonResponse({
      success: true,
      articles,
      breaking: articles.filter((a) => a.is_breaking),
    }, 200, { 'Cache-Control': 'no-store, no-cache, must-revalidate' });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat berita LHNews.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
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

  const { userKey } = await resolveNewsActorKey(request, env);

  try {
    if (action === 'view') {
      const viewRes = await recordUniqueCityNewsView(env.DB, id, userKey);
      return jsonResponse({ success: true, views: viewRes.views, counted: Boolean(viewRes.counted) });
    }
    if (action === 'react') {
      const reaction = String(body?.reaction || '').trim().toLowerCase();
      if (!VALID_REACTIONS.has(reaction)) {
        return jsonResponse({ success: false, message: 'Jenis reaksi tidak valid (hanya like, shock, laugh).' }, 400);
      }
      const res = await toggleCityNewsReaction(env.DB, id, userKey, reaction);
      return jsonResponse({
        success: true,
        reactions: res.reactions,
        userReaction: res.userReaction,
        message: res.userReaction ? 'Reaksi Anda dicatat.' : 'Reaksi Anda dibatalkan.',
      });
    }
    return jsonResponse({ success: false, message: 'Aksi tidak dikenali.' }, 400);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memproses interaksi berita.' }, 400);
  }
}
