import { BLESSING_VERSES } from '../data/historical-fellowships.mjs';
import {
  MONTH_LOCK_SETTINGS_KEY,
  formatYearMonthKey,
  parseLockOverrides,
  evaluateMonthLock,
} from '../shared/monthLock.mjs';
import {
  DEFAULT_SHEET_URL,
  SHEET_URL_SETTINGS_KEY,
  fetchGoogleSheetTabs,
  fetchAndParseSheetMonth,
  computeSyncDiff,
} from '../shared/sheetSync.mjs';

const ZONES = ['樂齡', '婦女', '成青', '少年'];
const PASSCODE_SALT = 'tpbc-fellowship-2026-salt';
const encoder = new TextEncoder();

function round1(val) {
  return val === null || val === undefined || Number.isNaN(Number(val))
    ? null
    : Math.round(Number(val) * 10) / 10;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function hashPasscode(passcode) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${PASSCODE_SALT}:${passcode}`));
  return bytesToHex(new Uint8Array(digest));
}

function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ba.byteLength !== bb.byteLength) return false;
  return crypto.subtle.timingSafeEqual(ba, bb);
}

async function getSetting(db, key) {
  const row = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first();
  return row ? row.value : null;
}

async function setSetting(db, key, value) {
  await db
    .prepare(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .bind(key, value)
    .run();
}

async function getLockOverrides(db) {
  const raw = await getSetting(db, MONTH_LOCK_SETTINGS_KEY);
  return parseLockOverrides(raw);
}

async function updateMonthLockOverride(db, year, month, action) {
  const overrides = await getLockOverrides(db);
  const key = formatYearMonthKey(year, month);
  if (action === 'unlock') {
    overrides[key] = 'unlocked';
  } else if (action === 'lock') {
    // 若本身已過次月 5 日自動鎖定線，移除解鎖覆寫即可恢復自動鎖定；否則明確手動鎖定
    const base = evaluateMonthLock(year, month, {});
    if (base.autoLocked) delete overrides[key];
    else overrides[key] = 'locked';
  } else {
    delete overrides[key];
  }
  await setSetting(db, MONTH_LOCK_SETTINGS_KEY, JSON.stringify(overrides));
  return evaluateMonthLock(year, month, overrides);
}

async function getOrInitTokenSecret(env) {
  if (env.ADMIN_TOKEN_SECRET) return env.ADMIN_TOKEN_SECRET;
  const existing = await getSetting(env.DB, 'token_secret');
  if (existing) return existing;
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const generated = bytesToHex(randomBytes);
  await env.DB.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)')
    .bind('token_secret', generated)
    .run();
  return (await getSetting(env.DB, 'token_secret')) || generated;
}

async function getHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signAdminToken(env) {
  const secret = await getOrInitTokenSecret(env);
  const payload = JSON.stringify({
    role: 'admin',
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  });
  const encoded = base64UrlEncode(encoder.encode(payload));
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(encoded));
  return `${encoded}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyAdminToken(env, token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return false;
  try {
    const secret = await getOrInitTokenSecret(env);
    const key = await getHmacKey(secret);
    const sigBytes = base64UrlDecode(sig);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(encoded));
    if (!valid) return false;
    const payloadStr = new TextDecoder().decode(base64UrlDecode(encoded));
    const data = JSON.parse(payloadStr);
    return data.role === 'admin' && typeof data.exp === 'number' && data.exp > Date.now();
  } catch {
    return false;
  }
}

async function requireAdmin(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const ok = await verifyAdminToken(env, token);
  if (!ok) {
    return jsonResponse({ error: '需要管理員權限，請先登入管理員專區。' }, 401);
  }
  return null;
}

// ==================== 業務查詢函式（D1 SQLite） ====================

