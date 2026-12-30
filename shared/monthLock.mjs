// 報數月份鎖定規則（香港時間 UTC+8）：
// 過了報數月份 + 5 天（即次月 5 日 00:00 HKT 起），該月份自動鎖定，遊客不能報數；管理員可手動解鎖或重新鎖定。

export const MONTH_LOCK_SETTINGS_KEY = 'month_lock_overrides';

export function formatYearMonthKey(year, month) {
  return `${Number(year)}-${String(Number(month)).padStart(2, '0')}`;
}

export function getHongKongToday(nowMs = Date.now()) {
  const hk = new Date(nowMs + 8 * 60 * 60 * 1000);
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

export function evaluateMonthLock(year, month, overrides = {}, nowMs = Date.now()) {
  const key = formatYearMonthKey(year, month);
  const deadline = getMonthLockDeadline(year, month);
  const autoLocked = isAutoLockedMonth(year, month, nowMs);
  const override = overrides[key] === 'unlocked' || overrides[key] === 'locked' ? overrides[key] : null;

  let isLocked = autoLocked;
  let reason = autoLocked ? 'auto' : 'open';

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
    override, // 'unlocked' | 'locked' | null
    reason, // 'auto' | 'open' | 'admin_unlocked' | 'admin_locked'
    lockDeadlineLabel: deadline.label,
    lockDeadlineShort: deadline.shortLabel,
  };
}
