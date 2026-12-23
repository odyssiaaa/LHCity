/**
 * LogHorizon City — Cloudflare Edge Cache Helper (caches.default)
 * Uses a static cache key (ignoring query params like ?t=) for public GET /api/site-data
 * with TTL 60s and explicit invalidation on admin/staff mutations.
 */

export const SITE_DATA_CACHE_CONTROL = 'public, max-age=60, s-maxage=60';
export const SERVER_STATUS_CACHE_CONTROL = 'public, max-age=10, s-maxage=10';

export function getSiteDataCacheKey(requestOrUrl) {
  const raw = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl?.url || 'https://logcity.web.id/api/site-data';
  let origin = 'https://logcity.web.id';
  try {
    origin = new URL(raw).origin;
  } catch {}
  return new Request(`${origin}/api/site-data`, { method: 'GET' });
}

export function getServerStatusCacheKey(requestOrUrl) {
  const raw = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl?.url || 'https://logcity.web.id/api/server-status';
  let origin = 'https://logcity.web.id';
  try {
    origin = new URL(raw).origin;
  } catch {}
  return new Request(`${origin}/api/server-status`, { method: 'GET' });
}

export async function getCachedSiteDataResponse(request) {
  try {
    if (typeof caches === 'undefined' || !caches?.default) return null;
    const hit = await caches.default.match(getSiteDataCacheKey(request));
    return hit || null;
  } catch {
    return null;
  }
}

export function putCachedSiteDataResponse(request, response, waitUntil) {
  try {
    if (typeof caches === 'undefined' || !caches?.default || !response?.ok) return Promise.resolve();
    const putPromise = caches.default.put(getSiteDataCacheKey(request), response.clone()).catch(() => {});
    if (typeof waitUntil === 'function') {
      waitUntil(putPromise);
    }
    return putPromise;
  } catch {
    return Promise.resolve();
  }
}

export async function getCachedServerStatusResponse(request) {
  try {
    if (typeof caches === 'undefined' || !caches?.default) return null;
    const hit = await caches.default.match(getServerStatusCacheKey(request));
    return hit || null;
  } catch {
    return null;
  }
}

export function putCachedServerStatusResponse(request, response, waitUntil) {
  try {
    if (typeof caches === 'undefined' || !caches?.default || !response?.ok) return Promise.resolve();
    const putPromise = caches.default.put(getServerStatusCacheKey(request), response.clone()).catch(() => {});
    if (typeof waitUntil === 'function') {
      waitUntil(putPromise);
    }
    return putPromise;
  } catch {
    return Promise.resolve();
  }
}

export async function purgeServerStatusCache(request, waitUntil) {
  try {
    if (typeof caches === 'undefined' || !caches?.default) return false;
    const delPromise = caches.default.delete(getServerStatusCacheKey(request)).catch(() => false);
    if (typeof waitUntil === 'function') {
      waitUntil(delPromise);
    }
    return await delPromise;
  } catch {
    return false;
  }
}

export async function purgeSiteDataCache(request, waitUntil) {
  try {
    if (typeof caches === 'undefined' || !caches?.default) return false;
    const keys = [
      getSiteDataCacheKey(request),
      getServerStatusCacheKey(request),
    ];
    const prodSiteKey = getSiteDataCacheKey('https://logcity.web.id/api/site-data');
    if (keys[0].url !== prodSiteKey.url) {
      keys.push(prodSiteKey);
      keys.push(getServerStatusCacheKey('https://logcity.web.id/api/server-status'));
    }
    const delPromise = Promise.all(
      keys.map((k) => caches.default.delete(k).catch(() => false))
    ).then((results) => Boolean(results[0]));
    if (typeof waitUntil === 'function') {
      waitUntil(delPromise);
    }
    return await delPromise;
  } catch {
    return false;
  }
}
