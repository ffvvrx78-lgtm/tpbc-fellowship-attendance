import {
  FELLOWSHIPS_META,
  HISTORICAL_DATA,
  BLESSING_VERSES,
} from '../data/historical-fellowships.mjs';
import {
  formatYearMonthKey,
  getHongKongToday,
  parseStrictCount,
  escapeCsvCell,
  parseLockOverrides,
  evaluateMonthLock,
} from '../shared/monthLock.mjs';
import {
  buildFellowshipWorkbookXlsx,
  buildSingleMonthPasteTsv,
} from '../shared/fellowshipXlsx.mjs';
import {
  PRAYER_BLESSING_VERSES,
  buildPrayerSeedRows,
} from '../data/historical-prayer.mjs';
import {
  PRAYER_SESSION_KEYS,
  getCurrentPrayerYearMonthWeek,
  computePrayerMonthState,
  computePrayerStats,
} from '../shared/prayerCalendar.mjs';
import {
  buildPrayerWorkbookXlsx,
  buildPrayerCsv,
} from '../shared/prayerXlsx.mjs';

const ZONES = ['樂齡', '婦女', '成青', '少年'];
const OVERRIDES_KEY = 'tpbc_pages_overrides_v1';
const PRAYER_OVERRIDES_KEY = 'tpbc_pages_prayer_overrides_v1';
const LOCK_OVERRIDES_KEY = 'tpbc_pages_lock_overrides_v1';
const PASSCODE_KEY = 'tpbc_pages_admin_passcode_v1';
const SUPER_PASSCODE_KEY = 'tpbc_pages_super_admin_passcode_v1';
const LOCAL_TOKEN_KEY = 'tpbc_admin_token';
const DEFAULT_PASSCODE = 'tpbc2026';
const DEFAULT_SUPER_PASSCODE = 'tpbc@2026';

function readLockOverrides() {
  try {
    return parseLockOverrides(localStorage.getItem(LOCK_OVERRIDES_KEY));
  } catch {
    return {};
  }
}

function writeLockOverrides(obj) {
  try {
    localStorage.setItem(LOCK_OVERRIDES_KEY, JSON.stringify(obj));
  } catch {
    // ignore
  }
}

function round1(val) {
  return val === null || val === undefined || Number.isNaN(val)
    ? null
    : Math.round(val * 10) / 10;
}

function parseCellStatus(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { count: Math.round(raw), status: 'normal', note: '' };
  }
  const text = String(raw).trim();
  if (!text || ['/', '~', '～', '--', '-', '—'].includes(text)) return null;
  if (/^\d+$/.test(text)) {
    return { count: parseInt(text, 10), status: 'normal', note: '' };
  }
  const suspendedKeywords = [
    '休團', '休會', '休息', '紅雨', '風球', '假期', '農曆年', '無團契', 'postponed', '暫停',
  ];
  const lower = text.toLowerCase();
  const isSuspended = suspendedKeywords.some((kw) => lower.includes(kw));
  return {
    count: null,
    status: isSuspended ? 'suspended' : 'special',
    note: text,
  };
}

// 靜態初始化 32 個團契主檔（與 SQLite ID 1..32 一致）
const FELLOWSHIPS = FELLOWSHIPS_META.map((f, idx) => ({
  id: idx + 1,
  name: f.name,
  zone: f.zone,
  zoneOrder: f.zoneOrder,
  sortOrder: f.sortOrder,
  isActive: Boolean(f.isActive),
}));

const FELLOWSHIP_BY_ID = new Map(FELLOWSHIPS.map((f) => [f.id, f]));
const FELLOWSHIP_ID_BY_NAME = new Map(FELLOWSHIPS.map((f) => [f.name, f.id]));

let BASE_RECORDS_MAP = null;

function getBaseRecordsMap() {
  if (BASE_RECORDS_MAP) return BASE_RECORDS_MAP;
  const map = new Map();
  for (const [yearStr, yearObj] of Object.entries(HISTORICAL_DATA)) {
    const year = Number(yearStr);
    for (const [rawName, months] of Object.entries(yearObj)) {
      const name = rawName === '悦青團' ? '悅青團' : rawName;
      const fid = FELLOWSHIP_ID_BY_NAME.get(name);
      if (!fid) continue;
      months.forEach((weeks, mIdx) => {
        const month = mIdx + 1;
        weeks.forEach((cell, wIdx) => {
          const parsed = parseCellStatus(cell);
          if (!parsed) return;
          const week = wIdx + 1;
          const key = `${fid}-${year}-${month}-${week}`;
          map.set(key, {
            fellowship_id: fid,
            year,
            month,
            week,
            count: parsed.count,
            status: parsed.status,
            note: parsed.note,
            updated_at: `${year}-${String(month).padStart(2, '0')}-01 00:00:00`,
          });
        });
      });
    }
  }
  BASE_RECORDS_MAP = map;
  return map;
}

