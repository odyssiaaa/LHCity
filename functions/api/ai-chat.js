/**
 * LogHorizon City — Cloudflare Pages Function: /api/ai-chat
 * Multi-AI Free Failover Engine (Gemini -> Groq -> Mistral -> OpenRouter -> Workers AI -> Local)
 * dengan isolasi keamanan ketat antara mode "public" dan mode "admin".
 */

import {
  getStaffProfileForDiscordId,
  getUserFinancePermission,
  isAllowedOriginRequest,
  isFounderDiscordId,
  isTokenFounder,
  jsonResponse,
  removeSensitiveFields,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  DEFAULT_DISCORD_INVITE_URL,
  addBugReportReply,
  calculateSpenderTier,
  accumulateTopSpenderDonation,
  createFinanceTransaction,
  createServerUpdate,
  deleteCityEvent,
  deleteServerUpdate,
  deleteVoucher,
  getBugReportByIdOrCode,
  getBugReportsFromDb,
  getCityEventsFromDb,
  getDefaultSiteData,
  getFinanceSummaryFromDb,
  getFinanceTransactionsFromDb,
  getJakartaMonthKey,
  getOfficialVehiclePrice,
  getServerUpdatesFromDb,
  getSiteDataFromDb,
  getVouchersFromDb,
  isUnlimitedVehicleSlot,
  normalizeBugReportPriority,
  normalizeBugReportStatus,
  normalizeServerUpdateCategory,
  normalizeServerUpdateHighlights,
  normalizeVoucherCode,
  parseServerIpPort,
  recordAdminAuditLog,
  resolveCanonicalStaffRole,
  resolveVehicleEffectivePricing,
  saveCmsSectionToDb,
  saveSiteDataToDb,
  syncGlobalSettings,
  touchSiteConfigUpdatedAt,
  updateBugReportStatus,
  updateServerUpdate,
  upsertCityEvent,
  upsertDiscordUser,
  upsertRegisteredUser,
  upsertVoucher,
} from '../_db.js';
import { sendFlashSaleWebhook, sendServerUpdateToDiscord } from '../_discord.js';
import { buildLocalGreetingReply, routeAiRequest } from '../_ai-router.js';
import {
  deleteKnowledgeById,
  getRecentChatLogs,
  getRelevantKnowledge,
  logAiChat,
  saveKnowledgeEntry,
} from '../_ai-memory.js';
import { resolveDiscordProfiles } from './discord-user.js';

const publicAiRateLimits = new Map();
const PUBLIC_AI_RATE_LIMIT = 15;
const PUBLIC_AI_WINDOW_SECONDS = 60;
const rateLimitTableReady = new WeakMap();
const rateLimitCleanupWindows = new WeakMap();

async function hashIpAddress(ipAddress) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ipAddress));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function checkMemoryRateLimit(key, windowStart) {
  for (const [storedKey, entry] of publicAiRateLimits) {
    if (entry.windowStart < windowStart) publicAiRateLimits.delete(storedKey);
  }
  const current = publicAiRateLimits.get(key);
  const count = current?.windowStart === windowStart ? current.count + 1 : 1;
  publicAiRateLimits.set(key, { windowStart, count });
  return count;
}

function formatVehicleSlot(vehicle) {
  return isUnlimitedVehicleSlot(vehicle)
    ? 'Unlimited Slot'
    : `${Number(vehicle.sold) || 0}/${Number(vehicle.maxSlot)} Slot`;
}

async function consumePublicAiRateLimit(env, ipAddress) {
  const windowStart = Math.floor(Date.now() / (PUBLIC_AI_WINDOW_SECONDS * 1000));
  const ipHash = await hashIpAddress(ipAddress);
  let count;

  if (env.DB) {
    try {
      let tableReady = rateLimitTableReady.get(env.DB);
      if (!tableReady) {
        tableReady = env.DB
          .prepare(
            `CREATE TABLE IF NOT EXISTS ai_public_rate_limits (
              ip_hash TEXT NOT NULL,
              window_start INTEGER NOT NULL,
              count INTEGER NOT NULL,
              PRIMARY KEY (ip_hash, window_start)
            )`
          )
          .run()
          .catch((error) => {
            rateLimitTableReady.delete(env.DB);
            throw error;
          });
        rateLimitTableReady.set(env.DB, tableReady);
      }
      await tableReady;
      await env.DB
        .prepare(
          `INSERT INTO ai_public_rate_limits (ip_hash, window_start, count)
           VALUES (?, ?, 1)
           ON CONFLICT(ip_hash, window_start) DO UPDATE SET count = count + 1`
        )
        .bind(ipHash, windowStart)
        .run();
      const row = await env.DB
        .prepare('SELECT count FROM ai_public_rate_limits WHERE ip_hash = ? AND window_start = ?')
        .bind(ipHash, windowStart)
        .first();
      count = Number(row?.count || 0);
      if (windowStart % 5 === 0 && rateLimitCleanupWindows.get(env.DB) !== windowStart) {
        rateLimitCleanupWindows.set(env.DB, windowStart);
        try {
          await env.DB
            .prepare('DELETE FROM ai_public_rate_limits WHERE window_start < ?')
            .bind(windowStart - 5)
            .run();
        } catch (error) {
          console.error('[ai-chat] D1 public rate-limit cleanup failed:', error);
        }
      }
    } catch (error) {
      console.error('[ai-chat] D1 public rate-limit failed; using isolate memory:', error);
    }
  }

  if (!Number.isFinite(count) || count < 1) {
    count = checkMemoryRateLimit(ipHash, windowStart);
  }
  return { allowed: count <= PUBLIC_AI_RATE_LIMIT, count };
}

function extractJsonFromText(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Tidak menemukan objek JSON valid dalam respons AI.');
  }
}

function parseRupiahAmount(raw) {
  const lower = String(raw || '').toLowerCase().trim();
  const numMatch = lower.match(/(\d+(?:[.,]\d+)*)(?:\s*(rb|ribu|k|jt|juta)\b)?/);
  if (!numMatch) return null;
  const digits = Number(numMatch[1].replace(/[.,]/g, ''));
  if (!Number.isFinite(digits)) return null;
  const unit = numMatch[2] || '';
  if (unit === 'rb' || unit === 'ribu' || unit === 'k') return digits * 1000;
  if (unit === 'jt' || unit === 'juta') return digits * 1000000;
  return digits;
}

function getTopSpenderIdentity(spender) {
  return JSON.stringify([
    String(spender.nama_ic || '').toLowerCase(),
    spender.periode === 'all_time' ? 'all_time' : 'monthly',
    String(spender.discord_username || '').toLowerCase(),
  ]);
}

const SEED_TOP_SPENDER_IDENTITIES = new Set(
  (getDefaultSiteData().topSpenders || []).map(getTopSpenderIdentity)
);

function isSeedTopSpender(spender) {
  return SEED_TOP_SPENDER_IDENTITIES.has(getTopSpenderIdentity(spender));
}

function normalizeAdminCommandText(text) {
  return String(text || '')
    .replace(/\b(?:hlper|hlpr|helpr|hepler|helpre|hlprr)\b/gi, 'helper')
    .replace(/\b(?:staf|stafff)\b/gi, 'staff')
    .replace(/\b(?:admn|adnim)\b/gi, 'admin')
    .replace(/\b(?:devloper|devoloper|develper)\b/gi, 'developer')
    .replace(/\b(?:stramer|stremer|stremar)\b/gi, 'streamer')
    .replace(/\b(?:donatr|donatru|donatour)\b/gi, 'donatur')
    .replace(/\b(?:rekrutm[ae]n|rekruitmen|rekrumen)\b/gi, 'rekrutmen')
    .replace(/\b(?:pengumman|pengumuan|pengumumn)\b/gi, 'pengumuman')
    .replace(/\b(?:slott|slotnya)\b/gi, 'slot')
    .replace(/\b(?:faksion|faktion|faksi)\b/gi, 'faction');
}

function isCmsChangeRequest(message) {
  const normalized = normalizeAdminCommandText(message).trim();
  if (
    /^(?:apa|bagaimana|gimana|kenapa|mengapa|siapa|kapan|di mana|jelaskan|ceritakan|what|how|why|who|when)\b/i.test(normalized) ||
    /\b(?:jelaskan|ceritakan|terangkan|describe|explain|what is|how to|bagaimana cara|cara untuk)\b/i.test(normalized)
  ) {
    return false;
  }
  return /\b(?:ubah(?:kan|lah)?|mengubah|ganti(?:kan)?|atur|set(?:el)?|jadiin|jadi|angkat|jadikan|promosi(?:kan)?|reset|hapus|tambah(?:kan)?|kurangi|naikkan|turunkan|perbarui|update|edit|delete|remove|add|change|clear|publish|simpan|nonaktifkan|aktifkan|nyalakan|matikan|make|kirim|pasang|masukkan|terapkan|buka|tutup|ajari|pelajari|ingat|bikin|buatkan|tulis(?:kan)?|rilis|posting|sematkan|pin|catat)\b/i.test(
    normalized
  ) || /\b(?:buat\s+(?:(?:semua|seluruh)\s+)?(?:kendaraan|vehicle|harga|slot|faction|instansi|banner|top spender|staff|pengumuman|popup|faq|peraturan)|changelog|patch\s*notes?|catatan\s*pembaruan|update\s*kota|link\s*(?:dc|discord))\b/i.test(
    normalized
  );
}

function formatProviderErrors(errors) {
  return (Array.isArray(errors) ? errors : []).map((error) => String(error).slice(0, 500));
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout ${Math.round(ms / 1000)}s (${label})`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function verifyAdminSession(request, body, env) {
  return verifyAdminRequestSession(request, env, { body });
}

// =========================================================================
// SMART PATCH ENGINE & NATURAL LANGUAGE LOCAL PARSER
// =========================================================================
const FACTION_ALIASES = {
  'kepolisian-daerah': ['kepolisian', 'polisi', 'police', 'sapd', 'polda', 'lhc pd', 'polres'],
  'paramedis-kota': ['paramedis', 'medis', 'ems', 'rumah sakit', 'dokter', 'rs', 'hospital'],
  'pring-sewu-beach-club': ['pring sewu', 'pringsewu', 'beach club', 'pring'],
  'pemerintah-daerah': ['pemerintah', 'pemda', 'government', 'gov', 'balai kota'],
  'bennys-automotive': ['bennys', "benny's", 'benny', 'automotive'],
  uber: ['uber', 'taksi', 'taxi', 'ojek'],
  'pinky-tiger-club': ['pinky tiger', 'pinky', 'tiger club', 'tiger'],
  'pewarta-berita-kota': ['pewarta', 'jurnalis', 'wartawan', 'berita kota', 'news', 'media'],
  'driftking-workshop': ['driftking', 'drift king'],
  'jaya-abadi': ['jaya abadi', 'jaya'],
  'sri-mersing-resto': ['sri mersing', 'mersing', 'sri'],
};

const FACTION_STOP_WORDS = new Set([
  'loghorizon', 'city', 'kota', 'daerah', 'club', 'beach', 'resto',
  'workshop', 'berita', 'instansi', 'faction', 'bisnis', 'resmi',
]);

function matchFactionsFromText(text, factions) {
  const lower = String(text || '').toLocaleLowerCase('id-ID').trim();
  if (!lower || !Array.isArray(factions)) return [];
  const matches = [];
  for (const f of factions) {
    if (!f || typeof f !== 'object') continue;
    const fid = String(f.id || '').toLocaleLowerCase('id-ID').trim();
    const fname = String(f.name || '').toLocaleLowerCase('id-ID').trim();
    if (!fname && !fid) continue;
    if ((fid && lower.includes(fid)) || (fname && (lower.includes(fname) || fname.includes(lower)))) {
      matches.push(f);
      continue;
    }
    const aliases = FACTION_ALIASES[fid] || [];
    if (aliases.some((alias) => new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(lower))) {
      matches.push(f);
      continue;
    }
    const tokens = fname
      .split(/[^a-z0-9]+/i)
      .map((t) => t.trim())
      .filter((t) => t.length >= 4 && !FACTION_STOP_WORDS.has(t));
    if (tokens.some((tok) => new RegExp(`(^|[^a-z0-9])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(lower))) {
      matches.push(f);
    }
  }
  return matches;
}
async function enrichUpdatedStaffProfiles(updatedData, env) {
  if (!updatedData || !Array.isArray(updatedData.staff)) return updatedData;
  const ids = updatedData.staff
    .filter((s) => s && s.discordId && (!s.avatar || /^Staff_\d{4}$/i.test(String(s.name || ''))))
    .map((s) => String(s.discordId).trim());
  if (ids.length === 0) return updatedData;
  try {
    const profiles = await resolveDiscordProfiles(ids, env);
    updatedData.staff = updatedData.staff.map((s) => {
      const did = String(s?.discordId || '').trim();
      const prof = did ? profiles[did] : null;
      if (!prof) return s;
      const next = { ...s };
      if (!next.avatar && prof.avatarUrl) next.avatar = prof.avatarUrl;
      if (/^Staff_\d{4}$/i.test(String(next.name || '')) && (prof.displayName || prof.username)) {
        next.name = prof.displayName || prof.username;
        next.initials = String(next.name).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || next.initials;
      }
      return next;
    });
  } catch {
    // Abaikan jika gagal mengambil profil Discord
  }
  return updatedData;
}

function applyPatchOperations(baseData, operations) {
  const next = JSON.parse(JSON.stringify(baseData || {}));
  if (!Array.isArray(operations)) return next;

  for (const op of operations) {
    if (!op || !op.action) continue;

    switch (op.action) {
      case 'set_all_vehicle_price': {
        const price = Number(op.price);
        if (Number.isFinite(price) && price >= 0 && Array.isArray(next.vehicles)) {
          next.vehicles = next.vehicles.map((v) => ({
            ...v,
            price: getOfficialVehiclePrice(v.category, v.maxSlot, v.isUnlimited) ?? price,
          }));
        }
        break;
      }

      case 'reset_all_slots': {
        if (Array.isArray(next.vehicles)) {
          next.vehicles = next.vehicles.map((v) => ({ ...v, sold: 0 }));
        }
        break;
      }

      case 'update_vehicle': {
        if (Array.isArray(next.vehicles) && op.name) {
          const target = String(op.name).toLowerCase().trim();
          next.vehicles = next.vehicles.map((v) => {
            const vn = String(v.name || '').toLowerCase();
            if (vn === target || vn.includes(target) || target.includes(vn)) {
              const updated = { ...v };
              if (op.price !== undefined && Number.isFinite(Number(op.price)) && Number(op.price) >= 0) {
                updated.price = Math.round(Number(op.price));
                updated._priceOverridden = true;
              }
              if (op.sold !== undefined && Number.isFinite(Number(op.sold))) updated.sold = Math.max(0, Math.round(Number(op.sold)));
              if (op.maxSlot !== undefined) {
                const maxSlot = Number(op.maxSlot);
                updated.maxSlot = op.maxSlot === null || op.maxSlot === '' || !Number.isFinite(maxSlot) || maxSlot <= 0
                  ? -1
                  : Math.max(1, Math.round(maxSlot));
                updated.isUnlimited = updated.maxSlot <= 0;
                updated._maxSlotOverridden = true;
              }
              if (op.isUnlimited === true) {
                updated.isUnlimited = true;
                updated.maxSlot = -1;
                updated._maxSlotOverridden = true;
              }
              if (op.category) {
                updated.category = String(op.category);
                updated._categoryOverridden = true;
              }
              if (op.description !== undefined) {
                updated.description = String(op.description);
                updated.specs = String(op.description);
                updated._descriptionOverridden = true;
              }
              if (op.image) {
                updated.image = String(op.image);
                updated._imageOverridden = true;
              }
              if (op.price === undefined && !updated._priceOverridden) {
                updated.price = getOfficialVehiclePrice(updated.category, updated.maxSlot, updated.isUnlimited) ?? updated.price;
              }
              return updated;
            }
            return v;
          });
        }
        break;
      }

      case 'add_vehicle': {
        if (!Array.isArray(next.vehicles)) next.vehicles = [];
        const vname = String(op.name || '').trim();
        if (vname) {
          const maxSlotNum = op.isUnlimited || Number(op.maxSlot) <= 0 ? -1 : Math.max(1, Math.round(Number(op.maxSlot) || 2));
          const unlimited = maxSlotNum <= 0;
          const cat = String(op.category || 'Kendaraan Darat');
          const desc = String(op.description || `Kendaraan ${cat} eksklusif LogHorizon City.`).trim();
          const usedModelIds = new Set(next.vehicles.map((v) => Number(v.modelId)));
          let modelId = Number(op.modelId);
          if (!Number.isFinite(modelId) || modelId <= 0 || usedModelIds.has(modelId)) {
            modelId = 9001;
            while (usedModelIds.has(modelId)) modelId += 1;
          }
          next.vehicles.push({
            id: vname.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `veh-${modelId}`,
            name: vname,
            modelId,
            category: cat,
            description: desc,
            specs: desc,
            price: Math.max(0, Math.round(Number(op.price) || 75000)),
            sold: 0,
            maxSlot: maxSlotNum,
            ...(unlimited ? { isUnlimited: true } : {}),
            image: String(op.image || '/assets/vehicle-placeholder.svg').trim(),
            _isCustom: true,
          });
        }
        break;
      }

      case 'delete_vehicle': {
        if (Array.isArray(next.vehicles) && op.name) {
          const target = String(op.name).toLowerCase().trim();
          next.vehicles = next.vehicles.filter((v) => String(v.name || '').toLowerCase() !== target);
        }
        break;
      }

      case 'set_vehicle_promo': {
        if (!Array.isArray(next.vehicles)) break;
        const matchedSet = new Set(findPromoTargetVehicles(next.vehicles, op));
        const discType = op.discountType === 'fixed' || (Number(op.discountAmount) > 0 && op.discountType !== 'percent') ? 'fixed' : 'percent';
        const fixedAmt = Math.max(0, Math.round(Number(op.discountAmount) || 0));
        const clearPromo = Boolean(op.clearPromo) || (discType === 'fixed' ? fixedAmt <= 0 && Number(op.discountPercent) === 0 : Number(op.discountPercent) === 0);
        const pct = clearPromo ? 0 : Math.min(90, Math.max(1, Math.round(Number(op.discountPercent) || 20)));
        const isFlash = Boolean(op.isFlashSale);
        let flashEndAt = String(op.flashSaleEndAt || '').trim();
        if (isFlash && !flashEndAt && Number(op.durationHours) > 0) {
          flashEndAt = new Date(Date.now() + Number(op.durationHours) * 3600 * 1000).toISOString();
        }
        next.vehicles = next.vehicles.map((v) => {
          if (!matchedSet.has(v)) return v;
          const copy = { ...v };
          if (clearPromo) {
            delete copy.original_price;
            delete copy.discount_type;
            delete copy.discount_amount;
            delete copy.discount_percent;
            delete copy.discount_price;
            delete copy.is_flash_sale;
            delete copy.flash_sale_end_at;
            return copy;
          }
          const base = Number(copy.original_price || copy.price) || 0;
          copy.original_price = base;
          if (discType === 'fixed' && fixedAmt > 0) {
            const cut = Math.min(base, fixedAmt);
            copy.discount_type = 'fixed';
            copy.discount_amount = cut;
            copy.discount_price = Math.max(0, base - cut);
            copy.discount_percent = base > 0 ? Math.min(99, Math.max(1, Math.round((cut / base) * 100))) : 0;
          } else {
            const roundedDisc = Math.round((base * (100 - pct)) / 100000) * 1000;
            const computedDiscPrice = roundedDisc >= 1000 && roundedDisc < base
              ? roundedDisc
              : Math.max(0, Math.round((base * (100 - pct)) / 100));
            copy.discount_type = 'percent';
            delete copy.discount_amount;
            copy.discount_percent = pct;
            copy.discount_price = Number(op.discountPrice) > 0 && Number(op.discountPrice) < base
              ? Math.round(Number(op.discountPrice))
              : computedDiscPrice;
          }
          copy.is_flash_sale = isFlash;
          if (isFlash && flashEndAt) copy.flash_sale_end_at = flashEndAt;
          else if (!isFlash) delete copy.flash_sale_end_at;
          return copy;
        });
        break;
      }

      case 'update_global_settings': {
        if (!next.globalSettings || typeof next.globalSettings !== 'object') next.globalSettings = {};
        if (!next.server || typeof next.server !== 'object') next.server = {};
        const prevIp = next.globalSettings.serverIp || (next.server.ip ? `${next.server.ip}:${next.server.port || 7035}` : '');
        const prevDiscord = next.globalSettings.discordInviteUrl || next.server.discordUrl || '';
        if (op.serverName) next.globalSettings.serverName = String(op.serverName).trim();
        if (op.discordInviteUrl) next.globalSettings.discordInviteUrl = String(op.discordInviteUrl).trim();
        if (op.serverIp) next.globalSettings.serverIp = parseServerIpPort(op.serverIp, next.server.ip, next.server.port).serverIp;
        if (op.serverMode) next.globalSettings.serverMode = String(op.serverMode).trim();
        if (typeof op.heroVideoActive === 'boolean') next.globalSettings.heroVideoActive = op.heroVideoActive;
        if (op.heroVideoUrl !== undefined) next.globalSettings.heroVideoUrl = String(op.heroVideoUrl).trim();
        if (op.discordUpdateChannelId !== undefined) next.globalSettings.discordUpdateChannelId = String(op.discordUpdateChannelId).trim();
        if (op.discordUpdateWebhookUrl !== undefined) next.globalSettings.discordUpdateWebhookUrl = String(op.discordUpdateWebhookUrl).trim();
        if (op.webhookBugReport !== undefined) next.globalSettings.webhookBugReport = String(op.webhookBugReport).trim();
        if (op.webhookPromo !== undefined) next.globalSettings.webhookPromo = String(op.webhookPromo).trim();
        if (op.pcClientUrl || op.androidLauncherUrl || op.voicePluginUrl) {
          next.globalSettings.downloadLinks = {
            ...(next.globalSettings.downloadLinks || next.downloads || {}),
            ...(op.pcClientUrl ? { pcClientUrl: String(op.pcClientUrl).trim() } : {}),
            ...(op.androidLauncherUrl ? { androidLauncherUrl: String(op.androidLauncherUrl).trim() } : {}),
            ...(op.voicePluginUrl ? { voicePluginUrl: String(op.voicePluginUrl).trim() } : {}),
          };
        }
        if (op.bannerText !== undefined || op.bannerLink !== undefined || typeof op.bannerActive === 'boolean') {
          next.globalSettings.welcomeBanner = {
            ...(next.globalSettings.welcomeBanner || next.announcement || {}),
            ...(typeof op.bannerActive === 'boolean' ? { active: op.bannerActive } : {}),
            ...(op.bannerText !== undefined ? { text: String(op.bannerText).trim() } : {}),
            ...(op.bannerLink !== undefined ? { link: String(op.bannerLink).trim() } : {}),
          };
        }
        syncGlobalSettings(next, { preferGlobal: true, previousServerIp: prevIp });
        if (op.discordInviteUrl && next.popupAnnouncement && prevDiscord && next.popupAnnouncement.ctaUrl === prevDiscord) {
          next.popupAnnouncement.ctaUrl = next.globalSettings.discordInviteUrl;
        }
        break;
      }

      case 'update_faction': {
        if (Array.isArray(next.factions) && op.name) {
          const target = String(op.name).toLowerCase().trim();
          const matched = matchFactionsFromText(target, next.factions);
          const matchedIds = new Set(matched.map((m) => String(m.id || m.name || '').toLowerCase()));
          next.factions = next.factions.map((f) => {
            const fn = String(f.name || '').toLowerCase();
            const fid = String(f.id || '').toLowerCase();
            const isMatch = fid === target || fn === target || (matchedIds.size === 1 && (matchedIds.has(fid) || matchedIds.has(fn)));
            if (!isMatch) return f;
            return {
              ...f,
              ...(op.newName ? { name: String(op.newName).trim() } : {}),
              ...(op.status ? { status: op.status === 'Tutup' ? 'Tutup' : 'Open Recruitment' } : {}),
              ...(op.description ? { description: String(op.description).trim() } : {}),
              ...(op.category ? { category: String(op.category).trim() } : {}),
            };
          });
        }
        break;
      }

      case 'set_faction_status': {
        if (Array.isArray(next.factions)) {
          const target = String(op.name || '').toLowerCase().trim();
          const nextStatus = op.status === 'Tutup' ? 'Tutup' : 'Open Recruitment';
          const isAll = target === 'all' || target === 'semua';
          const aliasMatched = !isAll ? matchFactionsFromText(target, next.factions) : [];
          const matchedIds = new Set(aliasMatched.map((m) => String(m.id || m.name || '').toLowerCase()));
          next.factions = next.factions.map((f) => {
            const fn = String(f.name || '').toLowerCase();
            const fid = String(f.id || '').toLowerCase();
            const isMatch =
              isAll ||
              fid === target ||
              fn === target ||
              (matchedIds.size === 1 && (matchedIds.has(fid) || matchedIds.has(fn)));
            const { quota, ...rest } = f;
            if (isMatch) {
              return { ...rest, status: nextStatus };
            }
            return rest;
          });
        }
        break;
      }

      case 'set_badside_status': {
        if (!next.badsideImport) next.badsideImport = {};
        if (op.status) next.badsideImport.status = op.status === 'Tutup' ? 'Tutup' : 'Open Import';
        if (op.title) next.badsideImport.title = String(op.title);
        if (op.description) next.badsideImport.description = String(op.description);
        break;
      }

      case 'set_announcement': {
        if (!next.announcement) next.announcement = { active: true, text: '', link: '#cara-main' };
        if (typeof op.active === 'boolean') next.announcement.active = op.active;
        if (op.text !== undefined) next.announcement.text = String(op.text);
        if (op.link !== undefined) next.announcement.link = String(op.link);
        break;
      }

      case 'set_popup_announcement': {
        if (!next.popupAnnouncement) {
          next.popupAnnouncement = { active: false, badge: 'PENGUMUMAN PENTING', title: '', message: '', ctaText: '', ctaUrl: '', version: 1 };
        }
        if (typeof op.active === 'boolean') next.popupAnnouncement.active = op.active;
        if (op.badge !== undefined) next.popupAnnouncement.badge = String(op.badge || 'PENGUMUMAN PENTING');
        if (op.title !== undefined) next.popupAnnouncement.title = String(op.title);
        if (op.message !== undefined) next.popupAnnouncement.message = String(op.message);
        if (op.ctaText !== undefined) next.popupAnnouncement.ctaText = String(op.ctaText);
        if (op.ctaUrl !== undefined) next.popupAnnouncement.ctaUrl = String(op.ctaUrl);
        if (op.republish || op.active === true || op.title !== undefined || op.message !== undefined) {
          next.popupAnnouncement.version = Date.now();
        }
        break;
      }

      case 'upsert_rule':
      case 'add_rule': {
        const grp = ['cityRules', 'criminalRules', 'rpGlossary'].includes(op.group) ? op.group : 'cityRules';
        if (!next.rules) next.rules = { cityRules: [], criminalRules: [], rpGlossary: [] };
        if (!Array.isArray(next.rules[grp])) next.rules[grp] = [];
        const title = String(op.title || (grp === 'rpGlossary' ? 'Istilah Baru' : 'Aturan Baru')).trim();
        const existingIdx = next.rules[grp].findIndex((r) => String(r.title || '').toLowerCase() === title.toLowerCase());
        const item =
          grp === 'rpGlossary'
            ? { title, description: String(op.description || '').trim() }
            : { code: String(op.code || (grp === 'criminalRules' ? `KR-0${next.rules[grp].length + 1}` : `CR-0${next.rules[grp].length + 1}`)), title, description: String(op.description || '').trim() };
        if (existingIdx !== -1) next.rules[grp][existingIdx] = { ...next.rules[grp][existingIdx], ...item };
        else next.rules[grp].push(item);
        break;
      }

      case 'delete_rule': {
        const grp = ['cityRules', 'criminalRules', 'rpGlossary'].includes(op.group) ? op.group : 'cityRules';
        if (next.rules && Array.isArray(next.rules[grp]) && op.title) {
          const target = String(op.title).toLowerCase().trim();
          next.rules[grp] = next.rules[grp].filter(
            (r) => !String(r.title || '').toLowerCase().includes(target) && String(r.code || '').toLowerCase() !== target
          );
        }
        break;
      }

      case 'upsert_faq': {
        if (!Array.isArray(next.faq)) next.faq = [];
        const question = String(op.question || '').trim();
        const answer = String(op.answer || '').trim();
        if (question && answer) {
          const idx = next.faq.findIndex((f) => String(f.question || '').toLowerCase() === question.toLowerCase());
          if (idx !== -1) next.faq[idx] = { question, answer };
          else next.faq.push({ question, answer });
        }
        break;
      }

      case 'delete_faq': {
        if (Array.isArray(next.faq) && op.question) {
          const target = String(op.question).toLowerCase().trim();
          next.faq = next.faq.filter((f) => !String(f.question || '').toLowerCase().includes(target));
        }
        break;
      }

      case 'set_discord_role': {
        if (!Array.isArray(next.discordUsers)) next.discordUsers = [];
        const uid = String(op.id || '').trim();
        const uname = String(op.username || '').trim();
        const targetRole = isFounderDiscordId(uid) ? 'admin' : op.role === 'admin' ? 'admin' : 'member';
        const existingIdx = next.discordUsers.findIndex(
          (u) => (uid && String(u.id) === uid) || (uname && String(u.username || '').toLowerCase() === uname.toLowerCase())
        );
        if (existingIdx !== -1) {
          next.discordUsers[existingIdx] = {
            ...next.discordUsers[existingIdx],
            role: targetRole,
          };
        } else if (uid) {
          next.discordUsers.push({
            id: uid,
            username: uname || `User_${uid.slice(-4)}`,
            avatar: '',
            role: targetRole,
            lastLogin: new Date().toISOString(),
          });
        }
        if (uid && Array.isArray(next.staff)) {
          next.staff = next.staff.map((s) =>
            String(s.discordId || '') === uid ? { ...s, isAdmin: targetRole === 'admin' } : s
          );
        }
        break;
      }

      case 'upsert_gallery': {
        if (!Array.isArray(next.gallery)) next.gallery = [];
        const targetId = String(op.id || '').trim();
        const title = String(op.title || 'Lokasi Kota').trim();
        const caption = String(op.caption || op.description || '').trim();
        const image = String(op.image || '/assets/gallery-los-santos.jpg').trim();
        const tag = String(op.tag || '').trim();
        const idx = next.gallery.findIndex(
          (g) => (targetId && String(g.id || '') === targetId) || String(g.title || '').toLowerCase() === title.toLowerCase()
        );
        const entry = {
          id: targetId || (idx !== -1 && next.gallery[idx]?.id) || `gal-${Date.now().toString(36)}`,
          title,
          caption,
          ...(tag ? { tag } : {}),
          image,
        };
        if (idx !== -1) next.gallery[idx] = { ...next.gallery[idx], ...entry };
        else next.gallery.push(entry);
        break;
      }

      case 'delete_gallery': {
        if (Array.isArray(next.gallery)) {
          const targetId = String(op.id || '').trim();
          const title = String(op.title || '').toLowerCase().trim();
          next.gallery = next.gallery.filter(
            (g) => !((targetId && String(g.id || '') === targetId) || (title && String(g.title || '').toLowerCase().includes(title)))
          );
        }
        break;
      }

      case 'upsert_staff': {
        if (!Array.isArray(next.staff)) next.staff = [];
        const did = String(op.discordId || '').trim();
        const sname = String(op.name || '').trim();
        const canonical = resolveCanonicalStaffRole(op.role, op.division);
        const division = canonical.division;
        const role = canonical.role;
        const streamUrl = op.streamUrl ? String(op.streamUrl).trim() : '';
        const normalizedExtraRoles = Array.isArray(op.extraRoles)
          ? op.extraRoles
              .map((r) => {
                const rawRole = typeof r === 'string' ? r : (r?.role || r?.key || '');
                const rawDiv = typeof r === 'object' ? r?.division : undefined;
                return resolveCanonicalStaffRole(rawRole, rawDiv);
              })
              .filter((c) => c.role && c.role.toLowerCase() !== role.toLowerCase())
              .filter((c, i, arr) => arr.findIndex((x) => x.role.toLowerCase() === c.role.toLowerCase()) === i)
              .map((c) => ({ key: c.role, division: c.division, role: c.role }))
          : null;
        const existingIdx = next.staff.findIndex(
          (s) =>
            (s.division || 'Staff & Helper') === division &&
            ((did && String(s.discordId || '') === did) || (sname && String(s.name || '').toLowerCase() === sname.toLowerCase()))
        );
        if (existingIdx !== -1) {
          next.staff[existingIdx] = {
            ...next.staff[existingIdx],
            division,
            role,
            ...(normalizedExtraRoles !== null ? { extraRoles: normalizedExtraRoles } : {}),
            ...(sname ? { name: sname } : {}),
            ...(did ? { discordId: did } : {}),
            ...(op.avatar && !next.staff[existingIdx].avatar ? { avatar: String(op.avatar) } : {}),
            ...(typeof op.isAdmin === 'boolean' ? { isAdmin: op.isAdmin } : {}),
            ...(op.initials ? { initials: String(op.initials).toUpperCase().slice(0, 3) } : {}),
            ...(op.color ? { color: String(op.color) } : {}),
            ...(streamUrl ? { streamUrl } : {}),
          };
        } else {
          const fallbackName = sname || (did ? `Staff_${did.slice(-4)}` : 'Staff_Baru');
          const initials = String(op.initials || fallbackName.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'ST').toUpperCase();
          next.staff.push({
            initials,
            division,
            role,
            ...(normalizedExtraRoles && normalizedExtraRoles.length ? { extraRoles: normalizedExtraRoles } : {}),
            name: fallbackName,
            discordId: did,
            isAdmin: Boolean(op.isAdmin),
            color: String(op.color || (division === 'Official Streamer' ? 'rose' : 'emerald')),
            ...(op.avatar ? { avatar: String(op.avatar) } : {}),
            ...(streamUrl ? { streamUrl } : {}),
          });
        }
        break;
      }

      case 'remove_staff': {
        if (Array.isArray(next.staff)) {
          const did = String(op.discordId || '').trim();
          const sname = String(op.name || '').toLowerCase().trim();
          next.staff = next.staff.filter(
            (s) => !((did && String(s.discordId || '') === did) || (sname && String(s.name || '').toLowerCase().includes(sname)))
          );
        }
        break;
      }

      case 'upsert_top_spender':
      case 'add_top_spender_donation':
      case 'set_top_spender_rank': {
        if (!Array.isArray(next.topSpenders)) next.topSpenders = [];
        const rawHandle = String(op.discord_username || '').trim().replace(/^@/, '');
        const regList = Array.isArray(next.registeredUsers) ? next.registeredUsers : [];
        const duList = Array.isArray(next.discordUsers) ? next.discordUsers : [];
        const matchedReg =
          (op.discord_id && regList.find((u) => String(u.discord_id) === String(op.discord_id))) ||
          (rawHandle && regList.find((u) => String(u.username || '').toLowerCase() === rawHandle.toLowerCase() || String(u.global_name || '').toLowerCase() === rawHandle.toLowerCase()));
        const matchedDu =
          !matchedReg &&
          ((op.discord_id && duList.find((u) => String(u.id) === String(op.discord_id))) ||
            (rawHandle && duList.find((u) => String(u.username || '').toLowerCase() === rawHandle.toLowerCase())));

        const resolvedDiscordId = String(op.discord_id || matchedReg?.discord_id || matchedDu?.id || '').trim();
        const resolvedDiscordUsername = rawHandle || matchedReg?.username || matchedDu?.username || '';
        const resolvedAvatar = String(op.avatar || matchedReg?.avatar_url || matchedDu?.avatar || '').trim();
        const namaIc = String(op.nama_ic || op.name || matchedReg?.global_name || resolvedDiscordUsername || 'Warga_Kota').trim();
        const periode = op.periode === 'all_time' ? 'all_time' : 'monthly';
        const currentMonth = getJakartaMonthKey();
        const amount = Number(op.amount ?? op.total_donasi ?? 0) || 0;

        const applyForPeriod = (targetPeriod) => {
          const monthKey = targetPeriod === 'monthly' ? currentMonth : '';
          const periodItems = next.topSpenders.filter((s) => (s.periode === 'all_time' ? 'all_time' : 'monthly') === targetPeriod);
          const topAmount = periodItems.reduce((m, s) => Math.max(m, Number(s.total_donasi) || 0), 0);
          const existingIdx = next.topSpenders.findIndex((s) => {
            if ((s.periode === 'all_time' ? 'all_time' : 'monthly') !== targetPeriod) return false;
            if (targetPeriod === 'monthly' && s.month_key && s.month_key !== monthKey) return false;
            if (resolvedDiscordId && String(s.discord_id || '') === resolvedDiscordId) return true;
            if (resolvedDiscordUsername && String(s.discord_username || '').replace(/^@/, '').toLowerCase() === resolvedDiscordUsername.toLowerCase()) return true;
            return String(s.nama_ic || '').toLowerCase() === namaIc.toLowerCase();
          });

          if (existingIdx !== -1) {
            const cur = next.topSpenders[existingIdx];
            let nextTotal = Number(cur.total_donasi) || 0;
            if (op.action === 'add_top_spender_donation') {
              nextTotal += amount;
            } else if (op.action === 'set_top_spender_rank' && targetPeriod === periode) {
              nextTotal = amount > 0 ? amount : Math.max(nextTotal, topAmount + 10000);
            } else if ((op.total_donasi !== undefined || op.amount !== undefined) && targetPeriod === periode) {
              nextTotal = Math.max(0, amount);
            }
            const nextBadge = op.badge_title ? String(op.badge_title) : calculateSpenderTier(nextTotal);
            next.topSpenders[existingIdx] = {
              ...cur,
              total_donasi: nextTotal,
              badge_title: nextBadge,
              month_key: monthKey,
              ...(resolvedDiscordId ? { discord_id: resolvedDiscordId } : {}),
              ...(resolvedDiscordUsername ? { discord_username: resolvedDiscordUsername } : {}),
              ...(resolvedAvatar ? { avatar: resolvedAvatar } : {}),
              ...(typeof op.is_anonymous === 'boolean' ? { is_anonymous: op.is_anonymous } : {}),
            };
          } else {
            const initialTotal =
              op.action === 'set_top_spender_rank' && amount <= 0 ? topAmount + 10000 : Math.max(0, amount);
            next.topSpenders.push({
              nama_ic: namaIc,
              discord_id: resolvedDiscordId,
              discord_username: resolvedDiscordUsername,
              avatar: resolvedAvatar,
              total_donasi: initialTotal,
              badge_title: op.badge_title ? String(op.badge_title) : calculateSpenderTier(initialTotal),
              periode: targetPeriod,
              month_key: monthKey,
              is_anonymous: Boolean(op.is_anonymous),
              sort_order: 0,
            });
          }
        };

        applyForPeriod(periode);
        if (op.action === 'add_top_spender_donation' && periode === 'monthly' && amount > 0) {
          applyForPeriod('all_time');
        }
        break;
      }

      case 'remove_top_spender': {
        if (Array.isArray(next.topSpenders)) {
          const namaIc = String(op.nama_ic || op.name || '').toLowerCase().trim();
          next.topSpenders = next.topSpenders.filter(
            (s) => !(namaIc && String(s.nama_ic || '').toLowerCase() === namaIc && (!op.periode || s.periode === op.periode))
          );
        }
        break;
      }

      case 'remove_example_top_spenders': {
        if (Array.isArray(next.topSpenders)) {
          next.topSpenders = next.topSpenders.filter((spender) => !isSeedTopSpender(spender));
        }
        break;
      }

      case 'clear_all_top_spenders': {
        next.topSpenders = [];
        break;
      }

      default:
        break;
    }
  }

  return next;
}

