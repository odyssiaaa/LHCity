import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import dgram from 'node:dgram';
import {
  Client,
  GatewayIntentBits,
  Partials,
} from 'discord.js';
import {
  applyVerificationRole,
  fetchVerificationMetadata,
  GUILD_ID,
  getReactionEmoji,
  sendVerificationMessage,
  updateVerificationMessage,
  validateVerificationRoles,
  VERIFY_BUTTON_ID,
} from './verification.js';

const BOT_TOKEN = String(process.env.DISCORD_BOT_TOKEN || '').trim();
const BRIDGE_SECRET = String(process.env.VERIFICATION_BOT_SECRET || '').trim();
const CONFIG_URL = String(process.env.VERIFICATION_CONFIG_URL || '').trim();
const PORT = Number(process.env.PORT || 8788);

if (!BOT_TOKEN || !BRIDGE_SECRET || !CONFIG_URL) {
  throw new Error('Set DISCORD_BOT_TOKEN, VERIFICATION_BOT_SECRET, and VERIFICATION_CONFIG_URL before starting the bot.');
}
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT must be a valid TCP port.');
if (new URL(CONFIG_URL).protocol !== 'https:') throw new Error('VERIFICATION_CONFIG_URL must use HTTPS.');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildMembers,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember],
});

let activeSettings = { config: null, messageId: '' };
let syncTimer;

function constantTimeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function authorized(request) {
  const header = String(request.headers.authorization || '');
  const provided = header.replace(/^Bearer\s+/i, '');
  return constantTimeEqual(provided, BRIDGE_SECRET);
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body, 'utf8') > 32_000) throw new Error('Request body is too large.');
  }
  return JSON.parse(body);
}

function validateBridgeConfig(config) {
  return config && config.guildId === GUILD_ID &&
    /^\d{17,20}$/.test(String(config.channelId || '')) &&
    /^\d{17,20}$/.test(String(config.roleId || ''));
}

