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
  image_url TEXT NOT NULL DEFAULT '',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bug_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_code TEXT NOT NULL UNIQUE,
  user_discord_id TEXT NOT NULL,
  discord_id TEXT DEFAULT '',
  user_discord_name TEXT NOT NULL DEFAULT '',
  username TEXT DEFAULT '',
  ucp_name TEXT DEFAULT '',
  character_name TEXT DEFAULT '',
  ic_name TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Bug In-Game / Server',
  priority TEXT NOT NULL DEFAULT 'Normal',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN',
  handled_by_discord_id TEXT DEFAULT '',
  handled_by_name TEXT DEFAULT '',
  handled_by TEXT DEFAULT '',
  handled_by_role TEXT DEFAULT '',
  handled_by_avatar TEXT DEFAULT '',
  handled_by_is_founder INTEGER NOT NULL DEFAULT 0,
  replies_json TEXT NOT NULL DEFAULT '[]',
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
  attachment_url TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS top_spenders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_ic TEXT NOT NULL,
  discord_id TEXT DEFAULT '',
  discord_username TEXT DEFAULT '',
  total_donasi INTEGER NOT NULL DEFAULT 0,
  badge_title TEXT DEFAULT '🥉 Bronze Citizen',
  periode TEXT NOT NULL DEFAULT 'monthly',
  month_key TEXT DEFAULT '',
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  avatar TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS registered_users (
  discord_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  global_name TEXT DEFAULT '',
  avatar TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  custom_avatar_url TEXT DEFAULT '',
  banner_preset TEXT DEFAULT 'obsidian',
  avatar_frame TEXT DEFAULT 'default',
  ucp_name TEXT DEFAULT '',
  ic_name TEXT DEFAULT '',
  faction_name TEXT DEFAULT '',
  platform TEXT DEFAULT 'PC',
  device TEXT DEFAULT 'PC',
  bio TEXT DEFAULT '',
  is_anonymous_spender INTEGER NOT NULL DEFAULT 0,
  is_anonymous_sultan INTEGER NOT NULL DEFAULT 0,
  show_online_status INTEGER NOT NULL DEFAULT 1,
  notify_popup INTEGER NOT NULL DEFAULT 1,
  notify_sound INTEGER NOT NULL DEFAULT 1,
  compact_mobile_ui INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL DEFAULT 1,
  role TEXT NOT NULL DEFAULT 'user',
  can_access_admin_panel INTEGER NOT NULL DEFAULT 0,
  is_lhnews INTEGER NOT NULL DEFAULT 0,
  permission_managed INTEGER NOT NULL DEFAULT 0,
  session_token TEXT DEFAULT '',
  session_expires_at TEXT DEFAULT '',
  total_donated INTEGER NOT NULL DEFAULT 0,
  total_donation_month INTEGER NOT NULL DEFAULT 0,
  total_donation_all INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  last_login_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_sessions (
  session_id TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  user_agent TEXT DEFAULT '',
  device_label TEXT DEFAULT '',
  browser_label TEXT DEFAULT '',
  ip_hint TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  last_active_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS donation_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_code TEXT DEFAULT '',
  discord_id TEXT NOT NULL,
  discord_username TEXT DEFAULT '',
  ucp_name TEXT NOT NULL,
  ic_name TEXT NOT NULL,
  item_type TEXT DEFAULT 'vehicle',
  item_id TEXT DEFAULT '',
  item_name TEXT DEFAULT '',
  vehicle_id TEXT DEFAULT '',
  vehicle_name TEXT NOT NULL,
  model_id INTEGER DEFAULT 0,
  base_price INTEGER NOT NULL DEFAULT 0,
  final_price INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0,
  promo_code TEXT DEFAULT '',
  voucher_code TEXT NOT NULL DEFAULT '',
  streamer_name TEXT DEFAULT '',
  discount_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS donation_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT DEFAULT '',
  username TEXT DEFAULT '',
  ic_name TEXT NOT NULL,
  item_name TEXT NOT NULL DEFAULT 'Donasi Paket / Custom',
  amount INTEGER NOT NULL DEFAULT 0,
  month_key TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS finance_transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'expense',
  category TEXT NOT NULL DEFAULT 'Operasional Lainnya',
  title TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  description TEXT DEFAULT '',
  proof_image TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  submitted_by_id TEXT DEFAULT '',
  submitted_by_name TEXT DEFAULT '',
  approved_by_id TEXT DEFAULT '',
  approved_by_name TEXT DEFAULT '',
  month_key TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  approved_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ai_knowledge_base (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT DEFAULT 'general',
  topic TEXT NOT NULL,
  content TEXT NOT NULL,
  source TEXT DEFAULT 'admin',
  usage_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_chat_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_type TEXT NOT NULL DEFAULT 'public',
  user_id TEXT DEFAULT 'anonymous',
  prompt TEXT NOT NULL,
  response TEXT NOT NULL,
  provider_used TEXT DEFAULT '',
  was_helpful INTEGER DEFAULT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS uploaded_images (
  id TEXT PRIMARY KEY,
  uploader_discord_id TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0,
  filename TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_discord_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT 'System',
  actor_role TEXT NOT NULL DEFAULT 'Admin',
  action_type TEXT NOT NULL,
  action TEXT DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  detail TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'promo',
  owner_name TEXT NOT NULL DEFAULT '',
  discount_percent INTEGER NOT NULL DEFAULT 0,
  discount_flat INTEGER NOT NULL DEFAULT 0,
  bonus_item TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0,
  total_revenue INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS promo_vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  promo_type TEXT NOT NULL DEFAULT 'promo',
  label TEXT NOT NULL DEFAULT '',
  streamer_name TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL DEFAULT 'percent',
  discount_value INTEGER NOT NULL DEFAULT 10,
  bonus_item TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0,
  total_revenue INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS city_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Event Komunitas',
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL DEFAULT '',
  location_ic TEXT NOT NULL DEFAULT '',
  reward TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  is_featured INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS city_news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  content TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Breaking News',
  cover_image TEXT DEFAULT '',
  author_discord_id TEXT DEFAULT '',
  author_ic_name TEXT DEFAULT '',
  author_role_title TEXT DEFAULT 'Jurnalis LHNews',
  is_breaking INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  views INTEGER NOT NULL DEFAULT 0,
  reactions TEXT NOT NULL DEFAULT '{"like":0,"shock":0,"laugh":0}',
  reactions_json TEXT NOT NULL DEFAULT '{"like":0,"shock":0,"laugh":0}',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS news_reactions_log (
  news_id INTEGER NOT NULL,
  user_key TEXT NOT NULL,
  reaction TEXT NOT NULL,
  reaction_type TEXT DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (news_id, user_key)
);

CREATE TABLE IF NOT EXISTS news_views_log (
  news_id INTEGER NOT NULL,
  viewer_key TEXT NOT NULL,
  viewed_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (news_id, viewer_key)
);
