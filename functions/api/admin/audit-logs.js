/**
 * LogHorizon City — Cloudflare Pages Function: /api/admin/audit-logs
 * Membaca riwayat aktivitas Admin & AI CMS Copilot dari Cloudflare D1.
 */

import { jsonResponse, verifyAdminRequestSession } from '../../_auth.js';
import { getAdminAuditLogsFromDb } from '../../_db.js';

export async function onRequestGet({ request, env }) {
  const auth = await verifyAdminRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: true, logs: [], warning: 'Binding Database D1 (DB) belum aktif.' });
  }

  const url = new URL(request.url);
  const limit = Number(url.searchParams.get('limit') || 80);
  const source = String(url.searchParams.get('source') || '').trim();
  const actionType = String(url.searchParams.get('action') || '').trim();

  try {
    const logs = await getAdminAuditLogsFromDb(env.DB, { limit, source, actionType });
    return jsonResponse({ success: true, logs });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat audit log.' }, 500);
  }
}
