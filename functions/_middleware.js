/** Cloudflare Pages middleware: enforce server-side admin access before serving admin assets/APIs. */
import { clearAdminCookieHeader, extractTokenFromRequest, getAdminDiscordIds, isDiscordAdmin, isAllowedOriginRequest, jsonResponse, verifyAdminRequestSession, verifyStaffRequestSession, verifyTokenPayload } from './_auth.js';

const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(); const prior = buckets.get(key);
  const next = !prior || now - prior.start >= windowMs ? { start: now, count: 1 } : { ...prior, count: prior.count + 1 };
  buckets.set(key, next);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start > 3600000) buckets.delete(k);
  return next.count > max;
}
const ipOf = (request) => request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
const adminApi = (path, method, url) =>
  (path === '/api/save-cms' && method === 'POST') ||
  (path === '/api/upload-video' && method === 'POST') ||
  (path === '/api/ai-copilot' && method === 'POST') ||
  (path === '/api/ai-memory' && ['GET', 'DELETE'].includes(method)) ||
  (path === '/api/ai-memory' && method === 'POST') ||
  (path === '/api/top-spenders' && ['POST', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/finance' && ['GET', 'POST', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/orders' && ['GET', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/server-updates' && ['POST', 'PUT', 'DELETE'].includes(method)) ||
  (path === '/api/vouchers' && (method !== 'GET' || url.searchParams.get('scope') === 'admin')) ||
  (path === '/api/discord-user' && ['GET', 'POST'].includes(method)) ||
  (path === '/api/admin/users' && method === 'GET') ||
  (path === '/api/admin/audit-logs' && method === 'GET') ||
  (path === '/api/admin/verification' && method === 'POST');
function withCookieAuth(request, token) {
  const headers = new Headers(request.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return new Request(request, { headers });
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method.toUpperCase();
  const ip = ipOf(request);

  try {
    if ((path === '/api/auth/discord' || path === '/api/auth/callback') && limited(`oauth:${ip}`, 15, 60000)) {
      return jsonResponse({ success: false, message: 'Terlalu banyak percobaan autentikasi. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
    }

    const isAdminPage = path === '/admin' || path === '/admin.html' || path === '/admin/';
    const isHelperPage = path === '/helper' || path === '/helper.html' || path === '/helper/';
    const isPanelPage = isAdminPage || isHelperPage;
    const isStaffAllowedRoute = isPanelPage || (path === '/api/admin/verification' && method === 'GET');
    let requiresAdmin = isStaffAllowedRoute || adminApi(path, method, url);
    if (path === '/api/ai-chat' && method === 'POST') {
      try { requiresAdmin = (await request.clone().json()).mode === 'admin'; } catch { requiresAdmin = false; }
    }
    if (path === '/api/ai-memory' && method === 'POST') {
      try { requiresAdmin = (await request.clone().json()).action !== 'feedback'; } catch { requiresAdmin = true; }
    }

    if (requiresAdmin) {
      if (!request.headers.get('Cookie')?.split(';').some((part) => part.trim().startsWith('lh_admin_token='))) {
        return isPanelPage
          ? Response.redirect(new URL('/?unauthorized=1', request.url), 302)
          : jsonResponse({ success: false, message: 'Sesi Discord diperlukan.' }, 401);
      }
      const auth = isStaffAllowedRoute
        ? await verifyStaffRequestSession(request, env)
        : await verifyAdminRequestSession(request, env);
      if (!auth.ok) {
        return isPanelPage
          ? Response.redirect(new URL('/?unauthorized=1', request.url), 302)
          : jsonResponse({ success: false, message: auth.message }, auth.status);
      }
      if (isAdminPage && !auth.staffProfile?.isCoreAdmin) {
        return Response.redirect(new URL('/helper', request.url), 302);
      }
      if (!isPanelPage && method !== 'GET' && (!isAllowedOriginRequest(request) || request.headers.get('Sec-Fetch-Site') === 'cross-site')) {
        return jsonResponse({ success: false, message: 'Permintaan CSRF ditolak.' }, 403);
      }
      if (!isPanelPage && method !== 'GET' && limited(`write:${auth.payload.discordId}:${ip}`, 60, 60000)) {
        return jsonResponse({ success: false, message: 'Batas permintaan tercapai. Coba lagi sebentar.' }, 429, { 'Retry-After': '60' });
      }
      if (!isPanelPage) {
        const apiRes = await next(withCookieAuth(request, auth.token));
        if (path.startsWith('/api/') && !path.startsWith('/api/media') && apiRes && !apiRes.ok) {
          const ct = String(apiRes.headers.get('Content-Type') || '').toLowerCase();
          if (!ct.includes('application/json')) {
            return jsonResponse(
              {
                success: false,
                error: `HTTP ${apiRes.status}`,
                message: `Layanan server sementara tidak tersedia (HTTP ${apiRes.status}). Silakan coba lagi.`,
              },
              apiRes.status >= 400 ? apiRes.status : 503
            );
          }
        }
        return apiRes;
      }
    }

    // Remove historic hard-coded IDs from legacy bundles; UI authorization comes from /api/auth/me.
    const response = await next();
    if (path.startsWith('/api/') && !path.startsWith('/api/media') && response && !response.ok) {
      const ct = String(response.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse(
          {
            success: false,
            error: `HTTP ${response.status}`,
            message: `Layanan API sementara tidak tersedia (HTTP ${response.status}). Silakan coba lagi.`,
          },
          response.status >= 400 ? response.status : 503
        );
      }
    }
    if ((path === '/js/app.js' || path === '/js/admin.js') && response.ok) {
      let source = await response.text();
      for (const id of ['706661230835925042', '567958892399689758', '855444922958479400']) source = source.replaceAll(id, '');
      const headers = new Headers(response.headers); headers.delete('Content-Length');
      return new Response(source, { status: response.status, statusText: response.statusText, headers });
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
