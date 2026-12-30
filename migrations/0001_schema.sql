-- 大埔浸信會團契出席人數統計系統 D1 資料表結構
CREATE TABLE IF NOT EXISTS fellowships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  zone TEXT NOT NULL,
  zone_order INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  pastor TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fellowship_id INTEGER NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  week INTEGER NOT NULL,
  count INTEGER,
  status TEXT NOT NULL DEFAULT 'normal',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'web',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(fellowship_id, year, month, week),
  FOREIGN KEY (fellowship_id) REFERENCES fellowships(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_att_year_month
  ON attendance_records(year, month);

CREATE INDEX IF NOT EXISTS idx_att_fellowship_ymw
  ON attendance_records(fellowship_id, year, month, week);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO app_settings (key, value) VALUES
  ('admin_passcode_hash', '6b6ab17e0b8661f58daf704d5294113cbb4d78d17721774b7869fe74e73b6df5');
