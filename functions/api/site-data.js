/**
 * LogHorizon City — Cloudflare Pages Function: /api/site-data
 * Membaca konfigurasi CMS dari Cloudflare D1 (env.DB) dengan jaring pengaman 200 OK
 * sehingga halaman utama tidak pernah kosong meski D1 belum di-bind atau bermasalah.
 */

import { isFounderDiscordId, jsonResponse, removeSensitiveFields, verifyAdminRequestSession } from '../_auth.js';
import { getDefaultSiteData, getSiteDataFromDb, normalizeVehicleCatalog, sanitizeSafeMediaUrl, stripPublicNewsFields } from '../_db.js';

export async function onRequestGet({ request, env }) {
  let data = null;
  let source = 'bundled-fallback';
  let warning = null;

  if (env.DB) {
    try {
      const dbData = await getSiteDataFromDb(env.DB);
      if (dbData && typeof dbData === 'object') {
        data = dbData;
        source = 'd1';
      } else {
        warning = 'Data D1 belum tersedia, menggunakan data awal default.';
      }
    } catch (err) {
      warning = `D1 error: ${err.message || 'Gagal query database'}`;
    }
  } else {
    warning = 'Binding Database D1 (DB) belum dikonfigurasi di Cloudflare Pages.';
  }

  if (!data) {
    try {
      const url = new URL(request.url);
      const staticUrl = `${url.origin}/data/site-data.json`;
      const res = env.ASSETS
        ? await env.ASSETS.fetch(new Request(staticUrl))
        : await fetch(staticUrl);
      if (res.ok) {
        data = await res.json();
        source = 'static-assets';
      }
    } catch {
      // fallback ke bundled JSON import
    }
  }

  if (!data) {
    data = getDefaultSiteData();
    source = 'bundled-fallback';
  }
  data.vehicles = normalizeVehicleCatalog(data.vehicles, { preserveExactList: source === 'd1' });

  const isAdmin = (await verifyAdminRequestSession(request, env)).ok;
  const responsePayload = {
    ...removeSensitiveFields(data),
    initialized: source === 'd1',
    _initialized: source === 'd1',
    _source: source,
    ...(warning ? { _warning: warning } : {}),
  };

  if (isAdmin && Array.isArray(responsePayload.discordUsers)) {
    responsePayload.discordUsers = responsePayload.discordUsers.map((u) => ({
      ...u,
      isFounder: isFounderDiscordId(u.id, env),
    }));
  } else if (!isAdmin) {
    const discordAvatarLookup = new Map();
    for (const u of Array.isArray(responsePayload.discordUsers) ? responsePayload.discordUsers : []) {
      const did = String(u?.id || '').trim();
      const av = sanitizeSafeMediaUrl(u?.avatar, '');
      if (did && av) discordAvatarLookup.set(did, av);
    }

    const scrubPublicStaffEntry = (entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      const did = String(entry.discordId || entry.discord_id || entry.id || '').trim();
      const fallbackAv = did ? discordAvatarLookup.get(did) || '' : '';
      const resolvedAv = sanitizeSafeMediaUrl(entry.avatar || fallbackAv, '');
      const { discordId, discord_id, id, ...safeEntry } = entry;
      if (resolvedAv) safeEntry.avatar = resolvedAv;
      return safeEntry;
    };

    if (Array.isArray(responsePayload.staff)) {
      responsePayload.staff = responsePayload.staff.map(scrubPublicStaffEntry);
    }
    if (Array.isArray(responsePayload.divisionHeads)) {
      responsePayload.divisionHeads = responsePayload.divisionHeads.map(scrubPublicStaffEntry);
    }

    delete responsePayload.discordUsers;
    delete responsePayload.registeredUsers;
    delete responsePayload.donationOrders;
    delete responsePayload.donationHistory;
    if (responsePayload.globalSettings && typeof responsePayload.globalSettings === 'object') {
      delete responsePayload.globalSettings.discordUpdateWebhookUrl;
      delete responsePayload.globalSettings.webhookBugReport;
      delete responsePayload.globalSettings.webhookPromo;
    }
    if (Array.isArray(responsePayload.topSpenders)) {
      responsePayload.topSpenders = responsePayload.topSpenders.map((s) => {
        if (!s || typeof s !== 'object') return s;
        const { discord_id, discordId, ...rest } = s;
        return rest.is_anonymous
          ? {
              ...rest,
              nama_ic: 'Anonymous Sultan',
              name: 'Anonymous Sultan',
              discord_username: '',
              avatar: '',
            }
          : rest;
      });
    }
    if (Array.isArray(responsePayload.cityNews)) {
      responsePayload.cityNews = responsePayload.cityNews.map(stripPublicNewsFields);
      responsePayload.news = responsePayload.cityNews;
    }
    if (Array.isArray(responsePayload.promos)) {
      responsePayload.promos = responsePayload.promos
        .filter((p) => p && p.is_active)
        .map((p) => ({
          code: p.code,
          type: p.type,
          ownerName: p.ownerName || '',
          discountPercent: p.discountPercent || 0,
          discountFlat: p.discountFlat || 0,
          bonusItem: p.bonusItem || '',
          maxUses: p.maxUses || 0,
          usedCount: p.usedCount || 0,
          isActive: Boolean(p.isActive),
        }));
    }
  }

  return jsonResponse(responsePayload, 200, {
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
}
