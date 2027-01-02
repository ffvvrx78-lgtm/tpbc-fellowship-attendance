import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getDb,
  getSetting,
  setSetting,
  hashPasscode,
  safeEqualHash,
  signAdminToken,
  verifyAdminToken,
} from './db.mjs';
import {
  getHongKongToday,
  parseStrictCount,
} from '../shared/monthLock.mjs';
import {
  getFellowshipMonthState,
  getPublicStats,
  getAdminAnalytics,
  getAdminMonthlyBoard,
  buildYearlyCsv,
  getMonthLockInfo,
  setMonthLockOverride,
} from './analytics.mjs';
import { seedDatabase } from '../scripts/seed-db.mjs';
import { BLESSING_VERSES } from '../data/historical-fellowships.mjs';
import { PRAYER_BLESSING_VERSES } from '../data/historical-prayer.mjs';
import {
  PRAYER_SESSION_KEYS,
  getCurrentPrayerYearMonthWeek,
  computePrayerMonthState,
  computePrayerStats,
} from '../shared/prayerCalendar.mjs';
import {
  DEFAULT_PRAYER_SHEET_URL,
  PRAYER_SHEET_URL_SETTINGS_KEY,
  buildPrayerWorkbookXlsx,
  buildPrayerCsv,
  fetchPrayerSheetTabs,
  fetchAndParsePrayerSheetYear,
  computePrayerSyncDiff,
} from '../shared/prayerXlsx.mjs';
import {
  DEFAULT_SHEET_URL,
  SHEET_URL_SETTINGS_KEY,
  fetchGoogleSheetTabs,
  fetchAndParseSheetMonth,
  computeSyncDiff,
} from '../shared/sheetSync.mjs';
import {
  buildFellowshipWorkbookXlsx,
  buildSingleMonthPasteTsv,
} from '../shared/fellowshipXlsx.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

// 確保數據庫已初始化；若尚未匯入任何團契資料則自動匯入三年歷史資料
const db = getDb();
const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM fellowships').get().cnt;
if (existingCount === 0) {
  const res = seedDatabase();
  console.log(`🌱 初次啟動自動匯入三年團契數據：${res.fellowshipCount} 團契，${res.totalRecords} 筆紀錄`);
}

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// 管理員驗證中介層（允許一般管理員與總管理員）
function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const session = verifyAdminToken(token);
  if (!session) {
    return res.status(401).json({ error: '需要管理員權限，請先登入管理員專區。' });
  }
  req.adminRole = session.role;
  next();
}

// 總管理員專屬驗證中介層
function requireSuperAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const session = verifyAdminToken(token);
  if (!session) {
    return res.status(401).json({ error: '需要總管理員權限，請先登入管理員專區。' });
  }
  if (session.role !== 'super_admin') {
    return res.status(403).json({ error: '此操作僅限總管理員權限，一般管理員不可更改密碼。' });
  }
  req.adminRole = session.role;
  next();
}

// ---------- 公開 API（安全、正向，不含個別團契縮減／比較排行榜） ----------

app.get('/api/health', (_req, res) => {
  const counts = db
    .prepare(
      'SELECT (SELECT COUNT(*) FROM fellowships) AS fellowships, (SELECT COUNT(*) FROM attendance_records) AS records'
    )
    .get();
  res.json({ ok: true, ...counts });
});

app.get('/api/fellowships', (req, res) => {
  const includeInactive = req.query.includeInactive === '1';
  const rows = db
    .prepare(`
      SELECT id, name, zone, zone_order AS zoneOrder, sort_order AS sortOrder, is_active AS isActive
      FROM fellowships
      ${includeInactive ? '' : 'WHERE is_active = 1'}
      ORDER BY sort_order ASC
    `)
    .all();

  const grouped = {};
  for (const r of rows) {
    if (!grouped[r.zone]) grouped[r.zone] = [];
    grouped[r.zone].push({ ...r, isActive: Boolean(r.isActive) });
  }

  res.json({
    fellowships: rows.map((r) => ({ ...r, isActive: Boolean(r.isActive) })),
    grouped,
  });
});