function resolveVehicleCategoryAlias(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return '';
  if (/super\s*car|mobil\s*sport|hypercar|\bsport\b/.test(s)) return 'Super Car';
  if (/air\s*vehicle|pesawat|heli|helikopter|udara/.test(s)) return 'Air Vehicle';
  if (/boat|kapal|perahu|laut|yacht/.test(s)) return 'Boats';
  if (/suv|offroad|jeep/.test(s)) return 'SUV & Offroad';
  if (/kendaraan\s*darat|darat|motor|sedan/.test(s)) return 'Kendaraan Darat';
  if (/\b(?:semua|all|seluruh)\b/.test(s)) return 'ALL';
  return '';
}

function findPromoTargetVehicles(vehicles = [], op = {}) {
  const list = Array.isArray(vehicles) ? vehicles : [];
  if (list.length === 0) return [];
  const modelIdNum = Number(op.modelId ?? op.model_id);
  if (Number.isFinite(modelIdNum) && modelIdNum > 0) {
    const byId = list.filter((v) => Number(v?.modelId) === modelIdNum);
    if (byId.length > 0) return byId;
  }
  const vehQuery = String(op.vehicleName || op.name || '').toLowerCase().trim();
  if (vehQuery) {
    const exact = list.filter((v) => String(v?.name || '').toLowerCase().trim() === vehQuery);
    if (exact.length > 0) return exact;
    return list.filter((v) => String(v?.name || '').toLowerCase().includes(vehQuery));
  }
  const catAlias = resolveVehicleCategoryAlias(op.targetCategory || op.category);
  if (catAlias === 'ALL') return list;
  if (catAlias) return list.filter((v) => v?.category === catAlias);
  return [];
}

function matchSingleVehicleInText(text, vehicles = []) {
  const lower = String(text || '').toLowerCase();
  const list = Array.isArray(vehicles) ? vehicles : [];
  if (!lower || list.length === 0) return null;
  const cleanedForName = lower.replace(/\bflash\s*sale\b/gi, ' ');
  const byLongestName = [...list].sort((a, b) => String(b?.name || '').length - String(a?.name || '').length);
  const nameMatch = byLongestName.find((v) => {
    const vname = String(v?.name || '').trim();
    if (vname.length < 3) return false;
    const esc = vname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, 'i').test(cleanedForName);
  });
  if (nameMatch) return nameMatch;
  const idMatch = lower.match(/\b(?:id|model(?:\s*id)?)\s*[:#]?\s*(\d{3,4})\b/i);
  if (idMatch) {
    const targetId = Number(idMatch[1]);
    return list.find((v) => Number(v?.modelId) === targetId) || null;
  }
  return null;
}

const DIRECT_CMS_ACTIONS = new Set([
  'update_global_settings',
  'set_popup_announcement',
  'set_announcement',
  'create_server_update',
  'update_server_update',
  'delete_server_update',
  'add_vehicle',
  'update_vehicle',
  'delete_vehicle',
  'set_vehicle_promo',
  'reset_all_slots',
  'set_all_vehicle_price',
  'set_faction_status',
  'update_faction',
  'set_badside_status',
  'upsert_staff',
  'remove_staff',
  'set_discord_role',
  'add_top_spender_donation',
  'upsert_top_spender',
  'remove_top_spender',
  'remove_example_top_spenders',
  'clear_all_top_spenders',
  'upsert_rule',
  'delete_rule',
  'upsert_faq',
  'delete_faq',
  'upsert_gallery',
  'delete_gallery',
  'add_ai_knowledge',
  'delete_ai_knowledge',
  'update_bug_report',
  'reply_bug_report',
  'bulk_update_bug_reports',
  'upsert_voucher',
  'delete_voucher',
  'upsert_event',
  'delete_event',
]);

function normalizeStructuredActions(parsed, siteData = null) {
  if (!parsed || typeof parsed !== 'object') return null;
  const rawActions = Array.isArray(parsed.actions) ? parsed.actions : null;
  if (!rawActions?.length) return null;
  const normalized = [];

  for (const raw of rawActions) {
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || raw.action || '').trim().toUpperCase();
    const roleText = String(raw.role || raw.staffRole || '').replace(/\bhlper\b/gi, 'helper').trim();
    const name = String(raw.displayName || raw.name || raw.nama_ic || '').trim();
    const discordId = String(raw.discordId || raw.discord_id || raw.id || '').trim();
    switch (type) {
      case 'GLOBAL_SETTINGS_UPDATE':
      case 'UPDATE_GLOBAL_SETTINGS': {
        const dl = raw.downloadLinks && typeof raw.downloadLinks === 'object' ? raw.downloadLinks : {};
        const wb = raw.welcomeBanner && typeof raw.welcomeBanner === 'object' ? raw.welcomeBanner : {};
        const op = { action: 'update_global_settings' };
        if (raw.serverName || raw.name) op.serverName = String(raw.serverName || raw.name).trim();
        if (raw.discordInviteUrl || raw.discordUrl || raw.discord) op.discordInviteUrl = String(raw.discordInviteUrl || raw.discordUrl || raw.discord).trim();
        if (raw.serverIp || raw.ip) {
          const parsedIp = parseServerIpPort(raw.port ? `${raw.serverIp || raw.ip}:${raw.port}` : (raw.serverIp || raw.ip));
          op.serverIp = parsedIp.serverIp;
        }
        if (raw.serverMode || raw.gamemode || raw.mode) op.serverMode = String(raw.serverMode || raw.gamemode || raw.mode).trim();
        if (raw.heroVideoActive !== undefined) op.heroVideoActive = Boolean(raw.heroVideoActive);
        if (raw.heroVideoUrl !== undefined) op.heroVideoUrl = String(raw.heroVideoUrl).trim();
        if (dl.pcClientUrl || raw.pcClientUrl) op.pcClientUrl = String(dl.pcClientUrl || raw.pcClientUrl).trim();
        if (dl.androidLauncherUrl || raw.androidLauncherUrl) op.androidLauncherUrl = String(dl.androidLauncherUrl || raw.androidLauncherUrl).trim();
        if (dl.voicePluginUrl || raw.voicePluginUrl) op.voicePluginUrl = String(dl.voicePluginUrl || raw.voicePluginUrl).trim();
        if (wb.text !== undefined || raw.bannerText !== undefined) op.bannerText = String(wb.text ?? raw.bannerText).trim();
        if (wb.link !== undefined || raw.bannerLink !== undefined) op.bannerLink = String(wb.link ?? raw.bannerLink).trim();
        if (wb.active !== undefined || raw.bannerActive !== undefined) op.bannerActive = Boolean(wb.active ?? raw.bannerActive);
        if (raw.discordUpdateChannelId !== undefined) op.discordUpdateChannelId = String(raw.discordUpdateChannelId).trim();
        if (raw.discordUpdateWebhookUrl !== undefined) op.discordUpdateWebhookUrl = String(raw.discordUpdateWebhookUrl).trim();
        if (raw.webhookBugReport !== undefined) op.webhookBugReport = String(raw.webhookBugReport).trim();
        if (raw.webhookPromo !== undefined) op.webhookPromo = String(raw.webhookPromo).trim();
        normalized.push(op);
        break;
      }
      case 'STAFF_DELETE':
        normalized.push({
          action: 'remove_staff',
          ...(discordId ? { discordId } : {}),
          ...(name ? { name } : {}),
        });
        break;
      case 'STAFF_UPSERT':
      case 'MANAGE_STAFF':
      case 'ADD_OR_UPDATE_STAFF': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        if (mode === 'delete' || mode === 'remove' || raw.remove === true) {
          normalized.push({
            action: 'remove_staff',
            ...(discordId ? { discordId } : {}),
            ...(name ? { name } : {}),
          });
          break;
        }
        const role = roleText || 'Staff & Helper';
        const canonical = resolveCanonicalStaffRole(role, raw.division);
        const extraRoles = Array.isArray(raw.extraRoles)
          ? raw.extraRoles
              .map((r) => {
                const rawRole = typeof r === 'string' ? r : (r?.role || r?.key || '');
                const rawDiv = typeof r === 'object' ? r?.division : undefined;
                return resolveCanonicalStaffRole(rawRole, rawDiv);
              })
              .filter((c) => c.role && c.role.toLowerCase() !== canonical.role.toLowerCase())
              .filter((c, i, arr) => arr.findIndex((x) => x.role.toLowerCase() === c.role.toLowerCase()) === i)
              .map((c) => ({ key: c.role, division: c.division, role: c.role }))
          : undefined;
        normalized.push({
          action: 'upsert_staff',
          ...(discordId ? { discordId } : {}),
          ...(name ? { name } : {}),
          division: canonical.division,
          role: canonical.role,
          ...(extraRoles && extraRoles.length ? { extraRoles } : {}),
          ...(raw.streamUrl ? { streamUrl: String(raw.streamUrl) } : {}),
        });
        break;
      }
      case 'VEHICLE_DELETE':
        normalized.push({ action: 'delete_vehicle', name: String(raw.vehicleName || raw.name || raw.vehicle || '').trim() });
        break;
      case 'VEHICLE_UPSERT':
      case 'MANAGE_VEHICLES':
      case 'UPDATE_VEHICLE_SLOT': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        const vehName = String(raw.vehicleName || raw.name || raw.vehicle || '').trim();
        const existsInCatalog = Array.isArray(siteData?.vehicles) && vehName
          ? siteData.vehicles.some((v) => String(v?.name || '').toLowerCase() === vehName.toLowerCase())
          : false;
        const shouldCreate = mode === 'add' || mode === 'create' || (type === 'VEHICLE_UPSERT' && !mode && !existsInCatalog && (raw.price !== undefined || raw.category));
        if (mode === 'reset_slots' || raw.resetAllSlots) {
          normalized.push({ action: 'reset_all_slots' });
        } else if (mode === 'set_all_price') {
          normalized.push({ action: 'set_all_vehicle_price', price: Number(raw.price) || 0 });
        } else if (mode === 'delete' || mode === 'remove' || raw.remove === true) {
          normalized.push({ action: 'delete_vehicle', name: vehName });
        } else if (shouldCreate) {
          normalized.push({
            action: 'add_vehicle',
            name: vehName,
            ...(raw.modelId !== undefined ? { modelId: Number(raw.modelId) } : {}),
            ...(raw.category ? { category: String(raw.category).trim() } : {}),
            ...(raw.price !== undefined ? { price: Number(raw.price) } : {}),
            ...(raw.maxSlot !== undefined ? { maxSlot: raw.maxSlot } : {}),
            ...(raw.isUnlimited === true ? { isUnlimited: true } : {}),
            ...(raw.image ? { image: String(raw.image).trim() } : {}),
            ...(raw.description ? { description: String(raw.description).trim() } : {}),
          });
        } else {
          normalized.push({
            action: 'update_vehicle',
            name: vehName,
            ...(raw.sold !== undefined ? { sold: raw.sold } : raw.slotsSold !== undefined ? { sold: raw.slotsSold } : {}),
            ...(raw.maxSlot !== undefined ? { maxSlot: raw.maxSlot } : raw.maxSlots !== undefined ? { maxSlot: raw.maxSlots } : {}),
            ...(raw.price !== undefined ? { price: raw.price } : {}),
            ...(raw.category ? { category: String(raw.category).trim() } : {}),
            ...(raw.image ? { image: String(raw.image).trim() } : {}),
            ...(raw.description ? { description: String(raw.description).trim() } : {}),
            ...(raw.isUnlimited === true ? { isUnlimited: true } : {}),
          });
        }
        break;
      }
      case 'VEHICLE_BULK_PROMO':
      case 'MANAGE_DISCOUNT_FLASHSALE':
      case 'SET_FLASH_SALE':
      case 'SET_VEHICLE_DISCOUNT': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        const rawAmt = Number(raw.discountAmount ?? raw.discount_amount ?? raw.amount);
        const rawType = String(raw.discountType || raw.discount_type || '').toLowerCase();
        const isFixed = rawType === 'fixed' || (Number.isFinite(rawAmt) && rawAmt > 0 && rawType !== 'percent');
        const clearPromo = Boolean(raw.clearPromo || raw.clear || mode === 'clear' || mode === 'reset' || (!isFixed && Number(raw.discountPercent) === 0));
        normalized.push({
          action: 'set_vehicle_promo',
          ...(raw.targetCategory || raw.category ? { targetCategory: String(raw.targetCategory || raw.category).trim() } : {}),
          ...(raw.vehicleName || raw.name ? { vehicleName: String(raw.vehicleName || raw.name).trim() } : {}),
          ...(raw.modelId !== undefined || raw.model_id !== undefined ? { modelId: Number(raw.modelId ?? raw.model_id) } : {}),
          ...(isFixed ? { discountType: 'fixed', discountAmount: Math.max(1000, Math.round(rawAmt || 10000)) } : { discountType: 'percent' }),
          ...(raw.discountPercent !== undefined ? { discountPercent: Number(raw.discountPercent) } : {}),
          ...(raw.discountPrice !== undefined ? { discountPrice: Number(raw.discountPrice) } : {}),
          ...(raw.isFlashSale !== undefined ? { isFlashSale: Boolean(raw.isFlashSale) } : {}),
          ...(raw.durationHours !== undefined ? { durationHours: Number(raw.durationHours) } : {}),
          ...(raw.flashSaleEndAt ? { flashSaleEndAt: String(raw.flashSaleEndAt).trim() } : {}),
          ...(clearPromo ? { clearPromo: true } : {}),
        });
        break;
      }
      case 'BUG_REPORT_ACTION':
      case 'MANAGE_BUG_REPORTS': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        const ticketCode = String(raw.ticketCode || raw.ticket_code || raw.code || raw.id || '').trim();
        const statusVal = raw.status ? normalizeBugReportStatus(raw.status) : '';
        const replyMsg = String(raw.replyMessage || raw.message || '').trim();
        const assignTo = String(raw.assignTo || raw.handledByName || raw.handlerName || '').trim();
        if (
          mode === 'bulk_close' ||
          mode === 'bulk_update' ||
          mode === 'bulk' ||
          raw.bulk === true ||
          /^(?:all|semua)$/i.test(ticketCode)
        ) {
          normalized.push({
            action: 'bulk_update_bug_reports',
            status: statusVal || 'RESOLVED',
            ...(raw.filterStatus ? { filterStatus: normalizeBugReportStatus(raw.filterStatus) } : {}),
            ...(raw.filterCategory || raw.category ? { filterCategory: String(raw.filterCategory || raw.category).trim() } : {}),
            ...(replyMsg ? { replyMessage: replyMsg } : {}),
          });
          break;
        }
        if (replyMsg && !statusVal && !assignTo && !raw.claim) {
          normalized.push({
            action: 'reply_bug_report',
            ticketCode,
            message: replyMsg,
          });
        } else {
          normalized.push({
            action: 'update_bug_report',
            ticketCode,
            ...(statusVal ? { status: statusVal } : {}),
            ...(raw.priority ? { priority: normalizeBugReportPriority(raw.priority) } : {}),
            ...(assignTo ? { assignTo } : {}),
            ...(raw.claim ? { claim: true } : {}),
            ...(replyMsg ? { replyMessage: replyMsg } : {}),
          });
        }
        break;
      }
      case 'TOP_SPENDER_UPSERT':
      case 'MANAGE_TOP_SPENDER':
      case 'ADD_TOP_SPENDER': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        if (mode === 'clear_all') {
          normalized.push({ action: 'clear_all_top_spenders' });
        } else if (mode === 'remove_examples') {
          normalized.push({ action: 'remove_example_top_spenders' });
        } else if (mode === 'delete' || mode === 'remove') {
          normalized.push({
            action: 'remove_top_spender',
            nama_ic: String(raw.nama_ic || raw.displayName || raw.name || '').trim(),
            periode: raw.period === 'all_time' || raw.periode === 'all_time' ? 'all_time' : 'monthly',
          });
        } else {
          normalized.push({
            action: mode === 'set' ? 'upsert_top_spender' : 'add_top_spender_donation',
            nama_ic: String(raw.nama_ic || raw.displayName || raw.name || '').trim(),
            ...(discordId ? { discord_id: discordId } : {}),
            ...(raw.discordUsername ? { discord_username: String(raw.discordUsername) } : {}),
            amount: raw.amount ?? raw.total_donasi ?? raw.totalDonation,
            ...(mode === 'set' ? { total_donasi: raw.amount ?? raw.total_donasi ?? raw.totalDonation } : {}),
            periode: raw.period === 'all_time' || raw.periode === 'all_time' ? 'all_time' : 'monthly',
          });
        }
        break;
      }
      case 'FACTION_UPDATE':
      case 'MANAGE_FACTIONS':
      case 'TOGGLE_FACTION_RECRUITMENT': {
        const target = String(raw.factionName || raw.name || raw.faction || '').trim();
        if (/badside/i.test(target) || raw.isBadside) {
          normalized.push({
            action: 'set_badside_status',
            status: raw.open === false || /^(closed|close|tutup)$/i.test(String(raw.status || '')) ? 'Tutup' : 'Open Import',
            ...(raw.title ? { title: String(raw.title).trim() } : {}),
            ...(raw.description ? { description: String(raw.description).trim() } : {}),
          });
        } else if (raw.description || raw.category || raw.newName) {
          normalized.push({
            action: 'update_faction',
            name: target,
            ...(raw.open !== undefined || raw.status ? { status: raw.open === false || /^(closed|close|tutup)$/i.test(String(raw.status || '')) ? 'Tutup' : 'Open Recruitment' } : {}),
            ...(raw.description ? { description: String(raw.description).trim() } : {}),
            ...(raw.category ? { category: String(raw.category).trim() } : {}),
            ...(raw.newName ? { newName: String(raw.newName).trim() } : {}),
          });
        } else {
          normalized.push({
            action: 'set_faction_status',
            name: target,
            status: raw.open === false || /^(closed|close|tutup)$/i.test(String(raw.status || '')) ? 'Tutup' : 'Open Recruitment',
          });
        }
        break;
      }
      case 'ANNOUNCEMENT_UPDATE':
      case 'MANAGE_ANNOUNCEMENT':
      case 'UPDATE_ANNOUNCEMENT': {
        const targetBanner = raw.target === 'banner' || raw.isBanner === true;
        normalized.push(
          targetBanner
            ? {
                action: 'set_announcement',
                ...(raw.active !== undefined ? { active: Boolean(raw.active) } : {}),
                ...(raw.text !== undefined || raw.message !== undefined ? { text: String(raw.text ?? raw.message) } : {}),
                ...(raw.link !== undefined ? { link: String(raw.link) } : {}),
              }
            : {
                action: 'set_popup_announcement',
                active: raw.active !== false,
                ...(raw.badge !== undefined ? { badge: raw.badge } : {}),
                ...(raw.title !== undefined ? { title: raw.title } : {}),
                ...(raw.message !== undefined ? { message: raw.message } : raw.text !== undefined ? { message: raw.text } : {}),
                ...(raw.ctaText !== undefined ? { ctaText: raw.ctaText } : {}),
                ...(raw.ctaUrl !== undefined ? { ctaUrl: raw.ctaUrl } : {}),
                republish: true,
              }
        );
        break;
      }
      case 'MANAGE_KNOWLEDGE_BASE':
      case 'ADD_AI_KNOWLEDGE': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        if ((mode === 'delete' || mode === 'remove') && Number(raw.id) > 0) {
          normalized.push({ action: 'delete_ai_knowledge', id: Number(raw.id) });
        } else {
          normalized.push({
            action: 'add_ai_knowledge',
            topic: String(raw.topic || '').trim(),
            content: String(raw.content || raw.knowledge || '').trim(),
            category: String(raw.category || 'admin_taught').trim(),
          });
        }
        break;
      }
      case 'CONTENT_FAQ_RULES_UPDATE':
      case 'MANAGE_RULES_AND_FAQ': {
        const target = String(raw.target || raw.group || 'faq').trim();
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        if (/^(?:gallery|galeri)$/i.test(target)) {
          if (mode === 'delete' || mode === 'remove') {
            normalized.push({
              action: 'delete_gallery',
              ...(raw.id ? { id: String(raw.id).trim() } : {}),
              title: String(raw.title || raw.name || '').trim(),
            });
          } else {
            normalized.push({
              action: 'upsert_gallery',
              ...(raw.id ? { id: String(raw.id).trim() } : {}),
              title: String(raw.title || raw.name || 'Lokasi Kota').trim(),
              caption: String(raw.caption || raw.description || '').trim(),
              ...(raw.tag ? { tag: String(raw.tag).trim() } : {}),
              ...(raw.image ? { image: String(raw.image).trim() } : {}),
            });
          }
          break;
        }
        if (/^(?:knowledge|memory|ai_memory|kb|knowledge_base)$/i.test(target)) {
          if ((mode === 'delete' || mode === 'remove') && Number(raw.id) > 0) {
            normalized.push({ action: 'delete_ai_knowledge', id: Number(raw.id) });
          } else {
            normalized.push({
              action: 'add_ai_knowledge',
              topic: String(raw.topic || raw.title || '').trim(),
              content: String(raw.content || raw.knowledge || raw.description || raw.answer || '').trim(),
              category: String(raw.category || 'admin_taught').trim(),
            });
          }
          break;
        }
        const isFaq = target === 'faq' || Boolean(raw.question || raw.answer);
        if (isFaq) {
          if (mode === 'delete' || mode === 'remove') {
            normalized.push({ action: 'delete_faq', question: String(raw.question || raw.title || '').trim() });
          } else {
            normalized.push({
              action: 'upsert_faq',
              question: String(raw.question || raw.title || '').trim(),
              answer: String(raw.answer || raw.description || raw.content || '').trim(),
            });
          }
        } else {
          const group = ['cityRules', 'criminalRules', 'rpGlossary'].includes(target) ? target : 'cityRules';
          if (mode === 'delete' || mode === 'remove') {
            normalized.push({ action: 'delete_rule', group, title: String(raw.title || raw.code || '').trim() });
          } else {
            normalized.push({
              action: 'upsert_rule',
              group,
              ...(raw.code ? { code: String(raw.code).trim() } : {}),
              title: String(raw.title || '').trim(),
              description: String(raw.description || raw.content || '').trim(),
            });
          }
        }
        break;
      }
      case 'FINANCE_RECORD':
      case 'RECORD_FINANCE_TRANSACTION':
        normalized.push({
          action: 'record_finance_transaction',
          type: raw.type === 'income' ? 'income' : 'expense',
          category: String(raw.category || 'Operasional Lainnya'),
          title: String(raw.title || '').trim(),
          amount: raw.amount,
          description: String(raw.description || ''),
        });
        break;
      case 'CHANGELOG_CREATE':
      case 'CHANGELOG_UPDATE':
      case 'CHANGELOG_DELETE':
      case 'MANAGE_CHANGELOG':
      case 'CREATE_SERVER_UPDATE':
      case 'UPDATE_CHANGELOG':
      case 'UPDATE_SERVER_UPDATE': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        const targetId = Number(raw.id || raw.updateId || 0);
        if ((type === 'CHANGELOG_DELETE' || mode === 'delete' || mode === 'remove') && Number.isFinite(targetId) && targetId > 0) {
          normalized.push({ action: 'delete_server_update', id: targetId });
          break;
        }
        const isEdit = (type === 'CHANGELOG_UPDATE' || type === 'UPDATE_CHANGELOG' || type === 'UPDATE_SERVER_UPDATE' || mode === 'edit' || mode === 'update' || mode === 'pin') && Number.isFinite(targetId) && targetId > 0;
        const highlights = normalizeServerUpdateHighlights(raw.highlights ?? raw.points ?? raw.changes ?? raw.content);
        normalized.push({
          action: isEdit ? 'update_server_update' : 'create_server_update',
          ...(isEdit ? { id: targetId } : {}),
          ...(raw.version !== undefined ? { version: String(raw.version || '').trim() } : {}),
          ...(raw.title !== undefined ? { title: String(raw.title || '').trim() } : {}),
          ...(raw.category !== undefined ? { category: normalizeServerUpdateCategory(raw.category) } : {}),
          ...(highlights.length > 0 ? { highlights } : {}),
          ...(raw.is_pinned !== undefined || raw.isPinned !== undefined || raw.pinned !== undefined
            ? { is_pinned: Boolean(raw.is_pinned ?? raw.isPinned ?? raw.pinned) }
            : {}),
          ...(!isEdit && (raw.postToDiscord !== undefined || raw.post_to_discord !== undefined)
            ? { postToDiscord: Boolean(raw.postToDiscord ?? raw.post_to_discord) }
            : {}),
        });
        break;
      }
      case 'VOUCHER_UPSERT':
      case 'MANAGE_VOUCHERS':
      case 'CREATE_VOUCHER':
      case 'PROMO_CODE_UPSERT':
      case 'MANAGE_PROMO_CODES': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        const targetId = Number(raw.id || 0);
        if ((mode === 'delete' || mode === 'remove') && targetId > 0) {
          normalized.push({ action: 'delete_voucher', id: targetId, code: String(raw.code || '') });
          break;
        }
        normalized.push({
          action: 'upsert_voucher',
          ...(targetId > 0 ? { id: targetId } : {}),
          code: normalizeVoucherCode(raw.code || ''),
          promo_type: raw.promo_type === 'streamer' || raw.type === 'streamer' ? 'streamer' : (raw.promo_type === 'promo' || raw.type === 'promo' ? 'promo' : ''),
          streamer_name: String(raw.streamer_name || raw.streamerName || raw.owner_name || '').trim(),
          label: String(raw.label || '').trim(),
          bonus_item: String(raw.bonus_item || raw.bonusItem || '').trim(),
          discount_type: raw.discount_type === 'fixed' || raw.discountType === 'fixed' ? 'fixed' : 'percent',
          discount_value: raw.discount_value !== undefined || raw.discountValue !== undefined
            ? Number(raw.discount_value ?? raw.discountValue ?? 0)
            : (Number(raw.discountPercent ?? 10) || 10),
          max_uses: Number(raw.max_uses ?? raw.maxUses ?? 0) || 0,
          is_active: raw.is_active === false || raw.isActive === false ? false : true,
          expires_at: String(raw.expires_at || raw.expiresAt || '').trim(),
        });
        break;
      }
      case 'EVENT_UPSERT':
      case 'MANAGE_EVENTS':
      case 'CREATE_EVENT':
      case 'UPDATE_EVENT':
      case 'DELETE_EVENT': {
        const mode = String(raw.operation || raw.op || raw.mode || '').toLowerCase();
        const targetId = Number(raw.id || 0);
        if ((type === 'DELETE_EVENT' || mode === 'delete' || mode === 'remove') && targetId > 0) {
          normalized.push({ action: 'delete_event', id: targetId, title: String(raw.title || '') });
          break;
        }
        normalized.push({
          action: 'upsert_event',
          ...(targetId > 0 ? { id: targetId } : {}),
          title: String(raw.title || raw.name || '').trim(),
          category: String(raw.category || 'Event Komunitas').trim(),
          start_at: String(raw.start_at || raw.startAt || raw.date || '').trim(),
          end_at: String(raw.end_at || raw.endAt || '').trim(),
          location_ic: String(raw.location_ic || raw.location || '').trim(),
          reward: String(raw.reward || '').trim(),
          description: String(raw.description || '').trim(),
          image_url: String(raw.image_url || raw.imageUrl || '').trim(),
          is_featured: Boolean(raw.is_featured || raw.isPinned),
        });
        break;
      }
      default: {
        const legacyAction = String(raw.action || '').trim();
        if (DIRECT_CMS_ACTIONS.has(legacyAction) || legacyAction === 'record_finance_transaction') {
          normalized.push(raw);
        }
      }
    }
  }
  return normalized.length ? normalized : null;
}

function isDirectCmsOperation(operation) {
  return Boolean(operation && DIRECT_CMS_ACTIONS.has(String(operation.action || '')));
}

function cleanDraftText(raw) {
  return String(raw || '')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/\*{2,}/g, '')
    .trim();
}

function findUniqueNamedItem(items, requestedName, label) {
  const query = String(requestedName || '').toLocaleLowerCase('id-ID').trim();
  if (!query) throw new Error(`${label} wajib disebutkan.`);
  const exact = items.filter((item) => String(item.name || '').toLocaleLowerCase('id-ID').trim() === query);
  if (exact.length === 1) return exact[0];
  const matches = items.filter((item) => {
    const name = String(item.name || '').toLocaleLowerCase('id-ID').trim();
    return name.includes(query) || query.includes(name);
  });
  if (matches.length !== 1) {
    throw new Error(matches.length ? `Nama ${label.toLowerCase()} "${requestedName}" cocok dengan beberapa data.` : `${label} "${requestedName}" tidak ditemukan.`);
  }
  return matches[0];
}

function resolveSingleActionType(op) {
  switch (op?.action || '') {
    case 'update_global_settings':
      return 'UPDATE_GLOBAL_SETTINGS';
    case 'upsert_staff':
    case 'remove_staff':
    case 'set_discord_role':
      return 'MANAGE_STAFF';
    case 'add_vehicle':
    case 'update_vehicle':
    case 'delete_vehicle':
    case 'reset_all_slots':
    case 'set_all_vehicle_price':
      return 'MANAGE_VEHICLES';
    case 'set_vehicle_promo':
      return 'MANAGE_DISCOUNT_FLASHSALE';
    case 'update_bug_report':
    case 'reply_bug_report':
    case 'bulk_update_bug_reports':
      return 'MANAGE_BUG_REPORTS';
    case 'add_top_spender_donation':
    case 'upsert_top_spender':
    case 'remove_top_spender':
    case 'remove_example_top_spenders':
    case 'clear_all_top_spenders':
      return 'MANAGE_TOP_SPENDER';
    case 'set_faction_status':
    case 'update_faction':
    case 'set_badside_status':
      return 'MANAGE_FACTIONS';
    case 'set_popup_announcement':
    case 'set_announcement':
      return 'MANAGE_ANNOUNCEMENT';
    case 'add_ai_knowledge':
    case 'delete_ai_knowledge':
      return 'MANAGE_KNOWLEDGE_BASE';
    case 'upsert_rule':
    case 'delete_rule':
    case 'upsert_faq':
    case 'delete_faq':
    case 'upsert_gallery':
    case 'delete_gallery':
      return 'CONTENT_FAQ_RULES_UPDATE';
    case 'record_finance_transaction':
      return 'RECORD_FINANCE_TRANSACTION';
    case 'create_server_update':
      return 'CREATE_SERVER_UPDATE';
    case 'update_server_update':
    case 'delete_server_update':
      return 'MANAGE_CHANGELOG';
    case 'upsert_voucher':
    case 'delete_voucher':
      return 'MANAGE_VOUCHERS';
    case 'upsert_event':
    case 'delete_event':
      return 'MANAGE_EVENTS';
    default:
      return 'CMS_PATCH';
  }
}

function resolveCanonicalActionType(operations = []) {
  if (Array.isArray(operations) && operations.length > 1) return 'MULTI_ACTION';
  return resolveSingleActionType(operations[0]);
}

