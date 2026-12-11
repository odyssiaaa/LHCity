/**
 * LogHorizon City — Cloudflare Pages Function: /api/site-data
 * Membaca konfigurasi CMS dari Cloudflare D1 (env.DB) dengan jaring pengaman 200 OK
 * sehingga halaman utama tidak pernah kosong meski D1 belum di-bind atau bermasalah.
 */

import { isFounderDiscordId, removeSensitiveFields, verifyAdminRequestSession } from '../_auth.js';
import { getDefaultSiteData, getSiteDataFromDb, normalizeVehicleCatalog } from '../_db.js';

function noStoreJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}

export async function onRequestGet({ request, env }) {
  let data = null;
  let source = 'bundled-fallback';
  let warning = null;

  if (env.DB) {
    try {
      const dbData = await getSiteDataFromDb(env.DB);
      if (dbData && Array.isArray(dbData.vehicles) && dbData.vehicles.length > 0) {
        data = dbData;
        source = 'd1';
      } else {
        warning = 'Data D1 kosong, menggunakan data default.';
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
  data.vehicles = normalizeVehicleCatalog(data.vehicles);

  const isAdmin = (await verifyAdminRequestSession(request, env)).ok;
  const responsePayload = {
    ...removeSensitiveFields(data),
    _source: source,
    ...(warning ? { _warning: warning } : {}),
  };

  if (isAdmin && Array.isArray(responsePayload.discordUsers)) {
    responsePayload.discordUsers = responsePayload.discordUsers.map((u) => ({
      ...u,
      isFounder: isFounderDiscordId(u.id, env),
    }));
  } else if (!isAdmin) {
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
      responsePayload.topSpenders = responsePayload.topSpenders.map((s) =>
        s && s.is_anonymous
          ? {
              ...s,
              nama_ic: 'Anonymous Sultan',
              discord_username: '',
              avatar: '',
            }
          : s
      );
    }
  }

  return noStoreJson(responsePayload, 200);
}
