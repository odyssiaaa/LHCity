/**
 * LogHorizon City — Cloudflare Pages Function: /api/admin/permissions
 * Manajemen Role ('owner' | 'admin' | 'staff' | 'user') & Izin Akses Admin Panel.
 * GET: Dapat diakses Admin/Owner yang memiliki izin Admin Panel.
 * PUT/POST: Khusus Owner / Founder untuk mengubah role & toggle can_access_admin_panel.
 */

import {
  FOUNDER_IDS,
  getAdminDiscordIds,
  isAllowedOriginRequest,
  isFounderDiscordId,
  jsonResponse,
  verifyAdminRequestSession,
  verifyOwnerRequestSession,
} from '../../_auth.js';
import {
  backfillRegisteredUsers,
  ensureTables,
  getRegisteredUsersFromDb,
  getSiteDataFromDb,
  normalizeRegisteredRole,
  recordAdminAuditLog,
  resolveCanonicalStaffRole,
  updateUserPermissionInDb,
  upsertRegisteredUser,
} from '../../_db.js';

function resolveEffectiveUserRow(u, { staffById, discordUserById, envAdminIds, env }) {
  const uid = String(u.discord_id || '').trim();
  const isOwnerEnv = isFounderDiscordId(uid, env);
  const staffEntries = staffById.get(uid) || [];
  const du = discordUserById.get(uid) || null;
  const duRole = String(du?.role || '').toLowerCase();
  const isManaged = Number(u.permission_managed) === 1;
  const rawRegRole = normalizeRegisteredRole(u.role);

  let effectiveRole = rawRegRole;
  let canAccessAdminPanel = Number(u.can_access_admin_panel) === 1;
  let isLhNews = Number(u.is_lhnews) === 1;

  if (isOwnerEnv) {
    effectiveRole = 'owner';
    canAccessAdminPanel = true;
    isLhNews = true;
  } else if (!isManaged) {
    const staffRoles = staffEntries.map((s) => resolveCanonicalStaffRole(s.role, s.division).role);
    const hasAdminStaff = staffRoles.some((r) =>
      ['Founder', 'Lead Developer', 'Developer', 'Head Admin', 'Admin', 'Pengurus', 'Head Staff & Helper'].includes(r)
    );
    if (duRole === 'founder' || staffRoles.includes('Founder')) {
      effectiveRole = 'owner';
      canAccessAdminPanel = true;
      isLhNews = true;
    } else if (envAdminIds.includes(uid) || duRole === 'admin' || rawRegRole === 'admin' || hasAdminStaff) {
      effectiveRole = 'admin';
      canAccessAdminPanel = true;
    } else if (staffEntries.length > 0 || duRole === 'staff' || rawRegRole === 'staff') {
      effectiveRole = 'staff';
      canAccessAdminPanel = false;
    } else if (rawRegRole === 'lhnews') {
      effectiveRole = 'lhnews';
      canAccessAdminPanel = false;
      isLhNews = true;
    } else {
      effectiveRole = 'user';
      canAccessAdminPanel = false;
    }
  } else {
    if (effectiveRole === 'owner') {
      canAccessAdminPanel = true;
      isLhNews = true;
    } else if (effectiveRole === 'lhnews') {
      canAccessAdminPanel = false;
      isLhNews = true;
    } else if (effectiveRole === 'user') {
      canAccessAdminPanel = false;
    }
  }

  const staffTitle = isOwnerEnv
    ? 'Founder / Owner'
    : staffEntries[0]
      ? resolveCanonicalStaffRole(staffEntries[0].role, staffEntries[0].division).role
      : effectiveRole === 'admin'
        ? 'Administrator'
        : effectiveRole === 'staff'
          ? 'Staff'
          : isLhNews
            ? 'Jurnalis LHNews'
            : 'Warga';

  return {
    discord_id: uid,
    username: String(u.username || ''),
    global_name: String(u.global_name || u.username || 'Warga'),
    avatar_url: String(u.custom_avatar_url || u.avatar_url || du?.avatar || staffEntries[0]?.avatar || ''),
    ucp_name: String(u.ucp_name || ''),
    ic_name: String(u.ic_name || ''),
    role: effectiveRole,
    staff_title: staffTitle,
    can_access_admin_panel: canAccessAdminPanel ? 1 : 0,
    is_lhnews: isLhNews ? 1 : 0,
    permission_managed: isManaged ? 1 : 0,
    is_owner: effectiveRole === 'owner' || isOwnerEnv,
    last_login_at: String(u.last_login_at || du?.lastLogin || ''),
  };
}

