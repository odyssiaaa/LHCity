/**
 * LogHorizon City — Cloudflare Pages Function: /api/events
 * Kalender Event & Jadwal Kota (GET publik) & CRUD Admin/Staff (POST, PUT, DELETE).
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyStaffRequestSession,
} from '../_auth.js';
import {
  deleteCityEvent,
  getCityEventsFromDb,
  recordAdminAuditLog,
  upsertCityEvent,
} from '../_db.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get('limit') || 50);
  const events = await getCityEventsFromDb(env.DB, { limit });
  return new Response(JSON.stringify({ success: true, events }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

async function handleUpsert(request, env, isUpdate = false) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }
  const auth = await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const actorName = auth.payload?.username || 'Staff';
    const eventItem = await upsertCityEvent(env.DB, body, actorName);
    const events = await getCityEventsFromDb(env.DB, { limit: 50 });
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName,
      actorRole: auth.payload?.role || 'Staff',
      actionType: isUpdate ? 'EVENT_UPDATE' : 'EVENT_CREATE',
      target: `event:#${eventItem.id}`,
      summary: `${isUpdate ? 'Memperbarui' : 'Menambahkan'} jadwal event "${eventItem.title}" (${eventItem.category})`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: `Jadwal event "${eventItem.title}" berhasil disimpan.`,
      event: eventItem,
      events,
    }, isUpdate ? 200 : 201);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan jadwal event.' }, 400);
  }
}

export async function onRequestPost({ request, env }) {
  return handleUpsert(request, env, false);
}

export async function onRequestPut({ request, env }) {
  return handleUpsert(request, env, true);
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  let body = null;
  try {
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json();
    }
  } catch {}

  const auth = await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id') || body?.id);
  try {
    await deleteCityEvent(env.DB, id);
    const events = await getCityEventsFromDb(env.DB, { limit: 50 });
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username || 'Staff',
      actorRole: auth.payload?.role || 'Staff',
      actionType: 'EVENT_DELETE',
      target: `event:#${id}`,
      summary: `Menghapus jadwal event #${id}`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: 'Jadwal event dihapus.',
      events,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus jadwal event.' }, 400);
  }
}
