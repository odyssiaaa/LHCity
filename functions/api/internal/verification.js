import { getVerificationSettings } from '../../_db.js';
import { jsonResponse } from '../../_auth.js';

const GUILD_ID = '1575522895755743386';

function secretMatches(request, env) {
  const expected = String(env.VERIFICATION_BOT_SECRET || '').trim();
  const supplied = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  return Boolean(expected && supplied && expected.length === supplied.length && expected === supplied);
}

export async function onRequestGet({ request, env }) {
  if (!secretMatches(request, env)) {
    return jsonResponse({ success: false, message: 'Unauthorized.' }, 401);
  }
  if (!env.DB) return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  try {
    const saved = await getVerificationSettings(env.DB, GUILD_ID);
    return jsonResponse({
      success: true,
      guildId: GUILD_ID,
      config: saved?.config || null,
      messageId: saved?.messageId || '',
      updatedAt: saved?.updatedAt || '',
    });
  } catch (error) {
    console.error('[Verification Bot Bridge] Failed to read D1 settings:', error);
    return jsonResponse({ success: false, message: 'Gagal mengambil konfigurasi verifikasi.' }, 500);
  }
}
