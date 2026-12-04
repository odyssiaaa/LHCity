/**
 * LogHorizon City — Cloudflare Pages Function: /api/top-spenders
 * CRUD & Leaderboard API untuk Hall of Fame Top Spender (GET/POST/PUT/DELETE).
 */

import {
  getAdminDiscordIds,
  isAllowedOriginRequest,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';
import {
  ensureTables,
  getDefaultSiteData,
  getTopSpendersFromDb,
  normalizeTopSpender,
} from '../_db.js';

async function verifyAdminRequest(request, env, body = null) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearer || String((body && body.token) || (body && body.adminToken) || '');
  if (!token) {
    return { ok: false, status: 401, message: 'Unauthorized: Token admin diperlukan.' };
  }

  const payload = await verifyTokenPayload(token, env);
  if (!payload) {
    return { ok: false, status: 401, message: 'Unauthorized: Sesi admin tidak valid atau berakhir.' };
  }

  if (payload.authType === 'discord') {
    const uid = String(payload.discordId || '');
    const isEnvAdmin = getAdminDiscordIds(env).includes(uid);
    let isDbAdmin = false;
    if (!isEnvAdmin && env.DB) {
      try {
        const row = await env.DB
          .prepare('SELECT role FROM discord_users WHERE id = ? LIMIT 1')
          .bind(uid)
          .first();
        isDbAdmin = Boolean(row && row.role === 'admin');
      } catch {
        // ignore
      }
    }
    if (!isEnvAdmin && !isDbAdmin) {
      return { ok: false, status: 403, message: 'Akses ditolak. Role Discord Anda bukan Admin.' };
    }
  }

  return { ok: true, payload };
}

