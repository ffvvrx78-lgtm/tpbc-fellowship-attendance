import { getDb, getSetting, setSetting } from './db.mjs';
import {
  MONTH_LOCK_SETTINGS_KEY,
  formatYearMonthKey,
  getHongKongToday,
  escapeCsvCell,
  parseLockOverrides,
  evaluateMonthLock,
} from '../shared/monthLock.mjs';

export function getMonthLockOverrides() {
  return parseLockOverrides(getSetting(MONTH_LOCK_SETTINGS_KEY));
}

export function getMonthLockInfo(year, month) {
  return evaluateMonthLock(year, month, getMonthLockOverrides());
}

export function setMonthLockOverride(year, month, action) {
  const overrides = getMonthLockOverrides();
  const key = formatYearMonthKey(year, month);
  if (action === 'unlock') {
    overrides[key] = 'unlocked';
  } else if (action === 'lock') {
    const base = evaluateMonthLock(year, month, {});
    if (base.autoLocked) delete overrides[key];
    else overrides[key] = 'locked';
  } else {
    delete overrides[key];
  }
  setSetting(MONTH_LOCK_SETTINGS_KEY, JSON.stringify(overrides));
  return evaluateMonthLock(year, month, overrides);
}

export const ZONES = ['樂齡', '婦女', '成青', '少年'];

function round1(val) {
  return val === null || val === undefined || Number.isNaN(val)
    ? null
    : Math.round(val * 10) / 10;
}

/**
 * 計算特定團契近期報數忠心度與本月進度（正向激勵用，不含跨團契排名）
 */