app.get('/api/fellowships/:id/month', (req, res) => {
  const fellowshipId = Number(req.params.id);
  const hkNow = getHongKongToday();
  const year = Number(req.query.year) || hkNow.year;
  const month = Number(req.query.month) || hkNow.month;

  if (!Number.isInteger(fellowshipId) || year < 2020 || year > 2035 || month < 1 || month > 12) {
    return res.status(400).json({ error: '參數格式不正確' });
  }

  const state = getFellowshipMonthState(fellowshipId, year, month);
  if (!state) return res.status(404).json({ error: '找不到指定團契' });
  res.json(state);
});

app.post('/api/attendance', (req, res) => {
  const { fellowshipId, year, month, week, count, status = 'normal', note = '' } = req.body || {};

  const fid = Number(fellowshipId);
  const y = Number(year);
  const m = Number(month);
  const w = Number(week);

  if (!Number.isInteger(fid) || !Number.isInteger(y) || y < 2020 || y > 2035) {
    return res.status(400).json({ error: '請選擇正確的團契與年份' });
  }
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(w) || w < 1 || w > 5) {
    return res.status(400).json({ error: '請選擇正確的月份（1–12月）與週次（第1–5週）' });
  }
  if (!['normal', 'suspended', 'special'].includes(status)) {
    return res.status(400).json({ error: '聚會狀態無效' });
  }

  let parsedCount = null;
  if (status === 'normal') {
    parsedCount = parseStrictCount(count);
    if (parsedCount === null) {
      return res.status(400).json({ error: '請輸入有效的出席人數（0 至 2000 之間的整數）' });
    }
  }

  const cleanNote = String(note || '').trim().slice(0, 80);

  const fellowship = db
    .prepare('SELECT id, name, zone FROM fellowships WHERE id = ?')
    .get(fid);
  if (!fellowship) {
    return res.status(404).json({ error: '找不到指定團契' });
  }

  const lockInfo = getMonthLockInfo(y, m);
  if (lockInfo.isLocked) {
    const msg =
      lockInfo.reason === 'future'
        ? `${y}年${m}月尚未到達，目前僅開放當月及已解鎖月份報數。`
        : `${y}年${m}月報數已鎖定（截數日：${lockInfo.lockDeadlineLabel}），遊客未能填報或修改；如需補報請聯絡管理員解鎖。`;
    return res.status(423).json({ error: msg, locked: true, lockInfo });
  }

  // 檢查寫入前是否打破本團該年最高出席（用於正向自我激勵）
  const prevPeakRow = db
    .prepare(`
      SELECT MAX(count) AS peak
      FROM attendance_records
      WHERE fellowship_id = ? AND year = ? AND status = 'normal' AND count IS NOT NULL
        AND NOT (month = ? AND week = ?)
    `)
    .get(fid, y, m, w);
  const prevPeak = prevPeakRow && prevPeakRow.peak !== null ? prevPeakRow.peak : null;

  const existing = db
    .prepare(
      'SELECT id FROM attendance_records WHERE fellowship_id = ? AND year = ? AND month = ? AND week = ?'
    )
    .get(fid, y, m, w);

  db.prepare(`
    INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'web')
    ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
      count = excluded.count,
      status = excluded.status,
      note = excluded.note,
      source = 'web',
      updated_at = CURRENT_TIMESTAMP
  `).run(fid, y, m, w, parsedCount, status, cleanNote);

  const updatedState = getFellowshipMonthState(fid, y, m);
  const verse = BLESSING_VERSES[Math.floor(Math.random() * BLESSING_VERSES.length)];
  const isPersonalBest =
    status === 'normal' && parsedCount !== null && prevPeak !== null && parsedCount > prevPeak;

  res.json({
    ok: true,
    isUpdate: Boolean(existing),
    message: '報數成功，願主祝福你',
    record: {
      fellowshipId: fid,
      fellowshipName: fellowship.name,
      zone: fellowship.zone,
      year: y,
      month: m,
      week: w,
      count: parsedCount,
      status,
      note: cleanNote,
    },
    celebration: {
      verse,
      isPersonalBest,
      prevPeak,
      reportedWeeksThisMonth: updatedState.reportedWeeksCount,
      consecutiveMonths: updatedState.consecutiveMonths,
      churchReportedCount: updatedState.churchReportedCount,
      activeFellowshipTotal: updatedState.activeFellowshipTotal,
      monthAvg: updatedState.monthAvg,
    },
    monthState: updatedState,
  });
});

