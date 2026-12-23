/**
 * LogHorizon City — Cloudflare Pages Function: /api/site-data
 * Membaca konfigurasi CMS dari Cloudflare D1 (env.DB) dengan Cloudflare Edge Cache
 * (`caches.default`, cache key statis mengabaikan `?t=`) agar selalu di bawah batas 10ms CPU.
 */

import {
  extractTokenFromRequest,
  isFounderDiscordId,
  jsonResponse,
  removeSensitiveFields,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  getCachedSiteDataResponse,
  purgeSiteDataCache,
  putCachedSiteDataResponse,
  SITE_DATA_CACHE_CONTROL,
} from '../_cache.js';
import {
  getDefaultSiteData,
  getSiteDataFromDb,
  normalizeVehicleCatalog,
  resolveVehicleMaxSlot,
  sanitizeSafeMediaUrl,
  stripPublicNewsFields,
} from '../_db.js';

function stripInternalVehicleFlags(vehicles) {
  if (!Array.isArray(vehicles)) return [];
  return vehicles.map((v) => {
    if (!v || typeof v !== 'object') return v;
    const {
      specs,
      imageUrl,
      soldSlots,
      maxSlots,
      limit,
      stock,
      isUnlimited,
      _priceOverridden,
      _maxSlotOverridden,
      _categoryOverridden,
      _descriptionOverridden,
      _imageOverridden,
      _promoOverridden,
      _isCustom,
      ...rest
    } = v;
    const resolvedMax = resolveVehicleMaxSlot(v);
    rest.maxSlot = resolvedMax;
    if (resolvedMax <= 0) {
      rest.isUnlimited = true;
    }
    if (rest.flashSalePrice === null || rest.flashSalePrice === undefined) {
      delete rest.flashSalePrice;
    }
    return rest;
  });
}

