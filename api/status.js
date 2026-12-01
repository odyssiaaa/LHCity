/**
 * LogHorizon City — Vercel Serverless SA-MP UDP Query Bridge
 * Endpoint: https://lhcityroleplay.vercel.app/api/status
 */

const dgram = require('dgram');

const SERVER_IP = '95.135.92.147';
const SERVER_PORT = 5032;
const QUERY_TIMEOUT_MS = 4500;

function buildSampQueryPacket(ip, port, opcode = 'i') {
  const parts = ip.split('.').map((octet) => parseInt(octet, 10) & 0xff);
  const packet = Buffer.alloc(11);
  packet.write('SAMP', 0, 'ascii');
  packet[4] = parts[0] || 0;
  packet[5] = parts[1] || 0;
  packet[6] = parts[2] || 0;
  packet[7] = parts[3] || 0;
  packet.writeUInt16LE(port, 8);
  packet.write(opcode, 10, 'ascii');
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

  const hostname = readString() || 'LogHorizon City Roleplay';
  const gamemode = readString() || 'LHC Roleplay';
  const language = readString() || 'Indonesia';

  return { passworded, players, maxPlayers, hostname, gamemode, language };
}

function querySampServer(ip, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const startTime = Date.now();
    let settled = false;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve(payload);
    };

    const timer = setTimeout(() => {
      finish({
        online: false,
        ip: `${ip}:${port}`,
        players: 0,
        maxPlayers: 0,
        hostname: 'LogHorizon City Roleplay',
        gamemode: 'LHC Roleplay',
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
        maxPlayers: 0,
        hostname: 'LogHorizon City Roleplay',
        gamemode: 'LHC Roleplay',
        language: 'Indonesia',
        passworded: false,
        ping: null,
        error: err.message || 'UDP socket error',
      });
    });

    socket.on('message', (msg) => {
      if (msg.length < 16 || msg.toString('ascii', 0, 4) !== 'SAMP') {
        return;
      }
      const ping = Date.now() - startTime;
      const info = parseSampInfoResponse(msg);
      finish({
        online: true,
        ip: `${ip}:${port}`,
        ...info,
        ping,
        updatedAt: new Date().toISOString(),
      });
    });

    const packet = buildSampQueryPacket(ip, port, 'i');
    socket.send(packet, port, ip, (err) => {
      if (err) {
        finish({
          online: false,
          ip: `${ip}:${port}`,
          players: 0,
          maxPlayers: 0,
          hostname: 'LogHorizon City Roleplay',
          gamemode: 'LHC Roleplay',
          language: 'Indonesia',
          passworded: false,
          ping: null,
          error: err.message,
        });
      }
    });
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=20');

  const status = await querySampServer(SERVER_IP, SERVER_PORT, QUERY_TIMEOUT_MS);
  res.status(200).json(status);
};