app.get('/api/stats/public', (req, res) => {
  const fellowshipId = req.query.fellowshipId ? Number(req.query.fellowshipId) : null;
  const year = req.query.year ? Number(req.query.year) : null;
  res.json(getPublicStats({ fellowshipId, year }));
});

// ---------- 管理員專用 API（嚴格密碼驗證，隱藏增長／縮減比較與牧養預警） ----------

app.post('/api/admin/login', (req, res) => {
  const { passcode } = req.body || {};
  if (!passcode || typeof passcode !== 'string' || !passcode.trim()) {
    return res.status(400).json({ error: '請輸入管理員密碼' });
  }
  const inputHash = hashPasscode(passcode.trim());
  const superHash = getSetting('super_admin_passcode_hash');
  const adminHash = getSetting('admin_passcode_hash');
  let role = null;
  if (safeEqualHash(inputHash, superHash)) {
    role = 'super_admin';
  } else if (safeEqualHash(inputHash, adminHash)) {
    role = 'admin';
  }
  if (!role) {
    return res.status(401).json({ error: '管理員密碼不正確，請再試一次。' });
  }
  const token = signAdminToken(role);
  res.json({ ok: true, token, role });
});

app.get('/api/admin/verify', requireAdmin, (req, res) => {
  res.json({ ok: true, role: req.adminRole });
});

app.post('/api/admin/change-passcode', requireSuperAdmin, (req, res) => {
  const { newPasscode, targetRole = 'admin' } = req.body || {};
  const safeTarget = targetRole === 'super_admin' ? 'super_admin' : 'admin';
  if (!newPasscode || typeof newPasscode !== 'string' || newPasscode.trim().length < 4) {
    return res.status(400).json({ error: '新密碼最少需要 4 個字元' });
  }
  const clean = newPasscode.trim();
  if (clean.length > 64) {
    return res.status(400).json({ error: '新密碼長度不可超過 64 個字元' });
  }
  const newHash = hashPasscode(clean);
  const superHash = getSetting('super_admin_passcode_hash');
  const adminHash = getSetting('admin_passcode_hash');

  if (safeTarget === 'admin') {
    if (safeEqualHash(newHash, superHash)) {
      return res
        .status(400)
        .json({ error: '一般管理員密碼不可與總管理員密碼相同，以免混淆權限。' });
    }
    setSetting('admin_passcode_hash', newHash);
    return res.json({
      ok: true,
      targetRole: 'admin',
      message: '一般管理員密碼已更新（舊一般管理員連線已自動失效，需以新密碼重新登入）',
    });
  }

  if (safeEqualHash(newHash, adminHash)) {
    return res
      .status(400)
      .json({ error: '總管理員密碼不可與一般管理員密碼相同，以免混淆權限。' });
  }
  setSetting('super_admin_passcode_hash', newHash);
  const token = signAdminToken('super_admin');
  res.json({
    ok: true,
    targetRole: 'super_admin',
    token,
    message: '總管理員密碼已更新（其他裝置的總管理員連線已即時失效）',
  });
});

app.get('/api/admin/analytics', requireAdmin, (req, res) => {
  const mode = String(req.query.mode || 'yoy_25_26');
  const zone = String(req.query.zone || 'all');
  res.json(getAdminAnalytics({ mode, zone }));
});

app.get('/api/admin/monthly-board', requireAdmin, (req, res) => {
  const hkNow = getHongKongToday();
  const year = Number(req.query.year) || hkNow.year;
  const month = Number(req.query.month) || hkNow.month;
  if (!Number.isInteger(year) || year < 2020 || year > 2035 || !Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({ error: '年份或月份格式不正確' });
  }
  res.json(getAdminMonthlyBoard(year, month));
});

app.post('/api/admin/month-lock', requireAdmin, (req, res) => {
  const { year, month, action } = req.body || {};
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12) {
    return res.status(400).json({ error: '年份或月份格式不正確' });
  }
  if (!['unlock', 'lock', 'auto'].includes(String(action || ''))) {
    return res.status(400).json({ error: '無效的鎖定操作' });
  }
  const lockInfo = setMonthLockOverride(y, m, String(action));
  res.json({ ok: true, lockInfo });
});

