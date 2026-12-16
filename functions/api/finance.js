/**
 * LogHorizon City — Cloudflare Pages Function: /api/finance
 * Buku Kas & Tracking Keuangan Operasional Server (Pemasukan & Pengeluaran).
 * RBAC ketat:
 * - Founder, Lead Developer, Developer: Approver (Auto-ACC, Approve/Reject, Delete, Export)
 * - Head Admin, Admin: Submitter (Hanya ajukan transaksi baru berstatus 'pending')
 * - Role lain & Publik: 403 Forbidden
 */

import {
  getUserFinancePermission,
  isAllowedOriginRequest,
  jsonResponse,
  verifyAdminRequestSession,
} from '../_auth.js';
import {
  createFinanceTransaction,
  deleteFinanceTransaction,
  FINANCE_CATEGORIES,
  getFinanceSummaryFromDb,
  getFinanceTransactionsFromDb,
  getJakartaMonthKey,
  recordAdminAuditLog,
  reviewFinanceTransaction,
} from '../_db.js';

function sanitizeProofImage(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    if (val.length > 600000) {
      throw new Error('Ukuran gambar bukti terlalu besar (maksimal ~400KB setelah kompresi).');
    }
    return val;
  }
  if (/^https:\/\/[^\s<>"']+$/i.test(val)) {
    return val.slice(0, 500);
  }
  throw new Error('Format bukti harus berupa foto upload (PNG/JPG/WEBP) atau link HTTPS valid.');
}

async function authorizeFinance(request, env, body = null) {
  const auth = await verifyAdminRequestSession(request, env, { body });
  if (!auth.ok) {
    return { ok: false, response: jsonResponse({ success: false, message: auth.message }, auth.status) };
  }
  if (!env.DB) {
    return { ok: false, response: jsonResponse({ success: false, message: 'Database D1 belum aktif.' }, 500) };
  }
  const perm = await getUserFinancePermission(auth.payload.discordId, env);
  if (!perm.canAccess) {
    return {
      ok: false,
      response: jsonResponse(
        {
          success: false,
          message: 'Akses ditolak. Fitur Keuangan Kas hanya untuk Founder, Lead Developer, Developer, Head Admin, dan Admin.',
        },
        403
      ),
    };
  }
  return { ok: true, auth, perm };
}

async function buildFinancePayload(db, monthParam, perm) {
  const currentMonthKey = getJakartaMonthKey();
  const effectiveMonth = monthParam === 'all' ? 'all' : /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonthKey;

  const [transactions, pendingQueue, summary] = await Promise.all([
    getFinanceTransactionsFromDb(db, { monthKey: effectiveMonth, limit: 400 }),
    getFinanceTransactionsFromDb(db, { status: 'pending', limit: 100 }),
    getFinanceSummaryFromDb(db, { monthKey: effectiveMonth }),
  ]);

  return {
    success: true,
    monthFilter: effectiveMonth,
    currentMonthKey,
    categories: FINANCE_CATEGORIES,
    transactions,
    pendingQueue,
    summary,
    permissions: {
      isFinanceApprover: Boolean(perm.isFinanceApprover),
      isFinanceSubmitter: Boolean(perm.isFinanceSubmitter),
      roleLabel: perm.roleLabel || '',
    },
  };
}

