/**
 * LogHorizon City — Cloudflare Pages Function: /api/staff/citizens
 * Direktori Warga & Bantuan UCP/IC (baca-saja untuk Staff Panel, tanpa data donasi/keuangan/token).
 */

import { jsonResponse, verifyStaffRequestSession } from '../../_auth.js';
import { backfillRegisteredUsers, getRegisteredUsersFromDb, getSiteDataFromDb } from '../../_db.js';

export async function onRequestGet({ request, env }) {
  const auth = await verifyStaffRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  try {
    const url = new URL(request.url);
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();

    const siteData = await getSiteDataFromDb(env.DB, { includeAdminData: false });
    await backfillRegisteredUsers(env.DB, siteData?.staff || []);
    const allUsers = await getRegisteredUsersFromDb(env.DB);

    const citizens = allUsers
      .map((u) => ({
        discord_id: u.discord_id,
        username: u.username,
        global_name: u.global_name || u.username,
        avatar_url: u.custom_avatar_url || u.avatar_url || '',
        ucp_name: u.ucp_name || '',
        ic_name: u.ic_name || '',
        faction_name: u.faction_name || '',
        platform: u.platform || 'PC',
        role: u.role || 'user',
        last_login_at: u.last_login_at || '',
      }))
      .filter((c) => {
        if (!q) return true;
        const hay = `${c.discord_id} ${c.username} ${c.global_name} ${c.ucp_name} ${c.ic_name} ${c.faction_name}`.toLowerCase();
        return hay.includes(q);
      });

    return jsonResponse({
      success: true,
      total: citizens.length,
      citizens,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat direktori warga.' }, 500);
  }
}