app.put('/api/admin/records', requireAdmin, (req, res) => {
  const { fellowshipId, year, month, week, count, status = 'normal', note = '' } = req.body || {};
  const fid = Number(fellowshipId);
  const y = Number(year);
  const m = Number(month);
  const w = Number(week);
  if (
    !Number.isInteger(fid) ||
    !Number.isInteger(y) ||
    y < 2020 ||
    y > 2035 ||
    !Number.isInteger(m) ||
    m < 1 ||
    m > 12 ||
    !Number.isInteger(w) ||
    w < 1 ||
    w > 5
  ) {
    return res.status(400).json({ error: '無效的紀錄座標' });
  }
  if (!['normal', 'suspended', 'special', 'clear'].includes(status)) {
    return res.status(400).json({ error: '無效的聚會狀態' });
  }
  const fellowship = db.prepare('SELECT id FROM fellowships WHERE id = ?').get(fid);
  if (!fellowship) {
    return res.status(404).json({ error: '找不到指定團契' });
  }

  if (status === 'clear') {
    db.prepare(
      'DELETE FROM attendance_records WHERE fellowship_id = ? AND year = ? AND month = ? AND week = ?'
    ).run(fid, y, m, w);
    return res.json({ ok: true, cleared: true });
  }

  let parsedCount = null;
  if (status === 'normal') {
    parsedCount = parseStrictCount(count);
    if (parsedCount === null) {
      return res.status(400).json({ error: '請輸入有效人數（0 至 2000 之間的整數）' });
    }
  }

  db.prepare(`
    INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'admin')
    ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
      count = excluded.count,
      status = excluded.status,
      note = excluded.note,
      source = 'admin',
      updated_at = CURRENT_TIMESTAMP
  `).run(fid, y, m, w, parsedCount, status, String(note || '').trim().slice(0, 80));

  res.json({ ok: true });
});

app.get('/api/admin/sheet-sync/tabs', requireAdmin, async (req, res) => {
  const storedUrl = getSetting(SHEET_URL_SETTINGS_KEY) || DEFAULT_SHEET_URL;
  const targetUrl = String(req.query.url || '').trim() || storedUrl;
  try {
    const { sheetId, tabs } = await fetchGoogleSheetTabs(targetUrl);
    res.json({ ok: true, sheetUrl: targetUrl, storedUrl, sheetId, tabs });
  } catch (err) {
    res.status(400).json({ error: err.message || '讀取線上試算表工作表清單失敗' });
  }
});

app.post('/api/admin/sheet-sync/preview', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const storedUrl = getSetting(SHEET_URL_SETTINGS_KEY) || DEFAULT_SHEET_URL;
  const targetUrl = String(body.sheetUrl || '').trim() || storedUrl;
  try {
    const fellowships = db.prepare('SELECT id, name, zone FROM fellowships ORDER BY sort_order ASC').all();
    const parsed = await fetchAndParseSheetMonth({
      sheetUrlOrId: targetUrl,
      gid: body.gid ? String(body.gid) : null,
      sheetName: body.sheetName ? String(body.sheetName) : null,
      year: body.year,
      month: body.month,
      fellowships,
    });
    const existingRows = db
      .prepare('SELECT fellowship_id, week, count, status, note FROM attendance_records WHERE year = ? AND month = ?')
      .all(parsed.year, parsed.month);
    const existingMap = new Map(existingRows.map((r) => [`${r.fellowship_id}-${r.week}`, r]));
    const diff = computeSyncDiff(parsed.parsedRecords, existingMap);
    res.json({
      ok: true,
      sheetUrl: targetUrl,
      sheetId: parsed.sheetId,
      usedMethod: parsed.usedMethod,
      year: parsed.year,
      month: parsed.month,
      unmatchedNames: parsed.unmatchedNames,
      ...diff,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || '解析線上試算表失敗' });
  }
});