function buildPublicPayload(data, source, warning) {
  const responsePayload = {
    ...removeSensitiveFields(data),
    initialized: source === 'd1',
    _source: source,
    ...(warning ? { _warning: warning } : {}),
  };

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
    if (responsePayload.divisionHeads.length === 0) {
      delete responsePayload.divisionHeads;
    }
  }

  if (Array.isArray(responsePayload.vehicles)) {
    responsePayload.vehicles = stripInternalVehicleFlags(responsePayload.vehicles);
  }

  if (Array.isArray(responsePayload.factions)) {
    responsePayload.factions = responsePayload.factions.map((f) => {
      if (!f || typeof f !== 'object') return f;
      const { imageUrl, quota, ...rest } = f;
      if (rest.image_url === undefined && imageUrl !== undefined) rest.image_url = imageUrl;
      return rest;
    });
  }

  if (responsePayload.popupAnnouncement && typeof responsePayload.popupAnnouncement === 'object') {
    const { imageUrl, image_url, ...restPopup } = responsePayload.popupAnnouncement;
    if (restPopup.banner_url === undefined && (imageUrl || image_url)) {
      restPopup.banner_url = imageUrl || image_url;
    }
    responsePayload.popupAnnouncement = restPopup;
  }

  delete responsePayload.discordUsers;
  delete responsePayload.registeredUsers;
  delete responsePayload.donationOrders;
  delete responsePayload.donationHistory;
  delete responsePayload.team;
  delete responsePayload.updates;
  delete responsePayload.cityEvents;
  delete responsePayload.news;
  delete responsePayload._initialized;

  if (responsePayload.server && typeof responsePayload.server === 'object' && typeof responsePayload.server.heroVideoUrl === 'string') {
    responsePayload.server.heroVideoUrl = responsePayload.server.heroVideoUrl.replace(/^\.\/assets\//, '/assets/');
  }
  if (responsePayload.globalSettings && typeof responsePayload.globalSettings === 'object') {
    if (typeof responsePayload.globalSettings.heroVideoUrl === 'string') {
      responsePayload.globalSettings.heroVideoUrl = responsePayload.globalSettings.heroVideoUrl.replace(/^\.\/assets\//, '/assets/');
    }
    delete responsePayload.globalSettings.discordUpdateWebhookUrl;
    delete responsePayload.globalSettings.webhookBugReport;
    delete responsePayload.globalSettings.webhookPromo;
  }

  if (Array.isArray(responsePayload.topSpenders)) {
    responsePayload.topSpenders = responsePayload.topSpenders.map((s) => {
      if (!s || typeof s !== 'object') return s;
      const { discord_id, discordId, name, amount, period, ...rest } = s;
      if (rest.nama_ic === undefined && name !== undefined) rest.nama_ic = name;
      if (rest.total_donasi === undefined && amount !== undefined) rest.total_donasi = amount;
      if (rest.periode === undefined && period !== undefined) rest.periode = period;
      return rest.is_anonymous
        ? {
            ...rest,
            nama_ic: 'Anonymous Sultan',
            discord_username: '',
            avatar: '',
          }
        : rest;
    });
  }

  if (Array.isArray(responsePayload.cityNews)) {
    responsePayload.cityNews = responsePayload.cityNews.map(stripPublicNewsFields);
  }

  if (Array.isArray(responsePayload.promos)) {
    responsePayload.promos = responsePayload.promos
      .filter((p) => p && (p.isActive !== undefined ? p.isActive : p.is_active))
      .map((p) => ({
        code: p.code,
        type: p.type,
        ownerName: p.ownerName || '',
        discountPercent: p.discountPercent || 0,
        discountFlat: p.discountFlat || 0,
        bonusItem: p.bonusItem || '',
        maxUses: p.maxUses || 0,
        usedCount: p.usedCount || 0,
        isActive: true,
      }));
  }

  return responsePayload;
}

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const wantsAdmin = url.searchParams.get('admin') === '1';
  const token = extractTokenFromRequest(request);

  // Fast path: public visitors without auth cookie/header hit Edge Cache immediately (~0.2ms CPU)
  if (!token && !wantsAdmin) {
    const cached = await getCachedSiteDataResponse(request);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Cache', 'HIT');
      headers.set('Cache-Control', SITE_DATA_CACHE_CONTROL);
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }
  }

  let isAdmin = false;
  if (token) {
    isAdmin = (await verifyAdminRequestSession(request, env)).ok;
  }

  // Logged-in non-admin citizens also get instant Edge Cache HIT
  if (!isAdmin && !wantsAdmin && token) {
    const cached = await getCachedSiteDataResponse(request);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Cache', 'HIT');
      headers.set('Cache-Control', SITE_DATA_CACHE_CONTROL);
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }
  }

  let data = null;
  let source = 'bundled-fallback';
  let warning = null;

  if (env.DB) {
    try {
      const dbData = await getSiteDataFromDb(env.DB, { includeAdminData: isAdmin });
      if (dbData && typeof dbData === 'object') {
        if (dbData._migratedCatalog) {
          delete dbData._migratedCatalog;
          await purgeSiteDataCache(request, waitUntil);
        }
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

  // Only normalize on non-D1 fallbacks; D1 records are already normalized on save
  if (source !== 'd1') {
    data.vehicles = normalizeVehicleCatalog(data.vehicles, { preserveExactList: false });
  }

  if (isAdmin) {
    const responsePayload = {
      ...removeSensitiveFields(data),
      initialized: source === 'd1',
      _source: source,
      ...(warning ? { _warning: warning } : {}),
    };
    if (Array.isArray(responsePayload.discordUsers)) {
      responsePayload.discordUsers = responsePayload.discordUsers.map((u) => ({
        ...u,
        isFounder: isFounderDiscordId(u.id, env),
      }));
    }
    return jsonResponse(responsePayload, 200, {
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
      'X-Cache': 'BYPASS',
    });
  }

  const publicPayload = buildPublicPayload(data, source, warning);
  const response = new Response(JSON.stringify(publicPayload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': SITE_DATA_CACHE_CONTROL,
      'X-Cache': 'MISS',
      'X-Content-Type-Options': 'nosniff',
    },
  });

  if (source === 'd1') {
    await putCachedSiteDataResponse(request, response, waitUntil);
  }
  return response;
}
