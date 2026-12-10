/**
 * LogHorizon City — Cloudflare Pages Function: /api/ai-copilot
 * Endpoint khusus Admin Panel AI Copilot (selalu memaksa mode "admin" + verifikasi sesi Admin/Owner).
 */

import { handleAiRequest } from './ai-chat.js';

export async function onRequestPost({ request, env }) {
  return handleAiRequest(request, env, { forcedMode: 'admin' });
}