app.post('/api/admin/sheet-sync/apply', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const mode = body.mode === 'overwrite' ? 'overwrite' : 'fill_missing';
  const storedUrl = getSetting(SHEET_URL_SETTINGS_KEY) || DEFAULT_SHEET_URL;
  const targetUrl = String(body.sheetUrl || '').trim() || storedUrl;
  try {
    const fellowships = db.prepare('SELECT id, name, zone FROM fellowships ORDER BY sort_order ASC').all();
    const parsed = await fetchAndParseSheetMonth({
      sheetUrlOrId: targetUrl,
      gid: body.gid ? String(body.gid) : null,
      sheetName: body.sheetName ? String(body.sheetName) : null,
      year: body.year,
      month: body.month,
      fellowships,
    });
    const existingRows = db
      .prepare('SELECT fellowship_id, week, count, status, note FROM attendance_records WHERE year = ? AND month = ?')
      .all(parsed.year, parsed.month);
    const existingMap = new Map(existingRows.map((r) => [`${r.fellowship_id}-${r.week}`, r]));
    const diff = computeSyncDiff(parsed.parsedRecords, existingMap);
    const toWrite =
      mode === 'overwrite' ? [...diff.toInsert, ...diff.conflicts] : [...diff.toInsert];

    if (targetUrl !== storedUrl && body.saveSheetUrl !== false) {
      setSetting(SHEET_URL_SETTINGS_KEY, targetUrl);
    }

    if (toWrite.length > 0) {
      const stmt = db.prepare(`
        INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'gsheet_sync')
        ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
          count = excluded.count,
          status = excluded.status,
          note = excluded.note,
          source = 'gsheet_sync',
          updated_at = CURRENT_TIMESTAMP
      `);
      db.exec('BEGIN');
      try {
        for (const rec of toWrite) {
          stmt.run(rec.fellowshipId, rec.year, rec.month, rec.week, rec.count, rec.status, rec.note);
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }

    res.json({
      ok: true,
      year: parsed.year,
      month: parsed.month,
      mode,
      insertedCount: diff.toInsert.length,
      updatedCount: mode === 'overwrite' ? diff.conflicts.length : 0,
      skippedConflictCount: mode === 'overwrite' ? 0 : diff.conflicts.length,
      unchangedCount: diff.unchanged.length,
      totalWritten: toWrite.length,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || '寫入同步資料失敗' });
  }
});

app.get('/api/admin/export-csv', requireAdmin, (req, res) => {
  const year = Number(req.query.year) || getHongKongToday().year;
  const csv = buildYearlyCsv(year);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="TPBC_Fellowship_${year}.csv"`
  );
  res.send(csv);
});

app.get('/api/admin/export-xlsx', requireAdmin, (req, res) => {
  const hk = getHongKongToday();
  const rawYear = Number(req.query.year) || hk.year;
  const year = rawYear >= 2020 && rawYear <= 2035 ? rawYear : hk.year;
  const monthParam = req.query.month;
  const month = monthParam !== undefined && monthParam !== '' ? Number(monthParam) : null;
  if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) {
    return res.status(400).json({ error: '月份參數無效（須為 1 至 12）' });
  }

  const fellowships = db
    .prepare('SELECT id, name, zone, sort_order, is_active FROM fellowships ORDER BY sort_order ASC')
    .all();
  const records =
    month !== null
      ? db
          .prepare(
            'SELECT fellowship_id, month, week, count, status, note FROM attendance_records WHERE year = ? AND month = ?'
          )
          .all(year, month)
      : db
          .prepare(
            'SELECT fellowship_id, month, week, count, status, note FROM attendance_records WHERE year = ?'
          )
          .all(year);

  const xlsxBytes = buildFellowshipWorkbookXlsx({ year, month, fellowships, records });
  const suffix = month !== null ? `_${String(month).padStart(2, '0')}` : '';
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="TPBC_Fellowship_${year}${suffix}.xlsx"`
  );
  res.send(Buffer.from(xlsxBytes));
});

