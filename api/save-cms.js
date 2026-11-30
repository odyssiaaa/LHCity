/**
 * LogHorizon City — CMS Save & Publish Endpoint (GitHub REST API)
 * Memperbarui data/site-data.json langsung ke repositori odyssiaaa/LHCity (branch main)
 */

const { verifyToken } = require('./_auth');

const GITHUB_OWNER = 'odyssiaaa';
const GITHUB_REPO = 'LHCity';
const FILE_PATH = 'data/site-data.json';
const TARGET_BRANCH = 'main';

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed. Use POST.' });
  }

  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ success: false, message: 'Payload JSON tidak valid.' });
    }
  }

  const token = bearerToken || (body && body.token) || '';
  const adminUsername = verifyToken(token);

  if (!adminUsername) {
    return res.status(401).json({
      success: false,
      message: 'Sesi admin tidak valid atau sudah kedaluwarsa. Silakan login ulang.',
    });
  }

  const siteData = body && body.data;
  if (!siteData || typeof siteData !== 'object' || !siteData.server || !Array.isArray(siteData.vehicles)) {
    return res.status(400).json({
      success: false,
      message: 'Struktur data CMS tidak lengkap.',
    });
  }

  const githubToken = process.env.GITHUB_TOKEN;
  if (!githubToken) {
    return res.status(500).json({
      success: false,
      message: 'Environment variable GITHUB_TOKEN belum dikonfigurasi di Vercel.',
    });
  }

  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${FILE_PATH}`;
  const ghHeaders = {
    Authorization: `Bearer ${githubToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LogHorizon-City-CMS',
    'Content-Type': 'application/json',
  };

  try {
    // 1. Ambil SHA file terbaru di branch main
    const getRes = await fetch(`${apiUrl}?ref=${TARGET_BRANCH}`, {
      method: 'GET',
      headers: ghHeaders,
    });

    if (!getRes.ok) {
      const errText = await getRes.text();
      return res.status(getRes.status).json({
        success: false,
        message: `Gagal membaca file dari GitHub (${getRes.status}): ${errText}`,
      });
    }

    const existingFile = await getRes.json();
    const contentBase64 = Buffer.from(JSON.stringify(siteData, null, 2) + '\n', 'utf8').toString('base64');

    // 2. Commit & Push pembaruan ke GitHub atas nama admin yang login
    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: `CMS Update: site-data.json by ${adminUsername}`,
        content: contentBase64,
        sha: existingFile.sha,
        branch: TARGET_BRANCH,
      }),
    });

    const putResult = await putRes.json();
    if (!putRes.ok) {
      return res.status(putRes.status).json({
        success: false,
        message: putResult.message || 'Gagal menyimpan perubahan ke GitHub.',
      });
    }

    return res.status(200).json({
      success: true,
      message: `Perubahan oleh ${adminUsername} berhasil disimpan ke GitHub & sedang di-publish ke website!`,
      commitSha: putResult.commit && putResult.commit.sha,
      commitUrl: putResult.commit && putResult.commit.html_url,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: `Kesalahan server saat menghubungi GitHub API: ${err.message}`,
    });
  }
};
