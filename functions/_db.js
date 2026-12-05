/**
 * LogHorizon City — Cloudflare D1 SQL Database Helper
 * Auto-initializes tables one-by-one and seeds initial data from data/site-data.json if empty.
 */

import defaultSiteData from '../data/site-data.json';

export function getDefaultSiteData() {
  return JSON.parse(JSON.stringify(defaultSiteData || {}));
}

export function isUnlimitedVehicleSlot(vehicle) {
  const maxSlot = vehicle?.maxSlot ?? vehicle?.maxSlots;
  return Boolean(vehicle?.isUnlimited) || maxSlot === null || maxSlot === undefined || maxSlot === '' || Number(maxSlot) <= 0;
}

export function getOfficialVehiclePrice(category, maxSlot, isUnlimited = false) {
  const unlimited = Boolean(isUnlimited) || maxSlot === null || maxSlot === undefined || maxSlot === '' || Number(maxSlot) <= 0;
  if (unlimited) return 30000;
  const prices = {
    'Super Car': { 1: 150000, 2: 125000, 3: 100000 },
    'Air Vehicle': { 1: 150000, 2: 125000, 3: 100000 },
    Boats: { 2: 115000, 3: 85000 },
    'SUV & Offroad': { 2: 105000, 3: 85000, 4: 60000 },
    'Kendaraan Darat': { 2: 105000, 3: 80000, 4: 70000, 5: 55000 },
  };
  return prices[category]?.[Number(maxSlot)] ?? null;
}

function reconcileOfficialVehicles(vehicles) {
  const officialVehicles = getDefaultSiteData().vehicles || [];
  const officialById = new Map(officialVehicles.map((vehicle) => [String(vehicle.id || '').toLowerCase(), vehicle]));
  const seenIds = new Set();
  const reconciled = (Array.isArray(vehicles) ? vehicles : []).map((vehicle) => {
    const official = officialById.get(String(vehicle.id || '').toLowerCase());
    if (!official) return vehicle;
    seenIds.add(String(official.id).toLowerCase());
    const sold = Math.max(0, Math.round(Number(vehicle.sold) || 0));
    return {
      ...vehicle,
      ...official,
      sold: isUnlimitedVehicleSlot(official) ? sold : Math.min(sold, Number(official.maxSlot)),
    };
  });
  for (const official of officialVehicles) {
    if (!seenIds.has(String(official.id).toLowerCase())) reconciled.push({ ...official });
  }
  return reconciled;
}

function buildVehicleCatalogKnowledge(vehicles) {
  return `Katalog Donasi Kendaraan Eksklusif LogHorizon City — harga resmi berdasarkan kategori dan jumlah slot. Semua kendaraan Unlimited Slot berharga Rp30.000. Kendaraan Limited menampilkan kuota terjual/total, dan penuh jika kuota habis.\n${vehicles
    .map((vehicle) => {
      const slots = isUnlimitedVehicleSlot(vehicle) ? 'Unlimited Slot' : `${vehicle.maxSlot} Slot`;
      return `- ${vehicle.name} (ID ${vehicle.modelId}), ${vehicle.category}, ${slots}: Rp${Number(vehicle.price).toLocaleString('id-ID')}; ${vehicle.specs}.`;
    })
    .join('\n')}`;
}

async function syncOfficialVehicleCatalog(db, siteData, updatedAt) {
  const migration = await db
    .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
    .bind('vehicle_catalog_v1')
    .first();
  let vehicles = Array.isArray(siteData.vehicles) ? siteData.vehicles : [];
  if (migration?.value !== '1') {
    vehicles = reconcileOfficialVehicles(vehicles);
    siteData.vehicles = vehicles;
    const configPayload = { ...siteData };
    delete configPayload.discordUsers;
    delete configPayload.topSpenders;
    delete configPayload._updatedAt;
    await db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('site_data', JSON.stringify(configPayload), updatedAt)
      .run();
    await db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('vehicle_catalog_v1', '1', updatedAt)
      .run();
  }

  const topic = 'Katalog Donasi Kendaraan Resmi';
  const content = buildVehicleCatalogKnowledge(getDefaultSiteData().vehicles || []);
  const existingKnowledge = await db
    .prepare('SELECT id, content FROM ai_knowledge_base WHERE topic = ? LIMIT 1')
    .bind(topic)
    .first();
  if (!existingKnowledge) {
    await db
      .prepare('INSERT INTO ai_knowledge_base (category, topic, content, source) VALUES (?, ?, ?, ?)')
      .bind('vehicles', topic, content, 'system')
      .run();
  } else if (existingKnowledge.content !== content) {
    await db
      .prepare("UPDATE ai_knowledge_base SET content = ?, source = 'system', updated_at = ? WHERE id = ?")
      .bind(content, updatedAt, existingKnowledge.id)
      .run();
  }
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

  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS top_spenders (id INTEGER PRIMARY KEY AUTOINCREMENT, nama_ic TEXT NOT NULL, discord_username TEXT DEFAULT '', total_donasi INTEGER NOT NULL DEFAULT 0, badge_title TEXT DEFAULT 'Royal Donatur', periode TEXT NOT NULL DEFAULT 'monthly', is_anonymous INTEGER NOT NULL DEFAULT 0, avatar TEXT DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))"
    )
    .run();

  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS ai_knowledge_base (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT DEFAULT 'general', topic TEXT NOT NULL, content TEXT NOT NULL, source TEXT DEFAULT 'admin', usage_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT DEFAULT (datetime('now')))"
    )
    .run();

  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS ai_chat_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, role_type TEXT NOT NULL DEFAULT 'public', user_id TEXT DEFAULT 'anonymous', prompt TEXT NOT NULL, response TEXT NOT NULL, provider_used TEXT DEFAULT '', was_helpful INTEGER DEFAULT NULL, created_at TEXT DEFAULT (datetime('now')))"
    )
    .run();
}