app.get('/api/admin/export-month-tsv', requireAdmin, (req, res) => {
  const hk = getHongKongToday();
  const rawYear = Number(req.query.year) || hk.year;
  const year = rawYear >= 2020 && rawYear <= 2035 ? rawYear : hk.year;
  const month = Number(req.query.month) || hk.month;
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({ error: '月份參數無效（須為 1 至 12）' });
  }

  const fellowships = db
    .prepare('SELECT id, name, zone, sort_order, is_active FROM fellowships ORDER BY sort_order ASC')
    .all();
  const records = db
    .prepare(
      'SELECT fellowship_id, month, week, count, status, note FROM attendance_records WHERE year = ? AND month = ?'
    )
    .all(year, month);

  const result = buildSingleMonthPasteTsv({ year, month, fellowships, records });
  res.json({ ok: true, ...result });
});

// ==================== 祈禱會 API（本地 Express 版） ====================

app.get('/api/prayer/month', (req, res) => {
  const cur = getCurrentPrayerYearMonthWeek();
  const year = Number(req.query.year) || cur.year;
  const month = Number(req.query.month) || cur.month;
  if (!Number.isInteger(year) || year < 2020 || year > 2035 || !Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({ error: '祈禱會年月參數格式不正確' });
  }
  const records = db
    .prepare('SELECT session_key, year, month, week, count, status, note, updated_at FROM prayer_records WHERE year = ? AND month = ?')
    .all(year, month);
  const state = computePrayerMonthState(year, month, records);
  res.json({
    ...state,
    currentTarget: {
      year: cur.year,
      month: cur.month,
      week: cur.week,
      wedLabel: cur.weekInfo?.wedLabel || '',
    },
  });
});

app.post('/api/prayer/attendance', (req, res) => {
  const { sessionKey, year, month, week, count, status = 'normal', note = '' } = req.body || {};
  const y = Number(year);
  const m = Number(month);
  const w = Number(week);
  if (!PRAYER_SESSION_KEYS.includes(sessionKey)) {
    return res.status(400).json({ error: '請選擇正確的祈禱會場次' });
  }
  if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(w) || w < 1 || w > 5) {
    return res.status(400).json({ error: '請選擇正確的年月與週次（第 1–5 週）' });
  }
  if (!['normal', 'suspended', 'special', 'clear'].includes(status)) {
    return res.status(400).json({ error: '無效的聚會狀態' });
  }

  const existing = db
    .prepare('SELECT id FROM prayer_records WHERE session_key = ? AND year = ? AND month = ? AND week = ?')
    .get(sessionKey, y, m, w);

  if (status === 'clear') {
    db.prepare('DELETE FROM prayer_records WHERE session_key = ? AND year = ? AND month = ? AND week = ?').run(
      sessionKey,
      y,
      m,
      w
    );
  } else {
    let parsedCount = null;
    if (status === 'normal') {
      parsedCount = parseStrictCount(count);
      if (parsedCount === null) {
        return res.status(400).json({ error: '請輸入有效的出席人數（0 至 2000 之間的整數）' });
      }
    }
    const cleanNote = String(note || '').trim().slice(0, 80);
    db.prepare(
      `INSERT INTO prayer_records (session_key, year, month, week, count, status, note, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'web')
       ON CONFLICT(session_key, year, month, week) DO UPDATE SET
         count = excluded.count,
         status = excluded.status,
         note = excluded.note,
         source = 'web',
         updated_at = CURRENT_TIMESTAMP`
    ).run(sessionKey, y, m, w, parsedCount, status, cleanNote);
  }

  const records = db
    .prepare('SELECT session_key, year, month, week, count, status, note, updated_at FROM prayer_records WHERE year = ? AND month = ?')
    .all(y, m);
  const monthState = computePrayerMonthState(y, m, records);
  const verse = PRAYER_BLESSING_VERSES[Math.floor(Math.random() * PRAYER_BLESSING_VERSES.length)];

  res.json({
    ok: true,
    cleared: status === 'clear',
    isUpdate: Boolean(existing),
    message: status === 'clear' ? '已清除該週紀錄' : '報數成功，願主祝福你',
    verse,
    monthState,
  });
});

app.get('/api/prayer/stats', (req, res) => {
  const requestedYear = req.query.year ? Number(req.query.year) : null;
  const records = db
    .prepare('SELECT session_key, year, month, week, count, status, note, updated_at FROM prayer_records')
    .all();
  res.json(computePrayerStats(records, requestedYear));
});

