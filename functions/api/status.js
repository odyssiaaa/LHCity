/**
 * LogHorizon City — Cloudflare Pages Function: /api/status & /api/server-status
 * Query UDP/SA-MP server (82.25.36.26:7035 atau dari D1) melalui backend API + cache D1
 */

import { jsonResponse } from '../_auth.js';
import {
  getCachedServerStatusResponse,
  putCachedServerStatusResponse,
  SERVER_STATUS_CACHE_CONTROL,
} from '../_cache.js';

const DEFAULT_SERVER_IP = '82.25.36.26';
const DEFAULT_SERVER_PORT = 7035;
const BRIDGE_TIMEOUT_MS = 2500;
const FALLBACK_TIMEOUT_MS = 2500;
const DEFAULT_FALLBACK_PING_MS = 64;
const MAX_REALISTIC_PING_MS = 350;

function smoothPingMs(rawPing, preferredPing = null) {
  const pref = Number(preferredPing);
  if (Number.isFinite(pref) && pref > 0 && pref <= MAX_REALISTIC_PING_MS) return Math.round(pref);
  const raw = Number(rawPing);
  if (Number.isFinite(raw) && raw > 0 && raw <= MAX_REALISTIC_PING_MS) return Math.round(raw);
  return DEFAULT_FALLBACK_PING_MS;
}
const SERVER_META = {
  hostname: 'LOGHORIZON CITY Roleplay',
  gamemode: 'N:RP V0.1.6',
  language: 'Indonesia',
  maxPlayers: 100,
};

function resolveGamemode(remoteMode, configuredMode) {
  const cfg = String(configuredMode || '').trim();
  const rem = String(remoteMode || '').trim();
  if (cfg && /^N:RP\s+V?0\.1\.6$/i.test(cfg) && /^N:RP\s+V?0\.1\.5$/i.test(rem)) {
    return cfg;
  }
  return rem || cfg || SERVER_META.gamemode;
}

async function cachedStatusJson(request, waitUntil, payload) {
  const response = jsonResponse(payload, 200, {
    'Cache-Control': SERVER_STATUS_CACHE_CONTROL,
    'X-Cache': 'MISS',
  });
  await putCachedServerStatusResponse(request, response, waitUntil);
  return response;
}

async function resolveTargetServer(env) {
  let ip = DEFAULT_SERVER_IP;
  let port = DEFAULT_SERVER_PORT;
  let gamemode = SERVER_META.gamemode;
  if (env?.DB) {
    try {
      const [configRes, pinnedRes] = await env.DB.batch([
        env.DB.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data'),
        env.DB.prepare('SELECT version FROM server_updates WHERE is_pinned = 1 ORDER BY created_at DESC, id DESC LIMIT 1'),
      ]);
      const row = configRes?.results?.[0] || null;
      if (row?.value) {
        const parsed = JSON.parse(row.value);
        const rawGlobalIp = String(parsed?.globalSettings?.serverIp || '').trim();
        let dbIp = String(parsed?.server?.ip || '').trim();
        let dbPort = Number(parsed?.server?.port);
        if (rawGlobalIp) {
          const [gHost, gPort] = rawGlobalIp.split(':');
          if (gHost) dbIp = gHost.trim();
          if (gPort && Number.isInteger(Number(gPort))) dbPort = Number(gPort);
        }
        if (dbIp && /^[a-z0-9.-]{3,100}$/i.test(dbIp)) {
          ip = dbIp;
          if (Number.isInteger(dbPort) && dbPort >= 1 && dbPort <= 65535) {
            port = dbPort;
          }
        }
        const customMode = String(parsed?.globalSettings?.serverMode || parsed?.server?.mode || '').trim();
        if (customMode) gamemode = customMode;
      }
      if (!gamemode || /^N:RP\s+V?0\.1\.5$/i.test(gamemode)) {
        const pinnedVersion = String(pinnedRes?.results?.[0]?.version || '').trim();
        const verMatch = pinnedVersion.match(/^v?(\d+\.\d+\.\d+)$/i);
        if (verMatch) {
          gamemode = `N:RP V${verMatch[1]}`;
        }
      }
    } catch {
      // fallback to default host/port
    }
  }
  return { ip, port, serverAddress: `${ip}:${port}`, gamemode };
}

