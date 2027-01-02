-- 祈禱會出席人數資料表（教牧獨立報數 + 管理員統一統計）
CREATE TABLE IF NOT EXISTS prayer_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_key TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  week INTEGER NOT NULL,
  count INTEGER,
  status TEXT NOT NULL DEFAULT 'normal',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'web',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(session_key, year, month, week)
);

CREATE INDEX IF NOT EXISTS idx_prayer_ym
  ON prayer_records(year, month);
