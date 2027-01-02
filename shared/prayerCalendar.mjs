// 大埔浸信會祈禱會週次日期引擎（每週由週三起計）與共用統計運算核心
// 規則（完全對應教會祈禱會人數表）：
//   找出該公曆月內所有的「星期四」，每一個星期四的前一天（星期三）即為該週起計日期。
//   例：2026年1月星期四為 1/1, 8/1, 15/1, 22/1, 29/1 → 週三起計為 31/12, 7/1, 14/1, 21/1, 28/1（5週）
//   例：2027年1月星期四為 7/1, 14/1, 21/1, 28/1 → 週三起計為 6/1, 13/1, 20/1, 27/1（4週）
// 零外部依賴純 ESM，共用給 Cloudflare Workers、Node.js 與瀏覽器端 (localEngine)

import { getHongKongToday } from './monthLock.mjs';

export const PRAYER_SESSIONS = [
  {
    key: 'monthly_big',
    name: '每月大祈禱會',
    shortName: '大祈禱會',
    dayOffset: 0,
    weekdayZh: '週三',
    defaultWeek: 2,
    isBig: true,
    sortOrder: 1,
    color: '#B45309',
    softBg: '#FEF3C7',
    desc: '每月聯合祈禱會（一般於每月第 2 週週三舉行）',
  },
  {
    key: 'wed',
    name: '週三祈禱會',
    shortName: '週三',
    dayOffset: 0,
    weekdayZh: '週三',
    defaultWeek: null,
    isBig: false,
    sortOrder: 2,
    color: '#1F6E5C',
    softBg: '#E6F4F0',
    desc: '逢星期三舉行',
  },
  {
    key: 'thu',
    name: '週四祈禱會',
    shortName: '週四',
    dayOffset: 1,
    weekdayZh: '週四',
    defaultWeek: null,
    isBig: false,
    sortOrder: 3,
    color: '#2563EB',
    softBg: '#EFF6FF',
    desc: '逢星期四舉行',
  },
  {
    key: 'fri',
    name: '週五晚禱會',
    shortName: '週五',
    dayOffset: 2,
    weekdayZh: '週五',
    defaultWeek: null,
    isBig: false,
    sortOrder: 4,
    color: '#7C3AED',
    softBg: '#F5F3FF',
    desc: '逢星期五晚上舉行',
  },
  {
    key: 'sat',
    name: '週六祈禱會',
    shortName: '週六',
    dayOffset: 3,
    weekdayZh: '週六',
    defaultWeek: null,
    isBig: false,
    sortOrder: 5,
    color: '#D97706',
    softBg: '#FFFBEB',
    desc: '逢星期六舉行',
  },
];

export const REGULAR_SESSION_KEYS = ['wed', 'thu', 'fri', 'sat'];
export const PRAYER_SESSION_KEYS = PRAYER_SESSIONS.map((s) => s.key);
export const PRAYER_SESSION_MAP = new Map(PRAYER_SESSIONS.map((s) => [s.key, s]));

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_ZH = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

function round1(val) {
  return val === null || val === undefined || Number.isNaN(Number(val))
    ? null
    : Math.round(Number(val) * 10) / 10;
}

function formatUtcDateParts(ms) {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const weekday = d.getUTCDay();
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    weekday,
    weekdayZh: WEEKDAY_ZH[weekday],
    iso,
    slashLabel: `${day}/${month}`,
    zhDate: `${month}月${day}日`,
    fullLabel: `${month}月${day}日（${WEEKDAY_ZH[weekday]}）`,
  };
}

/**
 * 計算指定年月所有祈禱會週次與「每週週三起計」日期（4 或 5 週）
 */
