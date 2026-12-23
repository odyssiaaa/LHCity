/**
 * LogHorizon City — Cloudflare Edge HTMLRewriter SEO & Content Hydration
 * Hydrates public HTML responses (index.html & news.html) at the edge from D1
 * so search crawlers, AI agents, and social link previews receive full structured data
 * and semantic content in initial HTML without waiting for client-side JavaScript.
 *
 * Strictly public fields only: never emits discordId, ucp_name, tokens, or PII.
 */

import {
  getCityNewsFromDb,
  getSiteDataFromDb,
  resolveCanonicalStaffRole,
  resolveVehicleEffectivePricing,
  sanitizeSafeMediaUrl,
} from './_db.js';
import { onRequestGet as fetchLiveServerStatus } from './api/status.js';

const BASE_URL = 'https://logcity.web.id';
const DEFAULT_OG_IMAGE = `${BASE_URL}/assets/gallery-los-santos.jpg`;

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return ch;
    }
  });
}

function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function toAbsoluteUrl(rawUrl, fallback = DEFAULT_OG_IMAGE) {
  const safe = sanitizeSafeMediaUrl(rawUrl, '');
  if (!safe) return fallback;
  if (/^https?:\/\//i.test(safe)) return safe;
  if (safe.startsWith('./')) return `${BASE_URL}/${safe.slice(2)}`;
  if (safe.startsWith('/')) return `${BASE_URL}${safe}`;
  return fallback;
}

function formatRupiah(amount) {
  const num = Number(amount) || 0;
  return `Rp ${num.toLocaleString('id-ID')}`;
}

function formatWibDate(isoStr) {
  const ms = Date.parse(String(isoStr || ''));
  if (!Number.isFinite(ms)) return '-';
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(ms)) + ' WIB'
    );
  } catch {
    return String(isoStr).slice(0, 10);
  }
}

const STAFF_DIVISION_PRIORITY = {
  Founder: 0,
  Developer: 1,
  Admin: 2,
  Pengurus: 3,
  'Staff & Helper': 4,
  'Official Streamer': 5,
};

function getDivisionRank(div) {
  return Object.prototype.hasOwnProperty.call(STAFF_DIVISION_PRIORITY, div)
    ? STAFF_DIVISION_PRIORITY[div]
    : 99;
}

function normalizeStaffForPublicSsr(rawStaff, legacyHeads = []) {
  const byPerson = new Map();
  let order = 0;
  const ingest = (m) => {
    if (!m || !m.name) return;
    const cleanName = String(m.name).trim();
    const personKey = String(m.discordId || cleanName.toLowerCase()).trim();
    const canonical = resolveCanonicalStaffRole(m.role, m.division);
    const rolesFound = [{ division: canonical.division, role: canonical.role }];
    if (Array.isArray(m.extraRoles)) {
      for (const er of m.extraRoles) {
        if (!er || (!er.role && !er.key)) continue;
        const c = resolveCanonicalStaffRole(er.role || er.key, er.division);
        rolesFound.push({ division: c.division, role: c.role });
      }
    }

    const existing = byPerson.get(personKey);
    if (!existing) {
      byPerson.set(personKey, {
        key: personKey,
        order: order++,
        name: cleanName,
        avatar: sanitizeSafeMediaUrl(m.avatar, ''),
        entries: rolesFound,
      });
    } else {
      if (!existing.avatar && m.avatar) {
        existing.avatar = sanitizeSafeMediaUrl(m.avatar, '');
      }
      existing.entries.push(...rolesFound);
    }
  };

  for (const m of Array.isArray(rawStaff) ? rawStaff : []) ingest(m);
  for (const h of Array.isArray(legacyHeads) ? legacyHeads : []) ingest(h);

  const deduped = [];
  for (const person of byPerson.values()) {
    const dedupedEntries = [];
    for (const e of person.entries) {
      if (!dedupedEntries.some((x) => x.division === e.division && x.role.toLowerCase() === e.role.toLowerCase())) {
        dedupedEntries.push(e);
      }
    }
    dedupedEntries.sort((a, b) => getDivisionRank(a.division) - getDivisionRank(b.division));
    const primary = dedupedEntries[0] || { division: 'Staff & Helper', role: 'Staff & Helper' };
    const uniqueRoles = [];
    for (const e of dedupedEntries) {
      if (e.role && !uniqueRoles.some((r) => r.toLowerCase() === e.role.toLowerCase())) {
        uniqueRoles.push(e.role);
      }
    }
    deduped.push({
      _key: person.key,
      _order: person.order,
      name: person.name,
      division: primary.division,
      role: uniqueRoles.join(' • '),
      avatar: person.avatar,
      entries: dedupedEntries,
    });
  }
  return deduped;
}

