/**
 * LogHorizon City — Admin Login Verification Endpoint (Vercel Serverless)
 */

const crypto = require('crypto');

function signToken(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed. Use POST.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ success: false, message: 'Format JSON tidak valid.' });
    }
  }

  const username = String((body && body.username) || '').trim();
  const password = String((body && body.password) || '');

  const validUser = process.env.ADMIN_USERNAME || 'odyssia';
  const validPass = process.env.ADMIN_PASSWORD || 'farrelap';

  if (username !== validUser || password !== validPass) {
    return res.status(401).json({
      success: false,
      message: 'Nama Admin atau Password salah. Silakan periksa kembali.',
    });
  }

  const secret = process.env.ADMIN_SESSION_SECRET || `${validPass}:lhc-cms-secret`;
  const token = signToken(
    {
      username: validUser,
      iat: Date.now(),
      exp: Date.now() + 12 * 60 * 60 * 1000, // 12 jam
    },
    secret
  );

  return res.status(200).json({
    success: true,
    username: validUser,
    token,
  });
};
