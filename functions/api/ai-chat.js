/**
 * LogHorizon City — Cloudflare Pages Function: /api/ai-chat
 * Multi-AI Free Failover Engine (Gemini -> Groq -> Mistral -> OpenRouter -> Workers AI -> Local)
 * dengan isolasi keamanan ketat antara mode "public" dan mode "admin".
 */

import {
  getUserFinancePermission,
  isAllowedOriginRequest,
  isFounderDiscordId,
  isTokenFounder,
  jsonResponse,
  removeSensitiveFields,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  calculateSpenderTier,
  accumulateTopSpenderDonation,
  createFinanceTransaction,
  createServerUpdate,
  getDefaultSiteData,
  getFinanceSummaryFromDb,
  getFinanceTransactionsFromDb,
  getJakartaMonthKey,
  getOfficialVehiclePrice,
  getServerUpdatesFromDb,
  getSiteDataFromDb,
  isUnlimitedVehicleSlot,
  normalizeServerUpdateCategory,
  normalizeServerUpdateHighlights,
  resolveCanonicalStaffRole,
  saveCmsSectionToDb,
  saveSiteDataToDb,
  updateServerUpdate,
  upsertDiscordUser,
  upsertRegisteredUser,
} from '../_db.js';
import { buildLocalGreetingReply, routeAiRequest } from '../_ai-router.js';
import {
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
  const numMatch = lower.match(/(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta)?/);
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
  return /\b(?:ubah(?:kan|lah)?|mengubah|ganti(?:kan)?|atur|set(?:el)?|jadiin|jadi|angkat|jadikan|promosi(?:kan)?|reset|hapus|tambah(?:kan)?|kurangi|naikkan|turunkan|perbarui|update|edit|delete|remove|add|change|clear|publish|simpan|nonaktifkan|aktifkan|make|kirim|pasang|masukkan|terapkan|buka|tutup|ajari|pelajari|ingat|bikin|buatkan|tulis(?:kan)?|rilis|posting|sematkan|pin)\b/i.test(
    normalized
  ) || /\b(?:buat\s+(?:(?:semua|seluruh)\s+)?(?:kendaraan|vehicle|harga|slot|faction|instansi|banner|top spender|staff|pengumuman|popup)|changelog|patch\s*notes?|catatan\s*pembaruan|update\s*kota)\b/i.test(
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
              if (op.category) updated.category = String(op.category);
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

      case 'add_rule': {
        const grp = ['cityRules', 'criminalRules', 'rpGlossary'].includes(op.group) ? op.group : 'cityRules';
        if (!next.rules) next.rules = { cityRules: [], criminalRules: [], rpGlossary: [] };
        if (!Array.isArray(next.rules[grp])) next.rules[grp] = [];
        const item =
          grp === 'rpGlossary'
            ? { title: String(op.title || 'Istilah Baru'), description: String(op.description || '') }
            : { code: String(op.code || 'NEW'), title: String(op.title || 'Aturan Baru'), description: String(op.description || '') };
        next.rules[grp].push(item);
        break;
      }

      case 'delete_rule': {
        const grp = ['cityRules', 'criminalRules', 'rpGlossary'].includes(op.group) ? op.group : 'cityRules';
        if (next.rules && Array.isArray(next.rules[grp]) && op.title) {
          const target = String(op.title).toLowerCase().trim();
          next.rules[grp] = next.rules[grp].filter((r) => !String(r.title || '').toLowerCase().includes(target));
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

      case 'upsert_staff': {
        if (!Array.isArray(next.staff)) next.staff = [];
        const did = String(op.discordId || '').trim();
        const sname = String(op.name || '').trim();
        const canonical = resolveCanonicalStaffRole(op.role, op.division);
        const division = canonical.division;
        const role = canonical.role;
        const streamUrl = op.streamUrl ? String(op.streamUrl).trim() : '';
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

const DIRECT_CMS_ACTIONS = new Set([
  'upsert_staff',
  'set_discord_role',
  'update_vehicle',
  'set_faction_status',
  'set_popup_announcement',
  'set_announcement',
  'add_top_spender_donation',
  'upsert_top_spender',
  'add_ai_knowledge',
  'create_server_update',
  'update_server_update',
]);

function normalizeStructuredActions(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const rawActions = Array.isArray(parsed.actions) ? parsed.actions : null;
  if (!rawActions?.length) return null;
  const normalized = [];

  for (const raw of rawActions) {
    if (!raw || typeof raw !== 'object') return null;
    const type = String(raw.type || raw.action || '').trim().toUpperCase();
    const roleText = String(raw.role || raw.staffRole || '').replace(/\bhlper\b/gi, 'helper').trim();
    const name = String(raw.displayName || raw.name || raw.nama_ic || '').trim();
    const discordId = String(raw.discordId || raw.discord_id || raw.id || '').trim();
    switch (type) {
      case 'ADD_OR_UPDATE_STAFF': {
        const role = roleText || 'Staff & Helper';
        const canonical = resolveCanonicalStaffRole(role, raw.division);
        normalized.push({
          action: 'upsert_staff',
          ...(discordId ? { discordId } : {}),
          ...(name ? { name } : {}),
          division: canonical.division,
          role: canonical.role,
          ...(raw.streamUrl ? { streamUrl: String(raw.streamUrl) } : {}),
        });
        break;
      }
      case 'UPDATE_VEHICLE_SLOT':
        normalized.push({
          action: 'update_vehicle',
          name: String(raw.vehicleName || raw.name || raw.vehicle || '').trim(),
          ...(raw.sold !== undefined ? { sold: raw.sold } : raw.slotsSold !== undefined ? { sold: raw.slotsSold } : {}),
          ...(raw.maxSlot !== undefined ? { maxSlot: raw.maxSlot } : raw.maxSlots !== undefined ? { maxSlot: raw.maxSlots } : {}),
          ...(raw.price !== undefined ? { price: raw.price } : {}),
          ...(raw.isUnlimited === true ? { isUnlimited: true } : {}),
        });
        break;
      case 'ADD_TOP_SPENDER':
        normalized.push({
          action: raw.mode === 'set' ? 'upsert_top_spender' : 'add_top_spender_donation',
          nama_ic: String(raw.nama_ic || raw.displayName || raw.name || '').trim(),
          ...(discordId ? { discord_id: discordId } : {}),
          ...(raw.discordUsername ? { discord_username: String(raw.discordUsername) } : {}),
          amount: raw.amount ?? raw.total_donasi ?? raw.totalDonation,
          ...(raw.mode === 'set' ? { total_donasi: raw.amount ?? raw.total_donasi ?? raw.totalDonation } : {}),
          periode: raw.period === 'all_time' || raw.periode === 'all_time' ? 'all_time' : 'monthly',
        });
        break;
      case 'TOGGLE_FACTION_RECRUITMENT':
        normalized.push({
          action: 'set_faction_status',
          name: String(raw.factionName || raw.name || raw.faction || '').trim(),
          status: raw.open === false || /^(closed|close|tutup)$/i.test(String(raw.status || '')) ? 'Tutup' : 'Open Recruitment',
        });
        break;
      case 'UPDATE_ANNOUNCEMENT':
        normalized.push({
          action: 'set_popup_announcement',
          active: raw.active !== false,
          ...(raw.badge !== undefined ? { badge: raw.badge } : {}),
          ...(raw.title !== undefined ? { title: raw.title } : {}),
          ...(raw.message !== undefined ? { message: raw.message } : raw.text !== undefined ? { message: raw.text } : {}),
          ...(raw.ctaText !== undefined ? { ctaText: raw.ctaText } : {}),
          ...(raw.ctaUrl !== undefined ? { ctaUrl: raw.ctaUrl } : {}),
          republish: true,
        });
        break;
      case 'ADD_AI_KNOWLEDGE':
        normalized.push({
          action: 'add_ai_knowledge',
          topic: String(raw.topic || '').trim(),
          content: String(raw.content || raw.knowledge || '').trim(),
          category: String(raw.category || 'admin_taught').trim(),
        });
        break;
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
      case 'CREATE_SERVER_UPDATE':
      case 'UPDATE_CHANGELOG':
      case 'UPDATE_SERVER_UPDATE': {
        const targetId = Number(raw.id || raw.updateId || 0);
        const isEdit = (type === 'UPDATE_CHANGELOG' || type === 'UPDATE_SERVER_UPDATE') && Number.isFinite(targetId) && targetId > 0;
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
        });
        break;
      }
      default: {
        const legacyAction = String(raw.action || '').trim();
        if (!DIRECT_CMS_ACTIONS.has(legacyAction)) return null;
        normalized.push(raw);
      }
    }
  }
  return normalized;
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

function resolveCanonicalActionType(operations = []) {
  const first = operations[0]?.action || '';
  switch (first) {
    case 'upsert_staff':
    case 'set_discord_role':
      return 'ADD_OR_UPDATE_STAFF';
    case 'update_vehicle':
      return 'UPDATE_VEHICLE_SLOT';
    case 'add_top_spender_donation':
    case 'upsert_top_spender':
      return 'ADD_TOP_SPENDER';
    case 'set_faction_status':
      return 'TOGGLE_FACTION_RECRUITMENT';
    case 'set_popup_announcement':
    case 'set_announcement':
      return 'UPDATE_ANNOUNCEMENT';
    case 'add_ai_knowledge':
      return 'ADD_AI_KNOWLEDGE';
    case 'record_finance_transaction':
      return 'RECORD_FINANCE_TRANSACTION';
    case 'create_server_update':
      return 'CREATE_SERVER_UPDATE';
    case 'update_server_update':
      return 'UPDATE_CHANGELOG';
    default:
      return 'CMS_PATCH';
  }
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
  const op = cloned[0];
  let changed = false;
  const updatedNotes = [];

  if (op.action === 'upsert_staff' || op.action === 'set_discord_role') {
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
  const beforeData = {};
  const afterData = {};
  const summaryParts = [];
  let targetId = '';

  for (const op of safeOps) {
    if (op.action === 'upsert_staff') {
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
    } else {
      targetId = op.action || 'cms_patch';
      diffRows.push({ label: 'Operasi CMS', before: 'Data saat ini', after: `${op.action}${op.name ? ` (${op.name})` : ''}` });
      summaryParts.push(`Perubahan CMS: ${op.action}`);
    }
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
    beforeData,
    afterData,
    diffRows,
    pendingPayload: { operations: safeOps },
    revisionCount,
    replacesDraftId: activeDraft?.draftId || null,
  };
}

async function executeDirectAdminOperations({ db, siteData, operations, env, adminUserId, requesterIsFounder }) {
  const updatedData = JSON.parse(JSON.stringify(siteData || {}));
  const changedSections = new Set();
  const executedActions = [];
  const staffToSync = [];
  const privilegedRoles = new Set(['Founder', 'Lead Developer', 'Developer', 'Head Admin', 'Admin', 'Head Staff & Helper']);

  for (const rawOperation of operations) {
    const operation = { ...rawOperation };
    if (!isDirectCmsOperation(operation)) {
      throw new Error(`Aksi "${operation.action || 'unknown'}" tidak didukung untuk eksekusi langsung.`);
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

    if (operation.action === 'update_vehicle') {
      const vehicle = findUniqueNamedItem(updatedData.vehicles || [], operation.name, 'Kendaraan');
      const hasAnyField =
        operation.sold !== undefined ||
        operation.maxSlot !== undefined ||
        operation.price !== undefined ||
        operation.isUnlimited === true;
      if (!hasAnyField) {
        throw new Error(`Sebutkan slot atau harga yang ingin diubah untuk ${vehicle.name}.`);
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
        action: 'UPDATE_VEHICLE_SLOT',
        message: `${vehicle.name}: ${isUnlimitedVehicleSlot(updatedVehicle) ? 'Unlimited Slot' : `${updatedVehicle.sold}/${updatedVehicle.maxSlot} Slot`}${Number(updatedVehicle.price) !== Number(vehicle.price) ? `, Rp ${Number(updatedVehicle.price).toLocaleString('id-ID')}` : ''}`,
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
      executedActions.push({ action: 'ADD_AI_KNOWLEDGE', message: `Pengetahuan "${topic}" disimpan ke Memori AI D1` });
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
      executedActions.push({
        action: 'CREATE_SERVER_UPDATE',
        message: `Changelog "${created.version} — ${created.title}" dipublikasikan ke #update`,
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
      executedActions.push({
        action: 'UPDATE_CHANGELOG',
        message: `Changelog #${updated.id} (${updated.version} — ${updated.title}) diperbarui`,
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

  for (const section of changedSections) {
    await saveCmsSectionToDb(db, section, updatedData[section]);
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

function tryLocalAdminCommand(message, siteData, env, historyMessages = []) {
  const q = String(message || '').trim();
  const lower = q.toLowerCase();

  const greetingReply = buildLocalGreetingReply(q, env);
  if (greetingReply) {
    return { reply: greetingReply, operations: [], conversationOnly: true };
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
    const amountMatch = lowerNoIds.match(/(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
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

  // 0b. Catatan Pembaruan Kota (Server Changelog)
  if (
    /\b(?:changelog|patch\s*notes?|catatan\s*pembaruan|update\s*kota|riwayat\s*update)\b/i.test(lower) &&
    !/^(?:apa|lihat|cek|daftar|tampilkan|berapa)\b/i.test(lower)
  ) {
    const existingList = Array.isArray(siteData.serverUpdates) ? siteData.serverUpdates : [];
    const idMatch = q.match(/#(\d+)\b/);
    const verMatch = q.match(/\b(v\d+(?:\.\d+){1,3})\b/i) || q.match(/\bversi\s+["']?([^\s,;:"']{2,40})["']?/i);
    const extractedVersion = verMatch ? verMatch[1].trim() : '';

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

    return {
      reply: `Draf Catatan Pembaruan Kota (${version}) siap ditinjau sebelum dipublikasikan ke halaman utama.`,
      operations: [
        {
          action: 'create_server_update',
          version,
          title,
          category,
          highlights,
          is_pinned: wantsPin,
        },
      ],
    };
  }

  // 1. Mass update semua harga kendaraan ("buat semua kendaraan jadi 70k", "semua mobil 70 ribu", "harga kendaraan jadi 50000 semua")
  if (/(semua|all|seluruh)/.test(lower) && /(kendaraan|mobil|vehicle|motor)/.test(lower)) {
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
  if (Array.isArray(siteData.vehicles)) {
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

      const priceMatch = lower.match(/(?:harga(?:\s+[a-z0-9-]+){0,3}?\s*(?:jadi|menjadi|ke|=|:)?|rp\.?)\s*(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
      const shortPriceMatch = !priceMatch && !maxSlotMatch && !soldSlotMatch
        ? lower.match(/(\d+(?:[.,]\d+)*\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i)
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

  return null;
}

function buildSmartLocalFallback(message, siteData) {
  const q = String(message || '').toLowerCase();
  const srv = (siteData && siteData.server) || {
    name: 'LogHorizon City',
    ip: '82.25.36.26',
    port: 7035,
    discordUrl: 'https://discord.gg/GHypKuzwf',
  };
  const ipPort = `${srv.ip}:${srv.port}`;

  if (/\b(hi|hai|halo|hello|pagi|siang|sore|malam|p|permisi)\b/.test(q)) {
    return `Halo warga! Selamat datang di **${srv.name}** (Cross-Platform PC & Android).\n\n* **IP Server:** ${ipPort}\n* **Discord Resmi:** ${srv.discordUrl}\n\nTanyakan seputar cara daftar UCP, starterpack Bandara, katalog donasi, atau pendaftaran faction!`;
  }

  if (/(starter|bandara|klaim|gratis|pemula)/.test(q)) {
    return `Pemain baru di **${srv.name}** dapat langsung mengklaim **Starterpack Gratis di Bandara** setelah masuk ke kota!\n\n* Pastikan sudah daftar UCP lewat bot Discord (${srv.discordUrl}) dan connect ke **${ipPort}**.`;
  }

  if (/(daftar|main|join|ucp|connect|ip|launcher|android|pc|cara)/.test(q)) {
    return `Langkah bergabung ke **${srv.name}**:\n* Gabung Discord resmi (${srv.discordUrl}) dan verifikasi akun.\n* Buat akun UCP lewat bot Discord untuk mendapat PIN.\n* Connect ke IP **${ipPort}** lewat SA-MP Launcher (Android) atau SA-MP 0.3.DL (PC), lalu klaim **Starterpack Gratis di Bandara**.`;
  }

  if (/(donasi|harga|mobil|motor|kapal|pesawat|kendaraan|rumah|properti|beli|slot|vip)/.test(q)) {
    const vehicles = Array.isArray(siteData && siteData.vehicles) ? siteData.vehicles : [];
    const matched = vehicles.find((v) => String(v.name || '').toLowerCase().length >= 3 && q.includes(String(v.name).toLowerCase()));
    if (matched) {
      const slotTxt = isUnlimitedVehicleSlot(matched) ? 'Unlimited Slot' : `${matched.sold}/${matched.maxSlot}`;
      return `**${matched.name}** (${matched.category}) tersedia dengan donasi **Rp ${Number(matched.price).toLocaleString('id-ID')}** (Slot: ${slotTxt}). Pemesanan diproses lewat tiket di Discord (${srv.discordUrl}).`;
    }
    return `Katalog Donasi **${srv.name}** memiliki **${vehicles.length || 44} kendaraan eksklusif** serta opsi Rumah/Properti Custom.\n\n* Klik **"Beli via Discord"** pada kendaraan pilihanmu untuk membuat tiket di ${srv.discordUrl}.`;
  }

  if (/(faction|instansi|karir|bisnis|lowongan|loker|kerja|rekrutmen|open recruitment|daftar|polisi|kepolisian|paramedis|pring|sewu|pemerintah|bennys|uber|pinky|tiger|pewarta|berita|driftking|jaya abadi|sri mersing|bengkel|restoran|badside|gang|mc|cartel|mafia|whitelist)/.test(q)) {
    const openFacs = ((siteData && siteData.factions) || [])
      .filter((f) => f.status === 'Open Recruitment')
      .map((f) => f.name);
    return `**11 Faction & Bisnis Resmi Kota** membuka Whitelist (sedang buka: ${openFacs.join(', ') || 'cek di website'}), serta tersedia **Open Import Family & Badside** (Gangster, MC, Cartel, Mafia).\n\n* Pengajuan diproses langsung lewat tiket Discord (${srv.discordUrl}).`;
  }

  if (/(aturan|peraturan|rules|rdm|vdm|mg|pg|ban|rmt)/.test(q)) {
    return `Aturan utama **${srv.name}**: Dilarang keras RDM, VDM, Metagaming, Powergaming, Combat Logging, dan **RMT** (jual beli aset dengan uang asli). Semua donasi bersifat sukarela & **No Refund**.`;
  }

  return `Info cepat **${srv.name}**:\n* **IP Server:** ${ipPort} (PC & Android)\n* **Discord:** ${srv.discordUrl}\n* **Starterpack Gratis** tersedia di Bandara untuk warga baru.`;
}

async function loadLatestSiteData(request, env, fallbackData = null) {
  if (env.DB) {
    try {
      const dbData = await getSiteDataFromDb(env.DB, request, env);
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
  const srv = (publicSiteData && publicSiteData.server) || {
    name: 'LogHorizon City',
    ip: '82.25.36.26',
    port: 7035,
    discordUrl: 'https://discord.gg/GHypKuzwf',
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
- IP & Port: ${srv.ip}:${srv.port} (Kapasitas 100 Pemain, Mode: N:RP V0.1.5, Bahasa: Indonesia)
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

  return changes;
}

async function runAiRequest(request, env, { forcedMode = null } = {}) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Format JSON tidak valid.' }, 400);
  }

  const rawMessage = String((body && body.message) || '');
  const message = rawMessage.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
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

    const trustedSiteData = await loadLatestSiteData(request, env);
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
      const changelogUpdated = cmsOps.some((op) => op?.action === 'create_server_update' || op?.action === 'update_server_update');
      const replyText = String(body?.summary || executedActions.map((a) => a.message).join('; ') || 'Perubahan berhasil dieksekusi ke Database D1.');
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: `[ACC EXECUTE] ${replyText}`,
        response: replyText,
        providerUsed: 'D1ActionExecutor:Approved',
      });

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
        requiresApproval: true,
        actionExecuted: false,
        reply: replyText,
        draftAction,
        operations: ops,
        providerUsed: 'D1MemoryPreview',
        providerBadge: 'Preview Draf • Menunggu ACC',
      });
    }

    const [knowledgeRows, recentLogs] = await Promise.all([
      getRelevantKnowledge(env.DB, message, 6),
      getRecentChatLogs(env.DB, { roleType: 'admin', userId: adminUserId, limit: 8 }),
    ]);

    let financeContext = null;
    if (financePerm.canAccess && env.DB) {
      try {
        const [finSummary, finRecent] = await Promise.all([
          getFinanceSummaryFromDb(env.DB, { monthKey: getJakartaMonthKey() }),
          getFinanceTransactionsFromDb(env.DB, { limit: 10 }),
        ]);
        financeContext = {
          netBalance: finSummary.netBalance,
          monthKey: finSummary.currentMonthKey,
          monthIncome: finSummary.periodIncome,
          monthExpense: finSummary.periodExpense,
          allTimeIncome: finSummary.allTimeIncome,
          allTimeExpense: finSummary.allTimeExpense,
          pendingCount: finSummary.pendingCount,
          categoryBreakdown: finSummary.categoryBreakdown,
          recentTransactions: finRecent.map((t) => `${t.type === 'income' ? '+' : '-'}Rp${t.amount} [${t.category}] ${t.title} (${t.status})`),
        };
      } catch {}
    }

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
        reply: replyText,
        conversationOnly: true,
        operations: [],
        logId,
        providerUsed: 'D1FinanceEngine',
        modelUsed: 'finance-summary-v1',
        providerBadge: 'LogHorizon AI (Buku Kas)',
      });
    }

    const compactSummary = {
      vehicles: (siteData.vehicles || []).map((v) => `${v.name} (${v.category}, Rp${v.price}, ${isUnlimitedVehicleSlot(v) ? 'Unlimited Slot' : `${v.sold}/${v.maxSlot} Slot`})`),
      factions: (siteData.factions || []).map((f) => `${f.name}: ${f.status}`),
      badsideStatus: siteData.badsideImport?.status || 'Open Import',
      announcement: siteData.announcement || {},
      staff: (siteData.staff || []).map((s) => `${s.name} (${s.division} - ${s.role}, ID:${s.discordId || '-'})`),
      discordUsers: (siteData.discordUsers || []).map((u) => `${u.username} (ID:${u.id}, role:${u.role})`),
      topSpenders: (siteData.topSpenders || []).map((s) => `${s.nama_ic} (${s.periode}, Rp${s.total_donasi}, badge:${s.badge_title})`),
      serverUpdates: (siteData.serverUpdates || []).slice(0, 8).map((u) => `#${u.id} [${u.version}] ${u.title} (${u.category}${u.is_pinned ? ', pinned' : ''})`),
      donationHistory: (siteData.donationHistory || []).slice(0, 40).map((h) => `${h.ic_name} (@${h.username || '-'}): ${h.item_name} Rp${h.amount} [${h.month_key}]`),
      ...(financeContext ? { finance: financeContext } : {}),
      learnedMemory: knowledgeRows.map((k) => `[${k.category}] ${k.topic}: ${k.content}`),
    };

    const activeDraftContext = activeDraft?.pendingPayload?.operations?.length
      ? `\nActive Pending Draft (WAITING ADMIN ACC — MERGE REVISIONS INTO THIS DRAFT UNLESS ADMIN STARTS AN UNRELATED COMMAND): ${JSON.stringify({
          actionType: activeDraft.actionType,
          targetId: activeDraft.targetId,
          summary: activeDraft.summary,
          revisionCount: activeDraft.revisionCount || 0,
          pendingOperations: activeDraft.pendingPayload.operations,
        })}`
      : '';

    const adminSystemPrompt = `Kamu adalah "LogHorizon AI CMS Copilot", asisten aksi CMS LogHorizon City dengan alur 2-tahap (Preview lalu ACC).
Untuk setiap perintah atau revisi draft yang meminta perubahan CMS, keluarkan JSON valid murni tanpa Markdown:
{"reply":"Ringkasan singkat bahasa Indonesia","actions":[{"type":"ADD_OR_UPDATE_STAFF","discordId":"1578763567396687894","displayName":"Nama Warga","role":"Staff & Helper"},{"type":"UPDATE_VEHICLE_SLOT","vehicleName":"Bullet","sold":2},{"type":"ADD_TOP_SPENDER","name":"Budi","amount":500000},{"type":"TOGGLE_FACTION_RECRUITMENT","factionName":"Kepolisian Daerah LOGHORIZON CITY","open":true},{"type":"UPDATE_ANNOUNCEMENT","title":"Judul","message":"Isi pengumuman","active":true},{"type":"ADD_AI_KNOWLEDGE","topic":"Jam Restart","content":"Server restart setiap pukul 05:00 WIB"}]}
Aturan Multi-Turn Revision:
- Jika Active Pending Draft tersedia dan admin mengirim revisi lanjutan tanpa mengulang subjek/ID (misal: "eh namanya kasih Timen aja", "ubah role-nya jadi Moderator", "harganya turunin jadi 250000"), WAJIB gabungkan perubahan tersebut ke operasi Active Pending Draft (pertahankan discordId / vehicleName / nama_ic / field sebelumnya) dan keluarkan action lengkap yang sudah direvisi!
- Backend selalu menyiapkan preview Before → After untuk ACC Admin; jangan pernah bilang perubahan sudah tersimpan sebelum admin menekan tombol ACC, dan jangan bilang "saya tidak dapat mengubah data CMS".
Supported action types:
- ADD_OR_UPDATE_STAFF: fields discordId, displayName, role, division, streamUrl.
- UPDATE_VEHICLE_SLOT: fields vehicleName, sold, maxSlot (optional), price (optional).
- ADD_TOP_SPENDER: fields name/nama_ic, discordId (optional), amount, period (monthly/all_time).
- TOGGLE_FACTION_RECRUITMENT: fields factionName, open (boolean).
- UPDATE_ANNOUNCEMENT: fields title, message, badge, active, ctaText, ctaUrl.
- CREATE_SERVER_UPDATE: fields version (e.g. "v0.1.6"), title, category ("Server & Gameplay" | "Website & Portal" | "Perbaikan Bug" | "Event Kota"), highlights (array of concise Indonesian bullet strings), is_pinned (boolean).
- UPDATE_CHANGELOG: fields id (number from serverUpdates), plus any updated version, title, category, highlights, or is_pinned.
- ADD_AI_KNOWLEDGE: fields topic and content.
If the admin is only asking a question, answer naturally as JSON {"reply":"...","actions":[]}.
If the user requests a finance transaction and they have access, also use RECORD_FINANCE_TRANSACTION with type, category, title, amount, description.
Interpret informal Indonesian commands and light typos ("hlper" -> "Staff & Helper", "moderator" -> "Head Staff & Helper"). Choose faction/vehicle only from current data below.${financePerm.canAccess ? ' Finance action allowed.' : ' Do not emit finance actions.'}${activeDraftContext}
Data context:
${JSON.stringify(compactSummary)}`;

    const adminConversationPrompt = `Kamu adalah "LogHorizon AI CMS Copilot", asisten percakapan dan perencana aksi CMS LogHorizon City.
Balas SELALU dengan JSON valid: {"reply":"jawaban bahasa Indonesia","actions":[]}.
Jika ada Active Pending Draft dan pesan admin berupa revisi atribut draft tersebut, gabungkan ke dalam actions yang diperbarui.${activeDraftContext}
Toleransi bahasa santai dan typo ringan. Ringkasan CMS tepercaya: ${JSON.stringify(compactSummary)}`;
    const adminUserPrompt = `PERINTAH ADMIN:\n${message}`;
    const clientHistory = Array.isArray(body?.historyMessages)
      ? body.historyMessages
          .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
          .slice(-15)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }))
      : [];
    const historyMessages = clientHistory.length > 0
      ? clientHistory
      : recentLogs.flatMap((l) => [
          { role: 'user', content: l.prompt },
          { role: 'assistant', content: l.response },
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
            requiresApproval: true,
            actionExecuted: false,
            reply: revisionMatch.reply,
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
          reply: localMatch.reply,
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
          requiresApproval: true,
          actionExecuted: false,
          reply: previewReply,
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
      systemPrompt: conversationMode ? adminConversationPrompt : adminSystemPrompt,
      userPrompt: conversationMode ? message : adminUserPrompt,
      historyMessages,
      requireJson: !conversationMode,
      env,
    });

    let parsed = null;
    if (aiRes.ok) {
      try {
        parsed = extractJsonFromText(aiRes.text);
      } catch {}
      const structuredActions = normalizeStructuredActions(parsed);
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
          const replyText = String(parsed.reply || 'Rencana perubahan siap ditinjau sebelum diterapkan ke D1.');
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
            requiresApproval: true,
            actionExecuted: false,
            reply: replyText,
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
        const replyText = parsed.reply || 'Rencana perubahan disiapkan oleh AI Copilot.';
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
          reply: replyText,
          operations: [],
          updatedData: parsed.updatedData,
          changes,
          logId,
          providerUsed: aiRes.providerUsed,
          modelUsed: aiRes.modelUsed,
          providerBadge: aiRes.providerBadge,
        });
      }

      const replyText = String(parsed?.reply || aiRes.text || '').trim();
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
          reply: replyText,
          conversationOnly: true,
          operations: [],
          logId,
          providerUsed: aiRes.providerUsed,
          modelUsed: aiRes.modelUsed,
          providerBadge: aiRes.providerBadge,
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
        reply,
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

  const historyMessages = recentLogs.flatMap((l) => [
    { role: 'user', content: l.prompt },
    { role: 'assistant', content: l.response },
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
