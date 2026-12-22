/**
 * LogHorizon City — Cloudflare Pages Function: /api/server-updates
 * CRUD API untuk Catatan Pembaruan Kota (GET publik & POST/PUT/DELETE khusus Admin/Owner).
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
  verifyStaffRequestSession,
} from '../_auth.js';
import {
  createServerUpdate,
  deleteServerUpdate,
  getDefaultSiteData,
  getServerUpdatesFromDb,
  getSiteDataFromDb,
  normalizeServerUpdate,
  normalizeServerUpdateCategory,
  recordAdminAuditLog,
  updateServerUpdate,
} from '../_db.js';
import { sendServerUpdateToDiscord } from '../_discord.js';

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

  const isResendAction = body?.action === 'resend_discord';
  const auth = isResendAction
    ? await verifyAdminRequestSession(request, env, { body })
    : await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false }).catch(() => null)) || getDefaultSiteData();

    if (body?.action === 'resend_discord') {
      const targetId = Number(body?.id);
      if (!Number.isFinite(targetId) || targetId <= 0) {
        return jsonResponse({ success: false, message: 'ID catatan pembaruan tidak valid.' }, 400);
      }
      const allItems = await getServerUpdatesFromDb(env.DB, { limit: 200 });
      const targetItem = allItems.find((x) => Number(x.id) === targetId);
      if (!targetItem) {
        return jsonResponse({ success: false, message: 'Catatan pembaruan tidak ditemukan.' }, 404);
      }
      let discordStatus = { sent: false, via: 'none', error: 'Discord tidak dijalankan' };
      try {
        discordStatus = await sendServerUpdateToDiscord(env, targetItem, siteData?.globalSettings || {});
      } catch (dErr) {
        console.error('[server-updates] Resend Discord error:', dErr?.message || dErr);
        discordStatus = { sent: false, via: 'none', error: dErr?.message || 'Gagal menghubungi Discord API.' };
      }
      try {
        await recordAdminAuditLog(env.DB, {
          actorDiscordId: auth.payload?.discordId,
          actorName: auth.payload?.username,
          actorRole: auth.payload?.role || 'Admin',
          actionType: 'DISCORD_RESEND_UPDATE',
          target: `changelog:#${targetItem.id}`,
          summary: `Kirim ulang Update "${targetItem.version} — ${targetItem.title}" ke Discord (${discordStatus.sent ? `Terkirim via ${discordStatus.via}` : `Gagal: ${discordStatus.error || 'tidak aktif'}`})`,
          source: 'manual',
        });
      } catch (logErr) {
        console.error('[server-updates] Audit log failed:', logErr?.message || logErr);
      }
      return jsonResponse({
        success: discordStatus.sent,
        message: discordStatus.sent
          ? `Pengumuman ${targetItem.version} berhasil dikirim ke channel Discord ${discordStatus.channelId}!`
          : `Pengiriman Discord gagal: ${discordStatus.error || 'Bot token / webhook belum terkonfigurasi.'}`,
        discordStatus,
      }, discordStatus.sent ? 200 : 502);
    }

    const item = await createServerUpdate(env.DB, body);
    const items = await getServerUpdatesFromDb(env.DB, { limit: 100 });
    const shouldPostDiscord = body?.postToDiscord !== false && body?.post_to_discord !== false;
    let discordStatus = { sent: false, skipped: true };
    if (shouldPostDiscord) {
      try {
        discordStatus = await sendServerUpdateToDiscord(env, item, siteData?.globalSettings || {});
      } catch (dErr) {
        console.error('[server-updates] Post Discord error:', dErr?.message || dErr);
        discordStatus = { sent: false, via: 'none', error: dErr?.message || 'Timeout / Discord API error' };
      }
    }

    try {
      await recordAdminAuditLog(env.DB, {
        actorDiscordId: auth.payload?.discordId,
        actorName: auth.payload?.username,
        actorRole: auth.payload?.role || 'Admin',
        actionType: 'CHANGELOG_CREATE',
        target: `changelog:#${item.id}`,
        summary: `Buat Update "${item.version} — ${item.title}"${discordStatus.sent ? ` + Discord #${discordStatus.channelId}` : shouldPostDiscord ? ` (Discord gagal: ${discordStatus.error || '-'})` : ''}`,
        source: 'manual',
      });
    } catch (logErr) {
      console.error('[server-updates] Audit log failed:', logErr?.message || logErr);
    }

    const discordFailed = shouldPostDiscord && !discordStatus.sent;
    return jsonResponse(
      {
        success: true,
        message: discordStatus.sent
          ? 'Catatan pembaruan disimpan ke D1 dan diumumkan ke Discord!'
          : discordFailed
            ? `Catatan tersimpan di website, namun Discord gagal: ${discordStatus.error || 'cek token/channel'}`
            : 'Catatan pembaruan berhasil dipublikasikan.',
        ...(discordFailed ? { warning: discordStatus.error || 'Notifikasi Discord tidak terkirim.' } : {}),
        item,
        items,
        discordStatus,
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

  const auth = await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }

  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
  }

  try {
    const item = await updateServerUpdate(env.DB, body?.id, body);
    const items = await getServerUpdatesFromDb(env.DB, { limit: 100 });
    try {
      await recordAdminAuditLog(env.DB, {
        actorDiscordId: auth.payload?.discordId,
        actorName: auth.payload?.username,
        actorRole: auth.payload?.role || 'Admin',
        actionType: 'CHANGELOG_UPDATE',
        target: `changelog:#${item.id}`,
        summary: `Perbarui Update "${item.version} — ${item.title}"`,
        source: 'manual',
      });
    } catch (logErr) {
      console.error('[server-updates] Audit log failed:', logErr?.message || logErr);
    }
    return jsonResponse({
      success: true,
      message: 'Catatan pembaruan berhasil diperbarui.',
      item,
      items,
    });
  } catch (err) {
    const msg = err?.message || 'Gagal memperbarui catatan pembaruan.';
    const status = /tidak ditemukan/i.test(msg) ? 404 : 400;
    return jsonResponse({ success: false, error: msg, message: msg }, status);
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
    try {
      await recordAdminAuditLog(env.DB, {
        actorDiscordId: auth.payload?.discordId,
        actorName: auth.payload?.username,
        actorRole: auth.payload?.role || 'Admin',
        actionType: 'CHANGELOG_DELETE',
        target: `changelog:#${id}`,
        summary: `Menghapus catatan pembaruan #${id}`,
        source: 'manual',
      });
    } catch (logErr) {
      console.error('[server-updates] Audit log failed:', logErr?.message || logErr);
    }
    return jsonResponse({
      success: true,
      message: 'Catatan pembaruan berhasil dihapus.',
      items,
    });
  } catch (err) {
    const msg = err?.message || 'Gagal menghapus catatan pembaruan.';
    const status = /tidak ditemukan/i.test(msg) ? 404 : 400;
    return jsonResponse({ success: false, error: msg, message: msg }, status);
  }
}
