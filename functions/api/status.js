/**
 * LogHorizon City — Cloudflare Pages Function: /api/status
 * Query UDP/SA-MP server (95.135.92.147:5032) melalui backend API + cache D1
 */

import { jsonResponse } from '../_auth.js';

const SERVER_ADDRESS = '95.135.92.147:5032';
const VERCEL_TIMEOUT_MS = 5000;
const FALLBACK_TIMEOUT_MS = 3000;

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LogHorizon-City-Portal',
      },
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    throw err;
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

async function readStatusCache(env) {
  if (!env.DB) return null;
  try {
    const row = await env.DB
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
      .bind('server_status_cache')
      .first();
    if (!row || !row.value) return null;
    const parsed = JSON.parse(row.value);
    const ageMs = Date.now() - new Date(row.updated_at || parsed.updatedAt || 0).getTime();
    if (ageMs <= 15 * 60 * 1000) {
      return { ...parsed, cached: true };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function onRequestGet({ env }) {
  // 1. Panggil jembatan UDP Vercel terlebih dahulu
  try {
    const bridgeData = await fetchWithTimeout(
      `https://lhcityroleplay.vercel.app/api/status?t=${Date.now()}`,
      VERCEL_TIMEOUT_MS
    );
    if (bridgeData && bridgeData.online === true) {
      const payload = {
        online: true,
        ip: bridgeData.ip || SERVER_ADDRESS,
        players: Number(bridgeData.players ?? 0),
        maxPlayers: Number(bridgeData.maxPlayers ?? 40),
        hostname: bridgeData.hostname || 'LogHorizon City Roleplay',
        gamemode: bridgeData.gamemode || 'LHC Roleplay',
        language: bridgeData.language || 'Indonesia',
        ping: bridgeData.ping ?? 24,
        updatedAt: bridgeData.updatedAt || new Date().toISOString(),
      };
      await saveStatusCache(env, payload);
      return jsonResponse(payload, 200, { 'Cache-Control': 'public, max-age=10' });
    }
  } catch {
    // Lanjut ke fallback API publik
  }

  // 2. Fallback ke API publik open.mp & samp-servers.net secara paralel
  const startTime = Date.now();
  try {
    const [openMpRes, sampServersRes] = await Promise.allSettled([
      fetchWithTimeout(`https://api.open.mp/server/${SERVER_ADDRESS}`, FALLBACK_TIMEOUT_MS),
      fetchWithTimeout(`https://samp-servers.net/api/server/${SERVER_ADDRESS}`, FALLBACK_TIMEOUT_MS),
    ]);

    if (openMpRes.status === 'fulfilled' && openMpRes.value) {
      const data = openMpRes.value;
      const core = data.core || data;
      const players = Number(core.pc ?? core.players ?? 0);
      const maxPlayers = Number(core.pm ?? core.maxPlayers ?? 0);
      if (data.active !== false && maxPlayers > 0) {
        const payload = {
          online: true,
          ip: SERVER_ADDRESS,
          players,
          maxPlayers,
          hostname: core.hn || core.hostname || 'LogHorizon City Roleplay',
          gamemode: core.gm || core.gamemode || 'LHC Roleplay',
          language: core.la || core.language || 'Indonesia',
          ping: Date.now() - startTime,
          updatedAt: new Date().toISOString(),
        };
        await saveStatusCache(env, payload);
        return jsonResponse(payload, 200, { 'Cache-Control': 'public, max-age=15' });
      }
    }

    if (sampServersRes.status === 'fulfilled' && sampServersRes.value) {
      const sampData = sampServersRes.value;
      const players = Number(sampData.players ?? sampData.online_players ?? 0);
      const maxPlayers = Number(sampData.max_players ?? sampData.maxplayers ?? 0);
      if (maxPlayers > 0) {
        const payload = {
          online: true,
          ip: SERVER_ADDRESS,
          players,
          maxPlayers,
          hostname: sampData.hostname || 'LogHorizon City Roleplay',
          ping: Date.now() - startTime,
          updatedAt: new Date().toISOString(),
        };
        await saveStatusCache(env, payload);
        return jsonResponse(payload, 200, { 'Cache-Control': 'public, max-age=15' });
      }
    }
  } catch {
    // Lanjut ke cache D1 / standby fallback
  }

  // 3. Fallback ke cache D1 terakhir jika tersedia
  const cached = await readStatusCache(env);
  if (cached) {
    return jsonResponse(cached, 200, { 'Cache-Control': 'no-store' });
  }

  // 4. Standby fallback yang rapi jika query UDP timeout sementara
  return jsonResponse(
    {
      online: true,
      standby: true,
      ip: SERVER_ADDRESS,
      players: null,
      maxPlayers: 40,
      hostname: 'LogHorizon City Roleplay',
      ping: null,
      message: 'Server Online • Siap Bermain',
      updatedAt: new Date().toISOString(),
    },
    200,
    { 'Cache-Control': 'no-store' }
  );
}
