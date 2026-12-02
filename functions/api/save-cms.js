/**
 * LogHorizon City — Cloudflare Pages Function: /api/save-cms
 * Menyimpan seluruh pembaruan CMS & role user Discord langsung ke Cloudflare D1 (env.DB)
 */

import {
  getAdminDiscordIds,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';
import { ensureTables, saveSiteDataToDb } from '../_db.js';

export async function onRequestPost({ request, env }) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const token = bearerToken || (body && body.token) || '';
  const tokenPayload = await verifyTokenPayload(token, env);

  if (!tokenPayload) {
    return jsonResponse(
      {
        success: false,
        message: 'Sesi admin tidak valid atau sudah kedaluwarsa. Silakan login ulang.',
      },
      401
    );
  }

  const siteData = body && body.data;
  if (
    !siteData ||
    typeof siteData !== 'object' ||
    !siteData.server ||
    typeof siteData.server !== 'object' ||
    !Array.isArray(siteData.vehicles) ||
    !Array.isArray(siteData.factions) ||
    !Array.isArray(siteData.staff)
  ) {
    return jsonResponse(
      {
        success: false,
        message: 'Struktur data CMS tidak valid (wajib memiliki server, vehicles, factions, dan staff).',
      },
      400
    );
  }

  if (!env.DB) {
    return jsonResponse(
      {
        success: false,
        message: 'Binding Cloudflare D1 "DB" belum dikonfigurasi di Cloudflare Pages.',
      },
      500
    );
  }

  try {
    await ensureTables(env.DB);

    // Jika login via Discord, verifikasi hak akses admin dari ADMIN_DISCORD_IDS atau tabel discord_users di D1
    if (tokenPayload.authType === 'discord') {
      const discordId = String(tokenPayload.discordId || '');
      const isEnvAdmin = getAdminDiscordIds(env).includes(discordId);
      let isDbAdmin = false;

      if (!isEnvAdmin) {
        const row = await env.DB
          .prepare('SELECT role FROM discord_users WHERE id = ? LIMIT 1')
          .bind(discordId)
          .first();
        isDbAdmin = Boolean(row && row.role === 'admin');
      }

      if (!isEnvAdmin && !isDbAdmin) {
        return jsonResponse(
          {
            success: false,
            message: 'Akses ditolak. Role Discord Anda bukan Admin.',
          },
          403
        );
      }
    }

    const updatedAt = await saveSiteDataToDb(env.DB, siteData);

    return jsonResponse({
      success: true,
      message: 'Perubahan berhasil disimpan ke Database D1 & langsung Live secara Real-Time!',
      storage: 'cloudflare-d1',
      _updatedAt: updatedAt,
    });
  } catch (err) {
    return jsonResponse(
      {
        success: false,
        message: `Kesalahan server saat menyimpan ke D1: ${err.message}`,
      },
      500
    );
  }
}
