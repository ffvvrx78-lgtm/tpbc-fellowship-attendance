import { FELLOWSHIPS_META, HISTORICAL_DATA } from '../data/historical-fellowships.mjs';
import { getDb, parseCellStatus, DB_PATH } from '../server/db.mjs';

export function seedDatabase({ forceReset = false } = {}) {
  const db = getDb();

  if (forceReset) {
    db.exec('DELETE FROM attendance_records; DELETE FROM fellowships;');
  }

  const upsertFellowship = db.prepare(`
    INSERT INTO fellowships (name, zone, zone_order, sort_order, pastor, is_active)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      zone = excluded.zone,
      zone_order = excluded.zone_order,
      sort_order = excluded.sort_order,
      pastor = excluded.pastor,
      is_active = excluded.is_active
  `);

  const upsertRecord = db.prepare(`
    INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
      count = excluded.count,
      status = excluded.status,
      note = excluded.note,
      source = excluded.source,
      updated_at = CURRENT_TIMESTAMP
  `);

  db.exec('BEGIN');
  try {
    for (const f of FELLOWSHIPS_META) {
      upsertFellowship.run(f.name, f.zone, f.zoneOrder, f.sortOrder, f.pastor, f.isActive);
    }

    const idRows = db.prepare('SELECT id, name FROM fellowships').all();
    const idMap = new Map(idRows.map((r) => [r.name, r.id]));

    let insertedNumeric = 0;
    let insertedSpecial = 0;

    for (const [yearStr, yearObj] of Object.entries(HISTORICAL_DATA)) {
      const year = Number(yearStr);
      for (const [rawName, months] of Object.entries(yearObj)) {
        const name = rawName === '悦青團' ? '悅青團' : rawName;
        const fid = idMap.get(name);
        if (!fid) {
          throw new Error(`找不到團契設定：${name}`);
        }
        months.forEach((weeks, mIdx) => {
          const month = mIdx + 1;
          weeks.forEach((cell, wIdx) => {
            const parsed = parseCellStatus(cell);
            if (!parsed) return;
            const week = wIdx + 1;
            upsertRecord.run(
              fid,
              year,
              month,
              week,
              parsed.count,
              parsed.status,
              parsed.note,
              `import_${year}`
            );
            if (parsed.status === 'normal') insertedNumeric += 1;
            else insertedSpecial += 1;
          });
        });
      }
    }

    db.exec('COMMIT');
    return {
      dbPath: DB_PATH,
      fellowshipCount: FELLOWSHIPS_META.length,
      insertedNumeric,
      insertedSpecial,
      totalRecords: insertedNumeric + insertedSpecial,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// 直接執行時進行匯入並輸出檢核摘要
const isMain = process.argv[1] && process.argv[1].endsWith('seed-db.mjs');
if (isMain) {
  const forceReset = process.argv.includes('--reset');
  const summary = seedDatabase({ forceReset });
  const db = getDb();

  const yearlyCheck = db
    .prepare(`
      WITH monthly AS (
        SELECT year, month, fellowship_id, AVG(count) AS m_avg
        FROM attendance_records
        WHERE status = 'normal' AND count IS NOT NULL
        GROUP BY year, month, fellowship_id
      ),
      church_monthly AS (
        SELECT year, month, SUM(m_avg) AS total_avg
        FROM monthly
        GROUP BY year, month
      )
      SELECT year, COUNT(*) AS months_with_data, ROUND(AVG(total_avg), 1) AS avg_church_monthly
      FROM church_monthly
      GROUP BY year
      ORDER BY year
    `)
    .all();

  console.log('✅ 三年團契數據匯入完成:', JSON.stringify(summary));
  console.log('📊 年度全教會月平均檢核:', JSON.stringify(yearlyCheck));
}
