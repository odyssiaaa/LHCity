/**
 * LogHorizon City — Cloudflare Pages Function: /sitemap.xml
 * Dynamic XML Sitemap combining core public pages and published LHNews articles from D1.
 */

import { getCityNewsFromDb } from './_db.js';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(val) {
  const ms = Date.parse(String(val || ''));
  if (!Number.isFinite(ms)) return new Date().toISOString().slice(0, 10);
  return new Date(ms).toISOString().slice(0, 10);
}

export async function onRequestGet({ env }) {
  let articles = [];
  if (env?.DB) {
    try {
      articles = await getCityNewsFromDb(env.DB, { onlyPublished: true, limit: 100 });
    } catch (err) {
      console.error('[sitemap.xml] Failed to load city news:', err?.message || err);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    {
      loc: 'https://logcity.web.id/',
      lastmod: today,
      changefreq: 'daily',
      priority: '1.0',
    },
    {
      loc: 'https://logcity.web.id/news',
      lastmod: articles[0] ? toIsoDate(articles[0].updated_at || articles[0].created_at) : today,
      changefreq: 'daily',
      priority: '0.9',
    },
  ];

  for (const art of articles) {
    if (!art?.slug) continue;
    urls.push({
      loc: `https://logcity.web.id/news?slug=${encodeURIComponent(String(art.slug))}`,
      lastmod: toIsoDate(art.updated_at || art.created_at),
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <changefreq>${escapeXml(u.changefreq)}</changefreq>\n    <priority>${escapeXml(u.priority)}</priority>\n  </url>`
    )
    .join('\n')}\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
    },
  });
}
