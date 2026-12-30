import React, { useState, useEffect } from 'react';
import {
  Users,
  Sparkles,
  Flame,
  Heart,
  Trophy,
  Award,
  Sprout,
  ChevronDown,
  TrendingUp,
  BarChart2,
  PencilLine,
  Coffee,
  Calendar,
  Lock,
} from 'lucide-react';
import { api } from '../api.js';
import FellowshipPickerModal from './FellowshipPickerModal.jsx';
import ResponsiveChart from './ResponsiveChart.jsx';

const BADGE_ICONS = {
  flame: Flame,
  sparkles: Sparkles,
  heart: Heart,
  trophy: Trophy,
  award: Award,
  sprout: Sprout,
};

const YEAR_COLORS = {
  2024: { border: '#9FB3AF', bg: 'rgba(159, 179, 175, 0.25)' },
  2025: { border: '#D98A2B', bg: 'rgba(217, 138, 43, 0.28)' },
  2026: { border: '#1F6E5C', bg: 'rgba(31, 110, 92, 0.35)' },
  2027: { border: '#2E7DD1', bg: 'rgba(46, 125, 209, 0.35)' },
};

export default function FellowshipCharts({
  fellowships,
  selectedFellowship,
  onSelectFellowship,
  onEditWeek,
}) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [compareChartType, setCompareChartType] = useState('line'); // 'line' | 'bar'
  const [selectedYear, setSelectedYear] = useState(2026);

  useEffect(() => {
    if (!selectedFellowship && fellowships.length > 0) {
      onSelectFellowship(fellowships[0]);
      return;
    }
    if (!selectedFellowship) return;

    let cancelled = false;
    setLoading(true);
    api
      .getPublicStats({ fellowshipId: selectedFellowship.id, year: selectedYear })
      .then((data) => {
        if (!cancelled) setStats(data);
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFellowship, selectedYear, fellowships, onSelectFellowship]);

  const fStats = stats?.fellowshipStats;
  const availableYears = stats?.availableYears || [2024, 2025, 2026];

  // 圖表一：近 18 次每週聚會折線圖
  const weeklyData = {
    labels: (fStats?.recentWeekly || []).map((w) => w.label),
    datasets: [
      {
        label: '出席人數',
        data: (fStats?.recentWeekly || []).map((w) => w.count),
        borderColor: '#1F6E5C',
        backgroundColor: (context) => {
          const chart = context.chart;
          const { ctx, chartArea } = chart;
          if (!chartArea) return 'rgba(31, 110, 92, 0.14)';
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          gradient.addColorStop(0, 'rgba(31, 110, 92, 0.28)');
          gradient.addColorStop(1, 'rgba(31, 110, 92, 0.01)');
          return gradient;
        },
        fill: true,
        tension: 0.36,
        borderWidth: 3,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: '#FFFFFF',
        pointBorderColor: '#1F6E5C',
        pointBorderWidth: 2.5,
      },
    ],
  };

  const weeklyOptions = {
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
          title: (items) => {
            const idx = items[0]?.dataIndex;
            const rec = fStats?.recentWeekly?.[idx];
            return rec ? rec.fullLabel : '';
          },
          label: (ctx) => ` 出席：${ctx.parsed.y} 人`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6, font: { size: 11 } },
      },
      y: {
        beginAtZero: true,
        grid: { color: '#F0ECE4' },
        ticks: { precision: 0, font: { size: 11 } },
      },
    },
  };

  // 圖表二：三年（2024–2026）每月平均對比圖（支援折線／棒形切換）
  const monthLabels = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
  const activeOverlayYears = availableYears.filter(
    (y) => fStats?.threeYearOverlay?.[y]?.some((v) => v !== null)
  );

  const threeYearData = {
    labels: monthLabels,
    datasets: activeOverlayYears.map((y) => {
      const style = YEAR_COLORS[y] || { border: '#1F6E5C', bg: 'rgba(31,110,92,0.35)' };
      return {
        label: `${y}年`,
        data: fStats?.threeYearOverlay?.[y] || [],
        borderColor: style.border,
        backgroundColor: compareChartType === 'bar' ? style.border : style.bg,
        borderWidth: y === 2026 ? 3 : 2,
        borderDash: y === 2024 ? [4, 4] : [],
        tension: 0.35,
        spanGaps: true,
        pointRadius: y === 2026 ? 4 : 2.5,
        borderRadius: 6,
      };
    }),
  };

  const threeYearOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } },
      },
      tooltip: {
        backgroundColor: '#1E2B2A',
        padding: 10,
        cornerRadius: 12,
        callbacks: {
          label: (ctx) =>
            ctx.parsed.y !== null ? ` ${ctx.dataset.label} 月均：${ctx.parsed.y} 人` : '',
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      y: { beginAtZero: true, grid: { color: '#F0ECE4' }, ticks: { font: { size: 11 } } },
    },
  };

  return (
    <div className="space-y-4 animate-step-in">
      {/* 團契選擇頂欄 */}
      <div className="bg-white rounded-[24px] p-4 border border-[#E8E3D9] shadow-2xs flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="flex items-center gap-3 text-left flex-1 min-w-0 group active:scale-[0.99] transition"
        >
          <div className="w-11 h-11 rounded-2xl bg-[#1F6E5C] text-white font-extrabold text-lg flex items-center justify-center shrink-0 shadow-xs">
            {selectedFellowship ? selectedFellowship.name.slice(0, 1) : <Users className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[18px] font-extrabold text-[#1E2B2A] truncate">
                {selectedFellowship?.name || '請選擇團契'}
              </span>
              <ChevronDown className="w-4 h-4 text-[#1F6E5C] shrink-0" />
            </div>
            <p className="text-xs text-[#6B7C79]">
              {selectedFellowship
                ? `${selectedFellowship.zone}區團契 · 點擊可切換其他團契`
                : '點擊選擇團契查看專屬統計'}
            </p>
          </div>
        </button>

        {/* 年份快速切換 */}
        <div className="flex items-center gap-1 bg-[#F4F1EA] p-1 rounded-xl shrink-0">
          {availableYears.slice(-3).map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setSelectedYear(y)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold font-num transition ${
                selectedYear === y
                  ? 'bg-white text-[#1F6E5C] shadow-2xs'
                  : 'text-[#6A7B78]'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      </div>

      {loading || !fStats ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-white border border-[#E8E3D9] animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-[26px] bg-white border border-[#E8E3D9] animate-pulse" />
        </div>
      ) : (
        <>
          {/* 三大正向關鍵數字卡 */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-white rounded-2xl p-3.5 border border-[#E8E3D9]">
              <div className="text-[11px] font-semibold text-[#6B7C79]">
                {selectedYear} 平均出席
              </div>
              <div className="mt-1.5 text-[24px] font-extrabold font-num text-[#1F6E5C] leading-none">
                {fStats.summary.targetYearAvg ?? '—'}
                <span className="text-xs font-semibold text-[#7A8C89] ml-0.5">人</span>
              </div>
              <div className="text-[11px] text-[#839491] mt-1 font-num">
                {fStats.summary.targetYearGatherings} 次聚會
              </div>
            </div>

            <div className="bg-white rounded-2xl p-3.5 border border-[#E8E3D9]">
              <div className="text-[11px] font-semibold text-[#6B7C79]">
                {selectedYear} 最高聚會
              </div>
              <div className="mt-1.5 text-[24px] font-extrabold font-num text-[#D98A2B] leading-none">
                {fStats.summary.targetYearPeak ?? '—'}
                <span className="text-xs font-semibold text-[#9D8362] ml-0.5">人</span>
              </div>
              <div className="text-[11px] text-[#839491] mt-1">
                單週喜樂高峰
              </div>
            </div>

            <div className="bg-white rounded-2xl p-3.5 border border-[#E8E3D9]">
              <div className="text-[11px] font-semibold text-[#6B7C79]">
                三年累計聚會
              </div>
              <div className="mt-1.5 text-[24px] font-extrabold font-num text-[#1E2B2A] leading-none">
                {fStats.summary.gatheringCount}
                <span className="text-xs font-semibold text-[#7A8C89] ml-0.5">次</span>
              </div>
              <div className="text-[11px] text-[#839491] mt-1 font-num">
                共 {fStats.summary.totalAttendees.toLocaleString()} 人次
              </div>
            </div>
          </div>

          {/* 團契正向成就徽章（手機雙欄完整呈現，不裁切） */}
          {fStats.badges?.length > 0 && (
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5">
              {fStats.badges.map((b) => {
                const Icon = BADGE_ICONS[b.icon] || Sparkles;
                return (
                  <div
                    key={b.id}
                    className="min-w-0 bg-gradient-to-br from-white to-[#FDF9F1] border border-[#EDE3D0] rounded-2xl px-3 py-2.5 flex items-center gap-2 shadow-2xs"
                  >
                    <div className="w-8 h-8 rounded-xl bg-[#FDF4E7] text-[#D98A2B] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#2D3A3A] truncate">{b.title}</div>
                      <div className="text-[11px] text-[#788885] leading-tight">{b.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 圖表區：PC 端雙欄、手機端直排清晰呈現（min-w-0 防止縮放溢出） */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 圖表一：近期每週走勢折線圖 */}
            <div className="min-w-0 overflow-hidden bg-white rounded-[26px] p-5 border border-[#E8E3D9] shadow-2xs">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-[16px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-[#1F6E5C]" />
                    <span>近期每週出席走勢</span>
                  </h3>
                  <p className="text-xs text-[#738481] mt-0.5">
                    最近 {fStats.recentWeekly.length} 次正常聚會記錄（觸碰點位可看人數）
                  </p>
                </div>
              </div>
              {fStats.recentWeekly.length > 0 ? (
                <ResponsiveChart type="line" data={weeklyData} options={weeklyOptions} height={210} />
              ) : (
                <div className="h-[210px] flex items-center justify-center text-xs text-[#8A9A97]">
                  暫未有出席人數記錄
                </div>
              )}
            </div>

            {/* 圖表二：三年月平均走勢對比（折線圖／棒形圖切換） */}
            <div className="min-w-0 overflow-hidden bg-white rounded-[26px] p-5 border border-[#E8E3D9] shadow-2xs">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-[16px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                    <BarChart2 className="w-4 h-4 text-[#D98A2B]" />
                    <span>三年每月平均軌跡</span>
                  </h3>
                  <p className="text-xs text-[#738481] mt-0.5">
                    與自己過往年度回顧，看見神一路帶領
                  </p>
                </div>
                <div className="flex bg-[#F4F1EA] p-0.5 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => setCompareChartType('line')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      compareChartType === 'line'
                        ? 'bg-white text-[#1F6E5C] shadow-2xs'
                        : 'text-[#6A7B78]'
                    }`}
                  >
                    折線圖
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareChartType('bar')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      compareChartType === 'bar'
                        ? 'bg-white text-[#1F6E5C] shadow-2xs'
                        : 'text-[#6A7B78]'
                    }`}
                  >
                    棒形圖
                  </button>
                </div>
              </div>
              {activeOverlayYears.length > 0 ? (
                <ResponsiveChart
                  type={compareChartType}
                  data={threeYearData}
                  options={threeYearOptions}
                  height={210}
                />
              ) : (
                <div className="h-[210px] flex items-center justify-center text-xs text-[#8A9A97]">
                  暫未有年度數據
                </div>
              )}
            </div>
          </div>

          {/* 近期報數紀錄列表（未鎖定月份可一鍵跳回去修改） */}
          <div className="bg-white rounded-[26px] p-5 border border-[#E8E3D9] shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[15px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#1F6E5C]" />
                <span>最近報數紀錄</span>
              </h3>
              <span className="text-[11px] text-[#7D8E8B]">未鎖定月份點擊可修改</span>
            </div>
            <div className="divide-y divide-[#F2EFE8]">
              {fStats.recentLogs.slice(0, 10).map((log) => {
                const locked = Boolean(log.isLocked);
                return (
                  <button
                    key={`${log.year}-${log.month}-${log.week}`}
                    type="button"
                    disabled={locked}
                    onClick={() => !locked && onEditWeek?.(log)}
                    className={`w-full py-2.5 flex items-center justify-between gap-2 text-left -mx-2 px-2 rounded-xl transition ${
                      locked ? 'cursor-default opacity-85' : 'hover:bg-[#FAF8F4]'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-bold text-[#1E2B2A] font-num flex items-center gap-1.5">
                        <span>
                          {log.year}年{log.month}月 · 第 {log.week} 週
                        </span>
                        {locked && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#EFECE6] text-[#6B7A77]">
                            <Lock className="w-2.5 h-2.5" />
                            已鎖定
                          </span>
                        )}
                      </div>
                      {log.note && (
                        <div className="text-xs text-[#7B8B88] mt-0.5">{log.note}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {log.status === 'normal' && log.count !== null ? (
                        <span
                          className={`px-2.5 py-1 rounded-xl font-extrabold font-num text-sm ${
                            locked
                              ? 'bg-[#F2F0EB] text-[#5B6B68]'
                              : 'bg-[#E8F4F0] text-[#1F6E5C]'
                          }`}
                        >
                          {log.count} 人
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#FDF4E7] text-[#9C6117] font-bold text-xs">
                          <Coffee className="w-3 h-3" />
                          {log.note || '休團'}
                        </span>
                      )}
                      {locked ? (
                        <Lock className="w-3.5 h-3.5 text-[#A5B1AE]" />
                      ) : (
                        <PencilLine className="w-3.5 h-3.5 text-[#A2B0AD]" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      <FellowshipPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        fellowships={fellowships}
        selectedId={selectedFellowship?.id}
        onSelect={onSelectFellowship}
      />
    </div>
  );
}