function buildStaffSsrHtml(staffList) {
  if (!Array.isArray(staffList) || !staffList.length) return '';

  const HEAD_DIV_RANK = { Developer: 0, Admin: 1, 'Staff & Helper': 2, Founder: 3, 'Official Streamer': 4 };
  const getHeadRank = (div) => (Object.prototype.hasOwnProperty.call(HEAD_DIV_RANK, div) ? HEAD_DIV_RANK[div] : 99);
  const isHeadRole = (role) => /\b(head|lead|kepala)\b/i.test(String(role || ''));

  const matchedDivisions = new Set();
  const pickForDivision = (predicate, rolePicker) => {
    const seen = new Set();
    const out = [];
    for (const p of staffList) {
      const k = p._key || String(p.name || '').toLowerCase().trim();
      if (!k || seen.has(k)) continue;
      const entries = Array.isArray(p.entries) && p.entries.length ? p.entries : [{ division: p.division, role: p.role }];
      const matched = entries.filter((e) => predicate(e, p));
      if (!matched.length) continue;
      seen.add(k);
      matchedDivisions.add(k);
      const picked = rolePicker ? rolePicker(matched, p) : matched[0];
      out.push({ ...p, tierDivision: picked.division, tierRole: picked.role });
    }
    return out;
  };

  const sortLeadsFirst = (list) =>
    [...list].sort((a, b) => {
      const aLead = isHeadRole(a.tierRole || a.role) ? 0 : 1;
      const bLead = isHeadRole(b.tierRole || b.role) ? 0 : 1;
      if (aLead !== bLead) return aLead - bLead;
      return (a._order ?? 0) - (b._order ?? 0);
    });

  const founders = pickForDivision((e) => e.division === 'Founder');
  const developers = sortLeadsFirst(
    pickForDivision((e) => e.division === 'Developer', (matched) => matched.find((e) => isHeadRole(e.role)) || matched[0])
  );
  const admins = sortLeadsFirst(
    pickForDivision((e) => e.division === 'Admin', (matched) => matched.find((e) => isHeadRole(e.role)) || matched[0])
  );
  const streamers = pickForDivision((e) => e.division === 'Official Streamer');
  const helpers = sortLeadsFirst(
    pickForDivision(
      (e, p) => e.division === 'Staff & Helper' || !matchedDivisions.has(p._key),
      (matched) => matched.find((e) => isHeadRole(e.role)) || matched[0]
    )
  );

  const getHeadBadgeMeta = (division) => {
    if (division === 'Developer') {
      return { avatarMod: 'team-head-avatar--dev', pillCls: 'team-head-badge team-head-badge--dev', cardMod: 'team-head-card--dev' };
    }
    if (division === 'Admin') {
      return { avatarMod: 'team-head-avatar--admin', pillCls: 'team-head-badge team-head-badge--admin', cardMod: 'team-head-card--admin' };
    }
    return { avatarMod: 'team-head-avatar--staff', pillCls: 'team-head-badge team-head-badge--staff', cardMod: 'team-head-card--staff' };
  };

  const sections = [];

  if (founders.length) {
    const founderCols = founders.length === 1 ? 'sm:grid-cols-1 max-w-xs mx-auto' : founders.length === 2 ? 'sm:grid-cols-2 max-w-2xl mx-auto' : 'sm:grid-cols-3 max-w-4xl mx-auto';
    sections.push(`
      <div class="team-tier-block">
        <div class="team-tier-label-row">
          <div class="team-tier-label team-tier-label--founder">
            <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm0 2h14v2a1 1 0 01-1 1H6a1 1 0 01-1-1v-2z"/></svg>
            <span>FOUNDER &amp; OWNER</span>
          </div>
          <span class="team-division-count tabular-nums whitespace-nowrap">${founders.length} Anggota</span>
        </div>
        <div class="grid grid-cols-1 ${founderCols} gap-5 w-full items-stretch">
          ${founders
            .map(
              (m) => `
            <article class="team-founder-card">
              <div class="team-founder-avatar">
                <img src="${escapeHtml(m.avatar || '/assets/Logo%20LHC.png')}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
              </div>
              <div class="min-w-0 w-full text-center">
                <h4 class="team-founder-name truncate">${escapeHtml(m.name)}</h4>
                <div class="team-founder-role truncate">FOUNDER &amp; OWNER</div>
              </div>
            </article>`
            )
            .join('')}
        </div>
      </div>`);
  }

  const renderDivisionBox = (title, items, iconSvg, variant) => {
    if (!items.length) return '';
    const labelMod = variant === 'developer' ? 'team-tier-label--dev' : 'team-tier-label--admin';
    const avatarMod = variant === 'developer' ? 'team-pengurus-avatar--dev' : 'team-pengurus-avatar--admin';
    return `
      <div class="team-division-box">
        <div class="team-roster-header">
          <div class="team-tier-label ${labelMod}">
            ${iconSvg}
            <span>${escapeHtml(title)}</span>
          </div>
          <span class="team-division-count tabular-nums whitespace-nowrap">${items.length} Anggota</span>
        </div>
        <div class="flex flex-col gap-3">
          ${items
            .map((m) => {
              const roleLabel = String(m.tierRole || m.role || m.division || '').trim();
              const isLead = isHeadRole(roleLabel);
              const pillCls = isLead
                ? (variant === 'developer' ? 'team-role-pill team-role-pill--dev-lead' : 'team-role-pill team-role-pill--admin-lead')
                : (variant === 'developer' ? 'team-role-pill team-role-pill--dev' : 'team-role-pill team-role-pill--admin');
              return `
            <article class="team-pengurus-row-card${isLead ? ' team-pengurus-row-card--lead' : ''}">
              <div class="team-pengurus-avatar ${avatarMod}">
                <img src="${escapeHtml(m.avatar || '/assets/Logo%20LHC.png')}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
              </div>
              <div class="min-w-0 flex-1">
                <h4 class="team-pengurus-name truncate">${escapeHtml(m.name)}</h4>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span class="${pillCls}">${escapeHtml(roleLabel)}</span>
                </div>
              </div>
            </article>`;
            })
            .join('')}
        </div>
      </div>`;
  };

  const devIcon = '<svg class="w-4 h-4 shrink-0 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>';
  const adminIcon = '<svg class="w-4 h-4 shrink-0 text-violet-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>';

  const devBox = renderDivisionBox('DIVISI DEVELOPER', developers, devIcon, 'developer');
  const adminBox = renderDivisionBox('DIVISI ADMIN', admins, adminIcon, 'admin');
  if (devBox || adminBox) {
    sections.push(`<div class="grid grid-cols-1 ${devBox && adminBox ? 'lg:grid-cols-2' : ''} gap-6 items-start">${devBox}${adminBox}</div>`);
  }

  const renderRosterPanel = (title, items, variant) => {
    if (!items.length) return '';
    const iconSvg =
      variant === 'streamer'
        ? '<svg class="w-4 h-4 shrink-0 text-violet-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>'
        : '<svg class="w-4 h-4 shrink-0 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/></svg>';
    const countLabel = variant === 'streamer' ? `${items.length} Kreator` : `${items.length} Anggota`;
    return `
      <div class="team-roster-panel">
        <div class="team-roster-header">
          <div class="team-tier-label ${variant === 'staff' ? 'team-tier-label--staff' : 'team-tier-label--streamer'}">
            ${iconSvg}
            <span>${escapeHtml(title)}</span>
          </div>
          <span class="team-division-count tabular-nums whitespace-nowrap">${countLabel}</span>
        </div>
        <div class="team-roster-grid">
          ${items
            .map((m) => {
              const isStaffLead = variant === 'staff' && isHeadRole(m.tierRole);
              return `
            <div class="team-avatar-item">
              <div class="team-roster-avatar ${variant === 'staff' ? 'team-roster-avatar--staff' : 'team-roster-avatar--streamer'}">
                <img src="${escapeHtml(m.avatar || '/assets/Logo%20LHC.png')}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
              </div>
              <div class="team-roster-name truncate" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</div>
              ${isStaffLead ? '<span class="team-roster-sub text-emerald-400">Head Staff</span>' : ''}
            </div>`;
            })
            .join('')}
        </div>
      </div>`;
  };

  sections.push(renderRosterPanel('DIVISI STAFF & HELPER', helpers, 'staff'));
  sections.push(renderRosterPanel('OFFICIAL STREAMER', streamers, 'streamer'));

  return sections.filter(Boolean).join('');
}

const DEFAULT_FACTION_SKINS_SSR = {
  'kepolisian-daerah': 'https://assets.open.mp/assets/images/skins/280.png',
  'paramedis-kota': 'https://assets.open.mp/assets/images/skins/274.png',
  'pring-sewu-beach-club': 'https://assets.open.mp/assets/images/skins/167.png',
  'pemerintah-daerah': 'https://assets.open.mp/assets/images/skins/147.png',
  'bennys-automotive': 'https://assets.open.mp/assets/images/skins/50.png',
  uber: 'https://assets.open.mp/assets/images/skins/255.png',
  'pinky-tiger-club': 'https://assets.open.mp/assets/images/skins/172.png',
  'pewarta-berita-kota': 'https://assets.open.mp/assets/images/skins/187.png',
  'driftking-workshop': 'https://assets.open.mp/assets/images/skins/268.png',
  'jaya-abadi': 'https://assets.open.mp/assets/images/skins/309.png',
  'sri-mersing-resto': 'https://assets.open.mp/assets/images/skins/168.png',
};

