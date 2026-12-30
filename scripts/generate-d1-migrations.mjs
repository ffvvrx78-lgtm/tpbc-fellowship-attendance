import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FELLOWSHIPS_META, HISTORICAL_DATA } from '../data/historical-fellowships.mjs';
import { parseCellStatus, hashPasscode } from '../server/db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');

fs.mkdirSync(MIGRATIONS_DIR, { recursive: true });

function sqlStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

// 0001_schema.sql（不含任何金鑰；token_secret 由 Worker 於雲端首次啟動時以 CSPRNG 動態產生並存入 D1）
const defaultPasscodeHash = hashPasscode('tpbc2026');

const schemaSql = `-- 大埔浸信會團契出席人數統計系統 D1 資料表結構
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
  ('admin_passcode_hash', ${sqlStr(defaultPasscodeHash)});
`;

fs.writeFileSync(path.join(MIGRATIONS_DIR, '0001_schema.sql'), schemaSql, 'utf8');

// 0002_seed_historical.sql
const seedLines = ['-- 匯入 32 個團契主檔（含樂齡區、婦女區、成青區、少年區）'];
const fValues = FELLOWSHIPS_META.map(
  (f, idx) =>
    `(${idx + 1}, ${sqlStr(f.name)}, ${sqlStr(f.zone)}, ${f.zoneOrder}, ${f.sortOrder}, ${sqlStr(f.pastor)}, ${f.isActive})`
);
seedLines.push(
  `INSERT INTO fellowships (id, name, zone, zone_order, sort_order, pastor, is_active) VALUES\n${fValues.join(',\n')}\nON CONFLICT(name) DO UPDATE SET zone = excluded.zone, zone_order = excluded.zone_order, sort_order = excluded.sort_order, pastor = excluded.pastor, is_active = excluded.is_active;\n`
);

const idByName = new Map(FELLOWSHIPS_META.map((f, idx) => [f.name, idx + 1]));
const allRecValues = [];

for (const [yearStr, yearObj] of Object.entries(HISTORICAL_DATA)) {
  const year = Number(yearStr);
  for (const [rawName, months] of Object.entries(yearObj)) {
    const name = rawName === '悦青團' ? '悅青團' : rawName;
    const fid = idByName.get(name);
    if (!fid) throw new Error(`找不到團契：${name}`);
    months.forEach((weeks, mIdx) => {
      const month = mIdx + 1;
      weeks.forEach((cell, wIdx) => {
        const parsed = parseCellStatus(cell);
        if (!parsed) return;
        const week = wIdx + 1;
        const countSql = parsed.count === null ? 'NULL' : String(parsed.count);
        allRecValues.push(
          `(${fid}, ${year}, ${month}, ${week}, ${countSql}, ${sqlStr(parsed.status)}, ${sqlStr(parsed.note)}, ${sqlStr(`import_${year}`)})`
        );
      });
    });
  }
}

seedLines.push(`-- 匯入 2024-2026 共 ${allRecValues.length} 筆團契出席紀錄（每批 50 筆）`);
const BATCH_SIZE = 50;
for (let i = 0; i < allRecValues.length; i += BATCH_SIZE) {
  const chunk = allRecValues.slice(i, i + BATCH_SIZE);
  seedLines.push(
    `INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source) VALUES\n${chunk.join(',\n')}\nON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET count = excluded.count, status = excluded.status, note = excluded.note, source = excluded.source, updated_at = CURRENT_TIMESTAMP;\n`
  );
}

fs.writeFileSync(path.join(MIGRATIONS_DIR, '0002_seed_historical.sql'), seedLines.join('\n'), 'utf8');
console.log(`✅ 已產生 D1 Migration 檔案：32 團契，${allRecValues.length} 筆出席紀錄`);
