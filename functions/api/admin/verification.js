import { isAllowedOriginRequest, jsonResponse, verifyAdminRequestSession, verifyStaffRequestSession } from '../../_auth.js';
import { getVerificationSettings, recordAdminAuditLog, saveVerificationSettings } from '../../_db.js';

const GUILD_ID = '1575522895755743386';
const ID_PATTERN = /^\d{17,20}$/;
const MAX_BODY_BYTES = 32_000;

function cleanText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

function validateConfig(input) {
  const config = {
    guildId: GUILD_ID,
    channelId: cleanText(input?.channelId, 20),
    roleId: cleanText(input?.roleId, 20),
    unverifiedRoleId: cleanText(input?.unverifiedRoleId, 20),
    author: cleanText(input?.author, 256),
    title: cleanText(input?.title, 256),
    description: cleanText(input?.description, 4000),
    thumbnailUrl: cleanText(input?.thumbnailUrl, 2048),
    color: cleanText(input?.color, 7),
    footer: cleanText(input?.footer, 2048),
    buttonEnabled: input?.buttonEnabled === true,
    buttonLabel: cleanText(input?.buttonLabel, 80),
    buttonEmoji: cleanText(input?.buttonEmoji, 100),
    buttonStyle: ['success', 'primary', 'secondary'].includes(input?.buttonStyle) ? input.buttonStyle : 'success',
    reactionEnabled: input?.reactionEnabled === true,
    reactionEmoji: cleanText(input?.reactionEmoji, 100),
  };

  if (!ID_PATTERN.test(config.channelId)) return { error: 'Pilih channel tujuan Discord yang valid.' };
  if (!ID_PATTERN.test(config.roleId)) return { error: 'Pilih role warga/verified yang valid.' };
  if (config.unverifiedRoleId && !ID_PATTERN.test(config.unverifiedRoleId)) return { error: 'Role unverified harus berupa Discord Role ID yang valid.' };
  if (!config.title) return { error: 'Judul embed wajib diisi.' };
  if (!config.description) return { error: 'Deskripsi embed wajib diisi.' };
  if ([config.author, config.title, config.description, config.footer].join('').length > 6000) {
    return { error: 'Total teks embed melebihi batas Discord (6.000 karakter).' };
  }
  if (config.thumbnailUrl) {
    try {
      const thumbnail = new URL(config.thumbnailUrl);
      if (thumbnail.protocol !== 'https:') throw new Error('invalid');
    } catch {
      return { error: 'Thumbnail harus berupa URL HTTPS yang valid.' };
    }
  }
  if (!/^#[\da-fA-F]{6}$/.test(config.color)) return { error: 'Warna embed harus berupa kode hex enam digit.' };
  if (!config.buttonEnabled && !config.reactionEnabled) return { error: 'Aktifkan tombol Verify, Reaction Role, atau keduanya.' };
  if (config.buttonEnabled && !config.buttonLabel) return { error: 'Label tombol Verify wajib diisi.' };
  if (config.buttonEnabled && !config.buttonEmoji) return { error: 'Emoji tombol Verify wajib diisi.' };
  if (config.reactionEnabled && !config.reactionEmoji) return { error: 'Emoji reaction wajib diisi.' };
  return { config };
}

function bridgeUrl(env, path) {
  const baseUrl = String(env.VERIFICATION_BOT_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('VERIFICATION_BOT_URL belum dikonfigurasi.');
  const url = new URL(`${baseUrl}${path}`);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('VERIFICATION_BOT_URL harus menggunakan HTTPS dan tidak boleh berisi kredensial URL.');
  }
  return url.toString();
}

async function callBot(env, path, payload, method = 'POST') {
  const secret = String(env.VERIFICATION_BOT_SECRET || '').trim();
  if (!secret) throw new Error('VERIFICATION_BOT_SECRET belum dikonfigurasi.');
  const response = await fetch(bridgeUrl(env, path), {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
    signal: AbortSignal.timeout(12_000),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Bot bridge mengembalikan respons tidak valid (HTTP ${response.status}).`);
  }
  if (!response.ok || result?.success !== true) {
    throw new Error(result?.message || `Bot bridge gagal (HTTP ${response.status}).`);
  }
  return result;
}

export async function onRequestGet({ request, env }) {
  const auth = await verifyStaffRequestSession(request, env);
  if (!auth.ok) return jsonResponse({ success: false, message: auth.message }, auth.status);
  if (!env.DB) return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  try {
    const saved = await getVerificationSettings(env.DB, GUILD_ID);
    let metadata = { connected: false, channels: [], roles: [] };
    let botMessage = '';
    try {
      const bot = await callBot(env, '/guild-metadata', null, 'GET');
      metadata = {
        connected: true,
        channels: Array.isArray(bot.channels) ? bot.channels : [],
        roles: Array.isArray(bot.roles) ? bot.roles : [],
      };
    } catch (error) {
      botMessage = error?.message || 'Bot Discord belum terhubung.';
    }
    return jsonResponse({
      success: true,
      guildId: GUILD_ID,
      config: saved?.config || null,
      messageId: saved?.messageId || '',
      updatedAt: saved?.updatedAt || '',
      bot: metadata,
      botMessage,
    });
  } catch (error) {
    console.error('[Verification Panel] Failed to load settings:', error);
    return jsonResponse({ success: false, message: 'Gagal memuat pengaturan verifikasi.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }
  const auth = await verifyAdminRequestSession(request, env);
  if (!auth.ok) return jsonResponse({ success: false, message: auth.message }, auth.status);
  if (!env.DB) return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);

  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
      return jsonResponse({ success: false, message: 'Ukuran konfigurasi terlalu besar.' }, 413);
    }
    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ success: false, message: 'Format konfigurasi tidak valid.' }, 400);
    }

    const validated = validateConfig(body?.config);
    if (validated.error) return jsonResponse({ success: false, message: validated.error }, 400);
    const { config } = validated;
    const action = body?.action === 'update' ? 'update' : body?.action === 'send' ? 'send' : '';
    if (!action) return jsonResponse({ success: false, message: 'Aksi harus berupa send atau update.' }, 400);

    const previous = await getVerificationSettings(env.DB, GUILD_ID);
    if (action === 'update' && !previous?.messageId) {
      return jsonResponse({ success: false, message: 'Belum ada pesan verifikasi tersimpan untuk diperbarui.' }, 409);
    }

    await saveVerificationSettings(env.DB, {
      guildId: GUILD_ID,
      config,
      messageId: previous?.messageId || '',
    });

    let result;
    try {
      result = await callBot(env, action === 'send' ? '/verification/send' : '/verification/update', {
        config,
        messageId: previous?.messageId || '',
      });
    } catch (error) {
      console.error(`[Verification Panel] Bot ${action} action failed:`, error);
      return jsonResponse({
        success: false,
        message: `Pengaturan tersimpan, tetapi bot gagal ${action === 'send' ? 'mengirim' : 'memperbarui'} pesan: ${error?.message || 'Kesalahan bridge.'}`,
      }, 502);
    }

    const messageId = action === 'send' ? String(result.messageId || '') : previous.messageId;
    if (!ID_PATTERN.test(messageId)) {
      console.error('[Verification Panel] Bot returned an invalid message ID.');
      return jsonResponse({ success: false, message: 'Bot tidak mengembalikan Message ID Discord yang valid.' }, 502);
    }
    let updatedAt;
    try {
      updatedAt = await saveVerificationSettings(env.DB, { guildId: GUILD_ID, config, messageId });
    } catch (error) {
      console.error('[Verification Panel] Discord action succeeded, but D1 message ID persistence failed:', error);
      return jsonResponse({
        success: false,
        message: `Pesan Discord berhasil diterapkan (Message ID: ${messageId}), tetapi D1 gagal menyimpan ID tersebut. Pulihkan D1 lalu hapus pesan ini secara manual sebelum mengirim ulang.`,
      }, 500);
    }
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: action === 'send' ? 'VERIFICATION_SEND' : 'VERIFICATION_UPDATE',
      target: `channel:${config.channelId}`,
      summary: `${action === 'send' ? 'Mengirim' : 'Memperbarui'} panel verifikasi Discord (Message ID: ${messageId})`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: [
        action === 'send' ? 'Pesan verifikasi baru berhasil dikirim.' : 'Pesan verifikasi berhasil diperbarui.',
        result.warning,
      ].filter(Boolean).join(' '),
      messageId,
      updatedAt,
    });
  } catch (error) {
    console.error('[Verification Panel] Failed to save settings:', error);
    return jsonResponse({ success: false, message: 'Gagal menyimpan konfigurasi verifikasi.' }, 500);
  }
}