function addRanksAndMask(list, includePrivate = false, limit = 10) {
  const sorted = [...list].sort((a, b) => {
    const diff = Number(b.total_donasi || 0) - Number(a.total_donasi || 0);
    if (diff !== 0) return diff;
    const orderDiff = Number(a.sort_order || 0) - Number(b.sort_order || 0);
    if (orderDiff !== 0) return orderDiff;
    return Number(a.id || 0) - Number(b.id || 0);
  });

  const sliced = limit > 0 ? sorted.slice(0, limit) : sorted;
  return sliced.map((item, idx) => {
    const masked = !includePrivate && item.is_anonymous;
    return {
      ...item,
      rank: idx + 1,
      nama_ic: masked ? 'Anonymous Sultan' : item.nama_ic,
      discord_username: masked ? 'Disamarkan' : item.discord_username,
      avatar: masked ? '' : item.avatar || '',
    };
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const periodeParam = url.searchParams.get('periode') || 'all';
  const limitParam = Number(url.searchParams.get('limit') || 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(50, limitParam) : 10;

  let isAdmin = false;
  if (request.headers.get('Authorization')) {
    const auth = await verifyAdminRequest(request, env);
    isAdmin = auth.ok;
  }

  let allItems = [];
  let source = 'd1';

  if (env.DB) {
    try {
      allItems = await getTopSpendersFromDb(env.DB);
    } catch {
      source = 'fallback';
    }
  } else {
    source = 'fallback';
  }

  if (source === 'fallback') {
    const defaults = getDefaultSiteData();
    allItems = Array.isArray(defaults?.topSpenders)
      ? defaults.topSpenders.map((item) => normalizeTopSpender(item))
      : [];
  }

  const monthly = addRanksAndMask(
    allItems.filter((i) => i.periode !== 'all_time'),
    isAdmin,
    limit
  );
  const allTime = addRanksAndMask(
    allItems.filter((i) => i.periode === 'all_time'),
    isAdmin,
    limit
  );

  const items =
    periodeParam === 'monthly'
      ? monthly
      : periodeParam === 'all_time'
      ? allTime
      : [...monthly, ...allTime];

  return jsonResponse({
    success: true,
    source,
    periode: periodeParam,
    items,
    monthly,
    all_time: allTime,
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

  const auth = await verifyAdminRequest(request, env, body);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  const item = normalizeTopSpender(body);
  if (!item.nama_ic) {
    return jsonResponse({ success: false, message: 'nama_ic wajib diisi.' }, 400);
  }

  await ensureTables(env.DB);
  const nowIso = new Date().toISOString();
  const result = await env.DB
    .prepare(
      `INSERT INTO top_spenders (nama_ic, discord_username, total_donasi, badge_title, periode, is_anonymous, avatar, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      item.nama_ic,
      item.discord_username,
      item.total_donasi,
      item.badge_title,
      item.periode,
      item.is_anonymous ? 1 : 0,
      item.avatar,
      item.sort_order,
      nowIso,
      nowIso
    )
    .run();

  const createdId = result?.meta?.last_row_id || null;
  const allItems = await getTopSpendersFromDb(env.DB);
  return jsonResponse({
    success: true,
    message: 'Data Top Spender berhasil ditambahkan.',
    id: createdId,
    monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
    all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
  });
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

  const auth = await verifyAdminRequest(request, env, body);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  await ensureTables(env.DB);
  const nowIso = new Date().toISOString();

  // Batch reorder support
  if (body?.action === 'reorder' && Array.isArray(body.orders)) {
    for (const entry of body.orders) {
      const id = Number(entry?.id);
      const sortOrder = Number(entry?.sort_order ?? 0);
      if (!Number.isFinite(id)) continue;
      await env.DB
        .prepare('UPDATE top_spenders SET sort_order = ?, updated_at = ? WHERE id = ?')
        .bind(sortOrder, nowIso, id)
        .run();
    }
    const allItems = await getTopSpendersFromDb(env.DB);
    return jsonResponse({
      success: true,
      message: 'Urutan Top Spender diperbarui.',
      monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
      all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
    });
  }

  const id = Number(body?.id);
  if (!Number.isFinite(id) || id <= 0) {
    return jsonResponse({ success: false, message: 'ID Top Spender tidak valid.' }, 400);
  }

  const existing = await env.DB
    .prepare('SELECT * FROM top_spenders WHERE id = ? LIMIT 1')
    .bind(id)
    .first();

  if (!existing) {
    return jsonResponse({ success: false, message: 'Data Top Spender tidak ditemukan.' }, 404);
  }

  const merged = normalizeTopSpender({
    ...existing,
    ...body,
    id,
  });

  await env.DB
    .prepare(
      `UPDATE top_spenders
       SET nama_ic = ?, discord_username = ?, total_donasi = ?, badge_title = ?, periode = ?, is_anonymous = ?, avatar = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      merged.nama_ic,
      merged.discord_username,
      merged.total_donasi,
      merged.badge_title,
      merged.periode,
      merged.is_anonymous ? 1 : 0,
      merged.avatar,
      merged.sort_order,
      nowIso,
      id
    )
    .run();

  const allItems = await getTopSpendersFromDb(env.DB);
  return jsonResponse({
    success: true,
    message: 'Data Top Spender berhasil diperbarui.',
    monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
    all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
  });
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

  const auth = await verifyAdminRequest(request, env, body);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  const id = Number(url.searchParams.get('id') || body?.id);
  if (!Number.isFinite(id) || id <= 0) {
    return jsonResponse({ success: false, message: 'Parameter id wajib diisi untuk menghapus.' }, 400);
  }

  await ensureTables(env.DB);
  await env.DB.prepare('DELETE FROM top_spenders WHERE id = ?').bind(id).run();

  const allItems = await getTopSpendersFromDb(env.DB);
  return jsonResponse({
    success: true,
    message: 'Data Top Spender berhasil dihapus.',
    monthly: addRanksAndMask(allItems.filter((i) => i.periode !== 'all_time'), true, 50),
    all_time: addRanksAndMask(allItems.filter((i) => i.periode === 'all_time'), true, 50),
  });
}
