/** Cloudflare Pages middleware: enforce server-side admin/staff access before serving panel assets/APIs. */
import {
  extractTokenFromRequest,
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
  verifyNewsroomRequestSession,
  verifyStaffRequestSession,
} from './_auth.js';
import { purgeSiteDataCache } from './_cache.js';
import { ensureTables } from './_db.js';
import { hydrateHomePageHtml, hydrateNewsPageHtml } from './_seo.js';

function enforceApiNoCache(res, path) {
  if (!res || !path.startsWith('/api/') || path.startsWith('/api/media')) return res;
  if (
    (path === '/api/site-data' || path === '/api/server-status' || path === '/api/status') &&
    String(res.headers.get('Cache-Control') || '').includes('public')
  ) {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  headers.set('Pragma', 'no-cache');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

const SKIP_CACHE_PURGE_PATHS = new Set([
  '/api/ai-chat',
  '/api/promo/validate',
  '/api/auth/logout',
  '/api/auth/sessions',
  '/api/media',
  '/api/news',
  '/api/bug-reports',
  '/api/tickets',
  '/api/finance',
  '/api/discord-user',
  '/api/admin/verification',
]);

const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const prior = buckets.get(key);
  const next = !prior || now - prior.start >= windowMs ? { start: now, count: 1 } : { ...prior, count: prior.count + 1 };
  buckets.set(key, next);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start > 3600000) buckets.delete(k);
  return next.count > max;
}
const ipOf = (request) => request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

