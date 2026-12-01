/**
 * LogHorizon City — Cloudflare Pages Function: /api/status
 * Query status server SA-MP 95.135.92.147:5032 via API publik open.mp
 */

import { jsonResponse } from '../_auth.js';

const SERVER_ADDRESS = '95.135.92.147:5032';
const QUERY_TIMEOUT_MS = 3000;

export async function onRequestGet() {
  const startTime = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);

  try {
    const res = await fetch(`https://api.open.mp/server/${SERVER_ADDRESS}`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LogHorizon-City-Portal',
      },
    });

    clearTimeout(timer);
    const ping = Date.now() - startTime;

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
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
    clearTimeout(timer);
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