app.put('/api/admin/prayer/records', requireAdmin, (req, res) => {
  const { sessionKey, year, month, week, count, status = 'normal', note = '' } = req.body || {};
  const y = Number(year);
  const m = Number(month);
  const w = Number(week);
  if (!PRAYER_SESSION_KEYS.includes(sessionKey)) {
    return res.status(400).json({ error: '請選擇正確的祈禱會場次' });
  }
  if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(w) || w < 1 || w > 5) {
    return res.status(400).json({ error: '請選擇正確的年月與週次（第 1–5 週）' });
  }
  if (!['normal', 'suspended', 'special', 'clear'].includes(status)) {
    return res.status(400).json({ error: '無效的聚會狀態' });
  }

  if (status === 'clear') {
    db.prepare('DELETE FROM prayer_records WHERE session_key = ? AND year = ? AND month = ? AND week = ?').run(
      sessionKey,
      y,
      m,
      w
    );
  } else {
    let parsedCount = null;
    if (status === 'normal') {
      parsedCount = parseStrictCount(count);
      if (parsedCount === null) {
        return res.status(400).json({ error: '請輸入有效的出席人數（0 至 2000 之間的整數）' });
      }
    }
    const cleanNote = String(note || '').trim().slice(0, 80);
    db.prepare(
      `INSERT INTO prayer_records (session_key, year, month, week, count, status, note, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'admin')
       ON CONFLICT(session_key, year, month, week) DO UPDATE SET
         count = excluded.count,
         status = excluded.status,
         note = excluded.note,
         source = 'admin',
         updated_at = CURRENT_TIMESTAMP`
    ).run(sessionKey, y, m, w, parsedCount, status, cleanNote);
  }

  const records = db
    .prepare('SELECT session_key, year, month, week, count, status, note, updated_at FROM prayer_records WHERE year = ? AND month = ?')
    .all(y, m);
  res.json({
    ok: true,
    cleared: status === 'clear',
    monthState: computePrayerMonthState(y, m, records),
  });
});

app.get('/api/admin/prayer/export-xlsx', requireAdmin, (req, res) => {
  const hk = getHongKongToday();
  const rawYear = Number(req.query.year) || hk.year;
  const year = rawYear >= 2020 && rawYear <= 2035 ? rawYear : hk.year;
  const records = db
    .prepare('SELECT session_key, month, week, count, status, note FROM prayer_records WHERE year = ?')
    .all(year);
  const xlsxBytes = buildPrayerWorkbookXlsx({ year, records });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="TPBC_Prayer_${year}.xlsx"`);
  res.send(Buffer.from(xlsxBytes));
});

app.get('/api/admin/prayer/export-csv', requireAdmin, (req, res) => {
  const hk = getHongKongToday();
  const rawYear = Number(req.query.year) || hk.year;
  const year = rawYear >= 2020 && rawYear <= 2035 ? rawYear : hk.year;
  const records = db
    .prepare('SELECT session_key, month, week, count, status, note FROM prayer_records WHERE year = ?')
    .all(year);
  const csv = buildPrayerCsv({ year, records });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="TPBC_Prayer_${year}.csv"`);
  res.send(csv);
});

app.get('/api/admin/prayer/sheet-sync/tabs', requireAdmin, async (req, res) => {
  try {
    const savedUrl = getSetting(PRAYER_SHEET_URL_SETTINGS_KEY) || DEFAULT_PRAYER_SHEET_URL;
    const sheetUrl = String(req.query.url || '').trim() || savedUrl;
    const result = await fetchPrayerSheetTabs(sheetUrl);
    res.json({ ok: true, sheetUrl, defaultUrl: DEFAULT_PRAYER_SHEET_URL, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message || '讀取線上祈禱會試算表失敗' });
  }
});

