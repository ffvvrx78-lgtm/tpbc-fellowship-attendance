// 產生祈禱會三年歷史資料（2024–2026）冪等 D1 SQL 檔，並同步驗證本地 SQLite 匯入筆數
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPrayerSeedRows } from '../data/historical-prayer.mjs';
import { getDb } from '../server/db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_SQL = path.resolve(__dirname, '..', 'migrations', '0004_seed_prayer_historical.sql');

function sqlStr(v) {
  return `'${String(v ?? '').replace(/'/g, "''")}'`;
}

const rows = buildPrayerSeedRows();
const lines = [
  '-- 2024–2026 年大埔浸信會祈禱會三年歷史出席人數冪等匯入 SQL',
  'CREATE TABLE IF NOT EXISTS prayer_records (',
  '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
  '  session_key TEXT NOT NULL,',
  '  year INTEGER NOT NULL,',
  '  month INTEGER NOT NULL,',
  '  week INTEGER NOT NULL,',
  '  count INTEGER,',
  "  status TEXT NOT NULL DEFAULT 'normal',",
  "  note TEXT NOT NULL DEFAULT '',",
  "  source TEXT NOT NULL DEFAULT 'web',",
  '  created_at TEXT DEFAULT CURRENT_TIMESTAMP,',
  '  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,',
  '  UNIQUE(session_key, year, month, week)',
  ');',
  'CREATE INDEX IF NOT EXISTS idx_prayer_ym ON prayer_records(year, month);',
  '',
];

const CHUNK = 40;
for (let i = 0; i < rows.length; i += CHUNK) {
  const slice = rows.slice(i, i + CHUNK);
  const vals = slice
    .map(
      (r) =>
        `(${sqlStr(r.session_key)}, ${r.year}, ${r.month}, ${r.week}, ${
          r.count === null ? 'NULL' : r.count
        }, ${sqlStr(r.status)}, ${sqlStr(r.note)}, ${sqlStr(r.source)})`
    )
    .join(',\n  ');
  lines.push(
    `INSERT OR REPLACE INTO prayer_records (session_key, year, month, week, count, status, note, source) VALUES\n  ${vals};`
  );
}

fs.writeFileSync(OUT_SQL, lines.join('\n') + '\n', 'utf8');

// 同時確保本地 SQLite 也有 prayer_records 資料表與三年紀錄
const db = getDb();
const localCount = db.prepare('SELECT COUNT(*) AS cnt FROM prayer_records').get().cnt;
const byYear = db
  .prepare('SELECT year, COUNT(*) AS cnt FROM prayer_records GROUP BY year ORDER BY year')
  .all();
console.log(JSON.stringify({ sqlPath: OUT_SQL, seedRows: rows.length, localCount, byYear }));
