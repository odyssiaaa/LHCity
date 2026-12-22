/**
 * LogHorizon City — Cloudflare Pages Function: /api/staff/factions
 * Manajemen status rekrutmen (Open / Closed) 11 Faction & Bisnis kota untuk Staff, Admin & Owner.
 */

import { isAllowedOriginRequest, jsonResponse, verifyStaffRequestSession } from '../../_auth.js';
import { purgeSiteDataCache } from '../../_cache.js';
import { getDefaultSiteData, getSiteDataFromDb, recordAdminAuditLog, saveCmsSectionToDb, validateOptionalMediaUrl } from '../../_db.js';

export async function onRequestGet({ request, env }) {
  const auth = await verifyStaffRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  try {
    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const factions = Array.isArray(siteData?.factions) ? siteData.factions : [];
    return jsonResponse({ success: true, factions });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat daftar faction.' }, 500);
  }
}

export async function onRequestPut({ request, env, waitUntil }) {
  const hasBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
  if (!hasBearer && !isAllowedOriginRequest(request)) {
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
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const hasStatusUpdate = (body?.status !== undefined && body?.status !== null) || body?.isOpen !== undefined;
  const rawImgInput = body?.image_url !== undefined ? body.image_url : body?.imageUrl;
  const hasImageUpdate = body?.image_url !== undefined || body?.imageUrl !== undefined;
  if (!hasStatusUpdate && !hasImageUpdate) {
    return jsonResponse({ success: false, message: 'Tidak ada perubahan faction yang dikirim.' }, 400);
  }

  const targetId = String(body?.id || '').trim();
  const targetIndex = body?.index !== undefined ? Number(body.index) : -1;

  try {
    let nextImageUrl;
    if (hasImageUpdate) {
      nextImageUrl = validateOptionalMediaUrl(rawImgInput);
    }

    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const factions = Array.isArray(siteData?.factions) ? [...siteData.factions] : [];
    let idx = -1;
    if (targetId) {
      idx = factions.findIndex((f) => String(f?.id || '').trim() === targetId);
    }
    if (idx < 0 && Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < factions.length) {
      idx = targetIndex;
    }
    if (idx < 0) {
      return jsonResponse({ success: false, message: 'Faction tidak ditemukan.' }, 404);
    }

    const prev = factions[idx] || {};
    const resolvedIsOpen = body?.isOpen !== undefined
      ? Boolean(body.isOpen)
      : !/closed|tutup/i.test(String(body?.status || prev.status || 'Open Recruitment').trim());
    const nextStatus = hasStatusUpdate
      ? (resolvedIsOpen ? 'Open Recruitment' : 'Closed Recruitment')
      : (prev.status || 'Open Recruitment');

    const updatedItem = {
      ...prev,
      status: nextStatus,
      isOpen: !/closed|tutup/i.test(nextStatus),
      ...(hasImageUpdate ? { image_url: nextImageUrl, imageUrl: nextImageUrl } : {}),
    };
    factions[idx] = updatedItem;

    await saveCmsSectionToDb(env.DB, 'factions', factions);
    await purgeSiteDataCache(request, waitUntil);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: auth.staffProfile?.staffRole || 'Staff',
      actionType: hasImageUpdate && !hasStatusUpdate ? 'FACTION_MEDIA_UPDATE' : 'FACTION_STATUS_TOGGLE',
      target: `faction:${updatedItem.id || idx}`,
      summary: hasImageUpdate && !hasStatusUpdate
        ? `Perbarui foto/logo markas ${updatedItem.name}`
        : `Ubah status rekrutmen ${updatedItem.name} menjadi "${nextStatus}"`,
      source: 'manual',
    });

    return jsonResponse({
      success: true,
      message: hasImageUpdate && !hasStatusUpdate
        ? `Foto/logo markas ${updatedItem.name} berhasil disimpan.`
        : `${updatedItem.name} kini berstatus ${nextStatus}.`,
      faction: updatedItem,
      factions,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memperbarui data faction.' }, 400);
  }
}
