import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ClipboardCheck,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Check,
  Minus,
  Plus,
  Sparkles,
  RotateCcw,
  Trash2,
  HeartHandshake,
  PencilLine,
  X,
  Lock,
} from 'lucide-react';
import { api } from '../api.js';
import {
  PRAYER_SESSIONS,
  getCurrentPrayerYearMonthWeek,
} from '../../shared/prayerCalendar.mjs';
import { parseStrictCount } from '../../shared/monthLock.mjs';
import PrayerCharts from './PrayerCharts.jsx';
import AdminPanel from './AdminPanel.jsx';

const SUSPENDED_PRESETS = ['暫停', '公假休息', '教會特別聚會', '惡劣天氣暫停'];

function normalizeDigitInput(val) {
  return String(val || '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[^\d]/g, '')
    .slice(0, 4);
}

export default function PrayerApp() {
  const initialTarget = getCurrentPrayerYearMonthWeek();
  const [activeTab, setActiveTab] = useState('report'); // 'report' | 'charts' | 'admin'
  const [year, setYear] = useState(initialTarget.year);
  const [month, setMonth] = useState(initialTarget.month);
  const [monthData, setMonthData] = useState(null);
  const [loadingMonth, setLoadingMonth] = useState(true);
  const [monthError, setMonthError] = useState('');

  // 當前表單選擇
  const [selectedSession, setSelectedSession] = useState('wed');
  const [selectedWeek, setSelectedWeek] = useState(initialTarget.week);
  const [entryMode, setEntryMode] = useState('normal'); // 'normal' | 'suspended' | 'special'
  const [countInput, setCountInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [editorFlash, setEditorFlash] = useState(false);
  const [celebration, setCelebration] = useState(null);
  const [chartsRefresh, setChartsRefresh] = useState(0);

  const formCardRef = useRef(null);
  const countInputRef = useRef(null);
  const reqRef = useRef(0);
  const flashTimerRef = useRef(null);

  const loadMonth = useCallback(async (y, m) => {
    const id = ++reqRef.current;
    setLoadingMonth(true);
    setMonthError('');
    setMonthData(null);
    setConfirmClear(false);
    try {
      const data = await api.getPrayerMonth(y, m);
      if (reqRef.current === id) {
        setMonthData(data);
      }
    } catch (err) {
      if (reqRef.current === id) {
        setMonthError(err.message || '載入祈禱會月表失敗');
      }
    } finally {
      if (reqRef.current === id) setLoadingMonth(false);
    }
  }, []);

  useEffect(() => {
    loadMonth(year, month);
  }, [year, month, loadMonth]);

  // 切換場次、週次或載入月份後，自動帶入該格現有紀錄以便教牧即時修改
  useEffect(() => {
    setConfirmClear(false);
    if (!monthData || monthData.year !== year || monthData.month !== month) return;
    const validWeeks = monthData.weeks || [];
    if (validWeeks.length > 0 && !validWeeks.some((w) => w.week === selectedWeek)) {
      setSelectedWeek(validWeeks[validWeeks.length - 1].week);
      return;
    }
    const row = (monthData.rows || []).find((r) => r.key === selectedSession);
    const cell = row?.cells?.find((c) => c.week === selectedWeek);
    if (!cell || !cell.status) {
      setEntryMode('normal');
      setCountInput('');
      setNoteInput('');
    } else if (cell.status === 'normal') {
      setEntryMode('normal');
      setCountInput(cell.count !== null && cell.count !== undefined ? String(cell.count) : '');
      setNoteInput(cell.note || '');
    } else if (cell.status === 'suspended') {
      setEntryMode('suspended');
      setCountInput('');
      setNoteInput(cell.note || '暫停');
    } else {
      setEntryMode('special');
      setCountInput('');
      setNoteInput(cell.note || '');
    }
    setSubmitError('');
  }, [monthData, year, month, selectedSession, selectedWeek]);

  // 二段清除確認 4 秒自動復原
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  // 慶祝彈窗開啟時鎖定背景捲動並支援 Escape 關閉
  useEffect(() => {
    if (!celebration) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') setCelebration(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [celebration]);

  useEffect(() => () => clearTimeout(flashTimerRef.current), []);

  const isMonthSynced = Boolean(monthData && monthData.year === year && monthData.month === month);

  const handleSelectSession = (sessionKey) => {
    setSelectedSession(sessionKey);
    setConfirmClear(false);
    if (sessionKey === 'monthly_big' && isMonthSynced && monthData?.weeks?.some((w) => w.week === 2)) {
      const bigRow = monthData.rows?.find((r) => r.key === 'monthly_big');
      const curHasVal = bigRow?.cells?.find((c) => c.week === selectedWeek)?.status;
      if (!curHasVal) {
        setSelectedWeek(2);
      }
    }
  };

  const shiftMonth = (delta) => {
    let nextM = month + delta;
    let nextY = year;
    if (nextM < 1) {
      nextM = 12;
      nextY -= 1;
    } else if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    }
    if (nextY < 2024 || nextY > 2035) return;
    setYear(nextY);
    setMonth(nextM);
  };

  const jumpToCurrentWeek = () => {
    const cur = getCurrentPrayerYearMonthWeek();
    setYear(cur.year);
    setMonth(cur.month);
    setSelectedWeek(cur.week);
  };

  const adjustCount = (delta) => {
    const cur = parseStrictCount(countInput);
    const next = Math.max(0, Math.min(2000, (cur === null ? 0 : cur) + delta));
    setCountInput(String(next));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isMonthSynced) return;
    setSubmitError('');

    let parsedCount = null;
    if (entryMode === 'normal') {
      parsedCount = parseStrictCount(countInput);
      if (parsedCount === null) {
        setSubmitError('請輸入有效的出席人數（0 至 2000 之間的整數）');
        return;
      }
    } else if (!noteInput.trim()) {
      setSubmitError(entryMode === 'suspended' ? '請選擇或輸入暫停原因' : '請輸入特別備註內容');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitPrayerAttendance({
        sessionKey: selectedSession,
        year,
        month,
        week: selectedWeek,
        count: parsedCount,
        status: entryMode,
        note: noteInput.trim(),
      });
      if (res.monthState) setMonthData(res.monthState);
      setChartsRefresh((n) => n + 1);
      setConfirmClear(false);
      const sessionObj = PRAYER_SESSIONS.find((s) => s.key === selectedSession);
      const weekObj = (res.monthState?.weeks || monthData?.weeks || []).find(
        (w) => w.week === selectedWeek
      );
      setCelebration({
        message: res.message || '報數成功，願主祝福你',
        isUpdate: res.isUpdate,
        verse: res.verse,
        sessionName: sessionObj?.name || '',
        weekLabel: weekObj ? weekObj.zhLabel : `第 ${selectedWeek} 週`,
        dateLabel: weekObj?.sessionDates?.[selectedSession]?.fullLabel || '',
        summaryText:
          entryMode === 'normal' ? `${parsedCount} 人出席` : noteInput.trim() || '暫停',
      });
    } catch (err) {
      setSubmitError(err.message || '提交失敗，請稍後再試');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearCell = async () => {
    if (!isMonthSynced) return;
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await api.submitPrayerAttendance({
        sessionKey: selectedSession,
        year,
        month,
        week: selectedWeek,
        status: 'clear',
      });
      if (res.monthState) setMonthData(res.monthState);
      setChartsRefresh((n) => n + 1);
      setConfirmClear(false);
      setCountInput('');
      setNoteInput('');
      setEntryMode('normal');
    } catch (err) {
      setSubmitError(err.message || '清除紀錄失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTapTableCell = (sessionKey, weekNum, cell) => {
    if (!isMonthSynced) return;
    setSelectedSession(sessionKey);
    setSelectedWeek(weekNum);
    setConfirmClear(false);
    setEditorFlash(true);
    clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setEditorFlash(false), 950);

    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    // 僅在空格或正常聚會模式時才聚焦數字輸入框，避免焦點錯誤落到已卸載元素
    if (!cell?.status || cell.status === 'normal') {
      setTimeout(() => {
        if (countInputRef.current) countInputRef.current.focus({ preventScroll: true });
      }, 220);
    }
  };

  const weeks = isMonthSynced ? monthData.weeks || [] : [];
  const rows = isMonthSynced ? monthData.rows || [] : [];
  const activeSessionObj = PRAYER_SESSIONS.find((s) => s.key === selectedSession) || PRAYER_SESSIONS[1];
  const activeRow = rows.find((r) => r.key === selectedSession);
  const activeCell = activeRow?.cells?.find((c) => c.week === selectedWeek);
  const activeWeekObj = weeks.find((w) => w.week === selectedWeek);
  const activeExactDate = activeWeekObj?.sessionDates?.[selectedSession]?.fullLabel || '';
  const isEditingExisting = Boolean(activeCell?.status);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#FAF8F4]">
      {/* 教牧專用祈禱會頂部導航（完全獨立於團契介面，不顯示團契或同工姓名） */}
      <header className="sticky top-0 z-30 bg-[#FAF8F4]/92 backdrop-blur-md border-b border-[#E5DFD2]">
        <div className="mx-auto px-3.5 sm:px-4 h-14 max-w-[920px] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className="flex items-center gap-2 text-left shrink-0"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2B4C7E] to-[#1F6E5C] flex items-center justify-center shadow-xs shrink-0">
              <HeartHandshake className="w-5 h-5 text-amber-200" />
            </div>
            <div className="whitespace-nowrap">
              <div className="text-[15px] font-extrabold text-[#1E2B2A] leading-tight tracking-tight flex items-center gap-1.5">
                <span>大埔浸信會</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200/70 font-bold">
                  教牧專用
                </span>
              </div>
              <div className="text-[11px] font-semibold text-[#5C6E6B] leading-tight">
                祈禱會出席人數統計
              </div>
            </div>
          </button>

          {/* 桌面版雙分頁 */}
          <nav className="hidden sm:flex items-center gap-1 bg-[#F2EFE8] p-1 rounded-2xl shrink-0">
            {[
              { id: 'report', label: '快速報數', icon: ClipboardCheck },
              { id: 'charts', label: '祈禱會圖表', icon: TrendingUp },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
                    active
                      ? 'bg-white text-[#1F6E5C] shadow-2xs'
                      : 'text-[#5C6E6B] hover:text-[#1E2B2A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* 右側快速回到本週 + 管理員專區入口（與主站一致） */}
          <div className="flex items-center gap-1.5 shrink-0">
            {activeTab !== 'admin' && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('report');
                  jumpToCurrentWeek();
                }}
                className="px-2 sm:px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#1F6E5C] bg-[#E8F4F0] hover:bg-[#D9ECE6] flex items-center gap-1 shrink-0 whitespace-nowrap transition"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>本週</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'admin') {
                  setActiveTab('report');
                  loadMonth(year, month);
                  setChartsRefresh((n) => n + 1);
                } else {
                  setActiveTab('admin');
                }
              }}
              className={`px-2 sm:px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 whitespace-nowrap transition ${
                activeTab === 'admin'
                  ? 'bg-[#1E2B2A] text-amber-300'
                  : 'text-[#738481] hover:text-[#1E2B2A] hover:bg-[#EFECE5]'
              }`}
              title="同工 / 管理員專區"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>同工</span>
            </button>
          </div>
        </div>
      </header>

      <main
        className={`flex-1 min-w-0 w-full mx-auto px-3 sm:px-4 pt-3.5 sm:pt-5 pb-28 sm:pb-12 ${
          activeTab === 'charts' || activeTab === 'admin' ? 'max-w-[920px]' : 'max-w-[620px]'
        }`}
      >
        {activeTab === 'admin' ? (
          <AdminPanel
            initialModule="prayer"
            onClose={() => {
              setActiveTab('report');
              loadMonth(year, month);
              setChartsRefresh((n) => n + 1);
            }}
            onDataChanged={() => {
              loadMonth(year, month);
              setChartsRefresh((n) => n + 1);
            }}
          />
        ) : activeTab === 'report' ? (
          <div className="space-y-3.5 animate-step-in">
            {/* 精簡頂部問候與月份切換器（讓一覽表首屏立即可見） */}
            <div className="bg-gradient-to-br from-[#1F3A52] via-[#1F5660] to-[#1F6E5C] text-white rounded-[24px] p-3.5 sm:p-4 shadow-md">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold text-amber-200">
                  <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                  <span>每週週三起計 · 教牧隨時可修改</span>
                </div>
                {isMonthSynced && (
                  <span className="text-[11px] text-white/80 font-semibold font-num">
                    已填 {monthData.summary?.filledCount ?? 0} 格
                  </span>
                )}
              </div>

              <div className="bg-white/12 backdrop-blur-xs rounded-2xl p-1.5 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  disabled={year <= 2024 && month <= 1}
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center transition"
                  aria-label="上一個月"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="text-center">
                  <div className="font-num text-base sm:text-lg font-extrabold tracking-tight">
                    {year} 年 {month} 月祈禱會
                  </div>
                  <div className="text-[11px] text-amber-200/95 font-semibold">
                    {weeks.length > 0
                      ? `本月共 ${weeks.length} 週（${weeks[0].wedLabel} 週三起）`
                      : loadingMonth
                      ? '載入週次中...'
                      : '準備中'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  disabled={year >= 2035 && month >= 12}
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center transition"
                  aria-label="下一個月"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>

            {monthError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-3.5 text-xs font-bold">
                {monthError}
              </div>
            )}

            {/* 置頂：本月祈禱會一覽表（直觀總覽全月，手機 360px 零橫向捲動，點格即改） */}
            <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-3 sm:p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div>
                  <h1 className="text-sm sm:text-[15px] font-extrabold text-[#1E2B2A]">
                    {year} 年 {month} 月祈禱會一覽表
                  </h1>
                  <p className="text-[11px] text-[#6B7C79] mt-0.5">
                    點擊任意一格即可即時填寫或修改人數（每週由週三起計）
                  </p>
                </div>
              </div>

              {loadingMonth && !isMonthSynced ? (
                <div className="py-8 text-center text-xs text-[#6B7C79]">
                  正在載入 {year} 年 {month} 月祈禱會紀錄...
                </div>
              ) : (
                <>
                  <div className="w-full">
                    <table className="w-full table-fixed text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#F4F1EA] text-[#4A5B58]">
                          <th className="py-2 px-1.5 sm:px-2 text-left rounded-l-xl font-bold w-[52px] sm:w-[88px]">
                            場次
                          </th>
                          {weeks.map((w) => (
                            <th key={w.week} className="py-1.5 px-0.5 sm:px-1 text-center font-bold">
                              <div className="text-[11px] sm:text-xs leading-tight">W{w.week}</div>
                              <div className="font-num text-[9px] sm:text-[10px] font-extrabold text-[#1F6E5C] leading-tight mt-0.5 truncate">
                                {w.wedLabel}
                              </div>
                            </th>
                          ))}
                          <th className="py-2 px-1 sm:px-2 text-right rounded-r-xl font-extrabold w-[42px] sm:w-[54px]">
                            月均
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE4]">
                        {rows.map((row) => (
                          <tr
                            key={row.key}
                            className={row.isBig ? 'bg-amber-50/45' : 'hover:bg-[#FAF8F4]'}
                          >
                            <td className="py-1.5 px-1 sm:px-2 font-extrabold text-[#1E2B2A] whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 sm:gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: row.color }}
                                />
                                <span className="sm:hidden text-[11px]">
                                  {row.isBig ? '大祈' : row.shortName}
                                </span>
                                <span className="hidden sm:inline text-xs">{row.shortName}</span>
                              </span>
                            </td>
                            {row.cells.map((cell) => {
                              const isSelected =
                                selectedSession === row.key && selectedWeek === cell.week;
                              return (
                                <td key={cell.week} className="py-1 px-0.5 sm:px-1 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleTapTableCell(row.key, cell.week, cell)}
                                    className={`w-full min-h-[34px] px-0.5 rounded-xl font-num text-[11px] sm:text-xs font-extrabold transition active:scale-95 ${
                                      isSelected
                                        ? 'bg-[#1F6E5C] text-white ring-2 ring-[#1F6E5C]/35 shadow-2xs'
                                        : cell.status === 'normal' && cell.count !== null
                                        ? row.isBig
                                          ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                                          : 'bg-[#EDF7F4] text-[#1F6E5C] hover:bg-[#D8EFE8]'
                                        : cell.status
                                        ? 'bg-rose-50 text-rose-700 text-[10px] hover:bg-rose-100'
                                        : 'bg-[#F7F5F0] text-[#B3BEB9] hover:bg-[#ECE8DE]'
                                    }`}
                                    aria-label={`${row.name} 第${cell.week}週`}
                                  >
                                    {cell.status === 'normal' && cell.count !== null
                                      ? cell.count
                                      : cell.status
                                      ? (cell.note || '暫停').slice(0, 2)
                                      : '—'}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="py-1.5 px-1 sm:px-2 text-right font-num text-[11px] sm:text-xs font-extrabold text-[#1E2B2A]">
                              {row.monthAvg ?? '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-[#E5DFD2] bg-[#FAF8F4]">
                          <td className="py-2 px-1 sm:px-2 font-extrabold text-[#1F6E5C] text-[11px] sm:text-xs whitespace-nowrap">
                            週合計
                          </td>
                          {(monthData?.weeklyTotals || []).map((wt) => (
                            <td
                              key={wt.week}
                              className="py-2 px-0.5 text-center font-num text-[11px] sm:text-xs font-extrabold text-[#1F6E5C]"
                            >
                              {wt.allTotal ?? '—'}
                            </td>
                          ))}
                          <td className="py-2 px-1 sm:px-2 text-right font-num text-[11px] sm:text-xs font-extrabold text-[#1F6E5C]">
                            {monthData?.summary?.regularAvgSum ?? '—'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <p className="mt-2 text-[10px] text-[#7A8A87] leading-relaxed">
                    註：「週合計」為當週全部場次總人數（含大祈禱會）；右下角數字為週間四場（週三至週六）月平均合計。
                  </p>
                </>
              )}
            </div>

            {/* 下方：精簡快速填報／修改區 */}
            <form
              ref={formCardRef}
              onSubmit={handleSubmit}
              className={`bg-white rounded-[24px] border p-4 sm:p-5 shadow-xs space-y-4 scroll-mt-16 transition ${
                editorFlash
                  ? 'border-[#1F6E5C] ring-2 ring-[#1F6E5C]/25'
                  : 'border-[#E8E3D9]'
              }`}
            >
              {/* 正在編輯目標膠囊 */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4]">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: activeSessionObj.softBg, color: activeSessionObj.color }}
                  >
                    {activeSessionObj.isBig ? (
                      <Sparkles className="w-4 h-4" />
                    ) : (
                      <PencilLine className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#6B7C79]">
                      {isEditingExisting ? '正在修改已填紀錄' : '快速填報人數'}
                    </div>
                    <div className="text-sm font-extrabold text-[#1E2B2A] truncate">
                      {activeSessionObj.name} · 第 {selectedWeek} 週
                    </div>
                  </div>
                </div>
                {activeExactDate && (
                  <span className="text-[11px] font-extrabold text-[#1F6E5C] bg-[#E8F4F0] px-2.5 py-1 rounded-full whitespace-nowrap">
                    {activeExactDate}
                  </span>
                )}
              </div>

              {/* 緊湊型場次快速切換 */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-[#6B7C79]">場次</div>
                <div className="flex flex-wrap gap-1.5">
                  {PRAYER_SESSIONS.map((s) => {
                    const active = selectedSession === s.key;
                    const row = rows.find((r) => r.key === s.key);
                    let badge = null;
                    if (s.isBig && row) {
                      const normalBig = row.cells.find((c) => c.status === 'normal' && c.count !== null);
                      const otherBig = row.cells.find((c) => c.status);
                      if (normalBig) badge = `${normalBig.count}人`;
                      else if (otherBig) badge = (otherBig.note || '暫停').slice(0, 4);
                    }
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => handleSelectSession(s.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition flex items-center gap-1.5 active:scale-95 ${
                          active
                            ? s.isBig
                              ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                              : 'bg-[#1F6E5C] text-white border-[#1F6E5C] shadow-2xs'
                            : 'bg-[#FCFBF8] text-[#1E2B2A] border-[#E5DFD2] hover:border-[#B5CFC7]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: active ? '#FFFFFF' : s.color }}
                        />
                        <span>{s.name}</span>
                        {badge && (
                          <span
                            className={`text-[10px] font-num px-1.5 py-0.5 rounded-md ${
                              active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 緊湊型週次快速切換（清楚顯示週三起計日期） */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-[#6B7C79]">週次（每週由週三起計）</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {weeks.map((w) => {
                    const active = selectedWeek === w.week;
                    const cell = activeRow?.cells?.find((c) => c.week === w.week);
                    return (
                      <button
                        key={w.week}
                        type="button"
                        onClick={() => setSelectedWeek(w.week)}
                        className={`px-2.5 py-2 rounded-xl border text-left transition active:scale-[0.98] ${
                          active
                            ? 'border-[#1F6E5C] bg-[#EDF7F4] text-[#1E2B2A] ring-1 ring-[#1F6E5C]'
                            : 'border-[#EAE4D8] bg-[#FCFBF8] text-[#4A5B58] hover:border-[#B8D4CB]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold">第 {w.week} 週</span>
                          {cell?.status === 'normal' && cell.count !== null ? (
                            <span className="font-num text-[10px] px-1.5 py-0.5 rounded-md font-extrabold bg-[#1F6E5C]/12 text-[#1F6E5C]">
                              {cell.count}人
                            </span>
                          ) : cell?.status ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-rose-50 text-rose-700 truncate max-w-[48px]">
                              {cell.note || '暫停'}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[10px] font-bold text-[#1F6E5C] font-num mt-0.5">
                          {w.isExtraHistorical ? '舊制紀錄' : `${w.wedLabel} 週三起`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 聚會狀態切換 */}
              <div className="grid grid-cols-3 gap-1.5 bg-[#F4F1EA] p-1 rounded-xl">
                {[
                  { id: 'normal', label: '正常聚會' },
                  { id: 'suspended', label: '暫停／休息' },
                  { id: 'special', label: '特別備註' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setEntryMode(m.id);
                      if (m.id === 'suspended' && !noteInput.trim()) setNoteInput('暫停');
                    }}
                    className={`py-2 rounded-lg text-xs font-bold transition ${
                      entryMode === m.id
                        ? 'bg-white text-[#1E2B2A] shadow-2xs'
                        : 'text-[#6B7C79] hover:text-[#1E2B2A]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {entryMode === 'normal' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    {selectedSession === 'monthly_big' && (
                      <button
                        type="button"
                        onClick={() => adjustCount(-5)}
                        className="w-10 h-13 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] text-xs font-extrabold font-num active:scale-95 transition shrink-0"
                        aria-label="減五人"
                      >
                        -5
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => adjustCount(-1)}
                      className="w-11 h-13 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] flex items-center justify-center active:scale-95 transition shrink-0"
                      aria-label="減一人"
                    >
                      <Minus className="w-5 h-5" />
                    </button>
                    <div className="relative flex-1 min-w-0">
                      <input
                        ref={countInputRef}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={countInput}
                        onChange={(e) => setCountInput(normalizeDigitInput(e.target.value))}
                        placeholder={selectedSession === 'monthly_big' ? '例：145' : '例：15'}
                        className="w-full h-13 px-3 pr-9 rounded-2xl border-2 border-[#D9D3C7] focus:border-[#1F6E5C] focus:outline-none text-center font-num text-2xl font-extrabold text-[#1E2B2A] bg-[#FCFBF8]"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[#7A8A87]">
                        人
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => adjustCount(1)}
                      className="w-11 h-13 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] flex items-center justify-center active:scale-95 transition shrink-0"
                      aria-label="加一人"
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                    {selectedSession === 'monthly_big' && (
                      <button
                        type="button"
                        onClick={() => adjustCount(5)}
                        className="w-10 h-13 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] text-xs font-extrabold font-num active:scale-95 transition shrink-0"
                        aria-label="加五人"
                      >
                        +5
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    maxLength={80}
                    placeholder="可選備註（例如：聯合祈禱、公假後等，留空即可）"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5DFD2] text-[16px] sm:text-xs text-[#1E2B2A] bg-[#FCFBF8] focus:border-[#1F6E5C] focus:outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {entryMode === 'suspended' && (
                    <div className="flex flex-wrap gap-1.5">
                      {SUSPENDED_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNoteInput(preset)}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                            noteInput === preset
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    maxLength={80}
                    placeholder={
                      entryMode === 'suspended'
                        ? '請輸入暫停或公假原因（例：公假休息）'
                        : '請輸入特別聚會說明'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-[#D9D3C7] text-[16px] sm:text-sm font-semibold text-[#1E2B2A] bg-[#FCFBF8] focus:border-[#1F6E5C] focus:outline-none"
                  />
                </div>
              )}

              {submitError && (
                <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {submitError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="submit"
                  disabled={submitting || !isMonthSynced}
                  className="flex-1 h-12 rounded-2xl bg-[#1F6E5C] hover:bg-[#195A4B] disabled:opacity-55 text-white text-sm font-extrabold shadow-sm active:scale-[0.99] transition flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4 stroke-[2.8]" />
                  <span>
                    {submitting
                      ? '儲存中...'
                      : isEditingExisting
                      ? '更新本週祈禱會人數'
                      : '提交祈禱會人數'}
                  </span>
                </button>
                {isEditingExisting && (
                  <button
                    type="button"
                    disabled={submitting || !isMonthSynced}
                    onClick={handleClearCell}
                    className={`h-12 px-3.5 rounded-2xl border text-xs font-extrabold flex items-center gap-1 shrink-0 transition ${
                      confirmClear
                        ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                        : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    }`}
                    title="清除此格紀錄"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{confirmClear ? '再按確認' : '清除'}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : (
          <PrayerCharts refreshSignal={chartsRefresh} />
        )}
      </main>

      {/* 手機底部雙分頁導航（教牧專用） */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E8E3D9] pb-safe shadow-[0_-6px_24px_rgba(0,0,0,0.04)]">
        <div className="max-w-[520px] mx-auto grid grid-cols-2 px-4 pt-1.5">
          {[
            { id: 'report', label: '快速報數', icon: ClipboardCheck },
            { id: 'charts', label: '祈禱會圖表', icon: TrendingUp },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1.5 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition active:scale-95 ${
                  active ? 'text-[#1F6E5C]' : 'text-[#83928F]'
                }`}
              >
                <div className={`px-6 py-1 rounded-full transition ${active ? 'bg-[#E8F4F0]' : ''}`}>
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[2]'}`} />
                </div>
                <span className={`text-[11px] ${active ? 'font-extrabold' : 'font-semibold'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 置中報數成功祝福彈窗（確保無論表單捲動位置為何都能清楚看見） */}
      {celebration &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setCelebration(null)}
          >
            <div
              className="w-full max-w-sm bg-white rounded-[28px] p-6 shadow-2xl animate-pop-in text-center space-y-4 relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setCelebration(null)}
                aria-label="關閉"
                className="absolute right-4 top-4 w-8 h-8 rounded-full bg-[#F4F1EA] flex items-center justify-center text-[#5C6E6B]"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="mx-auto w-14 h-14 rounded-2xl bg-[#E8F4F0] text-[#1F6E5C] flex items-center justify-center">
                <Check className="w-7 h-7 stroke-[2.8]" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-[#1E2B2A]">{celebration.message}</h2>
                <p className="text-xs font-bold text-[#1F6E5C] mt-1">
                  {celebration.sessionName} · {celebration.weekLabel}
                </p>
                <p className="text-sm font-extrabold text-[#1E2B2A] mt-0.5">
                  {celebration.dateLabel ? `${celebration.dateLabel} · ` : ''}
                  {celebration.summaryText}
                </p>
              </div>
              {celebration.verse && (
                <div className="bg-[#FAF8F4] rounded-2xl p-3 border border-[#EAE4D8] text-xs text-[#4C5E5B] leading-relaxed text-left">
                  「{celebration.verse.text}」
                  <span className="block text-[11px] font-bold text-[#7A8A87] mt-1 text-right">
                    —— {celebration.verse.ref}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCelebration(null)}
                  className="h-11 rounded-2xl bg-[#1F6E5C] hover:bg-[#18594A] text-white text-xs font-extrabold transition"
                >
                  繼續填報
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCelebration(null);
                    setActiveTab('charts');
                  }}
                  className="h-11 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] text-xs font-extrabold transition"
                >
                  查看圖表
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
