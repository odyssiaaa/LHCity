/**
 * LogHorizon City — Cloudflare Pages Function: /api/status
 * Prioritas 1: Jembatan UDP Vercel (timeout 7 detik untuk cold-start)
 * Prioritas 2: API Publik open.mp & samp-servers.net
 */

import { jsonResponse } from '../_auth.js';

const SERVER_ADDRESS = '95.135.92.147:5032';
const VERCEL_TIMEOUT_MS = 7000;
const FALLBACK_TIMEOUT_MS = 3500;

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
  // 1. Panggil jembatan UDP Vercel terlebih dahulu
  try {
    const bridgeData = await fetchWithTimeout(
      `https://lhcityroleplay.vercel.app/api/status?t=${Date.now()}`,
      VERCEL_TIMEOUT_MS
    );
    if (bridgeData && bridgeData.online === true) {
      return jsonResponse(
        {
          online: true,
          ip: bridgeData.ip || SERVER_ADDRESS,
          players: Number(bridgeData.players ?? 0),
          maxPlayers: Number(bridgeData.maxPlayers ?? 40),
          hostname: bridgeData.hostname || 'LogHorizon City Roleplay',
          gamemode: bridgeData.gamemode || 'LHC Roleplay',
          language: bridgeData.language || 'Indonesia',
          ping: bridgeData.ping ?? null,
          updatedAt: bridgeData.updatedAt || new Date().toISOString(),
        },
        200,
        { 'Cache-Control': 'public, max-age=10' }
      );
    }
  } catch {
    // Lanjut ke fallback API publik
  }

  // 2. Fallback ke API publik open.mp
  const startTime = Date.now();
  try {
    const data = await fetchWithTimeout(
      `https://api.open.mp/server/${SERVER_ADDRESS}`,
      FALLBACK_TIMEOUT_MS
    );
    const ping = Date.now() - startTime;
    const core = data.core || data;
    const players = Number(core.pc ?? core.players ?? 0);
    const maxPlayers = Number(core.pm ?? core.maxPlayers ?? 0);
    const isOnline = Boolean(data.active !== false && maxPlayers > 0);

    if (isOnline) {
      return jsonResponse(
        {
          online: true,
          ip: SERVER_ADDRESS,
          players,
          maxPlayers,
          hostname: core.hn || core.hostname || 'LogHorizon City Roleplay',
          gamemode: core.gm || core.gamemode || 'LHC Roleplay',
          language: core.la || core.language || 'Indonesia',
          ping,
          updatedAt: new Date().toISOString(),
        },
        200,
        { 'Cache-Control': 'public, max-age=15' }
      );
    }
  } catch {
    // Lanjut ke fallback samp-servers.net
  }

  // 3. Fallback ke API samp-servers.net
  try {
    const sampData = await fetchWithTimeout(
      `https://samp-servers.net/api/server/${SERVER_ADDRESS}`,
      FALLBACK_TIMEOUT_MS
    );
    const players = Number(sampData.players ?? sampData.online_players ?? 0);
    const maxPlayers = Number(sampData.max_players ?? sampData.maxplayers ?? 0);
    if (maxPlayers > 0) {
      return jsonResponse(
        {
          online: true,
          ip: SERVER_ADDRESS,
          players,
          maxPlayers,
          hostname: sampData.hostname || 'LogHorizon City Roleplay',
          ping: Date.now() - startTime,
          updatedAt: new Date().toISOString(),
        },
        200,
        { 'Cache-Control': 'public, max-age=15' }
      );
    }
  } catch {
    // Semua sumber gagal
  }

  return jsonResponse(
    {
      online: false,
      ip: SERVER_ADDRESS,
      players: 0,
      maxPlayers: 0,
      hostname: 'LogHorizon City Roleplay',
      ping: null,
      error: 'Server tidak merespons atau sedang offline',
    },
    200,
    { 'Cache-Control': 'public, max-age=10' }
  );
}
