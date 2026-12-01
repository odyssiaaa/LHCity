/**
 * LogHorizon City — Cloudflare Pages Function: /api/status
 * Prioritas 1: Jembatan UDP Vercel (https://lhcityroleplay.vercel.app/api/status)
 * Prioritas 2: API Publik open.mp (https://api.open.mp/server/95.135.92.147:5032)
 */

import { jsonResponse } from '../_auth.js';

const SERVER_ADDRESS = '95.135.92.147:5032';
const VERCEL_BRIDGE_URL = 'https://lhcityroleplay.vercel.app/api/status';
const OPENMP_API_URL = `https://api.open.mp/server/${SERVER_ADDRESS}`;
const QUERY_TIMEOUT_MS = 3500;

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

export async function onRequestGet() {
  // 1. Coba jembatan UDP Vercel terlebih dahulu
  try {
    const bridgeData = await fetchWithTimeout(VERCEL_BRIDGE_URL, QUERY_TIMEOUT_MS);
    if (bridgeData && typeof bridgeData.online === 'boolean') {
      return jsonResponse(bridgeData, 200, { 'Cache-Control': 'public, max-age=10' });
    }
  } catch {
    // Lanjut ke fallback API publik
  }

  // 2. Fallback ke API publik open.mp
  const startTime = Date.now();
  try {
    const data = await fetchWithTimeout(OPENMP_API_URL, QUERY_TIMEOUT_MS);
    const ping = Date.now() - startTime;
    const core = data.core || data;
    const players = Number(core.pc ?? core.players ?? 0);
    const maxPlayers = Number(core.pm ?? core.maxPlayers ?? 0);
    const isOnline = Boolean(data.active !== false && maxPlayers > 0);

    return jsonResponse(
      {
        online: isOnline,
        ip: SERVER_ADDRESS,
        players,
        maxPlayers,
        hostname: core.hn || core.hostname || 'LogHorizon City Roleplay',
        gamemode: core.gm || core.gamemode || 'LHC Roleplay',
        language: core.la || core.language || 'Indonesia',
        passworded: Boolean(core.pa ?? core.passworded ?? false),
        ping,
        updatedAt: new Date().toISOString(),
      },
      200,
      { 'Cache-Control': 'public, max-age=15' }
    );
  } catch {
    return jsonResponse(
      {
        online: false,
        ip: SERVER_ADDRESS,
        players: 0,
        maxPlayers: 0,
        hostname: 'LogHorizon City Roleplay',
        gamemode: 'LHC Roleplay',
        language: 'Indonesia',
        passworded: false,
        ping: null,
        error: 'Server tidak merespons atau sedang offline',
      },
      200,
      { 'Cache-Control': 'public, max-age=10' }
    );
  }
}
