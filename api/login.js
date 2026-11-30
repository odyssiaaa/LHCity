/**
 * LogHorizon City — Multi-Admin Login Verification Endpoint (Vercel Serverless)
 */

const { getAdminAccounts, signToken } = require('./_auth');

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

  const accounts = getAdminAccounts();
  const matchedAdmin = accounts.find(
    (acc) => acc.username === username && acc.password === password
  );

  if (!matchedAdmin) {
    return res.status(401).json({
      success: false,
      message: 'Nama Admin atau Password salah. Silakan periksa kembali.',
    });
  }

  const token = signToken({
    username: matchedAdmin.username,
    iat: Date.now(),
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 jam
  });

  return res.status(200).json({
    success: true,
    username: matchedAdmin.username,
    token,
  });
};