export function getPrayerMonthWeeks(year, month) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    return [];
  }

  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const thursdays = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const ms = Date.UTC(y, m - 1, d);
    if (new Date(ms).getUTCDay() === 4) {
      thursdays.push(ms);
    }
  }

  return thursdays.map((thuMs, idx) => {
    const week = idx + 1;
    const wedMs = thuMs - DAY_MS;
    const satMs = thuMs + 2 * DAY_MS;
    const tueEndMs = wedMs + 6 * DAY_MS;
    const wed = formatUtcDateParts(wedMs);
    const sat = formatUtcDateParts(satMs);

    const sessionDates = {};
    for (const s of PRAYER_SESSIONS) {
      sessionDates[s.key] = formatUtcDateParts(wedMs + s.dayOffset * DAY_MS);
    }

    return {
      week,
      wedMs,
      tueEndMs,
      wedYear: wed.year,
      wedMonth: wed.month,
      wedDay: wed.day,
      wedIso: wed.iso,
      wedLabel: wed.slashLabel, // 如 "31/12"、"6/1"
      weekHeader: `Week ${week} (${wed.slashLabel})`,
      zhLabel: `第 ${week} 週（${wed.slashLabel} 週三起）`,
      shortLabel: `第${week}週 · ${wed.slashLabel}`,
      rangeLabel: `${wed.slashLabel}–${sat.slashLabel}`,
      sessionDates,
    };
  });
}

/**
 * 根據香港時間今天，自動定位所屬的祈禱會年月與週次（含跨月週三起計處理，嚴格以毫秒數運算）
 */
export function getCurrentPrayerYearMonthWeek(now = Date.now()) {
  const ms = now instanceof Date ? now.getTime() : Number(now);
  const hk = getHongKongToday(Number.isFinite(ms) ? ms : Date.now());
  const todayUtcMs = Date.UTC(hk.year, hk.month - 1, hk.day);

  // 檢查當月、下月、上月（處理月底星期三歸屬下月第 1 週的邊界）
  const prevM = hk.month === 1 ? { year: hk.year - 1, month: 12 } : { year: hk.year, month: hk.month - 1 };
  const nextM = hk.month === 12 ? { year: hk.year + 1, month: 1 } : { year: hk.year, month: hk.month + 1 };
  const candidates = [{ year: hk.year, month: hk.month }, nextM, prevM];

  for (const cand of candidates) {
    const weeks = getPrayerMonthWeeks(cand.year, cand.month);
    for (const w of weeks) {
      if (todayUtcMs >= w.wedMs && todayUtcMs <= w.tueEndMs) {
        return {
          year: cand.year,
          month: cand.month,
          week: w.week,
          weekInfo: w,
          hkToday: hk,
        };
      }
    }
  }

  const fallbackWeeks = getPrayerMonthWeeks(hk.year, hk.month);
  return {
    year: hk.year,
    month: hk.month,
    week: 1,
    weekInfo: fallbackWeeks[0] || null,
    hkToday: hk,
  };
}

/**
 * 計算指定年月的祈禱會完整月報資料（教牧快速報數頁與管理員補錄表共用）
 */