async function getFellowshipMonthState(db, fellowshipId, year, month) {
  const fellowship = await db
    .prepare('SELECT id, name, zone, is_active FROM fellowships WHERE id = ?')
    .bind(fellowshipId)
    .first();
  if (!fellowship) return null;

  const [weekRes, lastNormal, recentMonthsRes, churchReportedRow, activeTotalRow, lockOverrides] =
    await Promise.all([
    db
      .prepare(
        `SELECT week, count, status, note, updated_at
         FROM attendance_records
         WHERE fellowship_id = ? AND year = ? AND month = ?
         ORDER BY week ASC`
      )
      .bind(fellowshipId, year, month)
      .all(),
    db
      .prepare(
        `SELECT year, month, week, count
         FROM attendance_records
         WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
         ORDER BY year DESC, month DESC, week DESC
         LIMIT 1`
      )
      .bind(fellowshipId)
      .first(),
    db
      .prepare(
        `SELECT DISTINCT year, month
         FROM attendance_records
         WHERE fellowship_id = ?
         ORDER BY year DESC, month DESC
         LIMIT 24`
      )
      .bind(fellowshipId)
      .all(),
    db
      .prepare(
        `SELECT COUNT(DISTINCT ar.fellowship_id) AS cnt
         FROM attendance_records ar
         JOIN fellowships f ON f.id = ar.fellowship_id
         WHERE ar.year = ? AND ar.month = ? AND f.is_active = 1`
      )
      .bind(year, month)
      .first(),
    db.prepare('SELECT COUNT(*) AS cnt FROM fellowships WHERE is_active = 1').first(),
    getLockOverrides(db),
  ]);

  const weekRows = weekRes.results || [];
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

  const recentMonths = recentMonthsRes.results || [];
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

  const normalCounts = weekRows
    .filter((r) => r.status === 'normal' && r.count !== null)
    .map((r) => r.count);
  const monthAvg =
    normalCounts.length > 0
      ? round1(normalCounts.reduce((a, b) => a + b, 0) / normalCounts.length)
      : null;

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
    lockInfo: evaluateMonthLock(year, month, lockOverrides),
  };
}

