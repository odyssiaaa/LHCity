-- LogHorizon City — Cloudflare D1 SQL Schema
-- Binding name: DB

CREATE TABLE IF NOT EXISTS site_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS discord_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  last_login TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
  model_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  price INTEGER NOT NULL,
  sold INTEGER NOT NULL DEFAULT 0,
  max_slot INTEGER NOT NULL,
  image TEXT NOT NULL,
  sort_order INTEGER NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS verification_settings (
  guild_id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  message_id TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS server_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Server & Gameplay',
  highlights TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bug_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_code TEXT NOT NULL UNIQUE,
  user_discord_id TEXT NOT NULL,
  user_discord_name TEXT NOT NULL DEFAULT '',
  ucp_name TEXT DEFAULT '',
  character_name TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Bug In-Game / Server',
  priority TEXT NOT NULL DEFAULT 'Normal',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN',
  handled_by_name TEXT DEFAULT '',
  handled_by_role TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS report_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL,
  sender_discord_id TEXT NOT NULL DEFAULT '',
  sender_name TEXT NOT NULL DEFAULT '',
  sender_role TEXT NOT NULL DEFAULT 'Warga',
  is_staff INTEGER NOT NULL DEFAULT 0,
  is_founder INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
