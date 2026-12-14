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
  sanitizeSafeMediaUrl,
} from './_db.js';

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

function normalizeStaffForPublicSsr(rawStaff) {
  const expanded = [];
  for (const m of Array.isArray(rawStaff) ? rawStaff : []) {
    if (!m || !m.name) continue;
    const canonical = resolveCanonicalStaffRole(m.role, m.division);
    const base = {
      name: String(m.name).trim(),
      role: canonical.role,
      division: canonical.division,
      avatar: sanitizeSafeMediaUrl(m.avatar, ''),
    };
    expanded.push(base);
    if (Array.isArray(m.extraRoles)) {
      for (const er of m.extraRoles) {
        if (!er || (!er.role && !er.key)) continue;
        const c = resolveCanonicalStaffRole(er.role || er.key, er.division);
        expanded.push({ ...base, division: c.division, role: c.role });
      }
    }
  }
  return expanded;
}

function buildStaffSsrHtml(staffList) {
  if (!staffList.length) return '';
  const founders = staffList.filter((s) => s.division === 'Founder');
  const managers = staffList.filter((s) =>
    ['Developer', 'Admin', 'Pengurus'].includes(s.division)
  );
  const helpers = staffList.filter((s) => s.division === 'Staff & Helper');
  const streamers = staffList.filter((s) => s.division === 'Official Streamer');

  const renderGroup = (heading, items, badgeClass) => {
    if (!items.length) return '';
    return `
      <div class="space-y-3">
        <h3 class="text-center font-display text-sm sm:text-base font-extrabold tracking-[0.2em] text-zinc-200 uppercase">${escapeHtml(heading)}</h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          ${items
            .map(
              (m) => `
            <article class="pro-card rounded-2xl p-4 flex items-center gap-3.5 min-w-0">
              <img src="${escapeHtml(m.avatar || './assets/logo-fallback.svg')}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" class="w-12 h-12 rounded-full object-cover border border-white/15 shrink-0" />
              <div class="min-w-0">
                <div class="text-sm font-bold text-white truncate">${escapeHtml(m.name)}</div>
                <span class="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${badgeClass}">${escapeHtml(m.role)}</span>
              </div>
            </article>`
            )
            .join('')}
        </div>
      </div>`;
  };

  return [
    renderGroup('FOUNDER & OWNER', founders, 'bg-violet-500/20 text-violet-300 border border-violet-400/40'),
    renderGroup('DIVISI PENGURUS (DEVELOPER & ADMIN)', managers, 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/35'),
    renderGroup('STAFF & HELPER', helpers, 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'),
    renderGroup('OFFICIAL STREAMER', streamers, 'bg-purple-500/20 text-purple-200 border border-purple-400/35'),
  ]
    .filter(Boolean)
    .join('');
}

function buildFactionsSsrHtml(factions, discordUrl) {
  if (!Array.isArray(factions) || !factions.length) return '';
  return factions
    .map((f) => {
      const open =
        f.isOpen !== undefined
          ? Boolean(f.isOpen)
          : String(f.status || 'Open Recruitment').toLowerCase().includes('open');
      return `
      <article class="pro-card pro-card-interactive rounded-2xl p-5 flex flex-col justify-between gap-3">
        <div>
          <div class="flex items-center justify-between gap-2 mb-2.5">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border ${open ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border-rose-500/30'}">${escapeHtml(f.status || 'Open Recruitment')}</span>
            ${f.category ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/25 truncate">${escapeHtml(f.category)}</span>` : ''}
          </div>
          <h3 class="font-display text-lg font-bold text-white leading-tight">${escapeHtml(f.name || '')}</h3>
          <p class="text-xs text-zinc-400 mt-1 leading-relaxed">${escapeHtml(f.description || '')}</p>
        </div>
        <a href="${escapeHtml(discordUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[42px] w-full inline-flex items-center justify-center rounded-xl font-bold text-xs ${open ? 'bg-indigo-600/20 border border-indigo-500/40 text-indigo-200' : 'bg-white/5 text-zinc-500'}">${open ? 'Daftar di Discord' : 'Tutup'}</a>
      </article>`;
    })
    .join('');
}

function buildVehiclesSsrHtml(vehicles) {
  if (!Array.isArray(vehicles) || !vehicles.length) return '';
  return vehicles
    .slice(0, 9)
    .map((v) => {
      const maxSlot = Number(v.maxSlot ?? -1);
      const sold = Number(v.sold ?? 0);
      const slotText = maxSlot < 0 ? 'UNLIMITED SLOT' : `${sold}/${maxSlot} SLOT`;
      const imgUrl = sanitizeSafeMediaUrl(v.image, './assets/vehicle-placeholder.svg');
      return `
      <article class="pro-card rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          <div class="relative aspect-video w-full bg-[#0d0d10]">
            <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(v.name || 'Kendaraan Donasi')}" loading="lazy" decoding="async" class="w-full h-full object-contain p-3" />
            <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-black/75 text-indigo-300 border border-white/10">${escapeHtml(v.category || 'Kendaraan')}</span>
          </div>
          <div class="p-5 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-display text-xl font-bold text-white leading-tight">${escapeHtml(v.name || '')}</h3>
              <span class="text-xs font-extrabold text-violet-300 shrink-0">${escapeHtml(formatRupiah(v.price))}</span>
            </div>
            <div class="text-[11px] font-mono text-zinc-400">Model ID: ${escapeHtml(String(v.modelId ?? '-'))} &bull; ${escapeHtml(slotText)}</div>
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
    .map(
      (it) => `
      <article class="accordion-item pro-card rounded-2xl p-5 space-y-2">
        <h3 class="font-semibold text-sm sm:text-base text-white">${escapeHtml(it.question || '')}</h3>
        <p class="text-xs sm:text-sm text-zinc-400 leading-relaxed">${escapeHtml(it.answer || '')}</p>
      </article>`
    )
    .join('');
}

function buildHomeNewsSsrHtml(newsList) {
  if (!Array.isArray(newsList) || !newsList.length) return '';
  return newsList
    .slice(0, 3)
    .map((n) => {
      const slug = encodeURIComponent(String(n.slug || n.id || ''));
      const imgUrl = sanitizeSafeMediaUrl(n.cover_image, './assets/vehicle-placeholder.svg');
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
  const serverMode = String(gs.serverMode || srv.mode || 'N:RP V0.1.5').trim();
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
      logo: `${BASE_URL}/assets/logo.png`,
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
    const siteData = await getSiteDataFromDb(env.DB);
    if (!siteData) return response;

    const newsList = Array.isArray(siteData.cityNews) && siteData.cityNews.length
      ? siteData.cityNews
      : await getCityNewsFromDb(env.DB, { onlyPublished: true, limit: 6 });

    const discordUrl = sanitizeSafeMediaUrl(
      siteData.globalSettings?.discordInviteUrl || siteData.server?.discordUrl,
      'https://discord.gg/XkyGGmVaH3'
    );
    const staffPublicList = normalizeStaffForPublicSsr(siteData.staff);
    const staffHtml = buildStaffSsrHtml(staffPublicList);
    const factionsHtml = buildFactionsSsrHtml(siteData.factions, discordUrl);
    const vehiclesHtml = buildVehiclesSsrHtml(siteData.vehicles);
    const cityRulesHtml = buildRulesSsrHtml(siteData.rules?.cityRules, 'bg-indigo-600/20 text-indigo-300', '');
    const crimRulesHtml = buildRulesSsrHtml(siteData.rules?.criminalRules, 'bg-rose-600/20 text-rose-300', 'KR-');
    const glossHtml = buildRulesSsrHtml(siteData.rules?.rpGlossary, 'bg-purple-600/20 text-purple-300', 'RP-');
    const faqHtml = buildFaqSsrHtml(siteData.faq);
    const newsHtml = buildHomeNewsSsrHtml(newsList);
    const jsonLdPayload = safeJsonLd(buildHomeJsonLd(siteData, staffPublicList, newsList));

    const rewriter = new HTMLRewriter()
      .on('#lh-jsonld', {
        element(el) {
          el.setInnerContent(jsonLdPayload, { html: true });
        },
      });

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
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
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
          <img src="${escapeHtml(sanitizeSafeMediaUrl(lead.cover_image, './assets/vehicle-placeholder.svg'))}" alt="${escapeHtml(lead.title || 'Headline LHNews')}" class="w-full h-full object-cover" />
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
            <img src="${escapeHtml(sanitizeSafeMediaUrl(n.cover_image, './assets/vehicle-placeholder.svg'))}" alt="${escapeHtml(n.title || '')}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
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
            logo: { '@type': 'ImageObject', url: `${BASE_URL}/assets/logo.png` },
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
              logo: `${BASE_URL}/assets/logo.png`,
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
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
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
