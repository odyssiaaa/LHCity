/**
 * LogHorizon City — Cloudflare Pages Function: /api/ai-copilot
 * Endpoint khusus Admin Panel AI Copilot (selalu memaksa mode "admin" + verifikasi sesi Admin/Owner).
 */

import { purgeSiteDataCache } from '../_cache.js';
import { handleAiRequest } from './ai-chat.js';

export async function onRequestPost({ request, env, waitUntil }) {
  const res = await handleAiRequest(request, env, { forcedMode: 'admin' });
  if (res?.ok) {
    await purgeSiteDataCache(request, waitUntil);
  }
  return res;
}