export async function onRequestGet({ request, env }) {
  try {
    const gate = await authorizeFinance(request, env);
    if (!gate.ok) return gate.response;

    const url = new URL(request.url);
    const monthParam = String(url.searchParams.get('month') || '').trim();
    const payload = await buildFinancePayload(env.DB, monthParam, gate.perm);
    return jsonResponse(payload);
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat data keuangan.' }, 500);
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

  const gate = await authorizeFinance(request, env, body);
  if (!gate.ok) return gate.response;

  const { auth, perm } = gate;
  const category = String(body?.category || 'Operasional Lainnya').trim();
  if (category === 'Saldo Awal Kas' && !perm.isFinanceApprover) {
    return jsonResponse(
      { success: false, message: 'Hanya Founder atau Developer yang dapat menginput Saldo Awal Kas.' },
      403
    );
  }

  let proofImage = '';
  try {
    proofImage = sanitizeProofImage(body?.proof_image || '');
  } catch (err) {
    return jsonResponse({ success: false, message: err.message }, 400);
  }

  const actorName = `${auth.payload.username || 'Staff'} (${perm.roleLabel || 'Admin'})`;
  const status = perm.isFinanceApprover ? 'approved' : 'pending';

  try {
    const created = await createFinanceTransaction(env.DB, {
      type: body?.type === 'income' ? 'income' : 'expense',
      category,
      title: body?.title,
      amount: body?.amount,
      description: body?.description || '',
      proof_image: proofImage,
      status,
      submitted_by_id: auth.payload.discordId,
      submitted_by_name: actorName,
      approved_by_id: status === 'approved' ? auth.payload.discordId : '',
      approved_by_name: status === 'approved' ? actorName : '',
      month_key: body?.month_key || getJakartaMonthKey(),
    });

    await recordAdminAuditLog(env.DB, {
      actorDiscordId: auth.payload?.discordId,
      actorName: auth.payload?.username,
      actorRole: perm.roleLabel || 'Admin',
      actionType: 'FINANCE_CREATE',
      target: `${body?.type === 'income' ? 'income' : 'expense'}:${category}`,
      summary: `${body?.type === 'income' ? '+' : '-'}Rp ${Math.round(Number(body?.amount) || 0).toLocaleString('id-ID')} (${body?.title || category}) — status ${status}`,
      source: 'manual',
    });

    const payload = await buildFinancePayload(env.DB, String(body?.monthFilter || ''), perm);
    return jsonResponse({
      ...payload,
      transaction: created,
      message:
        status === 'approved'
          ? 'Transaksi langsung tercatat ke Buku Kas (Auto-ACC).'
          : 'Pengajuan transaksi terkirim dan menunggu ACC Founder/Developer.',
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan transaksi.' }, 400);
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

  const gate = await authorizeFinance(request, env, body);
  if (!gate.ok) return gate.response;

  if (!gate.perm.isFinanceApprover) {
    return jsonResponse(
      { success: false, message: 'Akses ditolak. Hanya Founder, Lead Developer, atau Developer yang dapat ACC/Tolak transaksi.' },
      403
    );
  }

  const id = String(body?.id || '').trim();
  const action = body?.action === 'reject' ? 'reject' : 'approve';
  const reviewerName = `${gate.auth.payload.username || 'Approver'} (${gate.perm.roleLabel || 'Developer'})`;

  try {
    await reviewFinanceTransaction(env.DB, id, action, {
      discordId: gate.auth.payload.discordId,
      name: reviewerName,
    });
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: gate.auth.payload.discordId,
      actorName: gate.auth.payload.username,
      actorRole: gate.perm.roleLabel || 'Developer',
      actionType: action === 'reject' ? 'FINANCE_REJECT' : 'FINANCE_APPROVE',
      target: `tx:${id}`,
      summary: `${action === 'reject' ? 'Menolak' : 'Menyetujui (ACC)'} transaksi kas ${id}`,
      source: 'manual',
    });
    const payload = await buildFinancePayload(env.DB, String(body?.monthFilter || ''), gate.perm);
    return jsonResponse({
      ...payload,
      message: action === 'reject' ? 'Pengajuan transaksi ditolak.' : 'Transaksi disetujui (ACC) dan masuk ke saldo kas.',
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memproses persetujuan transaksi.' }, 400);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  let body = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  const gate = await authorizeFinance(request, env, body);
  if (!gate.ok) return gate.response;

  if (!gate.perm.isFinanceApprover) {
    return jsonResponse(
      { success: false, message: 'Akses ditolak. Hanya Founder atau Developer yang dapat menghapus transaksi kas.' },
      403
    );
  }

  const url = new URL(request.url);
  const id = String(body?.id || url.searchParams.get('id') || '').trim();
  const monthFilter = String(body?.monthFilter || url.searchParams.get('month') || '').trim();

  try {
    await deleteFinanceTransaction(env.DB, id);
    await recordAdminAuditLog(env.DB, {
      actorDiscordId: gate.auth.payload.discordId,
      actorName: gate.auth.payload.username,
      actorRole: gate.perm.roleLabel || 'Developer',
      actionType: 'FINANCE_DELETE',
      target: `tx:${id}`,
      summary: `Menghapus permanen transaksi kas ${id}`,
      source: 'manual',
    });
    const payload = await buildFinancePayload(env.DB, monthFilter, gate.perm);
    return jsonResponse({
      ...payload,
      message: 'Transaksi kas berhasil dihapus.',
    });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus transaksi.' }, 400);
  }
}