function buildFactionsSsrHtml(factions, discordUrl) {
  if (!Array.isArray(factions) || !factions.length) return '';
  return factions
    .map((f) => {
      const open =
        f.isOpen !== undefined
          ? Boolean(f.isOpen)
          : String(f.status || 'Open Recruitment').toLowerCase().includes('open');
      const customPhoto = sanitizeSafeMediaUrl(f.imageUrl || f.image_url, '');
      const skinUrl =
        sanitizeSafeMediaUrl(f.skinImage, '') ||
        DEFAULT_FACTION_SKINS_SSR[String(f.id || '').toLowerCase().trim()] ||
        '/assets/Logo%20LHC.png';
      const statusBadge = `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${open ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' : 'bg-rose-500/20 text-rose-200 border-rose-400/40'}">${escapeHtml(f.status || 'Open Recruitment')}</span>`;
      const mediaHeader = customPhoto
        ? `<div class="relative aspect-video w-full bg-[#09090d] overflow-hidden border-b border-white/10"><img src="${escapeHtml(customPhoto)}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${escapeHtml(f.name || '')}" loading="lazy" decoding="async" class="w-full h-full object-cover" /><div class="absolute top-2.5 left-2.5">${statusBadge}</div></div>`
        : `<div class="relative h-40 w-full bg-gradient-to-b from-zinc-900/90 via-[#111116] to-[#0d0d12] overflow-hidden border-b border-white/10 flex items-end justify-center pt-4"><div class="absolute top-2.5 left-2.5 z-10">${statusBadge}</div><img src="${escapeHtml(skinUrl)}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="Karakter ${escapeHtml(f.name || '')}" loading="lazy" decoding="async" class="h-32 w-auto object-contain" /></div>`;
      return `
      <article class="pro-card pro-card-interactive rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          ${mediaHeader}
          <div class="p-5 pb-3">
            ${f.category ? `<div class="mb-2"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/25 truncate">${escapeHtml(f.category)}</span></div>` : ''}
            <h3 class="font-display text-lg font-bold text-white leading-tight">${escapeHtml(f.name || '')}</h3>
            <p class="text-xs text-zinc-400 mt-1.5 leading-relaxed">${escapeHtml(f.description || '')}</p>
          </div>
        </div>
        <div class="px-5 pb-5 pt-2">
          <a href="${escapeHtml(discordUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[44px] w-full inline-flex items-center justify-center rounded-xl font-bold text-xs ${open ? 'bg-indigo-600/20 border border-indigo-500/40 text-indigo-200' : 'bg-white/5 text-zinc-500'}">${open ? 'Daftar di Discord' : 'Tutup'}</a>
        </div>
      </article>`;
    })
    .join('');
}

function buildVehiclesSsrHtml(vehicles) {
  if (!Array.isArray(vehicles) || !vehicles.length) return '';
  return vehicles
    .slice(0, 9)
    .map((v) => {
      const rawMax = v.maxSlot ?? v.maxSlots ?? v.limit ?? v.stock;
      const maxSlot = (rawMax !== null && rawMax !== undefined && rawMax !== '' && Number.isFinite(Number(rawMax)) && Number(rawMax) > 0)
        ? Math.round(Number(rawMax))
        : -1;
      const sold = Number(v.sold ?? 0);
      const isProperty = v.category === 'Rumah / Properti';
      const slotText = maxSlot <= 0 ? 'UNLIMITED SLOT' : `${sold}/${maxSlot} SLOT`;
      const imgUrl = sanitizeSafeMediaUrl(v.image, '/assets/Logo%20LHC.png');
      const pricing = resolveVehicleEffectivePricing(v);
      const priceHtml = pricing.isDiscountActive
        ? `<div class="text-right shrink-0">
             <div class="text-[10px] line-through text-zinc-500">${escapeHtml(formatRupiah(pricing.originalPrice))}</div>
             <div class="text-xs font-extrabold text-violet-300">${escapeHtml(formatRupiah(pricing.effectivePrice))}</div>
           </div>`
        : `<span class="text-xs font-extrabold text-violet-300 shrink-0">${escapeHtml(formatRupiah(pricing.effectivePrice))}</span>`;
      const promoPill = pricing.isDiscountActive && pricing.promoBadge
        ? `<span class="absolute bottom-2.5 left-3 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-violet-500 text-black">${escapeHtml(pricing.promoBadge)}</span>`
        : '';
      return `
      <article class="pro-card rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          <div class="relative aspect-video w-full bg-[#0d0d10]">
            <img src="${escapeHtml(imgUrl)}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${escapeHtml(v.name || 'Kendaraan Donasi')}" loading="lazy" decoding="async" class="w-full h-full ${isProperty ? 'object-cover' : 'object-contain p-3'}" />
            <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-black/75 text-indigo-300 border border-white/10">${escapeHtml(v.category || 'Kendaraan')}</span>
            ${promoPill}
          </div>
          <div class="p-5 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-display text-xl font-bold text-white leading-tight">${escapeHtml(v.name || '')}</h3>
              ${priceHtml}
            </div>
            <div class="text-[11px] font-mono text-zinc-400">${isProperty ? 'Kategori Properti' : `Model ID: ${escapeHtml(String(v.modelId ?? '-'))}`} &bull; ${escapeHtml(slotText)}</div>
            <p class="text-xs text-zinc-400 leading-relaxed">${escapeHtml(v.description || v.specs || '')}</p>
          </div>
        </div>
      </article>`;
    })
    .join('');
}

function buildRulesSsrHtml(items, badgeCls, fallbackPrefix) {
  if (!Array.isArray(items) || !items.length) return '';
  return items
    .map(
      (r, idx) => `
      <div class="accordion-item rounded-xl bg-black/30 border border-white/10">
        <div class="p-4 flex items-center gap-3">
          <span class="px-2.5 py-1 rounded-lg font-mono text-xs font-bold shrink-0 ${badgeCls}">${escapeHtml(r.code || `${fallbackPrefix}${String(idx + 1).padStart(2, '0')}`)}</span>
          <h3 class="font-bold text-white text-sm sm:text-base">${escapeHtml(r.title || '')}</h3>
        </div>
        <div class="px-4 pb-4 text-xs sm:text-sm text-zinc-400 leading-relaxed border-t border-white/5 pt-3">${escapeHtml(r.description || '')}</div>
      </div>`
    )
    .join('');
}

function buildFaqSsrHtml(faqList) {
  if (!Array.isArray(faqList) || !faqList.length) return '';
  return faqList
    .map((it) => {
      const normalizedAnswer = String(it.answer || '').replace(/Order via Discord/gi, 'Beli via Discord');
      return `
      <article class="accordion-item pro-card rounded-2xl p-5 space-y-2">
        <h3 class="font-semibold text-sm sm:text-base text-white">${escapeHtml(it.question || '')}</h3>
        <p class="text-xs sm:text-sm text-zinc-400 leading-relaxed">${escapeHtml(normalizedAnswer)}</p>
      </article>`;
    })
    .join('');
}

const DEFAULT_JOIN_STEPS_SSR = [
  {
    step: '01',
    title: 'Join Discord & Verifikasi',
    description: 'Masuk ke server Discord resmi LogHorizon City untuk verifikasi warga, info terbaru, dan pendaftaran akun UCP.',
  },
  {
    step: '02',
    title: 'Daftar Akun UCP',
    description: 'Registrasi akun UCP melalui bot Discord agar nama karakter RP Anda terdaftar di database server.',
  },
  {
    step: '03',
    title: 'Install SA-MP (PC / Android)',
    description: 'Gunakan klien SA-MP 0.3.DL + SA-MP Voice untuk PC atau SA-MP Launcher di Android, lalu tambahkan IP 82.25.36.26:7035.',
  },
  {
    step: '04',
    title: 'Masuk Kota & Klaim Starterpack',
    description: 'Login ke kota, buat karakter Roleplay, dan langsung klaim Starterpack warga baru gratis di Bandara.',
  },
];

function buildQuickStartSsrHtml(joinSteps) {
  const steps = Array.isArray(joinSteps) && joinSteps.length ? joinSteps : DEFAULT_JOIN_STEPS_SSR;
  return steps
    .slice(0, 4)
    .map(
      (s, idx) => `
      <article class="pro-card rounded-2xl p-5 flex flex-col justify-between gap-3">
        <div>
          <span class="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-400/30 font-mono text-xs font-extrabold text-indigo-300">LANGKAH ${escapeHtml(s.step || String(idx + 1).padStart(2, '0'))}</span>
          <h3 class="font-display text-lg font-bold text-white mt-3 leading-snug">${escapeHtml(s.title || '')}</h3>
          <p class="text-xs sm:text-sm text-zinc-400 mt-1.5 leading-relaxed">${escapeHtml(s.description || '')}</p>
        </div>
      </article>`
    )
    .join('');
}

const DEFAULT_GALLERY_SSR = [
  {
    title: 'Pusat Kota Los Santos',
    caption: 'Distrik bisnis & balai kota dengan mapping modern dan pencahayaan malam.',
    image: '/assets/gallery-los-santos.jpg',
  },
  {
    title: 'Dermaga Santa Maria Beach',
    caption: 'Area dermaga, bianglala pantai, dan jalur aktivitas maritim warga.',
    image: '/assets/gallery-santa-maria.jpg',
  },
  {
    title: 'Las Venturas Boulevard',
    caption: 'Distrik hiburan malam, lampu neon kasino, dan lintasan cruise warga.',
    image: '/assets/gallery-las-venturas.jpg',
  },
  {
    title: 'Bukit Vinewood & Skyline Los Santos',
    caption: 'Panorama senja dari perbukitan Vinewood menghadap gemerlap pencakar langit Downtown Los Santos.',
    image: '/assets/gallery-vinewood.jpg?v=20261223-gtasa',
  },
  {
    title: 'Jembatan Gant Bridge San Fierro',
    caption: 'Ikon jembatan gantung merah San Fierro diselimuti kabut senja pesisir dan lampu kota.',
    image: '/assets/gallery-san-fierro.jpg?v=20261223-gtasa',
  },
  {
    title: 'Pelabuhan Kargo Ocean Docks',
    caption: 'Pusat logistik maritim, dermaga peti kemas, dan jalur distribusi kargo pekerja kota.',
    image: '/assets/gallery-dock-harbor.jpg?v=20261223-gtasa',
  },
];

function buildGallerySsrHtml(galleryList) {
  const list = Array.isArray(galleryList) && galleryList.length ? galleryList : DEFAULT_GALLERY_SSR;
  return list
    .map((item) => {
      const imgUrl = sanitizeSafeMediaUrl(item.image || item.imageUrl, '/assets/Logo%20LHC.png');
      return `
      <figure class="pro-card pro-card-interactive rounded-2xl overflow-hidden group cursor-zoom-in">
        <div class="relative aspect-video w-full bg-[#09090d] overflow-hidden">
          <img src="${escapeHtml(imgUrl)}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${escapeHtml(item.title || 'Galeri LogHorizon City')}" loading="lazy" decoding="async" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
        </div>
        <figcaption class="p-4">
          <h3 class="font-display text-base font-bold text-white leading-snug">${escapeHtml(item.title || 'Suasana Kota')}</h3>
          ${item.caption ? `<p class="text-xs text-zinc-400 mt-1 leading-relaxed">${escapeHtml(item.caption)}</p>` : ''}
        </figcaption>
      </figure>`;
    })
    .join('');
}

function formatWibDateTime(isoStr) {
  const ms = Date.parse(String(isoStr || ''));
  if (!Number.isFinite(ms)) return String(isoStr || '-');
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms)) + ' WIB'
    );
  } catch {
    return String(isoStr).slice(0, 10);
  }
}

function buildServerUpdatesSsrHtml(updatesList) {
  const list = Array.isArray(updatesList) ? updatesList : [];
  if (!list.length) {
    return '<div class="text-center py-8 rounded-2xl bg-[#111114] border border-white/10 text-sm text-zinc-400">Belum ada catatan pembaruan kota.</div>';
  }
  return list
    .slice(0, 6)
    .map((u) => {
      const imgUrl = sanitizeSafeMediaUrl(u.imageUrl || u.image_url || u.image, '');
      const highlights = Array.isArray(u.highlights) ? u.highlights.filter(Boolean) : [];
      const formattedDate = formatWibDateTime(u.created_at || u.date);
      const showSummaryOnly = highlights.length === 0 && Boolean(u.summary);
      return `
      <article class="pro-card rounded-2xl p-5 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            ${u.version ? `<span class="px-2.5 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/[0.06] text-white border border-white/10">${escapeHtml(u.version)}</span>` : ''}
            ${u.category ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/10 text-zinc-200">${escapeHtml(u.category)}</span>` : ''}
          </div>
          <time class="text-[11px] font-mono text-zinc-400 tabular-nums">${escapeHtml(formattedDate)}</time>
        </div>
        <h3 class="font-display text-lg font-bold text-white">${escapeHtml(u.title || '')}</h3>
        ${showSummaryOnly ? `<p class="text-xs sm:text-sm text-zinc-300 leading-relaxed">${escapeHtml(u.summary)}</p>` : ''}
        ${imgUrl ? `<div class="rounded-xl overflow-hidden border border-white/10 bg-[#09090d] aspect-video max-h-52"><img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(u.title || 'Update')}" loading="lazy" decoding="async" class="w-full h-full object-cover" /></div>` : ''}
        ${highlights.length ? `<ul class="space-y-1.5 text-xs sm:text-sm text-zinc-300 leading-relaxed">${highlights.slice(0, 4).map((h) => `<li class="flex items-start gap-2.5"><span class="mt-2 w-1 h-1 rounded-full bg-zinc-400 shrink-0" aria-hidden="true"></span><span>${escapeHtml(h)}</span></li>`).join('')}</ul>${highlights.length > 4 ? `<div class="text-[11px] font-semibold text-violet-300">+${highlights.length - 4} poin pembaruan lainnya</div>` : ''}` : ''}
      </article>`;
    })
    .join('');
}

function buildCityEventsSsrHtml(eventsList) {
  const list = Array.isArray(eventsList) ? eventsList : [];
  if (!list.length) return '';
  return list
    .slice(0, 6)
    .map((ev) => {
      const imgUrl = sanitizeSafeMediaUrl(ev.imageUrl || ev.image_url || ev.bannerUrl, '');
      return `
      <article class="pro-card rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          ${imgUrl ? `<div class="aspect-video w-full bg-[#09090d] overflow-hidden border-b border-white/10"><img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(ev.title || 'Event Kota')}" loading="lazy" decoding="async" class="w-full h-full object-cover" /></div>` : ''}
          <div class="p-4 space-y-1.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">${escapeHtml(ev.category || 'Event Komunitas')}</span>
            </div>
            <h3 class="font-display text-base font-bold text-white leading-snug">${escapeHtml(ev.title || '')}</h3>
            ${ev.description ? `<p class="text-xs text-zinc-400 line-clamp-2">${escapeHtml(ev.description)}</p>` : ''}
          </div>
        </div>
        <div class="px-4 pb-4 text-[11px] text-zinc-400 space-y-1">
          <div class="font-mono text-indigo-300">${escapeHtml(formatWibDate(ev.startAt || ev.start_at))}</div>
          ${ev.location ? `<div class="truncate">📍 ${escapeHtml(ev.location)}</div>` : ''}
        </div>
      </article>`;
    })
    .join('');
}

function buildTopSpendersSsr(topSpenders) {
  const getAmt = (s) => Number(s?.total_donasi ?? s?.totalMonthly ?? s?.total ?? s?.amount ?? 0);
  const list = Array.isArray(topSpenders)
    ? topSpenders.filter((s) => getAmt(s) > 0)
    : [];
  if (!list.length) {
    return { hasData: false, podiumHtml: '', listHtml: '' };
  }
  const sorted = [...list].sort((a, b) => getAmt(b) - getAmt(a));
  const displayName = (s) => (s.is_anonymous || s.isAnonymous ? 'Anonymous Sultan' : String(s.nama_ic || s.name || s.icName || 'Donatur'));
  const top3 = sorted.slice(0, 3);
  const rest = sorted.slice(3, 10);
  const podiumHtml = top3
    .map((s, idx) => `
      <article class="pro-card rounded-2xl p-5 text-center space-y-2 border ${idx === 0 ? 'border-violet-400/50 bg-violet-950/20' : 'border-white/10'}">
        <div class="text-xs font-extrabold uppercase tracking-wider text-violet-300">#${idx + 1} TOP SULTAN</div>
        <div class="font-display text-lg font-bold text-white truncate">${escapeHtml(displayName(s))}</div>
        <div class="font-mono text-sm font-extrabold text-emerald-300">${escapeHtml(formatRupiah(getAmt(s)))}</div>
      </article>`)
    .join('');
  const listHtml = rest
    .map((s, idx) => `
      <div class="px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm">
        <div class="flex items-center gap-3 min-w-0">
          <span class="font-mono font-bold text-zinc-400 w-6">#${idx + 4}</span>
          <span class="font-semibold text-white truncate">${escapeHtml(displayName(s))}</span>
        </div>
        <span class="font-mono font-bold text-emerald-300 shrink-0">${escapeHtml(formatRupiah(getAmt(s)))}</span>
      </div>`)
    .join('');
  return { hasData: true, podiumHtml, listHtml };
}

async function resolveEdgeServerStatus(env, serverAddress) {
  let cached = null;
  try {
    const row = await env.DB
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
      .bind('server_status_cache')
      .first();
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (String(parsed.ip || '') === String(serverAddress) && parsed.players !== null && parsed.players !== undefined) {
        const ageMs = Date.now() - new Date(row.updated_at || parsed.updatedAt || 0).getTime();
        cached = { ...parsed, ageMs };
        if (ageMs <= 2 * 60 * 1000) return cached;
      }
    }
  } catch {
    // continue to live race
  }

  try {
    const liveRes = await Promise.race([
      fetchLiveServerStatus({ env }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('edge-status-timeout')), 1800)),
    ]);
    if (liveRes && liveRes.ok) {
      const data = await liveRes.json();
      if (data && data.players !== null && data.players !== undefined) {
        return data;
      }
    }
  } catch {
    // fallback to cached or default
  }

  if (cached) return cached;
  return { players: 0, maxPlayers: 100, ping: 64 };
}

function buildHomeNewsSsrHtml(newsList) {
  if (!Array.isArray(newsList) || !newsList.length) return '';
  return newsList
    .slice(0, 3)
    .map((n) => {
      const slug = encodeURIComponent(String(n.slug || n.id || ''));
      const imgUrl = sanitizeSafeMediaUrl(n.cover_image, '/assets/vehicle-placeholder.svg');
      return `
      <a href="/news?slug=${escapeHtml(slug)}" class="pro-card pro-card-interactive rounded-2xl overflow-hidden flex flex-col justify-between group">
        <div>
          <div class="relative aspect-video w-full bg-[#09090d] overflow-hidden border-b border-white/10">
            <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(n.title || 'Berita LHNews')}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
            <span class="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-violet-500/20 border border-violet-400/40 text-zinc-200">${escapeHtml(n.category || 'Berita Kota')}</span>
          </div>
          <div class="p-4 space-y-1.5">
            <h3 class="font-bold text-sm sm:text-base text-white leading-snug line-clamp-2">${escapeHtml(n.title || '')}</h3>
            <p class="text-xs text-zinc-400 line-clamp-2 leading-relaxed">${escapeHtml(n.summary || '')}</p>
          </div>
        </div>
        <div class="px-4 pb-4 text-[11px] font-mono text-zinc-400 flex items-center justify-between gap-2">
          <span class="truncate text-violet-300">${escapeHtml(n.author_ic_name || 'Redaksi LHNews')}</span>
          <span class="shrink-0">${escapeHtml(formatWibDate(n.created_at))}</span>
        </div>
      </a>`;
    })
    .join('');
}

function buildHomeJsonLd(siteData, staffPublicList, newsList) {
  const gs = siteData?.globalSettings || {};
  const srv = siteData?.server || {};
  const serverIp = String(gs.serverIp || (srv.ip ? `${srv.ip}:${srv.port || 7035}` : '82.25.36.26:7035')).trim();
  const serverMode = String(gs.serverMode || srv.mode || 'N:RP V0.1.6').trim();
  const discordUrl = sanitizeSafeMediaUrl(gs.discordInviteUrl || srv.discordUrl, 'https://discord.gg/XkyGGmVaH3');

  const founders = staffPublicList
    .filter((s) => s.division === 'Founder')
    .map((s) => ({ '@type': 'Person', name: s.name, jobTitle: s.role }));
  const members = staffPublicList
    .filter((s) => s.division !== 'Founder')
    .map((s) => ({ '@type': 'Person', name: s.name, jobTitle: `${s.role} (${s.division})` }));

  const graph = [
    {
      '@type': 'WebSite',
      '@id': `${BASE_URL}/#website`,
      url: `${BASE_URL}/`,
      name: 'LogHorizon City — Official SA-MP Roleplay Portal',
      alternateName: ['Logcity SAMP', 'LogHorizon City Roleplay', 'LHC Roleplay'],
      inLanguage: 'id-ID',
      description: `Portal resmi LogHorizon City (Logcity SAMP), server GTA SA-MP Roleplay Indonesia cross-platform PC & Android. IP: ${serverIp}`,
    },
    {
      '@type': 'Organization',
      '@id': `${BASE_URL}/#organization`,
      name: 'LogHorizon City',
      alternateName: 'Logcity SAMP',
      url: `${BASE_URL}/`,
      logo: `${BASE_URL}/assets/Logo%20LHC.png`,
      image: DEFAULT_OG_IMAGE,
      sameAs: [discordUrl, 'https://loghorizonstudio.web.id/'],
      parentOrganization: {
        '@type': 'Organization',
        name: 'LogHorizon Studio',
        url: 'https://loghorizonstudio.web.id/',
      },
      ...(founders.length ? { founder: founders } : {}),
      ...(members.length ? { member: members } : {}),
    },
    {
      '@type': 'VideoGame',
      '@id': `${BASE_URL}/#gameserver`,
      name: 'LOGHORIZON CITY Roleplay',
      alternateName: `Logcity SAMP (${serverIp})`,
      url: `${BASE_URL}/`,
      image: DEFAULT_OG_IMAGE,
      genre: ['Roleplay', 'Multiplayer', 'Action'],
      gamePlatform: ['PC (SA-MP 0.3.DL)', 'Android (SA-MP Launcher)'],
      inLanguage: 'id-ID',
      softwareVersion: serverMode,
      description: `Server GTA SA-MP Roleplay Indonesia (IP: ${serverIp}, 100 Slot Pemain, Voice Chat, ${(siteData?.factions || []).length || 11} Fraksi Whitelist).`,
      publisher: { '@id': `${BASE_URL}/#organization` },
    },
  ];

  const faqItems = (Array.isArray(siteData?.faq) ? siteData.faq : [])
    .filter((f) => f?.question && f?.answer)
    .slice(0, 10)
    .map((f) => ({
      '@type': 'Question',
      name: String(f.question),
      acceptedAnswer: { '@type': 'Answer', text: String(f.answer) },
    }));
  if (faqItems.length) {
    graph.push({ '@type': 'FAQPage', '@id': `${BASE_URL}/#faq`, mainEntity: faqItems });
  }

  const newsItems = (Array.isArray(newsList) ? newsList : []).slice(0, 6).map((n, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    url: `${BASE_URL}/news?slug=${encodeURIComponent(String(n.slug || n.id || ''))}`,
    name: String(n.title || ''),
  }));
  if (newsItems.length) {
    graph.push({
      '@type': 'ItemList',
      '@id': `${BASE_URL}/#lhnews-list`,
      name: 'Headline LHNews Terbaru',
      itemListElement: newsItems,
    });
  }

  return { '@context': 'https://schema.org', '@graph': graph };
}

export async function hydrateHomePageHtml(response, env) {
  const ct = String(response?.headers?.get('Content-Type') || '').toLowerCase();
  if (!response?.ok || !ct.includes('text/html') || !env?.DB) {
    return response;
  }

  try {
    const siteData = await getSiteDataFromDb(env.DB, { includeAdminData: false });
    if (!siteData) return response;

    const serverIp = String(
      siteData.globalSettings?.serverIp ||
        (siteData.server?.ip ? `${siteData.server.ip}:${siteData.server.port || 7035}` : '82.25.36.26:7035')
    ).trim();

    const [newsList, edgeStatus] = await Promise.all([
      Array.isArray(siteData.cityNews) && siteData.cityNews.length
        ? Promise.resolve(siteData.cityNews)
        : getCityNewsFromDb(env.DB, { onlyPublished: true, limit: 6 }),
      resolveEdgeServerStatus(env, serverIp),
    ]);

    const discordUrl = sanitizeSafeMediaUrl(
      siteData.globalSettings?.discordInviteUrl || siteData.server?.discordUrl,
      'https://discord.gg/XkyGGmVaH3'
    );
    const staffPublicList = normalizeStaffForPublicSsr(siteData.staff, siteData.divisionHeads);
    const staffHtml = buildStaffSsrHtml(staffPublicList);
    const factionsHtml = buildFactionsSsrHtml(siteData.factions, discordUrl);
    const vehiclesHtml = buildVehiclesSsrHtml(siteData.vehicles);
    const cityRulesHtml = buildRulesSsrHtml(siteData.rules?.cityRules, 'bg-indigo-600/20 text-indigo-300', '');
    const crimRulesHtml = buildRulesSsrHtml(siteData.rules?.criminalRules, 'bg-rose-600/20 text-rose-300', 'KR-');
    const glossHtml = buildRulesSsrHtml(siteData.rules?.rpGlossary, 'bg-purple-600/20 text-purple-300', 'RP-');
    const faqHtml = buildFaqSsrHtml(siteData.faq);
    const newsHtml = buildHomeNewsSsrHtml(newsList);
    const quickStartHtml = buildQuickStartSsrHtml(siteData.joinSteps);
    const galleryHtml = buildGallerySsrHtml(siteData.gallery);
    const updatesList = Array.isArray(siteData.serverUpdates) ? siteData.serverUpdates : [];
    const updatesHtml = buildServerUpdatesSsrHtml(updatesList);
    const eventsList = Array.isArray(siteData.events) ? siteData.events : [];
    const eventsHtml = buildCityEventsSsrHtml(eventsList);
    const topSpendersSsr = buildTopSpendersSsr(siteData.topSpenders);
    const jsonLdPayload = safeJsonLd(buildHomeJsonLd(siteData, staffPublicList, newsList));

    const playersVal = Number(edgeStatus?.players ?? 0);
    const maxPlayersVal = Number(edgeStatus?.maxPlayers ?? siteData.server?.maxPlayers ?? 100) || 100;
    const rawPing = Number(edgeStatus?.ping ?? 64);
    const pingVal = Number.isFinite(rawPing) && rawPing > 0 && rawPing <= 350 ? Math.round(rawPing) : 64;

    const rewriter = new HTMLRewriter()
      .on('#lh-jsonld', {
        element(el) {
          el.setInnerContent(jsonLdPayload, { html: true });
        },
      })
      .on('#status-players', {
        element(el) {
          el.setInnerContent(`${playersVal} / ${maxPlayersVal} Pemain`);
        },
      })
      .on('#status-ping', {
        element(el) {
          el.setInnerContent(`${pingVal} ms`);
        },
      })
      .on('#update-count-pill', {
        element(el) {
          el.setInnerContent(String(updatesList.length));
        },
      })
      .on('#quick-start-grid', {
        element(el) {
          el.setInnerContent(quickStartHtml, { html: true });
        },
      })
      .on('#gallery-grid', {
        element(el) {
          el.setInnerContent(galleryHtml, { html: true });
        },
      })
      .on('#server-updates-timeline', {
        element(el) {
          if (updatesList.length === 0) {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setInnerContent('', { html: true });
          } else {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
            el.setInnerContent(updatesHtml, { html: true });
          }
        },
      })
      .on('#server-updates-empty', {
        element(el) {
          if (updatesList.length === 0) {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
            el.removeAttribute('hidden');
            el.removeAttribute('aria-hidden');
          } else {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setAttribute('hidden', '');
            el.setAttribute('aria-hidden', 'true');
          }
        },
      })
      .on('#flash-sale-banner', {
        element(el) {
          const hasActiveFlash = (Array.isArray(siteData?.vehicles) ? siteData.vehicles : []).some(
            (v) => resolveVehicleEffectivePricing(v).isFlashSaleActive
          );
          if (hasActiveFlash) {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
            el.removeAttribute('hidden');
            el.setAttribute('aria-hidden', 'false');
          } else {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setAttribute('hidden', '');
            el.setAttribute('aria-hidden', 'true');
          }
        },
      });

    if (eventsList.length === 0) {
      rewriter
        .on('#next-big-event-card', {
          element(el) {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setAttribute('hidden', '');
            el.setAttribute('aria-hidden', 'true');
          },
        })
        .on('#event-filter-bar', {
          element(el) {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setAttribute('hidden', '');
            el.setAttribute('aria-hidden', 'true');
          },
        })
        .on('#city-events-grid', {
          element(el) {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setAttribute('hidden', '');
            el.setAttribute('aria-hidden', 'true');
            el.setInnerContent('', { html: true });
          },
        })
        .on('#city-events-empty', {
          element(el) {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
            el.removeAttribute('hidden');
            el.removeAttribute('aria-hidden');
            el.setInnerContent('Belum ada jadwal event mendatang.');
          },
        });
    } else {
      const primaryEv = eventsList.find((e) => e.isPinned || e.is_pinned) || eventsList[0];
      rewriter
        .on('#next-big-event-card', {
          element(el) {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
            el.removeAttribute('hidden');
            el.setAttribute('aria-hidden', 'false');
          },
        })
        .on('#event-filter-bar', {
          element(el) {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
            el.removeAttribute('hidden');
            el.removeAttribute('aria-hidden');
          },
        })
        .on('#city-events-empty', {
          element(el) {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `hidden ${cls}`.trim());
            el.setAttribute('hidden', '');
            el.setAttribute('aria-hidden', 'true');
          },
        })
        .on('#next-event-title', {
          element(el) {
            el.setInnerContent(String(primaryEv.title || 'Event Kota'));
          },
        })
        .on('#next-event-category', {
          element(el) {
            el.setInnerContent(String(primaryEv.category || 'Event Komunitas'));
          },
        })
        .on('#next-event-desc', {
          element(el) {
            el.setInnerContent(String(primaryEv.description || ''));
          },
        })
        .on('#next-event-time', {
          element(el) {
            el.setInnerContent(formatWibDate(primaryEv.startAt || primaryEv.start_at));
          },
        })
        .on('#next-event-location', {
          element(el) {
            el.setInnerContent(`📍 ${String(primaryEv.location || 'Los Santos')}`);
          },
        })
        .on('#next-event-reward', {
          element(el) {
            el.setInnerContent(`🏆 ${String(primaryEv.reward || 'Hadiah Menarik')}`);
          },
        })
        .on('#city-events-grid', {
          element(el) {
            el.setInnerContent(eventsHtml, { html: true });
          },
        });
    }

    if (topSpendersSsr.hasData) {
      rewriter.on('#top-spenders-podium', {
        element(el) {
          el.setInnerContent(topSpendersSsr.podiumHtml, { html: true });
        },
      });
      if (topSpendersSsr.listHtml) {
        rewriter.on('#top-spenders-list', {
          element(el) {
            el.setInnerContent(topSpendersSsr.listHtml, { html: true });
          },
        });
      }
    } else {
      rewriter
        .on('#top-spenders-list-wrap', {
          element(el) {
            const cls = String(el.getAttribute('class') || '');
            if (!/\bhidden\b/.test(cls)) el.setAttribute('class', `${cls} hidden`.trim());
          },
        })
        .on('#top-spenders-empty', {
          element(el) {
            const cls = String(el.getAttribute('class') || '').replace(/\bhidden\b/g, '').trim();
            el.setAttribute('class', cls);
          },
        });
    }

    if (newsHtml) {
      rewriter.on('#home-news-grid', {
        element(el) {
          el.setInnerContent(newsHtml, { html: true });
        },
      });
    }
    if (cityRulesHtml) {
      rewriter.on('#tab-city-rules', {
        element(el) {
          el.setInnerContent(cityRulesHtml, { html: true });
        },
      });
    }
    if (crimRulesHtml) {
      rewriter.on('#tab-kriminal', {
        element(el) {
          el.setInnerContent(crimRulesHtml, { html: true });
        },
      });
    }
    if (glossHtml) {
      rewriter.on('#tab-kamus-rp', {
        element(el) {
          el.setInnerContent(glossHtml, { html: true });
        },
      });
    }
    if (vehiclesHtml) {
      rewriter.on('#donation-grid', {
        element(el) {
          el.setInnerContent(vehiclesHtml, { html: true });
        },
      });
    }
    if (factionsHtml) {
      rewriter.on('#factions-grid', {
        element(el) {
          el.setInnerContent(factionsHtml, { html: true });
        },
      });
    }
    if (faqHtml) {
      rewriter.on('#faq-accordion', {
        element(el) {
          el.setInnerContent(faqHtml, { html: true });
        },
      });
    }
    if (staffHtml) {
      rewriter.on('#staff-grid', {
        element(el) {
          el.setInnerContent(staffHtml, { html: true });
        },
      });
    }

    const transformed = rewriter.transform(response);
    const headers = new Headers(transformed.headers);
    headers.delete('Content-Length');
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    headers.set('X-Edge-Hydrated', '1');
    return new Response(transformed.body, {
      status: transformed.status,
      statusText: transformed.statusText,
      headers,
    });
  } catch (err) {
    console.error('[Edge SEO Home Hydration] Fallback to static:', err?.message || err);
    return response;
  }
}

