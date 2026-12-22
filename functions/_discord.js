/**
 * LogHorizon City — Discord REST API & Webhook Helper
 * Mengirim pengumuman Update Kota (channel default 1575522888981946473),
 * notifikasi Laporan Bug baru, dan notifikasi Flash Sale ke Discord.
 */

export const DEFAULT_UPDATE_CHANNEL_ID = '1575522888981946473';
const ALLOWED_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'ptb.discord.com',
  'canary.discord.com',
  'discordapp.com',
]);

const CATEGORY_COLORS = {
  'Server & Gameplay': 0x10b981,
  'Website & Portal': 0x6366f1,
  'Perbaikan Bug': 0xf59e0b,
  'Event Kota': 0xf43f5e,
};

export function isValidDiscordWebhookUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return false;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    if (!ALLOWED_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return /^\/api\/webhooks\/\d{17,22}\/[A-Za-z0-9._-]+/.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function normalizeDiscordChannelId(raw, fallback = DEFAULT_UPDATE_CHANNEL_ID) {
  const cleaned = String(raw || '').trim();
  return /^\d{17,20}$/.test(cleaned) ? cleaned : fallback;
}

async function postEmbedViaWebhook(webhookUrl, payload) {
  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    return { sent: false, via: 'webhook', error: 'URL Webhook Discord tidak valid.' };
  }
  try {
    const targetUrl = new URL(webhookUrl);
    targetUrl.searchParams.set('wait', 'true');
    const res = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'LogHorizon City',
        avatar_url: 'https://logcity.web.id/assets/Logo%20LHC.png',
        ...payload,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { sent: false, via: 'webhook', error: `Webhook HTTP ${res.status}: ${errText.slice(0, 120)}` };
    }
    const data = await res.json().catch(() => ({}));
    return { sent: true, via: 'webhook', messageId: String(data?.id || '') };
  } catch (err) {
    return { sent: false, via: 'webhook', error: err?.message || 'Gagal menghubungi Webhook Discord.' };
  }
}

export function buildServerUpdateEmbed(updateItem = {}, globalSettings = {}) {
  const version = String(updateItem.version || 'Update Kota').trim();
  const title = String(updateItem.title || 'Pembaruan Terbaru').trim();
  const category = String(updateItem.category || 'Server & Gameplay').trim();
  const highlights = Array.isArray(updateItem.highlights) ? updateItem.highlights : [];
  const serverIp = String(globalSettings?.serverIp || '82.25.36.26:7035').trim();

  const descriptionLines = highlights
    .map((pt) => String(pt || '').trim())
    .filter(Boolean)
    .map((pt) => `• ${pt}`)
    .join('\n');

  return {
    author: {
      name: 'LOGHORIZON CITY • CATATAN PEMBARUAN KOTA',
      url: 'https://logcity.web.id/#update',
    },
    title: `${version} — ${title}`.slice(0, 256),
    url: 'https://logcity.web.id/#update',
    description: (descriptionLines || '• Pembaruan konten dan optimasi server kota.').slice(0, 3900),
    color: CATEGORY_COLORS[category] || 0x6366f1,
    fields: [
      { name: 'Kategori Update', value: category, inline: true },
      { name: 'Koneksi Server', value: `\`${serverIp}\``, inline: true },
      { name: 'Portal Resmi', value: '[logcity.web.id](https://logcity.web.id/#update)', inline: true },
    ],
    footer: { text: 'LogHorizon City • https://logcity.web.id' },
    timestamp: new Date().toISOString(),
  };
}

