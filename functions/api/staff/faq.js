/**
 * LogHorizon City — Cloudflare Pages Function: /api/staff/faq
 * Manajemen FAQ Warga untuk Staff, Admin & Owner tanpa akses pengaturan sensitif.
 */

import { isAllowedOriginRequest, jsonResponse, verifyStaffRequestSession } from '../../_auth.js';
import { getDefaultSiteData, getSiteDataFromDb, recordAdminAuditLog, saveCmsSectionToDb } from '../../_db.js';

export async function onRequestGet({ request, env }) {
  const auth = await verifyStaffRequestSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  try {
    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const faq = Array.isArray(siteData?.faq) ? siteData.faq : [];
    return jsonResponse({ success: true, faq });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat FAQ warga.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const hasBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
  if (!hasBearer && !isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const auth = await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const question = String(body?.question || '').trim().slice(0, 220);
  const answer = String(body?.answer || '').trim().slice(0, 2000);
  if (question.length < 4 || answer.length < 4) {
    return jsonResponse({ success: false, message: 'Pertanyaan dan jawaban FAQ minimal 4 karakter.' }, 400);
  }

  try {
    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const faq = Array.isArray(siteData?.faq) ? [...siteData.faq] : [];
    faq.push({ question, answer });

    await saveCmsSectionToDb(env.DB, 'faq', faq);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: auth.staffProfile?.staffRole || 'Staff',
      actionType: 'STAFF_FAQ_CREATE',
      target: `faq:#${faq.length - 1}`,
      summary: `Menambahkan FAQ baru: "${question.slice(0, 70)}"`,
      source: 'manual',
    });

    return jsonResponse({ success: true, message: 'FAQ baru berhasil ditambahkan.', faq }, 201);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menambahkan FAQ.' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  const hasBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
  if (!hasBearer && !isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Payload JSON tidak valid.' }, 400);
  }

  const auth = await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const idx = Number(body?.index);
  const question = String(body?.question || '').trim().slice(0, 220);
  const answer = String(body?.answer || '').trim().slice(0, 2000);
  if (!Number.isInteger(idx) || idx < 0) {
    return jsonResponse({ success: false, message: 'Indeks FAQ tidak valid.' }, 400);
  }
  if (question.length < 4 || answer.length < 4) {
    return jsonResponse({ success: false, message: 'Pertanyaan dan jawaban FAQ minimal 4 karakter.' }, 400);
  }

  try {
    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const faq = Array.isArray(siteData?.faq) ? [...siteData.faq] : [];
    if (idx >= faq.length) {
      return jsonResponse({ success: false, message: 'Item FAQ tidak ditemukan.' }, 404);
    }

    faq[idx] = { question, answer };
    await saveCmsSectionToDb(env.DB, 'faq', faq);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: auth.staffProfile?.staffRole || 'Staff',
      actionType: 'STAFF_FAQ_UPDATE',
      target: `faq:#${idx}`,
      summary: `Memperbarui FAQ: "${question.slice(0, 70)}"`,
      source: 'manual',
    });

    return jsonResponse({ success: true, message: 'FAQ berhasil diperbarui.', faq });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memperbarui FAQ.' }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  const hasBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
  if (!hasBearer && !isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  const url = new URL(request.url);
  let body = null;
  try {
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json();
    }
  } catch {}

  const auth = await verifyStaffRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const idx = Number(url.searchParams.get('index') ?? body?.index);
  if (!Number.isInteger(idx) || idx < 0) {
    return jsonResponse({ success: false, message: 'Indeks FAQ tidak valid.' }, 400);
  }

  try {
    const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false })) || getDefaultSiteData();
    const faq = Array.isArray(siteData?.faq) ? [...siteData.faq] : [];
    if (idx >= faq.length) {
      return jsonResponse({ success: false, message: 'Item FAQ tidak ditemukan.' }, 404);
    }

    const [removed] = faq.splice(idx, 1);
    await saveCmsSectionToDb(env.DB, 'faq', faq);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: auth.staffProfile?.staffRole || 'Staff',
      actionType: 'STAFF_FAQ_DELETE',
      target: `faq:#${idx}`,
      summary: `Menghapus FAQ: "${String(removed?.question || '').slice(0, 70)}"`,
      source: 'manual',
    });

    return jsonResponse({ success: true, message: 'FAQ berhasil dihapus.', faq });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus FAQ.' }, 500);
  }
}