export async function hydrateNewsPageHtml(response, env, url) {
  const ct = String(response?.headers?.get('Content-Type') || '').toLowerCase();
  if (!response?.ok || !ct.includes('text/html') || !env?.DB) {
    return response;
  }

  try {
    const articles = await getCityNewsFromDb(env.DB, { onlyPublished: true, limit: 30 });
    const reqSlug = String(url?.searchParams?.get('slug') || '').trim();
    const matched = reqSlug
      ? articles.find((a) => String(a.slug || '') === reqSlug || String(a.id || '') === reqSlug)
      : null;

    const lead = articles[0] || null;
    const heroHtml = lead
      ? `
      <a href="/news?slug=${escapeHtml(encodeURIComponent(String(lead.slug || lead.id)))}" class="block rounded-3xl pro-card overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div class="lg:col-span-7 aspect-video lg:aspect-auto bg-[#09090d] min-h-[220px]">
          <img src="${escapeHtml(sanitizeSafeMediaUrl(lead.cover_image, '/assets/vehicle-placeholder.svg'))}" alt="${escapeHtml(lead.title || 'Headline LHNews')}" class="w-full h-full object-cover" />
        </div>
        <div class="lg:col-span-5 p-5 sm:p-7 flex flex-col justify-between gap-4">
          <div class="space-y-2.5">
            <span class="inline-block px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 text-[10px] font-bold uppercase text-zinc-200">${escapeHtml(lead.category || 'Breaking News')}</span>
            <h2 class="font-serif text-xl sm:text-2xl font-extrabold text-white leading-snug">${escapeHtml(lead.title || '')}</h2>
            <p class="text-xs sm:text-sm text-zinc-300 leading-relaxed">${escapeHtml(lead.summary || '')}</p>
          </div>
          <div class="text-xs font-mono text-violet-300">${escapeHtml(lead.author_ic_name || 'Redaksi LHNews')} &bull; ${escapeHtml(formatWibDate(lead.created_at))}</div>
        </div>
      </a>`
      : '';

    const gridHtml = articles
      .map(
        (n) => `
      <a href="/news?slug=${escapeHtml(encodeURIComponent(String(n.slug || n.id)))}" class="pro-card pro-card-interactive rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          <div class="aspect-video w-full bg-[#09090d] border-b border-white/10">
            <img src="${escapeHtml(sanitizeSafeMediaUrl(n.cover_image, '/assets/vehicle-placeholder.svg'))}" alt="${escapeHtml(n.title || '')}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
          </div>
          <div class="p-4 space-y-2">
            <span class="inline-block px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/30 text-[10px] font-bold uppercase text-zinc-200">${escapeHtml(n.category || 'Berita Kota')}</span>
            <h3 class="font-bold text-base text-white leading-snug">${escapeHtml(n.title || '')}</h3>
            <p class="text-xs text-zinc-400 line-clamp-3 leading-relaxed">${escapeHtml(n.summary || '')}</p>
          </div>
        </div>
        <div class="px-4 pb-4 text-[11px] font-mono text-zinc-400">${escapeHtml(n.author_ic_name || 'Redaksi LHNews')} &bull; ${escapeHtml(formatWibDate(n.created_at))}</div>
      </a>`
      )
      .join('');

    const pageTitle = matched
      ? `${matched.title} — LHNews LogHorizon City`
      : 'LHNews — Koran Digital & Berita Resmi LogHorizon City';
    const pageDesc = matched
      ? String(matched.summary || matched.content || '').slice(0, 160)
      : 'Koran digital resmi LogHorizon City Roleplay — Berita terkini kota, kriminal & kepolisian, bisnis otomotif, hiburan, dan gosip warga.';
    const pageUrl = matched
      ? `${BASE_URL}/news?slug=${encodeURIComponent(String(matched.slug))}`
      : `${BASE_URL}/news`;
    const pageImg = matched ? toAbsoluteUrl(matched.cover_image, DEFAULT_OG_IMAGE) : DEFAULT_OG_IMAGE;

    const jsonLdObj = matched
      ? {
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          mainEntityOfPage: { '@type': 'WebPage', '@id': pageUrl },
          headline: String(matched.title || ''),
          description: pageDesc,
          image: [pageImg],
          datePublished: String(matched.created_at || ''),
          dateModified: String(matched.updated_at || matched.created_at || ''),
          author: {
            '@type': 'Person',
            name: String(matched.author_ic_name || 'Redaksi LHNews'),
          },
          publisher: {
            '@type': 'Organization',
            name: 'LHNews — LogHorizon City',
            logo: { '@type': 'ImageObject', url: `${BASE_URL}/assets/Logo%20LHC.png` },
          },
        }
      : {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'NewsMediaOrganization',
              '@id': `${BASE_URL}/news#publisher`,
              name: 'LHNews — Pewarta Berita Kota LOGHORIZON CITY',
              url: `${BASE_URL}/news`,
              logo: `${BASE_URL}/assets/Logo%20LHC.png`,
            },
            {
              '@type': 'CollectionPage',
              '@id': `${BASE_URL}/news#webpage`,
              url: `${BASE_URL}/news`,
              name: 'LHNews — Koran Digital & Berita Resmi LogHorizon City',
              inLanguage: 'id-ID',
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: articles.slice(0, 12).map((a, idx) => ({
                  '@type': 'ListItem',
                  position: idx + 1,
                  url: `${BASE_URL}/news?slug=${encodeURIComponent(String(a.slug || a.id))}`,
                  name: String(a.title || ''),
                })),
              },
            },
          ],
        };

    const rewriter = new HTMLRewriter()
      .on('title', { element(el) { el.setInnerContent(pageTitle); } })
      .on('meta[name="description"]', { element(el) { el.setAttribute('content', pageDesc); } })
      .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', pageUrl); } })
      .on('meta[property="og:url"]', { element(el) { el.setAttribute('content', pageUrl); } })
      .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', pageTitle); } })
      .on('meta[property="og:description"]', { element(el) { el.setAttribute('content', pageDesc); } })
      .on('meta[property="og:image"]', { element(el) { el.setAttribute('content', pageImg); } })
      .on('meta[name="twitter:title"]', { element(el) { el.setAttribute('content', pageTitle); } })
      .on('meta[name="twitter:description"]', { element(el) { el.setAttribute('content', pageDesc); } })
      .on('meta[name="twitter:image"]', { element(el) { el.setAttribute('content', pageImg); } })
      .on('#lh-news-jsonld', { element(el) { el.setInnerContent(safeJsonLd(jsonLdObj), { html: true }); } })
      .on('#news-total-count', { element(el) { el.setInnerContent(`${articles.length} Artikel`); } });

    if (heroHtml) {
      rewriter.on('#news-hero-headline', {
        element(el) {
          el.setInnerContent(heroHtml, { html: true });
        },
      });
    }
    if (gridHtml) {
      rewriter.on('#news-articles-grid', {
        element(el) {
          el.setInnerContent(gridHtml, { html: true });
        },
      });
    }

    const transformed = rewriter.transform(response);
    const headers = new Headers(transformed.headers);
    headers.delete('Content-Length');
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    headers.set('X-Edge-Hydrated', '1');
    return new Response(transformed.body, {
      status: transformed.status,
      statusText: transformed.statusText,
      headers,
    });
  } catch (err) {
    console.error('[Edge SEO News Hydration] Fallback to static:', err?.message || err);
    return response;
  }
}
