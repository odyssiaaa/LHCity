/** Session introspection with sliding 30-day renewal. Strictly read-only & non-DDL on the hot path. */
import {
  SESSION_TTL_MS,
  buildAdminCookieHeader,
  extractTokenFromRequest,
  getAdminDiscordIds,
  getStaffProfileForDiscordId,
  getUserFinancePermission,
  isCitizenSessionPayload,
  isFounderDiscordId,
  jsonResponse,
  signToken,
  verifyTokenPayload,
} from '../../_auth.js';
import { getRegisteredUserById, getUserSessionVersion } from '../../_db.js';

export async function onRequestGet({ request, env, waitUntil }) {
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!isCitizenSessionPayload(payload)) {
      return jsonResponse({ authenticated: false, isAdmin: false, role: 'user', can_access_admin_panel: 0 }, 401);
    }
    const isUcpAuth = payload.authType === 'ucp';

    let dbSv = 1;
    const sessionId = String(payload.sid || crypto.randomUUID());
    if (env.DB) {
      try {
        dbSv = await getUserSessionVersion(env.DB, payload.discordId);
        const tokenSv = Number(payload.sv) || 1;
        if (tokenSv < dbSv) {
          return jsonResponse({ authenticated: false, isAdmin: false, revoked: true, role: 'user', can_access_admin_panel: 0 }, 401);
        }
        const touchPromise = env.DB
          .prepare('UPDATE user_sessions SET last_active_at = ? WHERE session_id = ?')
          .bind(new Date().toISOString(), sessionId)
          .run()
          .catch(() => {});
        if (typeof waitUntil === 'function') {
          waitUntil(touchPromise);
        }
      } catch (err) {
        console.warn('[Auth] Session version check degraded cleanly:', err?.message || err);
      }
    }

    const fallbackFounder = !isUcpAuth && isFounderDiscordId(payload.discordId, env);
    const fallbackAdmin = !isUcpAuth && (fallbackFounder || getAdminDiscordIds(env).includes(String(payload.discordId || '')));
    let staffProfile = {
      role: fallbackFounder ? 'owner' : fallbackAdmin ? 'admin' : 'user',
      can_access_admin_panel: fallbackAdmin ? 1 : 0,
      is_lhnews: fallbackFounder ? 1 : 0,
      canAccessAdminPanel: fallbackAdmin,
      canAccessStaffPanel: fallbackAdmin,
      canAccessNewsPanel: fallbackFounder,
      isLhNews: fallbackFounder,
      isOwner: fallbackFounder,
      isFounder: fallbackFounder,
      isCoreAdmin: fallbackAdmin,
      isAdmin: fallbackAdmin,
      isAnyStaff: fallbackAdmin,
      isHelperOnly: false,
      panelType: fallbackAdmin ? 'admin' : 'none',
      staffRole: fallbackFounder ? 'Founder / Owner' : fallbackAdmin ? 'Administrator' : 'Warga',
      staffDivision: fallbackFounder ? 'Founder' : fallbackAdmin ? 'Admin' : '',
      profile: null,
    };
    if (isUcpAuth) {
      if (env.DB) {
        try {
          staffProfile.profile = await getRegisteredUserById(env.DB, payload.discordId);
        } catch {}
      }
    } else {
      try {
        staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);
      } catch (err) {
        console.warn('[Auth] Staff profile lookup degraded cleanly:', err?.message || err);
      }
    }

    let financePerm = {
      canAccess: fallbackFounder,
      isFinanceApprover: fallbackFounder,
      isFinanceSubmitter: fallbackAdmin,
      roleLabel: fallbackFounder ? 'Founder' : fallbackAdmin ? 'Admin' : '',
    };
    if (!isUcpAuth) {
      try {
        financePerm = await getUserFinancePermission(payload.discordId, env);
      } catch (err) {
        console.warn('[Auth] Finance permission lookup degraded cleanly:', err?.message || err);
      }
    }

    const role = staffProfile.role || 'user';
    const isOwner = Boolean(staffProfile.isOwner || staffProfile.isFounder);
    const isFounder = isOwner;
    const canAccessAdminPanel = Boolean(staffProfile.canAccessAdminPanel);
    const canAccessStaffPanel = Boolean(staffProfile.canAccessStaffPanel);
    const canAccessNewsPanel = Boolean(staffProfile.canAccessNewsPanel || isOwner);
    const isLhNews = canAccessNewsPanel;
    const isStaff = canAccessStaffPanel;
    const isAdmin = Boolean(staffProfile.isAdmin || canAccessAdminPanel);
    const isHelperOnly = canAccessStaffPanel && !canAccessAdminPanel;
    const panelType = canAccessAdminPanel ? 'admin' : canAccessStaffPanel ? 'staff' : canAccessNewsPanel ? 'news' : 'none';
    const panelUrl = canAccessAdminPanel ? '/admin' : canAccessStaffPanel ? '/staff' : canAccessNewsPanel ? '/news-panel' : '/';
    const canAccessHelperPanel = canAccessStaffPanel;
    const canAccessCoreCms = canAccessAdminPanel;

    const extraHeaders = {};
    try {
      const now = Date.now();
      const refreshedToken = await signToken(
        {
          username: payload.username,
          discordId: payload.discordId,
          avatarUrl: payload.avatarUrl || '',
          authType: payload.authType,
          role,
          sid: sessionId,
          sv: dbSv,
          iat: now,
          exp: now + SESSION_TTL_MS,
        },
        env
      );
      extraHeaders['Set-Cookie'] = buildAdminCookieHeader(refreshedToken, request.url);
    } catch (err) {
      console.warn('[Auth] Sliding session refresh skipped:', err?.message || err);
    }

    const profileObj = staffProfile.profile || {
      ucp_name: '',
      ic_name: '',
      faction_name: '',
      platform: 'PC',
      device: 'PC',
      bio: '',
      is_anonymous_spender: false,
      is_anonymous_sultan: 0,
      total_donation_month: 0,
      total_donation_all: 0,
      avatar: payload.avatarUrl || '',
      avatar_url: payload.avatarUrl || '',
      custom_avatar_url: '',
    };

    return jsonResponse(
      {
        authenticated: true,
        authType: payload.authType,
        role,
        can_access_admin_panel: canAccessAdminPanel ? 1 : 0,
        is_lhnews: isLhNews ? 1 : 0,
        canAccessAdminPanel,
        canAccessStaffPanel,
        canAccessNewsPanel,
        isLhNews,
        canAccessHelperPanel,
        canAccessCoreCms,
        isOwner,
        isFounder,
        isAdmin,
        isStaff,
        isHelperOnly,
        panelType,
        panelUrl,
        staffRole: staffProfile.staffRole,
        staffDivision: staffProfile.staffDivision,
        canAccessFinance: Boolean(financePerm.canAccess),
        isFinanceApprover: Boolean(financePerm.isFinanceApprover),
        isFinanceSubmitter: Boolean(financePerm.isFinanceSubmitter),
        financeRoleLabel: financePerm.roleLabel || '',
        profile: profileObj,
        user: {
          id: payload.discordId,
          discord_id: payload.discordId,
          username: payload.username,
          global_name: payload.username,
          displayName: payload.username,
          avatar: profileObj.custom_avatar_url || profileObj.avatar || payload.avatarUrl || '',
          avatarUrl: profileObj.custom_avatar_url || payload.avatarUrl || '',
          discordAvatarUrl: payload.avatarUrl || '',
          ucp_name: profileObj.ucp_name || '',
          ic_name: profileObj.ic_name || '',
          device: profileObj.device || profileObj.platform || 'PC',
          bio: profileObj.bio || '',
          is_anonymous_sultan: profileObj.is_anonymous_sultan ? 1 : 0,
          total_donation_month: Number(profileObj.total_donation_month || 0),
          total_donation_all: Number(profileObj.total_donation_all || 0),
          role,
          authType: payload.authType,
          can_access_admin_panel: canAccessAdminPanel ? 1 : 0,
          is_lhnews: isLhNews ? 1 : 0,
        },
      },
      200,
      extraHeaders
    );
  } catch (err) {
    console.error('[auth/session] Unhandled error:', err);
    return jsonResponse(
      {
        authenticated: false,
        isAdmin: false,
        role: 'user',
        can_access_admin_panel: 0,
        error: err?.message || 'Auth verification error',
        message: 'Gagal memverifikasi sesi dari server.',
      },
      500
    );
  }
}
