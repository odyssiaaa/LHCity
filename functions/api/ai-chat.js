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
  createFinanceTransaction,
  getDefaultSiteData,
  getFinanceSummaryFromDb,
  getFinanceTransactionsFromDb,
  getJakartaMonthKey,
  getOfficialVehiclePrice,
  getSiteDataFromDb,
  isUnlimitedVehicleSlot,
  resolveCanonicalStaffRole,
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

function isCmsChangeRequest(message) {
  const normalized = String(message || '').trim();
  if (
    /^(?:apa|bagaimana|gimana|kenapa|mengapa|siapa|kapan|di mana|jelaskan|ceritakan|what|how|why|who|when)\b/i.test(normalized) ||
    /\b(?:jelaskan|ceritakan|terangkan|describe|explain|what is|how to|bagaimana cara|cara untuk)\b/i.test(normalized)
  ) {
    return false;
  }
  return /\b(?:ubah(?:kan|lah)?|mengubah|ganti(?:kan)?|atur|set(?:el)?|jadikan|reset|hapus|tambah(?:kan)?|kurangi|naikkan|turunkan|perbarui|update|edit|delete|remove|add|change|clear|publish|simpan|nonaktifkan|aktifkan|make|kirim|pasang|masukkan|terapkan)\b/i.test(
    normalized
  ) || /\bbuat\s+(?:(?:semua|seluruh)\s+)?(?:kendaraan|vehicle|harga|slot|faction|instansi|banner|top spender|staff|pengumuman|popup)\b/i.test(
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
              if (op.price !== undefined && Number.isFinite(Number(op.price))) updated.price = Number(op.price);
              if (op.sold !== undefined && Number.isFinite(Number(op.sold))) updated.sold = Math.max(0, Number(op.sold));
              if (op.maxSlot !== undefined) {
                const maxSlot = Number(op.maxSlot);
                updated.maxSlot = op.maxSlot === null || op.maxSlot === '' || !Number.isFinite(maxSlot) || maxSlot <= 0
                  ? -1
                  : Math.max(1, maxSlot);
                updated.isUnlimited = updated.maxSlot <= 0;
              }
              if (op.isUnlimited === true) {
                updated.isUnlimited = true;
                updated.maxSlot = -1;
              }
              if (op.category) updated.category = String(op.category);
              updated.price = getOfficialVehiclePrice(updated.category, updated.maxSlot, updated.isUnlimited) ?? updated.price;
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
          next.factions = next.factions.map((f) => {
            const fn = String(f.name || '').toLowerCase();
            const fid = String(f.id || '').toLowerCase();
            const isAll = target === 'all' || target === 'semua';
            const isMatch = isAll || fid === target || fn.includes(target) || (target.length >= 3 && fn.split(/[(\s)]+/).some((t) => t === target));
            if (isMatch) {
              return {
                ...f,
                status: nextStatus,
                quota: op.quota !== undefined ? String(op.quota) : nextStatus === 'Tutup' ? 'Penuh' : f.quota === 'Penuh' ? 'Terbuka' : f.quota,
              };
            }
            return f;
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

function cleanDraftText(raw) {
  return String(raw || '')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/\*{2,}/g, '')
    .trim();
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
    const regUsers = Array.isArray(siteData.registeredUsers) ? siteData.registeredUsers : [];
    const disUsers = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
    const matchedReg = discordHandle
      ? regUsers.find((u) => String(u.username || '').toLowerCase() === discordHandle.toLowerCase() || String(u.global_name || '').toLowerCase() === discordHandle.toLowerCase())
      : null;
    const matchedDis = !matchedReg && discordHandle
      ? disUsers.find((u) => String(u.username || '').toLowerCase() === discordHandle.toLowerCase())
      : null;

    const icMatch =
      q.match(/(?:karakter|nama(?:\s+ic)?|untuk|set|hapus)\s+([A-Za-z0-9]+_[A-Za-z0-9_]+)/i) ||
      q.match(/\b([A-Z][A-Za-z0-9]+_[A-Z][A-Za-z0-9_]+)\b/);
    const existingSpender = discordHandle
      ? (siteData.topSpenders || []).find((s) => String(s.discord_username || '').replace(/^@/, '').toLowerCase() === discordHandle.toLowerCase())
      : null;
    const namaIc = icMatch
      ? icMatch[1].trim()
      : existingSpender?.nama_ic || matchedReg?.global_name || matchedReg?.username || matchedDis?.username || (discordHandle || null);
    const discordId = matchedReg?.discord_id || matchedDis?.id || existingSpender?.discord_id || '';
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

    const amountMatch = lower.match(/(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
    const parsedAmount = amountMatch ? parseRupiahAmount(amountMatch[1]) : null;
    if (namaIc && parsedAmount !== null && parsedAmount >= 0) {
      const isAdd = /(tambah|tambahkan|add|\+)/i.test(lower);
      return {
        reply: isAdd
          ? `Donasi sebesar Rp ${parsedAmount.toLocaleString('id-ID')} ditambahkan & diakumulasikan untuk ${namaIc}${discordHandle ? ` (@${discordHandle})` : ''} di Top Spender (${periode === 'all_time' ? 'All-Time' : 'Bulan Ini & All-Time'}).`
          : `Total donasi ${namaIc} di Top Spender (${periode === 'all_time' ? 'All-Time' : 'Bulan Ini'}) diatur menjadi Rp ${parsedAmount.toLocaleString('id-ID')}.`,
        operations: [
          {
            action: isAdd ? 'add_top_spender_donation' : 'upsert_top_spender',
            nama_ic: namaIc,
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
        const matchedStaff = staffList.find((s) => String(s.discordId || '') === uid);
        const nameMatch = clause.match(/(?:nama(?:nya)?|name)\s+([A-Za-z0-9_.-]+)/i);
        const resolvedName =
          (matchedStaff && matchedStaff.name) ||
          (matchedUser && matchedUser.username) ||
          (nameMatch && nameMatch[1]) ||
          `Staff_${uid.slice(-4)}`;

        const wantsAdmin = /(jadiin|jadikan|jadi|angkat|promosi|set|ubah.*ke|role).*admin|admin\s+juga|head\s+admin|lead\s+developer|head\s+staff|founder|owner/.test(clauseLower);
        const wantsMember = /(turunkan|jadi|jadikan|set).*member/.test(clauseLower);

        if (wantsAdmin) {
          ops.push({ action: 'set_discord_role', id: uid, role: 'admin', username: resolvedName });
          notes.push(`Role Discord ID ${uid} dijadikan Admin`);
        } else if (wantsMember) {
          ops.push({ action: 'set_discord_role', id: uid, role: 'member', username: resolvedName });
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
            name: resolvedName,
            division,
            role,
            color,
            isAdmin: wantsAdmin,
            ...(streamUrl && division === 'Official Streamer' ? { streamUrl } : {}),
          });
          notes.push(`${resolvedName} (${uid}) → ${division} - ${role}${streamUrl && division === 'Official Streamer' ? ` (${streamUrl})` : ''}`);
        }

        if (/(founder|owner)/.test(clauseLower)) {
          ops.push({
            action: 'upsert_staff',
            discordId: uid,
            name: resolvedName,
            division: 'Founder',
            role: 'Founder',
            color: 'amber',
            isAdmin: true,
          });
          notes.push(`${resolvedName} (${uid}) → Founder`);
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

  // 5. Buka / Tutup faction spesifik (cth: "tutup police", "buka ems")
  if (/(buka|open|tutup|close)/.test(lower) && Array.isArray(siteData.factions)) {
    const matchedFaction = siteData.factions.find((f) => {
      const fname = String(f.name || '').toLowerCase();
      const fid = String(f.id || '').toLowerCase();
      return (fid && lower.includes(fid)) || fname.split(/[(\s)]+/).some((tok) => tok.length >= 3 && lower.includes(tok));
    });
    if (matchedFaction && !/kendaraan|mobil|motor|slot|harga/.test(lower)) {
      const isClose = /(tutup|close)/.test(lower);
      const nextStatus = isClose ? 'Tutup' : 'Open Recruitment';
      const quotaMatch = q.match(/kuota(?:nya)?\s+(?:jadi|menjadi|=)\s+([^.,]+)/i);
      const op = { action: 'set_faction_status', name: matchedFaction.name, status: nextStatus };
      if (quotaMatch) op.quota = quotaMatch[1].trim();
      return {
        reply: `Rekrutmen ${matchedFaction.name} diubah menjadi "${nextStatus}".`,
        operations: [op],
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

  // 7. Ubah harga atau slot kendaraan spesifik (cth: "infernus slot 2", "infernus 120k", "ubah harga bullet jadi 200rb")
  if (Array.isArray(siteData.vehicles)) {
    const matchedVeh = siteData.vehicles.find((v) => {
      const vname = String(v.name || '').toLowerCase();
      return vname.length >= 3 && lower.includes(vname);
    });
    if (matchedVeh) {
      const op = { action: 'update_vehicle', name: matchedVeh.name };
      const notes = [];

      const slotMatch = lower.match(/(?:slot(?:\s+terjual)?|sold)\s*(?:jadi|menjadi|=|:)?\s*(\d+)(?:\s*\/\s*(\d+))?/i);
      if (slotMatch) {
        op.sold = Math.max(0, Number(slotMatch[1]) || 0);
        if (slotMatch[2]) op.maxSlot = Math.max(1, Number(slotMatch[2]) || 1);
        notes.push(`slot ${op.sold}/${op.maxSlot ?? matchedVeh.maxSlot ?? 'Unlim'}`);
      } else if (/(?:max\s*slot|slot)\s*(?:jadi|menjadi|=|:)?\s*(?:unlimited|unlim|bebas)/i.test(lower)) {
        op.maxSlot = -1;
        notes.push('Unlimited Slot');
      }

      const priceMatch = lower.match(/(?:harga(?:\s+[a-z0-9\s]+)?\s*(?:jadi|menjadi|=|:)?|rp\.?)\s*(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
      const shortPriceMatch = !priceMatch && !slotMatch ? lower.match(/(\d+(?:[.,]\d+)*\s*(?:rb|ribu|k|jt|juta)|\d{4,})/i) : null;
      const rawPrice = priceMatch ? priceMatch[1] : shortPriceMatch ? shortPriceMatch[1] : null;
      if (rawPrice) {
        const nextPrice = parseRupiahAmount(rawPrice);
        if (nextPrice !== null) {
          const officialPrice = getOfficialVehiclePrice(matchedVeh.category, op.maxSlot ?? matchedVeh.maxSlot, op.maxSlot === undefined && matchedVeh.isUnlimited);
          if (officialPrice !== null) {
            notes.push(`harga resmi tetap Rp ${officialPrice.toLocaleString('id-ID')} sesuai kategori dan slot`);
          } else {
            op.price = nextPrice;
            notes.push(`harga Rp ${nextPrice.toLocaleString('id-ID')}`);
          }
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
    ip: '95.135.92.147',
    port: 5032,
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

  if (/(faction|instansi|karir|polisi|police|ems|dokter|mekanik|bengkel|pemerintah|government|militer|tentara|restoran|transport|badside|gang|mc|cartel|mafia|whitelist)/.test(q)) {
    const openFacs = ((siteData && siteData.factions) || [])
      .filter((f) => f.status === 'Open Recruitment')
      .map((f) => f.name.split(' ')[0]);
    return `**7 Legal Factions** membuka Whitelist (sedang buka: ${openFacs.join(', ') || 'cek di website'}), serta tersedia **Open Import Family & Badside** (Gangster, MC, Cartel, Mafia).\n\n* Pengajuan diproses langsung lewat tiket Discord (${srv.discordUrl}).`;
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

function buildPublicSystemPrompt(publicSiteData) {
  const srv = (publicSiteData && publicSiteData.server) || {
    name: 'LogHorizon City',
    ip: '95.135.92.147',
    port: 5032,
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
    .map((f) => `- ${f.name}: ${f.status} (Kuota: ${f.quota || 'Terbuka'})`)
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

  return `Kamu adalah "LogHorizon AI Guide", asisten resmi server GTA SA-MP Roleplay ${srv.name} (Cross-Platform PC & Android).
ATURAN KEAMANAN & FORMAT KETAT:
- Jawab singkat, padat, ramah, dan langsung ke inti (maksimal 3-4 kalimat atau poin pendek).
- Gunakan **teks tebal** seperlunya dan hindari paragraf panjang.
- HANYA jawab informasi seputar ${srv.name} di bawah ini. DILARANG mengarang data atau membocorkan data sistem/admin/user.

INFO SERVER:
- IP & Port: ${srv.ip}:${srv.port}
- Discord Resmi: ${srv.discordUrl}
- Alur Daftar: Masuk Discord -> Verifikasi akun -> Buat akun UCP lewat bot Discord untuk PIN -> Connect ke ${srv.ip}:${srv.port} (SA-MP Launcher Android / SA-MP 0.3.DL PC) -> Klaim Starterpack Gratis di Bandara.
- Sistem Tiket Discord: Semua donasi (kendaraan & rumah custom), Whitelist 7 Legal Factions, dan Open Import Badside (Gangster, MC, Cartel, Mafia) diproses lewat tiket di ${srv.discordUrl}.
- Ketentuan Donasi: Sukarela & No Refund, tunduk hukum kota, DILARANG KERAS RMT.

KATALOG KENDARAAN:
${vehiclesSummary}

7 LEGAL FACTIONS:
${factionsSummary}

TOP SPENDER HALL OF FAME:
${topSpendersSummary || '- Lihat podium Hall of Fame di website.'}

PERATURAN & KAMUS RP:
${cityRules}
${criminalRules}
${glossaryRules}

FAQ:
${faqSummary}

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
    } else if (of.status !== nf.status || (of.quota || '') !== (nf.quota || '')) {
      changes.push(`${nf.name}: ${of.status} → ${nf.status} (Kuota: ${nf.quota || '-'})`);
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

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Format JSON tidak valid.' }, 400);
  }

  const rawMessage = String((body && body.message) || '');
  const message = rawMessage.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  const mode = body && body.mode === 'admin' ? 'admin' : 'public';

  if (!message) {
    return jsonResponse({ success: false, message: 'Pesan tidak boleh kosong.' }, 400);
  }

  // =========================================================================
  // MODE ADMIN: AI CMS COPILOT (VERIFIKASI SESI ADMIN WAJIB)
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

    const submittedSiteData = body?.currentSiteData;
    const siteData =
      submittedSiteData && typeof submittedSiteData === 'object' && !Array.isArray(submittedSiteData)
        ? submittedSiteData
        : trustedSiteData;
    const adminUserId = String(authCheck.payload?.discordId || authCheck.payload?.username || 'admin');
    const requesterIsFounder = isTokenFounder(authCheck.payload, env);

    // Perintah "Teach AI": "Pelajari bahwa...", "Ingat aturan baru: ...", "Ajari AI kalau..."
    const teachMatch = message.match(
      /^(?:pelajari(?:\s+bahwa)?|ingat(?:\s+aturan(?:\s+baru)?)?|ajari\s+ai(?:\s+kalau|\s+bahwa)?|catat\s+di\s+memori(?:\s+ai)?)[:\s]+(.+)$/i
    );
    if (teachMatch && teachMatch[1]) {
      const learnedText = teachMatch[1].trim();
      const topic = learnedText.split(/[.!?\n]/)[0].slice(0, 90) || 'Catatan Admin';
      const savedId = await saveKnowledgeEntry(env.DB, {
        category: 'admin_taught',
        topic,
        content: learnedText,
        source: `teach_ai:${adminUserId}`,
      });
      const replyText = `Siap! Pengetahuan baru sudah disimpan ke Memori AI D1 (ID #${savedId || 'local'}): "${learnedText}". LogHorizon AI Guide di halaman utama kini otomatis mengingat informasi ini.`;
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: replyText,
        providerUsed: 'D1MemoryEngine',
      });
      return jsonResponse({
        success: true,
        reply: replyText,
        operations: [],
        taughtKnowledge: { id: savedId, topic, content: learnedText },
        changes: [`+ Memori AI Baru: "${learnedText}"`],
        logId,
        providerUsed: 'D1MemoryEngine',
        modelUsed: 'teach-ai-v1',
        providerBadge: 'LogHorizon AI (Memori D1)',
      });
    }

    const [knowledgeRows, recentLogs, financePerm] = await Promise.all([
      getRelevantKnowledge(env.DB, message, 6),
      getRecentChatLogs(env.DB, { roleType: 'admin', userId: adminUserId, limit: 5 }),
      getUserFinancePermission(authCheck.payload?.discordId, env),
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
      donationHistory: (siteData.donationHistory || []).slice(0, 40).map((h) => `${h.ic_name} (@${h.username || '-'}): ${h.item_name} Rp${h.amount} [${h.month_key}]`),
      ...(financeContext ? { finance: financeContext } : {}),
      learnedMemory: knowledgeRows.map((k) => `[${k.category}] ${k.topic}: ${k.content}`),
    };

    const adminSystemPrompt = `Kamu adalah "LogHorizon AI CMS Copilot".
Tugasmu: ubah perintah admin menjadi daftar operasi JSON Patch ringkas (BUKAN menulis ulang seluruh site-data.json).
Balas HANYA dengan JSON valid murni (tanpa markdown) format:
{
  "reply": "Penjelasan singkat dalam bahasa Indonesia",
  "operations": [
    { "action": "set_all_vehicle_price", "price": 70000 },
    { "action": "update_vehicle", "name": "Infernus", "price": 150000, "sold": 1, "maxSlot": 3 },
    { "action": "reset_all_slots" },
    { "action": "set_faction_status", "name": "Police", "status": "Tutup", "quota": "Penuh" },
    { "action": "set_badside_status", "status": "Tutup" },
    { "action": "set_announcement", "active": true, "text": "Teks baru" },
    { "action": "set_popup_announcement", "active": true, "badge": "EVENT KOTA", "title": "Judul Popup", "message": "Isi pesan popup", "ctaText": "Gabung Discord", "ctaUrl": "https://discord.gg/GHypKuzwf", "republish": true },
    { "action": "add_rule", "group": "cityRules", "code": "CR-10", "title": "Judul", "description": "Deskripsi" },
    { "action": "delete_rule", "group": "cityRules", "title": "Judul" },
    { "action": "set_discord_role", "id": "1495455576325492826", "role": "admin", "username": "NamaUser" },
    { "action": "upsert_staff", "discordId": "1495455576325492826", "name": "NamaStaff", "division": "Staff & Helper", "role": "Staff & Helper", "streamUrl": "https://www.youtube.com/@channel" },
    { "action": "remove_staff", "discordId": "1495455576325492826", "name": "NamaStaff" },
    { "action": "add_top_spender_donation", "nama_ic": "Budi_Santoso", "amount": 500000, "periode": "monthly", "badge_title": "Royal Donatur" },
    { "action": "upsert_top_spender", "nama_ic": "Budi_Santoso", "discord_username": "budi", "total_donasi": 1500000, "badge_title": "Sultan Kota", "periode": "monthly", "is_anonymous": false },
    { "action": "set_top_spender_rank", "nama_ic": "Budi_Santoso", "periode": "monthly", "badge_title": "Sultan Kota" },
    { "action": "remove_top_spender", "nama_ic": "Budi_Santoso", "periode": "monthly" }${financePerm.canAccess ? `,
    { "action": "record_finance_transaction", "type": "expense", "category": "Sewa VPS & Hosting", "title": "Perpanjangan VPS Bulan Ini", "amount": 150000, "description": "Catatan opsional" }` : ''}
  ]
}
Catatan khusus:
- Daftar 8 Role Resmi (baku) untuk "upsert_staff" adalah:
  1. "Founder" (division: "Founder") — Akses Admin Panel: AKTIF
  2. "Lead Developer" (division: "Developer") — Akses Admin Panel: AKTIF
  3. "Developer" (division: "Developer") — Akses Admin Panel: AKTIF
  4. "Head Admin" (division: "Admin") — Akses Admin Panel: AKTIF
  5. "Admin" (division: "Admin") — Akses Admin Panel: AKTIF
  6. "Head Staff & Helper" (division: "Staff & Helper") — Akses Admin Panel: AKTIF
  7. "Staff & Helper" (division: "Staff & Helper" — mencakup seluruh Staff & Helper biasa; HANYA PUBLIK WEB, tidak memiliki akses Admin Panel)
  8. "Official Streamer" (division: "Official Streamer" — sertakan "streamUrl" jika admin memberikan link YouTube/TikTok/Kick; HANYA PUBLIK WEB, tidak memiliki akses Admin Panel)
- Satu orang (discordId yang sama) dapat memegang lebih dari 1 role/divisi (mis. Founder sekaligus Lead Developer atau Head Staff & Helper). Action "upsert_staff" menambah/memperbarui per pasangan (discordId + division), sehingga TIDAK menghapus role di divisi lain.
- Jika perintah meminta menjadikan Discord ID sebagai admin dan staff bukan head, gabungkan action "set_discord_role" (role: "admin") dan "upsert_staff" (division: "Staff & Helper", role: "Staff & Helper").
Gunakan HANYA action yang relevan dengan perintah admin.`;

    const adminUserPrompt = `RINGKASAN DATA SAAT INI:\n${JSON.stringify(compactSummary)}\n\nPERINTAH ADMIN:\n${message}`;
    const adminConversationPrompt = `Kamu adalah "LogHorizon AI CMS Copilot", asisten percakapan untuk admin LogHorizon City.
Jawab pertanyaan, sapaan, atau permintaan draf pengumuman secara alami, rapi, dan informatif dalam bahasa Indonesia. Jangan keluarkan JSON, jangan gunakan simbol bintang mentah (** atau ***) di dalam draf pengumuman, jangan mengubah data CMS, dan jangan pernah mengklaim perubahan sudah dilakukan.
Ringkasan data CMS yang boleh dipakai untuk menjawab: ${JSON.stringify(compactSummary)}`;
    const clientHistory = Array.isArray(body?.historyMessages)
      ? body.historyMessages
          .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
          .slice(-6)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
      : [];
    const historyMessages = clientHistory.length > 0
      ? clientHistory
      : recentLogs.flatMap((l) => [
          { role: 'user', content: l.prompt },
          { role: 'assistant', content: l.response },
        ]);

    // Jalankan Local Parser terlebih dahulu untuk perintah natural instan (0.1s), atau teruskan ke Multi-AI Router
    const localMatch = tryLocalAdminCommand(message, siteData, env, historyMessages);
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
      const updatedData = await enrichUpdatedStaffProfiles(
        applyPatchOperations(siteData, localMatch.operations),
        env
      );
      const changes = computeDetailedChanges(siteData, updatedData);
      const logId = await logAiChat(env.DB, {
        roleType: 'admin',
        userId: adminUserId,
        prompt: message,
        response: localMatch.reply,
        providerUsed: 'LocalRuleEngine',
      });
      return jsonResponse({
        success: true,
        reply: localMatch.reply,
        operations: localMatch.operations,
        updatedData,
        changes,
        logId,
        providerUsed: 'LocalRuleEngine',
        modelUsed: 'deterministic-parser-v1',
        providerBadge: 'LogHorizon AI (Instant)',
      });
    }

    const conversationMode = !isCmsChangeRequest(message);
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
      } catch {
        // Plain-text responses are valid chat replies; no CMS changes are applied.
      }

      if (parsed && Array.isArray(parsed.operations) && parsed.operations.length > 0) {
        if (!requesterIsFounder && parsed.operations.some((op) => op.action === 'set_discord_role')) {
          return jsonResponse({
            success: false,
            message: 'Hanya Owner / Founder (odyssia, Allegrio, Abbasta) yang dapat mengubah hak akses Admin Discord.',
          }, 403);
        }
        const financeOps = parsed.operations.filter((op) => op?.action === 'record_finance_transaction');
        const cmsOps = parsed.operations.filter((op) => op?.action !== 'record_finance_transaction');
        if (financeOps.length > 0 && !financePerm.canAccess) {
          return jsonResponse({
            success: false,
            message: 'Akses ditolak. Hanya Founder, Developer, atau Admin yang dapat mencatat transaksi Buku Kas.',
          }, 403);
        }
        const financeChanges = [];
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
        }
        const updatedData = cmsOps.length > 0 ? applyPatchOperations(siteData, cmsOps) : null;
        const changes = [...financeChanges, ...(cmsOps.length > 0 ? computeDetailedChanges(siteData, updatedData) : [])];
        const replyText = parsed.reply || 'Perubahan berhasil disiapkan oleh AI Copilot.';
        const logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: message,
          response: replyText,
          providerUsed: `${aiRes.providerUsed}:${aiRes.modelUsed}`,
        });
        return jsonResponse({
          success: true,
          reply: replyText,
          operations: parsed.operations,
          ...(updatedData ? { updatedData } : {}),
          ...(financeChanges.length > 0 ? { financeRecorded: true } : {}),
          ...(financeChanges.length > 0 && cmsOps.length === 0 ? { conversationOnly: true } : {}),
          changes,
          logId,
          providerUsed: aiRes.providerUsed,
          modelUsed: aiRes.modelUsed,
          providerBadge: aiRes.providerBadge,
        });
      }

      if (parsed && parsed.updatedData && typeof parsed.updatedData === 'object' && Array.isArray(parsed.updatedData.vehicles)) {
        const changes = computeDetailedChanges(siteData, parsed.updatedData);
        const replyText = parsed.reply || 'Perubahan berhasil diterapkan oleh AI Copilot.';
        const logId = await logAiChat(env.DB, {
          roleType: 'admin',
          userId: adminUserId,
          prompt: message,
          response: replyText,
          providerUsed: `${aiRes.providerUsed}:${aiRes.modelUsed}`,
        });
        return jsonResponse({
          success: true,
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

  const publicSafeSiteData = { ...removeSensitiveFields(rawSiteData), _learnedKnowledge: knowledgeRows };
  delete publicSafeSiteData.discordUsers;
  delete publicSafeSiteData.registeredUsers;
  delete publicSafeSiteData.donationOrders;
  delete publicSafeSiteData.donationHistory;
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
    systemPrompt: buildPublicSystemPrompt(publicSafeSiteData),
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