async function syncSettings() {
  const response = await fetch(CONFIG_URL, {
    headers: { Authorization: `Bearer ${BRIDGE_SECRET}` },
    signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success !== true || data.guildId !== GUILD_ID) {
    throw new Error(data?.message || `Configuration sync failed (HTTP ${response.status}).`);
  }
  activeSettings = {
    config: validateBridgeConfig(data.config) ? data.config : null,
    messageId: String(data.messageId || ''),
  };
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url || '/', 'http://localhost').pathname;
  if (request.method === 'GET' && path === '/health') {
    return sendJson(response, 200, { success: true, ready: client.isReady(), guildId: GUILD_ID });
  }
  if (!authorized(request)) return sendJson(response, 401, { success: false, message: 'Unauthorized.' });
  try {
    if (request.method === 'GET' && path === '/samp-status') {
      const sp = new URL(request.url || '/', 'http://localhost').searchParams;
      const ip = String(sp.get('ip') || '38.46.204.69').trim();
      const port = Number(sp.get('port') || 7035);
      const parts = ip.split('.').map((n) => Number(n));
      const badIp = parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255) ||
        parts[0] === 0 || parts[0] === 10 || parts[0] === 127 ||
        (parts[0] === 169 && parts[1] === 254) ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168);
      if (badIp || !Number.isInteger(port) || port < 1024 || port > 65535) {
        return sendJson(response, 400, { online: false, message: 'Invalid host/port.' });
      }
      const result = await new Promise((resolve) => {
        const socket = dgram.createSocket('udp4');
        const start = Date.now();
        let settled = false;
        let retryTimer = null;
        let pingProbeTimer = null;
        let pingOk = false;
        let measuredPing = null;
        let pingSentAt = Date.now();
        const finish = (payload) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearTimeout(retryTimer);
          clearTimeout(pingProbeTimer);
          try { socket.close(); } catch {}
          resolve(payload);
        };
        const makePkt = (op, extra = null) => {
          const extraLen = extra && Buffer.isBuffer(extra) ? extra.length : 0;
          const pkt = Buffer.alloc(11 + extraLen);
          pkt.write('SAMP', 0, 'ascii');
          parts.forEach((b, i) => { pkt[4 + i] = b & 0xff; });
          pkt.writeUInt16LE(port, 8);
          pkt.write(op, 10, 'ascii');
          if (extraLen > 0) extra.copy(pkt, 11);
          return pkt;
        };
        const infoPkt = makePkt('i');
        const pingPkt = makePkt('p', Buffer.from('1234', 'ascii'));
        const timer = setTimeout(() => {
          if (pingOk) {
            finish({
              online: true,
              standby: true,
              infoUnavailable: true,
              ip: `${ip}:${port}`,
              players: null,
              maxPlayers: 100,
              hostname: 'LOGHORIZON CITY Roleplay',
              gamemode: 'N:RP V0.1.5',
              language: 'Indonesia',
              ping: measuredPing,
              querySource: 'samp-udp-ping',
              updatedAt: new Date().toISOString(),
            });
            return;
          }
          finish({ online: false, ip: `${ip}:${port}`, error: 'UDP query timeout' });
        }, 5500);
        socket.on('error', (err) => finish({ online: false, ip: `${ip}:${port}`, error: err.message }));
        socket.on('message', (msg) => {
          if (msg.length < 11 || msg.toString('ascii', 0, 4) !== 'SAMP') return;
          const opcode = msg.toString('ascii', 10, 11);
          if (opcode === 'p' && msg.length >= 15) {
            pingOk = true;
            measuredPing = Math.max(1, Date.now() - pingSentAt);
            if (!settled) socket.send(infoPkt, port, ip);
            return;
          }
          if (opcode !== 'i' || msg.length < 16) return;
          let o = 16;
          const rs = () => {
            if (o + 4 > msg.length) return '';
            const l = msg.readUInt32LE(o);
            o += 4;
            if (l <= 0 || o + l > msg.length) return '';
            const str = msg.toString('latin1', o, o + l);
            o += l;
            return str;
          };
          const players = msg.readUInt16LE(12);
          const maxPlayers = msg.readUInt16LE(14) || 100;
          finish({
            online: true,
            ip: `${ip}:${port}`,
            players,
            maxPlayers,
            hostname: rs() || 'LOGHORIZON CITY Roleplay',
            gamemode: rs() || 'N:RP V0.1.5',
            language: rs() || 'Indonesia',
            ping: measuredPing ?? (Date.now() - start),
            querySource: 'samp-udp-info',
            updatedAt: new Date().toISOString(),
          });
        });
        socket.send(infoPkt, port, ip);
        pingProbeTimer = setTimeout(() => {
          if (!settled) {
            pingSentAt = Date.now();
            socket.send(pingPkt, port, ip);
          }
        }, 250);
        retryTimer = setTimeout(() => { if (!settled) socket.send(infoPkt, port, ip); }, 1800);
      });
      return sendJson(response, 200, result);
    }
    if (request.method === 'GET' && path === '/guild-metadata') {
      const metadata = await fetchVerificationMetadata(client);
      return sendJson(response, 200, { success: true, ...metadata });
    }
    if (request.method === 'POST' && ['/verification/send', '/verification/update'].includes(path)) {
      const body = await readJson(request);
      const config = body?.config;
      if (!validateBridgeConfig(config)) return sendJson(response, 400, { success: false, message: 'Invalid guild or verification configuration.' });
      await validateVerificationRoles(client, config);
      if (config.buttonEnabled) getReactionEmoji({ reactionEmoji: config.buttonEmoji });
      if (config.reactionEnabled) getReactionEmoji(config);

      const result = path.endsWith('/send')
        ? await sendVerificationMessage(client, config)
        : await updateVerificationMessage(client, config, String(body?.messageId || ''));
      activeSettings = { config, messageId: result.messageId };
      return sendJson(response, 200, { success: true, ...result });
    }
    return sendJson(response, 404, { success: false, message: 'Route not found.' });
  } catch (error) {
    console.error('[Verification Bot Bridge] Request failed:', error);
    return sendJson(response, 400, { success: false, message: error?.message || 'Discord request failed.' });
  }
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton() || interaction.customId !== VERIFY_BUTTON_ID || interaction.guildId !== GUILD_ID) return;
  try {
    await interaction.deferReply({ ephemeral: true });
    const { config, messageId } = activeSettings;
    if (!config || interaction.message.id !== messageId || interaction.message.channelId !== config.channelId) {
      return interaction.editReply('Pesan verifikasi ini sudah tidak aktif. Hubungi admin server.');
    }
    const result = await applyVerificationRole(interaction.guild, interaction.user.id, config);
    return interaction.editReply(result.message);
  } catch (error) {
    console.error('[Verification Bot] Button verification failed:', error);
    const response = 'Verifikasi gagal diproses. Pastikan role bot dan izin server sudah dikonfigurasi dengan benar.';
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(response).catch((replyError) =>
        console.error('[Verification Bot] Could not send ephemeral error reply:', replyError)
      );
    } else {
      await interaction.reply({ content: response, ephemeral: true }).catch((replyError) =>
        console.error('[Verification Bot] Could not acknowledge verification interaction:', replyError)
      );
    }
  }
});

client.on('messageReactionAdd', async (partialReaction, user) => {
  if (user.bot) return;
  try {
    const reaction = partialReaction.partial ? await partialReaction.fetch() : partialReaction;
    const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    const { config, messageId } = activeSettings;
    if (!config?.reactionEnabled || !messageId || message.id !== messageId ||
        message.guildId !== GUILD_ID || message.channelId !== config.channelId) return;
    const expected = getReactionEmoji(config).comparison;
    const actual = reaction.emoji.id || reaction.emoji.name;
    if (actual !== expected) return;

    const result = await applyVerificationRole(message.guild, user.id, config);
    await user.send(result.message).catch((error) =>
      console.warn(`[Verification Bot] Could not DM reaction verification result to ${user.id}:`, error?.message || error)
    );
  } catch (error) {
    console.error('[Verification Bot] Reaction verification failed:', error);
  }
});

client.once('ready', async () => {
  console.log(`[Verification Bot] Ready as ${client.user.tag}; guild ${GUILD_ID}.`);
  try {
    await syncSettings();
    console.log('[Verification Bot] Configuration synchronized.');
  } catch (error) {
    console.error('[Verification Bot] Initial configuration sync failed:', error);
  }
  syncTimer = setInterval(() => {
    syncSettings().catch((error) => console.error('[Verification Bot] Configuration sync failed:', error));
  }, 60_000);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Verification Bot] Private bridge listening on port ${PORT}.`);
});

process.once('SIGINT', () => {
  clearInterval(syncTimer);
  server.close();
  client.destroy();
});
process.once('SIGTERM', () => {
  clearInterval(syncTimer);
  server.close();
  client.destroy();
});

client.login(BOT_TOKEN).catch((error) => {
  console.error('[Verification Bot] Discord login failed:', error);
  process.exitCode = 1;
});
