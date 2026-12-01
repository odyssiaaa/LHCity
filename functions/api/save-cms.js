/**
 * LogHorizon City — Cloudflare Pages Function: /api/save-cms
 * Memperbarui data/site-data.json langsung ke repositori odyssiaaa/LHCity (branch main)
 */

import {
  base64ToUtf8,
  getAdminDiscordIds,
  jsonResponse,
  utf8ToBase64,
  verifyTokenPayload,
} from '../_auth.js';

const GITHUB_OWNER = 'odyssiaaa';
const GITHUB_REPO = 'LHCity';
const FILE_PATH = 'data/site-data.json';
const TARGET_BRANCH = 'main';

export async function onRequestPost({ request, env }) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const token = bearerToken || (body && body.token) || '';
  const tokenPayload = await verifyTokenPayload(token, env);

  if (!tokenPayload) {
    return jsonResponse(
      {
        success: false,
        message: 'Sesi admin tidak valid atau sudah kedaluwarsa. Silakan login ulang.',
      },
      401
    );
  }

  const siteData = body && body.data;
  if (!siteData || typeof siteData !== 'object' || !siteData.server || !Array.isArray(siteData.vehicles)) {
    return jsonResponse({ success: false, message: 'Struktur data CMS tidak lengkap.' }, 400);
  }

  const githubToken = env.GITHUB_TOKEN;
  if (!githubToken) {
    return jsonResponse(
      {
        success: false,
        message: 'Environment variable GITHUB_TOKEN belum dikonfigurasi di Cloudflare Pages.',
      },
      500
    );
  }

  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${FILE_PATH}`;
  const ghHeaders = {
    Authorization: `Bearer ${githubToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LogHorizon-City-CMS',
    'Content-Type': 'application/json',
  };

  try {
    const getRes = await fetch(`${apiUrl}?ref=${TARGET_BRANCH}`, {
      method: 'GET',
      headers: ghHeaders,
    });

    if (!getRes.ok) {
      const errText = await getRes.text();
      return jsonResponse(
        {
          success: false,
          message: `Gagal membaca file dari GitHub (${getRes.status}): ${errText}`,
        },
        getRes.status
      );
    }

    const existingFile = await getRes.json();

    // Jika login via Discord, verifikasi ulang hak akses admin dari ADMIN_DISCORD_IDS atau site-data.json
    if (tokenPayload.authType === 'discord') {
      const discordId = String(tokenPayload.discordId || '');
      const isEnvAdmin = getAdminDiscordIds(env).includes(discordId);
      let isDbAdmin = false;

      try {
        const currentJson = JSON.parse(base64ToUtf8(existingFile.content));
        const matched = (currentJson.discordUsers || []).find((u) => String(u.id) === discordId);
        isDbAdmin = Boolean(matched && matched.role === 'admin');
      } catch {
        isDbAdmin = false;
      }

      if (!isEnvAdmin && !isDbAdmin) {
        return jsonResponse(
          {
            success: false,
            message: 'Akses ditolak. Role Discord Anda bukan Admin.',
          },
          403
        );
      }
    }

    const contentBase64 = utf8ToBase64(JSON.stringify(siteData, null, 2) + '\n');

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: `CMS Update: site-data.json by ${tokenPayload.username}`,
        content: contentBase64,
        sha: existingFile.sha,
        branch: TARGET_BRANCH,
      }),
    });

    const putResult = await putRes.json();
    if (!putRes.ok) {
      return jsonResponse(
        {
          success: false,
          message: putResult.message || 'Gagal menyimpan perubahan ke GitHub.',
        },
        putRes.status
      );
    }

    return jsonResponse({
      success: true,
      message: `Perubahan oleh ${tokenPayload.username} berhasil disimpan ke GitHub & sedang di-publish ke website!`,
      commitSha: putResult.commit && putResult.commit.sha,
      commitUrl: putResult.commit && putResult.commit.html_url,
    });
  } catch (err) {
    return jsonResponse(
      {
        success: false,
        message: `Kesalahan server saat menghubungi GitHub API: ${err.message}`,
      },
      500
    );
  }
}
