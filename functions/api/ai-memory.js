/**
 * LogHorizon City — Cloudflare Pages Function: /api/ai-memory
 * Mengelola Memori & Pengetahuan AI (ai_knowledge_base) dan Feedback (ai_chat_logs).
 */

import { isAllowedOriginRequest, jsonResponse, verifyAdminRequestSession } from '../_auth.js';
import {
  deleteKnowledgeById,
  listAllKnowledge,
  recordChatFeedback,
  saveKnowledgeEntry,
} from '../_ai-memory.js';

export async function onRequestGet({ request, env }) {
  try {
    const auth = await verifyAdminRequestSession(request, env);
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }

    if (!env.DB) {
      return jsonResponse({ success: true, knowledge: [], logs: [], warning: 'D1 DB belum aktif.' });
    }

    const knowledge = await listAllKnowledge(env.DB, 100);
    let logs = [];
    try {
      const { results } = await env.DB
        .prepare(
          `SELECT id, role_type, user_id, prompt, response, provider_used, was_helpful, created_at
           FROM ai_chat_logs
           ORDER BY id DESC
           LIMIT 30`
        )
        .all();
      logs = Array.isArray(results) ? results : [];
    } catch {
      logs = [];
    }

    return jsonResponse({ success: true, knowledge, logs });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal memuat memori AI.' }, 500);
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
    // Feedback (👍 / 👎) bisa dikirim oleh user publik maupun admin
    if (body && body.action === 'feedback') {
      if (!env.DB) {
        return jsonResponse({ success: true, recorded: false });
      }
      const logId = Number(body.logId);
      const helpful = Boolean(body.helpful);
      if (!Number.isFinite(logId) || logId <= 0) {
        return jsonResponse({ success: false, message: 'logId tidak valid.' }, 400);
      }
      await recordChatFeedback(env.DB, { logId, helpful });
      return jsonResponse({ success: true, recorded: true, helpful });
    }

    // Tambah pengetahuan manual ke ai_knowledge_base (khusus Admin)
    const auth = await verifyAdminRequestSession(request, env, { body });
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }

    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
    }

    const topic = String(body?.topic || '').trim();
    const content = String(body?.content || '').trim();
    const category = String(body?.category || 'general').trim();

    if (!topic || !content) {
      return jsonResponse({ success: false, message: 'Topik dan isi pengetahuan wajib diisi.' }, 400);
    }

    const id = await saveKnowledgeEntry(env.DB, {
      category,
      topic,
      content,
      source: 'admin_manual',
    });

    const knowledge = await listAllKnowledge(env.DB, 100);
    return jsonResponse({ success: true, id, knowledge, message: 'Pengetahuan berhasil disimpan ke memori AI.' });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menyimpan memori AI.' }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isAllowedOriginRequest(request)) {
    return jsonResponse({ success: false, message: 'Origin request tidak diizinkan.' }, 403);
  }

  try {
    const auth = await verifyAdminRequestSession(request, env);
    if (!auth.ok) {
      return jsonResponse({ success: false, message: auth.message }, auth.status);
    }

    if (!env.DB) {
      return jsonResponse({ success: false, message: 'Binding Database D1 (DB) belum aktif.' }, 500);
    }

    const url = new URL(request.url);
    const id = Number(url.searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) {
      return jsonResponse({ success: false, message: 'Parameter id wajib diisi.' }, 400);
    }

    await deleteKnowledgeById(env.DB, id);
    const knowledge = await listAllKnowledge(env.DB, 100);
    return jsonResponse({ success: true, knowledge, message: 'Memori AI dihapus.' });
  } catch (err) {
    return jsonResponse({ success: false, message: err?.message || 'Gagal menghapus memori AI.' }, 500);
  }
}
