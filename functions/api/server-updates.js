/**
 * LogHorizon City — Cloudflare Pages Function: /api/server-updates
 * CRUD API untuk Catatan Pembaruan Kota (GET publik & POST/PUT/DELETE khusus Admin/Owner).
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  createServerUpdate,
  deleteServerUpdate,
  getDefaultSiteData,
  getServerUpdatesFromDb,
  normalizeServerUpdate,
  normalizeServerUpdateCategory,
  updateServerUpdate,
} from '../_db.js';

function sortUpdates(list = []) {
  return [...list].sort((a, b) => {
    const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    const timeDiff = Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);
    if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
    return Number(b.id || 0) - Number(a.id || 0);
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const category = url.searchParams.get('category') || '';
  const limitParam = Number(url.searchParams.get('limit') || 50);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(200, Math.round(limitParam)) : 50;

  let items = [];
  let source = 'd1';

  if (env.DB) {
    try {
      items = await getServerUpdatesFromDb(env.DB, { category, limit });
    } catch {
      source = 'fallback';
    }
  } else {
    source = 'fallback';
  }

  if (source === 'fallback') {
    const defaults = getDefaultSiteData();
    const rawList = Array.isArray(defaults?.serverUpdates) ? defaults.serverUpdates : [];
    const cleanCat = String(category || '').trim();
    const hasFilter = Boolean(cleanCat && cleanCat.toLowerCase() !== 'semua' && cleanCat.toLowerCase() !== 'all');
    const targetCat = hasFilter ? normalizeServerUpdateCategory(cleanCat) : '';
    items = sortUpdates(rawList.map((entry) => normalizeServerUpdate(entry)))
      .filter((entry) => !hasFilter || entry.category === targetCat)
      .slice(0, limit);
  }

  return jsonResponse({
    success: true,
    source,
    items,
  });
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

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const item = await createServerUpdate(env.DB, body);
    const items = await getServerUpdatesFromDb(env.DB, { limit: 100 });
    return jsonResponse(
      {
        success: true,
        message: 'Catatan pembaruan berhasil dipublikasikan.',
        item,
        items,
      },
      201
    );
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan catatan pembaruan.' }, 400);
  }
}

export async function onRequestPut({ request, env }) {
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

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const item = await updateServerUpdate(env.DB, body?.id, body);
    const items = await getServerUpdatesFromDb(env.DB, { limit: 100 });
    return jsonResponse({
      success: true,
      message: 'Catatan pembaruan berhasil diperbarui.',
      item,
      items,
    });
  } catch (err) {
    const msg = err?.message || 'Gagal memperbarui catatan pembaruan.';
    const status = /tidak ditemukan/i.test(msg) ? 404 : 400;
    return jsonResponse({ success: false, message: msg }, status);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  const url = new URL(request.url);
  let body = null;
  try {
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json();
    }
  } catch {
    body = null;
  }

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  const id = Number(url.searchParams.get('id') || body?.id);
  try {
    await deleteServerUpdate(env.DB, id);
    const items = await getServerUpdatesFromDb(env.DB, { limit: 100 });
    return jsonResponse({
      success: true,
      message: 'Catatan pembaruan berhasil dihapus.',
      items,
    });
  } catch (err) {
    const msg = err?.message || 'Gagal menghapus catatan pembaruan.';
    const status = /tidak ditemukan/i.test(msg) ? 404 : 400;
    return jsonResponse({ success: false, message: msg }, status);
  }
}
