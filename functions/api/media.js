/**
 * LogHorizon City — Cloudflare Pages Function: /api/media
 * Penyimpanan & penayangan gambar terkompresi (WebP/JPEG/PNG/GIF) di Cloudflare D1
 * untuk Bukti Bug Report, Balasan Tiket, Avatar Warga, Katalog Kendaraan, Galeri, & Staff.
 */

import {
  extractTokenFromRequest,
  isAllowedOriginRequest,
  isCitizenSessionPayload,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';
import { getUploadedImageById, saveUploadedImage } from '../_db.js';

const MAX_DECODED_BYTES = 650 * 1024; // 650 KB max setelah kompresi client (~100-250 KB normal)
const ALLOWED_MIME_TYPES = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/gif',
]);

function normalizeMimeType(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'image/jpg') return 'image/jpeg';
  return clean;
}

function decodeBase64ToUint8Array(base64Str) {
  const binary = atob(base64Str);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }
  const url = new URL(request.url);
  const id = String(url.searchParams.get('id') || '').trim();
  if (!/^img_[A-Za-z0-9_-]{6,40}$/.test(id)) {
    return jsonResponse({ success: false, message: 'ID gambar tidak valid.' }, 400);
  }

  try {
    const row = await getUploadedImageById(env.DB, id);
    if (!row || !row.data_base64) {
      return jsonResponse({ success: false, message: 'Gambar tidak ditemukan.' }, 404);
    }
    const mimeType = normalizeMimeType(row.mime_type);
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse({ success: false, message: 'Format gambar tidak didukung.' }, 415);
    }
    const bytes = decodeBase64ToUint8Array(row.data_base64);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat gambar.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const token = extractTokenFromRequest(request, body);
  const payload = await verifyTokenPayload(token, env);
  if (!isCitizenSessionPayload(payload)) {
    return jsonResponse({ success: false, message: 'Silakan login terlebih dahulu untuk mengunggah foto.' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const dataUrl = String(body?.dataUrl || '').trim();
  const match = dataUrl.match(/^data:(image\/(?:webp|jpeg|jpg|png|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return jsonResponse(
      { success: false, message: 'Format gambar harus WebP, JPEG, PNG, atau GIF yang valid.' },
      400
    );
  }

  const mimeType = normalizeMimeType(match[1]);
  const base64Data = match[2];
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return jsonResponse({ success: false, message: 'Tipe gambar tidak diizinkan.' }, 400);
  }

  let bytes;
  try {
    bytes = decodeBase64ToUint8Array(base64Data);
  } catch {
    return jsonResponse({ success: false, message: 'Data base64 gambar rusak.' }, 400);
  }

  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DECODED_BYTES) {
    return jsonResponse(
      { success: false, message: 'Ukuran gambar terlalu besar setelah kompresi (maksimal 650 KB).' },
      413
    );
  }

  const id = `img_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const filename = String(body?.filename || 'upload.webp').trim().slice(0, 120);

  try {
    const saved = await saveUploadedImage(env.DB, {
      id,
      uploaderDiscordId: payload.discordId,
      mimeType,
      dataBase64: base64Data,
      byteSize: bytes.byteLength,
      filename,
    });
    return jsonResponse(
      {
        success: true,
        id: saved.id,
        url: `/api/media?id=${saved.id}`,
        mimeType: saved.mime_type,
        size: saved.byte_size,
      },
      201
    );
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan gambar ke database.' }, 500);
  }
}