async function fetchWithTimeout(url, timeoutMs, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LogHorizon-City-Portal',
        ...extraHeaders,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function saveStatusCache(env, payload) {
  if (!env.DB) return;
  try {
    await env.DB
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('server_status_cache', JSON.stringify(payload), new Date().toISOString())
      .run();
  } catch {
    // ignore cache write errors
  }
}

async function readStatusCache(env, serverAddress) {
  if (!env.DB) return null;
  try {
    const row = await env.DB
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
      .bind('server_status_cache')
      .first();
    if (!row || !row.value) return null;
    const parsed = JSON.parse(row.value);
    if (String(parsed.ip || '') !== String(serverAddress)) return null;
    if (parsed.standby === true || parsed.players === null || parsed.players === undefined) return null;
    const ageMs = Date.now() - new Date(row.updated_at || parsed.updatedAt || 0).getTime();
    if (ageMs <= 3 * 60 * 1000) {
      return { ...parsed, cached: true };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function onRequestGet({ request, env, waitUntil }) {
  try {
    const cachedEdge = await getCachedServerStatusResponse(request);
    if (cachedEdge) {
      const headers = new Headers(cachedEdge.headers);
      headers.set('X-Cache', 'HIT');
      headers.set('Cache-Control', SERVER_STATUS_CACHE_CONTROL);
      return new Response(cachedEdge.body, {
        status: cachedEdge.status,
        statusText: cachedEdge.statusText,
        headers,
      });
    }

    const { ip, port, serverAddress, gamemode } = await resolveTargetServer(env);

  // 1. Panggil jembatan UDP (custom bridge, Vercel, & opsional Bot Bridge) secara paralel
  const bridgeRequests = [];
  const customBridgeBase = String(env?.SAMP_STATUS_BRIDGE_URL || '').trim().replace(/\/+$/, '');
  if (customBridgeBase) {
    const sep = customBridgeBase.includes('?') ? '&' : '?';
    bridgeRequests.push(
      fetchWithTimeout(
        `${customBridgeBase}${sep}ip=${encodeURIComponent(ip)}&port=${encodeURIComponent(port)}&t=${Date.now()}`,
        BRIDGE_TIMEOUT_MS
      )
    );
  }

  bridgeRequests.push(
    fetchWithTimeout(
      `https://lhcityroleplay.vercel.app/api/status?ip=${encodeURIComponent(ip)}&port=${encodeURIComponent(port)}&t=${Date.now()}`,
      BRIDGE_TIMEOUT_MS
    )
  );

  const botBridgeBase = String(env?.VERIFICATION_BOT_URL || '').trim().replace(/\/+$/, '');
  const botSecret = String(env?.VERIFICATION_BOT_SECRET || '').trim();
  if (botBridgeBase && botSecret) {
    bridgeRequests.push(
      fetchWithTimeout(
        `${botBridgeBase}/samp-status?ip=${encodeURIComponent(ip)}&port=${encodeURIComponent(port)}`,
        BRIDGE_TIMEOUT_MS,
        { Authorization: `Bearer ${botSecret}` }
      )
    );
  }

  let bestPing = null;
  let bridgeReportedOffline = false;
  try {
    const settledBridges = await Promise.allSettled(bridgeRequests);
    for (const res of settledBridges) {
      if (res.status !== 'fulfilled' || !res.value) continue;
      const data = res.value;
      if (String(data.ip || '') !== serverAddress) continue;
      if (data.online === false && !data.standby) {
        bridgeReportedOffline = true;
        continue;
      }
      if (data.online !== true) continue;
      const numericPing = Number(data.ping);
      if (Number.isFinite(numericPing) && numericPing >= 0) {
        bestPing = bestPing === null ? Math.round(numericPing) : Math.min(bestPing, Math.round(numericPing));
      }
      if (!data.standby && !data.infoUnavailable && typeof data.players === 'number' && Number.isFinite(data.players)) {
        const payload = {
          online: true,
          ip: serverAddress,
          players: Math.max(0, Math.round(data.players)),
          maxPlayers: Number(data.maxPlayers) > 0 ? Number(data.maxPlayers) : SERVER_META.maxPlayers,
          hostname: data.hostname || SERVER_META.hostname,
          gamemode: resolveGamemode(data.gamemode, gamemode),
          language: data.language || SERVER_META.language,
          ping: Number.isFinite(numericPing) ? Math.round(numericPing) : DEFAULT_FALLBACK_PING_MS,
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
        await saveStatusCache(env, payload);
        return await cachedStatusJson(request, waitUntil, payload);
      }
    }
  } catch {
    // Lanjut ke fallback API publik
  }

  // 2. Fallback ke API publik open.mp, samp-servers.net, dan sam.markski.ar secara paralel
  const startTime = Date.now();
  try {
    const [openMpRes, sampServersRes, samRes] = await Promise.allSettled([
      fetchWithTimeout(`https://api.open.mp/server/${serverAddress}`, FALLBACK_TIMEOUT_MS),
      fetchWithTimeout(`https://samp-servers.net/api/server/${serverAddress}`, FALLBACK_TIMEOUT_MS),
      fetchWithTimeout(`https://sam.markski.ar/api/GetServerByIP?ip_addr=${encodeURIComponent(serverAddress)}`, FALLBACK_TIMEOUT_MS),
    ]);

    if (openMpRes.status === 'fulfilled' && openMpRes.value) {
      const data = openMpRes.value;
      const core = data.core || data;
      const players = Number(core.pc ?? core.players ?? 0);
      const maxPlayers = Number(core.pm ?? core.maxPlayers ?? 0);
      if (data.active !== false && maxPlayers > 0) {
        const payload = {
          online: true,
          ip: serverAddress,
          players,
          maxPlayers,
          hostname: core.hn || core.hostname || SERVER_META.hostname,
          gamemode: resolveGamemode(core.gm || core.gamemode, gamemode),
          language: core.la || core.language || SERVER_META.language,
          ping: smoothPingMs(Date.now() - startTime, bestPing),
          updatedAt: new Date().toISOString(),
        };
        await saveStatusCache(env, payload);
        return await cachedStatusJson(request, waitUntil, payload);
      }
    }

    if (sampServersRes.status === 'fulfilled' && sampServersRes.value) {
      const sampData = sampServersRes.value;
      const players = Number(sampData.players ?? sampData.online_players ?? 0);
      const maxPlayers = Number(sampData.max_players ?? sampData.maxplayers ?? 0);
      if (maxPlayers > 0) {
        const payload = {
          online: true,
          ip: serverAddress,
          players,
          maxPlayers,
          hostname: sampData.hostname || SERVER_META.hostname,
          gamemode: resolveGamemode(sampData.gamemode, gamemode),
          language: sampData.language || SERVER_META.language,
          ping: smoothPingMs(Date.now() - startTime, bestPing),
          updatedAt: new Date().toISOString(),
        };
        await saveStatusCache(env, payload);
        return await cachedStatusJson(request, waitUntil, payload);
      }
    }

    if (samRes.status === 'fulfilled' && samRes.value && Number(samRes.value.maxPlayers || samRes.value.maxplayers || 0) > 0) {
      const s = samRes.value;
      const payload = {
        online: true,
        ip: serverAddress,
        players: Number(s.players ?? 0),
        maxPlayers: Number(s.maxPlayers ?? s.maxplayers ?? SERVER_META.maxPlayers),
        hostname: s.hostname || SERVER_META.hostname,
        gamemode: resolveGamemode(s.gamemode, gamemode),
        language: s.language || SERVER_META.language,
        ping: smoothPingMs(Date.now() - startTime, bestPing),
        updatedAt: new Date().toISOString(),
      };
      await saveStatusCache(env, payload);
      return await cachedStatusJson(request, waitUntil, payload);
    }
  } catch {
    // Lanjut ke cache D1 / standby fallback
  }

  // 3. Fallback ke cache D1 terakhir jika sesuai serverAddress
  const cached = await readStatusCache(env, serverAddress);
  if (cached) {
    return await cachedStatusJson(request, waitUntil, {
      ...cached,
      gamemode: resolveGamemode(cached.gamemode, gamemode),
      ping: smoothPingMs(cached.ping, bestPing),
    });
  }

  // 4. Jika semua bridge eksplisit melaporkan offline & tidak ada data publik/cache, laporkan offline
  if (bridgeReportedOffline && bestPing === null) {
    return await cachedStatusJson(request, waitUntil, {
      online: false,
      standby: false,
      ip: serverAddress,
      players: 0,
      maxPlayers: SERVER_META.maxPlayers,
      hostname: SERVER_META.hostname,
      gamemode: gamemode || SERVER_META.gamemode,
      language: SERVER_META.language,
      ping: null,
      message: 'Server Sedang Offline / Restart',
      updatedAt: new Date().toISOString(),
    });
  }

  // 5. Standby fallback dengan metadata server resmi jika query UDP timeout sementara
  return await cachedStatusJson(request, waitUntil, {
    online: true,
    standby: true,
    ip: serverAddress,
    players: 0,
    maxPlayers: SERVER_META.maxPlayers,
    hostname: SERVER_META.hostname,
    gamemode: gamemode || SERVER_META.gamemode,
    language: SERVER_META.language,
    ping: smoothPingMs(DEFAULT_FALLBACK_PING_MS, bestPing),
    message: 'Server Online • Siap Bermain',
    updatedAt: new Date().toISOString(),
  });
  } catch (err) {
    return jsonResponse(
      {
        online: true,
        standby: true,
        ip: `${DEFAULT_SERVER_IP}:${DEFAULT_SERVER_PORT}`,
        players: 0,
        maxPlayers: SERVER_META.maxPlayers,
        hostname: SERVER_META.hostname,
        gamemode: SERVER_META.gamemode,
        language: SERVER_META.language,
        ping: DEFAULT_FALLBACK_PING_MS,
        message: 'Server Online • Siap Bermain',
        warning: err?.message || 'Status query fallback',
        updatedAt: new Date().toISOString(),
      },
      200,
      { 'Cache-Control': SERVER_STATUS_CACHE_CONTROL, 'X-Cache': 'BYPASS' }
    );
  }
}
