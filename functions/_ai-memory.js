/**
 * LogHorizon City — AI Memory & Self-Learning Knowledge Base (Cloudflare D1)
 * Mengelola ai_knowledge_base & ai_chat_logs untuk pembelajaran berkelanjutan.
 */

import { ensureTables } from './_db.js';

export async function saveKnowledgeEntry(db, { category = 'general', topic, content, source = 'admin' }) {
  if (!db || !topic || !content) return null;
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const cleanTopic = String(topic).trim().slice(0, 140);
  const cleanContent = String(content).trim().slice(0, 1500);
  const cleanCat = String(category || 'general').trim().slice(0, 50);

  const existing = await db
    .prepare('SELECT id FROM ai_knowledge_base WHERE LOWER(topic) = LOWER(?) AND category = ? LIMIT 1')
    .bind(cleanTopic, cleanCat)
    .first();

  if (existing && existing.id) {
    await db
      .prepare('UPDATE ai_knowledge_base SET content = ?, source = ?, updated_at = ? WHERE id = ?')
      .bind(cleanContent, String(source || 'admin'), nowIso, existing.id)
      .run();
    return Number(existing.id);
  }

  const res = await db
    .prepare(
      `INSERT INTO ai_knowledge_base (category, topic, content, source, usage_count, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    )
    .bind(cleanCat, cleanTopic, cleanContent, String(source || 'admin'), nowIso)
    .run();

  return res?.meta?.last_row_id ? Number(res.meta.last_row_id) : null;
}

export async function getRelevantKnowledge(db, queryText = '', limit = 8) {
  if (!db) return [];
  try {
    await ensureTables(db);
    const { results } = await db
      .prepare(
        `SELECT id, category, topic, content, source, usage_count, updated_at
         FROM ai_knowledge_base
         ORDER BY usage_count DESC, updated_at DESC
         LIMIT 40`
      )
      .all();

    const rows = Array.isArray(results) ? results : [];
    const tokens = String(queryText || '')
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length >= 3);

    if (tokens.length === 0) {
      return rows.slice(0, limit);
    }

    const scored = rows.map((r) => {
      const hay = `${r.category} ${r.topic} ${r.content}`.toLowerCase();
      let score = Number(r.usage_count || 0) * 0.2;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 3;
      }
      return { row: r, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.row);
  } catch {
    return [];
  }
}

export async function listAllKnowledge(db, limit = 100) {
  if (!db) return [];
  await ensureTables(db);
  const { results } = await db
    .prepare(
      `SELECT id, category, topic, content, source, usage_count, updated_at
       FROM ai_knowledge_base
       ORDER BY updated_at DESC, id DESC
       LIMIT ?`
    )
    .bind(limit)
    .all();
  return Array.isArray(results) ? results : [];
}

export async function deleteKnowledgeById(db, id) {
  if (!db || !Number.isFinite(Number(id))) return false;
  await ensureTables(db);
  await db.prepare('DELETE FROM ai_knowledge_base WHERE id = ?').bind(Number(id)).run();
  return true;
}

export async function logAiChat(db, { roleType = 'public', userId = 'anonymous', prompt, response, providerUsed = '' }) {
  if (!db || !prompt || !response) return null;
  try {
    await ensureTables(db);
    const nowIso = new Date().toISOString();
    const res = await db
      .prepare(
        `INSERT INTO ai_chat_logs (role_type, user_id, prompt, response, provider_used, was_helpful, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`
      )
      .bind(
        roleType === 'admin' ? 'admin' : 'public',
        String(userId || 'anonymous').slice(0, 80),
        String(prompt).slice(0, 1200),
        String(response).slice(0, 3000),
        String(providerUsed || '').slice(0, 100),
        nowIso
      )
      .run();

    return res?.meta?.last_row_id ? Number(res.meta.last_row_id) : null;
  } catch {
    return null;
  }
}

export async function getRecentChatLogs(db, { roleType = 'public', userId = 'anonymous', limit = 5 }) {
  if (!db) return [];
  try {
    await ensureTables(db);
    const { results } = await db
      .prepare(
        `SELECT id, prompt, response, provider_used, was_helpful, created_at
         FROM ai_chat_logs
         WHERE role_type = ? AND user_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .bind(roleType === 'admin' ? 'admin' : 'public', String(userId || 'anonymous').slice(0, 80), limit)
      .all();

    return Array.isArray(results) ? results.reverse() : [];
  } catch {
    return [];
  }
}

export async function recordChatFeedback(db, { logId, helpful }) {
  if (!db || !Number.isFinite(Number(logId))) return false;
  await ensureTables(db);
  const id = Number(logId);
  const val = helpful ? 1 : 0;

  await db.prepare('UPDATE ai_chat_logs SET was_helpful = ? WHERE id = ?').bind(val, id).run();

  if (helpful) {
    const row = await db
      .prepare('SELECT prompt, response, role_type FROM ai_chat_logs WHERE id = ? LIMIT 1')
      .bind(id)
      .first();

    if (row && row.role_type === 'public' && row.prompt && row.response) {
      await saveKnowledgeEntry(db, {
        category: 'verified_qa',
        topic: String(row.prompt).slice(0, 100),
        content: `Pertanyaan: ${row.prompt}\nJawaban Terbaik: ${row.response}`,
        source: 'user_feedback',
      });
    }
  }

  return true;
}
