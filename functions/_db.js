/**
 * LogHorizon City — Cloudflare D1 SQL Database Helper
 * Auto-initializes tables and seeds initial data from data/site-data.json if empty.
 */

export async function ensureTables(db) {
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS site_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS discord_users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        avatar TEXT,
        role TEXT NOT NULL DEFAULT 'member',
        last_login TEXT NOT NULL
      )`
    ),
  ]);
}

async function fetchStaticSeed(request, env) {
  try {
    const url = new URL(request.url);
    const seedUrl = `${url.origin}/data/site-data.json`;
    const res = env.ASSETS
      ? await env.ASSETS.fetch(new Request(seedUrl))
      : await fetch(seedUrl);
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // ignore seed fetch failure
  }
  return null;
}

export async function ensureSchemaAndSeed(db, request, env) {
  await ensureTables(db);

  const existing = await db
    .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
    .bind('site_data')
    .first();

  if (existing && existing.value) {
    return { value: existing.value, updatedAt: existing.updated_at || new Date().toISOString() };
  }

  const seedData = await fetchStaticSeed(request, env);
  if (!seedData || typeof seedData !== 'object') {
    return null;
  }

  const nowIso = new Date().toISOString();
  const initialUsers = Array.isArray(seedData.discordUsers) ? seedData.discordUsers : [];
  const configPayload = { ...seedData };
  delete configPayload.discordUsers;
  delete configPayload._updatedAt;

  const serialized = JSON.stringify(configPayload);
  const statements = [
    db
      .prepare(
        `INSERT INTO site_config (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO NOTHING`
      )
      .bind('site_data', serialized, nowIso),
  ];

  for (const u of initialUsers) {
    if (!u || !u.id) continue;
    statements.push(
      db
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
    );
  }

  await db.batch(statements);
  return { value: serialized, updatedAt: nowIso };
}

export async function getSiteDataFromDb(db, request, env) {
  const row = await ensureSchemaAndSeed(db, request, env);
  if (!row || !row.value) {
    return null;
  }

  let parsed = {};
  try {
    parsed = JSON.parse(row.value);
  } catch {
    return null;
  }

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
}

export async function saveSiteDataToDb(db, siteData) {
  await ensureTables(db);

  const nowIso = new Date().toISOString();
  const users = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
  const configPayload = { ...siteData };
  delete configPayload.discordUsers;
  delete configPayload._updatedAt;

  const statements = [
    db
      .prepare(
        `INSERT OR REPLACE INTO site_config (key, value, updated_at)
         VALUES (?, ?, ?)`
      )
      .bind('site_data', JSON.stringify(configPayload), nowIso),
    db.prepare('DELETE FROM discord_users'),
  ];

  for (const u of users) {
    if (!u || !u.id) continue;
    statements.push(
      db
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
    );
  }

  await db.batch(statements);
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