const staffApi = (path, method) =>
  path.startsWith('/api/staff/') ||
  (path === '/api/events' && ['POST', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/server-updates' && ['POST', 'PUT'].includes(method)) ||
  (path === '/api/admin/verification' && method === 'GET');

const adminApi = (path, method, url) =>
  (path === '/api/save-cms' && method === 'POST') ||
  (path === '/api/upload-video' && method === 'POST') ||
  (path === '/api/ai-copilot' && method === 'POST') ||
  (path === '/api/ai-memory' && ['GET', 'DELETE'].includes(method)) ||
  (path === '/api/ai-memory' && method === 'POST') ||
  (path === '/api/top-spenders' && ['POST', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/finance' && ['GET', 'POST', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/orders' && ['GET', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/server-updates' && method === 'DELETE') ||
  (path === '/api/vouchers' && (method !== 'GET' || url.searchParams.get('scope') === 'admin')) ||
  (path === '/api/discord-user' && ['GET', 'POST'].includes(method)) ||
  (path === '/api/admin/users' && method === 'GET') ||
  (path === '/api/admin/audit-logs' && method === 'GET') ||
  (path === '/api/admin/permissions') ||
  (path === '/api/admin/verification' && method === 'POST');

function withCookieAuth(request, token) {
  const headers = new Headers(request.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return new Request(request, { headers });
}

export async function onRequest({ request, env, next, waitUntil }) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const ip = ipOf(request);

  try {
    const skipEagerEnsureTables =
      (method === 'GET' && (path === '/api/site-data' || path === '/api/server-status' || path === '/api/status' || path === '/api/media')) ||
      ((method === 'GET') && (path === '/' || path === '/index.html' || path === '/news' || path === '/news.html'));
    if (env?.DB && path.startsWith('/api/') && !skipEagerEnsureTables) {
      await ensureTables(env.DB).catch((err) => console.warn('[middleware] ensureTables warning:', err?.message || err));
    }

    if ((path === '/api/auth/discord' || path === '/api/auth/login' || path === '/api/auth/callback') && limited(`oauth:${ip}`, 15, 60000)) {
      return jsonResponse({ success: false, message: 'Terlalu banyak percobaan autentikasi. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
    }

    if (
      path.startsWith('/api/') &&
      ['POST', 'PUT', 'PATCH'].includes(method) &&
      path !== '/api/media' &&
      path !== '/api/upload-video'
    ) {
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      const maxPayloadBytes = path === '/api/save-cms' ? 512 * 1024 : 128 * 1024;
      if (Number.isFinite(contentLength) && contentLength > maxPayloadBytes) {
        return jsonResponse({ success: false, message: 'Ukuran payload melebihi batas aman server.' }, 413);
      }
    }

    if (method === 'POST') {
      if (path === '/api/news' && limited(`news_interact:${ip}`, 40, 60000)) {
        return jsonResponse({ success: false, message: 'Terlalu banyak interaksi berita. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
      }
      if ((path === '/api/bug-reports' || path === '/api/tickets') && limited(`bug_post:${ip}`, 15, 60000)) {
        return jsonResponse({ success: false, message: 'Terlalu banyak permintaan tiket. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
      }
      if (path === '/api/orders' && limited(`order_post:${ip}`, 15, 60000)) {
        return jsonResponse({ success: false, message: 'Terlalu banyak percobaan order. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
      }
      if (path === '/api/promo/validate' && limited(`promo_check:${ip}`, 30, 60000)) {
        return jsonResponse({ success: false, message: 'Terlalu banyak pengecekan kode promo. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
      }
    }

    if (path === '/helper' || path === '/helper.html' || path === '/helper/') {
      return Response.redirect(new URL('/staff', request.url), 302);
    }

    const isAdminPage = path === '/admin' || path === '/admin.html' || path === '/admin/';
    const isStaffPage = path === '/staff' || path === '/staff.html' || path === '/staff/';
    const isNewsPanelPage = path === '/news-panel' || path === '/news-panel.html' || path === '/news-panel/';
    const isPanelPage = isAdminPage || isStaffPage || isNewsPanelPage;
    const isNewsManageApi = path === '/api/news/manage';

    let isAdminRoute = adminApi(path, method, url);
    let isStaffRoute = isAdminPage || isStaffPage || staffApi(path, method);

    if (path === '/api/ai-chat' && method === 'POST') {
      try {
        isAdminRoute = (await request.clone().json()).mode === 'admin';
      } catch {
        isAdminRoute = false;
      }
      if (!isAdminRoute && limited(`ai_public:${ip}`, 20, 60000)) {
        return jsonResponse({ success: false, message: 'Batas pertanyaan AI sementara tercapai. Coba lagi 1 menit.' }, 429, { 'Retry-After': '60' });
      }
    }
    if (path === '/api/ai-memory' && method === 'POST') {
      try {
        isAdminRoute = (await request.clone().json()).action !== 'feedback';
      } catch {
        isAdminRoute = true;
      }
    }

    if (isAdminRoute || isStaffRoute || isNewsPanelPage || isNewsManageApi) {
      const token = extractTokenFromRequest(request);
      if (!token) {
        if (isPanelPage) {
          const targetNext = isAdminPage ? '/admin' : isNewsPanelPage ? '/news-panel' : '/staff';
          return Response.redirect(new URL(`/api/auth/discord?next=${encodeURIComponent(targetNext)}`, request.url), 302);
        }
        return jsonResponse({ success: false, message: 'Sesi Discord diperlukan.' }, 401);
      }

      const auth = isAdminRoute
        ? await verifyAdminRequestSession(request, env)
        : (isNewsPanelPage || isNewsManageApi)
          ? await verifyNewsroomRequestSession(request, env)
          : await verifyStaffRequestSession(request, env);

      if (!auth.ok) {
        if (isPanelPage) {
          if (auth.status === 401) {
            const targetNext = isAdminPage ? '/admin' : isNewsPanelPage ? '/news-panel' : '/staff';
            return Response.redirect(new URL(`/api/auth/discord?next=${encodeURIComponent(targetNext)}`, request.url), 302);
          }
          return Response.redirect(new URL(isNewsPanelPage ? '/?unauthorized=lhnews' : '/?unauthorized=1', request.url), 302);
        }
        return jsonResponse({ success: false, message: auth.message }, auth.status);
      }

      if (isAdminPage && !auth.staffProfile?.canAccessAdminPanel) {
        return Response.redirect(new URL('/staff?notice=admin_access_disabled', request.url), 302);
      }

      const usingBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
      if (!isPanelPage && method !== 'GET' && !usingBearer && (!isAllowedOriginRequest(request) || request.headers.get('Sec-Fetch-Site') === 'cross-site')) {
        return jsonResponse({ success: false, message: 'Permintaan CSRF ditolak.' }, 403);
      }
      if (!isPanelPage && method !== 'GET' && limited(`write:${auth.payload.discordId}:${ip}`, 60, 60000)) {
        return jsonResponse({ success: false, message: 'Batas permintaan tercapai. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
      }
      if (!isPanelPage) {
        const apiRes = await next(withCookieAuth(request, auth.token));
        if (path.startsWith('/api/') && !path.startsWith('/api/media') && apiRes && apiRes.status >= 400) {
          const ct = String(apiRes.headers.get('Content-Type') || '').toLowerCase();
          if (!ct.includes('application/json')) {
            return jsonResponse(
              {
                success: false,
                error: `HTTP ${apiRes.status}`,
                message: `Layanan server sementara tidak tersedia (HTTP ${apiRes.status}). Silakan coba lagi.`,
              },
              apiRes.status
            );
          }
        }
        if (apiRes?.ok && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && path.startsWith('/api/') && !SKIP_CACHE_PURGE_PATHS.has(path)) {
          await purgeSiteDataCache(request, waitUntil);
        }
        return enforceApiNoCache(apiRes, path);
      }
    }

    const response = await next();
    if (path.startsWith('/api/') && !path.startsWith('/api/media') && response && response.status >= 400) {
      const ct = String(response.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse(
          {
            success: false,
            error: `HTTP ${response.status}`,
            message: `Layanan API sementara tidak tersedia (HTTP ${response.status}). Silakan coba lagi.`,
          },
          response.status
        );
      }
    }
    if (path.startsWith('/api/')) {
      if (response?.ok && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !SKIP_CACHE_PURGE_PATHS.has(path)) {
        await purgeSiteDataCache(request, waitUntil);
      }
      return enforceApiNoCache(response, path);
    }
    if ((path === '/js/app.js' || path === '/js/admin.js') && response.ok) {
      let source = await response.text();
      for (const id of ['706661230835925042', '567958892399689758', '855444922958479400']) source = source.replaceAll(id, '');
      const headers = new Headers(response.headers);
      headers.delete('Content-Length');
      return new Response(source, { status: response.status, statusText: response.statusText, headers });
    }
    if (method === 'GET' && response.ok) {
      if (path === '/' || path === '/index.html') {
        return hydrateHomePageHtml(response, env);
      }
      if (path === '/news' || path === '/news.html') {
        return hydrateNewsPageHtml(response, env, url);
      }
    }
    return response;
  } catch (err) {
    console.error('[middleware] Unhandled error:', err);
    if (path.startsWith('/api/')) {
      return jsonResponse(
        {
          success: false,
          error: err?.message || 'Internal Server Error',
          message: err?.message || 'Terjadi kesalahan internal server.',
        },
        500
      );
    }
    throw err;
  }
}
