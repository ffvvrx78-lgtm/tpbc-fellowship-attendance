import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  TrendingUp,
  Users,
  CalendarDays,
  Sparkles,
  BarChart3,
  Table2,
} from 'lucide-react';
import { api } from '../api.js';
import ResponsiveChart from './ResponsiveChart.jsx';

const YEAR_PALETTE = {
  2024: { border: '#94A3B8', bg: 'rgba(148,163,184,0.12)', bar: '#94A3B8' },
  2025: { border: '#2563EB', bg: 'rgba(37,99,235,0.10)', bar: '#3B82F6' },
  2026: { border: '#1F6E5C', bg: 'rgba(31,110,92,0.14)', bar: '#1F6E5C' },
  2027: { border: '#D97706', bg: 'rgba(217,119,6,0.14)', bar: '#D97706' },
};

function getYearStyle(year, idx) {
  if (YEAR_PALETTE[year]) return YEAR_PALETTE[year];
  const fallback = [
    { border: '#7C3AED', bg: 'rgba(124,58,237,0.12)', bar: '#7C3AED' },
    { border: '#0D9488', bg: 'rgba(13,148,136,0.12)', bar: '#0D9488' },
  ];
  return fallback[idx % fallback.length];
}

export default function PrayerCharts({ refreshSignal = 0 }) {
  const [selectedYear, setSelectedYear] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reqRef = useRef(0);

  const loadStats = useCallback(async (yr) => {
    const id = ++reqRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await api.getPrayerStats(yr);
      if (reqRef.current === id) {
        setStats(data);
      }
    } catch (err) {
      if (reqRef.current === id) setError(err.message || '載入祈禱會統計失敗');
    } finally {
      if (reqRef.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats(selectedYear);
  }, [selectedYear, refreshSignal, loadStats]);

  if (loading && !stats) {
    return (
      <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-8 text-center text-sm text-[#6B7C79]">
        正在載入祈禱會三年統計圖表...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-4 text-sm font-semibold">
        {error}
      </div>
    );
  }

  if (!stats) return null;

  const {
    availableYears = [2024, 2025, 2026],
    targetYear,
    kpis,
    sessionSummaries = [],
    monthlyTable = [],
    yearlyComparison = [],
    threeYearBigSeries = {},
    threeYearRegularSeries = {},
  } = stats;

  const monthLabels = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

  // 圖表 1：每月大祈禱會歷年走勢（獨立座標軸，避免 150 人數值壓扁週間 10-20 人曲線）
  const activeBigYears = availableYears.filter((y) =>
    (threeYearBigSeries[y] || []).some((v) => v !== null)
  );
  const bigChartData = {
    labels: monthLabels,
    datasets: activeBigYears.map((y, idx) => {
      const st = getYearStyle(y, idx);
      const isTarget = y === targetYear;
      return {
        label: `${y} 年`,
        data: threeYearBigSeries[y] || Array(12).fill(null),
        borderColor: st.border,
        backgroundColor: st.bg,
        borderWidth: isTarget ? 3 : 2,
        pointRadius: isTarget ? 4.5 : 3,
        pointHoverRadius: 6,
        spanGaps: true,
        tension: 0.28,
        fill: isTarget,
      };
    }),
  };

  // 圖表 2：指定年份週間四場（週三、週四、週五、週六）月平均走勢
  const regularSessions = sessionSummaries.filter((s) => !s.isBig);
  const hasTargetRegularData = monthlyTable.some((row) => row.regularTotalAvg !== null);
  const regularLinesData = {
    labels: monthLabels,
    datasets: regularSessions.map((s) => ({
      label: s.name,
      data: monthlyTable.map((row) => row[s.key]),
      borderColor: s.color,
      backgroundColor: s.color,
      borderWidth: 2.4,
      pointRadius: 3.5,
      pointHoverRadius: 5.5,
      spanGaps: true,
      tension: 0.28,
      fill: false,
    })),
  };

  // 圖表 3：歷年週間四場總和月均對比（折線）+ 歷年各場次年均（棒形圖，僅含已有週間紀錄之年份）
  const yearsWithRegularData = yearlyComparison.filter(
    (y) => y.wed !== null || y.thu !== null || y.fri !== null || y.sat !== null
  );
  const yearlyBarData = {
    labels: ['週三祈禱會', '週四祈禱會', '週五晚禱會', '週六祈禱會'],
    datasets: yearsWithRegularData.map((yc, idx) => {
      const st = getYearStyle(yc.year, idx);
      return {
        label: `${yc.year} 年均`,
        data: [yc.wed ?? 0, yc.thu ?? 0, yc.fri ?? 0, yc.sat ?? 0],
        backgroundColor: st.bar,
        borderRadius: 8,
        maxBarThickness: 28,
      };
    }),
  };

  const activeRegYears = availableYears.filter((y) =>
    (threeYearRegularSeries[y] || []).some((v) => v !== null)
  );
  const threeYearRegData = {
    labels: monthLabels,
    datasets: activeRegYears.map((y, idx) => {
      const st = getYearStyle(y, idx);
      const isTarget = y === targetYear;
      return {
        label: `${y} 年週間總均`,
        data: threeYearRegularSeries[y] || Array(12).fill(null),
        borderColor: st.border,
        backgroundColor: st.bg,
        borderWidth: isTarget ? 3 : 2,
        pointRadius: isTarget ? 4 : 2.5,
        spanGaps: true,
        tension: 0.3,
        fill: isTarget,
      };
    }),
  };

  const commonLineOpts = (unit = '人') => ({
    plugins: {
      legend: {
        position: 'bottom',
        labels: { boxWidth: 10, usePointStyle: true, padding: 14, font: { size: 11, weight: '600' } },
      },
      tooltip: {
        backgroundColor: '#1E2B2A',
        padding: 10,
        cornerRadius: 10,
        callbacks: {
          label: (ctx) => ` ${ctx.dataset.label}：${ctx.parsed.y ?? '-'} ${unit}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      y: { beginAtZero: true, grid: { color: '#F0ECE4' }, ticks: { font: { size: 11 } } },
    },
  });

  const barOpts = {
    plugins: {
      legend: {
        position: 'bottom',
        labels: { boxWidth: 12, padding: 14, font: { size: 11, weight: '600' } },
      },
      tooltip: {
        backgroundColor: '#1E2B2A',
        padding: 10,
        cornerRadius: 10,
        callbacks: {
          label: (ctx) => ` ${ctx.dataset.label}：${ctx.parsed.y} 人`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11, weight: '600' } } },
      y: { beginAtZero: true, grid: { color: '#F0ECE4' }, ticks: { font: { size: 11 } } },
    },
  };

  return (
    <div className="space-y-4 animate-step-in">
      {/* 年份切換橫列 */}
      <div className="bg-white rounded-[22px] border border-[#E8E3D9] p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <CalendarDays className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#1E2B2A]">祈禱會年度統計總覽</div>
            <div className="text-[11px] text-[#6B7C79]">涵蓋 2024–{availableYears[availableYears.length - 1]} 年完整紀錄</div>
          </div>
        </div>
        <div className="flex items-center gap-1 bg-[#F4F1EA] p-1 rounded-xl">
          {availableYears.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setSelectedYear(y)}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                targetYear === y
                  ? 'bg-[#1F6E5C] text-white shadow-2xs'
                  : 'text-[#5C6E6B] hover:text-[#1E2B2A]'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      </div>

      {/* 核心指標卡片 */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-white rounded-[22px] border border-[#E8E3D9] p-3.5 shadow-2xs">
          <div className="text-[11px] font-bold text-amber-700 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>大祈禱會均數</span>
          </div>
          <div className="font-num text-2xl font-extrabold text-[#1E2B2A] mt-1">
            {kpis?.monthlyBigAvg !== null && kpis?.monthlyBigAvg !== undefined
              ? kpis.monthlyBigAvg
              : '—'}
            <span className="text-xs font-semibold text-[#6B7C79] ml-0.5">人</span>
          </div>
          <div className="text-[10px] text-[#7A8A87] mt-0.5">
            {kpis?.monthlyBigCount ? `共 ${kpis.monthlyBigCount} 次 · 高峰 ${kpis.monthlyBigPeak} 人` : `${targetYear} 年暫無紀錄`}
          </div>
        </div>

        <div className="bg-white rounded-[22px] border border-[#E8E3D9] p-3.5 shadow-2xs">
          <div className="text-[11px] font-bold text-[#1F6E5C] flex items-center gap-1">
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>週間四場週均</span>
          </div>
          <div className="font-num text-2xl font-extrabold text-[#1F6E5C] mt-1">
            {kpis?.regularWeeklyAvg !== null && kpis?.regularWeeklyAvg !== undefined
              ? kpis.regularWeeklyAvg
              : '—'}
            <span className="text-xs font-semibold text-[#6B7C79] ml-0.5">人</span>
          </div>
          <div className="text-[10px] text-[#7A8A87] mt-0.5">週三至週六月均加總</div>
        </div>

        <div className="bg-white rounded-[22px] border border-[#E8E3D9] p-3.5 shadow-2xs">
          <div className="text-[11px] font-bold text-indigo-700 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
            <span>{targetYear} 累計人次</span>
          </div>
          <div className="font-num text-2xl font-extrabold text-[#1E2B2A] mt-1">
            {(kpis?.targetYearPersonTimes || 0).toLocaleString()}
          </div>
          <div className="text-[10px] text-[#7A8A87] mt-0.5">
            共 {kpis?.targetYearGatherings || 0} 場祈禱會
          </div>
        </div>
      </div>

      {/* 各場次年度摘要列（無同工姓名） */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {sessionSummaries.map((s) => (
          <div
            key={s.key}
            className="bg-white rounded-2xl border border-[#EAE4D8] p-3 flex flex-col justify-between"
          >
            <div className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span className="text-xs font-extrabold text-[#1E2B2A] truncate">{s.name}</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-num text-lg font-extrabold text-[#1E2B2A]">
                {s.targetYearAvg !== null ? s.targetYearAvg : '—'}
                <span className="text-[10px] font-semibold text-[#6B7C79] ml-0.5">人/次</span>
              </span>
              <span className="text-[10px] font-semibold text-[#7A8A87]">
                {s.targetYearCount}場
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* 圖表 1：每月大祈禱會歷年走勢 */}
      <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>每月大祈禱會出席走勢（跨年對比）</span>
            </h3>
            <p className="text-[11px] text-[#6B7C79] mt-0.5">
              2024–2025 年為雙月舉行，2026 年起改為每月第 2 週舉行
            </p>
          </div>
        </div>
        <ResponsiveChart type="line" data={bigChartData} options={commonLineOpts('人')} height={220} />
      </div>

      {/* 圖表 2：指定年份週間四場各場月均走勢 */}
      <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs">
        <div className="mb-3">
          <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-[#1F6E5C]" />
            <span>{targetYear} 年週間祈禱會分場月均走勢</span>
          </h3>
          <p className="text-[11px] text-[#6B7C79] mt-0.5">
            週三、週四、週五晚禱會與週六祈禱會每月平均人數變化
          </p>
        </div>
        {hasTargetRegularData ? (
          <ResponsiveChart type="line" data={regularLinesData} options={commonLineOpts('人')} height={230} />
        ) : (
          <div className="py-10 rounded-2xl bg-[#FAF8F4] border border-dashed border-[#DFD8CA] text-center text-xs text-[#6B7C79]">
            {targetYear} 年暫未有週間祈禱會填報紀錄，開始填報後將自動繪製月均曲線。
          </div>
        )}
      </div>

      {/* 圖表 3：歷年各場年均柱狀圖 ＋ 週間四場合計跨年走勢 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs">
          <div className="mb-3">
            <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-indigo-600" />
              <span>歷年週間各場年均人數</span>
            </h3>
            <p className="text-[11px] text-[#6B7C79] mt-0.5">各年份單場月平均對比</p>
          </div>
          <ResponsiveChart type="bar" data={yearlyBarData} options={barOpts} height={210} />
        </div>

        <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs">
          <div className="mb-3">
            <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-amber-600" />
              <span>週間四場合計月均跨年對比</span>
            </h3>
            <p className="text-[11px] text-[#6B7C79] mt-0.5">每週四場祈禱會總平均趨勢</p>
          </div>
          <ResponsiveChart type="line" data={threeYearRegData} options={commonLineOpts('人')} height={210} />
        </div>
      </div>

      {/* 1–12月月均總表（對應「祈禱會+少崇+兒崇」統計格式） */}
      <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs">
        <div className="mb-3">
          <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
            <Table2 className="w-4 h-4 text-[#1F6E5C]" />
            <span>{targetYear} 年每月平均人數總表</span>
          </h3>
          <p className="text-[11px] text-[#6B7C79] mt-0.5">
            自動計算各場次月平均與週間四場合計，方便翻查全年脈絡
          </p>
        </div>
        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs border-collapse min-w-[460px]">
            <thead>
              <tr className="bg-[#F4F1EA] text-[#4A5B58]">
                <th className="py-2 px-2 text-left rounded-l-xl font-bold">月份</th>
                <th className="py-2 px-2 text-center font-bold text-amber-800">大祈禱會</th>
                <th className="py-2 px-2 text-center font-bold">週三</th>
                <th className="py-2 px-2 text-center font-bold">週四</th>
                <th className="py-2 px-2 text-center font-bold">週五</th>
                <th className="py-2 px-2 text-center font-bold">週六</th>
                <th className="py-2 px-2 text-right rounded-r-xl font-extrabold text-[#1F6E5C]">週間合計</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              {monthlyTable.map((row) => (
                <tr key={row.month} className="hover:bg-[#FAF8F4]">
                  <td className="py-2 px-2 font-bold text-[#1E2B2A]">{row.label}</td>
                  <td className="py-2 px-2 text-center font-num font-bold text-amber-800">
                    {row.monthly_big ?? '—'}
                  </td>
                  <td className="py-2 px-2 text-center font-num text-[#364745]">{row.wed ?? '—'}</td>
                  <td className="py-2 px-2 text-center font-num text-[#364745]">{row.thu ?? '—'}</td>
                  <td className="py-2 px-2 text-center font-num text-[#364745]">{row.fri ?? '—'}</td>
                  <td className="py-2 px-2 text-center font-num text-[#364745]">{row.sat ?? '—'}</td>
                  <td className="py-2 px-2 text-right font-num font-extrabold text-[#1F6E5C]">
                    {row.regularTotalAvg ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
