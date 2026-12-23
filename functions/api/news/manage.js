/**
 * LogHorizon City — Cloudflare Pages Function: /api/news/manage
 * API Redaksi LHNews (Khusus Jurnalis is_lhnews=1 atau Founder/Owner): GET semua artikel + draft, POST, PUT, DELETE.
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyNewsroomRequestSession,
} from '../../_auth.js';
import { purgeSiteDataCache } from '../../_cache.js';
import {
  deleteCityNews,
  getCityNewsFromDb,
  recordAdminAuditLog,
  upsertCityNews,
} from '../../_db.js';

function buildNewsStats(articles = []) {
  return articles.reduce(
    (acc, a) => {
      acc.total += 1;
      if (a.status === 'draft') acc.draft += 1;
      else acc.published += 1;
      acc.totalViews += Number(a.views || 0);
      return acc;
    },
    { total: 0, published: 0, draft: 0, totalViews: 0 }
  );
}

export async function onRequestGet({ request, env }) {
  try {
    const auth = await verifyNewsroomRequestSession(request, env);
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
    }

    const articles = await getCityNewsFromDb(env.DB, { onlyPublished: false, limit: 100 });
    return jsonResponse({
      success: true,
      isOwner: Boolean(auth.staffProfile?.isOwner),
      currentDiscordId: auth.payload.discordId,
      authorIcName: auth.staffProfile?.profile?.ic_name || auth.payload?.username || 'Redaksi LHNews',
      authorRoleTitle: auth.staffProfile?.isOwner ? 'Pemimpin Redaksi / Founder' : 'Pewarta Berita Kota LOGHORIZON CITY',
      stats: buildNewsStats(articles),
      articles,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat daftar artikel redaksi.' }, 500);
  }
}

async function handleUpsertNews(request, env, waitUntil, isUpdate = false) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }
  const auth = await verifyNewsroomRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const actor = {
      discordId: auth.payload.discordId,
      username: auth.payload.username,
      icName: auth.staffProfile?.profile?.ic_name || '',
      isOwner: Boolean(auth.staffProfile?.isOwner),
    };
    const article = await upsertCityNews(env.DB, body, actor);
    await purgeSiteDataCache(request, waitUntil);
    const articles = await getCityNewsFromDb(env.DB, { onlyPublished: false, limit: 100 });
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: actor.discordId,
      actorName: actor.username,
      actorRole: actor.isOwner ? 'Founder / Owner' : 'Jurnalis LHNews',
      actionType: isUpdate ? 'NEWS_UPDATE' : 'NEWS_CREATE',
      target: `news:#${article.id}`,
      summary: `${isUpdate ? 'Memperbarui' : 'Menerbitkan'} berita LHNews "${article.title}" (${article.status})`,
      source: 'newsroom',
    });
    return jsonResponse({
      success: true,
      message: article.status === 'draft' ? `Draft "${article.title}" disimpan.` : `Berita "${article.title}" berhasil diterbitkan!`,
      article,
      stats: buildNewsStats(articles),
      articles,
    }, isUpdate ? 200 : 201);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan berita.' }, 400);
  }
}

export async function onRequestPost({ request, env, waitUntil }) {
  return handleUpsertNews(request, env, waitUntil, false);
}

export async function onRequestPut({ request, env, waitUntil }) {
  return handleUpsertNews(request, env, waitUntil, true);
}

export async function onRequestDelete({ request, env, waitUntil }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  let body = null;
  try {
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json();
    }
  } catch {}
  const auth = await verifyNewsroomRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id') || body?.id);
  try {
    await deleteCityNews(env.DB, id, {
      discordId: auth.payload.discordId,
      isOwner: Boolean(auth.staffProfile?.isOwner),
    });
    await purgeSiteDataCache(request, waitUntil);
    const articles = await getCityNewsFromDb(env.DB, { onlyPublished: false, limit: 100 });
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: auth.staffProfile?.isOwner ? 'Founder / Owner' : 'Jurnalis LHNews',
      actionType: 'NEWS_DELETE',
      target: `news:#${id}`,
      summary: `Menghapus artikel berita LHNews #${id}`,
      source: 'newsroom',
    });
    return jsonResponse({
      success: true,
      message: 'Artikel berita dihapus.',
      stats: buildNewsStats(articles),
      articles,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus artikel.' }, 400);
  }
}
