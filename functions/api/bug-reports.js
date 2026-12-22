/**
 * LogHorizon City — Cloudflare Pages Function: /api/bug-reports
 * Pusat Laporan & Bug Tracker Warga + Tanggapan Seluruh Jajaran Staff.
 */

import {
  extractTokenFromRequest,
  getStaffProfileForDiscordId,
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
  verifyStaffRequestSession,
  verifyTokenPayload,
} from '../_auth.js';
import {
  addBugReportReply,
  createBugReport,
  deleteBugReport,
  getBugReportByIdOrCode,
  getBugReportsFromDb,
  getDefaultSiteData,
  getRegisteredUserById,
  getSiteDataFromDb,
  recordAdminAuditLog,
  updateBugReportStatus,
} from '../_db.js';
import { sendBugReportWebhook } from '../_discord.js';

function sanitizeEvidenceUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^\/api\/media\?id=img_[A-Za-z0-9_-]{6,40}$/.test(val)) {
    return val;
  }
  try {
    const u = new URL(val);
    if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) {
      return u.href;
    }
  } catch {}
  return null;
}

export async function onRequestGet({ request, env }) {
  try {
    const token = extractTokenFromRequest(request);
    const payload = await verifyTokenPayload(token, env);
    if (!payload || payload.authType !== 'discord') {
      return jsonResponse({ success: false, message: 'Silakan Login Discord terlebih dahulu untuk mengakses laporan bug.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    const url = new URL(request.url);
    const scope = url.searchParams.get('scope') || '';
    const ticketId = url.searchParams.get('id') || '';
    const status = url.searchParams.get('status') || '';
    const category = url.searchParams.get('category') || '';
    const priority = url.searchParams.get('priority') || '';
    const search = url.searchParams.get('q') || '';

    const staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);

    if (ticketId) {
      const report = await getBugReportByIdOrCode(env.DB, ticketId);
      if (!report) {
        return jsonResponse({ success: false, message: 'Tiket laporan tidak ditemukan.' }, 404);
      }
      if (!staffProfile.isAnyStaff && String(report.user_discord_id) !== String(payload.discordId)) {
        return jsonResponse({ success: false, message: 'Anda tidak memiliki izin melihat tiket laporan ini.' }, 403);
      }
      return jsonResponse({
        success: true,
        report,
        replies: report.replies || [],
      });
    }

    if (scope === 'all') {
      if (!staffProfile.isAnyStaff) {
        return jsonResponse({ success: false, message: 'Akses ditolak. Khusus jajaran Staff LogHorizon City.' }, 403);
      }
      const reports = await getBugReportsFromDb(env.DB, {
        status,
        category,
        priority,
        search,
        limit: 150,
        includeReplies: true,
      });
      const allForCounts = (status || category || priority || search)
        ? await getBugReportsFromDb(env.DB, { limit: 200, includeReplies: false })
        : reports;
      const summary = {
        total: allForCounts.length,
        open: allForCounts.filter((r) => r.status === 'OPEN').length,
        inProgress: allForCounts.filter((r) => r.status === 'IN_PROGRESS').length,
        escalated: allForCounts.filter((r) => r.status === 'ESCALATED_TO_DEV').length,
        resolved: allForCounts.filter((r) => r.status === 'RESOLVED').length,
        rejected: allForCounts.filter((r) => r.status === 'REJECTED').length,
      };
      return jsonResponse({ success: true, reports, summary });
    }

    const reports = await getBugReportsFromDb(env.DB, {
      discordId: payload.discordId,
      status,
      category,
      limit: 50,
      includeReplies: true,
    });
    return jsonResponse({ success: true, reports });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat tiket laporan.' }, 500);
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

  try {
    const token = extractTokenFromRequest(request, body);
    const payload = await verifyTokenPayload(token, env);
    if (!payload || payload.authType !== 'discord') {
      return jsonResponse({ success: false, message: 'Silakan Login Discord terlebih dahulu.' }, 401);
    }
    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
    }

    const staffProfile = await getStaffProfileForDiscordId(payload.discordId, env);

    // Branch A: Reply to an existing bug report thread
    if (body?.action === 'reply') {
      const reportId = Number(body?.report_id || body?.id);
      const message = String(body?.message || '').trim();
      if (!Number.isFinite(reportId) || reportId <= 0) {
        return jsonResponse({ success: false, message: 'ID tiket laporan tidak valid.' }, 400);
      }
      if (message.length < 2 || message.length > 2000) {
        return jsonResponse({ success: false, message: 'Pesan balasan harus 2–2000 karakter.' }, 400);
      }

      const report = await getBugReportByIdOrCode(env.DB, reportId);
      if (!report) {
        return jsonResponse({ success: false, message: 'Tiket laporan tidak ditemukan.' }, 404);
      }
      const isOwner = String(report.user_discord_id) === String(payload.discordId);
      if (!staffProfile.isAnyStaff && !isOwner) {
        return jsonResponse({ success: false, message: 'Anda tidak berhak membalas tiket ini.' }, 403);
      }

      const isStaffReply = Boolean(staffProfile.isAnyStaff);
      const senderRole = isStaffReply ? staffProfile.staffRole : 'Warga';
      const attachmentUrl = sanitizeEvidenceUrl(body?.attachment_url);
      if (attachmentUrl === null) {
        return jsonResponse({ success: false, message: 'Lampiran gambar balasan harus berupa upload foto atau URL http(s) valid.' }, 400);
      }

      const reply = await addBugReportReply(env.DB, {
        reportId: report.id,
        senderDiscordId: payload.discordId,
        senderName: payload.username,
        senderRole,
        senderAvatar: payload.avatarUrl || staffProfile.staffAvatar || '',
        isStaff: isStaffReply,
        isFounder: staffProfile.isFounder,
        message,
        attachmentUrl: attachmentUrl || '',
      });

      const updatedReport = await getBugReportByIdOrCode(env.DB, report.id);
      if (isStaffReply) {
        await recordAdminAuditLog(env.DB, {
          actorDiscordId: payload.discordId,
          actorName: payload.username,
          actorRole: staffProfile.staffRole,
          actionType: 'BUG_REPORT_REPLY',
          target: updatedReport?.ticket_code || `report:#${report.id}`,
          summary: `Balas tiket ${updatedReport?.ticket_code || report.id}${attachmentUrl ? ' (+ lampiran foto)' : ''}`,
          source: 'manual',
        }).catch(() => {});
      }
      return jsonResponse({
        success: true,
        message: 'Balasan berhasil dikirim.',
        reply,
        report: updatedReport,
      });
    }

    // Branch B: Create a new citizen bug report
    const title = String(body?.title || '').trim();
    const description = String(body?.description || '').trim();
    if (title.length < 5 || title.length > 140) {
      return jsonResponse({ success: false, message: 'Judul laporan wajib 5–140 karakter.' }, 400);
    }
    if (description.length < 10 || description.length > 3000) {
      return jsonResponse({ success: false, message: 'Deskripsi kronologi wajib 10–3000 karakter.' }, 400);
    }

    const evidenceUrl = sanitizeEvidenceUrl(body?.evidence_url);
    if (evidenceUrl === null) {
      return jsonResponse({ success: false, message: 'Link bukti harus berupa URL http:// atau https:// yang valid.' }, 400);
    }

    let regProfile = null;
    try {
      regProfile = await getRegisteredUserById(env.DB, payload.discordId);
    } catch {}

    const ucpName = String(body?.ucp_name || regProfile?.ucp_name || '').trim().slice(0, 40);
    const characterName = String(body?.character_name || body?.ic_name || regProfile?.ic_name || '').trim().slice(0, 60);

    const report = await createBugReport(env.DB, {
      user_discord_id: payload.discordId,
      user_discord_name: payload.username,
      ucp_name: ucpName,
      character_name: characterName,
      category: body?.category,
      priority: body?.priority || 'Normal',
      title,
      description,
      evidence_url: evidenceUrl,
    });

    try {
      const siteData = (await getSiteDataFromDb(env.DB, { includeAdminData: false }).catch(() => null)) || getDefaultSiteData();
      if (siteData?.globalSettings?.webhookBugReport) {
        await sendBugReportWebhook(env, report, siteData.globalSettings);
      }
    } catch {}

    return jsonResponse({
      success: true,
      message: `Laporan ${report.ticket_code} berhasil dibuat dan masuk antrean Staff.`,
      report,
    }, 201);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memproses permintaan tiket.' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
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

  const reportId = Number(body?.id || body?.report_id);
  if (!Number.isFinite(reportId) || reportId <= 0) {
    return jsonResponse({ success: false, message: 'ID tiket laporan tidak valid.' }, 400);
  }

  const isClaimAction = body?.action === 'claim';

  try {
    let nextStatus = body?.status;
    if (isClaimAction && !nextStatus) {
      const current = await getBugReportByIdOrCode(env.DB, reportId);
      if (current?.status === 'OPEN') {
        nextStatus = 'IN_PROGRESS';
      }
    }

    const updated = await updateBugReportStatus(env.DB, reportId, {
      status: nextStatus,
      priority: body?.priority,
      handledByDiscordId: auth.payload.discordId,
      handledByName: auth.payload.username,
      handledByRole: auth.staffProfile.staffRole,
      handledByAvatar: auth.payload.avatarUrl || auth.staffProfile.staffAvatar || '',
      handledByIsFounder: auth.staffProfile.isFounder,
      forceClaim: isClaimAction,
    });

    const replyMessage = String(body?.replyMessage || body?.note || '').trim();
    const attachmentUrl = sanitizeEvidenceUrl(body?.attachment_url);
    if (attachmentUrl === null) {
      return jsonResponse({ success: false, message: 'Lampiran gambar balasan tidak valid.' }, 400);
    }
    if (replyMessage) {
      await addBugReportReply(env.DB, {
        reportId: updated.id,
        senderDiscordId: auth.payload.discordId,
        senderName: auth.payload.username,
        senderRole: auth.staffProfile.staffRole,
        senderAvatar: auth.payload.avatarUrl || auth.staffProfile.staffAvatar || '',
        isStaff: true,
        isFounder: auth.staffProfile.isFounder,
        message: replyMessage,
        attachmentUrl: attachmentUrl || '',
      });
    }

    const freshReport = await getBugReportByIdOrCode(env.DB, updated.id);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload.discordId,
      actorName: auth.payload.username,
      actorRole: auth.staffProfile.staffRole,
      actionType: isClaimAction ? 'BUG_REPORT_CLAIM' : 'BUG_REPORT_UPDATE',
      target: freshReport.ticket_code,
      summary: isClaimAction
        ? `Mengambil / menangani kasus ${freshReport.ticket_code} (${freshReport.status})`
        : `Update tiket ${freshReport.ticket_code} → status ${freshReport.status}${replyMessage ? ' (+ balasan)' : ''}`,
      source: 'manual',
    });
    return jsonResponse({
      success: true,
      message: isClaimAction
        ? `Anda sekarang menangani tiket ${freshReport.ticket_code}.`
        : `Tiket ${freshReport.ticket_code} diperbarui menjadi ${freshReport.status}.`,
      report: freshReport,
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memperbarui status tiket.' }, 400);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body = {};
  try {
    body = await request.json();
  } catch {}

  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return jsonResponse({ success: false, message: auth.message }, auth.status);
  }
  if (!env.DB) {
    return jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500);
  }

  const url = new URL(request.url);
  const reportId = Number(url.searchParams.get('id') || body?.id);
  if (!Number.isFinite(reportId) || reportId <= 0) {
    return jsonResponse({ success: false, message: 'ID tiket laporan tidak valid.' }, 400);
  }

  try {
    await deleteBugReport(env.DB, reportId);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: auth.payload?.role || 'Admin',
      actionType: 'BUG_REPORT_DELETE',
      target: `report:#${reportId}`,
      summary: `Hapus tiket laporan bug #${reportId}`,
      source: 'manual',
    });
    return jsonResponse({ success: true, message: 'Tiket laporan berhasil dihapus.' });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus tiket.' }, 404);
  }
}