export function computePrayerMonthState(year, month, records = []) {
  const y = Number(year);
  const m = Number(month);
  const baseWeeks = getPrayerMonthWeeks(y, m);
  const recMap = new Map();
  let maxRecWeek = baseWeeks.length;

  for (const r of records) {
    const sKey = r.session_key || r.sessionKey;
    const w = Number(r.week);
    if (!PRAYER_SESSION_MAP.has(sKey) || !Number.isInteger(w) || w < 1 || w > 5) continue;
    recMap.set(`${sKey}-${w}`, {
      sessionKey: sKey,
      year: y,
      month: m,
      week: w,
      count: r.count === null || r.count === undefined ? null : Number(r.count),
      status: r.status || 'normal',
      note: r.note || '',
      updatedAt: r.updated_at || r.updatedAt || null,
    });
    if (w > maxRecWeek) maxRecWeek = w;
  }

  // 若歷史數據（例如 2024-06、2025-08 舊制紀錄）在第 5 週仍有數字，補上「舊制第5週」欄避免與下月第1週撞期
  const weeks = [...baseWeeks];
  if (maxRecWeek === 5 && weeks.length === 4) {
    const w4 = weeks[3];
    const extraWedMs = w4.wedMs + 7 * DAY_MS;
    const sessionDates = {};
    for (const s of PRAYER_SESSIONS) {
      sessionDates[s.key] = {
        year: y,
        month: m,
        day: null,
        weekdayZh: s.weekdayZh,
        slashLabel: '舊制W5',
        zhDate: `${m}月舊制第5週`,
        fullLabel: `${m}月舊制第5週（${s.weekdayZh}）`,
      };
    }
    weeks.push({
      week: 5,
      wedMs: extraWedMs,
      tueEndMs: extraWedMs + 6 * DAY_MS,
      wedYear: y,
      wedMonth: m,
      wedDay: null,
      wedIso: '',
      wedLabel: '舊制',
      weekHeader: 'Week 5 (舊制)',
      zhLabel: '第 5 週（舊制紀錄）',
      shortLabel: '第5週 · 舊制',
      rangeLabel: '舊制第5週',
      sessionDates,
      isExtraHistorical: true,
    });
  }

  const rows = PRAYER_SESSIONS.map((session) => {
    const cells = weeks.map((wInfo) => {
      const rec = recMap.get(`${session.key}-${wInfo.week}`);
      const dateInfo = wInfo.sessionDates[session.key];
      return {
        week: wInfo.week,
        wedLabel: wInfo.wedLabel,
        dateLabel: dateInfo ? dateInfo.fullLabel : '',
        slashDate: dateInfo ? dateInfo.slashLabel : '',
        count: rec ? rec.count : null,
        status: rec ? rec.status : null,
        note: rec ? rec.note : '',
        updatedAt: rec ? rec.updatedAt : null,
      };
    });

    const validNums = cells
      .filter((c) => c.status === 'normal' && c.count !== null)
      .map((c) => c.count);
    const monthAvg = validNums.length
      ? round1(validNums.reduce((a, b) => a + b, 0) / validNums.length)
      : null;
    const monthSum = validNums.length ? validNums.reduce((a, b) => a + b, 0) : 0;

    return {
      ...session,
      cells,
      monthAvg,
      monthSum,
      reportedWeeks: cells.filter((c) => c.status !== null).length,
    };
  });

  // 計算每週合計（週間四場 + 大祈禱會）
  const weeklyTotals = weeks.map((wInfo, idx) => {
    let regularTotal = 0;
    let regularReported = 0;
    let bigCount = 0;
    let hasBig = false;
    for (const row of rows) {
      const cell = row.cells[idx];
      if (cell && cell.status === 'normal' && cell.count !== null) {
        if (row.isBig) {
          bigCount += cell.count;
          hasBig = true;
        } else {
          regularTotal += cell.count;
          regularReported += 1;
        }
      }
    }
    const hasAny = regularReported > 0 || hasBig;
    return {
      week: wInfo.week,
      wedLabel: wInfo.wedLabel,
      regularTotal: regularReported > 0 ? regularTotal : null,
      regularReported,
      bigCount: hasBig ? bigCount : null,
      hasAny,
      allTotal: hasAny ? regularTotal + bigCount : null,
    };
  });

  const regAvgRows = rows.filter((r) => !r.isBig && r.monthAvg !== null);
  const regularAvgSum = regAvgRows.length
    ? round1(regAvgRows.reduce((acc, r) => acc + r.monthAvg, 0))
    : null;
  const bigRow = rows.find((r) => r.key === 'monthly_big');
  const monthlyBigAvg = bigRow ? bigRow.monthAvg : null;
  const filledCount = rows.reduce((acc, r) => acc + r.reportedWeeks, 0);

  return {
    year: y,
    month: m,
    sessions: PRAYER_SESSIONS,
    weeks: weeks.map(({ wedMs, tueEndMs, ...rest }) => rest),
    rows,
    weeklyTotals,
    summary: {
      regularAvgSum,
      monthlyBigAvg,
      filledCount,
      weekCount: weeks.length,
    },
  };
}

/**
 * 計算祈禱會跨年與指定年份統計（教牧祈禱會圖表頁 + 管理員祈禱會統計模組共用）
 */