export async function onRequestGet({ request, env }) {
  const auth = await verifyAdminRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  try {
    await ensureTables(env.DB);
    const siteData = await getSiteDataFromDb(env.DB, { includeAdminData: false });
    const staffList = Array.isArray(siteData?.staff) ? siteData.staff : [];
    await backfillRegisteredUsers(env.DB, staffList);

    const founderIds = [...new Set([...FOUNDER_IDS, ...String(env.FOUNDER_DISCORD_IDS || '').split(',').map((s) => s.trim()).filter((s) => /^\d{17,20}$/.test(s))])];
    for (const fid of founderIds) {
      const staffMatch = staffList.find((s) => String(s?.discordId || s?.discord_id || '').trim() === fid);
      await upsertRegisteredUser(env.DB, {
        discordId: fid,
        username: staffMatch?.name || `Owner_${fid.slice(-4)}`,
        globalName: staffMatch?.name || `Owner_${fid.slice(-4)}`,
        avatarUrl: staffMatch?.avatar || '',
        forceOwner: true,
      });
    }

    const [regUsers, duRes] = await Promise.all([
      getRegisteredUsersFromDb(env.DB),
      env.DB.prepare('SELECT id, username, avatar, role, last_login AS lastLogin FROM discord_users').all(),
    ]);

    const staffById = new Map();
    for (const s of staffList) {
      const did = String(s?.discordId || s?.discord_id || s?.id || '').trim();
      if (!did) continue;
      if (!staffById.has(did)) staffById.set(did, []);
      staffById.get(did).push(s);
    }

    const discordUserById = new Map();
    for (const du of Array.isArray(duRes?.results) ? duRes.results : []) {
      if (du?.id) discordUserById.set(String(du.id), du);
    }

    const envAdminIds = getAdminDiscordIds(env);
    const roleRank = { owner: 0, admin: 1, staff: 2, lhnews: 3, user: 4 };
    const users = regUsers
      .map((u) => resolveEffectiveUserRow(u, { staffById, discordUserById, envAdminIds, env }))
      .sort((a, b) => {
        const rr = (roleRank[a.role] ?? 9) - (roleRank[b.role] ?? 9);
        if (rr !== 0) return rr;
        const ap = (b.can_access_admin_panel || 0) - (a.can_access_admin_panel || 0);
        if (ap !== 0) return ap;
        return String(b.last_login_at || '').localeCompare(String(a.last_login_at || ''));
      });

    return jsonResponse({
      success: true,
      requesterIsOwner: Boolean(auth.staffProfile?.isOwner || isFounderDiscordId(auth.payload.discordId, env)),
      users,
    });
  } catch (err) {
    console.error('[permissions GET] Error:', err);
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat daftar izin panel.' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  const hasBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
  if (!hasBearer && !isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const auth = await verifyOwnerRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const discordId = String(body?.discord_id || body?.discordId || '').trim();
  if (!/^\d{17,20}$/.test(discordId)) {
    return jsonResponse({ success: false, message: 'Discord ID target tidak valid.' }, 400);
  }
  if (isFounderDiscordId(discordId, env)) {
    return jsonResponse({ success: false, message: 'Hak akses Owner / Founder bersifat permanen dan tidak dapat diubah.' }, 403);
  }

  const rawRole = String(body?.role || '').trim().toLowerCase();
  if (!['admin', 'staff', 'lhnews', 'user'].includes(rawRole)) {
    return jsonResponse({ success: false, message: 'Role harus berupa admin, staff, lhnews, atau user.' }, 400);
  }

  const rawCanAdmin = body?.can_access_admin_panel ?? body?.canAccessAdminPanel;
  const canAccessAdminPanel = rawRole === 'user' || rawRole === 'lhnews'
    ? false
    : typeof rawCanAdmin === 'boolean'
      ? rawCanAdmin
      : Number(rawCanAdmin) === 1;

  const rawLhNews = body?.is_lhnews ?? body?.isLhNews;
  const isLhNews = rawRole === 'lhnews'
    ? true
    : rawLhNews !== undefined
      ? (typeof rawLhNews === 'boolean' ? rawLhNews : Number(rawLhNews) === 1)
      : undefined;

  try {
    await ensureTables(env.DB);
    const existing = await env.DB
      .prepare('SELECT username, global_name, avatar_url FROM registered_users WHERE discord_id = ? LIMIT 1')
      .bind(discordId)
      .first();

    const updated = await updateUserPermissionInDb(env.DB, {
      discordId,
      username: existing?.username || '',
      globalName: existing?.global_name || '',
      avatarUrl: existing?.avatar_url || '',
      role: rawRole,
      canAccessAdminPanel,
      isLhNews,
    });

    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: 'Founder / Owner',
      actionType: 'PERMISSION_UPDATE',
      target: `user:${discordId}`,
      summary: `Ubah izin ${existing?.global_name || existing?.username || discordId}: role=${updated.role}, Admin=${updated.can_access_admin_panel ? 'ON' : 'OFF'}, LHNews=${updated.is_lhnews ? 'ON' : 'OFF'}`,
      source: 'manual',
    });

    return jsonResponse({
      success: true,
      message: `Izin ${existing?.global_name || existing?.username || discordId} diperbarui (${updated.role.toUpperCase()} • Admin ${updated.can_access_admin_panel ? 'ON' : 'OFF'} • LHNews ${updated.is_lhnews ? 'ON' : 'OFF'}).`,
      user: updated,
    });
  } catch (err) {
    console.error('[permissions PUT] Error:', err);
    return jsonResponse({ success: false, message: err?.message || 'Gagal memperbarui izin panel.' }, 500);
  }
}

export const onRequestPost = onRequestPut;
