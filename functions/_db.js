/**
 * LogHorizon City — Cloudflare D1 SQL Database Helper
 * Auto-initializes tables one-by-one and seeds initial data from data/site-data.json if empty.
 */

import defaultSiteData from '../data/site-data.json' with { type: 'json' };

export function getDefaultSiteData() {
  return JSON.parse(JSON.stringify(defaultSiteData || {}));
}

export async function ensureTables(db) {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS site_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')))"
    )
    .run();

  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS discord_users (id TEXT PRIMARY KEY, username TEXT NOT NULL, avatar TEXT, role TEXT DEFAULT 'member', last_login TEXT DEFAULT (datetime('now')))"
    )
    .run();
}

export async function ensureSchemaAndSeed(db) {
  await ensureTables(db);

  const existing = await db
    .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
    .bind('site_data')
    .first();

  if (existing && existing.value) {
    return { value: existing.value, updatedAt: existing.updated_at || new Date().toISOString() };
  }

  const seedData = getDefaultSiteData();
  if (!seedData || typeof seedData !== 'object') {
    return null;
  }

  const nowIso = new Date().toISOString();
  const initialUsers = Array.isArray(seedData.discordUsers) ? seedData.discordUsers : [];
  const configPayload = { ...seedData };
  delete configPayload.discordUsers;
  delete configPayload._updatedAt;

  const serialized = JSON.stringify(configPayload);
  await db
    .prepare(
      `INSERT INTO site_config (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO NOTHING`
    )
    .bind('site_data', serialized, nowIso)
    .run();

  for (const u of initialUsers) {
    if (!u || !u.id) continue;
    await db
      .prepare(
        `INSERT INTO discord_users (id, username, avatar, role, last_login)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .bind(
        String(u.id),
        String(u.username || 'User'),
        String(u.avatar || ''),
        u.role === 'admin' ? 'admin' : 'member',
        String(u.lastLogin || nowIso)
      )
      .run();
  }

  return { value: serialized, updatedAt: nowIso };
}

export async function getSiteDataFromDb(db) {
  try {
    const row = await ensureSchemaAndSeed(db);
    if (!row || !row.value) {
      return null;
    }

    const parsed = JSON.parse(row.value);
    const { results } = await db
      .prepare(
        `SELECT id, username, avatar, role, last_login AS lastLogin
         FROM discord_users
         ORDER BY last_login DESC`
      )
      .all();

    parsed.discordUsers = Array.isArray(results) ? results : [];
    parsed._updatedAt = row.updatedAt;
    return parsed;
  } catch (err) {
    console.error('[D1 getSiteDataFromDb Error]:', err);
    throw err;
  }
}

export async function saveSiteDataToDb(db, siteData) {
  await ensureTables(db);

  const nowIso = new Date().toISOString();
  const users = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
  const configPayload = { ...siteData };
  delete configPayload.discordUsers;
  delete configPayload._updatedAt;

  await db
    .prepare(
      `INSERT OR REPLACE INTO site_config (key, value, updated_at)
       VALUES (?, ?, ?)`
    )
    .bind('site_data', JSON.stringify(configPayload), nowIso)
    .run();

  await db.prepare('DELETE FROM discord_users').run();

  for (const u of users) {
    if (!u || !u.id) continue;
    await db
      .prepare(
        `INSERT INTO discord_users (id, username, avatar, role, last_login)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(
        String(u.id),
        String(u.username || 'User'),
        String(u.avatar || ''),
        u.role === 'admin' ? 'admin' : 'member',
        String(u.lastLogin || nowIso)
      )
      .run();
  }

  return nowIso;
}

export async function upsertDiscordUser(db, { id, username, avatar, role, forceAdmin = false }) {
  await ensureTables(db);

  const nowIso = new Date().toISOString();
  const existing = await db
    .prepare('SELECT role FROM discord_users WHERE id = ? LIMIT 1')
    .bind(String(id))
    .first();

  const resolvedRole =
    forceAdmin || (existing && existing.role === 'admin') || role === 'admin'
      ? 'admin'
      : 'member';

  await db
    .prepare(
      `INSERT INTO discord_users (id, username, avatar, role, last_login)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         avatar = excluded.avatar,
         role = ?,
         last_login = excluded.last_login`
    )
    .bind(
      String(id),
      String(username || 'User'),
      String(avatar || ''),
      resolvedRole,
      nowIso,
      resolvedRole
    )
    .run();

  return resolvedRole;
}
