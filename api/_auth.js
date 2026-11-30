/**
 * LogHorizon City — Shared Multi-Admin Auth & Session Helper
 * Prefix '_' memastikan file ini tidak diekspos sebagai endpoint Vercel.
 */

const crypto = require('crypto');

function getAdminAccounts() {
  const accounts = [
    { username: 'odyssia', password: 'farrelap' },
    { username: 'baskak', password: 'abbas1001' },
    { username: 'Allegrio', password: 'panteknasklenglacur123' },
  ];

  // Dukungan opsional Environment Variables Vercel
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
    const existing = accounts.find((a) => a.username === process.env.ADMIN_USERNAME);
    if (existing) {
      existing.password = process.env.ADMIN_PASSWORD;
    } else {
      accounts.push({
        username: process.env.ADMIN_USERNAME,
        password: process.env.ADMIN_PASSWORD,
      });
    }
  }

  return accounts;
}

function getSessionSecret() {
  return process.env.ADMIN_SESSION_SECRET || 'loghorizon-city-multi-admin-secret-key';
}

function signToken(payload) {
  const secret = getSessionSecret();
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return null;
  }

  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const secret = getSessionSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);

  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.username || !payload.exp || Date.now() > payload.exp) {
      return null;
    }

    const validAccounts = getAdminAccounts();
    const isAllowedAdmin = validAccounts.some((acc) => acc.username === payload.username);
    return isAllowedAdmin ? payload.username : null;
  } catch {
    return null;
  }
}

module.exports = {
  getAdminAccounts,
  signToken,
  verifyToken,
};