export function getFellowshipMonthState(fellowshipId, year, month) {
  const db = getDb();
  const fellowship = db
    .prepare('SELECT id, name, zone, is_active FROM fellowships WHERE id = ?')
    .get(fellowshipId);

  if (!fellowship) return null;

  const weekRows = db
    .prepare(`
      SELECT week, count, status, note, updated_at
      FROM attendance_records
      WHERE fellowship_id = ? AND year = ? AND month = ?
      ORDER BY week ASC
    `)
    .all(fellowshipId, year, month);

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

  // 上一次正常聚會人數（作為一鍵填入的溫馨參考）
  const lastNormal = db
    .prepare(`
      SELECT year, month, week, count
      FROM attendance_records
      WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
      ORDER BY year DESC, month DESC, week DESC
      LIMIT 1
    `)
    .get(fellowshipId);

  // 計算最近 12 個有聚會月份的持續參與月數（streak）
  const recentMonths = db
    .prepare(`
      SELECT DISTINCT year, month
      FROM attendance_records
      WHERE fellowship_id = ?
      ORDER BY year DESC, month DESC
      LIMIT 24
    `)
    .all(fellowshipId);

  let consecutiveMonths = 0;
  if (recentMonths.length > 0) {
    let curY = recentMonths[0].year;
    let curM = recentMonths[0].month;
    for (const row of recentMonths) {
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

  // 本月該團契平均人數
  const normalCounts = weekRows
    .filter((r) => r.status === 'normal' && r.count !== null)
    .map((r) => r.count);
  const monthAvg =
    normalCounts.length > 0
      ? round1(normalCounts.reduce((a, b) => a + b, 0) / normalCounts.length)
      : null;

  // 本月全教會已有多少團契報數（正向歸屬感 Social Proof）
  const churchReportedRow = db
    .prepare(`
      SELECT COUNT(DISTINCT ar.fellowship_id) AS cnt
      FROM attendance_records ar
      JOIN fellowships f ON f.id = ar.fellowship_id
      WHERE ar.year = ? AND ar.month = ? AND f.is_active = 1
    `)
    .get(year, month);

  const activeTotalRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM fellowships WHERE is_active = 1')
    .get();

  return {
    fellowship,
    year,
    month,
    weeks,
    reportedWeeksCount: weekRows.length,
    monthAvg,
    lastNormal: lastNormal || null,
    consecutiveMonths,
    churchReportedCount: churchReportedRow ? churchReportedRow.cnt : 0,
    activeFellowshipTotal: activeTotalRow ? activeTotalRow.cnt : 31,
    lockInfo: getMonthLockInfo(year, month),
  };
}

/**
 * 大眾版統計數據（嚴格遵守：正向、鼓舞士氣，絕不暴露個別團契增長/縮減比較排行榜）
 */
export function getPublicStats({ fellowshipId = null, year = null } = {}) {
  const db = getDb();
  const hkToday = getHongKongToday();
  const maxCurYm = hkToday.year * 12 + hkToday.month;

  const availableYears = db
    .prepare('SELECT DISTINCT year FROM attendance_records ORDER BY year ASC')
    .all()
    .map((r) => r.year);

  const nonFutureYears = availableYears.filter((y) => y <= hkToday.year);
  const defaultYear =
    nonFutureYears[nonFutureYears.length - 1] ||
    availableYears[availableYears.length - 1] ||
    hkToday.year;
  const targetYear =
    year && availableYears.includes(Number(year)) ? Number(year) : defaultYear;

  // 1. 全教會各月平均總出席趨勢（依牧區分層，不含個別團契排名）
  const zoneMonthlyRows = db
    .prepare(`
      WITH f_monthly AS (
        SELECT
          ar.year,
          ar.month,
          f.zone,
          f.id AS fellowship_id,
          AVG(ar.count) AS f_avg
        FROM attendance_records ar
        JOIN fellowships f ON f.id = ar.fellowship_id
        WHERE ar.status = 'normal' AND ar.count IS NOT NULL
        GROUP BY ar.year, ar.month, f.id
      )
      SELECT
        year,
        month,
        zone,
        ROUND(SUM(f_avg), 1) AS zone_total,
        COUNT(DISTINCT fellowship_id) AS reporting_fellowships
      FROM f_monthly
      GROUP BY year, month, zone
      ORDER BY year ASC, month ASC
    `)
    .all();

  const ymMap = new Map();
  for (const row of zoneMonthlyRows) {
    const key = `${row.year}-${String(row.month).padStart(2, '0')}`;
    if (!ymMap.has(key)) {
      ymMap.set(key, {
        key,
        year: row.year,
        month: row.month,
        label: `${String(row.year).slice(2)}年${row.month}月`,
        zones: { 樂齡: 0, 婦女: 0, 成青: 0, 少年: 0 },
        zoneReported: { 樂齡: 0, 婦女: 0, 成青: 0, 少年: 0 },
        total: 0,
        reportingFellowships: 0,
      });
    }
    const entry = ymMap.get(key);
    entry.zones[row.zone] = row.zone_total;
    entry.zoneReported[row.zone] = row.reporting_fellowships;
    entry.total = round1(entry.total + row.zone_total);
    entry.reportingFellowships += row.reporting_fellowships;
  }

  const churchMonthlySeries = Array.from(ymMap.values());

  // 目標年度各月四大牧區棒形圖數據 (1-12月)
  const yearZoneBars = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const key = `${targetYear}-${String(m).padStart(2, '0')}`;
    const found = ymMap.get(key);
    return {
      month: m,
      label: `${m}月`,
      樂齡: found ? found.zones['樂齡'] : 0,
      婦女: found ? found.zones['婦女'] : 0,
      成青: found ? found.zones['成青'] : 0,
      少年: found ? found.zones['少年'] : 0,
      total: found ? found.total : 0,
      reportingFellowships: found ? found.reportingFellowships : 0,
      zoneReported: found ? found.zoneReported : { 樂齡: 0, 婦女: 0, 成青: 0, 少年: 0 },
    };
  });

  // 全教會正向社區總覽指標（激勵與感恩，不帶比較壓力）
  const communityTotals = db
    .prepare(`
      SELECT
        COUNT(*) AS total_gatherings,
        COALESCE(SUM(count), 0) AS total_person_times
      FROM attendance_records
      WHERE status = 'normal' AND count IS NOT NULL
    `)
    .get();

  const latestActiveYm = db
    .prepare(`
      SELECT year, month
      FROM attendance_records
      WHERE (year * 12 + month) <= ?
      ORDER BY year DESC, month DESC
      LIMIT 1
    `)
    .get(maxCurYm) || { year: hkToday.year, month: hkToday.month };

  const activeTotal = db
    .prepare('SELECT COUNT(*) AS cnt FROM fellowships WHERE is_active = 1')
    .get().cnt;

  const latestMonthReported = db
    .prepare(`
      SELECT COUNT(DISTINCT ar.fellowship_id) AS cnt
      FROM attendance_records ar
      JOIN fellowships f ON f.id = ar.fellowship_id
      WHERE ar.year = ? AND ar.month = ? AND f.is_active = 1
    `)
    .get(latestActiveYm.year, latestActiveYm.month).cnt;

  // 目標年度各牧區平均人數分佈（依實際有報數月份計平均）
  const zoneAverages = ZONES.map((z) => {
    const vals = yearZoneBars.filter((b) => (b.zoneReported?.[z] || 0) > 0).map((b) => b[z]);
    const avg = vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
    return { zone: z, avg };
  });

  const churchYearMonthlyTotals = yearZoneBars
    .filter((b) => b.reportingFellowships > 0)
    .map((b) => b.total);
  const churchYearAvg = churchYearMonthlyTotals.length
    ? round1(
        churchYearMonthlyTotals.reduce((a, b) => a + b, 0) / churchYearMonthlyTotals.length
      )
    : 0;

  // 2. 若已選擇團契，回傳「自己團契」的專屬成長軌跡與正向徽章（只與自己比較！）
  let fellowshipStats = null;
  if (fellowshipId) {
    const f = db
      .prepare('SELECT id, name, zone, is_active FROM fellowships WHERE id = ?')
      .get(Number(fellowshipId));

    if (f) {
      // 近 18 次有紀錄的週次走勢
      const recentWeekly = db
        .prepare(`
          SELECT year, month, week, count, status, note
          FROM attendance_records
          WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
          ORDER BY year DESC, month DESC, week DESC
          LIMIT 18
        `)
        .all(f.id)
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

      // 2024 / 2025 / 2026 三年每月平均對比折線圖（自己跟自己比！）
      const monthlyByYearRows = db
        .prepare(`
          SELECT year, month, ROUND(AVG(count), 1) AS avg_count, COUNT(*) AS weeks_cnt, MAX(count) AS max_count
          FROM attendance_records
          WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
          GROUP BY year, month
          ORDER BY year ASC, month ASC
        `)
        .all(f.id);

      const threeYearOverlay = {};
      for (const y of availableYears) {
        threeYearOverlay[y] = Array(12).fill(null);
      }
      for (const r of monthlyByYearRows) {
        if (!threeYearOverlay[r.year]) threeYearOverlay[r.year] = Array(12).fill(null);
        threeYearOverlay[r.year][r.month - 1] = r.avg_count;
      }

      // 該團契歷年整體正向數據與成就徽章
      const fTotals = db
        .prepare(`
          SELECT
            COUNT(*) AS gathering_count,
            COALESCE(SUM(count), 0) AS total_attendees,
            ROUND(AVG(count), 1) AS overall_avg,
            MAX(count) AS peak_count
          FROM attendance_records
          WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
        `)
        .get(f.id);

      const targetYearTotals = db
        .prepare(`
          SELECT
            COUNT(*) AS gathering_count,
            ROUND(AVG(count), 1) AS year_avg,
            MAX(count) AS year_peak
          FROM attendance_records
          WHERE fellowship_id = ? AND year = ? AND status = 'normal' AND count IS NOT NULL
        `)
        .get(f.id, targetYear);

      const lockOverrides = getMonthLockOverrides();
      const recentLogs = db
        .prepare(`
          SELECT year, month, week, count, status, note, updated_at
          FROM attendance_records
          WHERE fellowship_id = ?
          ORDER BY year DESC, month DESC, week DESC
          LIMIT 20
        `)
        .all(f.id)
        .map((log) => ({
          ...log,
          isLocked: evaluateMonthLock(log.year, log.month, lockOverrides).isLocked,
        }));

      // 正向心理成就徽章（絕不負面評價，肯定忠心與相聚）
      const badges = [];
      if (fTotals.gathering_count >= 50) {
        badges.push({
          id: 'faithful_50',
          icon: 'flame',
          title: '忠心相聚達人',
          desc: `累計記錄 ${fTotals.gathering_count} 次聚會`,
        });
      } else if (fTotals.gathering_count >= 15) {
        badges.push({
          id: 'steady_15',
          icon: 'sparkles',
          title: '穩定牧養見證',
          desc: `已留下 ${fTotals.gathering_count} 次聚會足跡`,
        });
      }
      if (fTotals.total_attendees >= 1000) {
        badges.push({
          id: 'thousand_club',
          icon: 'heart',
          title: '千人主內團契',
          desc: `三年累計 ${fTotals.total_attendees.toLocaleString()} 人次相聚`,
        });
      }
      if (targetYearTotals.year_peak && targetYearTotals.year_peak >= (fTotals.overall_avg || 0) * 1.15) {
        badges.push({
          id: 'peak_moment',
          icon: 'trophy',
          title: `${targetYear} 喜樂高峰`,
          desc: `單週最高達 ${targetYearTotals.year_peak} 人齊聚`,
        });
      }
      const activeYearKeys = Object.entries(threeYearOverlay)
        .filter(([, arr]) => arr.some((v) => v !== null))
        .map(([y]) => Number(y))
        .sort((a, b) => a - b);
      if (activeYearKeys.length >= 3) {
        badges.push({
          id: 'three_years',
          icon: 'award',
          title: `${activeYearKeys.length}年同行見證`,
          desc: `連續 ${activeYearKeys[0]}–${activeYearKeys[activeYearKeys.length - 1]} 持續記錄團契成長`,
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
          gatheringCount: fTotals.gathering_count,
          totalAttendees: fTotals.total_attendees,
          overallAvg: fTotals.overall_avg,
          peakCount: fTotals.peak_count,
          targetYearAvg: targetYearTotals.year_avg,
          targetYearGatherings: targetYearTotals.gathering_count,
          targetYearPeak: targetYearTotals.year_peak,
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
      totalGatherings: communityTotals.total_gatherings,
      totalPersonTimes: communityTotals.total_person_times,
      churchYearAvg,
      activeFellowships: activeTotal,
      latestMonthReported,
      zoneAverages,
    },
    churchMonthlySeries,
    yearZoneBars,
    fellowshipStats,
  };
}

/**
 * 管理員專區數據（僅供驗證後的管理員使用：包含增長最多、縮減最多、全體橫向比較與牧養關懷預警）
 */
export function getAdminAnalytics({ mode = 'yoy_25_26', zone = 'all' } = {}) {
  const db = getDb();
  const hkToday = getHongKongToday();
  const fellowships = db
    .prepare(`
      SELECT id, name, zone, zone_order, sort_order, is_active
      FROM fellowships
      ORDER BY sort_order ASC
    `)
    .all();

  const monthlyRows = db
    .prepare(`
      SELECT fellowship_id, year, month, AVG(count) AS m_avg, COUNT(*) AS w_cnt
      FROM attendance_records
      WHERE status = 'normal' AND count IS NOT NULL
      GROUP BY fellowship_id, year, month
    `)
    .all();

  const anyReportedRows = db
    .prepare('SELECT DISTINCT fellowship_id, year, month FROM attendance_records')
    .all();

  const byFellowship = new Map();
  const ymFellowshipCounts = new Map();
  for (const r of monthlyRows) {
    if (!byFellowship.has(r.fellowship_id)) byFellowship.set(r.fellowship_id, []);
    byFellowship.get(r.fellowship_id).push(r);
    const ymKey = `${r.year}-${String(r.month).padStart(2, '0')}`;
    ymFellowshipCounts.set(ymKey, (ymFellowshipCounts.get(ymKey) || 0) + 1);
  }

  const reportedMonthsByF = new Map();
  for (const r of anyReportedRows) {
    const k = `${r.fellowship_id}-${r.year}`;
    reportedMonthsByF.set(k, (reportedMonthsByF.get(k) || 0) + 1);
  }

  const yearCounts = new Map();
  for (const r of monthlyRows) {
    if (r.year <= hkToday.year) yearCounts.set(r.year, (yearCounts.get(r.year) || 0) + 1);
  }
  const activeYearsDesc = Array.from(yearCounts.entries())
    .filter(([, cnt]) => cnt >= 10)
    .map(([y]) => y)
    .sort((a, b) => b - a);
  const latestYear = activeYearsDesc[0] || hkToday.year;
  const prevYear = latestYear - 1;
  const twoYearsAgo = latestYear - 2;
  const displayYears = [twoYearsAgo, prevYear, latestYear];

  const fullYms = Array.from(ymFellowshipCounts.entries())
    .filter(([, cnt]) => cnt >= 12)
    .map(([k]) => k.split('-').map(Number))
    .filter(([y, m]) => y * 12 + m <= hkToday.year * 12 + hkToday.month)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const recent3mPairs = fullYms.slice(-3);
  const prev3mPairs = fullYms.slice(-6, -3);
  const fmtPairSpan = (pairs) =>
    pairs.length
      ? `${pairs[0][0] === pairs[pairs.length - 1][0] ? `${pairs[0][0]} ` : ''}${pairs[0][1]}–${pairs[pairs.length - 1][1]}月`
      : '—';

  const latestYearFullMonths = fullYms.filter(([y]) => y === latestYear).map(([, m]) => m);
  const samePeriodMaxMonth = latestYearFullMonths.length ? Math.max(...latestYearFullMonths) : 11;
  const minWatchMonths = Math.max(1, Math.floor(samePeriodMaxMonth * 0.55));

  const calcYearAvg = (rows, y, maxMonth = 12) => {
    const filtered = rows.filter((r) => r.year === y && r.month <= maxMonth);
    if (!filtered.length) return null;
    return round1(filtered.reduce((s, r) => s + r.m_avg, 0) / filtered.length);
  };

  const calcPeriodAvg = (rows, yearMonths) => {
    if (!yearMonths.length) return null;
    const set = new Set(yearMonths.map(([y, m]) => `${y}-${m}`));
    const filtered = rows.filter((r) => set.has(`${r.year}-${r.month}`));
    if (!filtered.length) return null;
    return round1(filtered.reduce((s, r) => s + r.m_avg, 0) / filtered.length);
  };

  const matrix = fellowships
    .filter((f) => zone === 'all' || f.zone === zone)
    .map((f) => {
      const rows = byFellowship.get(f.id) || [];
      const avgY0 = calcYearAvg(rows, twoYearsAgo);
      const avgY1 = calcYearAvg(rows, prevYear);
      const avgY2 = calcYearAvg(rows, latestYear);
      const avgPrevSame = calcYearAvg(rows, prevYear, samePeriodMaxMonth);
      const avgCurrSame = calcYearAvg(rows, latestYear, samePeriodMaxMonth);
      const recent3m = calcPeriodAvg(rows, recent3mPairs);
      const prev3m = calcPeriodAvg(rows, prev3mPairs);
      const monthsReportedLatest = reportedMonthsByF.get(`${f.id}-${latestYear}`) || 0;

      let baseVal = null;
      let currVal = null;
      let comparisonLabel = '';

      if (mode === 'yoy_25_26') {
        baseVal = avgY1;
        currVal = avgY2;
        comparisonLabel = `${prevYear} 全年 vs ${latestYear} 迄今`;
      } else if (mode === 'yoy_24_26') {
        baseVal = avgY0;
        currVal = avgY2;
        comparisonLabel = `${twoYearsAgo} 全年 vs ${latestYear} 迄今`;
      } else if (mode === 'recent_3m') {
        baseVal = prev3m;
        currVal = recent3m;
        comparisonLabel = `${fmtPairSpan(prev3mPairs)} vs ${fmtPairSpan(recent3mPairs)}`;
      } else {
        baseVal = avgPrevSame;
        currVal = avgCurrSame;
        comparisonLabel = `${prevYear} vs ${latestYear}（1–${samePeriodMaxMonth}月同期）`;
      }

      const delta =
        baseVal !== null && currVal !== null ? round1(currVal - baseVal) : null;
      const pctChange =
        baseVal !== null && baseVal > 0 && currVal !== null
          ? round1(((currVal - baseVal) / baseVal) * 100)
          : null;

      let healthStatus = 'stable';
      if (!f.is_active) healthStatus = 'archived';
      else if (baseVal === null && currVal !== null) healthStatus = 'new';
      else if (pctChange !== null && pctChange >= 10) healthStatus = 'growing';
      else if (pctChange !== null && pctChange <= -15) healthStatus = 'needs_care';
      else if (pctChange !== null && pctChange <= -5) healthStatus = 'watch';

      return {
        id: f.id,
        name: f.name,
        zone: f.zone,
        isActive: Boolean(f.is_active),
        avg2024: calcYearAvg(rows, 2024),
        avg2025: calcYearAvg(rows, 2025),
        avg2026: calcYearAvg(rows, 2026),
        yearAvgs: { [twoYearsAgo]: avgY0, [prevYear]: avgY1, [latestYear]: avgY2 },
        avgLatest: avgY2,
        recent3m,
        prev3m,
        monthsReported2026: monthsReportedLatest,
        monthsReportedLatest,
        baseVal,
        currVal,
        delta,
        pctChange,
        healthStatus,
        comparisonLabel,
      };
    });

  const comparable = matrix.filter(
    (m) => m.isActive && m.pctChange !== null && m.delta !== null
  );

  const topGrowing = [...comparable]
    .filter((m) => m.delta > 0)
    .sort((a, b) => b.pctChange - a.pctChange)
    .slice(0, 8);

  const topGrowingByHeadcount = [...comparable]
    .filter((m) => m.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 8);

  const topDeclining = [...comparable]
    .filter((m) => m.delta < 0)
    .sort((a, b) => a.pctChange - b.pctChange)
    .slice(0, 8);

  const topDecliningByHeadcount = [...comparable]
    .filter((m) => m.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 8);

  const careWatchlist = matrix.filter(
    (m) =>
      m.isActive &&
      ((m.pctChange !== null && m.pctChange <= -12) || m.monthsReportedLatest <= minWatchMonths)
  );

  const zoneSummary = ZONES.map((z) => {
    const items = matrix.filter((m) => m.zone === z && m.isActive);
    const sumY0 = round1(items.reduce((s, i) => s + (i.yearAvgs[twoYearsAgo] || 0), 0));
    const sumY1 = round1(items.reduce((s, i) => s + (i.yearAvgs[prevYear] || 0), 0));
    const sumY2 = round1(items.reduce((s, i) => s + (i.yearAvgs[latestYear] || 0), 0));
    const pct = sumY1 > 0 ? round1(((sumY2 - sumY1) / sumY1) * 100) : null;
    return { zone: z, count: items.length, sum24: sumY0, sum25: sumY1, sum26: sumY2, pct2526: pct };
  });

  return {
    mode,
    zone,
    years: displayYears,
    latestYear,
    prevYear,
    twoYearsAgo,
    samePeriodMaxMonth,
    minWatchMonths,
    modeLabels: {
      yoy_25_26: `${prevYear} vs ${latestYear}`,
      yoy_24_26: `${twoYearsAgo} vs ${latestYear} (三年)`,
      recent_3m: '近3月 vs 前3月',
      same_period: `1–${samePeriodMaxMonth}月同期`,
    },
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
}

/**
 * 管理員每月截數監察表（對應執事會報告 + WhatsApp 溫馨提醒清單）
 */
export function getAdminMonthlyBoard(year, month) {
  const db = getDb();
  const fellowships = db
    .prepare(`
      SELECT id, name, zone, sort_order
      FROM fellowships
      WHERE is_active = 1
      ORDER BY sort_order ASC
    `)
    .all();

  const records = db
    .prepare(`
      SELECT fellowship_id, week, count, status, note, updated_at
      FROM attendance_records
      WHERE year = ? AND month = ?
    `)
    .all(year, month);

  const recMap = new Map();
  for (const r of records) {
    recMap.set(`${r.fellowship_id}-${r.week}`, r);
  }

  const rows = fellowships.map((f) => {
    const weeks = [1, 2, 3, 4, 5].map((w) => {
      const r = recMap.get(`${f.id}-${w}`);
      return r
        ? { week: w, count: r.count, status: r.status, note: r.note, updatedAt: r.updated_at }
        : { week: w, count: null, status: null, note: '', updatedAt: null };
    });

    const validNums = weeks.filter((w) => w.status === 'normal' && w.count !== null).map((w) => w.count);
    const hasAnyRecord = weeks.some((w) => w.status !== null);
    const avg = validNums.length
      ? round1(validNums.reduce((a, b) => a + b, 0) / validNums.length)
      : null;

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

  // 產生一鍵可複製的 WhatsApp 溫馨提醒訊息
  const whatsappReminder =
    unreportedList.length === 0
      ? `平安各位同工及團長！感謝主，${year}年${month}月全部 ${rows.length} 個團契均已報數！願主祝福各團契牧養！`
      : [
          `平安各位同工及團長 🙏`,
          `溫馨提示：${year}年${month}月團契出席人數將於月頭截數，並呈交執事會報告。`,
          `以下團契暫未收到本月紀錄（共 ${unreportedList.length} 團），煩請有空透過網上報數系統填寫，謝謝大家勞苦！`,
          '',
          ...unreportedList.map((u) => `• ${u.name}（${u.zone}區）`),
          '',
          '願主賜福各團契！',
        ].join('\n');

  return {
    year,
    month,
    totalActive: rows.length,
    reportedCount,
    unreportedCount: unreportedList.length,
    completionRate: rows.length ? Math.round((reportedCount / rows.length) * 100) : 0,
    rows,
    whatsappReminder,
    lockInfo: getMonthLockInfo(year, month),
  };
}

/**
 * 匯出相容教會原有格式嘅全年團契 CSV（含 UTF-8 BOM，Excel 直接打開無亂碼）
 */
export function buildYearlyCsv(year) {
  const db = getDb();
  const fellowships = db
    .prepare(`
      SELECT id, name, zone
      FROM fellowships
      ORDER BY sort_order ASC
    `)
    .all();

  const records = db
    .prepare(`
      SELECT fellowship_id, month, week, count, status, note
      FROM attendance_records
      WHERE year = ?
    `)
    .all(year);

  const map = new Map();
  for (const r of records) {
    map.set(`${r.fellowship_id}-${r.month}-${r.week}`, r);
  }

  const header = ['牧區', '團契'];
  for (let m = 1; m <= 12; m++) {
    for (let w = 1; w <= 5; w++) {
      header.push(`${m}月W${w}`);
    }
    header.push(`${m}月平均`);
  }
  header.push('全年平均');

  const lines = [header.map(escapeCsvCell).join(',')];

  for (const f of fellowships) {
    const row = [f.zone, f.name];
    const monthAvgs = [];
    for (let m = 1; m <= 12; m++) {
      const nums = [];
      for (let w = 1; w <= 5; w++) {
        const rec = map.get(`${f.id}-${m}-${w}`);
        if (!rec) {
          row.push('');
        } else if (rec.status === 'normal' && rec.count !== null) {
          row.push(rec.count);
          nums.push(rec.count);
        } else {
          row.push(rec.note || '休團');
        }
      }
      if (nums.length > 0) {
        const mAvg = round1(nums.reduce((a, b) => a + b, 0) / nums.length);
        row.push(mAvg);
        monthAvgs.push(mAvg);
      } else {
        row.push('');
      }
    }
    const yearAvg =
      monthAvgs.length > 0
        ? round1(monthAvgs.reduce((a, b) => a + b, 0) / monthAvgs.length)
        : '';
    row.push(yearAvg);
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return '\uFEFF' + lines.join('\r\n');
}