export async function sendServerUpdateToDiscord(env = {}, updateItem = {}, globalSettings = {}) {
  try {
    const channelId = normalizeDiscordChannelId(
      globalSettings?.discordUpdateChannelId || env?.DISCORD_UPDATE_CHANNEL_ID,
      DEFAULT_UPDATE_CHANNEL_ID
    );
    const webhookUrl = String(globalSettings?.discordUpdateWebhookUrl || '').trim();
    const embed = buildServerUpdateEmbed(updateItem, globalSettings);

    let botError = '';
    const botToken = String(env?.DISCORD_BOT_TOKEN || '').trim();
    if (botToken && /^\d{17,20}$/.test(channelId)) {
      try {
        const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bot ${botToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ embeds: [embed] }),
          signal: AbortSignal.timeout(5_000),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          return {
            sent: true,
            via: 'bot',
            channelId,
            messageId: String(data?.id || ''),
          };
        }
        const errBody = await res.text().catch(() => '');
        botError = `Discord API HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`;
      } catch (err) {
        botError = err?.message || 'Gagal mengirim ke Discord Bot API.';
      }
    } else {
      botError = botToken ? 'Channel ID Discord tidak valid.' : 'DISCORD_BOT_TOKEN belum diset.';
    }

    if (isValidDiscordWebhookUrl(webhookUrl)) {
      const whRes = await postEmbedViaWebhook(webhookUrl, { embeds: [embed] });
      if (whRes.sent) {
        return { ...whRes, channelId };
      }
      return {
        sent: false,
        via: 'none',
        channelId,
        error: `${botError} | Fallback webhook gagal: ${whRes.error}`,
      };
    }

    return {
      sent: false,
      via: 'none',
      channelId,
      error: botError,
    };
  } catch (err) {
    console.error('[discord] sendServerUpdateToDiscord error:', err?.message || err);
    return {
      sent: false,
      via: 'none',
      channelId: DEFAULT_UPDATE_CHANNEL_ID,
      error: err?.message || 'Gagal menghubungi Discord API.',
    };
  }
}

export async function sendBugReportWebhook(env = {}, report = {}, globalSettings = {}) {
  try {
    const webhookUrl = String(globalSettings?.webhookBugReport || '').trim();
    if (!isValidDiscordWebhookUrl(webhookUrl)) return { sent: false, via: 'none' };

    const embed = {
      author: { name: 'LOGHORIZON CITY • LAPORAN BUG BARU', url: 'https://logcity.web.id/admin' },
      title: `${report.ticket_code || 'RPT'} — ${String(report.title || 'Laporan Warga')}`.slice(0, 256),
      description: String(report.description || '').slice(0, 1500),
      color: report.priority === 'Kritis' ? 0xf43f5e : report.priority === 'Penting' ? 0xf59e0b : 0x38bdf8,
      fields: [
        { name: 'Pelapor', value: `${report.user_discord_name || '-'} (${report.character_name || report.ucp_name || 'Tanpa IC'})`, inline: true },
        { name: 'Kategori', value: String(report.category || 'Bug In-Game / Server'), inline: true },
        { name: 'Prioritas', value: String(report.priority || 'Normal'), inline: true },
        ...(report.evidence_url ? [{ name: 'Bukti', value: String(report.evidence_url).slice(0, 256), inline: false }] : []),
      ],
      footer: { text: 'LogHorizon Bug Tracker • logcity.web.id/admin' },
      timestamp: new Date().toISOString(),
    };

    return await postEmbedViaWebhook(webhookUrl, { embeds: [embed] });
  } catch (err) {
    console.error('[discord] sendBugReportWebhook error:', err?.message || err);
    return { sent: false, via: 'none', error: err?.message || 'Webhook bug error' };
  }
}

export async function sendFlashSaleWebhook(env = {}, promoInfo = {}, globalSettings = {}) {
  try {
    const webhookUrl = String(globalSettings?.webhookPromo || '').trim();
    if (!isValidDiscordWebhookUrl(webhookUrl)) return { sent: false, via: 'none' };

    const endText = promoInfo.flashSaleEndAt
      ? new Date(promoInfo.flashSaleEndAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB'
      : 'Selama promo berlangsung';

    const embed = {
      author: { name: 'LOGHORIZON CITY • PROMO & FLASH SALE', url: 'https://logcity.web.id/#donasi' },
      title: `⚡ FLASH SALE ${promoInfo.target || 'Katalog Donasi'} — Diskon ${Number(promoInfo.discountPercent || 0)}%`,
      description: 'Promo kilat katalog kendaraan donasi LogHorizon City telah aktif! Cek harga promo di website sebelum waktu berakhir.',
      color: 0xf59e0b,
      fields: [
        { name: 'Target Promo', value: String(promoInfo.target || 'Katalog Pilihan'), inline: true },
        { name: 'Diskon', value: `${Number(promoInfo.discountPercent || 0)}%`, inline: true },
        { name: 'Berakhir', value: endText, inline: true },
      ],
      footer: { text: 'Order via https://logcity.web.id/#donasi' },
      timestamp: new Date().toISOString(),
    };

    return await postEmbedViaWebhook(webhookUrl, { embeds: [embed] });
  } catch (err) {
    console.error('[discord] sendFlashSaleWebhook error:', err?.message || err);
    return { sent: false, via: 'none', error: err?.message || 'Webhook promo error' };
  }
}
