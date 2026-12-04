/**
 * LogHorizon City — Cloudflare Pages Function: /api/save-cms
 * Menyimpan seluruh pembaruan CMS & role user Discord langsung ke Cloudflare D1 (env.DB)
 */

import {
  extractTokenFromRequest,
  getAdminDiscordIds,
  isFounderDiscordId,
  isAllowedOriginRequest,
  isTokenFounder,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';
import { ensureTables, saveSiteDataToDb } from '../_db.js';
import { saveKnowledgeEntry } from '../_ai-memory.js';

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const token = extractTokenFromRequest(request, body);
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
        message: 'Binding Database D1 (DB) belum aktif di Cloudflare Pages.',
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

    const requesterIsFounder = isTokenFounder(tokenPayload);

    // Ambil daftar discord_users yang tersimpan saat ini di D1 untuk proteksi role
    const { results: existingDbUsers } = await env.DB
      .prepare('SELECT id, username, avatar, role, last_login AS lastLogin FROM discord_users')
      .all();
    const currentDbUsers = Array.isArray(existingDbUsers) ? existingDbUsers : [];

    // Jika bukan Founder, tolak perubahan pada discord_users (tidak boleh mengangkat/menurunkan Admin)
    if (!requesterIsFounder) {
      const incomingUsers = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
      const currentMap = new Map(currentDbUsers.map((u) => [String(u.id), u.role === 'admin' ? 'admin' : 'member']));
      const incomingMap = new Map(incomingUsers.map((u) => [String(u.id), u.role === 'admin' ? 'admin' : 'member']));

      const roleChanged =
        currentMap.size !== incomingMap.size ||
        Array.from(currentMap.entries()).some(([id, role]) => incomingMap.get(id) !== role);

      if (roleChanged) {
        return jsonResponse(
          {
            success: false,
            message: 'Hanya Owner / Founder (odyssia, Allegrio, Abbasta) yang dapat mengubah hak akses Admin.',
          },
          403
        );
      }
      // Pastikan tabel discord_users tetap utuh milik D1
      siteData.discordUsers = currentDbUsers;
    } else if (Array.isArray(siteData.discordUsers)) {
      // Kunci agar 3 ID Founder tidak pernah bisa diturunkan menjadi member
      siteData.discordUsers = siteData.discordUsers.map((u) => ({
        ...u,
        role: isFounderDiscordId(u.id) ? 'admin' : u.role === 'admin' ? 'admin' : 'member',
      }));
    }

    const updatedAt = await saveSiteDataToDb(env.DB, siteData);

    // Auto-learning: sinkronkan FAQ & pengumuman ke ai_knowledge_base
    try {
      if (Array.isArray(siteData.faq)) {
        for (const f of siteData.faq.slice(0, 12)) {
          if (f && f.question && f.answer) {
            await saveKnowledgeEntry(env.DB, {
              category: 'faq_sync',
              topic: f.question,
              content: f.answer,
              source: 'cms_sync',
            });
          }
        }
      }
      if (siteData.announcement?.active && siteData.announcement?.text) {
        await saveKnowledgeEntry(env.DB, {
          category: 'announcement',
          topic: 'Pengumuman Kota Terbaru',
          content: siteData.announcement.text,
          source: 'cms_sync',
        });
      }
    } catch {
      // Abaikan error auto-learning agar save CMS tidak terganggu
    }

    return jsonResponse({
      success: true,
      message: 'Berhasil tersimpan ke Database D1 & langsung Live!',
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