async function getPublicStats(db, { fellowshipId = null, year = null } = {}) {
  const [yearsRes, zoneMonthlyRes, communityTotals, latestActiveYmRow, activeTotalRow] =
    await Promise.all([
      db.prepare('SELECT DISTINCT year FROM attendance_records ORDER BY year ASC').all(),
      db
        .prepare(
          `WITH f_monthly AS (
             SELECT ar.year, ar.month, f.zone, f.id AS fellowship_id, AVG(ar.count) AS f_avg
             FROM attendance_records ar
             JOIN fellowships f ON f.id = ar.fellowship_id
             WHERE ar.status = 'normal' AND ar.count IS NOT NULL
             GROUP BY ar.year, ar.month, f.id
           )
           SELECT year, month, zone, ROUND(SUM(f_avg), 1) AS zone_total, COUNT(DISTINCT fellowship_id) AS reporting_fellowships
           FROM f_monthly
           GROUP BY year, month, zone
           ORDER BY year ASC, month ASC`
        )
        .all(),
      db
        .prepare(
          `SELECT COUNT(*) AS total_gatherings, COALESCE(SUM(count), 0) AS total_person_times
           FROM attendance_records
           WHERE status = 'normal' AND count IS NOT NULL`
        )
        .first(),
      db
        .prepare(
          `SELECT year, month
           FROM attendance_records
           WHERE status = 'normal' AND count IS NOT NULL
           ORDER BY year DESC, month DESC
           LIMIT 1`
        )
        .first(),
      db.prepare('SELECT COUNT(*) AS cnt FROM fellowships WHERE is_active = 1').first(),
    ]);

  const availableYears = (yearsRes.results || []).map((r) => r.year);
  const targetYear =
    year && availableYears.includes(Number(year))
      ? Number(year)
      : availableYears[availableYears.length - 1] || 2026;

  const latestActiveYm = latestActiveYmRow || { year: 2026, month: 12 };
  const latestMonthReportedRow = await db
    .prepare(
      `SELECT COUNT(DISTINCT ar.fellowship_id) AS cnt
       FROM attendance_records ar
       JOIN fellowships f ON f.id = ar.fellowship_id
       WHERE ar.year = ? AND ar.month = ? AND f.is_active = 1`
    )
    .bind(latestActiveYm.year, latestActiveYm.month)
    .first();

  const ymMap = new Map();
  for (const row of zoneMonthlyRes.results || []) {
    const key = `${row.year}-${String(row.month).padStart(2, '0')}`;
    if (!ymMap.has(key)) {
      ymMap.set(key, {
        key,
        year: row.year,
        month: row.month,
        label: `${String(row.year).slice(2)}年${row.month}月`,
        zones: { 樂齡: 0, 婦女: 0, 成青: 0, 少年: 0 },
        total: 0,
        reportingFellowships: 0,
      });
    }
    const entry = ymMap.get(key);
    entry.zones[row.zone] = row.zone_total;
    entry.total = round1(entry.total + row.zone_total);
    entry.reportingFellowships += row.reporting_fellowships;
  }

  const churchMonthlySeries = Array.from(ymMap.values());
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
    };
  });

  const zoneAverages = ZONES.map((z) => {
    const vals = yearZoneBars.map((b) => b[z]).filter((v) => v > 0);
    return { zone: z, avg: vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : 0 };
  });

  const churchYearMonthlyTotals = yearZoneBars.map((b) => b.total).filter((v) => v > 0);
  const churchYearAvg = churchYearMonthlyTotals.length
    ? round1(churchYearMonthlyTotals.reduce((a, b) => a + b, 0) / churchYearMonthlyTotals.length)
    : 0;

  let fellowshipStats = null;
  if (fellowshipId) {
    const f = await db
      .prepare('SELECT id, name, zone, is_active FROM fellowships WHERE id = ?')
      .bind(Number(fellowshipId))
      .first();

    if (f) {
      const [recentWeeklyRes, monthlyByYearRes, fTotals, targetYearTotals, recentLogsRes, lockOverrides] =
        await Promise.all([
          db
            .prepare(
              `SELECT year, month, week, count, status, note
               FROM attendance_records
               WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
               ORDER BY year DESC, month DESC, week DESC
               LIMIT 18`
            )
            .bind(f.id)
            .all(),
          db
            .prepare(
              `SELECT year, month, ROUND(AVG(count), 1) AS avg_count, COUNT(*) AS weeks_cnt, MAX(count) AS max_count
               FROM attendance_records
               WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL
               GROUP BY year, month
               ORDER BY year ASC, month ASC`
            )
            .bind(f.id)
            .all(),
          db
            .prepare(
              `SELECT COUNT(*) AS gathering_count, COALESCE(SUM(count), 0) AS total_attendees, ROUND(AVG(count), 1) AS overall_avg, MAX(count) AS peak_count
               FROM attendance_records
               WHERE fellowship_id = ? AND status = 'normal' AND count IS NOT NULL`
            )
            .bind(f.id)
            .first(),
          db
            .prepare(
              `SELECT COUNT(*) AS gathering_count, ROUND(AVG(count), 1) AS year_avg, MAX(count) AS year_peak
               FROM attendance_records
               WHERE fellowship_id = ? AND year = ? AND status = 'normal' AND count IS NOT NULL`
            )
            .bind(f.id, targetYear)
            .first(),
          db
            .prepare(
              `SELECT year, month, week, count, status, note, updated_at
               FROM attendance_records
               WHERE fellowship_id = ?
               ORDER BY year DESC, month DESC, week DESC
               LIMIT 20`
            )
            .bind(f.id)
            .all(),
          getLockOverrides(db),
        ]);

      const recentWeekly = [...(recentWeeklyRes.results || [])].reverse().map((r) => ({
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
      for (const r of monthlyByYearRes.results || []) {
        if (!threeYearOverlay[r.year]) threeYearOverlay[r.year] = Array(12).fill(null);
        threeYearOverlay[r.year][r.month - 1] = r.avg_count;
      }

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
        recentLogs: (recentLogsRes.results || []).map((log) => ({
          ...log,
          isLocked: evaluateMonthLock(log.year, log.month, lockOverrides).isLocked,
        })),
      };
    }
  }

  return {
    availableYears,
    targetYear,
    latestActiveYm,
    community: {
      totalGatherings: communityTotals?.total_gatherings || 0,
      totalPersonTimes: communityTotals?.total_person_times || 0,
      churchYearAvg,
      activeFellowships: activeTotalRow?.cnt || 31,
      latestMonthReported: latestMonthReportedRow?.cnt || 0,
      zoneAverages,
    },
    churchMonthlySeries,
    yearZoneBars,
    fellowshipStats,
  };
}

async function getAdminAnalytics(db, { mode = 'yoy_25_26', zone = 'all' } = {}) {
  const [fRes, mRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, zone, zone_order, sort_order, is_active
         FROM fellowships
         ORDER BY sort_order ASC`
      )
      .all(),
    db
      .prepare(
        `SELECT fellowship_id, year, month, AVG(count) AS m_avg, COUNT(*) AS w_cnt
         FROM attendance_records
         WHERE status = 'normal' AND count IS NOT NULL
         GROUP BY fellowship_id, year, month`
      )
      .all(),
  ]);

  const fellowships = fRes.results || [];
  const byFellowship = new Map();
  for (const r of mRes.results || []) {
    if (!byFellowship.has(r.fellowship_id)) byFellowship.set(r.fellowship_id, []);
    byFellowship.get(r.fellowship_id).push(r);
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

  const matrix = fellowships
    .filter((f) => zone === 'all' || f.zone === zone)
    .map((f) => {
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
}

async function getAdminMonthlyBoard(db, year, month) {
  const [fRes, recRes, lockOverrides] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, zone, sort_order
         FROM fellowships
         WHERE is_active = 1
         ORDER BY sort_order ASC`
      )
      .all(),
    db
      .prepare(
        `SELECT fellowship_id, week, count, status, note, updated_at
         FROM attendance_records
         WHERE year = ? AND month = ?`
      )
      .bind(year, month)
      .all(),
    getLockOverrides(db),
  ]);

  const recMap = new Map();
  for (const r of recRes.results || []) {
    recMap.set(`${r.fellowship_id}-${r.week}`, r);
  }

  const rows = (fRes.results || []).map((f) => {
    const weeks = [1, 2, 3, 4, 5].map((w) => {
      const r = recMap.get(`${f.id}-${w}`);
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
    lockInfo: evaluateMonthLock(year, month, lockOverrides),
  };
}

async function buildYearlyCsv(db, year) {
  const [fRes, recRes] = await Promise.all([
    db.prepare('SELECT id, name, zone FROM fellowships ORDER BY sort_order ASC').all(),
    db
      .prepare('SELECT fellowship_id, month, week, count, status, note FROM attendance_records WHERE year = ?')
      .bind(year)
      .all(),
  ]);

  const map = new Map();
  for (const r of recRes.results || []) {
    map.set(`${r.fellowship_id}-${r.month}-${r.week}`, r);
  }

  const header = ['牧區', '團契'];
  for (let m = 1; m <= 12; m++) {
    for (let w = 1; w <= 5; w++) header.push(`${m}月W${w}`);
    header.push(`${m}月平均`);
  }
  header.push('全年平均');

  const escapeCsv = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [header.map(escapeCsv).join(',')];
  for (const f of fRes.results || []) {
    const row = [f.zone, f.name];
    const monthAvgs = [];
    for (let m = 1; m <= 12; m++) {
      const nums = [];
      for (let w = 1; w <= 5; w++) {
        const rec = map.get(`${f.id}-${m}-${w}`);
        if (!rec) row.push('');
        else if (rec.status === 'normal' && rec.count !== null) {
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
    row.push(
      monthAvgs.length > 0 ? round1(monthAvgs.reduce((a, b) => a + b, 0) / monthAvgs.length) : ''
    );
    lines.push(row.map(escapeCsv).join(','));
  }

  return '\uFEFF' + lines.join('\r\n');
}

// ==================== Cloudflare Worker Fetch 入口 ====================

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const method = request.method.toUpperCase();

    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not Found', { status: 404 });
    }

    try {
      // 1. GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        const counts = await env.DB.prepare(
          'SELECT (SELECT COUNT(*) FROM fellowships) AS fellowships, (SELECT COUNT(*) FROM attendance_records) AS records'
        ).first();
        return jsonResponse({ ok: true, runtime: 'cloudflare-workers-d1', ...counts });
      }

      // 2. GET /api/fellowships
      if (method === 'GET' && pathname === '/api/fellowships') {
        const includeInactive = searchParams.get('includeInactive') === '1';
        const res = await env.DB.prepare(
          `SELECT id, name, zone, zone_order AS zoneOrder, sort_order AS sortOrder, is_active AS isActive
           FROM fellowships
           ${includeInactive ? '' : 'WHERE is_active = 1'}
           ORDER BY sort_order ASC`
        ).all();

        const rows = (res.results || []).map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
        const grouped = {};
        for (const r of rows) {
          if (!grouped[r.zone]) grouped[r.zone] = [];
          grouped[r.zone].push(r);
        }
        return jsonResponse({ fellowships: rows, grouped });
      }

      // 3. GET /api/fellowships/:id/month
      const monthMatch = pathname.match(/^\/api\/fellowships\/(\d+)\/month$/);
      if (method === 'GET' && monthMatch) {
        const fellowshipId = Number(monthMatch[1]);
        const now = new Date();
        const year = Number(searchParams.get('year')) || now.getFullYear();
        const month = Number(searchParams.get('month')) || now.getMonth() + 1;
        if (!Number.isInteger(fellowshipId) || year < 2020 || year > 2035 || month < 1 || month > 12) {
          return jsonResponse({ error: '參數格式不正確' }, 400);
        }
        const state = await getFellowshipMonthState(env.DB, fellowshipId, year, month);
        if (!state) return jsonResponse({ error: '找不到指定團契' }, 404);
        return jsonResponse(state);
      }

      // 4. POST /api/attendance
      if (method === 'POST' && pathname === '/api/attendance') {
        const body = await request.json().catch(() => ({}));
        const { fellowshipId, year, month, week, count, status = 'normal', note = '' } = body;
        const fid = Number(fellowshipId);
        const y = Number(year);
        const m = Number(month);
        const w = Number(week);

        if (!Number.isInteger(fid) || !Number.isInteger(y) || y < 2020 || y > 2035) {
          return jsonResponse({ error: '請選擇正確的團契與年份' }, 400);
        }
        if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(w) || w < 1 || w > 5) {
          return jsonResponse({ error: '請選擇正確的月份（1–12月）與週次（第1–5週）' }, 400);
        }
        if (!['normal', 'suspended', 'special'].includes(status)) {
          return jsonResponse({ error: '聚會狀態無效' }, 400);
        }

        let parsedCount = null;
        if (status === 'normal') {
          parsedCount = Number(count);
          if (!Number.isInteger(parsedCount) || parsedCount < 0 || parsedCount > 2000) {
            return jsonResponse({ error: '請輸入有效的出席人數（0 至 2000 之間的整數）' }, 400);
          }
        }
        const cleanNote = String(note || '').trim().slice(0, 80);

        const fellowship = await env.DB.prepare('SELECT id, name, zone FROM fellowships WHERE id = ?')
          .bind(fid)
          .first();
        if (!fellowship) return jsonResponse({ error: '找不到指定團契' }, 404);

        // 檢查月份是否已過次月 5 日鎖定（遊客不可報數，管理員可透過後台解鎖）
        const lockOverrides = await getLockOverrides(env.DB);
        const lockInfo = evaluateMonthLock(y, m, lockOverrides);
        if (lockInfo.isLocked) {
          return jsonResponse(
            {
              error: `${y}年${m}月報數已鎖定（截數日：${lockInfo.lockDeadlineLabel}），遊客未能填報或修改；如需補報請聯絡管理員解鎖。`,
              locked: true,
              lockInfo,
            },
            423
          );
        }

        const [prevPeakRow, existing] = await Promise.all([
          env.DB.prepare(
            `SELECT MAX(count) AS peak
             FROM attendance_records
             WHERE fellowship_id = ? AND year = ? AND status = 'normal' AND count IS NOT NULL
               AND NOT (month = ? AND week = ?)`
          )
            .bind(fid, y, m, w)
            .first(),
          env.DB.prepare(
            'SELECT id FROM attendance_records WHERE fellowship_id = ? AND year = ? AND month = ? AND week = ?'
          )
            .bind(fid, y, m, w)
            .first(),
        ]);

        const prevPeak = prevPeakRow && prevPeakRow.peak !== null ? prevPeakRow.peak : null;

        await env.DB.prepare(
          `INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'web')
           ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
             count = excluded.count,
             status = excluded.status,
             note = excluded.note,
             source = 'web',
             updated_at = CURRENT_TIMESTAMP`
        )
          .bind(fid, y, m, w, parsedCount, status, cleanNote)
          .run();

        const updatedState = await getFellowshipMonthState(env.DB, fid, y, m);
        const verse = BLESSING_VERSES[Math.floor(Math.random() * BLESSING_VERSES.length)];
        const isPersonalBest =
          status === 'normal' && parsedCount !== null && prevPeak !== null && parsedCount > prevPeak;

        return jsonResponse({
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
      }

      // 5. GET /api/stats/public
      if (method === 'GET' && pathname === '/api/stats/public') {
        const fellowshipId = searchParams.get('fellowshipId') ? Number(searchParams.get('fellowshipId')) : null;
        const year = searchParams.get('year') ? Number(searchParams.get('year')) : null;
        const data = await getPublicStats(env.DB, { fellowshipId, year });
        return jsonResponse(data);
      }

      // 6. POST /api/admin/login
      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await request.json().catch(() => ({}));
        const { passcode } = body;
        if (!passcode || typeof passcode !== 'string') {
          return jsonResponse({ error: '請輸入管理員密碼' }, 400);
        }
        const storedHash =
          (await getSetting(env.DB, 'admin_passcode_hash')) ||
          (await hashPasscode(env.ADMIN_PASSCODE || 'tpbc2026'));
        const inputHash = await hashPasscode(passcode);
        if (!safeEqualStrings(storedHash, inputHash)) {
          return jsonResponse({ error: '管理員密碼不正確，請再試一次。' }, 401);
        }
        const token = await signAdminToken(env);
        return jsonResponse({ ok: true, token });
      }

      // 7. GET /api/admin/verify
      if (method === 'GET' && pathname === '/api/admin/verify') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        return jsonResponse({ ok: true, role: 'admin' });
      }

      // 8. POST /api/admin/change-passcode
      if (method === 'POST' && pathname === '/api/admin/change-passcode') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const body = await request.json().catch(() => ({}));
        const { newPasscode } = body;
        if (!newPasscode || typeof newPasscode !== 'string' || newPasscode.trim().length < 4) {
          return jsonResponse({ error: '新密碼長度必須至少為 4 個字元' }, 400);
        }
        await setSetting(env.DB, 'admin_passcode_hash', await hashPasscode(newPasscode.trim()));
        return jsonResponse({ ok: true, message: '管理員密碼已成功更新（已即時同步至雲端）' });
      }

      // 9. GET /api/admin/analytics
      if (method === 'GET' && pathname === '/api/admin/analytics') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const mode = searchParams.get('mode') || 'yoy_25_26';
        const zone = searchParams.get('zone') || 'all';
        const data = await getAdminAnalytics(env.DB, { mode, zone });
        return jsonResponse(data);
      }

      // 10. GET /api/admin/monthly-board
      if (method === 'GET' && pathname === '/api/admin/monthly-board') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const now = new Date();
        const year = Number(searchParams.get('year')) || now.getFullYear();
        const month = Number(searchParams.get('month')) || now.getMonth() + 1;
        const data = await getAdminMonthlyBoard(env.DB, year, month);
        return jsonResponse(data);
      }

      // 11. POST /api/admin/month-lock（管理員解鎖／重新鎖定指定報數月份）
      if (method === 'POST' && pathname === '/api/admin/month-lock') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const body = await request.json().catch(() => ({}));
        const y = Number(body.year);
        const m = Number(body.month);
        const action = String(body.action || '');
        if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12) {
          return jsonResponse({ error: '年份或月份格式不正確' }, 400);
        }
        if (!['unlock', 'lock', 'auto'].includes(action)) {
          return jsonResponse({ error: '無效的鎖定操作' }, 400);
        }
        const lockInfo = await updateMonthLockOverride(env.DB, y, m, action);
        return jsonResponse({ ok: true, lockInfo });
      }

      // 12. PUT /api/admin/records
      if (method === 'PUT' && pathname === '/api/admin/records') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const body = await request.json().catch(() => ({}));
        const { fellowshipId, year, month, week, count, status = 'normal', note = '' } = body;
        const fid = Number(fellowshipId);
        const y = Number(year);
        const m = Number(month);
        const w = Number(week);

        if (!Number.isInteger(fid) || !Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(w)) {
          return jsonResponse({ error: '參數格式錯誤' }, 400);
        }

        if (status === 'clear') {
          await env.DB.prepare(
            'DELETE FROM attendance_records WHERE fellowship_id = ? AND year = ? AND month = ? AND week = ?'
          )
            .bind(fid, y, m, w)
            .run();
          return jsonResponse({ ok: true, deleted: true });
        }

        const parsedCount = status === 'normal' ? Number(count) : null;
        if (status === 'normal' && (!Number.isInteger(parsedCount) || parsedCount < 0)) {
          return jsonResponse({ error: '請輸入有效的人數' }, 400);
        }

        await env.DB.prepare(
          `INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'admin')
           ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
             count = excluded.count,
             status = excluded.status,
             note = excluded.note,
             source = 'admin',
             updated_at = CURRENT_TIMESTAMP`
        )
          .bind(fid, y, m, w, parsedCount, status, String(note || '').trim().slice(0, 80))
          .run();

        return jsonResponse({ ok: true });
      }

      // 13. GET /api/admin/sheet-sync/tabs（讀取公開 Google 試算表可見月份工作表清單，免 API Key）
      if (method === 'GET' && pathname === '/api/admin/sheet-sync/tabs') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const storedUrl = (await getSetting(env.DB, SHEET_URL_SETTINGS_KEY)) || DEFAULT_SHEET_URL;
        const targetUrl = (searchParams.get('url') || '').trim() || storedUrl;
        try {
          const { sheetId, tabs } = await fetchGoogleSheetTabs(targetUrl);
          return jsonResponse({ ok: true, sheetUrl: targetUrl, storedUrl, sheetId, tabs });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : '讀取線上試算表工作表清單失敗' },
            400
          );
        }
      }

      // 14. POST /api/admin/sheet-sync/preview（預覽線上試算表與雲端資料庫差異，不寫入）
      if (method === 'POST' && pathname === '/api/admin/sheet-sync/preview') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const body = await request.json().catch(() => ({}));
        const storedUrl = (await getSetting(env.DB, SHEET_URL_SETTINGS_KEY)) || DEFAULT_SHEET_URL;
        const targetUrl = String(body.sheetUrl || '').trim() || storedUrl;
        try {
          const fRes = await env.DB.prepare('SELECT id, name, zone FROM fellowships ORDER BY sort_order ASC').all();
          const parsed = await fetchAndParseSheetMonth({
            sheetUrlOrId: targetUrl,
            gid: body.gid ? String(body.gid) : null,
            sheetName: body.sheetName ? String(body.sheetName) : null,
            year: body.year,
            month: body.month,
            fellowships: fRes.results || [],
          });

          const existingRes = await env.DB.prepare(
            'SELECT fellowship_id, week, count, status, note FROM attendance_records WHERE year = ? AND month = ?'
          )
            .bind(parsed.year, parsed.month)
            .all();

          const existingMap = new Map();
          for (const r of existingRes.results || []) {
            existingMap.set(`${r.fellowship_id}-${r.week}`, r);
          }

          const diff = computeSyncDiff(parsed.parsedRecords, existingMap);
          return jsonResponse({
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
          return jsonResponse(
            { error: err instanceof Error ? err.message : '解析線上試算表失敗' },
            400
          );
        }
      }

      // 15. POST /api/admin/sheet-sync/apply（將線上試算表數據批次寫入雲端 D1）
      if (method === 'POST' && pathname === '/api/admin/sheet-sync/apply') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const body = await request.json().catch(() => ({}));
        const mode = body.mode === 'overwrite' ? 'overwrite' : 'fill_missing';
        const storedUrl = (await getSetting(env.DB, SHEET_URL_SETTINGS_KEY)) || DEFAULT_SHEET_URL;
        const targetUrl = String(body.sheetUrl || '').trim() || storedUrl;

        try {
          const fRes = await env.DB.prepare('SELECT id, name, zone FROM fellowships ORDER BY sort_order ASC').all();
          const parsed = await fetchAndParseSheetMonth({
            sheetUrlOrId: targetUrl,
            gid: body.gid ? String(body.gid) : null,
            sheetName: body.sheetName ? String(body.sheetName) : null,
            year: body.year,
            month: body.month,
            fellowships: fRes.results || [],
          });

          const existingRes = await env.DB.prepare(
            'SELECT fellowship_id, week, count, status, note FROM attendance_records WHERE year = ? AND month = ?'
          )
            .bind(parsed.year, parsed.month)
            .all();

          const existingMap = new Map();
          for (const r of existingRes.results || []) {
            existingMap.set(`${r.fellowship_id}-${r.week}`, r);
          }

          const diff = computeSyncDiff(parsed.parsedRecords, existingMap);
          const toWrite =
            mode === 'overwrite' ? [...diff.toInsert, ...diff.conflicts] : [...diff.toInsert];

          if (targetUrl !== storedUrl && body.saveSheetUrl !== false) {
            await setSetting(env.DB, SHEET_URL_SETTINGS_KEY, targetUrl);
          }

          if (toWrite.length > 0) {
            const upsertStmt = env.DB.prepare(
              `INSERT INTO attendance_records (fellowship_id, year, month, week, count, status, note, source)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'gsheet_sync')
               ON CONFLICT(fellowship_id, year, month, week) DO UPDATE SET
                 count = excluded.count,
                 status = excluded.status,
                 note = excluded.note,
                 source = 'gsheet_sync',
                 updated_at = CURRENT_TIMESTAMP`
            );
            const batchStmts = toWrite.map((rec) =>
              upsertStmt.bind(
                rec.fellowshipId,
                rec.year,
                rec.month,
                rec.week,
                rec.count,
                rec.status,
                rec.note
              )
            );
            await env.DB.batch(batchStmts);
          }

          return jsonResponse({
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
          return jsonResponse(
            { error: err instanceof Error ? err.message : '寫入同步資料失敗' },
            400
          );
        }
      }

      // 16. GET /api/admin/export-csv
      if (method === 'GET' && pathname === '/api/admin/export-csv') {
        const denied = await requireAdmin(request, env);
        if (denied) return denied;
        const year = Number(searchParams.get('year')) || 2026;
        const csv = await buildYearlyCsv(env.DB, year);
        return new Response(csv, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="tpbc-fellowships-${year}.csv"`,
            'Cache-Control': 'no-store',
          },
        });
      }

      return jsonResponse({ error: '找不到指定的 API 路徑' }, 404);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          path: pathname,
          method,
          message: err instanceof Error ? err.message : String(err),
        })
      );
      return jsonResponse({ error: '雲端服務暫時發生錯誤，請稍後再試。' }, 500);
    }
  },
};
