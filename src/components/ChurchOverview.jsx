import React, { useState, useEffect } from 'react';
import {
  Church,
  Users,
  HeartHandshake,
  Sparkles,
  CalendarCheck2,
  Layers,
} from 'lucide-react';
import { api } from '../api.js';
import ResponsiveChart from './ResponsiveChart.jsx';

const ZONE_PALETTE = {
  樂齡: '#D98A2B',
  婦女: '#E07A7A',
  成青: '#1F6E5C',
  少年: '#3B97C9',
};

export default function ChurchOverview() {
  const [stats, setStats] = useState(null);
  const [selectedYear, setSelectedYear] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getPublicStats(selectedYear ? { year: selectedYear } : {})
      .then((data) => {
        if (!cancelled) {
          setStats(data);
          if (!selectedYear && data?.targetYear) setSelectedYear(data.targetYear);
        }
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedYear]);

  if (loading && !stats) {
    return (
      <div className="space-y-4">
        <div className="h-36 rounded-[28px] bg-white border border-[#E8E3D9] animate-pulse" />
        <div className="h-64 rounded-[28px] bg-white border border-[#E8E3D9] animate-pulse" />
      </div>
    );
  }

  const availableYears = stats?.availableYears || [2024, 2025, 2026];
  const displayYear = stats?.targetYear || selectedYear || availableYears[availableYears.length - 1];
  const yearSpanLabel =
    availableYears.length > 1
      ? `${availableYears[0]}–${availableYears[availableYears.length - 1]}`
      : String(displayYear);
  const community = stats?.community || {};
  const series = stats?.churchMonthlySeries || [];
  // 排除尚未截數的過少數據月份以免視覺突然掉落誤導大眾，或於 tooltip 溫馨標註
  const chartSeries = series.filter((s) => s.reportingFellowships >= 12);

  // 圖表 1：全教會三年總出席月趨勢（折線面積圖，只顯示整體合一活力）
  const churchTrendData = {
    labels: chartSeries.map((s) => s.label),
    datasets: [
      {
        label: '全教會團契月均總人數',
        data: chartSeries.map((s) => s.total),
        borderColor: '#1F6E5C',
        backgroundColor: (context) => {
          const { ctx, chartArea } = context.chart;
          if (!chartArea) return 'rgba(31, 110, 92, 0.14)';
          const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          g.addColorStop(0, 'rgba(31, 110, 92, 0.25)');
          g.addColorStop(1, 'rgba(31, 110, 92, 0.01)');
          return g;
        },
        fill: true,
        tension: 0.35,
        borderWidth: 2.8,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        pointBackgroundColor: '#1F6E5C',
      },
    ],
  };

  const churchTrendOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#1E2B2A',
        padding: 10,
        cornerRadius: 12,
        callbacks: {
          label: (ctx) => ` 全教會月均：${ctx.parsed.y} 人`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, font: { size: 11 } },
      },
      y: {
        beginAtZero: false,
        grace: '10%',
        grid: { color: '#F0ECE4' },
        ticks: { font: { size: 11 } },
      },
    },
  };

  // 圖表 2：所選年度四大牧區堆疊棒形圖
  const bars = stats?.yearZoneBars || [];
  const zoneBarData = {
    labels: bars.map((b) => b.label),
    datasets: ['樂齡', '成青', '婦女', '少年'].map((z) => ({
      label: `${z}區`,
      data: bars.map((b) => b[z]),
      backgroundColor: ZONE_PALETTE[z],
      borderRadius: 4,
      maxBarThickness: 22,
    })),
  };

  const zoneBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } },
      },
      tooltip: {
        backgroundColor: '#1E2B2A',
        padding: 10,
        cornerRadius: 12,
      },
    },
    scales: {
      x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 } } },
      y: { stacked: true, beginAtZero: true, grid: { color: '#F0ECE4' }, ticks: { font: { size: 11 } } },
    },
  };

  // 圖表 3：四大牧區人數比例圓環圖
  const zoneAvgs = community.zoneAverages || [];
  const doughnutData = {
    labels: zoneAvgs.map((z) => `${z.zone}區`),
    datasets: [
      {
        data: zoneAvgs.map((z) => z.avg),
        backgroundColor: zoneAvgs.map((z) => ZONE_PALETTE[z.zone]),
        borderColor: '#FFFFFF',
        borderWidth: 3,
      },
    ],
  };

  const reportedRate = community.activeFellowships
    ? Math.round((community.latestMonthReported / community.activeFellowships) * 100)
    : 0;

  return (
    <div className="space-y-4 animate-step-in">
      {/* 教會合一感恩橫幅（正向激勵，沒有個別團契負面比較） */}
      <div className="relative overflow-hidden rounded-[28px] p-5 bg-gradient-to-br from-[#1F6E5C] to-[#164F42] text-white shadow-[0_12px_30px_-12px_rgba(31,110,92,0.55)]">
        <div
          className="absolute -right-10 -bottom-12 w-44 h-44 rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(244,201,93,0.28) 0%, transparent 70%)' }}
        />
        <div className="relative">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-amber-200 text-[11px] font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>大埔浸信會 · 團契合一見證</span>
          </div>
          <h2 className="text-[22px] font-extrabold mt-2.5 tracking-tight">
            主內相聚，彼此建立
          </h2>
          <p className="text-xs text-white/80 mt-1 leading-relaxed">
            每一個數字背後都是一張笑臉與一段生命同行。感謝各團長與同工忠心牧養！
          </p>

          <div className="grid grid-cols-3 gap-2 mt-4">
            <div className="bg-white/12 backdrop-blur-xs rounded-2xl p-2.5 sm:p-3">
              <div className="text-[11px] text-white/75">歷年累計人次</div>
              <div className="text-base sm:text-lg font-extrabold font-num mt-0.5 whitespace-nowrap">
                {(community.totalPersonTimes || 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-white/12 backdrop-blur-xs rounded-2xl p-2.5 sm:p-3">
              <div className="text-[11px] text-white/75">歷年聚會次數</div>
              <div className="text-base sm:text-lg font-extrabold font-num mt-0.5 whitespace-nowrap">
                {(community.totalGatherings || 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-white/12 backdrop-blur-xs rounded-2xl p-2.5 sm:p-3">
              <div className="text-[11px] text-white/75">活躍團契</div>
              <div className="text-base sm:text-lg font-extrabold font-num mt-0.5 whitespace-nowrap">
                {community.activeFellowships || 31} 團
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 最新月份同心報數進度卡 */}
      <div className="bg-white rounded-2xl p-4 border border-[#E8E3D9] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FDF4E7] text-[#D98A2B] flex items-center justify-center shrink-0">
            <CalendarCheck2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#1E2B2A]">
              {stats?.latestActiveYm?.year}年{stats?.latestActiveYm?.month}月 同心報數進度
            </div>
            <p className="text-xs text-[#6B7C79] mt-0.5">
              已有 <span className="font-num font-bold text-[#1F6E5C]">{community.latestMonthReported}</span> / {community.activeFellowships} 個團契完成本月記錄
            </p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <span className="text-xl font-extrabold font-num text-[#1F6E5C]">{reportedRate}%</span>
        </div>
      </div>

      {/* 圖表區 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 全教會歷年總趨勢折線圖 */}
        <div className="min-w-0 overflow-hidden bg-white rounded-[26px] p-5 border border-[#E8E3D9] shadow-2xs">
          <div className="mb-3">
            <h3 className="text-[16px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
              <Church className="w-4 h-4 text-[#1F6E5C]" />
              <span>全教會歷年團契總趨勢</span>
            </h3>
            <p className="text-xs text-[#738481] mt-0.5">
              {yearSpanLabel} 年每月平均總出席人數走勢（已報齊月份）
            </p>
          </div>
          {chartSeries.length > 0 ? (
            <ResponsiveChart type="line" data={churchTrendData} options={churchTrendOptions} height={220} />
          ) : (
            <div className="h-[220px] flex items-center justify-center text-xs text-[#8A9A97]">
              暫未有已截數月份走勢
            </div>
          )}
        </div>

        {/* 四大牧區月度棒形圖 */}
        <div className="min-w-0 overflow-hidden bg-white rounded-[26px] p-5 border border-[#E8E3D9] shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-[16px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#D98A2B]" />
                <span>四大牧區各月分佈</span>
              </h3>
              <p className="text-xs text-[#738481] mt-0.5">
                {displayYear}年樂齡、婦女、成青、少年區平均人數
              </p>
            </div>
            <div className="flex flex-wrap bg-[#F4F1EA] p-0.5 rounded-xl shrink-0">
              {availableYears.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setSelectedYear(y)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold font-num transition ${
                    displayYear === y
                      ? 'bg-white text-[#1F6E5C] shadow-2xs'
                      : 'text-[#6A7B78]'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>
          <ResponsiveChart type="bar" data={zoneBarData} options={zoneBarOptions} height={220} />
        </div>
      </div>

      {/* 四大牧區圓環與溫暖概覽 */}
      <div className="bg-white rounded-[26px] p-5 border border-[#E8E3D9] shadow-2xs">
        <h3 className="text-[16px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5 mb-4">
          <HeartHandshake className="w-4 h-4 text-[#1F6E5C]" />
          <span>{displayYear} 年各年齡層牧區同行概覽</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
          <div className="max-w-[220px] mx-auto w-full">
            {zoneAvgs.some((z) => z.avg > 0) ? (
              <ResponsiveChart
                type="doughnut"
                data={doughnutData}
                height={190}
                options={{
                  cutout: '64%',
                  plugins: { legend: { display: false } },
                }}
              />
            ) : (
              <div className="h-[190px] flex items-center justify-center text-xs text-[#8A9A97]">
                本年度暫無牧區數據
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {zoneAvgs.map((z) => (
              <div
                key={z.zone}
                className="p-3 sm:p-3.5 rounded-2xl bg-[#FAF8F4] border border-[#EAE5DC] min-w-0"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#4C5F5C]">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: ZONE_PALETTE[z.zone] }}
                  />
                  <span>{z.zone}區</span>
                </div>
                <div className="mt-1.5 text-lg sm:text-xl font-extrabold font-num text-[#1E2B2A] whitespace-nowrap">
                  {z.avg}
                  <span className="text-[11px] sm:text-xs font-semibold text-[#7A8C89] ml-0.5">
                    人/月
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
