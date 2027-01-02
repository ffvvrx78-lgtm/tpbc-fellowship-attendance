import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPrayerSeedRows } from '../data/historical-prayer.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'church_attendance.db');

let dbInstance = null;

export function hashPasscode(passcode, salt = 'tpbc-fellowship-2026-salt') {
  return crypto.createHash('sha256').update(`${salt}:${passcode}`).digest('hex');
}

export function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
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
  `);

  // 若尚未匯入祈禱會三年歷史數據，自動初始化寫入
  const existingPrayer = db.prepare('SELECT COUNT(*) AS cnt FROM prayer_records').get().cnt;
  if (existingPrayer === 0) {
    const seedRows = buildPrayerSeedRows();
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO prayer_records (session_key, year, month, week, count, status, note, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    db.exec('BEGIN;');
    try {
      for (const r of seedRows) {
        stmt.run(r.session_key, r.year, r.month, r.week, r.count, r.status, r.note, r.source);
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // 初始化預設設定（一般管理員預設：tpbc2026；總管理員預設：tpbc@2026，均可透過環境變數覆蓋）
  const defaultPasscode = process.env.ADMIN_PASSCODE || 'tpbc2026';
  const existingPass = db.prepare('SELECT value FROM app_settings WHERE key = ?').get('admin_passcode_hash');
  if (!existingPass) {
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(
      'admin_passcode_hash',
      hashPasscode(defaultPasscode)
    );
  }
  const defaultSuperPasscode = process.env.SUPER_ADMIN_PASSCODE || 'tpbc@2026';
  const existingSuperPass = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get('super_admin_passcode_hash');
  if (!existingSuperPass) {
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(
      'super_admin_passcode_hash',
      hashPasscode(defaultSuperPasscode)
    );
  }
  const existingSecret = db.prepare('SELECT value FROM app_settings WHERE key = ?').get('token_secret');
  if (!existingSecret) {
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(
      'token_secret',
      crypto.randomBytes(32).toString('hex')
    );
  }

  dbInstance = db;
  return db;
}

export function getSetting(key) {
  const db = getDb();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(key, value) {
  const db = getDb();
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function signAdminToken(role = 'admin') {
  const safeRole = role === 'super_admin' ? 'super_admin' : 'admin';
  const secret = getSetting('token_secret');
  const passHash =
    safeRole === 'super_admin'
      ? getSetting('super_admin_passcode_hash') || ''
      : getSetting('admin_passcode_hash') || '';
  const payload = JSON.stringify({
    role: safeRole,
    pv: passHash.slice(0, 12), // 綁定該角色當前密碼雜湊前綴：更改該角色密碼後舊 Token 立即失效
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 天有效
  });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const secret = getSetting('token_secret');
  const adminHash = getSetting('admin_passcode_hash') || '';
  const superHash = getSetting('super_admin_passcode_hash') || '';
  const [encoded, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (typeof data.exp !== 'number' || data.exp <= Date.now()) return null;
    if (data.role === 'super_admin' && data.pv === superHash.slice(0, 12)) {
      return { role: 'super_admin' };
    }
    if (data.role === 'admin' && data.pv === adminHash.slice(0, 12)) {
      return { role: 'admin' };
    }
    return null;
  } catch {
    return null;
  }
}

export function safeEqualHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function parseCellStatus(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { count: Math.round(raw), status: 'normal', note: '' };
  }
  const text = String(raw).trim();
  if (!text || ['/', '~', '～', '--', '-', '—'].includes(text)) return null;
  if (/^\d+$/.test(text)) {
    return { count: parseInt(text, 10), status: 'normal', note: '' };
  }
  const suspendedKeywords = ['休團', '休會', '休息', '紅雨', '風球', '假期', '農曆年', '無團契', 'postponed', '暫停'];
  const lower = text.toLowerCase();
  const isSuspended = suspendedKeywords.some((kw) => lower.includes(kw));
  return {
    count: null,
    status: isSuspended ? 'suspended' : 'special',
    note: text,
  };
}
