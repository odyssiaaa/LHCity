/**
 * LogHorizon City — Cloudflare Pages Function: /api/upload-video
 * Mengunggah atau menimpa file assets/bg-hero.mp4 ke GitHub (maksimal 20 MB)
 */

import {
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
} from '../_auth.js';
import { recordAdminAuditLog } from '../_db.js';

const GITHUB_OWNER = 'odyssiaaa';
const GITHUB_REPO = 'LHCity';
const VIDEO_PATH = 'assets/bg-hero.mp4';
const SITE_DATA_PATH = 'data/site-data.json';
const TARGET_BRANCH = 'main';
const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB
const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/webm'];

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  const contentType = request.headers.get('Content-Type') || '';
  let token = bearerToken;
  let base64Video = '';
  let byteLength = 0;

  try {
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      if (!token) token = String(formData.get('token') || '');
      const file = formData.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') {
        return jsonResponse({ success: false, message: 'File video tidak ditemukan.' }, 400);
      }
      const mimeType = String(file.type || '').toLowerCase().split(';')[0].trim();
      if (!ALLOWED_VIDEO_MIMES.includes(mimeType)) {
        return jsonResponse(
          { success: false, message: 'Format file tidak didukung. Hanya menerima video/mp4 atau video/webm.' },
          400
        );
      }
      byteLength = file.size || 0;
      if (byteLength > MAX_VIDEO_BYTES) {
        return jsonResponse(
          { success: false, message: 'Ukuran video melebihi batas maksimal 20 MB.' },
          413
        );
      }
      const buffer = new Uint8Array(await file.arrayBuffer());
      byteLength = buffer.byteLength;
      if (byteLength > MAX_VIDEO_BYTES) {
        return jsonResponse(
          { success: false, message: 'Ukuran video melebihi batas maksimal 20 MB.' },
          413
        );
      }
      base64Video = uint8ToBase64(buffer);
    } else {
      const body = await request.json();
      if (!token) token = String((body && body.token) || '');
      const dataUrlMatch = String((body && body.base64Content) || '').match(/^data:([^;]+);base64,/i);
      if (dataUrlMatch && !ALLOWED_VIDEO_MIMES.includes(dataUrlMatch[1].toLowerCase())) {
        return jsonResponse(
          { success: false, message: 'Format file tidak didukung. Hanya menerima video/mp4 atau video/webm.' },
          400
        );
      }
      base64Video = String((body && body.base64Content) || '').replace(/^data:[^;]+;base64,/, '');
      if (!base64Video) {
        return jsonResponse({ success: false, message: 'Payload video Base64 kosong.' }, 400);
      }
      byteLength = Math.floor((base64Video.length * 3) / 4);
      if (byteLength > MAX_VIDEO_BYTES) {
        return jsonResponse(
          { success: false, message: 'Ukuran video melebihi batas maksimal 20 MB.' },
          413
        );
      }
    }
  } catch (err) {
    return jsonResponse({ success: false, message: `Gagal membaca file video: ${err.message}` }, 400);
  }

  const auth = await verifyAdminRequestSession(request, env, { body: token ? { token } : null });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  const tokenPayload = auth.payload;

  const githubToken = env.GITHUB_TOKEN;
  if (!githubToken) {
    return jsonResponse(
      { success: false, message: 'GITHUB_TOKEN belum dikonfigurasi di Cloudflare Pages.' },
      500
    );
  }

  const ghHeaders = {
    Authorization: `Bearer ${githubToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LogHorizon-City-Video-Upload',
    'Content-Type': 'application/json',
  };

  const videoApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${VIDEO_PATH}`;

  try {
    // Cek apakah assets/bg-hero.mp4 sudah ada untuk mengambil SHA lama
    let existingSha = undefined;
    const getRes = await fetch(`${videoApiUrl}?ref=${TARGET_BRANCH}`, {
      method: 'GET',
      headers: ghHeaders,
    });
    if (getRes.ok) {
      const existing = await getRes.json();
      existingSha = existing.sha;
    }

    const putBody = {
      message: `CMS Upload: Update hero background video by ${tokenPayload.username}`,
      content: base64Video,
      branch: TARGET_BRANCH,
    };
    if (existingSha) {
      putBody.sha = existingSha;
    }

    const putRes = await fetch(videoApiUrl, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify(putBody),
    });

    const putResult = await putRes.json();
    if (!putRes.ok) {
      return jsonResponse(
        {
          success: false,
          message: putResult.message || 'Gagal mengunggah video ke GitHub.',
        },
        putRes.status
      );
    }

    await recordAdminAuditLog(env.DB, {
      actorDiscordId: tokenPayload.discordId,
      actorName: tokenPayload.username,
      actorRole: tokenPayload.role || 'Admin',
      actionType: 'HERO_VIDEO_UPLOAD',
      target: VIDEO_PATH,
      summary: `Mengunggah video background hero baru (${Math.round(byteLength / 1024)} KB)`,
      source: 'manual',
    });

    return jsonResponse({
      success: true,
      videoUrl: `./assets/bg-hero.mp4?v=${Date.now()}`,
      message: 'Video background berhasil diunggah ke GitHub!',
    });
  } catch (err) {
    return jsonResponse(
      { success: false, message: `Kesalahan server saat mengunggah video: ${err.message}` },
      500
    );
  }
}
