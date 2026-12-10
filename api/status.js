/**
 * LogHorizon City — Vercel Serverless SA-MP UDP Query Bridge
 * Endpoint: https://lhcityroleplay.vercel.app/api/status
 */

const dgram = require('dgram');

const SERVER_IP = '38.46.204.69';
const SERVER_PORT = 7035;
const QUERY_TIMEOUT_MS = 6500;
const RETRY_DELAY_MS = 1800;

function isPrivateOrInvalidIp(ip) {
  const parts = String(ip || '').trim().split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function resolveTargetHostPort(req) {
  let rawIp = req?.query?.ip;
  let rawPort = req?.query?.port;
  if (!rawIp || !rawPort) {
    try {
      const sp = new URL(req?.url || '/', 'http://localhost').searchParams;
      rawIp = rawIp || sp.get('ip');
      rawPort = rawPort || sp.get('port');
    } catch {}
  }
  const ipCandidate = String(rawIp || '').trim();
  const portCandidate = Number(rawPort);
  const validIp = !isPrivateOrInvalidIp(ipCandidate) ? ipCandidate : SERVER_IP;
  const validPort =
    Number.isInteger(portCandidate) && portCandidate >= 1024 && portCandidate <= 65535
      ? portCandidate
      : SERVER_PORT;
  return { ip: validIp, port: validPort };
}

function buildSampQueryPacket(ip, port, opcode = 'i', extraBytes = null) {
  const parts = ip.split('.').map((octet) => parseInt(octet, 10) & 0xff);
  const extraLen = extraBytes && Buffer.isBuffer(extraBytes) ? extraBytes.length : 0;
  const packet = Buffer.alloc(11 + extraLen);
  packet.write('SAMP', 0, 'ascii');
  packet[4] = parts[0] || 0;
  packet[5] = parts[1] || 0;
  packet[6] = parts[2] || 0;
  packet[7] = parts[3] || 0;
  packet.writeUInt16LE(port, 8);
  packet.write(opcode, 10, 'ascii');
  if (extraLen > 0) {
    extraBytes.copy(packet, 11);
  }
  return packet;
}

function parseSampInfoResponse(buf) {
  const passworded = buf.readUInt8(11) === 1;
  const players = buf.readUInt16LE(12);
  const maxPlayers = buf.readUInt16LE(14);

  let offset = 16;
  const readString = () => {
    if (offset + 4 > buf.length) return '';
    const len = buf.readUInt32LE(offset);
    offset += 4;
    if (len <= 0 || offset + len > buf.length) return '';
    const str = buf.toString('latin1', offset, offset + len);
    offset += len;
    return str;
  };

  const hostname = readString() || 'LOGHORIZON CITY Roleplay';
  const gamemode = readString() || 'N:RP V0.1.5';
  const language = readString() || 'Indonesia';

  return { passworded, players, maxPlayers, hostname, gamemode, language };
}

function querySampServer(ip, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const startTime = Date.now();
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
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve(payload);
    };

    const infoPacket = buildSampQueryPacket(ip, port, 'i');
    const pingPacket = buildSampQueryPacket(ip, port, 'p', Buffer.from('1234', 'ascii'));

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
          passworded: false,
          ping: measuredPing,
          querySource: 'samp-udp-ping',
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      finish({
        online: false,
        ip: `${ip}:${port}`,
        players: 0,
        maxPlayers: 100,
        hostname: 'LOGHORIZON CITY Roleplay',
        gamemode: 'N:RP V0.1.5',
        language: 'Indonesia',
        passworded: false,
        ping: null,
        error: 'UDP query timeout',
      });
    }, timeoutMs);

    socket.on('error', (err) => {
      finish({
        online: false,
        ip: `${ip}:${port}`,
        players: 0,
        maxPlayers: 100,
        hostname: 'LOGHORIZON CITY Roleplay',
        gamemode: 'N:RP V0.1.5',
        language: 'Indonesia',
        passworded: false,
        ping: null,
        error: err.message || 'UDP socket error',
      });
    });

    socket.on('message', (msg) => {
      if (msg.length < 11 || msg.toString('ascii', 0, 4) !== 'SAMP') {
        return;
      }
      const opcode = msg.toString('ascii', 10, 11);
      if (opcode === 'p' && msg.length >= 15) {
        pingOk = true;
        measuredPing = Math.max(1, Date.now() - pingSentAt);
        if (!settled) {
          socket.send(infoPacket, port, ip, () => {});
        }
        return;
      }
      if (opcode !== 'i' || msg.length < 16) {
        return;
      }
      const ping = measuredPing ?? Math.max(1, Date.now() - startTime);
      const info = parseSampInfoResponse(msg);
      finish({
        online: true,
        ip: `${ip}:${port}`,
        ...info,
        maxPlayers: info.maxPlayers > 0 ? info.maxPlayers : 100,
        ping,
        querySource: 'samp-udp-info',
        updatedAt: new Date().toISOString(),
      });
    });

    const sendPacket = (pkt, isInitial) => {
      if (settled) return;
      socket.send(pkt, port, ip, (err) => {
        if (err && isInitial) {
          finish({
            online: false,
            ip: `${ip}:${port}`,
            players: 0,
            maxPlayers: 100,
            hostname: 'LOGHORIZON CITY Roleplay',
            gamemode: 'N:RP V0.1.5',
            language: 'Indonesia',
            passworded: false,
            ping: null,
            error: err.message,
          });
        }
      });
    };

    sendPacket(infoPacket, true);
    pingProbeTimer = setTimeout(() => {
      if (!settled) {
        pingSentAt = Date.now();
        sendPacket(pingPacket, false);
      }
    }, 250);
    retryTimer = setTimeout(() => sendPacket(infoPacket, false), RETRY_DELAY_MS);
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, s-maxage=5, stale-while-revalidate=10');

  const { ip, port } = resolveTargetHostPort(req);
  const status = await querySampServer(ip, port, QUERY_TIMEOUT_MS);
  res.status(200).json(status);
};