app.post('/api/admin/prayer/sheet-sync/preview', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const savedUrl = getSetting(PRAYER_SHEET_URL_SETTINGS_KEY) || DEFAULT_PRAYER_SHEET_URL;
    const sheetUrl = String(body.sheetUrl || savedUrl).trim();
    const year = Number(body.year) || getHongKongToday().year;
    const parsed = await fetchAndParsePrayerSheetYear({
      sheetUrlOrId: sheetUrl,
      gid: body.gid || null,
      sheetName: body.sheetName || String(year),
      year,
    });
    const existing = db
      .prepare('SELECT session_key, month, week, count, status, note FROM prayer_records WHERE year = ?')
      .all(year);
    const diff = computePrayerSyncDiff(parsed.records, existing);
    res.json({
      ok: true,
      sheetUrl,
      year,
      totalParsedCells: parsed.totalParsedCells,
      summary: {
        toInsertCount: diff.toInsert.length,
        conflictCount: diff.conflicts.length,
        unchangedCount: diff.unchanged.length,
      },
      toInsert: diff.toInsert,
      conflicts: diff.conflicts,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || '解析祈禱會試算表失敗' });
  }
});

app.post('/api/admin/prayer/sheet-sync/apply', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const mode = body.mode === 'overwrite' ? 'overwrite' : 'fill_empty';
    const savedUrl = getSetting(PRAYER_SHEET_URL_SETTINGS_KEY) || DEFAULT_PRAYER_SHEET_URL;
    const sheetUrl = String(body.sheetUrl || savedUrl).trim();
    const year = Number(body.year) || getHongKongToday().year;
    const parsed = await fetchAndParsePrayerSheetYear({
      sheetUrlOrId: sheetUrl,
      gid: body.gid || null,
      sheetName: body.sheetName || String(year),
      year,
    });
    if (sheetUrl && sheetUrl !== savedUrl) {
      setSetting(PRAYER_SHEET_URL_SETTINGS_KEY, sheetUrl);
    }
    const existing = db
      .prepare('SELECT session_key, month, week, count, status, note FROM prayer_records WHERE year = ?')
      .all(year);
    const diff = computePrayerSyncDiff(parsed.records, existing);
    const toWrite = mode === 'overwrite' ? [...diff.toInsert, ...diff.conflicts] : diff.toInsert;

    if (toWrite.length > 0) {
      const stmt = db.prepare(
        `INSERT INTO prayer_records (session_key, year, month, week, count, status, note, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'sheet_sync')
         ON CONFLICT(session_key, year, month, week) DO UPDATE SET
           count = excluded.count,
           status = excluded.status,
           note = excluded.note,
           source = 'sheet_sync',
           updated_at = CURRENT_TIMESTAMP`
      );
      db.exec('BEGIN;');
      try {
        for (const rec of toWrite) {
          stmt.run(rec.sessionKey, rec.year, rec.month, rec.week, rec.count, rec.status, rec.note);
        }
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }

    res.json({
      ok: true,
      year,
      mode,
      insertedCount: diff.toInsert.length,
      updatedCount: mode === 'overwrite' ? diff.conflicts.length : 0,
      skippedConflictCount: mode === 'overwrite' ? 0 : diff.conflicts.length,
      unchangedCount: diff.unchanged.length,
      totalWritten: toWrite.length,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || '寫入祈禱會同步資料失敗' });
  }
});

// 正式建置靜態檔服務（支援手機與電腦直接訪問同一埠口）
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API 路徑不存在' });
    }
    const indexPath = path.join(DIST_DIR, 'index.html');
    const lowerPath = req.path.replace(/\/+$/, '').toLowerCase();
    if (lowerPath === '/prayer' || lowerPath.startsWith('/prayer/')) {
      const html = fs
        .readFileSync(indexPath, 'utf8')
        .replace(/<title>[\s\S]*?<\/title>/i, '<title>大埔浸信會 · 祈禱會出席人數統計</title>')
        .replace(
          /(<meta[^>]+property="og:title"[^>]+content=")[^"]*(")/gi,
          '$1大埔浸信會 · 祈禱會出席人數統計$2'
        )
        .replace(
          /(<meta[^>]+(?:name="description"|property="og:description")[^>]+content=")[^"]*(")/gi,
          '$1教牧專用祈禱會出席人數快速填報與歷年統計（每週週三起計）$2'
        );
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }
    res.sendFile(indexPath);
  });
}

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`⛪ 大埔浸信會團契出席人數統計系統已啟動：`);
  console.log(`   電腦瀏覽：http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`   同 Wi-Fi 手機瀏覽：http://${net.address}:${PORT}`);
      }
    }
  }
});