export function computePrayerStats(allRecords = [], requestedYear = null) {
  const hk = getHongKongToday();
  const normalized = allRecords
    .map((r) => ({
      sessionKey: r.session_key || r.sessionKey,
      year: Number(r.year),
      month: Number(r.month),
      week: Number(r.week),
      count: r.count === null || r.count === undefined ? null : Number(r.count),
      status: r.status || 'normal',
      note: r.note || '',
      updatedAt: r.updated_at || r.updatedAt || null,
    }))
    .filter((r) => PRAYER_SESSION_MAP.has(r.sessionKey) && Number.isInteger(r.year));

  const yearSet = new Set([2024, 2025, 2026]);
  if (hk.year >= 2024) yearSet.add(hk.year);
  for (const r of normalized) yearSet.add(r.year);
  const availableYears = Array.from(yearSet).sort((a, b) => a - b);

  // 預設優先顯示有數據的最新年份（例如若 2027 尚未有紀錄，先看 2026 讓圖表一開即豐富）
  const yearsWithData = Array.from(
    new Set(normalized.filter((r) => r.status === 'normal' && r.count !== null).map((r) => r.year))
  ).sort((a, b) => a - b);
  const defaultYear =
    yearsWithData.length > 0 ? yearsWithData[yearsWithData.length - 1] : availableYears[availableYears.length - 1];

  const targetYear =
    requestedYear && availableYears.includes(Number(requestedYear))
      ? Number(requestedYear)
      : defaultYear;

  const normalRecords = normalized.filter((r) => r.status === 'normal' && r.count !== null);

  // 按 (year, month, sessionKey) 彙總月平均
  const ymSessionAcc = new Map();
  for (const r of normalRecords) {
    const k = `${r.year}-${r.month}-${r.sessionKey}`;
    if (!ymSessionAcc.has(k)) {
      ymSessionAcc.set(k, { sum: 0, cnt: 0, max: r.count });
    }
    const acc = ymSessionAcc.get(k);
    acc.sum += r.count;
    acc.cnt += 1;
    if (r.count > acc.max) acc.max = r.count;
  }

  // 建立指定年份的 12 個月詳細表（對應教會「祈禱會+少崇+兒崇」月均總表）
  const monthlyTable = [];
  for (let m = 1; m <= 12; m++) {
    const row = {
      month: m,
      label: `${m}月`,
      monthly_big: null,
      wed: null,
      thu: null,
      fri: null,
      sat: null,
      regularTotalAvg: null,
      allTotalAvg: null,
    };
    let regSum = 0;
    let hasReg = false;
    for (const s of PRAYER_SESSIONS) {
      const acc = ymSessionAcc.get(`${targetYear}-${m}-${s.key}`);
      if (acc && acc.cnt > 0) {
        const avg = round1(acc.sum / acc.cnt);
        row[s.key] = avg;
        if (!s.isBig) {
          regSum += avg;
          hasReg = true;
        }
      }
    }
    if (hasReg) row.regularTotalAvg = round1(regSum);
    if (hasReg || row.monthly_big !== null) {
      row.allTotalAvg = round1((row.regularTotalAvg || 0) + (row.monthly_big || 0));
    }
    monthlyTable.push(row);
  }

  // 指定年份各場次年度彙總（與歷年對比柱狀圖統一使用各月月均之年度平均，並保留逐次平均參考）
  const sessionSummaries = PRAYER_SESSIONS.map((s) => {
    const yRecs = normalRecords.filter((r) => r.year === targetYear && r.sessionKey === s.key);
    const allRecs = normalRecords.filter((r) => r.sessionKey === s.key);
    const monthAvgs = monthlyTable.map((r) => r[s.key]).filter((v) => v !== null);
    const monthlyMean = monthAvgs.length
      ? round1(monthAvgs.reduce((a, b) => a + b, 0) / monthAvgs.length)
      : null;
    const perSessionMean = yRecs.length
      ? round1(yRecs.reduce((a, b) => a + b.count, 0) / yRecs.length)
      : null;
    return {
      key: s.key,
      name: s.name,
      shortName: s.shortName,
      isBig: s.isBig,
      color: s.color,
      softBg: s.softBg,
      targetYearCount: yRecs.length,
      targetYearAvg: monthlyMean,
      targetYearPerSessionAvg: perSessionMean,
      targetYearMonthlyAvg: monthlyMean,
      targetYearPeak: yRecs.length ? Math.max(...yRecs.map((r) => r.count)) : null,
      totalGatherings: allRecs.length,
    };
  });

  // 三年／歷年年度對比（每年各場次平均＋週間四場合計＋大祈禱會平均）
  const yearlyComparison = availableYears.map((y) => {
    const bySession = {};
    let regMonthlyAvgSum = 0;
    let hasAny = false;
    for (const s of PRAYER_SESSIONS) {
      const mVals = [];
      for (let m = 1; m <= 12; m++) {
        const acc = ymSessionAcc.get(`${y}-${m}-${s.key}`);
        if (acc && acc.cnt > 0) mVals.push(acc.sum / acc.cnt);
      }
      const avg = mVals.length ? round1(mVals.reduce((a, b) => a + b, 0) / mVals.length) : null;
      bySession[s.key] = avg;
      if (avg !== null) {
        hasAny = true;
        if (!s.isBig) regMonthlyAvgSum += avg;
      }
    }
    const yAll = normalRecords.filter((r) => r.year === y);
    return {
      year: y,
      hasData: hasAny,
      gatherings: yAll.length,
      personTimes: yAll.reduce((a, b) => a + b.count, 0),
      ...bySession,
      regularWeeklyAvgSum: hasAny ? round1(regMonthlyAvgSum) : null,
    };
  });

  // 三年每月大祈禱會 & 週間四場合計折線對比
  const threeYearBigSeries = {};
  const threeYearRegularSeries = {};
  for (const y of availableYears) {
    threeYearBigSeries[y] = Array(12).fill(null);
    threeYearRegularSeries[y] = Array(12).fill(null);
    for (let m = 1; m <= 12; m++) {
      const bigAcc = ymSessionAcc.get(`${y}-${m}-monthly_big`);
      if (bigAcc && bigAcc.cnt > 0) {
        threeYearBigSeries[y][m - 1] = round1(bigAcc.sum / bigAcc.cnt);
      }
      let regSum = 0;
      let hasReg = false;
      for (const k of REGULAR_SESSION_KEYS) {
        const acc = ymSessionAcc.get(`${y}-${m}-${k}`);
        if (acc && acc.cnt > 0) {
          regSum += acc.sum / acc.cnt;
          hasReg = true;
        }
      }
      if (hasReg) threeYearRegularSeries[y][m - 1] = round1(regSum);
    }
  }

  // 最近 16 週週間四場總出席走勢（方便教牧即時察看近期脈搏）
  const weekBuckets = new Map();
  for (const r of normalRecords) {
    if (r.sessionKey === 'monthly_big') continue;
    const wkKey = `${r.year}-${String(r.month).padStart(2, '0')}-${r.week}`;
    if (!weekBuckets.has(wkKey)) {
      const wList = getPrayerMonthWeeks(r.year, r.month);
      const wInfo = wList.find((w) => w.week === r.week);
      weekBuckets.set(wkKey, {
        sortKey: r.year * 1000 + r.month * 10 + r.week,
        year: r.year,
        month: r.month,
        week: r.week,
        wedLabel: wInfo ? wInfo.wedLabel : `W${r.week}`,
        label: wInfo ? `${r.month}月(${wInfo.wedLabel})` : `${r.month}月W${r.week}`,
        regularTotal: 0,
        wed: null,
        thu: null,
        fri: null,
        sat: null,
      });
    }
    const b = weekBuckets.get(wkKey);
    b[r.sessionKey] = r.count;
    b.regularTotal += r.count;
  }

  const recentWeekly = Array.from(weekBuckets.values())
    .sort((a, b) => a.sortKey - b.sortKey)
    .slice(-16);

  const targetBigSummary = sessionSummaries.find((s) => s.key === 'monthly_big');
  const targetRegRows = monthlyTable.filter((r) => r.regularTotalAvg !== null);
  const targetRegularAvg = targetRegRows.length
    ? round1(targetRegRows.reduce((a, b) => a + b.regularTotalAvg, 0) / targetRegRows.length)
    : null;
  const targetYearRecords = normalRecords.filter((r) => r.year === targetYear);

  return {
    availableYears,
    targetYear,
    sessions: PRAYER_SESSIONS,
    kpis: {
      monthlyBigAvg: targetBigSummary?.targetYearAvg ?? null,
      monthlyBigPeak: targetBigSummary?.targetYearPeak ?? null,
      monthlyBigCount: targetBigSummary?.targetYearCount ?? 0,
      regularWeeklyAvg: targetRegularAvg,
      targetYearGatherings: targetYearRecords.length,
      targetYearPersonTimes: targetYearRecords.reduce((a, b) => a + b.count, 0),
      allTimeGatherings: normalRecords.length,
      allTimePersonTimes: normalRecords.reduce((a, b) => a + b.count, 0),
    },
    sessionSummaries,
    monthlyTable,
    yearlyComparison,
    threeYearBigSeries,
    threeYearRegularSeries,
    recentWeekly,
  };
}
