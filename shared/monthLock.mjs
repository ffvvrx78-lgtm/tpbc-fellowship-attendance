// 報數月份鎖定規則（香港時間 UTC+8）：
// 1. 過了報數月份 + 5 天（即次月 5 日 00:00 HKT 起），該月份自動鎖定，遊客不能報數；管理員可手動解鎖或重新鎖定。
// 2. 尚未到達的未來月份預設亦不開放遊客提前報數（避免誤按未來年月污染全教會最新報數進度），管理員可隨時於後台補錄或解鎖。

export const MONTH_LOCK_SETTINGS_KEY = 'month_lock_overrides';

export function formatYearMonthKey(year, month) {
  return `${Number(year)}-${String(Number(month)).padStart(2, '0')}`;
}

export function getHongKongToday(nowMs = Date.now()) {
  const numericMs = nowMs instanceof Date ? nowMs.getTime() : Number(nowMs);
  const safeMs = Number.isFinite(numericMs) ? numericMs : Date.now();
  const hk = new Date(safeMs + 8 * 60 * 60 * 1000);
  return {
    year: hk.getUTCFullYear(),
    month: hk.getUTCMonth() + 1,
    day: hk.getUTCDate(),
  };
}

export function getMonthLockDeadline(year, month) {
  const y = Number(year);
  const m = Number(month);
  const nextYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  return {
    year: nextYear,
    month: nextMonth,
    day: 5,
    label: `${nextYear}年${nextMonth}月5日`,
    shortLabel: `${nextMonth}月5日`,
  };
}

export function isFutureMonth(year, month, nowMs = Date.now()) {
  const today = getHongKongToday(nowMs);
  return Number(year) * 12 + Number(month) > today.year * 12 + today.month;
}

export function isAutoLockedMonth(year, month, nowMs = Date.now()) {
  const deadline = getMonthLockDeadline(year, month);
  const today = getHongKongToday(nowMs);
  const todayNum = today.year * 10000 + today.month * 100 + today.day;
  const lockNum = deadline.year * 10000 + deadline.month * 100 + deadline.day;
  return todayNum >= lockNum;
}

export function parseLockOverrides(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * 嚴格驗證報數人數（杜絕 Number("") === 0 / Number(null) === 0 靜默轉 0 的陷阱，支援全形數字）
 */
export function parseStrictCount(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0 || raw > 2000) return null;
    return raw;
  }
  if (typeof raw === 'string') {
    const normalized = raw
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .trim();
    if (!/^\d+$/.test(normalized)) return null;
    const n = parseInt(normalized, 10);
    if (!Number.isInteger(n) || n < 0 || n > 2000) return null;
    return n;
  }
  return null;
}

/**
 * 安全跳脫 CSV 儲存格（防範 Excel 公式注入攻擊如 =CMD / +SUM / @... 並處理 \r）
 */
export function escapeCsvCell(val) {
  let s = val === null || val === undefined ? '' : String(val);
  // 若以公式觸發字元開頭且非純負數，前方補單引號防止 Excel 執行公式
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function evaluateMonthLock(year, month, overrides = {}, nowMs = Date.now()) {
  const key = formatYearMonthKey(year, month);
  const deadline = getMonthLockDeadline(year, month);
  const autoLocked = isAutoLockedMonth(year, month, nowMs);
  const futureLocked = isFutureMonth(year, month, nowMs);
  const override = overrides[key] === 'unlocked' || overrides[key] === 'locked' ? overrides[key] : null;

  let isLocked = autoLocked || futureLocked;
  let reason = autoLocked ? 'auto' : futureLocked ? 'future' : 'open';

  if (override === 'unlocked') {
    isLocked = false;
    reason = 'admin_unlocked';
  } else if (override === 'locked') {
    isLocked = true;
    reason = 'admin_locked';
  }

  return {
    key,
    year: Number(year),
    month: Number(month),
    isLocked,
    autoLocked,
    isFuture: futureLocked,
    override, // 'unlocked' | 'locked' | null
    reason, // 'auto' | 'future' | 'open' | 'admin_unlocked' | 'admin_locked'
    lockDeadlineLabel: deadline.label,
    lockDeadlineShort: deadline.shortLabel,
  };
}