function readOverrides() {
  try {
    const raw = localStorage.getItem(OVERRIDES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeOverrides(obj) {
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

function getAllRecordsMap() {
  const merged = new Map(getBaseRecordsMap());
  const overrides = readOverrides();
  for (const [key, val] of Object.entries(overrides)) {
    if (val === null) {
      merged.delete(key);
    } else {
      merged.set(key, val);
    }
  }
  return merged;
}

function getAllRecords() {
  return Array.from(getAllRecordsMap().values());
}

function getStoredPasscode() {
  try {
    return localStorage.getItem(PASSCODE_KEY) || DEFAULT_PASSCODE;
  } catch {
    return DEFAULT_PASSCODE;
  }
}

function getStoredSuperPasscode() {
  try {
    return localStorage.getItem(SUPER_PASSCODE_KEY) || DEFAULT_SUPER_PASSCODE;
  } catch {
    return DEFAULT_SUPER_PASSCODE;
  }
}

function simpleTag(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function makeLocalToken(role, passcode) {
  return `local-${role}-${simpleTag(passcode)}:${Date.now()}`;
}

function getLocalAuthRole() {
  let token = '';
  try {
    token = sessionStorage.getItem(LOCAL_TOKEN_KEY) || '';
  } catch {
    token = '';
  }
  if (!token) return null;
  if (token.startsWith(`local-super_admin-${simpleTag(getStoredSuperPasscode())}:`)) {
    return 'super_admin';
  }
  if (token.startsWith(`local-admin-${simpleTag(getStoredPasscode())}:`)) {
    return 'admin';
  }
  return null;
}

function checkAdminAuth() {
  const role = getLocalAuthRole();
  if (!role) {
    const err = new Error('需要管理員權限，請先登入管理員專區。');
    err.status = 401;
    throw err;
  }
  return role;
}

function checkSuperAdminAuth() {
  const role = checkAdminAuth();
  if (role !== 'super_admin') {
    const err = new Error('此操作僅限總管理員權限，一般管理員不可更改密碼。');
    err.status = 403;
    throw err;
  }
  return role;
}

function computeFellowshipMonthState(fellowshipId, year, month) {
  const f = FELLOWSHIP_BY_ID.get(Number(fellowshipId));
  if (!f) return null;

  const records = getAllRecords();
  const weekRows = records
    .filter((r) => r.fellowship_id === f.id && r.year === year && r.month === month)
    .sort((a, b) => a.week - b.week);

  const weeks = [1, 2, 3, 4, 5].map((w) => {
    const found = weekRows.find((r) => r.week === w);
    return {
      week: w,
      reported: Boolean(found),
      count: found ? found.count : null,
      status: found ? found.status : null,
      note: found ? found.note : '',
      updatedAt: found ? found.updated_at : null,
    };
  });

  const normalForF = records
    .filter((r) => r.fellowship_id === f.id && r.status === 'normal' && r.count !== null)
    .sort((a, b) => b.year - a.year || b.month - a.month || b.week - a.week);
  const lastNormal = normalForF[0]
    ? {
        year: normalForF[0].year,
        month: normalForF[0].month,
        week: normalForF[0].week,
        count: normalForF[0].count,
      }
    : null;

  const ymSet = new Set();
  const recentMonths = [];
  records
    .filter((r) => r.fellowship_id === f.id)
    .sort((a, b) => b.year - a.year || b.month - a.month)
    .forEach((r) => {
      const k = `${r.year}-${r.month}`;
      if (!ymSet.has(k)) {
        ymSet.add(k);
        recentMonths.push({ year: r.year, month: r.month });
      }
    });

  let consecutiveMonths = 0;
  if (recentMonths.length > 0) {
    let curY = recentMonths[0].year;
    let curM = recentMonths[0].month;
    for (const row of recentMonths.slice(0, 24)) {
      if (row.year === curY && row.month === curM) {
        consecutiveMonths += 1;
        curM -= 1;
        if (curM === 0) {
          curM = 12;
          curY -= 1;
        }
      } else {
        break;
      }
    }
  }

  const normalCounts = weekRows
    .filter((r) => r.status === 'normal' && r.count !== null)
    .map((r) => r.count);
  const monthAvg =
    normalCounts.length > 0
      ? round1(normalCounts.reduce((a, b) => a + b, 0) / normalCounts.length)
      : null;

  const activeIds = new Set(FELLOWSHIPS.filter((x) => x.isActive).map((x) => x.id));
  const churchReportedIds = new Set(
    records
      .filter((r) => r.year === year && r.month === month && activeIds.has(r.fellowship_id))
      .map((r) => r.fellowship_id)
  );

  return {
    fellowship: {
      id: f.id,
      name: f.name,
      zone: f.zone,
      is_active: f.isActive ? 1 : 0,
    },
    year,
    month,
    weeks,
    reportedWeeksCount: weekRows.length,
    monthAvg,
    lastNormal,
    consecutiveMonths,
    churchReportedCount: churchReportedIds.size,
    activeFellowshipTotal: activeIds.size,
    lockInfo: evaluateMonthLock(year, month, readLockOverrides()),
  };
}

export const localEngine = {
  async getFellowships(includeInactive = false) {
    const list = includeInactive ? FELLOWSHIPS : FELLOWSHIPS.filter((f) => f.isActive);
    const grouped = {};
    for (const f of list) {
      if (!grouped[f.zone]) grouped[f.zone] = [];
      grouped[f.zone].push(f);
    }
    return { fellowships: list, grouped };
  },

  async getFellowshipMonth(fellowshipId, year, month) {
    const state = computeFellowshipMonthState(Number(fellowshipId), Number(year), Number(month));
    if (!state) throw new Error('找不到指定團契');
    return state;
  },

  async submitAttendance(payload) {
    const { fellowshipId, year, month, week, count, status = 'normal', note = '' } = payload || {};
    const fid = Number(fellowshipId);
    const y = Number(year);
    const m = Number(month);
    const w = Number(week);
    const f = FELLOWSHIP_BY_ID.get(fid);
    if (!f) throw new Error('找不到指定團契');
    if (m < 1 || m > 12 || w < 1 || w > 5) throw new Error('請選擇正確的月份與週次');

    const lockInfo = evaluateMonthLock(y, m, readLockOverrides());
    if (lockInfo.isLocked) {
      const msg =
        lockInfo.reason === 'future'
          ? `${y}年${m}月尚未到達，目前僅開放當月及已解鎖月份報數。`
          : `${y}年${m}月報數已鎖定（截數日：${lockInfo.lockDeadlineLabel}），遊客未能填報或修改；如需補報請聯絡管理員解鎖。`;
      const err = new Error(msg);
      err.status = 423;
      throw err;
    }

    let parsedCount = null;
    if (status === 'normal') {
      parsedCount = parseStrictCount(count);
      if (parsedCount === null) {
        throw new Error('請輸入有效的出席人數（0 至 2000 之間的整數）');
      }
    }
    const cleanNote = String(note || '').trim().slice(0, 80);

    const allBefore = getAllRecords();
    const prevPeaks = allBefore
      .filter(
        (r) =>
          r.fellowship_id === fid &&
          r.year === y &&
          r.status === 'normal' &&
          r.count !== null &&
          !(r.month === m && r.week === w)
      )
      .map((r) => r.count);
    const prevPeak = prevPeaks.length ? Math.max(...prevPeaks) : null;

    const key = `${fid}-${y}-${m}-${w}`;
    const existed = getAllRecordsMap().has(key);
    const overrides = readOverrides();
    overrides[key] = {
      fellowship_id: fid,
      year: y,
      month: m,
      week: w,
      count: parsedCount,
      status,
      note: cleanNote,
      updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    writeOverrides(overrides);

    const updatedState = computeFellowshipMonthState(fid, y, m);
    const verse = BLESSING_VERSES[Math.floor(Math.random() * BLESSING_VERSES.length)];
    const isPersonalBest =
      status === 'normal' && parsedCount !== null && prevPeak !== null && parsedCount > prevPeak;

    return {
      ok: true,
      isUpdate: existed,
      message: '報數成功，願主祝福你',
      record: {
        fellowshipId: fid,
        fellowshipName: f.name,
        zone: f.zone,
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
    };
  },

  async getPublicStats({ fellowshipId = null, year = null } = {}) {
    const hkToday = getHongKongToday();
    const maxCurYm = hkToday.year * 12 + hkToday.month;
    const records = getAllRecords();
    const availableYears = Array.from(new Set(records.map((r) => r.year))).sort((a, b) => a - b);
    const nonFutureYears = availableYears.filter((y) => y <= hkToday.year);
    const defaultYear =
      nonFutureYears[nonFutureYears.length - 1] ||
      availableYears[availableYears.length - 1] ||
      hkToday.year;
    const targetYear =
      year && availableYears.includes(Number(year)) ? Number(year) : defaultYear;

    // 計算每個 (year, month, fellowship) 的月均
    const fMonthlyAcc = new Map();
    const normalRecords = records.filter((r) => r.status === 'normal' && r.count !== null);

    for (const r of normalRecords) {
      const k = `${r.year}-${r.month}-${r.fellowship_id}`;
      if (!fMonthlyAcc.has(k)) {
        fMonthlyAcc.set(k, {
          year: r.year,
          month: r.month,
          fellowshipId: r.fellowship_id,
          sum: 0,
          cnt: 0,
        });
      }
      const acc = fMonthlyAcc.get(k);
      acc.sum += r.count;
      acc.cnt += 1;
    }

    const ymMap = new Map();
    for (const acc of fMonthlyAcc.values()) {
      const f = FELLOWSHIP_BY_ID.get(acc.fellowshipId);
      if (!f) continue;
      const key = `${acc.year}-${String(acc.month).padStart(2, '0')}`;
      if (!ymMap.has(key)) {
        ymMap.set(key, {
          key,
          year: acc.year,
          month: acc.month,
          label: `${String(acc.year).slice(2)}年${acc.month}月`,
          zones: { 樂齡: 0, 婦女: 0, 成青: 0, 少年: 0 },
          total: 0,
          reportingFellowships: 0,
        });
      }
      const entry = ymMap.get(key);
      const mAvg = acc.sum / acc.cnt;
      entry.zones[f.zone] += mAvg;
      entry.reportingFellowships += 1;
    }

    const churchMonthlySeries = Array.from(ymMap.values())
      .sort((a, b) => a.year - b.year || a.month - b.month)
      .map((entry) => {
        for (const z of ZONES) entry.zones[z] = round1(entry.zones[z]);
        entry.total = round1(ZONES.reduce((s, z) => s + entry.zones[z], 0));
        return entry;
      });

    const ymLookup = new Map(churchMonthlySeries.map((e) => [e.key, e]));

    const yearZoneBars = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const key = `${targetYear}-${String(m).padStart(2, '0')}`;
      const found = ymLookup.get(key);
      return {
        month: m,
        label: `${m}月`,
        樂齡: found ? found.zones['樂齡'] : 0,
        婦女: found ? found.zones['婦女'] : 0,
        成青: found ? found.zones['成青'] : 0,
        少年: found ? found.zones['少年'] : 0,
        total: found ? found.total : 0,
      };
    });

    const totalGatherings = normalRecords.length;
    const totalPersonTimes = normalRecords.reduce((s, r) => s + r.count, 0);

    const latestRec = [...records]
      .filter((r) => r.year * 12 + r.month <= maxCurYm)
      .sort((a, b) => b.year - a.year || b.month - a.month)[0];
    const latestActiveYm = latestRec
      ? { year: latestRec.year, month: latestRec.month }
      : { year: hkToday.year, month: hkToday.month };

    const activeIds = new Set(FELLOWSHIPS.filter((f) => f.isActive).map((f) => f.id));
    const latestMonthReported = new Set(
      records
        .filter(
          (r) =>
            r.year === latestActiveYm.year &&
            r.month === latestActiveYm.month &&
            activeIds.has(r.fellowship_id)
        )
        .map((r) => r.fellowship_id)
    ).size;

    const zoneAverages = ZONES.map((z) => {
      const vals = yearZoneBars.map((b) => b[z]).filter((v) => v > 0);
      return { zone: z, avg: vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : 0 };
    });

    const churchYearTotals = yearZoneBars.map((b) => b.total).filter((v) => v > 0);
    const churchYearAvg = churchYearTotals.length
      ? round1(churchYearTotals.reduce((a, b) => a + b, 0) / churchYearTotals.length)
      : 0;

    let fellowshipStats = null;
    if (fellowshipId) {
      const f = FELLOWSHIP_BY_ID.get(Number(fellowshipId));
      if (f) {
        const fNormal = normalRecords
          .filter((r) => r.fellowship_id === f.id)
          .sort((a, b) => b.year - a.year || b.month - a.month || b.week - a.week);

        const recentWeekly = fNormal
          .slice(0, 18)
          .reverse()
          .map((r) => ({
            label: `${r.month}月W${r.week}`,
            fullLabel: `${r.year}年${r.month}月 第${r.week}週`,
            year: r.year,
            month: r.month,
            week: r.week,
            count: r.count,
            note: r.note,
          }));

        const threeYearOverlay = {};
        for (const y of availableYears) threeYearOverlay[y] = Array(12).fill(null);

        for (const acc of fMonthlyAcc.values()) {
          if (acc.fellowshipId !== f.id) continue;
          if (!threeYearOverlay[acc.year]) threeYearOverlay[acc.year] = Array(12).fill(null);
          threeYearOverlay[acc.year][acc.month - 1] = round1(acc.sum / acc.cnt);
        }

        const fTotalCount = fNormal.length;
        const fTotalAtt = fNormal.reduce((s, r) => s + r.count, 0);
        const fOverallAvg = fTotalCount ? round1(fTotalAtt / fTotalCount) : null;
        const fPeak = fTotalCount ? Math.max(...fNormal.map((r) => r.count)) : null;

        const targetYearNorm = fNormal.filter((r) => r.year === targetYear);
        const targetYearAvg = targetYearNorm.length
          ? round1(targetYearNorm.reduce((s, r) => s + r.count, 0) / targetYearNorm.length)
          : null;
        const targetYearPeak = targetYearNorm.length
          ? Math.max(...targetYearNorm.map((r) => r.count))
          : null;

        const lockOverrides = readLockOverrides();
        const recentLogs = records
          .filter((r) => r.fellowship_id === f.id)
          .sort((a, b) => b.year - a.year || b.month - a.month || b.week - a.week)
          .slice(0, 20)
          .map((log) => ({
            ...log,
            isLocked: evaluateMonthLock(log.year, log.month, lockOverrides).isLocked,
          }));

        const badges = [];
        if (fTotalCount >= 50) {
          badges.push({
            id: 'faithful_50',
            icon: 'flame',
            title: '忠心相聚達人',
            desc: `累計記錄 ${fTotalCount} 次聚會`,
          });
        } else if (fTotalCount >= 15) {
          badges.push({
            id: 'steady_15',
            icon: 'sparkles',
            title: '穩定牧養見證',
            desc: `已留下 ${fTotalCount} 次聚會足跡`,
          });
        }
        if (fTotalAtt >= 1000) {
          badges.push({
            id: 'thousand_club',
            icon: 'heart',
            title: '千人主內團契',
            desc: `三年累計 ${fTotalAtt.toLocaleString()} 人次相聚`,
          });
        }
        if (targetYearPeak && targetYearPeak >= (fOverallAvg || 0) * 1.15) {
          badges.push({
            id: 'peak_moment',
            icon: 'trophy',
            title: `${targetYear} 喜樂高峰`,
            desc: `單週最高達 ${targetYearPeak} 人齊聚`,
          });
        }
        const yearsActive = Object.values(threeYearOverlay).filter((arr) =>
          arr.some((v) => v !== null)
        ).length;
        if (yearsActive >= 3) {
          badges.push({
            id: 'three_years',
            icon: 'award',
            title: '三年同行見證',
            desc: '連續 2024–2026 持續記錄團契成長',
          });
        } else {
          badges.push({
            id: 'new_seed',
            icon: 'sprout',
            title: '新苗茁壯成長',
            desc: '在主愛中穩步建立團契群體',
          });
        }

        fellowshipStats = {
          fellowship: f,
          summary: {
            gatheringCount: fTotalCount,
            totalAttendees: fTotalAtt,
            overallAvg: fOverallAvg,
            peakCount: fPeak,
            targetYearAvg,
            targetYearGatherings: targetYearNorm.length,
            targetYearPeak,
          },
          recentWeekly,
          threeYearOverlay,
          badges,
          recentLogs,
        };
      }
    }

    return {
      availableYears,
      targetYear,
      latestActiveYm,
      community: {
        totalGatherings,
        totalPersonTimes,
        churchYearAvg,
        activeFellowships: activeIds.size,
        latestMonthReported,
        zoneAverages,
      },
      churchMonthlySeries,
      yearZoneBars,
      fellowshipStats,
    };
  },

  async adminLogin(passcode) {
    const clean = String(passcode || '').trim();
    const superPass = getStoredSuperPasscode();
    const adminPass = getStoredPasscode();
    if (clean && clean === superPass) {
      return { ok: true, token: makeLocalToken('super_admin', superPass), role: 'super_admin' };
    }
    if (clean && clean === adminPass) {
      return { ok: true, token: makeLocalToken('admin', adminPass), role: 'admin' };
    }
    const err = new Error('管理員密碼不正確，請再試一次。');
    err.status = 401;
    throw err;
  },

  async adminVerify() {
    const role = checkAdminAuth();
    return { ok: true, role };
  },

  async adminChangePasscode(newPasscode, targetRole = 'admin') {
    checkSuperAdminAuth();
    const safeTarget = targetRole === 'super_admin' ? 'super_admin' : 'admin';
    const clean = String(newPasscode || '').trim();
    if (clean.length < 4) {
      throw new Error('新密碼長度必須至少為 4 個字元');
    }
    if (clean.length > 64) {
      throw new Error('新密碼長度不可超過 64 個字元');
    }
    if (safeTarget === 'admin') {
      if (clean === getStoredSuperPasscode()) {
        throw new Error('一般管理員密碼不可與總管理員密碼相同，以免混淆權限。');
      }
      localStorage.setItem(PASSCODE_KEY, clean);
      return {
        ok: true,
        targetRole: 'admin',
        message: '一般管理員密碼已成功更新（已儲存於此裝置瀏覽器）',
      };
    }
    if (clean === getStoredPasscode()) {
      throw new Error('總管理員密碼不可與一般管理員密碼相同，以免混淆權限。');
    }
    localStorage.setItem(SUPER_PASSCODE_KEY, clean);
    return {
      ok: true,
      targetRole: 'super_admin',
      token: makeLocalToken('super_admin', clean),
      message: '總管理員密碼已成功更新（已儲存於此裝置瀏覽器）',
    };
  },

  async getAdminAnalytics({ mode = 'yoy_25_26', zone = 'all' } = {}) {
    checkAdminAuth();
    const records = getAllRecords().filter((r) => r.status === 'normal' && r.count !== null);

    const fMonthly = new Map();
    for (const r of records) {
      const k = `${r.fellowship_id}-${r.year}-${r.month}`;
      if (!fMonthly.has(k)) {
        fMonthly.set(k, { fellowship_id: r.fellowship_id, year: r.year, month: r.month, sum: 0, cnt: 0 });
      }
      const x = fMonthly.get(k);
      x.sum += r.count;
      x.cnt += 1;
    }

    const byFellowship = new Map();
    for (const x of fMonthly.values()) {
      if (!byFellowship.has(x.fellowship_id)) byFellowship.set(x.fellowship_id, []);
      byFellowship.get(x.fellowship_id).push({ year: x.year, month: x.month, m_avg: x.sum / x.cnt });
    }

    const calcYearAvg = (rows, y, maxMonth = 12) => {
      const filtered = rows.filter((r) => r.year === y && r.month <= maxMonth);
      if (!filtered.length) return null;
      return round1(filtered.reduce((s, r) => s + r.m_avg, 0) / filtered.length);
    };

    const calcPeriodAvg = (rows, yearMonths) => {
      const set = new Set(yearMonths.map(([y, m]) => `${y}-${m}`));
      const filtered = rows.filter((r) => set.has(`${r.year}-${r.month}`));
      if (!filtered.length) return null;
      return round1(filtered.reduce((s, r) => s + r.m_avg, 0) / filtered.length);
    };

    const matrix = FELLOWSHIPS.filter((f) => zone === 'all' || f.zone === zone).map((f) => {
      const rows = byFellowship.get(f.id) || [];
      const avg2024 = calcYearAvg(rows, 2024);
      const avg2025 = calcYearAvg(rows, 2025);
      const avg2026 = calcYearAvg(rows, 2026);
      const avg2025JanNov = calcYearAvg(rows, 2025, 11);
      const avg2026JanNov = calcYearAvg(rows, 2026, 11);
      const recent3m = calcPeriodAvg(rows, [[2026, 9], [2026, 10], [2026, 11]]);
      const prev3m = calcPeriodAvg(rows, [[2026, 6], [2026, 7], [2026, 8]]);
      const monthsReported2026 = rows.filter((r) => r.year === 2026).length;

      let baseVal = null;
      let currVal = null;
      let comparisonLabel = '';

      if (mode === 'yoy_25_26') {
        baseVal = avg2025;
        currVal = avg2026;
        comparisonLabel = '2025 全年 vs 2026 迄今';
      } else if (mode === 'yoy_24_26') {
        baseVal = avg2024;
        currVal = avg2026;
        comparisonLabel = '2024 全年 vs 2026 迄今';
      } else if (mode === 'recent_3m') {
        baseVal = prev3m;
        currVal = recent3m;
        comparisonLabel = '2026 6–8月 vs 9–11月';
      } else {
        baseVal = avg2025JanNov;
        currVal = avg2026JanNov;
        comparisonLabel = '2025 vs 2026（1–11月同期）';
      }

      const delta = baseVal !== null && currVal !== null ? round1(currVal - baseVal) : null;
      const pctChange =
        baseVal !== null && baseVal > 0 && currVal !== null
          ? round1(((currVal - baseVal) / baseVal) * 100)
          : null;

      let healthStatus = 'stable';
      if (!f.isActive) healthStatus = 'archived';
      else if (baseVal === null && currVal !== null) healthStatus = 'new';
      else if (pctChange !== null && pctChange >= 10) healthStatus = 'growing';
      else if (pctChange !== null && pctChange <= -15) healthStatus = 'needs_care';
      else if (pctChange !== null && pctChange <= -5) healthStatus = 'watch';

      return {
        id: f.id,
        name: f.name,
        zone: f.zone,
        isActive: f.isActive,
        avg2024,
        avg2025,
        avg2026,
        recent3m,
        prev3m,
        monthsReported2026,
        baseVal,
        currVal,
        delta,
        pctChange,
        healthStatus,
        comparisonLabel,
      };
    });

    const comparable = matrix.filter((m) => m.isActive && m.pctChange !== null && m.delta !== null);
    const topGrowing = [...comparable].filter((m) => m.delta > 0).sort((a, b) => b.pctChange - a.pctChange).slice(0, 8);
    const topGrowingByHeadcount = [...comparable].filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 8);
    const topDeclining = [...comparable].filter((m) => m.delta < 0).sort((a, b) => a.pctChange - b.pctChange).slice(0, 8);
    const topDecliningByHeadcount = [...comparable].filter((m) => m.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 8);
    const careWatchlist = matrix.filter(
      (m) => m.isActive && ((m.pctChange !== null && m.pctChange <= -12) || m.monthsReported2026 <= 6)
    );

    const zoneSummary = ZONES.map((z) => {
      const items = matrix.filter((m) => m.zone === z && m.isActive);
      const sum24 = round1(items.reduce((s, i) => s + (i.avg2024 || 0), 0));
      const sum25 = round1(items.reduce((s, i) => s + (i.avg2025 || 0), 0));
      const sum26 = round1(items.reduce((s, i) => s + (i.avg2026 || 0), 0));
      const pct2526 = sum25 > 0 ? round1(((sum26 - sum25) / sum25) * 100) : null;
      return { zone: z, count: items.length, sum24, sum25, sum26, pct2526 };
    });

    return {
      mode,
      zone,
      overview: {
        totalActive: matrix.filter((m) => m.isActive).length,
        growingCount: comparable.filter((m) => m.pctChange >= 5).length,
        stableCount: comparable.filter((m) => m.pctChange > -10 && m.pctChange < 5).length,
        needsCareCount: comparable.filter((m) => m.pctChange <= -10).length,
        newCount: matrix.filter((m) => m.healthStatus === 'new').length,
      },
      zoneSummary,
      topGrowing,
      topGrowingByHeadcount,
      topDeclining,
      topDecliningByHeadcount,
      careWatchlist,
      matrix,
    };
  },

  async getAdminMonthlyBoard(year, month) {
    checkAdminAuth();
    const y = Number(year);
    const m = Number(month);
    const activeFellowships = FELLOWSHIPS.filter((f) => f.isActive);
    const map = getAllRecordsMap();

    const rows = activeFellowships.map((f) => {
      const weeks = [1, 2, 3, 4, 5].map((w) => {
        const r = map.get(`${f.id}-${y}-${m}-${w}`);
        return r
          ? { week: w, count: r.count, status: r.status, note: r.note, updatedAt: r.updated_at }
          : { week: w, count: null, status: null, note: '', updatedAt: null };
      });
      const validNums = weeks.filter((w) => w.status === 'normal' && w.count !== null).map((w) => w.count);
      const hasAnyRecord = weeks.some((w) => w.status !== null);
      const avg = validNums.length ? round1(validNums.reduce((a, b) => a + b, 0) / validNums.length) : null;

      return {
        fellowshipId: f.id,
        name: f.name,
        zone: f.zone,
        weeks,
        monthAvg: avg,
        hasAnyRecord,
      };
    });

    const reportedCount = rows.filter((r) => r.hasAnyRecord).length;
    const unreportedList = rows.filter((r) => !r.hasAnyRecord);

    const whatsappReminder =
      unreportedList.length === 0
        ? `平安各位同工及團長！感謝主，${y}年${m}月全部 ${rows.length} 個團契均已報數！願主祝福各團契牧養！`
        : [
            `平安各位同工及團長 🙏`,
            `溫馨提示：${y}年${m}月團契出席人數將於月頭截數，並呈交執事會報告。`,
            `以下團契暫未收到本月紀錄（共 ${unreportedList.length} 團），煩請有空透過網上報數系統填寫，謝謝大家勞苦！`,
            '',
            ...unreportedList.map((u) => `• ${u.name}（${u.zone}區）`),
            '',
            '願主賜福各團契！',
          ].join('\n');

    return {
      year: y,
      month: m,
      totalActive: rows.length,
      reportedCount,
      unreportedCount: unreportedList.length,
      completionRate: rows.length ? Math.round((reportedCount / rows.length) * 100) : 0,
      rows,
      whatsappReminder,
      lockInfo: evaluateMonthLock(y, m, readLockOverrides()),
    };
  },

  async adminSetMonthLock({ year, month, action }) {
    checkAdminAuth();
    const y = Number(year);
    const m = Number(month);
    const overrides = readLockOverrides();
    const key = formatYearMonthKey(y, m);
    if (action === 'unlock') {
      overrides[key] = 'unlocked';
    } else if (action === 'lock') {
      const base = evaluateMonthLock(y, m, {});
      if (base.autoLocked) delete overrides[key];
      else overrides[key] = 'locked';
    } else {
      delete overrides[key];
    }
    writeLockOverrides(overrides);
    return { ok: true, lockInfo: evaluateMonthLock(y, m, overrides) };
  },

  async adminUpdateRecord(payload) {
    checkAdminAuth();
    const { fellowshipId, year, month, week, count, status = 'normal', note = '' } = payload || {};
    const fid = Number(fellowshipId);
    const y = Number(year);
    const m = Number(month);
    const w = Number(week);
    if (!FELLOWSHIP_BY_ID.has(fid) || y < 2020 || y > 2035 || m < 1 || m > 12 || w < 1 || w > 5) {
      throw new Error('參數格式錯誤');
    }
    if (!['normal', 'suspended', 'special', 'clear'].includes(status)) {
      throw new Error('無效的聚會狀態');
    }
    const key = `${fid}-${y}-${m}-${w}`;
    const overrides = readOverrides();

    if (status === 'clear') {
      overrides[key] = null;
    } else {
      let parsedCount = null;
      if (status === 'normal') {
        parsedCount = parseStrictCount(count);
        if (parsedCount === null) {
          throw new Error('請輸入有效的人數（0 至 2000 之間的整數）');
        }
      }
      overrides[key] = {
        fellowship_id: fid,
        year: y,
        month: m,
        week: w,
        count: parsedCount,
        status,
        note: String(note || '').trim().slice(0, 80),
        updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
    }
    writeOverrides(overrides);
    return { ok: true, cleared: status === 'clear' };
  },

  async adminGetSheetTabs() {
    checkAdminAuth();
    throw new Error('線上 Google 表格即時同步需要雲端後端支援，請使用 Cloudflare 雲端正式版網址操作。');
  },

  async adminPreviewSheetSync() {
    checkAdminAuth();
    throw new Error('線上 Google 表格即時同步需要雲端後端支援，請使用 Cloudflare 雲端正式版網址操作。');
  },

  async adminApplySheetSync() {
    checkAdminAuth();
    throw new Error('線上 Google 表格即時同步需要雲端後端支援，請使用 Cloudflare 雲端正式版網址操作。');
  },

  async downloadAdminCsv(year) {
    checkAdminAuth();
    const y = Number(year);
    const map = getAllRecordsMap();
    const header = ['牧區', '團契'];
    for (let m = 1; m <= 12; m++) {
      for (let w = 1; w <= 5; w++) header.push(`${m}月W${w}`);
      header.push(`${m}月平均`);
    }
    header.push('全年平均');

    const lines = [header.map(escapeCsvCell).join(',')];
    for (const f of FELLOWSHIPS) {
      const row = [f.zone, f.name];
      const monthAvgs = [];
      for (let m = 1; m <= 12; m++) {
        const nums = [];
        for (let w = 1; w <= 5; w++) {
          const rec = map.get(`${f.id}-${y}-${m}-${w}`);
          if (!rec) row.push('');
          else if (rec.status === 'normal' && rec.count !== null) {
            row.push(rec.count);
            nums.push(rec.count);
          } else {
            row.push(rec.note || '休團');
          }
        }
        if (nums.length) {
          const mAvg = round1(nums.reduce((a, b) => a + b, 0) / nums.length);
          row.push(mAvg);
          monthAvgs.push(mAvg);
        } else {
          row.push('');
        }
      }
      row.push(
        monthAvgs.length ? round1(monthAvgs.reduce((a, b) => a + b, 0) / monthAvgs.length) : ''
      );
      lines.push(row.map(escapeCsvCell).join(','));
    }

    const csvText = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `大埔浸信會_團契人數_${y}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async downloadAdminXlsx(year, month = null) {
    checkAdminAuth();
    const y = Number(year) || getHongKongToday().year;
    const m = month !== null && month !== undefined && month !== '' ? Number(month) : null;
    const map = getAllRecordsMap();
    const records = [];
    for (const rec of map.values()) {
      if (rec.year !== y) continue;
      if (m !== null && rec.month !== m) continue;
      records.push(rec);
    }

    const xlsxBytes = buildFellowshipWorkbookXlsx({
      year: y,
      month: m,
      fellowships: FELLOWSHIPS,
      records,
    });
    const blob = new Blob([xlsxBytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      m !== null
        ? `大埔浸信會_團契人數_${y}年${m}月.xlsx`
        : `大埔浸信會_團契人數_${y}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async getAdminMonthPasteTsv(year, month) {
    checkAdminAuth();
    const hk = getHongKongToday();
    const y = Number(year) || hk.year;
    const m = Number(month) || hk.month;
    const map = getAllRecordsMap();
    const records = [];
    for (const rec of map.values()) {
      if (rec.year === y && rec.month === m) records.push(rec);
    }
    return {
      ok: true,
      ...buildSingleMonthPasteTsv({
        year: y,
        month: m,
        fellowships: FELLOWSHIPS,
        records,
      }),
    };
  },

  // ==================== 祈禱會本地離線引擎 ====================

  async getPrayerMonth(year, month) {
    const cur = getCurrentPrayerYearMonthWeek();
    const y = Number(year) || cur.year;
    const m = Number(month) || cur.month;
    if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12) {
      throw new Error('祈禱會年月參數格式不正確');
    }
    const map = getAllPrayerRecordsMap();
    const rows = [];
    for (const r of map.values()) {
      if (r.year === y && r.month === m) rows.push(r);
    }
    return {
      ...computePrayerMonthState(y, m, rows),
      currentTarget: {
        year: cur.year,
        month: cur.month,
        week: cur.week,
        wedLabel: cur.weekInfo?.wedLabel || '',
      },
    };
  },

  async submitPrayerAttendance(payload) {
    const { sessionKey, year, month, week, count, status = 'normal', note = '' } = payload || {};
    const y = Number(year);
    const m = Number(month);
    const w = Number(week);
    if (!PRAYER_SESSION_KEYS.includes(sessionKey)) {
      throw new Error('請選擇正確的祈禱會場次');
    }
    if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(w) || w < 1 || w > 5) {
      throw new Error('請選擇正確的年月與週次（第 1–5 週）');
    }
    if (!['normal', 'suspended', 'special', 'clear'].includes(status)) {
      throw new Error('無效的聚會狀態');
    }

    const allMap = getAllPrayerRecordsMap();
    const key = `${sessionKey}-${y}-${m}-${w}`;
    const existed = allMap.has(key);
    const overrides = readPrayerOverrides();

    if (status === 'clear') {
      overrides[key] = null;
    } else {
      let parsedCount = null;
      if (status === 'normal') {
        parsedCount = parseStrictCount(count);
        if (parsedCount === null) {
          throw new Error('請輸入有效的出席人數（0 至 2000 之間的整數）');
        }
      }
      overrides[key] = {
        session_key: sessionKey,
        year: y,
        month: m,
        week: w,
        count: parsedCount,
        status,
        note: String(note || '').trim().slice(0, 80),
        updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
    }
    writePrayerOverrides(overrides);

    const updatedMap = getAllPrayerRecordsMap();
    const rows = [];
    for (const r of updatedMap.values()) {
      if (r.year === y && r.month === m) rows.push(r);
    }
    const verse = PRAYER_BLESSING_VERSES[Math.floor(Math.random() * PRAYER_BLESSING_VERSES.length)];
    return {
      ok: true,
      cleared: status === 'clear',
      isUpdate: existed,
      message: status === 'clear' ? '已清除該週紀錄' : '報數成功，願主祝福你',
      verse,
      monthState: computePrayerMonthState(y, m, rows),
    };
  },

  async getPrayerStats(year = null) {
    const map = getAllPrayerRecordsMap();
    return computePrayerStats(Array.from(map.values()), year);
  },

  async adminUpdatePrayerRecord(payload) {
    checkAdminAuth();
    return this.submitPrayerAttendance(payload);
  },

  async downloadAdminPrayerXlsx(year) {
    checkAdminAuth();
    const hk = getHongKongToday();
    const rawY = Number(year) || hk.year;
    const y = rawY >= 2020 && rawY <= 2035 ? rawY : hk.year;
    const map = getAllPrayerRecordsMap();
    const rows = Array.from(map.values()).filter((r) => r.year === y);
    const xlsxBytes = buildPrayerWorkbookXlsx({ year: y, records: rows });
    const blob = new Blob([xlsxBytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `大埔浸信會_祈禱會人數_${y}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async downloadAdminPrayerCsv(year) {
    checkAdminAuth();
    const hk = getHongKongToday();
    const rawY = Number(year) || hk.year;
    const y = rawY >= 2020 && rawY <= 2035 ? rawY : hk.year;
    const map = getAllPrayerRecordsMap();
    const rows = Array.from(map.values()).filter((r) => r.year === y);
    const csv = buildPrayerCsv({ year: y, records: rows });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `大埔浸信會_祈禱會人數_${y}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async adminGetPrayerSheetTabs() {
    checkAdminAuth();
    throw new Error('線上 Google 試算表同步需要雲端後端支援，請使用 Cloudflare 雲端正式版網址操作。');
  },

  async adminPreviewPrayerSheetSync() {
    checkAdminAuth();
    throw new Error('線上 Google 試算表同步需要雲端後端支援，請使用 Cloudflare 雲端正式版網址操作。');
  },

  async adminApplyPrayerSheetSync() {
    checkAdminAuth();
    throw new Error('線上 Google 試算表同步需要雲端後端支援，請使用 Cloudflare 雲端正式版網址操作。');
  },
};

let BASE_PRAYER_MAP = null;

function getBasePrayerRecordsMap() {
  if (BASE_PRAYER_MAP) return BASE_PRAYER_MAP;
  const map = new Map();
  for (const r of buildPrayerSeedRows()) {
    map.set(`${r.session_key}-${r.year}-${r.month}-${r.week}`, r);
  }
  BASE_PRAYER_MAP = map;
  return map;
}

function readPrayerOverrides() {
  try {
    const raw = localStorage.getItem(PRAYER_OVERRIDES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writePrayerOverrides(obj) {
  try {
    localStorage.setItem(PRAYER_OVERRIDES_KEY, JSON.stringify(obj));
  } catch {
    // ignore
  }
}

function getAllPrayerRecordsMap() {
  const map = new Map(getBasePrayerRecordsMap());
  const overrides = readPrayerOverrides();
  for (const [k, val] of Object.entries(overrides)) {
    if (val === null) map.delete(k);
    else if (val) map.set(k, val);
  }
  return map;
}
