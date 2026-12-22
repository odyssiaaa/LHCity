/**
 * LogHorizon City — Cloudflare Pages Function: /api/admin/users
 * Mengembalikan daftar seluruh warga Discord yang terdaftar (dengan auto-backfill dari discord_users & staff).
 */

import { jsonResponse, verifyAdminRequestSession } from '../../_auth.js';
import { backfillRegisteredUsers, getRegisteredUsersFromDb, getSiteDataFromDb } from '../../_db.js';

export async function onRequestGet({ request, env }) {
  const auth = await verifyAdminRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  try {
    const siteData = await getSiteDataFromDb(env.DB, { includeAdminData: false });
    await backfillRegisteredUsers(env.DB, siteData?.staff || []);
    const users = await getRegisteredUsersFromDb(env.DB);
    return jsonResponse({ success: true, users });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal mengambil daftar warga.' }, 500);
  }
}
