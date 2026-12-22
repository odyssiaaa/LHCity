/**
 * LogHorizon City — Cloudflare Pages Function: /api/save-cms
 * Menyimpan seluruh pembaruan CMS & role user Discord langsung ke Cloudflare D1 (env.DB)
 */

import {
  isAllowedOriginRequest,
  isFounderDiscordId,
  isTokenFounder,
  jsonResponse,
  verifyAdminRequestSession,
} from '../_auth.js';
import { purgeSiteDataCache } from '../_cache.js';
import { ensureTables, getSiteDataFromDb, normalizeVehicleCatalog, recordAdminAuditLog, resolveCanonicalStaffRole, saveSiteDataToDb, syncGlobalSettings } from '../_db.js';
import { sendFlashSaleWebhook } from '../_discord.js';
import { saveKnowledgeEntry } from '../_ai-memory.js';
import { resolveDiscordProfiles } from './discord-user.js';

export async function onRequestPost({ request, env, waitUntil }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  const tokenPayload = auth.payload;

  const siteData = body && body.data;
  if (siteData && typeof siteData === 'object' && !Array.isArray(siteData.staff) && Array.isArray(siteData.team)) {
    siteData.staff = siteData.team;
  }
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
  siteData.vehicles = normalizeVehicleCatalog(siteData.vehicles, { preserveExactList: true });
  syncGlobalSettings(siteData);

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

    const requesterIsFounder = isTokenFounder(tokenPayload, env);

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

      const currentSiteData = await getSiteDataFromDb(env.DB, { includeAdminData: false });
      const currentStaff = Array.isArray(currentSiteData?.staff) ? currentSiteData.staff : [];
      const staffAccessSignatures = (list) => (Array.isArray(list) ? list : [])
        .map((staff) => {
          const did = String(staff?.discordId || staff?.discord_id || staff?.id || '').trim();
          const canonical = resolveCanonicalStaffRole(staff?.role, staff?.division);
          const extraKeys = (Array.isArray(staff?.extraRoles) ? staff.extraRoles : [])
            .map((er) => resolveCanonicalStaffRole(er?.role || er?.key, er?.division).role)
            .sort()
            .join(',');
          return `${did}|${canonical.role}|${canonical.division}|${extraKeys}`;
        })
        .sort();
      if (JSON.stringify(staffAccessSignatures(siteData.staff)) !== JSON.stringify(staffAccessSignatures(currentStaff))) {
        return jsonResponse(
          { success: false, message: 'Hanya Founder yang dapat mengubah daftar atau role akses Staff.' },
          403
        );
      }

      const prevGs = currentSiteData?.globalSettings || {};
      const nextGs = siteData.globalSettings || {};
      const discordConfigChanged =
        String(prevGs.discordUpdateChannelId || '1575522888981946473') !== String(nextGs.discordUpdateChannelId || '1575522888981946473') ||
        String(prevGs.discordUpdateWebhookUrl || '') !== String(nextGs.discordUpdateWebhookUrl || '') ||
        String(prevGs.webhookBugReport || '') !== String(nextGs.webhookBugReport || '') ||
        String(prevGs.webhookPromo || '') !== String(nextGs.webhookPromo || '');
      if (discordConfigChanged) {
        return jsonResponse(
          { success: false, message: 'Hanya Founder yang dapat mengubah konfigurasi Channel & Webhook Discord.' },
          403
        );
      }
    } else if (Array.isArray(siteData.discordUsers)) {
      // Kunci agar 3 ID Founder tidak pernah bisa diturunkan menjadi member
      siteData.discordUsers = siteData.discordUsers.map((u) => ({
        ...u,
        role: isFounderDiscordId(u.id, env) ? 'admin' : u.role === 'admin' ? 'admin' : 'member',
      }));
    }

    // Sinkronkan avatar Discord otomatis untuk staff yang memiliki discordId
    if (Array.isArray(siteData.staff)) {
      const missingIds = siteData.staff
        .filter((s) => s && s.discordId && !s.avatar)
        .map((s) => String(s.discordId).trim());
      if (missingIds.length > 0) {
        try {
          const profiles = await resolveDiscordProfiles(missingIds, env);
          siteData.staff = siteData.staff.map((s) => {
            const did = String(s?.discordId || '').trim();
            const prof = did ? profiles[did] : null;
            if (prof && prof.avatarUrl && !s.avatar) {
              return { ...s, avatar: prof.avatarUrl };
            }
            return s;
          });
        } catch {
          // Abaikan error sync avatar agar save CMS tetap berjalan
        }
      }
    }

    let prevVehiclesForPromo = [];
    try {
      const cfgRow = await env.DB.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data').first();
      if (cfgRow?.value) {
        const prevCfg = JSON.parse(cfgRow.value);
        prevVehiclesForPromo = Array.isArray(prevCfg?.vehicles) ? prevCfg.vehicles : [];
      }
    } catch {}

    const updatedAt = await saveSiteDataToDb(env.DB, siteData);
    await purgeSiteDataCache(request, waitUntil);

    // Kirim webhook promo jika ada item Flash Sale yang baru diaktifkan (non-blocking)
    let promoWarning = '';
    try {
      const prevFlashIds = new Set(prevVehiclesForPromo.filter((v) => v?.is_flash_sale).map((v) => String(v.id || v.modelId)));
      const newlyFlashed = (siteData.vehicles || []).filter((v) => v?.is_flash_sale && !prevFlashIds.has(String(v.id || v.modelId)));
      if (newlyFlashed.length > 0 && siteData.globalSettings?.webhookPromo) {
        const firstFlash = newlyFlashed[0];
        const whRes = await sendFlashSaleWebhook(env, {
          target: newlyFlashed.length === 1 ? firstFlash.name : `${newlyFlashed.length} Kendaraan (${firstFlash.category})`,
          discountPercent: Number(firstFlash.discount_percent || 20),
          flashSaleEndAt: firstFlash.flash_sale_end_at || '',
        }, siteData.globalSettings);
        if (whRes && !whRes.sent && whRes.error) promoWarning = whRes.error;
      }
    } catch (whErr) {
      console.error('[save-cms] Promo webhook error:', whErr?.message || whErr);
      promoWarning = whErr?.message || 'Webhook promo gagal';
    }

    try {
      await recordAdminAuditLog(env.DB, {
        actorDiscordId: tokenPayload.discordId,
        actorName: tokenPayload.username,
        actorRole: requesterIsFounder ? 'Founder' : (tokenPayload.role || 'Admin'),
        actionType: 'CMS_SAVE_PUBLISH',
        target: 'site_data',
        summary: `Simpan & Publish konfigurasi website (${siteData.vehicles?.length || 0} kendaraan, ${siteData.staff?.length || 0} tim, ${siteData.factions?.length || 0} fraksi)`,
        source: 'manual',
      });
    } catch (logErr) {
      console.error('[save-cms] Audit log failed:', logErr?.message || logErr);
    }

    // Auto-learning: sinkronkan FAQ & pengumuman ke ai_knowledge_base dalam batch ringan
    try {
      const kbStmts = [];
      const nowIso = new Date().toISOString();
      if (Array.isArray(siteData.faq) && siteData.faq.length > 0) {
        kbStmts.push(env.DB.prepare("DELETE FROM ai_knowledge_base WHERE category = 'faq_sync' AND source = 'cms_sync'"));
        for (const f of siteData.faq.slice(0, 8)) {
          if (f && f.question && f.answer) {
            kbStmts.push(
              env.DB
                .prepare("INSERT INTO ai_knowledge_base (category, topic, content, source, usage_count, updated_at) VALUES ('faq_sync', ?, ?, 'cms_sync', 1, ?)")
                .bind(String(f.question).trim().slice(0, 140), String(f.answer).trim().slice(0, 1500), nowIso)
            );
          }
        }
      }
      if (kbStmts.length > 0 && typeof env.DB.batch === 'function') {
        await env.DB.batch(kbStmts);
      }
      if (siteData.announcement?.active && siteData.announcement?.text) {
        await saveKnowledgeEntry(env.DB, {
          category: 'announcement',
          topic: 'Pengumuman Kota Terbaru',
          content: siteData.announcement.text,
          source: 'cms_sync',
        });
      }
    } catch (aiErr) {
      console.warn('[save-cms] Auto-learning skipped:', aiErr?.message || aiErr);
    }

    return jsonResponse({
      success: true,
      message: 'Berhasil tersimpan ke Database D1 & langsung Live!',
      ...(promoWarning ? { warning: promoWarning } : {}),
      storage: 'cloudflare-d1',
      _updatedAt: updatedAt,
    });
  } catch (err) {
    console.error('[save-cms] Fatal error:', err);
    return jsonResponse(
      {
        success: false,
        error: err?.message || 'Internal Server Error',
        message: `Kesalahan server saat menyimpan ke D1: ${err?.message || 'unknown error'}`,
      },
      500
    );
  }
}