export function tryApplyRevisionToActiveDraft(message, activeDraft, siteData = {}) {
  const ops = activeDraft?.pendingPayload?.operations;
  if (!Array.isArray(ops) || ops.length === 0) return null;

  const raw = String(message || '').trim();
  if (!raw) return null;
  const normalized = normalizeAdminCommandText(raw).trim();
  if (
    /^(?:halo|hai|hi|cek|status|siapa|apa\s+kabar|berapa|bagaimana|gimana|tolong\s+jelaskan)\b/i.test(normalized) ||
    normalized.endsWith('?')
  ) {
    return null;
  }

  // If message explicitly references another known vehicle or faction while activeDraft targets a single item, avoid hijacking.
  const cloned = JSON.parse(JSON.stringify(ops));
  // Append extra action if admin uses "sekalian ...", "tambah juga ...", or "dan matikan ..."
  const appendTrigger = raw.match(/^(?:sekalian|tambah(?:kan)?\s+juga|dan\s+juga|lalu)\s+(.+)$/i);
  if (appendTrigger && appendTrigger[1]) {
    const extraParsed = tryLocalAdminCommand(appendTrigger[1].trim(), siteData, {}, []);
    if (extraParsed && Array.isArray(extraParsed.operations) && extraParsed.operations.length > 0) {
      const mergedOps = [...cloned, ...extraParsed.operations];
      return {
        operations: mergedOps,
        isRevision: true,
        reply: `Aksi tambahan digabungkan ke rencana (${mergedOps.length} aksi). Periksa preview lalu klik ACC & Jalankan.`,
      };
    }
  }

  // Find target operation matching revision intent across multi-action drafts
  const pickTargetOp = () => {
    if (cloned.length === 1) return cloned[0];
    if (/(discord|dc|ip\b|port|mode|download|video)/i.test(normalized)) {
      return cloned.find((o) => o.action === 'update_global_settings') || cloned[0];
    }
    if (/(popup|banner|pengumuman)/i.test(normalized)) {
      return cloned.find((o) => o.action === 'set_popup_announcement' || o.action === 'set_announcement') || cloned[0];
    }
    if (/(changelog|versi|kategori|pin|poin)/i.test(normalized)) {
      return cloned.find((o) => o.action === 'create_server_update' || o.action === 'update_server_update') || cloned[0];
    }
    if (/(harga|slot|kendaraan|mobil)/i.test(normalized)) {
      return cloned.find((o) => o.action === 'update_vehicle' || o.action === 'add_vehicle') || cloned[0];
    }
    if (/(faq|pertanyaan|jawaban|aturan|peraturan|kamus)/i.test(normalized)) {
      return cloned.find((o) => o.action === 'upsert_faq' || o.action === 'upsert_rule') || cloned[0];
    }
    return cloned[0];
  };
  const op = pickTargetOp();
  let changed = false;
  const updatedNotes = [];

  if (op.action === 'update_global_settings') {
    const discordUrlMatch = raw.match(/https?:\/\/(?:discord\.gg|discord\.com\/invite)\/[^\s,;"'<>]+/i);
    if (discordUrlMatch) {
      op.discordInviteUrl = discordUrlMatch[0];
      changed = true;
      updatedNotes.push(`Link Discord → ${op.discordInviteUrl}`);
    }
    const ipMatch = normalized.match(/(?:ip|alamat)\s*(?:server)?\s*(?:ubah|ganti|jadi|ke|=)?\s*([a-z0-9.-]{4,60}(?::\d{2,5})?)/i);
    if (ipMatch && /\d+\.\d+|\./.test(ipMatch[1])) {
      op.serverIp = parseServerIpPort(ipMatch[1]).serverIp;
      changed = true;
      updatedNotes.push(`IP Server → ${op.serverIp}`);
    }
    const modeMatch = raw.match(/(?:mode\s*server|gamemode|mode)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^\n"']{2,40})["']?/i);
    if (modeMatch && modeMatch[1]) {
      op.serverMode = modeMatch[1].trim();
      changed = true;
      updatedNotes.push(`Mode → ${op.serverMode}`);
    }
    const urlMatch = raw.match(/https?:\/\/[^\s,;"'<>]+/i);
    if (urlMatch && !discordUrlMatch) {
      if (/pc|0\.3\.dl/i.test(normalized)) { op.pcClientUrl = urlMatch[0]; changed = true; updatedNotes.push(`Download PC → ${urlMatch[0]}`); }
      else if (/android|launcher/i.test(normalized)) { op.androidLauncherUrl = urlMatch[0]; changed = true; updatedNotes.push(`Download Android → ${urlMatch[0]}`); }
      else if (/voice/i.test(normalized)) { op.voicePluginUrl = urlMatch[0]; changed = true; updatedNotes.push(`Voice Plugin → ${urlMatch[0]}`); }
      else if (/video/i.test(normalized)) { op.heroVideoUrl = urlMatch[0]; changed = true; updatedNotes.push(`Video Hero → ${urlMatch[0]}`); }
    }
  } else if (op.action === 'upsert_staff' || op.action === 'set_discord_role') {
    const idMatch = normalized.match(/\b(\d{17,20})\b/);
    if (idMatch && idMatch[1] !== op.discordId) {
      op.discordId = idMatch[1];
      changed = true;
      updatedNotes.push(`Discord ID → ${op.discordId}`);
    }

    const nameMatch = raw.match(
      /(?:nama(?:nya)?|display\s*name|panggil(?:an)?)\s*(?:ganti|ubah|kasih|beri|set|buat|edit)?\s*(?:jadi|ke|=)?\s*["']?([A-Za-z0-9_.\s-]{2,36}?)["']?(?=\s+(?:aja|saja|ya|yah|dong|deh|nih|lah)\b|\s*(?:,|dan\b|\brole\b|\bjabatan\b|\bdivisi\b|$))/i
    );
    if (nameMatch && nameMatch[1]) {
      const candidateName = nameMatch[1].replace(/\s+(?:aja|saja|ya|yah|dong|deh|nih|lah)$/i, '').trim();
      if (candidateName && !/^(?:role|jabatan|helper|staff|admin|founder|developer|moderator|streamer)$/i.test(candidateName)) {
        op.name = candidateName;
        changed = true;
        updatedNotes.push(`Nama → ${candidateName}`);
      }
    }

    let roleMapped = null;
    if (/\b(?:founder|owner)\b/i.test(normalized)) {
      roleMapped = { role: 'Founder', division: 'Founder' };
    } else if (/\b(?:lead|head|kepala)\b.*\bdev(?:eloper)?\b/i.test(normalized)) {
      roleMapped = { role: 'Lead Developer', division: 'Developer' };
    } else if (/\bdev(?:eloper)?\b/i.test(normalized)) {
      roleMapped = { role: 'Developer', division: 'Developer' };
    } else if (/\b(?:head|lead|kepala)\b.*\badmin\b/i.test(normalized)) {
      roleMapped = { role: 'Head Admin', division: 'Admin' };
    } else if (/\badmin\b/i.test(normalized)) {
      roleMapped = { role: 'Admin', division: 'Admin' };
    } else if (/\b(?:moderator|mod|(?:head|lead|kepala)\s*(?:staff|helper))\b/i.test(normalized)) {
      roleMapped = { role: 'Head Staff & Helper', division: 'Staff & Helper' };
    } else if (/\b(?:helper|staff)\b/i.test(normalized)) {
      roleMapped = { role: 'Staff & Helper', division: 'Staff & Helper' };
    } else if (/\b(?:streamer|creator|kreator)\b/i.test(normalized)) {
      roleMapped = { role: 'Official Streamer', division: 'Official Streamer' };
    }
    if (roleMapped && (roleMapped.role !== op.role || roleMapped.division !== op.division)) {
      if (op.action === 'set_discord_role') op.action = 'upsert_staff';
      op.role = roleMapped.role;
      op.division = roleMapped.division;
      changed = true;
      updatedNotes.push(`Role → ${roleMapped.role}`);
    }

    const urlMatch = raw.match(/https?:\/\/\S+/i);
    if (urlMatch && urlMatch[0] !== op.streamUrl) {
      op.streamUrl = urlMatch[0];
      changed = true;
      updatedNotes.push(`Link → ${op.streamUrl}`);
    }
  } else if (op.action === 'update_vehicle') {
    const mentionedDifferentVehicle = (siteData.vehicles || []).find((v) => {
      const n = String(v?.name || '').toLowerCase();
      return n && n !== String(op.name || '').toLowerCase() && normalized.toLowerCase().includes(n);
    });
    if (mentionedDifferentVehicle) return null;

    const priceMatch = normalized.match(
      /(?:harga(?:nya)?|price)\s*(?:turun(?:in|kan)?|naik(?:in|kan)?|ubah|ganti|jadi|ke|=|\s)*\s*(?:turun(?:in|kan)?|naik(?:in|kan)?|jadi|ke|=)?\s*(rp\.?\s*[\d.,]+(?:\s*(?:rb|ribu|k|jt|juta))?|[\d.,]+\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i
    ) || normalized.match(/(?:turun(?:in|kan)?|naik(?:in|kan)?)\s*(?:harga(?:nya)?|price)?\s*(?:jadi|ke|=)?\s*(rp\.?\s*[\d.,]+(?:\s*(?:rb|ribu|k|jt|juta))?|[\d.,]+\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i);
    if (priceMatch && priceMatch[1]) {
      const nextPrice = parseRupiahAmount(priceMatch[1]);
      if (nextPrice !== null) {
        op.price = nextPrice;
        changed = true;
        updatedNotes.push(`Harga → Rp ${nextPrice.toLocaleString('id-ID')}`);
      }
    }

    const maxMatch = normalized.match(/(?:max|maks(?:imal)?|kuota)\s*slot(?:nya)?\s*(?:ubah|ganti|jadi|ke|=)?\s*(\d+)/i);
    if (maxMatch) {
      op.maxSlot = Number(maxMatch[1]);
      changed = true;
      updatedNotes.push(`Maks. Slot → ${op.maxSlot}`);
    } else {
      const soldMatch = normalized.match(/(?:slot\s*terjual|sold|terjual|slot)\s*(?:ubah|ganti|jadi|ke|=)?\s*(\d+)/i);
      if (soldMatch) {
        op.sold = Number(soldMatch[1]);
        changed = true;
        updatedNotes.push(`Slot Terjual → ${op.sold}`);
      }
    }

    if (/\bunlimited\b/i.test(normalized) && !op.isUnlimited) {
      op.isUnlimited = true;
      changed = true;
      updatedNotes.push('Slot → Unlimited');
    }
  } else if (op.action === 'add_top_spender_donation' || op.action === 'upsert_top_spender') {
    const amtMatch = normalized.match(
      /(?:nominal|donasi|jumlah|total|turun(?:in|kan)?|naik(?:in|kan)?|ubah|ganti|jadi|ke)\s*(?:jadi|ke|=)?\s*(rp\.?\s*[\d.,]+(?:\s*(?:rb|ribu|k|jt|juta))?|[\d.,]+\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i
    );
    if (amtMatch && amtMatch[1]) {
      const nextAmt = parseRupiahAmount(amtMatch[1]);
      if (nextAmt !== null) {
        op.amount = nextAmt;
        if (op.action === 'upsert_top_spender') op.total_donasi = nextAmt;
        changed = true;
        updatedNotes.push(`Nominal → Rp ${nextAmt.toLocaleString('id-ID')}`);
      }
    }
    const nameMatch = raw.match(/(?:nama(?:nya)?)\s*(?:ganti|ubah|kasih|jadi|ke|=)?\s*["']?([A-Za-z0-9_.\s-]{2,36}?)["']?(?=\s+(?:aja|saja|ya|yah|dong|deh|nih|lah)\b|$)/i);
    if (nameMatch && nameMatch[1]) {
      const cleaned = nameMatch[1].replace(/\s+(?:aja|saja|ya|yah|dong|deh|nih|lah)$/i, '').trim();
      if (cleaned) {
        op.nama_ic = cleaned;
        changed = true;
        updatedNotes.push(`Nama → ${cleaned}`);
      }
    }
    if (/\b(?:all[\s-]*time|sepanjang\s*masa)\b/i.test(normalized)) {
      op.periode = 'all_time';
      changed = true;
      updatedNotes.push('Periode → All-Time');
    } else if (/\b(?:bulan\s*ini|monthly|bulanan)\b/i.test(normalized)) {
      op.periode = 'monthly';
      changed = true;
      updatedNotes.push('Periode → Bulan Ini');
    }
  } else if (op.action === 'set_faction_status') {
    if (/\b(?:tutup|close|closed)\b/i.test(normalized)) {
      op.status = 'Tutup';
      changed = true;
      updatedNotes.push('Status → Tutup');
    } else if (/\b(?:buka|open)\b/i.test(normalized)) {
      op.status = 'Open Recruitment';
      changed = true;
      updatedNotes.push('Status → Open Recruitment');
    }
  } else if (op.action === 'set_popup_announcement' || op.action === 'set_announcement') {
    const titleMatch = raw.match(/(?:judul(?:nya)?|title)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^,\n"']{2,120})["']?/i);
    if (titleMatch && titleMatch[1]) {
      op.title = titleMatch[1].trim();
      changed = true;
      updatedNotes.push(`Judul → ${op.title}`);
    }
    const msgMatch = raw.match(/(?:pesan(?:nya)?|isi(?:nya)?|teks(?:nya)?)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^\n"']{3,400})["']?/i);
    if (msgMatch && msgMatch[1]) {
      if (op.action === 'set_announcement') op.text = msgMatch[1].trim();
      else op.message = msgMatch[1].trim();
      changed = true;
      updatedNotes.push('Pesan diperbarui');
    }
    if (/\b(?:nonaktif\w*|matikan|off)\b/i.test(normalized)) {
      op.active = false;
      changed = true;
      updatedNotes.push('Status → Nonaktif');
    } else if (/\b(?:aktif\w*|nyalakan|on)\b/i.test(normalized)) {
      op.active = true;
      changed = true;
      updatedNotes.push('Status → Aktif');
    }
  } else if (op.action === 'add_ai_knowledge') {
    const topicMatch = raw.match(/(?:topik(?:nya)?)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^\n"']{2,90})["']?/i);
    if (topicMatch && topicMatch[1]) {
      op.topic = topicMatch[1].trim();
      changed = true;
      updatedNotes.push(`Topik → ${op.topic}`);
    }
    const contentMatch = raw.match(/(?:isi(?:nya)?|konten(?:nya)?|kalimat(?:nya)?)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^\n"']{4,500})["']?/i);
    if (contentMatch && contentMatch[1]) {
      op.content = contentMatch[1].trim();
      changed = true;
      updatedNotes.push('Isi pengetahuan diperbarui');
    }
  } else if (op.action === 'record_finance_transaction') {
    const amtMatch = normalized.match(/(?:nominal|jumlah|jadi|ke|=)\s*(rp\.?\s*[\d.,]+(?:\s*(?:rb|ribu|k|jt|juta))?|[\d.,]+\s*(?:rb|ribu|k|jt|juta)|\d{3,})/i);
    if (amtMatch && amtMatch[1]) {
      const nextAmt = parseRupiahAmount(amtMatch[1]);
      if (nextAmt !== null) {
        op.amount = nextAmt;
        changed = true;
        updatedNotes.push(`Nominal → Rp ${nextAmt.toLocaleString('id-ID')}`);
      }
    }
    if (/\b(?:pemasukan|income|masuk)\b/i.test(normalized)) {
      op.type = 'income';
      changed = true;
      updatedNotes.push('Tipe → Pemasukan');
    } else if (/\b(?:pengeluaran|expense|keluar)\b/i.test(normalized)) {
      op.type = 'expense';
      changed = true;
      updatedNotes.push('Tipe → Pengeluaran');
    }
  } else if (op.action === 'create_server_update' || op.action === 'update_server_update') {
    const versionMatch = raw.match(/(?:versi(?:nya)?|version)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?(v?\d+(?:\.\d+){1,3}|[^,\n"']{2,40})["']?/i);
    if (versionMatch && versionMatch[1]) {
      op.version = versionMatch[1].trim();
      changed = true;
      updatedNotes.push(`Versi → ${op.version}`);
    }

    const titleMatch = raw.match(/(?:judul(?:nya)?|title)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^\n"']{3,150})["']?/i);
    if (titleMatch && titleMatch[1]) {
      op.title = titleMatch[1].trim();
      changed = true;
      updatedNotes.push(`Judul → ${op.title}`);
    }

    const explicitCat = raw.match(/(?:kategori(?:nya)?|category)\s*(?:ubah|ganti|jadi|ke|=)?\s*["']?([^\n"',]{3,50})["']?/i);
    if (explicitCat && explicitCat[1]) {
      op.category = normalizeServerUpdateCategory(explicitCat[1]);
      changed = true;
      updatedNotes.push(`Kategori → ${op.category}`);
    } else if (/\b(?:bug\s*fix|perbaikan\s*bug)\b/i.test(normalized)) {
      op.category = 'Perbaikan Bug';
      changed = true;
      updatedNotes.push(`Kategori → ${op.category}`);
    } else if (/\b(?:website\s*(?:&|dan)?\s*portal|portal)\b/i.test(normalized)) {
      op.category = 'Website & Portal';
      changed = true;
      updatedNotes.push(`Kategori → ${op.category}`);
    } else if (/\b(?:event\s*kota)\b/i.test(normalized)) {
      op.category = 'Event Kota';
      changed = true;
      updatedNotes.push(`Kategori → ${op.category}`);
    } else if (/\b(?:server\s*(?:&|dan)?\s*gameplay)\b/i.test(normalized)) {
      op.category = 'Server & Gameplay';
      changed = true;
      updatedNotes.push(`Kategori → ${op.category}`);
    }

    if (/\b(?:jangan\s*pin|lepas\s*pin|unpin|hapus\s*pin)\b/i.test(normalized)) {
      op.is_pinned = false;
      changed = true;
      updatedNotes.push('Pin → Tidak');
    } else if (/\b(?:pin|sematkan|paling\s*atas)\b/i.test(normalized)) {
      op.is_pinned = true;
      changed = true;
      updatedNotes.push('Pin → Disematkan Teratas');
    }

    const addPointMatch = raw.match(/(?:tambah(?:kan)?\s*(?:poin|highlight|baris|isi))\s*(?:[:=]|tentang|soal)?\s*["']?([^\n"']{4,240})["']?/i);
    if (addPointMatch && addPointMatch[1]) {
      const extra = normalizeServerUpdateHighlights([addPointMatch[1]]);
      if (extra.length > 0) {
        op.highlights = [...(Array.isArray(op.highlights) ? op.highlights : []), ...extra];
        changed = true;
        updatedNotes.push(`+ Poin "${extra[0]}"`);
      }
    } else {
      const replacePointsMatch = raw.match(/(?:poin|highlights?|isi(?:nya)?)\s*(?:ubah|ganti|jadi|ke|=)?\s*[:\-]?\s*([^\n]{5,400})/i);
      if (replacePointsMatch && replacePointsMatch[1]) {
        const nextPts = normalizeServerUpdateHighlights(replacePointsMatch[1].split(/\s*(?:;|•|\n|\bdan\b)\s*/i));
        if (nextPts.length > 0) {
          op.highlights = nextPts;
          changed = true;
          updatedNotes.push('Poin perubahan diperbarui');
        }
      }
    }
  }

  if (!changed) return null;
  return {
    operations: cloned,
    isRevision: true,
    reply: `Rencana perubahan diperbarui (${updatedNotes.join(', ')}). Silakan periksa detail preview sebelum menekan ACC & Jalankan.`,
  };
}

export async function buildDraftActionPreview({ db, siteData, operations, env, activeDraft = null, isRevision = false, reply = '' }) {
  const safeOps = Array.isArray(operations) ? operations.map((op) => ({ ...op })) : [];
  const actionType = resolveCanonicalActionType(safeOps);
  const diffRows = [];
  const actionSteps = [];
  const beforeData = {};
  const afterData = {};
  const summaryParts = [];
  let targetId = '';

  for (let idx = 0; idx < safeOps.length; idx += 1) {
    const op = safeOps[idx];
    const stepActionType = resolveSingleActionType(op);
    const stepStartSummaryCount = summaryParts.length;

    if (op.action === 'update_global_settings') {
      const curGlobal = siteData.globalSettings || {};
      const curSrv = siteData.server || {};
      const curDiscord = curGlobal.discordInviteUrl || curSrv.discordUrl || DEFAULT_DISCORD_INVITE_URL;
      const curIp = curGlobal.serverIp || (curSrv.ip ? `${curSrv.ip}:${curSrv.port || 7035}` : '82.25.36.26:7035');
      const curMode = curGlobal.serverMode || curSrv.mode || 'N:RP V0.1.6';
      const curDl = curGlobal.downloadLinks || siteData.downloads || {};
      const curBanner = curGlobal.welcomeBanner || siteData.announcement || {};

      targetId = 'globalSettings';
      if (op.discordInviteUrl) {
        diffRows.push({ label: 'Link Discord Global', before: curDiscord, after: op.discordInviteUrl });
        summaryParts.push(`Update Link Discord Global → ${op.discordInviteUrl}`);
      }
      if (op.serverIp) {
        diffRows.push({ label: 'IP Server Utama', before: curIp, after: op.serverIp });
        summaryParts.push(`Ubah IP Server → ${op.serverIp}`);
      }
      if (op.serverMode) {
        diffRows.push({ label: 'Mode Server', before: curMode, after: op.serverMode });
        summaryParts.push(`Mode Server → ${op.serverMode}`);
      }
      if (op.serverName) {
        diffRows.push({ label: 'Nama Portal', before: curGlobal.serverName || curSrv.name || 'LogHorizon City', after: op.serverName });
        summaryParts.push(`Nama Portal → ${op.serverName}`);
      }
      if (typeof op.heroVideoActive === 'boolean' || op.heroVideoUrl !== undefined) {
        diffRows.push({
          label: 'Video Hero',
          before: `${curGlobal.heroVideoActive !== false ? 'Aktif' : 'Nonaktif'} (${curGlobal.heroVideoUrl || '-'})`,
          after: `${(op.heroVideoActive ?? curGlobal.heroVideoActive !== false) ? 'Aktif' : 'Nonaktif'} (${op.heroVideoUrl ?? curGlobal.heroVideoUrl ?? '-'})`,
        });
        summaryParts.push('Perbarui Video Hero');
      }
      if (op.pcClientUrl) {
        diffRows.push({ label: 'Download PC', before: curDl.pcClientUrl || '—', after: op.pcClientUrl });
        summaryParts.push('Update Link Download PC');
      }
      if (op.androidLauncherUrl) {
        diffRows.push({ label: 'Download Android', before: curDl.androidLauncherUrl || '—', after: op.androidLauncherUrl });
        summaryParts.push('Update Link Download Android');
      }
      if (op.voicePluginUrl) {
        diffRows.push({ label: 'Voice Plugin', before: curDl.voicePluginUrl || '—', after: op.voicePluginUrl });
        summaryParts.push('Update Link Voice Plugin');
      }
      if (op.discordUpdateChannelId !== undefined) {
        diffRows.push({ label: 'Channel Discord Update', before: curGlobal.discordUpdateChannelId || '1575522888981946473', after: op.discordUpdateChannelId });
        summaryParts.push(`Channel Update → ${op.discordUpdateChannelId}`);
      }
      if (op.webhookBugReport !== undefined) {
        diffRows.push({ label: 'Webhook Bug Report', before: curGlobal.webhookBugReport ? 'Terpasang' : 'Kosong', after: op.webhookBugReport ? 'Diperbarui' : 'Dikosongkan' });
        summaryParts.push('Perbarui Webhook Bug Report');
      }
      if (op.webhookPromo !== undefined) {
        diffRows.push({ label: 'Webhook Promo', before: curGlobal.webhookPromo ? 'Terpasang' : 'Kosong', after: op.webhookPromo ? 'Diperbarui' : 'Dikosongkan' });
        summaryParts.push('Perbarui Webhook Promo');
      }
      if (op.bannerText !== undefined || typeof op.bannerActive === 'boolean' || op.bannerLink !== undefined) {
        diffRows.push({
          label: 'Banner Selamat Datang',
          before: `${curBanner.active !== false ? 'Aktif' : 'Nonaktif'}: ${curBanner.text || '—'}`,
          after: `${(op.bannerActive ?? curBanner.active !== false) ? 'Aktif' : 'Nonaktif'}: ${op.bannerText ?? curBanner.text ?? '—'}`,
        });
        summaryParts.push('Update Banner Selamat Datang');
      }
    } else if (op.action === 'upsert_staff') {
      const discordId = String(op.discordId || '').trim();
      const canonical = resolveCanonicalStaffRole(op.role, op.division);
      const existingInStaff = (siteData.staff || []).find(
        (s) =>
          (discordId && String(s.discordId || '').trim() === discordId) ||
          (op.name && String(s.name || '').trim().toLowerCase() === String(op.name).trim().toLowerCase())
      );

      let existingUser = null;
      let existingDiscord = null;
      if (db && discordId && /^\d{17,20}$/.test(discordId)) {
        try {
          [existingUser, existingDiscord] = await Promise.all([
            db.prepare('SELECT username, global_name FROM registered_users WHERE discord_id = ? LIMIT 1').bind(discordId).first().catch(() => null),
            db.prepare('SELECT username FROM discord_users WHERE id = ? LIMIT 1').bind(discordId).first().catch(() => null),
          ]);
        } catch {}
      }

      const explicitName = /^Staff_\d{4}$/i.test(String(op.name || '').trim()) ? '' : String(op.name || '').trim();
      const resolvedName =
        explicitName ||
        existingInStaff?.name ||
        existingUser?.global_name ||
        existingUser?.username ||
        existingDiscord?.username ||
        (discordId ? `Staff_${discordId.slice(-4)}` : 'Staff Baru');

      op.role = canonical.role;
      op.division = canonical.division;
      op.name = resolvedName;

      targetId = discordId || resolvedName;
      beforeData.staff = existingInStaff
        ? { discordId: existingInStaff.discordId || '-', name: existingInStaff.name, role: existingInStaff.role, division: existingInStaff.division }
        : null;
      afterData.staff = { discordId: discordId || '-', name: resolvedName, role: canonical.role, division: canonical.division };

      diffRows.push(
        { label: 'Discord ID', before: existingInStaff?.discordId || 'Belum terdaftar', after: discordId || '—' },
        { label: 'Nama Tampilan', before: existingInStaff?.name || '—', after: resolvedName },
        { label: 'Role', before: existingInStaff?.role || '—', after: canonical.role },
        { label: 'Divisi', before: existingInStaff?.division || '—', after: canonical.division }
      );
      if (Array.isArray(op.extraRoles) && op.extraRoles.length > 0) {
        const formatEr = (arr) => arr.map((r) => (typeof r === 'string' ? r : (r?.role || r?.key || ''))).filter(Boolean).join(', ');
        diffRows.push({
          label: 'Role Tambahan',
          before: Array.isArray(existingInStaff?.extraRoles) && existingInStaff.extraRoles.length ? formatEr(existingInStaff.extraRoles) : '—',
          after: formatEr(op.extraRoles) || '—',
        });
      }
      if (op.streamUrl) {
        diffRows.push({ label: 'Link Stream', before: existingInStaff?.streamUrl || '—', after: op.streamUrl });
      }
      summaryParts.push(`${existingInStaff ? 'Perbarui' : 'Angkat'} ${resolvedName} (${discordId || 'tanpa ID'}) sebagai ${canonical.role}`);
    } else if (op.action === 'set_discord_role') {
      const id = String(op.id || '').trim();
      targetId = id;
      const targetRole = op.role === 'admin' ? 'Admin' : 'Member';
      beforeData.discordRole = { id, role: 'Saat ini di D1' };
      afterData.discordRole = { id, role: targetRole };
      diffRows.push(
        { label: 'Discord ID', before: id, after: id },
        { label: 'Hak Akses Web', before: 'Sesuai D1 saat ini', after: targetRole }
      );
      summaryParts.push(`Tetapkan role Discord ID ${id} menjadi ${targetRole}`);
    } else if (op.action === 'update_vehicle') {
      const vehicle = findUniqueNamedItem(siteData.vehicles || [], op.name, 'Kendaraan');
      op.name = vehicle.name;
      targetId = vehicle.id || vehicle.name;
      const oldSlotTxt = isUnlimitedVehicleSlot(vehicle) ? 'Unlimited' : `${vehicle.sold}/${vehicle.maxSlot} Slot`;
      const nextSold = op.sold !== undefined ? Math.max(0, Math.round(Number(op.sold) || 0)) : vehicle.sold;
      const nextUnlimited = op.isUnlimited === true || (op.maxSlot !== undefined && Number(op.maxSlot) <= 0) || (op.maxSlot === undefined && isUnlimitedVehicleSlot(vehicle));
      const nextMax = nextUnlimited ? -1 : op.maxSlot !== undefined ? Number(op.maxSlot) : Number(vehicle.maxSlot);
      const nextPrice = op.price !== undefined ? Math.round(Number(op.price)) : Number(vehicle.price);
      const newSlotTxt = nextUnlimited ? 'Unlimited' : `${nextSold}/${nextMax} Slot`;

      beforeData.vehicle = { name: vehicle.name, slot: oldSlotTxt, price: vehicle.price };
      afterData.vehicle = { name: vehicle.name, slot: newSlotTxt, price: nextPrice };
      diffRows.push(
        { label: 'Kendaraan', before: vehicle.name, after: vehicle.name },
        { label: 'Slot', before: oldSlotTxt, after: newSlotTxt },
        { label: 'Harga', before: `Rp ${Number(vehicle.price || 0).toLocaleString('id-ID')}`, after: `Rp ${Number(nextPrice || 0).toLocaleString('id-ID')}` }
      );
      summaryParts.push(`Update ${vehicle.name}: ${newSlotTxt}, Rp ${Number(nextPrice || 0).toLocaleString('id-ID')}`);
    } else if (op.action === 'add_top_spender_donation' || op.action === 'upsert_top_spender') {
      const namaIc = String(op.nama_ic || op.name || '').trim();
      const periode = op.periode === 'all_time' ? 'all_time' : 'monthly';
      const existing = (siteData.topSpenders || []).find(
        (s) => String(s.nama_ic || '').toLowerCase() === namaIc.toLowerCase() && (s.periode || 'monthly') === periode
      );
      const amt = Math.max(0, Math.round(Number(op.amount ?? op.total_donasi ?? 0) || 0));
      const nextTotal = op.action === 'upsert_top_spender' ? amt : (Number(existing?.total_donasi || 0) + amt);
      targetId = `${namaIc || op.discord_id}:${periode}`;

      beforeData.topSpender = existing ? { nama_ic: existing.nama_ic, total_donasi: existing.total_donasi, periode } : null;
      afterData.topSpender = { nama_ic: namaIc || `ID ${op.discord_id}`, total_donasi: nextTotal, periode };
      diffRows.push(
        { label: 'Donatur / IC', before: existing?.nama_ic || 'Donatur Baru', after: namaIc || `ID ${op.discord_id}` },
        { label: 'Periode', before: periode === 'all_time' ? 'All-Time' : 'Bulan Ini', after: periode === 'all_time' ? 'All-Time' : 'Bulan Ini' },
        { label: 'Total Donasi', before: `Rp ${Number(existing?.total_donasi || 0).toLocaleString('id-ID')}`, after: `Rp ${Number(nextTotal).toLocaleString('id-ID')}` }
      );
      summaryParts.push(`${op.action === 'upsert_top_spender' ? 'Atur' : 'Tambah'} donasi ${namaIc || op.discord_id} → Rp ${Number(nextTotal).toLocaleString('id-ID')}`);
    } else if (op.action === 'set_faction_status') {
      const targetRaw = String(op.name || '').trim();
      const isAll = /^(all|semua)$/i.test(targetRaw);
      const nextStatus = op.status === 'Tutup' ? 'Tutup' : 'Open Recruitment';
      if (isAll) {
        targetId = 'all_factions';
        diffRows.push({ label: '11 Fraksi & Bisnis', before: 'Bervariasi', after: nextStatus });
        summaryParts.push(`Ubah seluruh 11 Faction & Bisnis menjadi ${nextStatus}`);
      } else {
        const matched = matchFactionsFromText(targetRaw, siteData.factions || []);
        const faction = matched.length === 1 ? matched[0] : findUniqueNamedItem(siteData.factions || [], targetRaw, 'Faction / bisnis');
        op.name = faction.name;
        targetId = faction.id || faction.name;
        diffRows.push(
          { label: 'Instansi / Faction', before: faction.name, after: faction.name },
          { label: 'Status Rekrutmen', before: faction.status || 'Open Recruitment', after: nextStatus }
        );
        summaryParts.push(`${faction.name}: ${faction.status || 'Open'} → ${nextStatus}`);
      }
    } else if (op.action === 'set_popup_announcement' || op.action === 'set_announcement') {
      const isPopup = op.action === 'set_popup_announcement';
      const cur = isPopup ? (siteData.popupAnnouncement || {}) : (siteData.announcement || {});
      targetId = isPopup ? 'popupAnnouncement' : 'announcement';
      diffRows.push(
        { label: 'Status', before: cur.active ? 'Aktif' : 'Nonaktif', after: op.active !== false ? 'Aktif' : 'Nonaktif' },
        { label: isPopup ? 'Judul Popup' : 'Teks Banner', before: (isPopup ? cur.title : cur.text) || '—', after: (isPopup ? (op.title ?? cur.title) : (op.text ?? cur.text)) || '—' }
      );
      if (isPopup && (op.message !== undefined || cur.message)) {
        diffRows.push({ label: 'Pesan Popup', before: cur.message || '—', after: op.message ?? cur.message ?? '—' });
      }
      summaryParts.push(`${isPopup ? 'Popup Pengumuman' : 'Banner Pengumuman'}: ${op.active !== false ? 'Aktif' : 'Nonaktif'}`);
    } else if (op.action === 'add_ai_knowledge') {
      targetId = `kb:${String(op.topic || '').slice(0, 32)}`;
      diffRows.push(
        { label: 'Topik', before: 'Belum ada di Memori AI', after: op.topic || 'Catatan Admin' },
        { label: 'Pengetahuan', before: '—', after: op.content || '' }
      );
      summaryParts.push(`Tambah Memori AI: "${op.topic || 'Catatan Admin'}"`);
    } else if (op.action === 'create_server_update' || op.action === 'update_server_update') {
      const isEdit = op.action === 'update_server_update' && Number(op.id) > 0;
      const existingUpdate = isEdit
        ? (siteData.serverUpdates || []).find((u) => Number(u.id) === Number(op.id))
        : null;
      const nextVersion = op.version || existingUpdate?.version || 'Update Terbaru';
      const nextTitle = op.title || existingUpdate?.title || 'Pembaruan Kota';
      const nextCat = op.category ? normalizeServerUpdateCategory(op.category) : (existingUpdate?.category || 'Server & Gameplay');
      const nextPin = op.is_pinned !== undefined ? Boolean(op.is_pinned) : Boolean(existingUpdate?.is_pinned);
      const nextPts = Array.isArray(op.highlights) && op.highlights.length
        ? op.highlights
        : (existingUpdate?.highlights || []);

      targetId = isEdit ? `update:#${op.id}` : `update:${nextVersion}`;
      beforeData.serverUpdate = existingUpdate || null;
      afterData.serverUpdate = {
        version: nextVersion,
        title: nextTitle,
        category: nextCat,
        is_pinned: nextPin,
        highlights: nextPts,
      };
      diffRows.push(
        { label: 'Versi', before: existingUpdate?.version || 'Entri Baru', after: nextVersion },
        { label: 'Judul', before: existingUpdate?.title || '—', after: nextTitle },
        { label: 'Kategori', before: existingUpdate?.category || '—', after: nextCat },
        { label: 'Pin Teratas', before: existingUpdate ? (existingUpdate.is_pinned ? 'Ya' : 'Tidak') : '—', after: nextPin ? 'Disematkan Teratas' : 'Normal' },
        ...(isEdit ? [] : [{ label: 'Siarkan ke Discord', before: '—', after: op.postToDiscord === false ? 'Tidak (Hanya Website)' : `Ya (#${siteData.globalSettings?.discordUpdateChannelId || '1575522888981946473'})` }]),
        { label: 'Poin Perubahan', before: existingUpdate?.highlights?.join(' • ') || '—', after: nextPts.map((p) => `• ${p}`).join(' ') || '—' }
      );
      summaryParts.push(`${isEdit ? `Edit Changelog #${op.id}` : 'Publikasi Changelog Baru'}: ${nextVersion} — ${nextTitle}`);
    } else if (op.action === 'record_finance_transaction') {
      targetId = `fin:${String(op.title || '').slice(0, 32)}`;
      const isIncome = op.type === 'income';
      diffRows.push(
        { label: 'Tipe Transaksi', before: '—', after: isIncome ? 'Pemasukan (+)' : 'Pengeluaran (-)' },
        { label: 'Kategori', before: '—', after: op.category || 'Operasional Lainnya' },
        { label: 'Keterangan', before: '—', after: op.title || '-' },
        { label: 'Nominal', before: '—', after: `Rp ${Number(op.amount || 0).toLocaleString('id-ID')}` }
      );
      summaryParts.push(`Catat Buku Kas: ${op.title || '-'} (Rp ${Number(op.amount || 0).toLocaleString('id-ID')})`);
    } else if (op.action === 'delete_server_update') {
      const existing = (siteData.serverUpdates || []).find((u) => Number(u.id) === Number(op.id));
      targetId = `update:#${op.id}`;
      diffRows.push({
        label: 'Hapus Changelog',
        before: existing ? `#${existing.id} [${existing.version}] ${existing.title}` : `Changelog #${op.id}`,
        after: 'Dihapus permanen dari #update',
      });
      summaryParts.push(`Hapus Changelog #${op.id}${existing ? ` (${existing.version})` : ''}`);
    } else if (op.action === 'add_vehicle') {
      targetId = `veh:new:${op.name}`;
      const slotTxt = op.isUnlimited || Number(op.maxSlot) <= 0 ? 'Unlimited Slot' : `0/${Number(op.maxSlot) || 2} Slot`;
      diffRows.push(
        { label: 'Tambah Kendaraan', before: 'Belum ada di Katalog', after: `${op.name} (${op.category || 'Kendaraan Darat'})` },
        { label: 'Harga & Slot', before: '—', after: `Rp ${Number(op.price || 75000).toLocaleString('id-ID')} • ${slotTxt}` }
      );
      summaryParts.push(`Tambah Kendaraan Baru: ${op.name} (Rp ${Number(op.price || 75000).toLocaleString('id-ID')})`);
    } else if (op.action === 'delete_vehicle') {
      const vehicle = findUniqueNamedItem(siteData.vehicles || [], op.name, 'Kendaraan');
      op.name = vehicle.name;
      targetId = `veh:del:${vehicle.id || vehicle.name}`;
      diffRows.push({ label: 'Hapus Kendaraan', before: `${vehicle.name} (${vehicle.category})`, after: 'Dihapus dari katalog' });
      summaryParts.push(`Hapus Kendaraan: ${vehicle.name}`);
    } else if (op.action === 'reset_all_slots') {
      targetId = 'vehicles:reset_slots';
      diffRows.push({ label: 'Slot Seluruh Kendaraan', before: 'Sesuai D1 saat ini', after: 'Semua slot terjual di-reset ke 0' });
      summaryParts.push('Reset semua slot terjual kendaraan ke 0');
    } else if (op.action === 'set_all_vehicle_price') {
      targetId = 'vehicles:mass_price';
      diffRows.push({ label: 'Harga Seluruh Kendaraan', before: 'Harga saat ini', after: `Rp ${Number(op.price || 0).toLocaleString('id-ID')}` });
      summaryParts.push(`Set harga seluruh kendaraan → Rp ${Number(op.price || 0).toLocaleString('id-ID')}`);
    } else if (op.action === 'update_faction') {
      const matched = matchFactionsFromText(op.name || '', siteData.factions || []);
      const faction = matched.length === 1 ? matched[0] : findUniqueNamedItem(siteData.factions || [], op.name, 'Faction / bisnis');
      op.name = faction.name;
      targetId = faction.id || faction.name;
      diffRows.push(
        { label: 'Fraksi / Bisnis', before: faction.name, after: op.newName || faction.name },
        { label: 'Status & Deskripsi', before: `${faction.status} • ${faction.description || ''}`, after: `${op.status || faction.status} • ${op.description || faction.description || ''}` }
      );
      summaryParts.push(`Perbarui Fraksi ${faction.name}`);
    } else if (op.action === 'set_badside_status') {
      const cur = siteData.badsideImport || {};
      targetId = 'badsideImport';
      diffRows.push({ label: 'Open Import Badside', before: cur.status || 'Open Import', after: op.status || 'Open Import' });
      summaryParts.push(`Status Badside Import → ${op.status || 'Open Import'}`);
    } else if (op.action === 'remove_staff') {
      targetId = op.discordId || op.name || 'staff';
      diffRows.push({ label: 'Hapus Tim Pengelola', before: `${op.name || op.discordId || 'Staff'}`, after: 'Dihapus dari daftar Tim' });
      summaryParts.push(`Hapus Staff: ${op.name || op.discordId}`);
    } else if (op.action === 'remove_top_spender' || op.action === 'remove_example_top_spenders' || op.action === 'clear_all_top_spenders') {
      targetId = `top_spenders:${op.action}`;
      const msg = op.action === 'clear_all_top_spenders'
        ? 'Kosongkan seluruh Hall of Fame Top Spender'
        : op.action === 'remove_example_top_spenders'
          ? 'Hapus data contoh/seed Top Spender'
          : `Hapus donatur ${op.nama_ic || op.name || '-'}`;
      diffRows.push({ label: 'Top Spender', before: 'Data D1 saat ini', after: msg });
      summaryParts.push(msg);
    } else if (op.action === 'upsert_rule') {
      targetId = `rules:${op.group || 'cityRules'}`;
      diffRows.push(
        { label: 'Grup Peraturan', before: op.group || 'cityRules', after: op.group || 'cityRules' },
        { label: 'Judul & Isi', before: '—', after: `${op.code ? `[${op.code}] ` : ''}${op.title}: ${op.description || ''}` }
      );
      summaryParts.push(`Tambah/Perbarui Peraturan: ${op.title}`);
    } else if (op.action === 'delete_rule') {
      targetId = `rules:${op.group || 'cityRules'}`;
      diffRows.push({ label: 'Hapus Peraturan', before: op.title || '-', after: 'Dihapus' });
      summaryParts.push(`Hapus Peraturan: ${op.title}`);
    } else if (op.action === 'upsert_faq') {
      targetId = `faq:${String(op.question || '').slice(0, 32)}`;
      diffRows.push(
        { label: 'Pertanyaan FAQ', before: 'FAQ Baru / Lama', after: op.question || '-' },
        { label: 'Jawaban FAQ', before: '—', after: op.answer || '-' }
      );
      summaryParts.push(`Tambah/Perbarui FAQ: "${op.question}"`);
    } else if (op.action === 'delete_faq') {
      targetId = `faq:del`;
      diffRows.push({ label: 'Hapus FAQ', before: op.question || '-', after: 'Dihapus' });
      summaryParts.push(`Hapus FAQ: ${op.question}`);
    } else if (op.action === 'set_vehicle_promo') {
      const catAlias = resolveVehicleCategoryAlias(op.targetCategory || op.category);
      const vehQ = String(op.vehicleName || op.name || '').toLowerCase().trim();
      const matched = findPromoTargetVehicles(siteData.vehicles || [], op);
      if (matched.length === 0) {
        throw new Error(`Tidak ada kendaraan yang cocok untuk target promo "${op.vehicleName || op.modelId || op.targetCategory || 'Katalog'}".`);
      }
      const isSingleTarget = Boolean(vehQ || op.modelId) || matched.length === 1;
      const targetLabel = isSingleTarget
        ? matched.map((v) => `${v.name}${v.modelId ? ` (ID: ${v.modelId})` : ''}`).slice(0, 3).join(', ')
        : (catAlias === 'ALL' ? 'Semua Kendaraan' : catAlias);
      targetId = `promo:${targetLabel}`;
      if (op.clearPromo || (op.discountType !== 'fixed' && Number(op.discountPercent) === 0)) {
        diffRows.push(
          { label: 'Target Katalog', before: `${matched.length} unit (${targetLabel})`, after: 'Reset ke Harga Normal' }
        );
        summaryParts.push(`Reset Diskon & Flash Sale (${matched.length} unit ${targetLabel})`);
      } else {
        const isFixed = op.discountType === 'fixed' && Number(op.discountAmount) > 0;
        const fixedAmt = Math.max(0, Math.round(Number(op.discountAmount) || 0));
        const pct = Math.min(90, Math.max(1, Math.round(Number(op.discountPercent) || 20)));
        const isFlash = Boolean(op.isFlashSale);
        const durTxt = isFlash && Number(op.durationHours) > 0 ? ` • Durasi ${Number(op.durationHours)} jam` : '';
        const sample = matched[0];
        const samplePricing = resolveVehicleEffectivePricing({
          ...sample,
          original_price: sample.original_price || sample.price,
          ...(isFixed ? { discount_type: 'fixed', discount_amount: fixedAmt } : { discount_type: 'percent', discount_percent: pct }),
          is_flash_sale: isFlash,
          ...(isFlash && Number(op.durationHours) > 0 ? { flash_sale_end_at: new Date(Date.now() + Number(op.durationHours) * 3600 * 1000).toISOString() } : {}),
        });
        const promoTag = isFixed ? `Hemat Rp ${fixedAmt.toLocaleString('id-ID')}` : `Diskon ${pct}%`;
        diffRows.push(
          { label: 'Target Katalog', before: `${matched.length} unit`, after: targetLabel },
          { label: 'Promo & Flash Sale', before: 'Harga Normal', after: `${isFlash ? '⚡ FLASH SALE ' : ''}${promoTag}${durTxt}` },
          { label: `Contoh (${sample.name})`, before: `Rp ${samplePricing.originalPrice.toLocaleString('id-ID')}`, after: `Rp ${samplePricing.effectivePrice.toLocaleString('id-ID')}` }
        );
        summaryParts.push(`${isFlash ? '⚡ Flash Sale ' : ''}${promoTag} untuk ${targetLabel} (${matched.length} unit)${durTxt}`);
      }
    } else if (op.action === 'upsert_gallery' || op.action === 'delete_gallery') {
      const targetTitle = op.title || op.id || 'Galeri Kota';
      const existing = (siteData.gallery || []).find(
        (g) => (op.id && String(g.id || '') === String(op.id)) || String(g.title || '').toLowerCase() === String(targetTitle).toLowerCase()
      );
      targetId = `gallery:${existing?.id || targetTitle}`;
      if (op.action === 'delete_gallery') {
        diffRows.push({ label: 'Hapus Galeri Kota', before: existing ? `${existing.title}` : targetTitle, after: 'Dihapus dari Galeri Kota' });
        summaryParts.push(`Hapus Foto Galeri: ${existing?.title || targetTitle}`);
      } else {
        diffRows.push(
          { label: 'Judul Lokasi Galeri', before: existing?.title || 'Lokasi Baru', after: op.title || existing?.title || 'Lokasi Kota' },
          { label: 'Deskripsi', before: existing?.caption || '—', after: op.caption || existing?.caption || '—' },
          ...(op.image ? [{ label: 'Foto / Gambar', before: existing?.image || '—', after: op.image }] : [])
        );
        summaryParts.push(`${existing ? 'Perbarui' : 'Tambah'} Galeri Kota: ${op.title || existing?.title || 'Lokasi Kota'}`);
      }
    } else if (op.action === 'upsert_event') {
      targetId = op.id ? `event:#${op.id}` : `event:${String(op.title || 'baru').slice(0, 32)}`;
      diffRows.push(
        { label: 'Jadwal Event Kota', before: op.id ? `Event #${op.id}` : 'Event Baru', after: `${op.title || '-'} (${op.category || 'Event Komunitas'})` },
        { label: 'Waktu & Lokasi', before: '—', after: `${op.start_at || '-'} • ${op.location_ic || 'Los Santos'}` }
      );
      summaryParts.push(`${op.id ? 'Perbarui' : 'Tambah'} Jadwal Event: ${op.title || '-'}`);
    } else if (op.action === 'delete_event') {
      targetId = `event:#${op.id}`;
      diffRows.push({ label: 'Hapus Jadwal Event', before: `Event #${op.id}`, after: 'Dihapus dari kalender kota' });
      summaryParts.push(`Hapus Jadwal Event #${op.id}`);
    } else if (op.action === 'bulk_update_bug_reports') {
      const nextStatus = normalizeBugReportStatus(op.status || 'RESOLVED');
      const allTickets = db ? await getBugReportsFromDb(db, { limit: 100 }).catch(() => []) : [];
      const matching = allTickets.filter((t) => {
        if (op.filterStatus) {
          if (t.status !== normalizeBugReportStatus(op.filterStatus)) return false;
        } else if (t.status === 'RESOLVED' || t.status === 'REJECTED') {
          return false;
        }
        if (op.filterCategory && !String(t.category || '').toLowerCase().includes(String(op.filterCategory).toLowerCase())) {
          return false;
        }
        return true;
      });
      if (matching.length === 0) {
        throw new Error('Tidak ada tiket laporan bug aktif yang cocok untuk diperbarui secara massal.');
      }
      targetId = `bug_reports:bulk(${matching.length})`;
      diffRows.push(
        { label: 'Target Tiket Massal', before: `${matching.length} tiket (${matching.slice(0, 4).map((t) => t.ticket_code).join(', ')}${matching.length > 4 ? ', ...' : ''})`, after: `Status → ${nextStatus}` },
        ...(op.replyMessage ? [{ label: 'Pesan Penutup', before: '—', after: op.replyMessage }] : [])
      );
      summaryParts.push(`Update Massal ${matching.length} Tiket Bug → ${nextStatus}`);
    } else if (op.action === 'update_bug_report' || op.action === 'reply_bug_report') {
      const ticket = await getBugReportByIdOrCode(db, op.ticketCode || op.id);
      if (!ticket) {
        throw new Error(`Tiket laporan bug "${op.ticketCode || op.id || '-'}" tidak ditemukan di Database D1.`);
      }
      op.id = ticket.id;
      op.ticketCode = ticket.ticket_code;
      targetId = ticket.ticket_code;
      if (op.action === 'reply_bug_report') {
        diffRows.push(
          { label: 'Tiket Laporan', before: `${ticket.ticket_code} (${ticket.status})`, after: ticket.title },
          { label: 'Balasan Resmi Staff', before: `${ticket.reply_count || 0} balasan`, after: op.message || '-' }
        );
        summaryParts.push(`Balas Tiket ${ticket.ticket_code}`);
      } else {
        const nextStatus = op.status ? normalizeBugReportStatus(op.status) : ticket.status;
        diffRows.push(
          { label: 'Tiket Laporan', before: ticket.ticket_code, after: ticket.title },
          { label: 'Status Tiket', before: ticket.status, after: nextStatus }
        );
        if (op.assignTo || op.claim) {
          diffRows.push({
            label: 'Penangan Kasus',
            before: ticket.handled_by_name || 'Belum diklaim',
            after: op.assignTo || 'Staff Pengelola (Claim)',
          });
        }
        if (op.replyMessage) {
          diffRows.push({ label: 'Catatan Tanggapan', before: '—', after: op.replyMessage });
        }
        summaryParts.push(`Ubah Status ${ticket.ticket_code} → ${nextStatus}`);
      }
    } else if (op.action === 'upsert_voucher') {
      const valText = Number(op.discount_value || 0) === 0 && op.bonus_item
        ? `Tanpa potongan (${op.bonus_item})`
        : op.discount_type === 'fixed'
          ? `Rp ${Number(op.discount_value || 0).toLocaleString('id-ID')}`
          : `${Number(op.discount_value || 10)}%`;
      targetId = `voucher:${op.code}`;
      diffRows.push(
        { label: 'Kode Voucher', before: 'D1 Voucher', after: `${op.code || '-'} (${op.promo_type === 'streamer' ? 'Referral Streamer' : 'Promo Kota'})` },
        { label: 'Potongan', before: '—', after: valText }
      );
      if (op.streamer_name) {
        diffRows.push({ label: 'Streamer / Event', before: '—', after: op.streamer_name });
      }
      if (op.bonus_item) {
        diffRows.push({ label: 'Bonus In-Game', before: '—', after: op.bonus_item });
      }
      summaryParts.push(`Simpan Voucher ${op.code} (${valText})`);
    } else if (op.action === 'delete_voucher') {
      targetId = `voucher:#${op.id}`;
      diffRows.push({ label: 'Hapus Voucher', before: op.code || `#${op.id}`, after: 'Dihapus permanen' });
      summaryParts.push(`Hapus Voucher #${op.id}`);
    } else if (op.action === 'delete_ai_knowledge') {
      targetId = `kb:#${op.id}`;
      diffRows.push({ label: 'Hapus Memori AI', before: `Entri #${op.id}`, after: 'Dihapus dari Memori AI D1' });
      summaryParts.push(`Hapus Memori AI #${op.id}`);
    } else {
      targetId = op.action || 'cms_patch';
      diffRows.push({ label: 'Operasi CMS', before: 'Data saat ini', after: `${op.action}${op.name ? ` (${op.name})` : ''}` });
      summaryParts.push(`Perubahan CMS: ${op.action}`);
    }

    const stepSummary = summaryParts.slice(stepStartSummaryCount).join(' · ') || stepActionType;
    actionSteps.push({ step: idx + 1, actionType: stepActionType, summary: stepSummary });
  }

  if (safeOps.length > 1) {
    targetId = `${safeOps.length} target (${actionSteps.map((s) => s.actionType).join(', ')})`;
  }

  const sameTargetContinuation = Boolean(
    activeDraft &&
    activeDraft.actionType === actionType &&
    String(activeDraft.targetId || '') === String(targetId || '')
  );
  const revisionCount = isRevision || sameTargetContinuation
    ? (Number(activeDraft?.revisionCount) || 0) + 1
    : 0;

  return {
    draftId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    actionType,
    summary: summaryParts.join(' • ') || cleanDraftText(reply) || 'Rencana perubahan CMS',
    targetId,
    actionSteps,
    beforeData,
    afterData,
    diffRows,
    pendingPayload: { operations: safeOps },
    revisionCount,
    replacesDraftId: activeDraft?.draftId || null,
  };
}

async function executeDirectAdminOperations({ db, siteData, operations, env, adminUserId, requesterIsFounder, actorProfile = null }) {
  let updatedData = JSON.parse(JSON.stringify(siteData || {}));
  const changedSections = new Set();
  let needsFullSiteSave = false;
  let mutatedExternalTable = false;
  const executedActions = [];
  const staffToSync = [];
  const privilegedRoles = new Set(['Founder', 'Lead Developer', 'Developer', 'Head Admin', 'Admin', 'Head Staff & Helper']);

  for (const rawOperation of operations) {
    const operation = { ...rawOperation };
    if (!isDirectCmsOperation(operation)) {
      throw new Error(`Aksi "${operation.action || 'unknown'}" tidak didukung untuk eksekusi langsung.`);
    }

    if (operation.action === 'update_global_settings') {
      const touchesDiscordIntegration =
        operation.discordUpdateChannelId !== undefined ||
        operation.discordUpdateWebhookUrl !== undefined ||
        operation.webhookBugReport !== undefined ||
        operation.webhookPromo !== undefined;
      if (touchesDiscordIntegration && !requesterIsFounder) {
        throw new Error('Hanya Founder / Owner yang dapat mengubah Channel ID atau Webhook Discord.');
      }
      updatedData = applyPatchOperations(updatedData, [operation]);
      updatedData._preferGlobalSettings = true;
      needsFullSiteSave = true;
      const gs = updatedData.globalSettings || {};
      const parts = [];
      if (operation.discordInviteUrl) parts.push(`Discord: ${gs.discordInviteUrl}`);
      if (operation.serverIp) parts.push(`IP: ${gs.serverIp}`);
      if (operation.serverMode) parts.push(`Mode: ${gs.serverMode}`);
      if (operation.serverName) parts.push(`Portal: ${gs.serverName}`);
      if (operation.discordUpdateChannelId) parts.push(`Channel Update: #${gs.discordUpdateChannelId}`);
      if (operation.webhookBugReport !== undefined || operation.webhookPromo !== undefined || operation.discordUpdateWebhookUrl !== undefined) parts.push('Webhook Discord diperbarui');
      if (operation.pcClientUrl || operation.androidLauncherUrl || operation.voicePluginUrl) parts.push('Link Download diperbarui');
      if (operation.heroVideoUrl !== undefined || typeof operation.heroVideoActive === 'boolean') parts.push('Video Hero diperbarui');
      if (operation.bannerText !== undefined || typeof operation.bannerActive === 'boolean') parts.push('Banner Selamat Datang diperbarui');
      executedActions.push({
        action: 'UPDATE_GLOBAL_SETTINGS',
        message: `Global Settings diperbarui (${parts.join(' · ') || 'konfigurasi global disinkronkan'})`,
      });
      continue;
    }

    if (operation.action === 'set_discord_role') {
      if (!requesterIsFounder) {
        throw new Error('Hanya Owner / Founder (odyssia, Allegrio, Abbasta) yang dapat mengubah hak akses Admin Discord.');
      }
      const id = String(operation.id || '').trim();
      if (!/^\d{17,20}$/.test(id)) throw new Error('Discord ID harus berisi 17–20 digit.');
      const targetRole = operation.role === 'admin' ? 'admin' : 'member';
      const existingReg = await db
        .prepare('SELECT username, global_name, avatar_url FROM registered_users WHERE discord_id = ? LIMIT 1')
        .bind(id)
        .first()
        .catch(() => null);
      const username = String(operation.username || existingReg?.global_name || existingReg?.username || `User_${id.slice(-4)}`).trim();
      const avatar = String(operation.avatar || existingReg?.avatar_url || '').trim();
      await upsertDiscordUser(db, { id, username, avatar, role: targetRole });
      executedActions.push({
        action: 'ADD_OR_UPDATE_STAFF',
        message: `Role Discord ID ${id} ditetapkan sebagai ${targetRole === 'admin' ? 'Admin' : 'Member'}`,
      });
      continue;
    }

    if (operation.action === 'upsert_staff') {
      if (!requesterIsFounder) {
        throw new Error('Hanya Owner / Founder yang dapat menambah atau mengubah anggota Staff & Role Discord.');
      }
      const discordId = String(operation.discordId || '').trim();
      if (discordId && !/^\d{17,20}$/.test(discordId)) throw new Error('Discord ID harus berisi 17–20 digit.');
      if (!discordId && !String(operation.name || '').trim()) throw new Error('Sebutkan nama atau Discord ID untuk menambahkan staff.');
      const canonical = resolveCanonicalStaffRole(operation.role, operation.division);
      if (privilegedRoles.has(canonical.role) && !requesterIsFounder) {
        throw new Error('Hanya Founder yang dapat menambahkan role staff dengan akses Admin Panel.');
      }

      const [existingUser, existingDiscordUser] = discordId
        ? await Promise.all([
            db.prepare('SELECT username, global_name, avatar_url FROM registered_users WHERE discord_id = ? LIMIT 1').bind(discordId).first().catch(() => null),
            db.prepare('SELECT username, avatar FROM discord_users WHERE id = ? LIMIT 1').bind(discordId).first().catch(() => null),
          ])
        : [null, null];
      const explicitName = /^Staff_\d{4}$/i.test(String(operation.name || '').trim()) ? '' : String(operation.name || '').trim();
      operation.discordId = discordId;
      operation.avatar = String(operation.avatar || existingUser?.avatar_url || existingDiscordUser?.avatar || '').trim();
      operation.name = explicitName || existingUser?.global_name || existingUser?.username || existingDiscordUser?.username || (discordId ? `Staff_${discordId.slice(-4)}` : '');
      operation.division = canonical.division;
      operation.role = canonical.role;
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.staff = result.staff;
      changedSections.add('staff');
      staffToSync.push({
        discordId,
        division: canonical.division,
        role: canonical.role,
        hadExplicitName: Boolean(explicitName),
      });
      executedActions.push({
        action: 'ADD_OR_UPDATE_STAFF',
        message: `Discord ID ${discordId || '—'} ditetapkan sebagai ${canonical.role}${/^Staff_\d{4}$/i.test(operation.name) ? ` (nama sementara ${operation.name} — sebutkan nama tampilan jika ingin mengganti)` : ` (${operation.name})`}`,
      });
      continue;
    }

    if (operation.action === 'set_vehicle_promo') {
      updatedData = applyPatchOperations(updatedData, [operation]);
      needsFullSiteSave = true;
      const label = operation.vehicleName || operation.targetCategory || 'Katalog';
      const isFixed = operation.discountType === 'fixed' && Number(operation.discountAmount) > 0;
      const fixedAmt = Math.max(0, Math.round(Number(operation.discountAmount) || 0));
      const isClear = Boolean(operation.clearPromo) || (!isFixed && Number(operation.discountPercent) === 0);
      const isFlash = Boolean(operation.isFlashSale) && !isClear;
      if (isFlash && updatedData.globalSettings?.webhookPromo) {
        const endIso = Number(operation.durationHours) > 0
          ? new Date(Date.now() + Number(operation.durationHours) * 3600 * 1000).toISOString()
          : '';
        try {
          await sendFlashSaleWebhook(env, {
            target: label,
            discountPercent: isFixed ? fixedAmt : (Number(operation.discountPercent) || 20),
            flashSaleEndAt: endIso,
          }, updatedData.globalSettings);
        } catch {}
      }
      const promoDesc = isFixed ? `Hemat Rp ${fixedAmt.toLocaleString('id-ID')}` : `Diskon ${Number(operation.discountPercent) || 20}%`;
      executedActions.push({
        action: 'MANAGE_DISCOUNT_FLASHSALE',
        message: isClear
          ? `Promo & Flash Sale pada ${label} direset ke harga normal`
          : `${operation.isFlashSale ? '⚡ Flash Sale ' : ''}${promoDesc} diterapkan ke ${label}`,
      });
      continue;
    }

    if (operation.action === 'update_bug_report') {
      const targetRef = operation.id || operation.ticketCode;
      const ticket = await getBugReportByIdOrCode(db, targetRef);
      if (!ticket) throw new Error(`Tiket laporan bug "${targetRef}" tidak ditemukan.`);
      let handlerDiscordId = actorProfile?.discordId || adminUserId;
      let handlerName = actorProfile?.username || 'Admin';
      let handlerRole = actorProfile?.staffRole || 'Administrator';
      let handlerAvatar = actorProfile?.avatar || '';
      let handlerIsFounder = Boolean(actorProfile?.isFounder);
      const assignQuery = String(operation.assignTo || operation.handledByName || operation.handlerName || '').trim();
      if (assignQuery) {
        const staffList = Array.isArray(updatedData.staff) ? updatedData.staff : [];
        const matchedStaff = staffList.find(
          (s) =>
            (s.discordId && String(s.discordId) === assignQuery) ||
            String(s.name || '').toLowerCase() === assignQuery.toLowerCase() ||
            String(s.name || '').toLowerCase().includes(assignQuery.toLowerCase())
        );
        if (matchedStaff) {
          handlerDiscordId = String(matchedStaff.discordId || '');
          handlerName = String(matchedStaff.name || assignQuery);
          handlerRole = String(matchedStaff.role || 'Staff & Helper');
          handlerAvatar = String(matchedStaff.avatar || '');
          handlerIsFounder = /founder/i.test(handlerRole) || isFounderDiscordId(handlerDiscordId);
        } else {
          handlerName = assignQuery;
          handlerRole = 'Staff Pengelola';
          handlerDiscordId = '';
          handlerAvatar = '';
          handlerIsFounder = false;
        }
      }
      const updatedTicket = await updateBugReportStatus(db, ticket.id, {
        status: operation.status,
        priority: operation.priority,
        handledByDiscordId: handlerDiscordId,
        handledByName: handlerName,
        handledByRole: handlerRole,
        handledByAvatar: handlerAvatar,
        handledByIsFounder: handlerIsFounder,
        forceClaim: Boolean(assignQuery || operation.claim),
      });
      if (operation.replyMessage) {
        await addBugReportReply(db, {
          reportId: ticket.id,
          senderDiscordId: actorProfile?.discordId || adminUserId,
          senderName: actorProfile?.username || 'Admin',
          senderRole: actorProfile?.staffRole || 'Administrator',
          isStaff: true,
          isFounder: Boolean(actorProfile?.isFounder),
          message: String(operation.replyMessage),
        });
      }
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_BUG_REPORTS',
        message: `Tiket ${updatedTicket.ticket_code} (${updatedTicket.status}${updatedTicket.handled_by_name ? ` • Ditangani ${updatedTicket.handled_by_name}` : ''}) diperbarui`,
      });
      continue;
    }

    if (operation.action === 'bulk_update_bug_reports') {
      const nextStatus = normalizeBugReportStatus(operation.status || 'RESOLVED');
      const allTickets = await getBugReportsFromDb(db, { limit: 100 });
      const matching = allTickets.filter((t) => {
        if (operation.filterStatus) {
          if (t.status !== normalizeBugReportStatus(operation.filterStatus)) return false;
        } else if (t.status === 'RESOLVED' || t.status === 'REJECTED') {
          return false;
        }
        if (operation.filterCategory && !String(t.category || '').toLowerCase().includes(String(operation.filterCategory).toLowerCase())) {
          return false;
        }
        return true;
      });
      if (matching.length === 0) {
        throw new Error('Tidak ada tiket laporan bug yang cocok untuk diperbarui.');
      }
      for (const t of matching) {
        await updateBugReportStatus(db, t.id, {
          status: nextStatus,
          handledByDiscordId: actorProfile?.discordId || adminUserId,
          handledByName: actorProfile?.username || 'Admin',
          handledByRole: actorProfile?.staffRole || 'Administrator',
          handledByAvatar: actorProfile?.avatar || '',
          handledByIsFounder: Boolean(actorProfile?.isFounder),
        });
        if (operation.replyMessage) {
          await addBugReportReply(db, {
            reportId: t.id,
            senderDiscordId: actorProfile?.discordId || adminUserId,
            senderName: actorProfile?.username || 'Admin',
            senderRole: actorProfile?.staffRole || 'Administrator',
            isStaff: true,
            isFounder: Boolean(actorProfile?.isFounder),
            message: String(operation.replyMessage),
          });
        }
      }
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_BUG_REPORTS',
        message: `${matching.length} tiket laporan bug diperbarui massal menjadi ${nextStatus}`,
      });
      continue;
    }

    if (operation.action === 'reply_bug_report') {
      const targetRef = operation.id || operation.ticketCode;
      const ticket = await getBugReportByIdOrCode(db, targetRef);
      if (!ticket) throw new Error(`Tiket laporan bug "${targetRef}" tidak ditemukan.`);
      await addBugReportReply(db, {
        reportId: ticket.id,
        senderDiscordId: actorProfile?.discordId || adminUserId,
        senderName: actorProfile?.username || 'Admin',
        senderRole: actorProfile?.staffRole || 'Administrator',
        isStaff: true,
        isFounder: Boolean(actorProfile?.isFounder),
        message: String(operation.message || ''),
      });
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_BUG_REPORTS',
        message: `Balasan resmi dikirim ke tiket ${ticket.ticket_code}`,
      });
      continue;
    }

    if (operation.action === 'update_vehicle') {
      const vehicle = findUniqueNamedItem(updatedData.vehicles || [], operation.name, 'Kendaraan');
      const hasAnyField =
        operation.sold !== undefined ||
        operation.maxSlot !== undefined ||
        operation.price !== undefined ||
        operation.category !== undefined ||
        operation.description !== undefined ||
        operation.image !== undefined ||
        operation.isUnlimited === true;
      if (!hasAnyField) {
        throw new Error(`Sebutkan slot, harga, kategori, atau deskripsi yang ingin diubah untuk ${vehicle.name}.`);
      }
      if (operation.price !== undefined && (!Number.isFinite(Number(operation.price)) || Number(operation.price) < 0 || Number(operation.price) > 1_000_000_000)) {
        throw new Error('Harga kendaraan harus berupa angka antara Rp 0 dan Rp 1.000.000.000.');
      }
      const normalizedOperation = { ...operation, name: vehicle.name };
      const result = applyPatchOperations(updatedData, [normalizedOperation]);
      const updatedVehicle = result.vehicles.find((item) => item.name === vehicle.name);
      if (!updatedVehicle) throw new Error(`Gagal memperbarui data ${vehicle.name}.`);
      updatedData.vehicles = result.vehicles;
      changedSections.add('vehicles');
      executedActions.push({
        action: 'MANAGE_VEHICLES',
        message: `${vehicle.name}: ${isUnlimitedVehicleSlot(updatedVehicle) ? 'Unlimited Slot' : `${updatedVehicle.sold}/${updatedVehicle.maxSlot} Slot`}${Number(updatedVehicle.price) !== Number(vehicle.price) ? `, Rp ${Number(updatedVehicle.price).toLocaleString('id-ID')}` : ''}`,
      });
      continue;
    }

    if (operation.action === 'add_vehicle') {
      if (!String(operation.name || '').trim()) throw new Error('Nama kendaraan baru wajib diisi.');
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.vehicles = result.vehicles;
      changedSections.add('vehicles');
      executedActions.push({
        action: 'MANAGE_VEHICLES',
        message: `Kendaraan baru "${operation.name}" ditambahkan ke Katalog`,
      });
      continue;
    }

    if (operation.action === 'delete_vehicle') {
      const vehicle = findUniqueNamedItem(updatedData.vehicles || [], operation.name, 'Kendaraan');
      const result = applyPatchOperations(updatedData, [{ action: 'delete_vehicle', name: vehicle.name }]);
      updatedData.vehicles = result.vehicles;
      changedSections.add('vehicles');
      executedActions.push({
        action: 'MANAGE_VEHICLES',
        message: `Kendaraan "${vehicle.name}" dihapus dari Katalog`,
      });
      continue;
    }

    if (operation.action === 'reset_all_slots' || operation.action === 'set_all_vehicle_price') {
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.vehicles = result.vehicles;
      changedSections.add('vehicles');
      executedActions.push({
        action: 'MANAGE_VEHICLES',
        message: operation.action === 'reset_all_slots'
          ? 'Slot terjual seluruh kendaraan di-reset menjadi 0'
          : `Harga seluruh kendaraan diatur menjadi Rp ${Number(operation.price || 0).toLocaleString('id-ID')}`,
      });
      continue;
    }

    if (operation.action === 'update_faction') {
      const matched = matchFactionsFromText(operation.name || '', updatedData.factions || []);
      const faction = matched.length === 1
        ? matched[0]
        : findUniqueNamedItem(updatedData.factions || [], operation.name, 'Faction / bisnis');
      const result = applyPatchOperations(updatedData, [{ ...operation, name: faction.name }]);
      updatedData.factions = result.factions;
      changedSections.add('factions');
      executedActions.push({
        action: 'MANAGE_FACTIONS',
        message: `Data fraksi ${faction.name} diperbarui`,
      });
      continue;
    }

    if (operation.action === 'set_badside_status') {
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.badsideImport = result.badsideImport;
      changedSections.add('badsideImport');
      executedActions.push({
        action: 'MANAGE_FACTIONS',
        message: `Status Open Import Badside diubah menjadi ${result.badsideImport?.status}`,
      });
      continue;
    }

    if (operation.action === 'remove_staff') {
      if (!requesterIsFounder) {
        throw new Error('Hanya Owner / Founder yang dapat menghapus anggota Tim Pengelola.');
      }
      const did = String(operation.discordId || '').trim();
      const sname = String(operation.name || '').trim().toLowerCase();
      const targetStaff = (updatedData.staff || []).find(
        (s) => (did && String(s.discordId || '') === did) || (sname && String(s.name || '').toLowerCase().includes(sname))
      );
      if (!targetStaff) throw new Error('Anggota tim yang ingin dihapus tidak ditemukan.');
      if (privilegedRoles.has(targetStaff.role) && !requesterIsFounder) {
        throw new Error('Hanya Founder yang dapat menghapus staff dengan akses Admin Panel.');
      }
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.staff = result.staff;
      changedSections.add('staff');
      executedActions.push({
        action: 'MANAGE_STAFF',
        message: `Anggota tim ${targetStaff.name} (${targetStaff.role}) dihapus`,
      });
      continue;
    }

    if (operation.action === 'upsert_rule' || operation.action === 'delete_rule') {
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.rules = result.rules;
      changedSections.add('rules');
      executedActions.push({
        action: 'MANAGE_RULES_AND_FAQ',
        message: operation.action === 'delete_rule'
          ? `Peraturan "${operation.title}" dihapus`
          : `Peraturan "${operation.title}" disimpan`,
      });
      continue;
    }

    if (operation.action === 'upsert_faq' || operation.action === 'delete_faq') {
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.faq = result.faq;
      changedSections.add('faq');
      executedActions.push({
        action: 'MANAGE_RULES_AND_FAQ',
        message: operation.action === 'delete_faq'
          ? `FAQ "${operation.question}" dihapus`
          : `FAQ "${operation.question}" disimpan`,
      });
      continue;
    }

    if (operation.action === 'upsert_gallery' || operation.action === 'delete_gallery') {
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData.gallery = result.gallery;
      changedSections.add('gallery');
      executedActions.push({
        action: 'CONTENT_FAQ_RULES_UPDATE',
        message: operation.action === 'delete_gallery'
          ? `Foto Galeri "${operation.title || operation.id}" dihapus`
          : `Galeri Kota "${operation.title || 'Lokasi Kota'}" disimpan`,
      });
      continue;
    }

    if (operation.action === 'set_faction_status') {
      const targetRaw = String(operation.name || '').trim();
      const isAll = /^(all|semua)$/i.test(targetRaw);
      if (isAll) {
        const result = applyPatchOperations(updatedData, [operation]);
        updatedData.factions = result.factions;
        changedSections.add('factions');
        const nextStatus = operation.status === 'Tutup' ? 'Tutup' : 'Open Recruitment';
        executedActions.push({
          action: 'TOGGLE_FACTION_RECRUITMENT',
          message: `Rekrutmen seluruh 11 Faction & Bisnis: ${nextStatus}`,
        });
        continue;
      }
      const matched = matchFactionsFromText(targetRaw, updatedData.factions || []);
      const faction = matched.length === 1
        ? matched[0]
        : findUniqueNamedItem(updatedData.factions || [], targetRaw, 'Faction / bisnis');
      const result = applyPatchOperations(updatedData, [{ ...operation, name: faction.name }]);
      const updatedFaction = result.factions.find((item) => item.id === faction.id);
      if (!updatedFaction) {
        throw new Error(`Faction ${faction.name} tidak ditemukan.`);
      }
      updatedData.factions = result.factions;
      changedSections.add('factions');
      executedActions.push({
        action: 'TOGGLE_FACTION_RECRUITMENT',
        message: `Rekrutmen ${faction.name}: ${updatedFaction.status}`,
      });
      continue;
    }

    if (operation.action === 'set_popup_announcement' || operation.action === 'set_announcement') {
      const section = operation.action === 'set_popup_announcement' ? 'popupAnnouncement' : 'announcement';
      if (section === 'popupAnnouncement' && operation.active !== false &&
          !String(operation.title || updatedData.popupAnnouncement?.title || '').trim() &&
          !String(operation.message || updatedData.popupAnnouncement?.message || '').trim()) {
        throw new Error('Isi judul atau pesan popup wajib disebutkan sebelum mengaktifkan pengumuman.');
      }
      if (section === 'popupAnnouncement' && operation.ctaUrl) {
        const rawCta = String(operation.ctaUrl).trim();
        const isSafeInternal = /^#[A-Za-z0-9_-]+$/.test(rawCta) || /^\/(?!\/)\S+$/.test(rawCta);
        if (!isSafeInternal) {
          let ctaUrl;
          try {
            ctaUrl = new URL(rawCta);
          } catch {
            throw new Error('URL tombol pengumuman tidak valid.');
          }
          if (!['https:', 'http:'].includes(ctaUrl.protocol)) throw new Error('URL tombol pengumuman harus HTTP, HTTPS, atau #section.');
        }
      }
      const result = applyPatchOperations(updatedData, [operation]);
      updatedData[section] = result[section];
      changedSections.add(section);
      const title = section === 'popupAnnouncement' ? result[section]?.title : result[section]?.text;
      executedActions.push({
        action: 'UPDATE_ANNOUNCEMENT',
        message: `${result[section]?.active ? 'Pengumuman aktif' : 'Pengumuman dinonaktifkan'}${title ? `: ${title}` : ''}`,
      });
      continue;
    }

    if (operation.action === 'add_top_spender_donation' || operation.action === 'upsert_top_spender') {
      const discordId = String(operation.discord_id || operation.discordId || '').trim();
      if (discordId && !/^\d{17,20}$/.test(discordId)) throw new Error('Discord ID donatur harus berisi 17–20 digit.');
      const amount = Number(operation.amount ?? operation.total_donasi);
      const registered = !operation.nama_ic && !operation.name && discordId
        ? await db.prepare('SELECT username, global_name FROM registered_users WHERE discord_id = ? LIMIT 1').bind(discordId).first()
        : null;
      const name = String(operation.nama_ic || operation.name || registered?.global_name || registered?.username || '').trim();
      if ((!name && !discordId) || !Number.isFinite(amount) || amount <= 0) {
        throw new Error('Untuk Top Spender, sebutkan nama warga atau Discord ID dan nominal donasi lebih dari nol.');
      }
      const result = await accumulateTopSpenderDonation(db, {
        nama_ic: name,
        discord_id: discordId,
        discord_username: operation.discord_username || '',
        amount,
        mode: operation.action === 'upsert_top_spender' ? 'set' : 'add',
        periode: operation.periode === 'all_time' ? 'all_time' : 'monthly',
        auto_tier: true,
        sync_all_time: operation.action === 'add_top_spender_donation' && operation.periode !== 'all_time',
      });
      const savedName = name || `Discord ID ${discordId}`;
      executedActions.push({
        action: 'ADD_TOP_SPENDER',
        message: `${savedName}: ${operation.action === 'upsert_top_spender' ? 'total' : 'donasi'} Rp ${Number(result.total_donasi).toLocaleString('id-ID')} (${result.accumulated ? 'diperbarui' : 'ditambahkan'})`,
      });
      continue;
    }

    if (operation.action === 'add_ai_knowledge') {
      const topic = String(operation.topic || '').trim();
      const content = String(operation.content || '').trim();
      if (!topic || !content) throw new Error('Pengetahuan AI memerlukan topik dan isi.');
      const id = await saveKnowledgeEntry(db, {
        category: String(operation.category || 'admin_taught'),
        topic,
        content,
        source: `copilot:${adminUserId}`,
      });
      if (!id) throw new Error('Informasi tidak berhasil disimpan ke Memori AI D1.');
      mutatedExternalTable = true;
      executedActions.push({ action: 'MANAGE_KNOWLEDGE_BASE', message: `Pengetahuan "${topic}" disimpan ke Memori AI D1` });
      continue;
    }

    if (operation.action === 'delete_ai_knowledge') {
      const kid = Number(operation.id);
      if (!Number.isFinite(kid) || kid <= 0) throw new Error('ID Memori AI tidak valid.');
      await deleteKnowledgeById(db, kid);
      mutatedExternalTable = true;
      executedActions.push({ action: 'MANAGE_KNOWLEDGE_BASE', message: `Memori AI #${kid} dihapus dari D1` });
      continue;
    }

    if (operation.action === 'remove_top_spender' || operation.action === 'remove_example_top_spenders' || operation.action === 'clear_all_top_spenders') {
      if (operation.action === 'clear_all_top_spenders') {
        await db.prepare('DELETE FROM top_spenders').run();
        executedActions.push({ action: 'MANAGE_TOP_SPENDER', message: 'Seluruh daftar Top Spender dikosongkan' });
      } else if (operation.action === 'remove_example_top_spenders') {
        const seedNames = (getDefaultSiteData().topSpenders || []).map((s) => String(s.nama_ic || '').toLowerCase()).filter(Boolean);
        const { results } = await db.prepare('SELECT id, nama_ic, periode, discord_username FROM top_spenders').all();
        const deleteStmts = [];
        for (const r of results || []) {
          if (isSeedTopSpender(r) || seedNames.includes(String(r.nama_ic || '').toLowerCase())) {
            deleteStmts.push(db.prepare('DELETE FROM top_spenders WHERE id = ?').bind(r.id));
          }
        }
        const removed = deleteStmts.length;
        if (deleteStmts.length > 0) {
          if (typeof db.batch === 'function') {
            await db.batch(deleteStmts);
          } else {
            for (const st of deleteStmts) await st.run();
          }
        }
        executedActions.push({ action: 'MANAGE_TOP_SPENDER', message: `${removed} data contoh Top Spender dihapus` });
      } else {
        const namaIc = String(operation.nama_ic || operation.name || '').trim();
        if (!namaIc) throw new Error('Nama IC donatur yang akan dihapus wajib disebutkan.');
        if (operation.periode === 'monthly' || operation.periode === 'all_time') {
          await db.prepare('DELETE FROM top_spenders WHERE LOWER(nama_ic) = LOWER(?) AND periode = ?').bind(namaIc, operation.periode).run();
        } else {
          await db.prepare('DELETE FROM top_spenders WHERE LOWER(nama_ic) = LOWER(?)').bind(namaIc).run();
        }
        executedActions.push({ action: 'MANAGE_TOP_SPENDER', message: `${namaIc} dihapus dari Top Spender` });
      }
      mutatedExternalTable = true;
      continue;
    }

    if (operation.action === 'create_server_update') {
      const created = await createServerUpdate(db, {
        version: operation.version,
        title: operation.title,
        category: operation.category,
        highlights: operation.highlights,
        is_pinned: operation.is_pinned,
      });
      mutatedExternalTable = true;
      let discordNote = '';
      if (operation.postToDiscord !== false) {
        let dRes = { sent: false, error: 'Discord tidak dijalankan' };
        try {
          dRes = await sendServerUpdateToDiscord(env, created, updatedData?.globalSettings || {});
        } catch (dErr) {
          console.error('[ai-chat] sendServerUpdateToDiscord error:', dErr?.message || dErr);
          dRes = { sent: false, error: dErr?.message || 'Timeout / Discord error' };
        }
        discordNote = dRes.sent
          ? ` & diumumkan ke Discord #${dRes.channelId}`
          : ` (Catatan tersimpan; kirim Discord gagal: ${dRes.error || 'cek bot token'})`;
      }
      executedActions.push({
        action: 'CREATE_SERVER_UPDATE',
        message: `Changelog "${created.version} — ${created.title}" dipublikasikan ke #update${discordNote}`,
      });
      continue;
    }

    if (operation.action === 'upsert_voucher') {
      const savedVoucher = await upsertVoucher(db, operation);
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_VOUCHERS',
        message: `Kode Voucher ${savedVoucher.code} (${savedVoucher.discount_type === 'fixed' ? `Rp ${savedVoucher.discount_value.toLocaleString('id-ID')}` : `${savedVoucher.discount_value}%`}) disimpan ke D1`,
      });
      continue;
    }

    if (operation.action === 'delete_voucher') {
      await deleteVoucher(db, operation.id);
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_VOUCHERS',
        message: `Kode Voucher #${operation.id} dihapus dari D1`,
      });
      continue;
    }

    if (operation.action === 'upsert_event') {
      const savedEvent = await upsertCityEvent(db, operation, actorProfile?.username || 'Admin');
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_EVENTS',
        message: `Jadwal Event "${savedEvent.title}" (${savedEvent.category}) disimpan ke D1`,
      });
      continue;
    }

    if (operation.action === 'delete_event') {
      await deleteCityEvent(db, operation.id);
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_EVENTS',
        message: `Jadwal Event #${operation.id} dihapus dari D1`,
      });
      continue;
    }

    if (operation.action === 'update_server_update') {
      const updated = await updateServerUpdate(db, operation.id, {
        ...(operation.version !== undefined ? { version: operation.version } : {}),
        ...(operation.title !== undefined ? { title: operation.title } : {}),
        ...(operation.category !== undefined ? { category: operation.category } : {}),
        ...(operation.highlights !== undefined ? { highlights: operation.highlights } : {}),
        ...(operation.is_pinned !== undefined ? { is_pinned: operation.is_pinned } : {}),
      });
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_CHANGELOG',
        message: `Changelog #${updated.id} (${updated.version} — ${updated.title}) diperbarui`,
      });
      continue;
    }

    if (operation.action === 'delete_server_update') {
      await deleteServerUpdate(db, operation.id);
      mutatedExternalTable = true;
      executedActions.push({
        action: 'MANAGE_CHANGELOG',
        message: `Changelog #${operation.id} dihapus dari #update`,
      });
      continue;
    }
  }

  if (changedSections.has('staff')) {
    await enrichUpdatedStaffProfiles(updatedData, env);
    for (const item of staffToSync) {
      if (!item.discordId) continue;
      const staff = (updatedData.staff || []).find(
        (s) => String(s.discordId || '') === item.discordId && s.division === item.division
      );
      if (!staff) continue;
      const isTempName = /^Staff_\d{4}$/i.test(String(staff.name || ''));
      if (!isTempName || staff.avatar) {
        try {
          await upsertRegisteredUser(db, {
            discordId: item.discordId,
            username: staff.name,
            globalName: staff.name,
            avatarUrl: staff.avatar || '',
          });
        } catch {}
      }
      if (privilegedRoles.has(staff.role) && requesterIsFounder) {
        try {
          await upsertDiscordUser(db, {
            id: item.discordId,
            username: staff.name,
            avatar: staff.avatar || '',
            role: 'admin',
          });
        } catch {}
      }
      const action = executedActions.find((entry) => entry.action === 'ADD_OR_UPDATE_STAFF' && entry.message.includes(item.discordId));
      if (action && !isTempName) {
        action.message = `Discord ID ${item.discordId} ditetapkan sebagai ${staff.role} (${staff.name})`;
      }
    }
  }

  if (needsFullSiteSave || changedSections.size > 1) {
    await saveSiteDataToDb(db, updatedData);
  } else {
    for (const section of changedSections) {
      await saveCmsSectionToDb(db, section, updatedData[section]);
    }
    if (mutatedExternalTable && changedSections.size === 0) {
      await touchSiteConfigUpdatedAt(db);
    }
  }

  const persistedData = await getSiteDataFromDb(db);
  return {
    updatedData: persistedData || updatedData,
    executedActions,
    changes: computeDetailedChanges(siteData, persistedData || updatedData),
  };
}

function extractDraftAnnouncementFromHistory(historyMessages = []) {
  const lastAssistant = [...historyMessages].reverse().find((m) => m && m.role === 'assistant' && m.content);
  if (!lastAssistant) return null;
  let text = cleanDraftText(lastAssistant.content);
  text = text.replace(/^(?:tentu|siap|berikut|ini)[^\n]*?:\s*\n+/i, '').trim();
  if (!text) return null;

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let title = 'Pengumuman Penting LogHorizon City';
  let message = text;

  const explicitTitleIdx = lines.findIndex((l) => /^judul\s*:/i.test(l));
  if (explicitTitleIdx !== -1) {
    title = lines[explicitTitleIdx].replace(/^judul\s*:/i, '').trim() || title;
    const rest = lines.filter((_, idx) => idx !== explicitTitleIdx).map((l) => l.replace(/^(?:pesan|isi)\s*:/i, '').trim());
    if (rest.length > 0) message = rest.join('\n');
  } else if (lines.length >= 2 && lines[0].length <= 80) {
    title = lines[0].replace(/^["']|["']$/g, '').trim();
    message = lines.slice(1).join('\n').trim();
  }

  const badge = /badai|maintenance|konfigurasi|restart/i.test(text)
    ? 'MAINTENANCE'
    : /event|lomba|balap/i.test(text)
      ? 'EVENT KOTA'
      : /update|patch|fitur/i.test(text)
        ? 'UPDATE SERVER'
        : 'PENGUMUMAN PENTING';

  return { title, message, badge };
}

function parseSingleLocalAdminClause(message, siteData, env, historyMessages = []) {
  const q = String(message || '').trim();
  const lower = q.toLowerCase();

  const greetingReply = buildLocalGreetingReply(q, env);
  if (greetingReply) {
    return { reply: greetingReply, operations: [], conversationOnly: true };
  }

  // -2. PRIORITAS UTAMA (Smart Context Routing): Pengaturan Global (Link Discord, IP Server, Mode, Video Hero, Download Links)
  const discordUrlMatch = q.match(/https?:\/\/(?:discord\.gg|discord\.com\/invite)\/[^\s,;"'<>]+/i);
  const mentionsDiscordLink =
    /(?:link|url|tautan|invite|undangan|alamat)?\s*(?:join\s*)?(?:dc|discord)\b/i.test(lower) ||
    Boolean(discordUrlMatch && !/\b(?:streamer|stream|youtube|tiktok|twitch|kick|\d{17,20})\b/i.test(lower));
  if (mentionsDiscordLink && discordUrlMatch) {
    const newInvite = discordUrlMatch[0];
    return {
      reply: `Link Discord global di seluruh website akan diperbarui ke ${newInvite}.`,
      operations: [{ action: 'update_global_settings', discordInviteUrl: newInvite }],
    };
  }

  const ipChangeMatch = q.match(/(?:ip|alamat)\s*(?:server|kota)?\s*(?:ubah|ganti|set|jadi|ke|=|:)?\s*([a-z0-9.-]{4,60}(?::\d{2,5})?)/i);
  if (ipChangeMatch && /\d+\.\d+|\./.test(ipChangeMatch[1]) && !/\b(?:changelog|patch\s*notes?|catatan\s*pembaruan|update\s*kota)\b/i.test(lower)) {
    const portExtra = q.match(/\bport\s*(?:jadi|ke|=|:)?\s*(\d{2,5})\b/i);
    const parsedIp = parseServerIpPort(portExtra && !ipChangeMatch[1].includes(':') ? `${ipChangeMatch[1]}:${portExtra[1]}` : ipChangeMatch[1]);
    return {
      reply: `IP Server utama di Pengaturan Global akan diubah menjadi ${parsedIp.serverIp}.`,
      operations: [{ action: 'update_global_settings', serverIp: parsedIp.serverIp }],
    };
  }

  const modeChangeMatch = q.match(/(?:mode\s*server|gamemode)\s*(?:ubah|ganti|set|jadi|ke|=|:)?\s*["']?([^\n"']{2,40})["']?/i);
  if (modeChangeMatch && modeChangeMatch[1]) {
    const nextMode = modeChangeMatch[1].trim();
    return {
      reply: `Mode Server di Pengaturan Global akan diubah menjadi "${nextMode}".`,
      operations: [{ action: 'update_global_settings', serverMode: nextMode }],
    };
  }

  if (/\b(?:link|url)?\s*download\b/i.test(lower) && /https?:\/\/\S+/i.test(q)) {
    const url = q.match(/https?:\/\/[^\s,;"'<>]+/i)?.[0];
    if (url) {
      const op = { action: 'update_global_settings' };
      if (/android|launcher/i.test(lower)) op.androidLauncherUrl = url;
      else if (/voice/i.test(lower)) op.voicePluginUrl = url;
      else op.pcClientUrl = url;
      return { reply: `Link download global diperbarui ke ${url}.`, operations: [op] };
    }
  }

  if (/\b(?:video\s*hero|hero\s*video)\b/i.test(lower)) {
    const url = q.match(/https?:\/\/[^\s,;"'<>]+|\.\/assets\/\S+/i)?.[0];
    const off = /\b(?:nonaktif|matikan|off)\b/i.test(lower);
    const on = /\b(?:aktif|nyalakan|on)\b/i.test(lower);
    if (url || off || on) {
      return {
        reply: `Pengaturan Video Hero global diperbarui.`,
        operations: [{
          action: 'update_global_settings',
          ...(off ? { heroVideoActive: false } : on ? { heroVideoActive: true } : {}),
          ...(url ? { heroVideoUrl: url } : {}),
        }],
      };
    }
  }

  const isSpenderDelete = /\b(?:hapus|bersihkan|clear|delete|remove)\b/i.test(lower);
  const mentionsSpenders = /\b(?:top\s*)?spenders?\b|\bhall\s*of\s*fame\b/i.test(lower);
  if (isSpenderDelete && mentionsSpenders) {
    const asksForExamples = /\b(?:contoh|dummy|sample|seed)\b|sebagai contoh/i.test(lower);
    if (asksForExamples) {
      const currentSpenders = Array.isArray(siteData.topSpenders) ? siteData.topSpenders : [];
      const exampleCount = currentSpenders.filter(isSeedTopSpender).length;
      return {
        reply: `${exampleCount} data contoh/seed Top Spender dihapus dari daftar.`,
        operations: [{ action: 'remove_example_top_spenders' }],
      };
    }

    if (/\b(?:semua|seluruh|all)\b/i.test(lower)) {
      const currentCount = Array.isArray(siteData.topSpenders) ? siteData.topSpenders.length : 0;
      return {
        reply: `Semua Top Spender dihapus dari daftar (${currentCount} data).`,
        operations: [{ action: 'clear_all_top_spenders' }],
      };
    }
  }

  // -1. Manajemen Top Spender / Hall of Fame Donatur
  if (/(top\s*spender|hall\s*of\s*fame|donatur|donasi)/.test(lower)) {
    const atMatch = q.match(/@([A-Za-z0-9_.-]+)/);
    const discordHandle = atMatch ? atMatch[1].trim() : '';
    const spenderDiscordId = (q.match(/(?<!\d)\d{17,20}(?!\d)/) || [])[0] || '';
    const regUsers = Array.isArray(siteData.registeredUsers) ? siteData.registeredUsers : [];
    const disUsers = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
    const matchedReg = discordHandle
      ? regUsers.find((u) => String(u.username || '').toLowerCase() === discordHandle.toLowerCase() || String(u.global_name || '').toLowerCase() === discordHandle.toLowerCase())
      : spenderDiscordId
        ? regUsers.find((u) => String(u.discord_id || '') === spenderDiscordId)
        : null;
    const matchedDis = !matchedReg && (discordHandle || spenderDiscordId)
      ? disUsers.find((u) => (discordHandle && String(u.username || '').toLowerCase() === discordHandle.toLowerCase()) || (spenderDiscordId && String(u.id || '') === spenderDiscordId))
      : null;

    const icMatch =
      q.match(/(?:karakter|nama(?:\s+ic)?|untuk|set|hapus)\s+([A-Za-z0-9]+_[A-Za-z0-9_]+)/i) ||
      q.match(/\b([A-Z][A-Za-z0-9]+_[A-Z][A-Za-z0-9_]+)\b/) ||
      q.match(/(?:donatur|top\s*spender|atas\s*nama|untuk)\s+(?!sebesar\b|nominal\b|rp\b|bulan\b|all\b|sepanjang\b|badge\b)([A-Za-z][A-Za-z0-9_.-]{1,31}(?:\s+[A-Za-z][A-Za-z0-9_.-]{1,20})?)(?=\s+(?:sebesar|nominal|rp\.?|\d|bulan|all|sepanjang|badge|di\b)|$)/i);
    const existingSpender = discordHandle
      ? (siteData.topSpenders || []).find((s) => String(s.discord_username || '').replace(/^@/, '').toLowerCase() === discordHandle.toLowerCase())
      : spenderDiscordId
        ? (siteData.topSpenders || []).find((s) => String(s.discord_id || '') === spenderDiscordId)
        : null;
    const namaIc = icMatch
      ? icMatch[1].trim()
      : existingSpender?.nama_ic || matchedReg?.global_name || matchedReg?.username || matchedDis?.username || (discordHandle || null);
    const discordId = spenderDiscordId || matchedReg?.discord_id || matchedDis?.id || existingSpender?.discord_id || '';
    const avatar = matchedReg?.avatar_url || matchedDis?.avatar || existingSpender?.avatar || '';
    const periode = /(all[\s_-]?time|sepanjang\s*masa|selamanya)/i.test(lower) ? 'all_time' : 'monthly';
    const badgeMatch = q.match(/(?:badge|gelar|title)(?:\s+nya)?\s+["']?([^"'\n,]+?)["']?(?:\s+(?:di|pada|untuk|periode|$)|$)/i);
    const badgeTitle = badgeMatch ? badgeMatch[1].trim() : undefined;
    const isAnon = /(anonim|anonymous|samarkan|sembunyikan)/i.test(lower) ? true : undefined;

    if (namaIc && /(hapus|delete|remove|keluarkan)/i.test(lower)) {
      return {
        reply: `${namaIc} dihapus dari daftar Top Spender (${periode === 'all_time' ? 'All-Time' : 'Bulan Ini'}).`,
        operations: [{ action: 'remove_top_spender', nama_ic: namaIc, periode }],
      };
    }

    if (namaIc && /(nomor\s*1|peringkat\s*1|rank\s*1|#1|teratas|juara\s*1)/i.test(lower)) {
      return {
        reply: `${namaIc} ditetapkan sebagai Top Spender #1 (${periode === 'all_time' ? 'All-Time' : 'Bulan Ini'})${badgeTitle ? ` dengan badge "${badgeTitle}"` : ''}.`,
        operations: [
          {
            action: 'set_top_spender_rank',
            nama_ic: namaIc,
            ...(discordHandle ? { discord_username: discordHandle } : {}),
            ...(discordId ? { discord_id: discordId } : {}),
            ...(avatar ? { avatar } : {}),
            periode,
            ...(badgeTitle ? { badge_title: badgeTitle } : {}),
            ...(isAnon !== undefined ? { is_anonymous: isAnon } : {}),
          },
        ],
      };
    }

    const lowerNoIds = lower.replace(/(?<!\d)\d{17,20}(?!\d)/g, ' ');
    const amountMatch = lowerNoIds.match(/(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta)\b)?)/i);
    const parsedAmount = amountMatch ? parseRupiahAmount(amountMatch[1]) : null;
    if ((namaIc || discordId) && parsedAmount !== null && parsedAmount > 0) {
      const isAdd = /(tambah|tambahkan|add|\+)/i.test(lower);
      const displayTarget = namaIc || `Discord ID ${discordId}`;
      return {
        reply: isAdd
          ? `Donasi sebesar Rp ${parsedAmount.toLocaleString('id-ID')} ditambahkan & diakumulasikan untuk ${displayTarget}${discordHandle ? ` (@${discordHandle})` : ''} di Top Spender (${periode === 'all_time' ? 'All-Time' : 'Bulan Ini & All-Time'}).`
          : `Total donasi ${displayTarget} di Top Spender (${periode === 'all_time' ? 'All-Time' : 'Bulan Ini'}) diatur menjadi Rp ${parsedAmount.toLocaleString('id-ID')}.`,
        operations: [
          {
            action: isAdd ? 'add_top_spender_donation' : 'upsert_top_spender',
            ...(namaIc ? { nama_ic: namaIc } : {}),
            ...(discordHandle ? { discord_username: discordHandle } : {}),
            ...(discordId ? { discord_id: discordId } : {}),
            ...(avatar ? { avatar } : {}),
            amount: parsedAmount,
            total_donasi: parsedAmount,
            periode,
            ...(badgeTitle ? { badge_title: badgeTitle } : {}),
            ...(isAnon !== undefined ? { is_anonymous: isAnon } : {}),
          },
        ],
      };
    }
  }

  // 0. Manajemen Staff & Role Discord (mendukung 1 atau banyak Discord ID sekaligus, dan 1 orang bisa memegang beberapa role/divisi)
  const allDiscordIds = q.match(/(?<!\d)\d{17,20}(?!\d)/g) || [];
  if (allDiscordIds.length > 0 && /(admin|member|role|staff|helper|moderator|developer|dev|head|lead|founder|owner|streamer|creator|konten|isi|hapus)/.test(lower)) {
    const users = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
    const regUsers = Array.isArray(siteData.registeredUsers) ? siteData.registeredUsers : [];
    const staffList = Array.isArray(siteData.staff) ? siteData.staff : [];
    const clauses = allDiscordIds.length > 1
      ? q.split(/[,;\n]+/).map((s) => s.trim()).filter((s) => /(?<!\d)\d{17,20}(?!\d)/.test(s))
      : [q];

    const ops = [];
    const notes = [];

    for (const clause of clauses) {
      const clauseIds = clause.match(/(?<!\d)\d{17,20}(?!\d)/g) || [];
      const clauseLower = clause.toLowerCase();
      const streamUrlMatch = clause.match(/https?:\/\/[^\s,;"'<>]+/i);
      const streamUrl = streamUrlMatch ? streamUrlMatch[0] : '';
      for (const uid of clauseIds) {
        if (/\b(?:hapus|delete|remove|pecat|keluarkan|cabut)\b/i.test(clauseLower)) {
          ops.push({ action: 'remove_staff', discordId: uid });
          notes.push(`Staff Discord ID ${uid} akan dihapus dari Tim Pengelola`);
          continue;
        }
        const matchedUser = users.find((u) => String(u.id) === uid);
        const matchedReg = regUsers.find((u) => String(u.discord_id) === uid);
        const matchedStaff = staffList.find((s) => String(s.discordId || '') === uid);
        const nameMatch = clause.match(/(?:nama(?:nya)?|name)\s+([A-Za-z0-9_.-]+)/i);
        const explicitOrKnownName =
          (nameMatch && nameMatch[1]) ||
          (matchedStaff && matchedStaff.name) ||
          (matchedReg && (matchedReg.global_name || matchedReg.username)) ||
          (matchedUser && matchedUser.username) ||
          '';
        const displayName = explicitOrKnownName || `Staff_${uid.slice(-4)}`;

        const wantsAdmin = /(jadiin|jadikan|jadi|angkat|promosi|set|ubah.*ke|role).*admin|admin\s+juga|head\s+admin|lead\s+developer|head\s+staff|founder|owner/.test(clauseLower);
        const wantsMember = /(turunkan|jadi|jadikan|set).*member/.test(clauseLower);

        if (wantsAdmin) {
          ops.push({ action: 'set_discord_role', id: uid, role: 'admin', ...(explicitOrKnownName ? { username: explicitOrKnownName } : {}) });
          notes.push(`Role Discord ID ${uid} dijadikan Admin`);
        } else if (wantsMember) {
          ops.push({ action: 'set_discord_role', id: uid, role: 'member', ...(explicitOrKnownName ? { username: explicitOrKnownName } : {}) });
          notes.push(`Role Discord ID ${uid} dijadikan Member`);
        }

        const hasNonFounderRole = /(staff|helper|moderator|developer|dev|head|lead|manajemen|admin|streamer|creator|konten)/.test(clauseLower);
        if (hasNonFounderRole) {
          const isNonHead = /(bukan\s+head|non[\s-]?head|not\s+head|biasa)/.test(clauseLower);
          let division = 'Staff & Helper';
          let role = 'Staff & Helper';
          let color = 'emerald';

          if (/(streamer|creator|konten)/.test(clauseLower)) {
            division = 'Official Streamer';
            role = 'Official Streamer';
            color = 'rose';
          } else if (!isNonHead && /(head\s+staff|head\s+helper)/.test(clauseLower)) {
            division = 'Staff & Helper';
            role = 'Head Staff & Helper';
            color = 'emerald';
          } else if (!isNonHead && /head\s+admin/.test(clauseLower)) {
            division = 'Admin';
            role = 'Head Admin';
            color = 'purple';
          } else if (/(lead\s+dev|head\s+dev|developer|dev)/.test(clauseLower)) {
            division = 'Developer';
            role = isNonHead ? 'Developer' : 'Lead Developer';
            color = 'sky';
          } else if (/(staff|helper|moderator)/.test(clauseLower)) {
            division = 'Staff & Helper';
            role = 'Staff & Helper';
            color = 'emerald';
          } else if (/admin/.test(clauseLower)) {
            division = 'Admin';
            role = isNonHead ? 'Admin' : 'Head Admin';
            color = 'purple';
          }

          ops.push({
            action: 'upsert_staff',
            discordId: uid,
            ...(explicitOrKnownName ? { name: explicitOrKnownName } : {}),
            division,
            role,
            color,
            isAdmin: wantsAdmin,
            ...(streamUrl && division === 'Official Streamer' ? { streamUrl } : {}),
          });
          notes.push(`${displayName} (${uid}) → ${division} - ${role}${streamUrl && division === 'Official Streamer' ? ` (${streamUrl})` : ''}`);
        }

        if (/(founder|owner)/.test(clauseLower)) {
          ops.push({
            action: 'upsert_staff',
            discordId: uid,
            ...(explicitOrKnownName ? { name: explicitOrKnownName } : {}),
            division: 'Founder',
            role: 'Founder',
            color: 'amber',
            isAdmin: true,
          });
          notes.push(`${displayName} (${uid}) → Founder`);
        }
      }
    }

    if (ops.length > 0) {
      return {
        reply: notes.join(' | ') + '.',
        operations: ops,
      };
    }
  }

  // 0b. Catatan Pembaruan Kota (Server Changelog — Buat, Edit, Pin, Hapus)
  if (
    /\b(?:changelog|patch\s*notes?|catatan\s*pembaruan|update\s*kota|riwayat\s*update)\b/i.test(lower) &&
    !/^(?:apa|lihat|cek|daftar|tampilkan|berapa)\b/i.test(lower)
  ) {
    const existingList = Array.isArray(siteData.serverUpdates) ? siteData.serverUpdates : [];
    const idMatch = q.match(/#(\d+)\b/);
    const verMatch = q.match(/\b(v\d+(?:\.\d+){1,3})\b/i) || q.match(/\bversi\s+["']?([^\s,;:"']{2,40})["']?/i);
    const extractedVersion = verMatch ? verMatch[1].trim() : '';

    if (/\b(?:hapus|delete|remove)\b/i.test(lower)) {
      const delTarget = idMatch
        ? existingList.find((u) => Number(u.id) === Number(idMatch[1]))
        : extractedVersion
          ? existingList.find((u) => String(u.version || '').toLowerCase().includes(extractedVersion.toLowerCase()))
          : null;
      if (delTarget) {
        return {
          reply: `Changelog #${delTarget.id} (${delTarget.version} — ${delTarget.title}) akan dihapus dari #update.`,
          operations: [{ action: 'delete_server_update', id: delTarget.id }],
        };
      }
    }

    const matchedExisting = idMatch
      ? existingList.find((u) => Number(u.id) === Number(idMatch[1]))
      : (extractedVersion && /\b(?:edit|ubah|revisi|update|pin|sematkan|lepas\s*pin|unpin)\b/i.test(lower))
        ? existingList.find((u) => String(u.version || '').toLowerCase().includes(extractedVersion.toLowerCase()))
        : null;

    const wantsUnpin = /\b(?:jangan\s*pin|lepas\s*pin|unpin)\b/i.test(lower);
    const wantsPin = !wantsUnpin && /\b(?:pin|sematkan|paling\s*atas)\b/i.test(lower);

    const explicitCat = q.match(/(?:kategori(?:nya)?|category)\s*[:=]?\s*["']?([^,\n"']{3,40})["']?/i);
    let category = 'Server & Gameplay';
    if (explicitCat && explicitCat[1]) {
      category = normalizeServerUpdateCategory(explicitCat[1]);
    } else if (/\b(?:event|acara|lomba|turnamen|kompetisi)\b/i.test(lower)) {
      category = 'Event Kota';
    } else if (/\b(?:website|portal|web|navbar|tampilan|halaman|settings|admin)\b/i.test(lower)) {
      category = 'Website & Portal';
    } else if (/\b(?:bug|crash|error|glitch|perbaikan)\b/i.test(lower) && !/\b(?:job|gaji|truck|trucker|mekanik|fitur|gameplay|server|map|kendaraan)\b/i.test(lower)) {
      category = 'Perbaikan Bug';
    }

    const explicitTitle = q.match(/(?:judul(?:nya)?|title)\s*[:=]?\s*["']?([^\n"']{3,140})["']?(?=\s+(?:poin|isi|kategori|$)|$)/i);
    const topicMatch = q.match(/(?:soal|tentang|mengenai|berisi|:)\s+(.+)$/i);
    let bodyText = topicMatch ? topicMatch[1] : q
      .replace(/^(?:tolong\s+)?(?:bikin(?:kan)?|buat(?:kan)?|tulis(?:kan)?|tambah(?:kan)?|posting|rilis|create)\s+/i, '')
      .replace(/\b(?:changelog|patch\s*notes?|catatan\s*pembaruan|update\s*kota)\b/gi, '')
      .replace(/\bversi\s+[^\s,;]+/gi, '')
      .replace(/\bv\d+(?:\.\d+){1,3}\b/gi, '')
      .trim();
    bodyText = bodyText
      .replace(/\b(?:dan\s+)?(?:pin|sematkan)(?:\s+di\s+paling\s*atas)?\b/gi, '')
      .replace(/^[,.\s:-]+|[,.\s:-]+$/g, '')
      .trim();

    const toSentence = (s) => {
      const clean = String(s || '').trim().replace(/^[,.\s:-]+|[,.\s:-]+$/g, '');
      if (!clean) return '';
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    };

    const rawPoints = bodyText
      ? bodyText.split(/\r?\n|;|•|\s+(?:dan|serta|,)\s+/i).map(toSentence).filter((p) => p.length >= 3)
      : [];
    const highlights = normalizeServerUpdateHighlights(rawPoints.length > 0 ? rawPoints : [bodyText || 'Pembaruan sistem dan kenyamanan warga kota']);

    let defaultDateVersion = 'Update Terbaru';
    try {
      const fmtDate = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
      defaultDateVersion = `Update ${fmtDate}`;
    } catch {}

    const version = extractedVersion || matchedExisting?.version || defaultDateVersion;
    const title = explicitTitle
      ? toSentence(explicitTitle[1])
      : toSentence(bodyText.split(/\r?\n|;/)[0].slice(0, 110)) || `Pembaruan ${version}`;

    if (matchedExisting) {
      const op = {
        action: 'update_server_update',
        id: matchedExisting.id,
        ...(extractedVersion ? { version: extractedVersion } : {}),
        ...(explicitTitle ? { title } : {}),
        ...(explicitCat ? { category } : {}),
        ...(rawPoints.length > 0 && topicMatch ? { highlights } : {}),
        ...(wantsPin ? { is_pinned: true } : wantsUnpin ? { is_pinned: false } : {}),
      };
      return {
        reply: `Draf pembaruan untuk Changelog #${matchedExisting.id} (${matchedExisting.version}) siap ditinjau.`,
        operations: [op],
      };
    }

    const skipDiscord = /\b(?:jangan|tidak|tanpa)\s+(?:kirim|post|announce|siarkan)\s+(?:ke\s+)?(?:discord|dc)\b/i.test(lower);
    return {
      reply: `Draf Catatan Pembaruan Kota (${version}) siap ditinjau sebelum dipublikasikan ke halaman utama${skipDiscord ? '' : ' & Discord'}.`,
      operations: [
        {
          action: 'create_server_update',
          version,
          title,
          category,
          highlights,
          is_pinned: wantsPin,
          postToDiscord: !skipDiscord,
        },
      ],
    };
  }

  // 0c. Peraturan, Kamus RP & FAQ
  if (/\b(?:faq|pertanyaan\s*umum)\b/i.test(lower) && /\b(?:tambah(?:kan)?|buat|bikin|ubah|edit|hapus|delete)\b/i.test(lower)) {
    const qMatch = q.match(/(?:pertanyaan|tanya|q)\s*[:=]\s*["']?([^;\n"']+)["']?\s*(?:,|;|\n|\s+jawaban|\s+jawab|\s+a\s*[:=])\s*(?:jawaban|jawab|a)?\s*[:=]?\s*["']?(.+?)["']?$/i);
    if (qMatch && qMatch[1] && qMatch[2]) {
      return {
        reply: `FAQ baru "${qMatch[1].trim()}" disiapkan untuk halaman utama.`,
        operations: [{ action: 'upsert_faq', question: qMatch[1].trim(), answer: qMatch[2].trim() }],
      };
    }
  }

  // 1. Mass update semua harga kendaraan ("buat semua kendaraan jadi 70k", "semua mobil 70 ribu", "harga kendaraan jadi 50000 semua")
  if (
    !/\b(?:flash\s*sale|diskon|discount|promo|potongan?\s*harga|kurangi\s*harga|potong)\b/i.test(lower) &&
    /(semua|all|seluruh)/.test(lower) &&
    /(kendaraan|mobil|vehicle|motor)/.test(lower)
  ) {
    const amountMatch = lower.match(/(?:jadi|menjadi|ke|=|rp\.?|mobil|kendaraan)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
    const fallbackMatch = lower.match(/(\d+(?:[.,]\d+)*\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i);
    const rawNum = amountMatch ? amountMatch[1] : fallbackMatch ? fallbackMatch[1] : null;
    const price = rawNum ? parseRupiahAmount(rawNum) : null;
    if (price !== null && price >= 0 && Array.isArray(siteData.vehicles)) {
      return {
        reply: `Semua harga (${siteData.vehicles.length} kendaraan) diubah menjadi Rp ${price.toLocaleString('id-ID')}.`,
        operations: [{ action: 'set_all_vehicle_price', price }],
      };
    }
  }

  // 2. Reset semua slot terjual kendaraan
  if (/(reset|nolkan|kosongkan).*(semua\s+)?slot/.test(lower) || /semua\s+slot.*(reset|0|nol)/.test(lower)) {
    return {
      reply: `Slot terjual untuk seluruh kendaraan di-reset menjadi 0.`,
      operations: [{ action: 'reset_all_slots' }],
    };
  }

  // 3. Buka / Tutup semua faction
  if (/(buka|open|tutup|close)/.test(lower) && /(semua|all|seluruh).*(faction|instansi)|(faction|instansi).*(semua|all)/.test(lower)) {
    const isClose = /(tutup|close)/.test(lower);
    const nextStatus = isClose ? 'Tutup' : 'Open Recruitment';
    return {
      reply: `Status seluruh instansi/faction diubah menjadi "${nextStatus}".`,
      operations: [{ action: 'set_faction_status', name: 'ALL', status: nextStatus }],
    };
  }

  // 4. Buka / Tutup Import Badside
  if (/badside|import/.test(lower) && /(buka|open|tutup|close)/.test(lower)) {
    const isClose = /(tutup|close)/.test(lower);
    const nextStatus = isClose ? 'Tutup' : 'Open Import';
    return {
      reply: `Status Open Import Family & Badside diubah menjadi "${nextStatus}".`,
      operations: [{ action: 'set_badside_status', status: nextStatus }],
    };
  }

  // 5. Buka / Tutup faction spesifik (cth: "tutup polisi", "buka paramedis", "tutup uber")
  if (/(buka|open|tutup|close)/.test(lower) && Array.isArray(siteData.factions) && !/kendaraan|mobil|motor|slot|harga/.test(lower)) {
    const matchedList = matchFactionsFromText(lower, siteData.factions);
    if (matchedList.length === 1) {
      const matchedFaction = matchedList[0];
      const isClose = /(tutup|close)/.test(lower);
      const nextStatus = isClose ? 'Tutup' : 'Open Recruitment';
      return {
        reply: `Rekrutmen ${matchedFaction.name} diubah menjadi "${nextStatus}".`,
        operations: [{ action: 'set_faction_status', name: matchedFaction.name, status: nextStatus }],
      };
    }
  }

  // 6. Ubah pengumuman / banner announcement / popup announcement
  // 6. Ubah pengumuman / banner announcement / popup announcement
  if (/(?:kirim|pasang|masukkan|jadikan|terapkan|publish).*(?:pengumuman|popup|announcement)/i.test(lower) && !/(?:judul|pesan|isi)\s+/i.test(lower)) {
    const draft = extractDraftAnnouncementFromHistory(historyMessages);
    if (draft) {
      return {
        reply: `Draf pengumuman dari percakapan sebelumnya siap dipublikasikan ke Popup Announcement: "${draft.title}".`,
        operations: [
          {
            action: 'set_popup_announcement',
            active: true,
            badge: draft.badge,
            title: draft.title,
            message: draft.message,
            republish: true,
          },
        ],
      };
    }
  }

  if (/(popup|modal)/.test(lower) && /(pengumuman|announcement|info|server|event|maintenance)/.test(lower)) {
    if (/(nonaktif|matikan|sembunyikan|tutup)/.test(lower)) {
      return {
        reply: 'Popup Announcement layar utama dinonaktifkan.',
        operations: [{ action: 'set_popup_announcement', active: false }],
      };
    }
    const titleMatch = q.match(/judul(?:nya)?\s+["']?(.+?)["']?(?=\s+(?:pesan|isi|teks|badge|kategori|link|tombol)|$)/i);
    const msgMatch = q.match(/(?:pesan|isi|teks)(?:nya)?\s+["']?(.+?)["']?$/i);
    const fallbackText = q.match(/(?:jadi|menjadi|tentang)\s+["']?(.+?)["']?$/i);
    const badge = /event/i.test(lower)
      ? 'EVENT KOTA'
      : /maintenance/i.test(lower)
        ? 'MAINTENANCE'
        : /update/i.test(lower)
          ? 'UPDATE SERVER'
          : 'PENGUMUMAN PENTING';
    const title = titleMatch ? titleMatch[1].trim() : 'Pengumuman LogHorizon City';
    const message = msgMatch ? msgMatch[1].trim() : fallbackText ? fallbackText[1].trim() : '';
    if (title || message) {
      return {
        reply: `Popup Announcement diaktifkan & dipublikasikan ulang: "${title}"${message ? ` — ${message}` : ''}.`,
        operations: [{ action: 'set_popup_announcement', active: true, badge, title, message, republish: true }],
      };
    }
  }

  if (/(pengumuman|banner|announcement)/.test(lower)) {
    if (/(nonaktif|matikan|sembunyikan)/.test(lower)) {
      return {
        reply: 'Banner pengumuman dinonaktifkan.',
        operations: [{ action: 'set_announcement', active: false }],
      };
    }
    const textMatch = q.match(/(?:jadi|menjadi|teks(?:\s*nya)?)\s+["']?(.+?)["']?$/i);
    if (textMatch && textMatch[1]) {
      return {
        reply: `Banner pengumuman diaktifkan: "${textMatch[1].trim()}".`,
        operations: [{ action: 'set_announcement', active: true, text: textMatch[1].trim() }],
      };
    }
  }

  // 7. Ubah harga atau slot kendaraan spesifik (cth: "infernus slot 2", "ubah slot bullet jadi 2", "ubah harga bullet jadi 200rb")
  if (
    !/\b(?:flash\s*sale|diskon|discount|promo|potongan?\s*harga|kurangi\s*harga|potong)\b/i.test(lower) &&
    Array.isArray(siteData.vehicles)
  ) {
    const matchedVeh = siteData.vehicles.find((v) => {
      const vname = String(v.name || '').toLowerCase();
      return vname.length >= 3 && lower.includes(vname);
    });
    if (matchedVeh) {
      const op = { action: 'update_vehicle', name: matchedVeh.name };
      const notes = [];

      const maxSlotMatch = lower.match(/(?:max\s*slot|slot\s*(?:maks(?:imal)?|tersedia))(?:\s+[a-z0-9-]+){0,4}?\s*(?:jadi|menjadi|ke|=|:)?\s*(\d+|unlimited|unlim|bebas)/i);
      const soldSlotMatch = !maxSlotMatch
        ? lower.match(/(?:slot(?:\s+terjual)?|sold)(?:\s+[a-z0-9-]+){0,4}?\s*(?:jadi|menjadi|ke|=|:)?\s*(\d+)(?:\s*\/\s*(\d+))?/i)
        : null;

      if (maxSlotMatch) {
        if (/unlimited|unlim|bebas/i.test(maxSlotMatch[1])) {
          op.maxSlot = -1;
          op.isUnlimited = true;
          notes.push('Unlimited Slot');
        } else {
          op.maxSlot = Math.max(1, Number(maxSlotMatch[1]) || 1);
          notes.push(`max slot ${op.maxSlot}`);
        }
      } else if (soldSlotMatch) {
        op.sold = Math.max(0, Number(soldSlotMatch[1]) || 0);
        if (soldSlotMatch[2]) op.maxSlot = Math.max(1, Number(soldSlotMatch[2]) || 1);
        notes.push(`slot ${op.sold}/${op.maxSlot ?? (isUnlimitedVehicleSlot(matchedVeh) ? 'Unlim' : matchedVeh.maxSlot)}`);
      }

      const priceMatch = lower.match(/(?:harga(?:\s+[a-z0-9-]+){0,3}?\s*(?:jadi|menjadi|ke|=|:)?|rp\.?)\s*(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta)\b)?)/i);
      const shortPriceMatch = !priceMatch && !maxSlotMatch && !soldSlotMatch
        ? lower.match(/(\d+(?:[.,]\d+)*\s*(?:rb|ribu|k|jt|juta)\b|\d{4,})/i)
        : null;
      const rawPrice = priceMatch ? priceMatch[1] : shortPriceMatch ? shortPriceMatch[1] : null;
      if (rawPrice) {
        const nextPrice = parseRupiahAmount(rawPrice);
        if (nextPrice !== null && nextPrice >= 0) {
          op.price = nextPrice;
          notes.push(`harga Rp ${nextPrice.toLocaleString('id-ID')}`);
        }
      }

      if (notes.length > 0) {
        return {
          reply: `${matchedVeh.name} diperbarui: ${notes.join(', ')}.`,
          operations: [op],
        };
      }
    }
  }

  // 8. Tambah / Hapus Kendaraan Kustom (e.g. "tambah kendaraan baru Lamborghini Aventador harga 500000 kategori Supercar slot 2")
  if (/(?:tambah(?:kan)?|add|buat(?:kan)?|bikin)\s+kendaraan\b/i.test(lower)) {
    let rawVeh = q
      .replace(/^(?:tolong\s+)?(?:tambah(?:kan)?|add|buat(?:kan)?|bikin)\s+kendaraan(?:\s+baru)?\s*/i, '')
      .trim();
    const priceMatch = rawVeh.match(/\bharga\s+(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta)\b)?)/i);
    const catMatch = rawVeh.match(/\bkategori\s+([A-Za-z0-9 &/-]+?)(?=\s+(?:harga|slot|max|deskripsi|gambar|$)|$)/i);
    const slotMatch = rawVeh.match(/\b(?:max\s*slot|slot)\s+(\d+|unlimited|unlim|bebas)/i);
    const descMatch = rawVeh.match(/\b(?:deskripsi|keterangan|specs?)\s+(.+)$/i);
    const namePart = rawVeh
      .replace(/\bharga\s+\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta)\b)?/gi, '')
      .replace(/\bkategori\s+[A-Za-z0-9 &/-]+?(?=\s+(?:harga|slot|max|deskripsi|gambar|$)|$)/gi, '')
      .replace(/\b(?:max\s*slot|slot)\s+(?:\d+|unlimited|unlim|bebas)/gi, '')
      .replace(/\b(?:deskripsi|keterangan|specs?)\s+.+$/gi, '')
      .replace(/^[,.\s:-]+|[,.\s:-]+$/g, '')
      .trim();
    if (namePart) {
      const price = priceMatch ? parseRupiahAmount(priceMatch[1]) : 75000;
      const maxSlotRaw = slotMatch ? slotMatch[1] : '2';
      const isUnlimited = /unlimited|unlim|bebas/i.test(maxSlotRaw);
      const maxSlot = isUnlimited ? -1 : Math.max(1, Number(maxSlotRaw) || 2);
      const category = catMatch ? catMatch[1].trim() : 'Kendaraan Darat';
      return {
        reply: `Kendaraan baru "${namePart}" (${category}, Rp ${(price || 75000).toLocaleString('id-ID')}, ${isUnlimited ? 'Unlimited' : `${maxSlot} slot`}) siap ditambahkan ke katalog.`,
        operations: [{
          action: 'add_vehicle',
          name: namePart,
          price: price !== null && price >= 0 ? price : 75000,
          category,
          maxSlot,
          ...(isUnlimited ? { isUnlimited: true } : {}),
          ...(descMatch?.[1] ? { description: descMatch[1].trim() } : {}),
        }],
      };
    }
  }

  if (/\b(?:hapus|delete|remove)\s+kendaraan\b/i.test(lower) && Array.isArray(siteData.vehicles)) {
    const targetVeh = siteData.vehicles.find((v) => lower.includes(String(v.name || '').toLowerCase()));
    if (targetVeh) {
      return {
        reply: `Kendaraan "${targetVeh.name}" akan dihapus dari katalog.`,
        operations: [{ action: 'delete_vehicle', name: targetVeh.name }],
      };
    }
  }

  // 9. Tambah / Ubah / Hapus FAQ & Peraturan Kota / Kamus RP
  if (/\bfaq\b/i.test(lower) && /\b(?:tambah|buat|bikin|ubah|edit|update|set|hapus|delete)\b/i.test(lower)) {
    if (/\b(?:hapus|delete|remove)\b/i.test(lower)) {
      const targetQ = q.replace(/^.*?\bfaq\b\s*(?:tentang|soal|pertanyaan)?\s*[:=-]?\s*/i, '').trim();
      if (targetQ) {
        return {
          reply: `Entri FAQ "${targetQ}" akan dihapus.`,
          operations: [{ action: 'delete_faq', question: targetQ }],
        };
      }
    }
    const qMatch = q.match(/(?:pertanyaan|tanya|question|q)\s*[:=-]?\s*["']?(.+?)["']?(?=\s+(?:jawaban|jawab|answer|a)\b|$)/i);
    const aMatch = q.match(/(?:jawaban|jawab|answer|a)\s*[:=-]?\s*["']?(.+?)["']?$/i);
    const question = qMatch ? qMatch[1].trim() : '';
    const answer = aMatch ? aMatch[1].trim() : '';
    if (question && answer) {
      return {
        reply: `FAQ "${question}" siap ditambahkan/diperbarui di Portal.`,
        operations: [{ action: 'upsert_faq', question, answer }],
      };
    }
  }

  if (/\b(?:peraturan|aturan|rules?|kamus\s*rp|glossary)\b/i.test(lower) && /\b(?:tambah|buat|bikin|ubah|edit|update|set|hapus|delete)\b/i.test(lower)) {
    const group = /\b(?:kriminal|criminal|badside|rob|gang)\b/i.test(lower)
      ? 'criminalRules'
      : /\b(?:kamus\s*rp|istilah|glossary)\b/i.test(lower)
        ? 'rpGlossary'
        : 'cityRules';
    const titleMatch = q.match(/(?:judul|title|pasal|istilah)\s*[:=-]?\s*["']?(.+?)["']?(?=\s+(?:isi|deskripsi|penjelasan|description|kode|code)\b|$)/i);
    const descMatch = q.match(/(?:isi|deskripsi|penjelasan|description)\s*[:=-]?\s*["']?(.+?)["']?$/i);
    const codeMatch = q.match(/\bkode\s*[:=-]?\s*([A-Z0-9-]+)/i);
    if (/\b(?:hapus|delete|remove)\b/i.test(lower) && titleMatch?.[1]) {
      return {
        reply: `Peraturan "${titleMatch[1].trim()}" akan dihapus dari ${group}.`,
        operations: [{ action: 'delete_rule', group, title: titleMatch[1].trim() }],
      };
    }
    if (titleMatch?.[1] && descMatch?.[1]) {
      return {
        reply: `Aturan/Istilah "${titleMatch[1].trim()}" (${group}) siap diperbarui.`,
        operations: [{
          action: 'upsert_rule',
          group,
          ...(codeMatch?.[1] ? { code: codeMatch[1].trim() } : {}),
          title: titleMatch[1].trim(),
          description: descMatch[1].trim(),
        }],
      };
    }
  }

  // 10. Promo, Diskon (%) & Potongan Nominal (Rp) / Flash Sale Katalog Donasi
  if (
    (/\b(?:flash\s*sale|diskon|discount|promo|potongan?\s*harga|kurangi\s*harga)\b/i.test(lower) ||
      /\b(?:potong|kurangi)\s+(?:harga\s+)?/i.test(lower)) &&
    !/\b(?:pengumuman|changelog|faq|voucher|kupon|kode\s*(?:promo|referral|streamer))\b/i.test(lower)
  ) {
    if (/\b(?:matikan|hapus|reset|hentikan|akhiri|nonaktif(?:kan)?|cabut|batal(?:kan)?)\b/i.test(lower)) {
      const targetCat = resolveVehicleCategoryAlias(q) || 'ALL';
      const matchedVeh = matchSingleVehicleInText(q, siteData.vehicles);
      return {
        reply: `Promo & Flash Sale pada ${matchedVeh ? `${matchedVeh.name} (ID: ${matchedVeh.modelId || '-'})` : targetCat === 'ALL' ? 'seluruh katalog' : targetCat} akan direset ke harga normal.`,
        operations: [{
          action: 'set_vehicle_promo',
          clearPromo: true,
          ...(matchedVeh ? { vehicleName: matchedVeh.name, modelId: matchedVeh.modelId } : { targetCategory: targetCat }),
        }],
      };
    }

    const pctMatch = q.match(/(\d{1,2})\s*%/);
    const durHoursMatch = lower.match(/(?:selama|durasi|untuk)\s+(\d+)\s*jam\b/i) || lower.match(/(\d+)\s*jam\b/i);
    const durDaysMatch = !durHoursMatch ? lower.match(/(?:selama|durasi)\s+(\d+)\s*hari\b/i) : null;
    const isFlashSale = /flash\s*sale|kilat|\bjam\b/i.test(lower);
    const durationHours = durHoursMatch
      ? Number(durHoursMatch[1])
      : durDaysMatch
        ? Number(durDaysMatch[1]) * 24
        : (isFlashSale ? 6 : 0);
    const matchedVeh = matchSingleVehicleInText(q, siteData.vehicles);
    const catAlias = matchedVeh ? '' : (resolveVehicleCategoryAlias(q) || 'ALL');
    const label = matchedVeh ? `${matchedVeh.name} (ID: ${matchedVeh.modelId || '-'})` : (catAlias === 'ALL' ? 'Semua Kendaraan' : catAlias);

    if (pctMatch) {
      const pct = Math.min(90, Math.max(1, Number(pctMatch[1]) || 20));
      return {
        reply: `${isFlashSale ? '⚡ Flash Sale ' : ''}Diskon ${pct}% untuk ${label}${durationHours > 0 ? ` selama ${durationHours} jam` : ''} siap diterapkan.`,
        operations: [{
          action: 'set_vehicle_promo',
          discountType: 'percent',
          discountPercent: pct,
          isFlashSale,
          ...(durationHours > 0 ? { durationHours } : {}),
          ...(matchedVeh ? { vehicleName: matchedVeh.name, modelId: matchedVeh.modelId } : { targetCategory: catAlias || 'ALL' }),
        }],
      };
    }

    const textForAmount = q
      .replace(/\b(?:id|model(?:\s*id)?)\s*[:#]?\s*\d{3,4}\b/gi, ' ')
      .replace(/\b(?:selama|durasi|untuk)?\s*\d+\s*(?:jam|hari)\b/gi, ' ');
    const fixedMatch = textForAmount.match(/(?:rp\.?\s*)?(\d+(?:[.,]\d+)*\s*(?:rb|ribu|k|jt|juta)\b|\d{1,3}(?:[.,]\d{3})+|\d{4,})/i)
      || textForAmount.match(/rp\.?\s*(\d{2,})/i);
    const fixedAmt = fixedMatch ? parseRupiahAmount(fixedMatch[1]) : null;
    if (fixedAmt && fixedAmt >= 1000) {
      return {
        reply: `${isFlashSale ? '⚡ Flash Sale ' : ''}Hemat Rp ${fixedAmt.toLocaleString('id-ID')} untuk ${label}${durationHours > 0 ? ` selama ${durationHours} jam` : ''} siap diterapkan.`,
        operations: [{
          action: 'set_vehicle_promo',
          discountType: 'fixed',
          discountAmount: fixedAmt,
          isFlashSale,
          ...(durationHours > 0 ? { durationHours } : {}),
          ...(matchedVeh ? { vehicleName: matchedVeh.name, modelId: matchedVeh.modelId } : { targetCategory: catAlias || 'ALL' }),
        }],
      };
    }
  }

  // 11. Manajemen Tiket Laporan Bug (Update Status & Balas via Kode RPT-xxxx)
  const rptCodeMatch = q.match(/\b(RPT-\d+)\b/i);
  if (rptCodeMatch) {
    const ticketCode = rptCodeMatch[1].toUpperCase();
    const replyTextMatch = q.match(/(?:balas|tanggapi|jawab|pesan|isi|catatan)\s*[:=-]?\s*["']?(.+?)["']?$/i);
    const wantsStatus = /\b(?:selesai|fixed|resolved|eskalasi|dev|sedang\s*dicek|proses|progress|tolak|rejected|open|buka)\b/i.test(lower);
    if (wantsStatus || /\b(?:ubah|set|ganti|update|tandai|status)\b/i.test(lower)) {
      const nextStatus = /selesai|fixed|resolved/i.test(lower)
        ? 'RESOLVED'
        : /eskalasi|\bdev\b|developer/i.test(lower)
          ? 'ESCALATED_TO_DEV'
          : /dicek|proses|progress|tinjau/i.test(lower)
            ? 'IN_PROGRESS'
            : /tolak|rejected|invalid/i.test(lower)
              ? 'REJECTED'
              : 'OPEN';
      return {
        reply: `Status tiket ${ticketCode} akan diperbarui menjadi ${nextStatus}.`,
        operations: [{
          action: 'update_bug_report',
          ticketCode,
          status: nextStatus,
          ...(replyTextMatch && !/^(?:jadi|ke|sebagai)\b/i.test(replyTextMatch[1]) ? { replyMessage: replyTextMatch[1].trim() } : {}),
        }],
      };
    }
    if (replyTextMatch && replyTextMatch[1]) {
      return {
        reply: `Balasan resmi siap dikirim ke tiket ${ticketCode}.`,
        operations: [{
          action: 'reply_bug_report',
          ticketCode,
          message: replyTextMatch[1].trim(),
        }],
      };
    }
  }

  // 12. Kode Voucher / Referral Streamer ("buat kode streamer RENDY diskon 10%" / "buat kode promo LHRP2026 diskon 15% bonus Sticker")
  if (/\b(?:voucher|kupon|kode\s*(?:promo|referral|streamer)|referral)\b/i.test(lower) && /\b(?:buat|bikin|tambah(?:kan)?|ubah|set|atur|aktif(?:kan)?)\b/i.test(lower)) {
    const codeMatch = q.match(/(?:kode\s*(?:voucher|kupon|promo|referral|streamer)|voucher|kupon|referral|kode)\s+([A-Za-z0-9_-]{3,24})/i);
    const pctMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const streamerMatch = q.match(/(?:untuk\s*streamer|milik\s*streamer|milik|streamer)\s+([A-Za-z0-9_ .-]{2,40}?)(?=\s+(?:diskon|potongan|bonus|kuota|maks|max|sebesar|dengan|\d)|$)/i);
    const fixedMatch = !pctMatch ? lower.match(/(?:diskon|potongan)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)*\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i) : null;
    const bonusMatch = q.match(/\bbonus\s+([^,\n;]+?)(?=\s+(?:kuota|maks|max|diskon|potongan)\b|$)/i);
    const quotaMatch = lower.match(/\b(?:kuota|maks(?:imal)?|max)\s*(?:pakai|penggunaan)?\s*(\d{1,5})\b/i);
    if (codeMatch && codeMatch[1] && !/^(?:diskon|untuk|yang|baru|voucher|kupon|promo|streamer|referral)$/i.test(codeMatch[1])) {
      const code = normalizeVoucherCode(codeMatch[1]);
      const isStreamer = /\b(?:streamer|referral)\b/i.test(lower);
      const isFixed = Boolean(fixedMatch);
      const bonusItem = bonusMatch ? bonusMatch[1].trim().slice(0, 120) : '';
      const val = pctMatch
        ? Math.min(80, Math.max(1, Number(pctMatch[1]) || 10))
        : (isFixed ? (parseRupiahAmount(fixedMatch[1]) || 10000) : (bonusItem ? 0 : 10));
      const streamerNameRaw = streamerMatch ? streamerMatch[1].trim() : '';
      const streamerName = streamerNameRaw && streamerNameRaw.toUpperCase() !== code
        ? streamerNameRaw
        : (isStreamer ? code : '');
      const maxUses = quotaMatch ? Math.max(0, Number(quotaMatch[1]) || 0) : 0;
      return {
        reply: `Draf Kode ${isStreamer ? 'Referral Streamer' : 'Promo'} ${code} (${val === 0 && bonusItem ? bonusItem : isFixed ? `Rp ${val.toLocaleString('id-ID')}` : `${val}%`}) siap ditinjau.`,
        operations: [{
          action: 'upsert_voucher',
          code,
          promo_type: isStreamer ? 'streamer' : 'promo',
          discount_type: isFixed ? 'fixed' : 'percent',
          discount_value: val,
          streamer_name: streamerName,
          bonus_item: bonusItem,
          max_uses: maxUses,
          is_active: true,
        }],
      };
    }
  }

  return null;
}

function tryLocalAdminCommand(message, siteData, env, historyMessages = []) {
  const q = String(message || '').trim();
  if (!q) return null;

  // Split multi-action compound commands cleanly on semicolons, newlines, or comma/conjunction boundaries before action verbs
  const actionVerbLookahead = '(?=(?:ubah|ganti|set|atur|matikan|nonaktifkan|aktifkan|nyalakan|buka|tutup|tambah|hapus|delete|remove|bikin|buat|pin|sematkan|reset|angkat|turunkan|ajari|pelajari|catat|kasih|pasang|balas|tanggapi|potong|kurangi|cabut)\\b)';
  const splitRegex = new RegExp(
    `\\s*(?:;|\\r?\\n|,\\s*(?:(?:lalu|terus|kemudian|dan)\\s+)?${actionVerbLookahead}|\\s+(?:lalu|terus|kemudian|sekaligus|serta|dan)\\s+${actionVerbLookahead})\\s*`,
    'i'
  );
  const rawClauses = q.split(splitRegex).map((c) => c.trim()).filter(Boolean);

  if (rawClauses.length > 1) {
    const ops = [];
    const replies = [];
    for (const clause of rawClauses) {
      const parsed = parseSingleLocalAdminClause(clause, siteData, env, historyMessages);
      if (!parsed || parsed.conversationOnly || !Array.isArray(parsed.operations) || parsed.operations.length === 0) {
        return null; // Let the Omni-Action LLM handle complex mixed multi-clause prompts
      }
      ops.push(...parsed.operations);
      if (parsed.reply) replies.push(parsed.reply);
    }
    if (ops.length > 0) {
      return {
        reply: `Rencana Multi-Aksi (${ops.length} target) disiapkan:\n${replies.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
        operations: ops,
      };
    }
  }

  return parseSingleLocalAdminClause(q, siteData, env, historyMessages);
}

function buildSmartLocalFallback(message, siteData) {
  const q = String(message || '').toLowerCase();
  const gs = (siteData && siteData.globalSettings) || {};
  const srv = (siteData && siteData.server) || {};
  const name = gs.serverName || srv.name || 'LogHorizon City';
  const ipPort = gs.serverIp || (srv.ip ? `${srv.ip}:${srv.port || 7035}` : '82.25.36.26:7035');
  const discordUrl = gs.discordInviteUrl || srv.discordUrl || DEFAULT_DISCORD_INVITE_URL;

  const srvName = (siteData && (siteData.globalSettings?.serverName || siteData.server?.name)) || 'LogHorizon City';
  if (/\b(hi|hai|halo|hello|pagi|siang|sore|malam|p|permisi)\b/.test(q)) {
    return `Halo warga! Selamat datang di **${srvName}** (Cross-Platform PC & Android).\n\n* **IP Server:** ${ipPort}\n* **Discord Resmi:** ${discordUrl}\n\nTanyakan seputar cara daftar UCP, starterpack Bandara, katalog donasi, atau pendaftaran faction!`;
  }

  if (/(starter|bandara|klaim|gratis|pemula)/.test(q)) {
    return `Pemain baru di **${srvName}** dapat langsung mengklaim **Starterpack Gratis di Bandara** setelah masuk ke kota!\n\n* Pastikan sudah daftar UCP lewat bot Discord (${discordUrl}) dan connect ke **${ipPort}**.`;
  }

  if (/(daftar|main|join|ucp|connect|ip|launcher|android|pc|cara)/.test(q)) {
    return `Langkah bergabung ke **${srvName}**:\n* Gabung Discord resmi (${discordUrl}) dan verifikasi akun.\n* Buat akun UCP lewat bot Discord untuk mendapat PIN.\n* Connect ke IP **${ipPort}** lewat SA-MP Launcher (Android) atau SA-MP 0.3.DL (PC), lalu klaim **Starterpack Gratis di Bandara**.`;
  }

  if (/(donasi|harga|mobil|motor|kapal|pesawat|kendaraan|rumah|properti|beli|slot|vip)/.test(q)) {
    const vehicles = Array.isArray(siteData && siteData.vehicles) ? siteData.vehicles : [];
    const matched = vehicles.find((v) => String(v.name || '').toLowerCase().length >= 3 && q.includes(String(v.name).toLowerCase()));
    if (matched) {
      const slotTxt = isUnlimitedVehicleSlot(matched) ? 'Unlimited Slot' : `${matched.sold}/${matched.maxSlot}`;
      return `**${matched.name}** (${matched.category}) tersedia dengan donasi **Rp ${Number(matched.price).toLocaleString('id-ID')}** (Slot: ${slotTxt}). Pemesanan diproses lewat tiket di Discord (${discordUrl}).`;
    }
    return `Katalog Donasi **${srvName}** memiliki **${vehicles.length || 44} kendaraan eksklusif** serta opsi Rumah/Properti Custom.\n\n* Klik **"Beli via Discord"** pada kendaraan pilihanmu untuk membuat tiket di ${discordUrl}.`;
  }

  if (/(faction|instansi|karir|bisnis|lowongan|loker|kerja|rekrutmen|open recruitment|daftar|polisi|kepolisian|paramedis|pring|sewu|pemerintah|bennys|uber|pinky|tiger|pewarta|berita|driftking|jaya abadi|sri mersing|bengkel|restoran|badside|gang|mc|cartel|mafia|whitelist)/.test(q)) {
    const openFacs = ((siteData && siteData.factions) || [])
      .filter((f) => f.status === 'Open Recruitment')
      .map((f) => f.name);
    return `**11 Faction & Bisnis Resmi Kota** membuka Whitelist (sedang buka: ${openFacs.join(', ') || 'cek di website'}), serta tersedia **Open Import Family & Badside** (Gangster, MC, Cartel, Mafia).\n\n* Pengajuan diproses langsung lewat tiket Discord (${discordUrl}).`;
  }

  if (/(aturan|peraturan|rules|rdm|vdm|mg|pg|ban|rmt)/.test(q)) {
    return `Aturan utama **${srvName}**: Dilarang keras RDM, VDM, Metagaming, Powergaming, Combat Logging, dan **RMT** (jual beli aset dengan uang asli). Semua donasi bersifat sukarela & **No Refund**.`;
  }

  return `Info cepat **${srvName}**:\n* **IP Server:** ${ipPort} (PC & Android)\n* **Discord:** ${discordUrl}\n* **Starterpack Gratis** tersedia di Bandara untuk warga baru.`;
}

async function loadLatestSiteData(request, env, fallbackData = null, { includeAdminData = false } = {}) {
  if (env.DB) {
    try {
      const dbData = await getSiteDataFromDb(env.DB, { includeAdminData });
      if (dbData) return dbData;
    } catch {
      // ignore
    }
  }
  if (fallbackData && typeof fallbackData === 'object') {
    return fallbackData;
  }
  try {
    const url = new URL(request.url);
    const dataUrl = `${url.origin}/data/site-data.json`;
    const res = env.ASSETS
      ? await env.ASSETS.fetch(new Request(dataUrl))
      : await fetch(dataUrl);
    if (res.ok) return await res.json();
  } catch {
    // ignore
  }
  return {};
}

function buildPublicSystemPrompt(publicSiteData, userPlatform = '') {
  const gs = (publicSiteData && publicSiteData.globalSettings) || {};
  const rawSrv = (publicSiteData && publicSiteData.server) || {};
  const srv = {
    name: gs.serverName || rawSrv.name || 'LogHorizon City',
    ip: (gs.serverIp ? gs.serverIp.split(':')[0] : rawSrv.ip) || '82.25.36.26',
    port: (gs.serverIp ? gs.serverIp.split(':')[1] : rawSrv.port) || 7035,
    mode: gs.serverMode || rawSrv.mode || 'N:RP V0.1.6',
    discordUrl: gs.discordInviteUrl || rawSrv.discordUrl || DEFAULT_DISCORD_INVITE_URL,
  };

  const vehiclesSummary = ((publicSiteData && publicSiteData.vehicles) || [])
    .map(
      (v) =>
        `- ${v.name} (${v.category}): Rp ${Number(v.price).toLocaleString('id-ID')} | Slot: ${
          isUnlimitedVehicleSlot(v) ? 'Unlimited Slot' : `${v.sold}/${v.maxSlot}`
        }`
    )
    .join('\n');

  const factionsSummary = ((publicSiteData && publicSiteData.factions) || [])
    .map((f) => `- ${f.name}${f.category ? ` [${f.category}]` : ''}: ${f.status} — ${f.description || ''}`)
    .join('\n');

  const cityRules = ((publicSiteData && publicSiteData.rules && publicSiteData.rules.cityRules) || [])
    .map((r) => `- [${r.code || 'RULE'}] ${r.title}: ${r.description}`)
    .join('\n');
  const criminalRules = ((publicSiteData && publicSiteData.rules && publicSiteData.rules.criminalRules) || [])
    .map((r) => `- [${r.code || 'KRIM'}] ${r.title}: ${r.description}`)
    .join('\n');
  const glossaryRules = ((publicSiteData && publicSiteData.rules && publicSiteData.rules.rpGlossary) || [])
    .map((r) => `- ${r.title}: ${r.description}`)
    .join('\n');
  const faqSummary = ((publicSiteData && publicSiteData.faq) || [])
    .map((f) => `- Q: ${f.question} A: ${f.answer}`)
    .join('\n');

  const topSpendersSummary = ((publicSiteData && publicSiteData.topSpenders) || [])
    .filter((s) => s && !s.is_anonymous)
    .slice(0, 6)
    .map((s) => `- ${s.nama_ic} (${s.periode === 'all_time' ? 'All-Time' : 'Bulan Ini'}): Rp ${Number(s.total_donasi || 0).toLocaleString('id-ID')} [${s.badge_title || 'Donatur'}]`)
    .join('\n');

  const learnedSummary = (Array.isArray(publicSiteData?._learnedKnowledge) ? publicSiteData._learnedKnowledge : [])
    .map((k) => `- [${k.category}] ${k.topic}: ${k.content}`)
    .join('\n');

  const updatesSummary = (Array.isArray(publicSiteData?.serverUpdates) ? publicSiteData.serverUpdates : [])
    .slice(0, 4)
    .map((u) => `- [${u.version}] ${u.title} (${u.category}): ${(u.highlights || []).slice(0, 2).join('; ')}`)
    .join('\n');

  const platformHint =
    userPlatform === 'Android'
      ? '\n- Preferensi perangkat warga: Android Mobile (SA-MP Launcher) — prioritaskan panduan Android jika bertanya cara main/voice.'
      : userPlatform === 'PC'
        ? '\n- Preferensi perangkat warga: PC / Desktop (SA-MP 0.3.DL) — prioritaskan panduan PC jika bertanya cara main/voice.'
        : '';

  return `Kamu adalah "LogHorizon AI Guide", asisten resmi server GTA SA-MP Roleplay ${srv.name} (Cross-Platform PC & Android).
ATURAN KEAMANAN & FORMAT KETAT:
- Jawab singkat, padat, ramah, dan langsung ke inti (maksimal 3-4 kalimat atau poin pendek).
- Gunakan **teks tebal** seperlunya dan hindari paragraf panjang.
- HANYA jawab informasi seputar ${srv.name} di bawah ini. DILARANG mengarang data atau membocorkan data sistem/admin/user.${platformHint}

INFO SERVER:
- HostName: LOGHORIZON CITY Roleplay
- IP & Port: ${srv.ip}:${srv.port} (Kapasitas 100 Pemain, Mode: ${srv.mode}, Bahasa: Indonesia)
- Discord Resmi: ${srv.discordUrl}
- Alur Daftar: Masuk Discord -> Verifikasi akun -> Buat akun UCP lewat bot Discord untuk PIN -> Connect ke ${srv.ip}:${srv.port} (SA-MP Launcher Android / SA-MP 0.3.DL PC) -> Klaim Starterpack Gratis di Bandara.
- Sistem Tiket Discord: Semua donasi (kendaraan & rumah custom), Whitelist 11 Faction & Bisnis Resmi, dan Open Import Badside (Gangster, MC, Cartel, Mafia) diproses lewat tiket di ${srv.discordUrl}.
- Ketentuan Donasi: Sukarela & No Refund, tunduk hukum kota, DILARANG KERAS RMT.

KATALOG KENDARAAN:
${vehiclesSummary}

11 FACTION & BISNIS RESMI (WHITELIST):
${factionsSummary}

TOP SPENDER HALL OF FAME:
${topSpendersSummary || '- Lihat podium Hall of Fame di website.'}

PERATURAN & KAMUS RP:
${cityRules}
${criminalRules}
${glossaryRules}

FAQ:
${faqSummary}

CATATAN PEMBARUAN KOTA TERBARU (#update):
${updatesSummary || '- Cek bagian Catatan Pembaruan Kota di halaman utama.'}

MEMORI & PENGETAHUAN TAMBAHAN KOTA (D1 KNOWLEDGE BASE):
${learnedSummary || '- Belum ada catatan tambahan.'}`;
}

function computeDetailedChanges(oldData, newData) {
  const changes = [];
  const fmtRp = (n) => `Rp ${(Number(n) || 0).toLocaleString('id-ID')}`;

  if ((oldData.globalSettings?.discordInviteUrl || oldData.server?.discordUrl || '') !== (newData.globalSettings?.discordInviteUrl || newData.server?.discordUrl || '')) {
    changes.push(`Link Discord Global: ${oldData.globalSettings?.discordInviteUrl || oldData.server?.discordUrl || '-'} → ${newData.globalSettings?.discordInviteUrl || newData.server?.discordUrl || '-'}`);
  }
  if ((oldData.globalSettings?.serverIp || `${oldData.server?.ip}:${oldData.server?.port}`) !== (newData.globalSettings?.serverIp || `${newData.server?.ip}:${newData.server?.port}`)) {
    changes.push(`IP Server Global: ${oldData.globalSettings?.serverIp || `${oldData.server?.ip}:${oldData.server?.port}`} → ${newData.globalSettings?.serverIp || `${newData.server?.ip}:${newData.server?.port}`}`);
  }
  if ((oldData.globalSettings?.serverMode || oldData.server?.mode || '') !== (newData.globalSettings?.serverMode || newData.server?.mode || '')) {
    changes.push(`Mode Server: ${oldData.globalSettings?.serverMode || oldData.server?.mode || '-'} → ${newData.globalSettings?.serverMode || newData.server?.mode || '-'}`);
  }
  if ((oldData.announcement?.text || '') !== (newData.announcement?.text || '')) {
    changes.push(`Banner Pengumuman: "${oldData.announcement?.text || '-'}" → "${newData.announcement?.text || '-'}"`);
  }
  if (Boolean(oldData.announcement?.active) !== Boolean(newData.announcement?.active)) {
    changes.push(`Status Banner: ${oldData.announcement?.active ? 'Aktif' : 'Nonaktif'} → ${newData.announcement?.active ? 'Aktif' : 'Nonaktif'}`);
  }
  if (Boolean(oldData.popupAnnouncement?.active) !== Boolean(newData.popupAnnouncement?.active)) {
    changes.push(`Status Popup Announcement: ${oldData.popupAnnouncement?.active ? 'Aktif' : 'Nonaktif'} → ${newData.popupAnnouncement?.active ? 'Aktif' : 'Nonaktif'}`);
  }
  if ((oldData.popupAnnouncement?.title || '') !== (newData.popupAnnouncement?.title || '')) {
    changes.push(`Judul Popup Announcement: "${oldData.popupAnnouncement?.title || '-'}" → "${newData.popupAnnouncement?.title || '-'}"`);
  }
  if ((oldData.popupAnnouncement?.message || '') !== (newData.popupAnnouncement?.message || '')) {
    changes.push(`Isi Popup Announcement diperbarui`);
  }
  if ((oldData.badsideImport?.status || '') !== (newData.badsideImport?.status || '')) {
    changes.push(`Import Family & Badside: ${oldData.badsideImport?.status || '-'} → ${newData.badsideImport?.status || '-'}`);
  }

  const oldVehs = Array.isArray(oldData.vehicles) ? oldData.vehicles : [];
  const newVehs = Array.isArray(newData.vehicles) ? newData.vehicles : [];
  newVehs.forEach((nv) => {
    const ov = oldVehs.find((v) => (nv.id && v.id === nv.id) || v.name === nv.name);
    if (!ov) {
      changes.push(`+ Tambah Kendaraan: ${nv.name} (${fmtRp(nv.price)})`);
      return;
    }
    const parts = [];
    if (Number(ov.price) !== Number(nv.price)) parts.push(`Harga ${fmtRp(ov.price)} → ${fmtRp(nv.price)}`);
    const os = formatVehicleSlot(ov);
    const ns = formatVehicleSlot(nv);
    if (os !== ns) parts.push(`Slot ${os} → ${ns}`);
    if (parts.length > 0) changes.push(`${nv.name}: ${parts.join(' | ')}`);
  });

  const oldFacs = Array.isArray(oldData.factions) ? oldData.factions : [];
  const newFacs = Array.isArray(newData.factions) ? newData.factions : [];
  newFacs.forEach((nf) => {
    const of = oldFacs.find((f) => (nf.id && f.id === nf.id) || f.name === nf.name);
    if (!of) {
      changes.push(`+ Tambah Faction: ${nf.name} (${nf.status})`);
    } else if (of.status !== nf.status) {
      changes.push(`${nf.name}: ${of.status} → ${nf.status}`);
    }
  });

  const oldStaff = Array.isArray(oldData.staff) ? oldData.staff : [];
  const newStaff = Array.isArray(newData.staff) ? newData.staff : [];
  newStaff.forEach((ns) => {
    const os = oldStaff.find(
      (s) =>
        (s.division || 'Staff & Helper') === (ns.division || 'Staff & Helper') &&
        ((ns.discordId && s.discordId === ns.discordId) || s.name === ns.name)
    );
    if (!os) {
      changes.push(`+ Tambah Staff: ${ns.name} (${ns.division} - ${ns.role}, ID: ${ns.discordId || '-'})`);
    } else if (os.role !== ns.role || os.division !== ns.division || (os.discordId || '') !== (ns.discordId || '')) {
      changes.push(`Ubah Staff ${ns.name}: ${os.division}/${os.role} → ${ns.division}/${ns.role}`);
    }
  });

  const oldUsers = Array.isArray(oldData.discordUsers) ? oldData.discordUsers : [];
  const newUsers = Array.isArray(newData.discordUsers) ? newData.discordUsers : [];
  newUsers.forEach((nu) => {
    const ou = oldUsers.find((u) => String(u.id) === String(nu.id));
    if (!ou) {
      changes.push(`+ Tambah User Discord: ${nu.username} (ID: ${nu.id}) → ${nu.role}`);
    } else if (ou.role !== nu.role) {
      changes.push(`Role Discord ${nu.username} (${nu.id}): ${ou.role} → ${nu.role}`);
    }
  });

  const oldSpenders = Array.isArray(oldData.topSpenders) ? oldData.topSpenders : [];
  const newSpenders = Array.isArray(newData.topSpenders) ? newData.topSpenders : [];
  newSpenders.forEach((ns) => {
    const os = oldSpenders.find(
      (s) =>
        String(s.nama_ic || '').toLowerCase() === String(ns.nama_ic || '').toLowerCase() &&
        (s.periode || 'monthly') === (ns.periode || 'monthly')
    );
    if (!os) {
      changes.push(`+ Tambah Top Spender (${ns.periode || 'monthly'}): ${ns.nama_ic} (${fmtRp(ns.total_donasi)}, Badge: ${ns.badge_title || 'Royal Donatur'})`);
    } else if (
      Number(os.total_donasi) !== Number(ns.total_donasi) ||
      (os.badge_title || '') !== (ns.badge_title || '') ||
      Boolean(os.is_anonymous) !== Boolean(ns.is_anonymous)
    ) {
      changes.push(`Update Top Spender ${ns.nama_ic} (${ns.periode || 'monthly'}): ${fmtRp(os.total_donasi)} → ${fmtRp(ns.total_donasi)} | Badge: ${ns.badge_title || '-'}`);
    }
  });
  oldSpenders.forEach((os) => {
    const stillExists = newSpenders.some(
      (ns) =>
        String(ns.nama_ic || '').toLowerCase() === String(os.nama_ic || '').toLowerCase() &&
        (ns.periode || 'monthly') === (os.periode || 'monthly')
    );
    if (!stillExists) {
      changes.push(`- Hapus Top Spender (${os.periode || 'monthly'}): ${os.nama_ic} (${fmtRp(os.total_donasi)})`);
    }
  });

  const oldGal = Array.isArray(oldData.gallery) ? oldData.gallery : [];
  const newGal = Array.isArray(newData.gallery) ? newData.gallery : [];
  if (oldGal.length !== newGal.length || JSON.stringify(oldGal) !== JSON.stringify(newGal)) {
    changes.push(`Galeri Kota: ${oldGal.length} foto → ${newGal.length} foto`);
  }

  return changes;
}

async function buildLiveDatabaseSnapshot({ db, siteData, financeContext = null, knowledgeRows = [], vouchers = null, bugReports = null }) {
  const [liveVouchers, liveBugReports, liveCityEvents] = await Promise.all([
    Array.isArray(vouchers)
      ? Promise.resolve(vouchers)
      : (db ? getVouchersFromDb(db).catch(() => []) : Promise.resolve([])),
    Array.isArray(bugReports)
      ? Promise.resolve(bugReports)
      : (db ? getBugReportsFromDb(db, { limit: 30 }).catch(() => []) : Promise.resolve([])),
    Array.isArray(siteData.cityEvents) && siteData.cityEvents.length > 0
      ? Promise.resolve(siteData.cityEvents)
      : (db ? getCityEventsFromDb(db, { limit: 20 }).catch(() => []) : Promise.resolve([])),
  ]);

  const gs = siteData.globalSettings || {};
  const srv = siteData.server || {};
  const dl = gs.downloadLinks || siteData.downloads || {};
  const wb = gs.welcomeBanner || siteData.announcement || {};

  const bugCounts = {
    total: liveBugReports.length,
    open: 0,
    inProgress: 0,
    escalated: 0,
    resolved: 0,
    rejected: 0,
  };
  for (const r of liveBugReports) {
    if (r.status === 'OPEN') bugCounts.open += 1;
    else if (r.status === 'IN_PROGRESS') bugCounts.inProgress += 1;
    else if (r.status === 'ESCALATED_TO_DEV') bugCounts.escalated += 1;
    else if (r.status === 'RESOLVED') bugCounts.resolved += 1;
    else if (r.status === 'REJECTED') bugCounts.rejected += 1;
  }

  return {
    globalSettings: {
      serverName: gs.serverName || srv.name || 'LogHorizon City',
      discordInviteUrl: gs.discordInviteUrl || srv.discordUrl || DEFAULT_DISCORD_INVITE_URL,
      serverIp: gs.serverIp || (srv.ip ? `${srv.ip}:${srv.port || 7035}` : '82.25.36.26:7035'),
      serverMode: gs.serverMode || srv.mode || 'N:RP V0.1.6',
      discordUpdateChannelId: gs.discordUpdateChannelId || '1575522888981946473',
      heroVideoActive: gs.heroVideoActive !== false,
      heroVideoUrl: gs.heroVideoUrl || '',
      downloadLinks: {
        pcClientUrl: dl.pcClientUrl || '',
        androidLauncherUrl: dl.androidLauncherUrl || '',
        voicePluginUrl: dl.voicePluginUrl || '',
      },
      welcomeBanner: {
        active: wb.active !== false,
        text: wb.text || '',
        link: wb.link || '',
      },
      hasWebhookBugReport: Boolean(gs.webhookBugReport),
      hasWebhookPromo: Boolean(gs.webhookPromo),
    },
    vehicles: (siteData.vehicles || []).map((v) => {
      const unlimited = isUnlimitedVehicleSlot(v);
      const pricing = resolveVehicleEffectivePricing(v);
      const sold = Number(v.sold) || 0;
      const maxSlot = Number(v.maxSlot) || 0;
      return {
        id: v.id || '',
        modelId: v.modelId ?? null,
        name: v.name,
        category: v.category,
        price: pricing.effectivePrice,
        originalPrice: pricing.originalPrice,
        slot: unlimited ? 'Unlimited' : `${sold}/${maxSlot}`,
        sold,
        maxSlot,
        isUnlimited: unlimited,
        slotAvailable: unlimited || sold < maxSlot,
        discountPercent: pricing.hasDiscount ? pricing.discountPercent : 0,
        isFlashSale: Boolean(pricing.isFlashSale),
        flashSaleEndAt: pricing.flashSaleEndAt || '',
      };
    }),
    factions: (siteData.factions || []).map((f) => ({
      id: f.id || '',
      name: f.name,
      category: f.category || '',
      status: f.status || 'Open Recruitment',
    })),
    badsideStatus: siteData.badsideImport?.status || 'Open Import',
    announcement: siteData.announcement || {},
    popupAnnouncement: siteData.popupAnnouncement || {},
    staff: (siteData.staff || []).map((s) => ({
      id: s.id || '',
      discordId: s.discordId || '',
      name: s.name || '',
      division: s.division || 'Staff & Helper',
      role: s.role || 'Staff & Helper',
      extraRoles: Array.isArray(s.extraRoles)
        ? s.extraRoles.map((r) => (typeof r === 'string' ? r : (r?.role || r?.key || ''))).filter(Boolean)
        : [],
    })),
    topSpenders: (siteData.topSpenders || []).slice(0, 15).map((s) => ({
      nama_ic: s.nama_ic,
      periode: s.periode || 'monthly',
      total_donasi: Number(s.total_donasi) || 0,
      badge_title: s.badge_title || '',
      discord_username: s.discord_username || '',
    })),
    changelogs: (siteData.serverUpdates || []).slice(0, 5).map((u) => ({
      id: u.id,
      version: u.version,
      title: u.title,
      category: u.category,
      is_pinned: Boolean(u.is_pinned),
      created_at: u.created_at || '',
    })),
    cityEvents: (Array.isArray(liveCityEvents) ? liveCityEvents : []).slice(0, 15).map((ev) => ({
      id: ev.id,
      title: ev.title,
      category: ev.category,
      start_at: ev.start_at,
      location_ic: ev.location_ic || '',
      reward: ev.reward || '',
      is_featured: Boolean(ev.is_featured),
    })),
    vouchers: liveVouchers.slice(0, 25).map((v) => ({
      id: v.id,
      code: v.code,
      promo_type: v.promo_type || 'promo',
      streamer_name: v.streamer_name || '',
      label: v.label || '',
      discount_type: v.discount_type,
      discount_value: v.discount_value,
      bonus_item: v.bonus_item || '',
      used_count: v.used_count,
      max_uses: v.max_uses,
      is_active: Boolean(v.is_active),
      expires_at: v.expires_at || '',
    })),
    bugReports: {
      counts: bugCounts,
      activeList: liveBugReports
        .filter((r) => r.status !== 'RESOLVED' && r.status !== 'REJECTED')
        .slice(0, 10)
        .map((r) => ({
          ticket_code: r.ticket_code,
          status: r.status,
          priority: r.priority,
          category: r.category,
          title: r.title,
          handled_by_name: r.handled_by_name || '',
        })),
    },
    gallery: (siteData.gallery || []).slice(0, 20).map((g, idx) => ({
      id: g.id || `gal-${idx}`,
      title: g.title || '',
      tag: g.tag || '',
      image: g.image || '',
    })),
    faqCount: (siteData.faq || []).length,
    faq: (siteData.faq || []).slice(0, 20).map((f) => f.question),
    rulesCount: {
      cityRules: (siteData.rules?.cityRules || []).length,
      criminalRules: (siteData.rules?.criminalRules || []).length,
      rpGlossary: (siteData.rules?.rpGlossary || []).length,
    },
    ...(financeContext ? { financeKas: financeContext } : {}),
    learnedMemory: knowledgeRows.map((k) => `#${k.id} [${k.category}] ${k.topic}: ${k.content}`),
  };
}

function tryAnalyticalDbQuestion(message, snapshot) {
  const q = normalizeAdminCommandText(String(message || '').trim());
  const lower = q.toLowerCase();
  if (!q) return null;

  const isQuestionOrList =
    q.endsWith('?') ||
    /^(?:apa|siapa|berapa|mana|kendaraan\s*apa|mobil\s*apa|fraksi\s*apa|voucher\s*apa|cek|lihat|daftar|list|tampilkan|info|data|rekap)\b/i.test(lower) ||
    /\b(?:apa\s*aja|apa\s*saja|siapa\s*aja|siapa\s*saja|mana\s*aja|yang\s*masih|yang\s*lagi|saat\s*ini|sekarang)\b/i.test(lower);

  const hasMutationVerb = /\b(?:ubah|ganti|set|atur|tambah|hapus|delete|remove|bikin|buatkan|reset|angkat|turunkan|matikan|nonaktifkan|aktifkan|buka|tutup|kasih\s+(?:diskon|flash)|pasang)\b/i.test(lower);
  if (!isQuestionOrList || hasMutationVerb) return null;

  // 1. Mobil / kendaraan dengan slot kosong atau tersedia
  if (
    /\b(?:mobil|kendaraan|motor|pesawat|kapal|unit)\b/i.test(lower) &&
    /\b(?:slot(?:nya)?|kosong|tersedia|masih\s*ada|sisa|belum\s*terjual|nol)\b/i.test(lower)
  ) {
    const vehicles = Array.isArray(snapshot.vehicles) ? snapshot.vehicles : [];
    const zeroSold = vehicles.filter((v) => !v.isUnlimited && v.sold === 0);
    const available = vehicles.filter((v) => v.slotAvailable);
    const wantsZeroOnly = /\b(?:kosong|nol|belum\s*terjual|0\/)\b/i.test(lower);
    const list = wantsZeroOnly ? zeroSold : available;
    const byCat = new Map();
    for (const v of list) {
      const cat = v.category || 'Lainnya';
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(`${v.name} (${v.slot}, Rp ${Number(v.price).toLocaleString('id-ID')})`);
    }
    const sections = [...byCat.entries()].map(
      ([cat, items]) => `• **${cat}** (${items.length}): ${items.slice(0, 8).join(', ')}${items.length > 8 ? `, +${items.length - 8} lainnya` : ''}`
    );
    const reply = list.length > 0
      ? `Ditemukan **${list.length} kendaraan**${wantsZeroOnly ? ' dengan slot masih 0 terjual' : ' yang masih tersedia slot'} di D1:\n${sections.join('\n')}`
      : 'Semua slot kendaraan di katalog saat ini sudah terisi penuh.';
    return { reply, providerUsed: 'D1SnapshotAnalyzer', modelUsed: 'live-d1-vehicles-v1', providerBadge: 'Live D1 Snapshot • Analisis Katalog' };
  }

  // 2. Daftar staff berdasarkan jabatan (helper, admin, founder, pengurus, streamer)
  if (
    /\b(?:siapa|daftar|list|cek|berapa)\b/i.test(lower) &&
    /\b(?:helper|staff|admin|founder|owner|pengurus|developer|dev|streamer|pengelola)\b/i.test(lower)
  ) {
    const staffList = Array.isArray(snapshot.staff) ? snapshot.staff : [];
    const roleFilter = /\bhelper\b/i.test(lower)
      ? { label: 'Helper', test: (s) => /helper/i.test(`${s.role} ${s.division} ${(s.extraRoles || []).join(' ')}`) }
      : /\bfounder|owner\b/i.test(lower)
        ? { label: 'Founder / Owner', test: (s) => /founder|owner/i.test(`${s.role} ${s.division} ${(s.extraRoles || []).join(' ')}`) }
        : /\bpengurus\b/i.test(lower)
          ? { label: 'Pengurus', test: (s) => /pengurus/i.test(`${s.role} ${s.division} ${(s.extraRoles || []).join(' ')}`) }
          : /\bstreamer\b/i.test(lower)
            ? { label: 'Official Streamer', test: (s) => /streamer/i.test(`${s.role} ${s.division} ${(s.extraRoles || []).join(' ')}`) }
            : /\bdev(?:eloper)?\b/i.test(lower)
              ? { label: 'Developer', test: (s) => /dev/i.test(`${s.role} ${s.division} ${(s.extraRoles || []).join(' ')}`) }
              : /\badmin\b/i.test(lower)
                ? { label: 'Admin', test: (s) => /admin/i.test(`${s.role} ${s.division} ${(s.extraRoles || []).join(' ')}`) }
                : { label: 'Semua Tim Pengelola', test: () => true };
    const matched = staffList.filter(roleFilter.test);
    const lines = matched.map(
      (s) => `• **${s.name}** — ${s.role}${s.extraRoles?.length ? ` (+${s.extraRoles.join(', ')})` : ''} | ID: \`${s.discordId || '-'}\``
    );
    const reply = matched.length > 0
      ? `Daftar **${roleFilter.label}** aktif di D1 saat ini (**${matched.length} orang**):\n${lines.join('\n')}`
      : `Saat ini belum ada personel dengan jabatan **${roleFilter.label}** di data Tim Pengelola.`;
    return { reply, providerUsed: 'D1SnapshotAnalyzer', modelUsed: 'live-d1-staff-v1', providerBadge: 'Live D1 Snapshot • Data Staff' };
  }

  // 3. Voucher / Kode Streamer aktif
  if (/\b(?:voucher|kupon|kode\s*(?:promo|streamer|referral))\b/i.test(lower)) {
    const vouchers = (Array.isArray(snapshot.vouchers) ? snapshot.vouchers : []).filter((v) => v.is_active);
    const lines = vouchers.map(
      (v) => `• **${v.code}** — ${v.discount_type === 'fixed' ? `Rp ${Number(v.discount_value).toLocaleString('id-ID')}` : `${v.discount_value}%`}${v.streamer_name ? ` (Streamer: ${v.streamer_name})` : ''} | Terpakai ${v.used_count}${v.max_uses > 0 ? `/${v.max_uses}` : 'x'}`
    );
    const reply = vouchers.length > 0
      ? `Ada **${vouchers.length} kode voucher aktif** di D1:\n${lines.join('\n')}`
      : 'Belum ada kode voucher atau kode referral streamer yang sedang aktif di D1.';
    return { reply, providerUsed: 'D1SnapshotAnalyzer', modelUsed: 'live-d1-vouchers-v1', providerBadge: 'Live D1 Snapshot • Voucher' };
  }

  // 4. Kendaraan yang sedang Diskon / Flash Sale
  if (/\b(?:diskon|flash\s*sale|promo)\b/i.test(lower)) {
    const promos = (Array.isArray(snapshot.vehicles) ? snapshot.vehicles : []).filter((v) => v.discountPercent > 0 || v.isFlashSale);
    const lines = promos.map(
      (v) => `• **${v.name}** (${v.category}): ${v.isFlashSale ? '⚡ Flash Sale ' : ''}Diskon ${v.discountPercent}% → **Rp ${Number(v.price).toLocaleString('id-ID')}** (normal Rp ${Number(v.originalPrice).toLocaleString('id-ID')})`
    );
    const reply = promos.length > 0
      ? `Saat ini ada **${promos.length} kendaraan** dalam promo:\n${lines.slice(0, 12).join('\n')}${promos.length > 12 ? `\n...dan ${promos.length - 12} unit lainnya.` : ''}`
      : 'Tidak ada kendaraan yang sedang dalam promo diskon atau Flash Sale saat ini.';
    return { reply, providerUsed: 'D1SnapshotAnalyzer', modelUsed: 'live-d1-promo-v1', providerBadge: 'Live D1 Snapshot • Promo' };
  }

  // 5. Status 11 Fraksi Whitelist
  if (/\b(?:fraksi|faction|instansi|bisnis|rekrutmen)\b/i.test(lower)) {
    const facs = Array.isArray(snapshot.factions) ? snapshot.factions : [];
    const open = facs.filter((f) => /open/i.test(f.status));
    const closed = facs.filter((f) => !/open/i.test(f.status));
    const reply = [
      `Status **11 Fraksi & Bisnis** D1 (Badside Import: **${snapshot.badsideStatus || 'Open Import'}**):`,
      `• **Open Recruitment (${open.length})**: ${open.map((f) => f.name).join(', ') || 'Tidak ada'}`,
      `• **Tutup (${closed.length})**: ${closed.map((f) => f.name).join(', ') || 'Tidak ada'}`,
    ].join('\n');
    return { reply, providerUsed: 'D1SnapshotAnalyzer', modelUsed: 'live-d1-factions-v1', providerBadge: 'Live D1 Snapshot • Fraksi' };
  }

  return null;
}

function tryUnderspecifiedCommandClarification(message, siteData, activeDraft) {
  if (activeDraft?.pendingPayload?.operations?.length) return null;
  const q = normalizeAdminCommandText(String(message || '').trim());
  const lower = q.toLowerCase();
  if (!q || /\?$/.test(q)) return null;

  // 1. Tambah mobil/kendaraan baru tanpa menyebut nama atau harga
  if (
    /^(?:tolong\s+|coba\s+|minta\s+)?(?:tambah(?:in|kan)?|buat(?:in|kan)?|bikin(?:in)?|input|masukk?an)\s+(?:mobil|kendaraan|motor|pesawat|kapal)(?:\s+baru)?(?:\s+dong|\s+ya|\s+min)?$/i.test(lower)
  ) {
    return {
      reply: 'Siap! Untuk menambahkan kendaraan baru ke katalog, saya butuh **nama kendaraan**, **kategori**, dan **harganya** ya. Jumlah slotnya mau dibikin terbatas atau unlimited?',
      clarificationSuggestions: [
        'Tambah kendaraan Sultan RS kategori Super Car harga 250000 slot 2',
        'Tambah kendaraan Maverick kategori Air Vehicle harga 400000 slot 1',
      ],
    };
  }

  // 2. Buat voucher tanpa kode
  if (/^(?:tolong\s+|coba\s+)?(?:buat(?:in|kan)?|bikin(?:in)?|tambah(?:in|kan)?)\s+(?:kode\s*)?(?:voucher|kupon|promo\s*streamer)(?:\s+baru)?(?:\s+dong|\s+ya)?$/i.test(lower)) {
    return {
      reply: 'Boleh! Sebutkan **kode voucher** yang diinginkan beserta **besaran diskon** (% atau nominal Rp) dan nama streamer jika ini kode referral.',
      clarificationSuggestions: [
        'Buat kode voucher STREAMER10 diskon 10% untuk streamer',
        'Buat kode voucher GAJIAN20 diskon 20% maksimal 50 pemakaian',
      ],
    };
  }

  // 3. Angkat/tambah staff tanpa Discord ID atau nama
  if (/^(?:tolong\s+|coba\s+)?(?:tambah(?:in|kan)?|angkat|masukk?an|rekrut)\s+(?:staff|helper|admin|moderator|pengurus|streamer)(?:\s+baru)?(?:\s+dong|\s+ya)?$/i.test(lower)) {
    return {
      reply: 'Siap! Sebutkan **Discord ID (17-20 digit)** atau **nama lengkap**, serta **jabatan/role** yang ingin diberikan.',
      clarificationSuggestions: [
        'Angkat discord id 1578763567396687894 jadi Staff & Helper',
        'Angkat Budi (Discord ID 123456789012345678) jadi Pengurus',
      ],
    };
  }

  // 4. Tambah donatur/top spender tanpa nama/nominal
  if (/^(?:tolong\s+|coba\s+)?(?:tambah(?:in|kan)?|catat|input)\s+(?:donatur|top\s*spender|donasi)(?:\s+baru)?(?:\s+dong|\s+ya)?$/i.test(lower)) {
    return {
      reply: 'Siap catat ke Hall of Fame! Sebutkan **Nama IC** (atau Discord ID) donatur beserta **nominal donasinya** dan apakah masuk periode **bulan ini** atau **all-time**.',
      clarificationSuggestions: [
        'Tambah donatur Budi 500000 bulan ini',
        'Set top spender Sultan_Rafi 1500000 all time',
      ],
    };
  }

  return null;
}

async function runAiRequest(request, env, { forcedMode = null } = {}) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Format JSON tidak valid.' }, 400);
  }

  const rawMessage = String((body && body.message) || '');
  const message = rawMessage.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 4000);
  const mode = forcedMode || (body && body.mode === 'admin' ? 'admin' : 'public');
  const copilotStage = String(body?.copilotMode || body?.stage || '').toLowerCase() === 'execute' ? 'execute' : 'preview';

  if (!message && !(mode === 'admin' && copilotStage === 'execute')) {
    return jsonResponse({ success: false, message: 'Pesan tidak boleh kosong.' }, 400);
  }

  // =========================================================================
  // MODE ADMIN: AI CMS COPILOT (VERIFIKASI SESI ADMIN + 2-STAGE PREVIEW/EXECUTE)
  // =========================================================================
  if (mode === 'admin') {
    if (!isAllowedOriginRequest(request)) {
      return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
    }

    const trustedSiteData = await loadLatestSiteData(request, env, null, { includeAdminData: true });
    const authCheck = await verifyAdminSession(request, body, env);
    if (!authCheck.ok) {
      return jsonResponse({ success: false, message: authCheck.message }, authCheck.status);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif; aksi Copilot tidak dapat dieksekusi.' }, 503);
    }

    const siteData = trustedSiteData || getDefaultSiteData();
    const adminUserId = String(authCheck.payload?.discordId || authCheck.payload?.username || 'admin');
    const requesterIsFounder = isTokenFounder(authCheck.payload, env);
    const actorProfile = {
      ...(await getStaffProfileForDiscordId(authCheck.payload?.discordId, env)),
      discordId: String(authCheck.payload?.discordId || adminUserId),
      username: String(authCheck.payload?.username || 'Admin'),
    };
    const financePerm = await getUserFinancePermission(authCheck.payload?.discordId, env);

    // -----------------------------------------------------------------------
    // TAHAP 2 (EXECUTE): Hanya berjalan saat Admin menekan "ACC & Jalankan"
    // -----------------------------------------------------------------------
    if (copilotStage === 'execute') {
      const pendingOps = Array.isArray(body?.pendingPayload?.operations) ? body.pendingPayload.operations : [];
      if (pendingOps.length === 0) {
        return jsonResponse({ success: false, message: 'Payload draft perubahan tidak ditemukan atau kosong.' }, 400);
      }

      if (!requesterIsFounder && pendingOps.some((op) => op?.action === 'set_discord_role')) {
        return jsonResponse({
          success: false,
          message: 'Hanya Owner / Founder (odyssia, Allegrio, Abbasta) yang dapat mengubah hak akses Admin Discord.',
        }, 403);
      }

      const financeOps = pendingOps.filter((op) => op?.action === 'record_finance_transaction');
      const cmsOps = pendingOps.filter((op) => op?.action !== 'record_finance_transaction');
      if (financeOps.length > 0 && !financePerm.canAccess) {
        return jsonResponse({
          success: false,
          message: 'Akses ditolak. Hanya Founder, Developer, atau Admin yang dapat mencatat transaksi Buku Kas.',
        }, 403);
      }

      const executedActions = [];
      const financeChanges = [];
      let updatedData = JSON.parse(JSON.stringify(siteData));
      let taughtKnowledge = null;

      try {
        for (const fop of financeOps) {
          if (fop.category === 'Saldo Awal Kas' && !financePerm.isFinanceApprover) {
            return jsonResponse({
              success: false,
              message: 'Hanya Founder atau Developer yang dapat mencatat Saldo Awal Kas.',
            }, 403);
          }
          const actorName = `${authCheck.payload?.username || 'Admin'} (${financePerm.roleLabel || 'Staff'})`;
          const status = financePerm.isFinanceApprover ? 'approved' : 'pending';
          const created = await createFinanceTransaction(env.DB, {
            type: fop.type === 'income' ? 'income' : 'expense',
            category: fop.category || 'Operasional Lainnya',
            title: fop.title || 'Transaksi Kas via AI Copilot',
            amount: Number(fop.amount) || 0,
            description: fop.description || 'Dicatat melalui LogHorizon AI Copilot',
            status,
            submitted_by_id: authCheck.payload?.discordId || adminUserId,
            submitted_by_name: actorName,
            approved_by_id: status === 'approved' ? (authCheck.payload?.discordId || adminUserId) : '',
            approved_by_name: status === 'approved' ? actorName : '',
            month_key: getJakartaMonthKey(),
          });
          financeChanges.push(
            `Buku Kas (${created.status === 'approved' ? 'Auto-ACC' : 'Pending ACC'}): ${created.type === 'income' ? '+' : '-'}Rp ${created.amount.toLocaleString('id-ID')} [${created.category}] ${created.title}`
          );
          executedActions.push({
            action: 'RECORD_FINANCE_TRANSACTION',
            message: `${created.title} (Rp ${created.amount.toLocaleString('id-ID')})`,
          });
        }

        if (cmsOps.length > 0) {
          if (cmsOps.every(isDirectCmsOperation)) {
            const execution = await executeDirectAdminOperations({
              db: env.DB,
              siteData: updatedData,
              operations: cmsOps,
              env,
              adminUserId,
              requesterIsFounder,
              actorProfile,
            });
            updatedData = execution.updatedData || updatedData;
            executedActions.push(...(execution.executedActions || []));
            const kbOp = cmsOps.find((op) => op.action === 'add_ai_knowledge');
            if (kbOp) {
              taughtKnowledge = { topic: kbOp.topic, content: kbOp.content };
            }
          } else {
            updatedData = await enrichUpdatedStaffProfiles(applyPatchOperations(updatedData, cmsOps), env);
            await saveSiteDataToDb(env.DB, updatedData);
            updatedData = (await getSiteDataFromDb(env.DB)) || updatedData;
            executedActions.push({
              action: resolveCanonicalActionType(cmsOps),
              message: String(body?.summary || 'Perubahan CMS diterapkan ke Database D1.'),
            });
          }
        }
      } catch (error) {
        console.error('[ai-chat] Execute draft failed:', error);
        return jsonResponse({ success: false, message: error?.message || 'Gagal mengeksekusi perubahan ke Database D1.' }, 400);
      }

      const changes = [...financeChanges, ...computeDetailedChanges(siteData, updatedData)];
      const changelogUpdated = cmsOps.some((op) => ['create_server_update', 'update_server_update', 'delete_server_update'].includes(op?.action));
      const bugReportsUpdated = cmsOps.some((op) => ['update_bug_report', 'reply_bug_report', 'bulk_update_bug_reports'].includes(op?.action));
      const knowledgeUpdated = cmsOps.some((op) => ['add_ai_knowledge', 'delete_ai_knowledge'].includes(op?.action));
      const vouchersUpdated = cmsOps.some((op) => ['upsert_voucher', 'delete_voucher'].includes(op?.action));
      const eventsUpdated = cmsOps.some((op) => ['upsert_event', 'delete_event'].includes(op?.action));
      const galleryUpdated = cmsOps.some((op) => ['upsert_gallery', 'delete_gallery'].includes(op?.action));
      const replyText = String(body?.summary || executedActions.map((a) => a.message).join('; ') || 'Perubahan berhasil dieksekusi ke Database D1.');
      try {
        await recordAdminAuditLog(env.DB, {
          actorDiscordId: actorProfile?.discordId || adminUserId,
          actorName: actorProfile?.username || 'Admin',
          actorRole: requesterIsFounder ? 'Founder' : (actorProfile?.staffRole || 'Admin'),
          actionType: 'AI_COPILOT_EXEC',
          target: executedActions.map((a) => a.action).join(',').slice(0, 120) || 'COPILOT',
          summary: replyText,
          source: 'ai_copilot',
        });
      } catch (logErr) {
        console.error('[ai-chat] Audit log failed:', logErr?.message || logErr);
      }
      let logId = null;
      try {
        logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: `[ACC EXECUTE] ${replyText}`.slice(0, 1000),
          response: replyText,
          providerUsed: 'D1ActionExecutor:Approved',
        });
      } catch (chatLogErr) {
        console.warn('[ai-chat] logAiChat skipped:', chatLogErr?.message || chatLogErr);
      }

      return jsonResponse({
        success: true,
        mode: 'execute',
        actionExecuted: true,
        draftId: String(body?.draftId || ''),
        reply: replyText,
        executedActions,
        changes,
        updatedData,
        ...(changelogUpdated ? { changelogUpdated: true } : {}),
        ...(bugReportsUpdated ? { bugReportsUpdated: true } : {}),
        ...(knowledgeUpdated ? { knowledgeUpdated: true } : {}),
        ...(vouchersUpdated ? { vouchersUpdated: true } : {}),
        ...(eventsUpdated ? { eventsUpdated: true } : {}),
        ...(galleryUpdated ? { galleryUpdated: true } : {}),
        ...(taughtKnowledge ? { taughtKnowledge } : {}),
        ...(financeChanges.length > 0 ? { financeRecorded: true } : {}),
        logId,
        providerUsed: 'D1ActionExecutor',
        providerBadge: 'LogHorizon AI · D1 Executed',
      });
    }

    // -----------------------------------------------------------------------
    // TAHAP 1 (PREVIEW): Analisis Intent + Merge ActiveDraft (Tanpa Mutasi D1)
    // -----------------------------------------------------------------------
    const activeDraft = body?.activeDraft && typeof body.activeDraft === 'object' ? body.activeDraft : null;

    // Perintah "Teach AI": "Pelajari bahwa...", "Ingat aturan baru: ...", "Ajari AI kalau..."
    const teachMatch = message.match(
      /^(?:pelajari(?:\s+bahwa)?|ingat(?:\s+aturan(?:\s+baru)?)?|ajari\s+ai(?:\s+kalau|\s+bahwa)?|catat\s+di\s+memori(?:\s+ai)?)[:\s]+(.+)$/i
    );
    if (teachMatch && teachMatch[1]) {
      const learnedText = teachMatch[1].trim();
      const topic = learnedText.split(/[.!?\n]/)[0].slice(0, 90) || 'Catatan Admin';
      const ops = [{ action: 'add_ai_knowledge', topic, content: learnedText, category: 'admin_taught' }];
      const replyText = `Siap! Saya menyiapkan draft pengetahuan baru untuk Memori AI D1: "${topic}". Silakan tinjau, revisi lewat chat, atau klik ACC & Jalankan untuk menyimpan.`;
      const draftAction = await buildDraftActionPreview({
        db: env.DB,
        siteData,
        operations: ops,
        env,
        activeDraft,
        isRevision: Boolean(activeDraft?.actionType === 'ADD_AI_KNOWLEDGE'),
        reply: replyText,
      });
      return jsonResponse({
        success: true,
        mode: 'preview',
        responseMode: 'ACTION_PREVIEW',
        requiresApproval: true,
        actionExecuted: false,
        reply: replyText,
        replyMessage: replyText,
        clarificationSuggestions: [],
        draftAction,
        operations: ops,
        providerUsed: 'D1MemoryPreview',
        providerBadge: 'Preview Draf • Menunggu ACC',
      });
    }

    const [knowledgeRows, recentLogs, liveVouchers, liveBugReports, financeContext] = await Promise.all([
      getRelevantKnowledge(env.DB, message, 6),
      getRecentChatLogs(env.DB, { roleType: 'admin', userId: adminUserId, limit: 15 }),
      getVouchersFromDb(env.DB).catch(() => []),
      getBugReportsFromDb(env.DB, { limit: 30 }).catch(() => []),
      financePerm.canAccess && env.DB
        ? Promise.all([
            getFinanceSummaryFromDb(env.DB, { monthKey: getJakartaMonthKey() }),
            getFinanceTransactionsFromDb(env.DB, { limit: 10 }),
          ])
            .then(([finSummary, finRecent]) => ({
              netBalance: finSummary.netBalance,
              monthKey: finSummary.currentMonthKey,
              monthIncome: finSummary.periodIncome,
              monthExpense: finSummary.periodExpense,
              allTimeIncome: finSummary.allTimeIncome,
              allTimeExpense: finSummary.allTimeExpense,
              pendingCount: finSummary.pendingCount,
              categoryBreakdown: finSummary.categoryBreakdown,
              recentTransactions: finRecent.map((t) => `${t.type === 'income' ? '+' : '-'}Rp${t.amount} [${t.category}] ${t.title} (${t.status})`),
            }))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const liveSnapshot = await buildLiveDatabaseSnapshot({
      db: env.DB,
      siteData,
      financeContext,
      knowledgeRows,
      vouchers: liveVouchers,
      bugReports: liveBugReports,
    });

    // Instant finance balance/summary query for authorized finance roles
    if (
      financeContext &&
      /\b(?:saldo\s*kas|buku\s*kas|rekap\s*(?:kas|keuangan)|laporan\s*keuangan|total\s*(?:pemasukan|pengeluaran)|uang\s*kas)\b/i.test(message) &&
      !/\b(?:catat|tambah|input|masukkan|buat)\b/i.test(message)
    ) {
      const fmt = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;
      const topCats = (financeContext.categoryBreakdown || [])
        .slice(0, 4)
        .map((c) => `• ${c.category}: ${fmt(c.total)} (${c.percent}%)`)
        .join('\n');
      const replyText = [
        `Ringkasan Buku Kas LogHorizon City (${financeContext.monthKey}):`,
        `• Saldo Kas Bersih: ${fmt(financeContext.netBalance)}`,
        `• Pemasukan Bulan Ini: +${fmt(financeContext.monthIncome)} (All-Time: ${fmt(financeContext.allTimeIncome)})`,
        `• Pengeluaran Bulan Ini: -${fmt(financeContext.monthExpense)} (All-Time: ${fmt(financeContext.allTimeExpense)})`,
        `• Pengajuan Pending ACC: ${financeContext.pendingCount} transaksi`,
        topCats ? `\nPengeluaran per Kategori Bulan Ini:\n${topCats}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: replyText,
        providerUsed: 'D1FinanceEngine',
      });
      return jsonResponse({
        success: true,
        mode: 'preview',
        responseMode: 'CHAT',
        requiresApproval: false,
        reply: replyText,
        replyMessage: replyText,
        clarificationSuggestions: [],
        conversationOnly: true,
        operations: [],
        logId,
        providerUsed: 'D1FinanceEngine',
        modelUsed: 'finance-summary-v1',
        providerBadge: 'LogHorizon AI (Buku Kas)',
      });
    }

    // Instant live bug reports query (without RPT-xxxx mutation)
    if (
      !/\bRPT-\d+\b/i.test(message) &&
      (/\b(?:cek|lihat|daftar|tampilkan|list|status|berapa|pantau)\b.*\b(?:laporan\s*bug|bug\s*report|tiket\s*bug|laporan\s*warga)\b/i.test(message) ||
        /\blaporan\s*bug\s*(?:terbaru|masuk|aktif|open)\b/i.test(message))
    ) {
      const bugList = Array.isArray(liveBugReports) ? liveBugReports : [];
      const openCnt = liveSnapshot.bugReports.counts.open;
      const inProgCnt = liveSnapshot.bugReports.counts.inProgress;
      const devCnt = liveSnapshot.bugReports.counts.escalated;
      const lines = bugList.slice(0, 6).map(
        (r) => `• ${r.ticket_code} [${r.status}] (${r.priority} • ${r.category}): "${r.title}" oleh @${r.user_discord_name || '-'}${r.handled_by_name ? ` — Ditangani: ${r.handled_by_name}` : ''}`
      );
      const replyText = bugList.length > 0
        ? `Ringkasan Pusat Laporan Bug D1 (${openCnt} OPEN, ${inProgCnt} Diproses, ${devCnt} Eskalasi Dev):\n${lines.join('\n')}\n\nKetik contoh: "ubah status tiket ${bugList[0].ticket_code} jadi selesai" atau buka tab Laporan & Bug untuk membalas.`
        : 'Saat ini belum ada tiket laporan bug warga yang tercatat di Database D1.';
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: replyText,
        providerUsed: 'D1BugTrackerEngine',
      });
      return jsonResponse({
        success: true,
        mode: 'preview',
        responseMode: 'CHAT',
        requiresApproval: false,
        reply: replyText,
        replyMessage: replyText,
        clarificationSuggestions: [],
        conversationOnly: true,
        operations: [],
        logId,
        providerUsed: 'D1BugTrackerEngine',
        modelUsed: 'bug-summary-v1',
        providerBadge: 'LogHorizon AI (Bug Tracker)',
      });
    }

    // Analytical read-only questions answered directly from Live D1 Snapshot
    const analyticalMatch = !activeDraft ? tryAnalyticalDbQuestion(message, liveSnapshot) : null;
    if (analyticalMatch) {
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: analyticalMatch.reply,
        providerUsed: analyticalMatch.providerUsed,
      });
      return jsonResponse({
        success: true,
        mode: 'preview',
        responseMode: 'CHAT',
        requiresApproval: false,
        reply: analyticalMatch.reply,
        replyMessage: analyticalMatch.reply,
        clarificationSuggestions: [],
        conversationOnly: true,
        operations: [],
        logId,
        providerUsed: analyticalMatch.providerUsed,
        modelUsed: analyticalMatch.modelUsed,
        providerBadge: analyticalMatch.providerBadge,
      });
    }

    // Clarify underspecified creation commands instead of guessing prices/IDs
    const clarifyMatch = tryUnderspecifiedCommandClarification(message, siteData, activeDraft);
    if (clarifyMatch) {
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: clarifyMatch.reply,
        providerUsed: 'SmartClarifyEngine',
      });
      return jsonResponse({
        success: true,
        mode: 'preview',
        responseMode: 'CLARIFY',
        requiresApproval: false,
        reply: clarifyMatch.reply,
        replyMessage: clarifyMatch.reply,
        clarificationSuggestions: clarifyMatch.clarificationSuggestions || [],
        conversationOnly: true,
        operations: [],
        logId,
        providerUsed: 'SmartClarifyEngine',
        modelUsed: 'clarify-v1',
        providerBadge: 'LogHorizon AI · Perlu Klarifikasi',
      });
    }

    const compactSummary = liveSnapshot;

    const activeDraftContext = activeDraft?.pendingPayload?.operations?.length
      ? `\nActive Pending Draft (WAITING ADMIN ACC — MERGE REVISIONS INTO THIS DRAFT UNLESS ADMIN STARTS AN UNRELATED COMMAND): ${JSON.stringify({
          actionType: activeDraft.actionType,
          targetId: activeDraft.targetId,
          summary: activeDraft.summary,
          revisionCount: activeDraft.revisionCount || 0,
          pendingOperations: activeDraft.pendingPayload.operations,
        })}`
      : '';

    const smartCopilotSystemPrompt = `Kamu adalah "LogHorizon AI CMS Copilot" (Smart Co-Pilot & Omni-Action Agent), asisten cerdas pengelola website LogHorizon City (logcity.web.id) yang terhubung langsung ke Live Database Cloudflare D1.
KELUARKAN SELALU JSON VALID MURNI TANPA MARKDOWN DENGAN SKEMA 3-MODE BERIKUT:
{
  "responseMode": "CHAT" | "CLARIFY" | "ACTION_PREVIEW",
  "replyMessage": "Jawaban bahasa Indonesia santai, komunikatif, cerdas, dan langsung ke inti",
  "clarificationSuggestions": ["contoh lanjutan singkat (hanya diisi jika responseMode == CLARIFY)"],
  "actions": []
}

ATURAN PENENTUAN MODE (WAJIB DIPATUHI):
1. responseMode = "CHAT":
   - Gunakan saat admin bertanya tentang isi database (analitik, stok slot kendaraan, daftar staff/helper, voucher aktif, bug report, aturan, changelog, keuangan), atau mengobrol biasa.
   - Jawab AKURAT berdasarkan "Live Database D1 Snapshot" di bawah (jangan pernah mengarang ID atau nama item yang tidak ada di snapshot!).
   - "actions" HARUS [].
2. responseMode = "CLARIFY":
   - Gunakan jika admin memberi perintah perubahan tetapi kurang data krusial (misal: "tambahin mobil baru" tanpa nama/harga/kategori, "buat voucher" tanpa kode, "angkat staff" tanpa nama/Discord ID).
   - Tanya balik secara singkat, ramah, dan tawarkan 2 opsi contoh konkrit di "clarificationSuggestions".
   - "actions" HARUS [] (jangan membuat preview palsu saat data belum lengkap).
3. responseMode = "ACTION_PREVIEW":
   - Gunakan saat perintah perubahan sudah jelas (baik 1 aksi maupun MULTI-AKSI serentak dalam array "actions"), atau saat admin merevisi Active Pending Draft.
   - Tulis penjelasan ramah di "replyMessage" mengenai apa yang akan diperbarui (jangan bilang sudah tersimpan karena butuh klik ACC & Jalankan dari admin).
   - Isi array "actions" dengan daftar operasi lengkap memakai nama/ID/kategori akurat dari Live Database Snapshot.

SMART CONTEXT ROUTING:
- PRIORITAS GLOBAL DISCORD: Jika admin menyebut "ganti link dc keseluruhan", "ganti link join dc", "ubah link discord", atau menyertakan URL discord.gg/discord.com/invite, WAJIB gunakan GLOBAL_SETTINGS_UPDATE (discordInviteUrl).
- MULTI-AKSI: Satu perintah boleh dan HARUS menghasilkan lebih dari satu item di "actions" bila menyentuh lebih dari satu target/modul sekaligus.
- REVISI DRAFT: Jika ada Active Pending Draft dan admin mengirim revisi lanjutan, gabungkan perubahan tersebut ke array "actions" yang lengkap.
- Toleransi bahasa santai dan typo ringan ("hlper" -> "Staff & Helper", "moderator" -> "Head Staff & Helper").

SUPPORTED UNIFIED ACTION TYPES:
1. GLOBAL_SETTINGS_UPDATE: discordInviteUrl, serverIp ("ip:port"), serverMode, serverName, heroVideoActive, heroVideoUrl, pcClientUrl, androidLauncherUrl, voicePluginUrl, bannerActive, bannerText, bannerLink, discordUpdateChannelId (1575522888981946473), discordUpdateWebhookUrl, webhookBugReport, webhookPromo.
2. VEHICLE_UPSERT / VEHICLE_DELETE: operation ("update"|"add"|"delete"|"reset_slots"|"set_all_price"), vehicleName (or name), modelId, category ("Super Car"|"Air Vehicle"|"Boats"|"SUV & Offroad"|"Kendaraan Darat"), price, sold, maxSlot, isUnlimited, description, image.
3. VEHICLE_BULK_PROMO: targetCategory ("Super Car"|"Air Vehicle"|"Boats"|"SUV & Offroad"|"Kendaraan Darat"|"ALL"), vehicleName (for single unit), modelId (optional numeric ID for single unit), discountType ("percent"|"fixed"), discountPercent (1-90 or 0 to reset), discountAmount (Rupiah cut if discountType=="fixed", e.g. 25000), isFlashSale (boolean), durationHours (number, e.g. 6), clearPromo (boolean).
4. STAFF_UPSERT / STAFF_DELETE: operation ("upsert"|"delete"), discordId, displayName, role ("Founder"|"Lead Developer"|"Developer"|"Head Admin"|"Admin"|"Head Staff & Helper"|"Pengurus"|"Staff & Helper"|"Official Streamer"), division, extraRoles (array of roles), streamUrl.
5. FACTION_UPDATE: factionName (or "ALL" / "Badside"), open (boolean), status, description, category, newName.
6. CHANGELOG_CREATE / CHANGELOG_UPDATE / CHANGELOG_DELETE: id (if edit/delete), version, title, category ("Server & Gameplay"|"Website & Portal"|"Perbaikan Bug"|"Event Kota"), highlights (array of strings), is_pinned (boolean), postToDiscord (boolean, default true on create).
7. ANNOUNCEMENT_UPDATE: target ("popup"|"banner"), active (boolean), badge, title, message (or text), ctaText, ctaUrl, link.
8. TOP_SPENDER_UPSERT: operation ("add"|"set"|"delete"|"remove_examples"|"clear_all"), nama_ic, discordId, amount, period ("monthly"|"all_time").
9. VOUCHER_UPSERT: operation ("upsert"|"delete"), id (if delete), code, promo_type ("streamer"|"promo"), streamer_name, discount_type ("percent"|"fixed"), discount_value, bonus_item, max_uses, is_active (boolean), expires_at.
10. BUG_REPORT_ACTION: ticketCode ("RPT-1001" or "ALL" with operation:"bulk_close"), status ("OPEN"|"IN_PROGRESS"|"ESCALATED_TO_DEV"|"RESOLVED"|"REJECTED"), priority ("Normal"|"Penting"|"Kritis"), assignTo (staff name/ID), claim (boolean), filterStatus, filterCategory, message / replyMessage.
11. CONTENT_FAQ_RULES_UPDATE: target ("faq"|"cityRules"|"criminalRules"|"rpGlossary"|"gallery"|"knowledge"), operation ("upsert"|"delete"), (faq: question & answer | rules/glossary: code, title, description | gallery: id, title, caption, image, tag | knowledge: id, topic, content, category).
${financePerm.canAccess ? '12. FINANCE_RECORD: type ("income"|"expense"), category, title, amount, description.' : ''}${activeDraftContext}

Live Database D1 Snapshot:
${JSON.stringify(compactSummary)}`;
    const adminUserPrompt = `PESAN / PERINTAH ADMIN:\n${message}`;
    const clientHistory = Array.isArray(body?.historyMessages)
      ? body.historyMessages
          .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
          .slice(-15)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
      : [];
    const historyMessages = clientHistory.length > 0
      ? clientHistory
      : recentLogs.slice(-8).flatMap((l) => [
          { role: 'user', content: String(l.prompt || '').slice(0, 600) },
          { role: 'assistant', content: String(l.response || '').slice(0, 600) },
        ]);

    const actionMessage = normalizeAdminCommandText(message);

    // 1) Cek apakah pesan adalah revisi iteratif atas activeDraft yang menunggu ACC
    if (activeDraft) {
      const revisionMatch = tryApplyRevisionToActiveDraft(message, activeDraft, siteData);
      if (revisionMatch && Array.isArray(revisionMatch.operations) && revisionMatch.operations.length > 0) {
        if (!requesterIsFounder && revisionMatch.operations.some((op) => op.action === 'set_discord_role')) {
          return jsonResponse({ success: false, message: 'Hanya Owner / Founder yang dapat mengubah hak akses Admin Discord.' }, 403);
        }
        try {
          const draftAction = await buildDraftActionPreview({
            db: env.DB,
            siteData,
            operations: revisionMatch.operations,
            env,
            activeDraft,
            isRevision: true,
            reply: revisionMatch.reply,
          });
          const logId = await logAiChat(env.DB, {
            roleType: 'admin',
            userId: adminUserId,
            prompt: message,
            response: revisionMatch.reply,
            providerUsed: 'RevisionMergeEngine',
          });
          return jsonResponse({
            success: true,
            mode: 'preview',
            responseMode: 'ACTION_PREVIEW',
            requiresApproval: true,
            actionExecuted: false,
            reply: revisionMatch.reply,
            replyMessage: revisionMatch.reply,
            clarificationSuggestions: [],
            draftAction,
            operations: revisionMatch.operations,
            logId,
            providerUsed: 'RevisionMergeEngine',
            providerBadge: 'Revisi Draf • Menunggu ACC',
          });
        } catch (error) {
          return jsonResponse({ success: false, message: error?.message || 'Revisi tidak dapat diterapkan ke draf.' }, 400);
        }
      }
    }

    // 2) Local deterministic parser (PREVIEW MODE ONLY — zero D1 writes!)
    const localMatch = tryLocalAdminCommand(actionMessage, siteData, env, historyMessages);
    if (localMatch) {
      if (localMatch.conversationOnly) {
        const logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: message,
          response: localMatch.reply,
          providerUsed: 'LocalRuleEngine',
        });
        return jsonResponse({
          success: true,
          mode: 'preview',
          responseMode: 'CHAT',
          requiresApproval: false,
          reply: localMatch.reply,
          replyMessage: localMatch.reply,
          clarificationSuggestions: [],
          conversationOnly: true,
          operations: [],
          logId,
          providerUsed: 'LocalRuleEngine',
          modelUsed: 'local-greeting-v1',
          providerBadge: 'LogHorizon AI (Status)',
        });
      }

      if (!requesterIsFounder && localMatch.operations.some((op) => op.action === 'set_discord_role')) {
        return jsonResponse(
          { success: false, message: 'Hanya Owner / Founder (odyssia, Allegrio, Abbasta) yang dapat mengubah hak akses Admin Discord.' },
          403
        );
      }

      try {
        const draftAction = await buildDraftActionPreview({
          db: env.DB,
          siteData,
          operations: localMatch.operations,
          env,
          activeDraft,
          isRevision: false,
          reply: localMatch.reply,
        });
        const previewReply = `${localMatch.reply || 'Rencana perubahan siap ditinjau.'} Klik ACC & Jalankan untuk menerapkan ke Database D1, atau ketik revisi jika ada yang ingin diubah.`;
        const logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: message,
          response: previewReply,
          providerUsed: 'LocalRuleEngine:Preview',
        });
        return jsonResponse({
          success: true,
          mode: 'preview',
          responseMode: 'ACTION_PREVIEW',
          requiresApproval: true,
          actionExecuted: false,
          reply: previewReply,
          replyMessage: previewReply,
          clarificationSuggestions: [],
          draftAction,
          operations: localMatch.operations,
          logId,
          providerUsed: 'LocalRuleEngine',
          modelUsed: 'deterministic-preview-v1',
          providerBadge: 'Preview Draf • Menunggu ACC',
        });
      } catch (error) {
        console.error('[ai-chat] Preview local action failed:', error);
        return jsonResponse({ success: false, message: error?.message || 'Perintah tidak dapat disiapkan menjadi draf.' }, 400);
      }
    }

    const conversationMode = !activeDraft && !isCmsChangeRequest(message);
    const aiRes = await routeAiRequest({
      systemPrompt: smartCopilotSystemPrompt,
      userPrompt: adminUserPrompt,
      historyMessages,
      requireJson: true,
      env,
    });

    let parsed = null;
    if (aiRes.ok) {
      try {
        parsed = extractJsonFromText(aiRes.text);
      } catch {}
      const structuredActions = normalizeStructuredActions(parsed, siteData);
      if (structuredActions) {
        parsed = { ...parsed, operations: structuredActions };
      }

      if (parsed && Array.isArray(parsed.operations) && parsed.operations.length > 0) {
        if (!requesterIsFounder && parsed.operations.some((op) => op.action === 'set_discord_role')) {
          return jsonResponse({
            success: false,
            message: 'Hanya Owner / Founder (odyssia, Allegrio, Abbasta) yang dapat mengubah hak akses Admin Discord.',
          }, 403);
        }
        const financeOps = parsed.operations.filter((op) => op?.action === 'record_finance_transaction');
        if (financeOps.length > 0 && !financePerm.canAccess) {
          return jsonResponse({
            success: false,
            message: 'Akses ditolak. Hanya Founder, Developer, atau Admin yang dapat mencatat transaksi Buku Kas.',
          }, 403);
        }
        try {
          const isRev = Boolean(activeDraft?.pendingPayload?.operations?.length);
          const replyText = String(parsed.replyMessage || parsed.reply || 'Rencana perubahan siap ditinjau sebelum diterapkan ke D1.');
          const draftAction = await buildDraftActionPreview({
            db: env.DB,
            siteData,
            operations: parsed.operations,
            env,
            activeDraft,
            isRevision: isRev,
            reply: replyText,
          });
          const logId = await logAiChat(env.DB, {
            roleType: 'admin',
            userId: adminUserId,
            prompt: message,
            response: replyText,
            providerUsed: `${aiRes.providerUsed}:${aiRes.modelUsed}:Preview`,
          });
          return jsonResponse({
            success: true,
            mode: 'preview',
            responseMode: 'ACTION_PREVIEW',
            requiresApproval: true,
            actionExecuted: false,
            reply: replyText,
            replyMessage: replyText,
            clarificationSuggestions: [],
            draftAction,
            operations: parsed.operations,
            logId,
            providerUsed: aiRes.providerUsed,
            modelUsed: aiRes.modelUsed,
            providerBadge: `${aiRes.providerBadge || 'LogHorizon AI'} · Menunggu ACC`,
          });
        } catch (error) {
          console.error('[ai-chat] Build AI preview failed:', error);
          return jsonResponse({ success: false, message: error?.message || 'Draf aksi AI tidak valid.' }, 400);
        }
      }

      if (parsed && parsed.updatedData && typeof parsed.updatedData === 'object' && Array.isArray(parsed.updatedData.vehicles)) {
        const changes = computeDetailedChanges(siteData, parsed.updatedData);
        const replyText = String(parsed.replyMessage || parsed.reply || 'Rencana perubahan disiapkan oleh AI Copilot.');
        const logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: message,
          response: replyText,
          providerUsed: `${aiRes.providerUsed}:${aiRes.modelUsed}`,
        });
        return jsonResponse({
          success: true,
          mode: 'preview',
          responseMode: 'ACTION_PREVIEW',
          reply: replyText,
          replyMessage: replyText,
          clarificationSuggestions: [],
          operations: [],
          updatedData: parsed.updatedData,
          changes,
          logId,
          providerUsed: aiRes.providerUsed,
          modelUsed: aiRes.modelUsed,
          providerBadge: aiRes.providerBadge,
        });
      }

      const rawMode = String(parsed?.responseMode || '').toUpperCase().trim();
      const responseMode = rawMode === 'CLARIFY' ? 'CLARIFY' : 'CHAT';
      const clarificationSuggestions = responseMode === 'CLARIFY' && Array.isArray(parsed?.clarificationSuggestions)
        ? parsed.clarificationSuggestions.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)
        : [];
      const replyText = String(parsed?.replyMessage || parsed?.reply || aiRes.text || '').trim();
      if (replyText) {
        const logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: message,
          response: replyText,
          providerUsed: `${aiRes.providerUsed}:${aiRes.modelUsed}`,
        });
        return jsonResponse({
          success: true,
          mode: 'preview',
          responseMode,
          requiresApproval: false,
          reply: replyText,
          replyMessage: replyText,
          clarificationSuggestions,
          conversationOnly: true,
          operations: [],
          logId,
          providerUsed: aiRes.providerUsed,
          modelUsed: aiRes.modelUsed,
          providerBadge: responseMode === 'CLARIFY'
            ? `${aiRes.providerBadge || 'LogHorizon AI'} · Perlu Klarifikasi`
            : (aiRes.providerBadge || 'LogHorizon AI · Analisis'),
        });
      }
    }

    const providerErrors = formatProviderErrors(aiRes.errors);
    console.error('[ai-chat] All AI providers failed', providerErrors);
    const diagnosticText = providerErrors.length
      ? `\n\nDetail provider:\n- ${providerErrors.join('\n- ')}`
      : '\n\nDetail provider tidak tersedia.';
    if (conversationMode) {
      const reply = `Maaf, saya belum dapat menghubungi penyedia AI untuk menjawab saat ini.${diagnosticText}`;
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: reply,
        providerUsed: 'LocalRuleEngine',
      });
      return jsonResponse({
        success: true,
        responseMode: 'CHAT',
        requiresApproval: false,
        reply,
        replyMessage: reply,
        clarificationSuggestions: [],
        conversationOnly: true,
        logId,
        providerUsed: 'LocalRuleEngine',
        modelUsed: 'provider-error-fallback-v1',
        providerBadge: 'LogHorizon AI (Diagnostics)',
        providerErrors,
      });
    }

    return jsonResponse(
      {
        success: false,
        message:
          `Semua penyedia AI sedang sibuk dan perintah belum dikenali parser lokal. Coba perintah seperti "buat semua kendaraan jadi 70k", "infernus slot 2", "reset semua slot", atau "Pelajari bahwa ...".${diagnosticText}`,
        providerUsed: aiRes.providerUsed,
        modelUsed: aiRes.modelUsed,
        providerBadge: aiRes.providerBadge,
        providerErrors,
        errors: providerErrors,
      },
      503
    );
  }

  // =========================================================================
  // MODE PUBLIC: LOGHORIZON AI GUIDE (ISOLASI KETAT & ZERO-ERROR)
  // =========================================================================
  if (message.length > 500) {
    return jsonResponse({ success: false, message: 'Pertanyaan maksimal 500 karakter.' }, 400);
  }

  const ipAddress = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rateLimit = await consumePublicAiRateLimit(env, ipAddress);
  if (!rateLimit.allowed) {
    return jsonResponse(
      { success: false, message: 'Batas chat tercapai. Coba lagi setelah satu menit.' },
      429,
      { 'Retry-After': String(PUBLIC_AI_WINDOW_SECONDS) }
    );
  }

  const publicUserId = `visitor:${await hashIpAddress(ipAddress)}`;
  const [rawSiteData, knowledgeRows, recentLogs] = await Promise.all([
    loadLatestSiteData(request, env),
    getRelevantKnowledge(env.DB, message, 8),
    getRecentChatLogs(env.DB, { roleType: 'public', userId: publicUserId, limit: 5 }),
  ]);

  const userPlatform = body?.platform === 'Android' ? 'Android' : body?.platform === 'PC' ? 'PC' : '';
  const publicSafeSiteData = { ...removeSensitiveFields(rawSiteData), _learnedKnowledge: knowledgeRows };
  delete publicSafeSiteData.discordUsers;
  delete publicSafeSiteData.registeredUsers;
  delete publicSafeSiteData.donationOrders;
  delete publicSafeSiteData.donationHistory;
  delete publicSafeSiteData.finance;
  if (Array.isArray(publicSafeSiteData.topSpenders)) {
    publicSafeSiteData.topSpenders = publicSafeSiteData.topSpenders.map((spender) =>
      spender?.is_anonymous
        ? { ...spender, nama_ic: 'Anonymous Sultan', discord_username: '', avatar: '' }
        : spender
    );
  }

  const historyMessages = recentLogs.slice(-4).flatMap((l) => [
    { role: 'user', content: String(l.prompt || '').slice(0, 800) },
    { role: 'assistant', content: String(l.response || '').slice(0, 800) },
  ]);

  const aiRes = await routeAiRequest({
    systemPrompt: buildPublicSystemPrompt(publicSafeSiteData, userPlatform),
    userPrompt: message,
    historyMessages,
    requireJson: false,
    env,
  });

  if (aiRes.ok) {
    const logId = await logAiChat(env.DB, {
      roleType: 'public',
      userId: publicUserId,
      prompt: message,
      response: aiRes.text,
      providerUsed: `${aiRes.providerUsed}:${aiRes.modelUsed}`,
    });
    return jsonResponse({
      success: true,
      reply: aiRes.text,
      logId,
      providerUsed: aiRes.providerUsed,
      modelUsed: aiRes.modelUsed,
      providerBadge: aiRes.providerBadge,
    });
  }

  // Fallback ke Smart Local Rule-Based Engine + Knowledge Base D1
  const matchedKb = knowledgeRows.find((k) => {
    const tokens = message.toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length >= 4);
    const hay = `${k.topic} ${k.content}`.toLowerCase();
    return tokens.some((t) => hay.includes(t));
  });
  const fallbackReply = matchedKb
    ? `**${matchedKb.topic}**\n${matchedKb.content}`
    : buildSmartLocalFallback(message, publicSafeSiteData);

  const logId = await logAiChat(env.DB, {
    roleType: 'public',
    userId: publicUserId,
    prompt: message,
    response: fallbackReply,
    providerUsed: 'LocalRuleEngine',
  });

  return jsonResponse({
    success: true,
    reply: fallbackReply,
    logId,
    providerUsed: 'LocalRuleEngine',
    modelUsed: 'rule-based-v1',
    providerBadge: 'LogHorizon AI (Local)',
  });
}

export async function handleAiRequest(request, env, { forcedMode = null } = {}) {
  try {
    return await runAiRequest(request, env, { forcedMode });
  } catch (err) {
    console.error('[ai-chat] Unhandled error:', err);
    return jsonResponse(
      { success: false, message: 'Terjadi kesalahan internal pada layanan AI. Silakan coba lagi.' },
      500
    );
  }
}

export async function onRequestPost({ request, env }) {
  return handleAiRequest(request, env);
}