export function normalizeTopSpender(item = {}) {
  const periode = item.periode === 'all_time' ? 'all_time' : 'monthly';
  const total = Math.max(0, Math.round(Number(item.total_donasi ?? item.totalDonasi ?? 0) || 0));
  return {
    ...(item.id !== undefined && item.id !== null && Number.isFinite(Number(item.id)) ? { id: Number(item.id) } : {}),
    nama_ic: String(item.nama_ic ?? item.namaIc ?? 'Warga_Kota').trim() || 'Warga_Kota',
    discord_username: String(item.discord_username ?? item.discordUsername ?? '').trim(),
    total_donasi: total,
    badge_title: String(item.badge_title ?? item.badgeTitle ?? 'Royal Donatur').trim() || 'Royal Donatur',
    periode,
    is_anonymous: Boolean(item.is_anonymous ?? item.isAnonymous),
    avatar: String(item.avatar || '').trim(),
    sort_order: Number.isFinite(Number(item.sort_order ?? item.sortOrder)) ? Number(item.sort_order ?? item.sortOrder) : 0,
  };
}

export async function ensureTopSpendersSeeded(db) {
  await ensureTables(db);
  const flag = await db
    .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
    .bind('top_spenders_seeded')
    .first();
  if (flag && flag.value === '1') return;

  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM top_spenders').first();
  const count = Number(countRow?.cnt || 0);
  if (count === 0) {
    const seedData = getDefaultSiteData();
    const initialSpenders = Array.isArray(seedData?.topSpenders) ? seedData.topSpenders : [];
    const nowIso = new Date().toISOString();
    for (const raw of initialSpenders) {
      const s = normalizeTopSpender(raw);
      await db
        .prepare(
          `INSERT INTO top_spenders (nama_ic, discord_username, total_donasi, badge_title, periode, is_anonymous, avatar, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          s.nama_ic,
          s.discord_username,
          s.total_donasi,
          s.badge_title,
          s.periode,
          s.is_anonymous ? 1 : 0,
          s.avatar,
          s.sort_order,
          nowIso,
          nowIso
        )
        .run();
    }
  }

  await db
    .prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)")
    .bind('top_spenders_seeded', new Date().toISOString())
    .run();
}

export async function getTopSpendersFromDb(db, periode = null) {
  await ensureTopSpendersSeeded(db);
  const query =
    periode === 'monthly' || periode === 'all_time'
      ? db
          .prepare(
            `SELECT id, nama_ic, discord_username, total_donasi, badge_title, periode, is_anonymous, avatar, sort_order, created_at, updated_at
             FROM top_spenders
             WHERE periode = ?
             ORDER BY total_donasi DESC, sort_order ASC, id ASC`
          )
          .bind(periode)
      : db.prepare(
          `SELECT id, nama_ic, discord_username, total_donasi, badge_title, periode, is_anonymous, avatar, sort_order, created_at, updated_at
           FROM top_spenders
           ORDER BY total_donasi DESC, sort_order ASC, id ASC`
        );

  const { results } = await query.all();
  return (Array.isArray(results) ? results : []).map((row) => ({
    ...normalizeTopSpender(row),
    created_at: row.created_at || '',
    updated_at: row.updated_at || '',
  }));
}

export async function saveTopSpendersToDb(db, spenders = []) {
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  await db.prepare('DELETE FROM top_spenders').run();

  for (const raw of Array.isArray(spenders) ? spenders : []) {
    if (!raw || typeof raw !== 'object') continue;
    const s = normalizeTopSpender(raw);
    await db
      .prepare(
        `INSERT INTO top_spenders (nama_ic, discord_username, total_donasi, badge_title, periode, is_anonymous, avatar, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        s.nama_ic,
        s.discord_username,
        s.total_donasi,
        s.badge_title,
        s.periode,
        s.is_anonymous ? 1 : 0,
        s.avatar,
        s.sort_order,
        nowIso,
        nowIso
      )
      .run();
  }

  await db
    .prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)")
    .bind('top_spenders_seeded', nowIso)
    .run();
}

export async function ensureSchemaAndSeed(db) {
  await ensureTables(db);

  const existing = await db
    .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
    .bind('site_data')
    .first();

  if (existing && existing.value) {
    const updatedAt = existing.updated_at || new Date().toISOString();
    const parsed = JSON.parse(existing.value);
    await syncOfficialVehicleCatalog(db, parsed, updatedAt);
    return { value: JSON.stringify(parsed), updatedAt };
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

  const parsedConfig = { ...configPayload };
  await syncOfficialVehicleCatalog(db, parsedConfig, nowIso);
  return { value: JSON.stringify(parsedConfig), updatedAt: nowIso };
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
    parsed.topSpenders = await getTopSpendersFromDb(db);
    parsed._updatedAt = row.updatedAt;
    return parsed;
  } catch (err) {
    console.error('[D1 getSiteDataFromDb Error]:', err);
    throw err;
  }
}

export async function saveSiteDataToDb(db, siteData) {
  await ensureSchemaAndSeed(db);

  const nowIso = new Date().toISOString();
  const users = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
  const hasTopSpenders = Array.isArray(siteData.topSpenders);
  const configPayload = { ...siteData };
  delete configPayload.discordUsers;
  delete configPayload.topSpenders;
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

  if (hasTopSpenders) {
    await saveTopSpendersToDb(db, siteData.topSpenders);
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
