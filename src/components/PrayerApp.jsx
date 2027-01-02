import React, { useState, useEffect, useCallback, useRef } from 'react';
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
} from 'lucide-react';
import { api } from '../api.js';
import {
  PRAYER_SESSIONS,
  getCurrentPrayerYearMonthWeek,
} from '../../shared/prayerCalendar.mjs';
import { parseStrictCount } from '../../shared/monthLock.mjs';
import PrayerCharts from './PrayerCharts.jsx';

const SUSPENDED_PRESETS = ['暫停', '公假休息', '教會特別聚會', '惡劣天氣暫停'];

export default function PrayerApp() {
  const initialTarget = getCurrentPrayerYearMonthWeek();
  const [activeTab, setActiveTab] = useState('report'); // 'report' | 'charts'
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
  const [celebration, setCelebration] = useState(null);
  const [chartsRefresh, setChartsRefresh] = useState(0);

  const formCardRef = useRef(null);
  const countInputRef = useRef(null);
  const reqRef = useRef(0);

  const loadMonth = useCallback(async (y, m) => {
    const id = ++reqRef.current;
    setLoadingMonth(true);
    setMonthError('');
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
    if (!monthData) return;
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
  }, [monthData, selectedSession, selectedWeek]);

  const handleSelectSession = (sessionKey) => {
    setSelectedSession(sessionKey);
    setCelebration(null);
    // 若點選「每月大祈禱會」，該月若第 2 週存在且目前未在編輯其他已填週，貼心預設第 2 週
    if (sessionKey === 'monthly_big' && monthData?.weeks?.some((w) => w.week === 2)) {
      const bigRow = monthData.rows?.find((r) => r.key === 'monthly_big');
      const curHasVal = bigRow?.cells?.find((c) => c.week === selectedWeek)?.status;
      if (!curHasVal) {
        setSelectedWeek(2);
      }
    }
  };

  const shiftMonth = (delta) => {
    setCelebration(null);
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
    setCelebration(null);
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
      setCelebration(null);
      setCountInput('');
      setNoteInput('');
      setEntryMode('normal');
    } catch (err) {
      setSubmitError(err.message || '清除紀錄失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTapTableCell = (sessionKey, weekNum) => {
    setSelectedSession(sessionKey);
    setSelectedWeek(weekNum);
    setCelebration(null);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      if (countInputRef.current) countInputRef.current.focus({ preventScroll: true });
    }, 260);
  };

  const weeks = monthData?.weeks || [];
  const rows = monthData?.rows || [];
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
        <div className="mx-auto px-4 h-14 max-w-[920px] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className="flex items-center gap-2.5 text-left shrink-0"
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

          {/* 右側快速回到本週按鈕 */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('report');
              jumpToCurrentWeek();
            }}
            className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#1F6E5C] bg-[#E8F4F0] hover:bg-[#D9ECE6] flex items-center gap-1 shrink-0 whitespace-nowrap transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>本週</span>
          </button>
        </div>
      </header>

      <main
        className={`flex-1 min-w-0 w-full mx-auto px-4 pt-5 pb-28 sm:pb-12 ${
          activeTab === 'charts' ? 'max-w-[920px]' : 'max-w-[580px]'
        }`}
      >
        {activeTab === 'report' ? (
          <div className="space-y-4 animate-step-in">
            {/* 頂部問候與週三起計規則提示 */}
            <div className="bg-gradient-to-br from-[#1F3A52] via-[#1F5660] to-[#1F6E5C] text-white rounded-[26px] p-4 sm:p-5 shadow-md">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-bold text-amber-200 mb-2">
                    <CalendarDays className="w-3.5 h-3.5" />
                    <span>每週週三起計 · 教牧隨時可修改</span>
                  </div>
                  <h1 className="text-lg sm:text-xl font-extrabold leading-snug">
                    平安，請填報祈禱會出席人數
                  </h1>
                  <p className="text-xs text-white/80 mt-1">
                    點選場次與週次即可快速填寫或更新，系統自動對齊每週週三日期。
                  </p>
                </div>
              </div>

              {/* 月份切換列 */}
              <div className="mt-4 bg-white/12 backdrop-blur-xs rounded-2xl p-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  disabled={year <= 2024 && month <= 1}
                  className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center transition"
                  aria-label="上一個月"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="text-center">
                  <div className="font-num text-base sm:text-lg font-extrabold tracking-tight">
                    {year} 年 {month} 月
                  </div>
                  <div className="text-[11px] text-amber-200/95 font-semibold">
                    {weeks.length > 0
                      ? `本月共 ${weeks.length} 週（${weeks[0].wedLabel} 週三起）`
                      : '計算週次中...'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  disabled={year >= 2035 && month >= 12}
                  className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center transition"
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

            {/* 報數成功祝福卡 */}
            {celebration && (
              <div className="bg-white rounded-[26px] border-2 border-[#1F6E5C]/30 p-5 shadow-md animate-pop-in">
                <div className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#E8F4F0] text-[#1F6E5C] flex items-center justify-center shrink-0">
                    <Check className="w-6 h-6 stroke-[2.8]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-extrabold text-[#1E2B2A]">
                      {celebration.message}
                    </div>
                    <div className="text-xs font-bold text-[#1F6E5C] mt-0.5">
                      {celebration.sessionName} · {celebration.weekLabel}
                      {celebration.dateLabel ? ` · ${celebration.dateLabel}` : ''} →{' '}
                      {celebration.summaryText}
                    </div>
                    {celebration.verse && (
                      <div className="mt-2.5 bg-[#FAF8F4] rounded-xl p-2.5 border border-[#EAE4D8] text-xs text-[#4C5E5B] leading-relaxed">
                        「{celebration.verse.text}」
                        <span className="block text-[11px] font-bold text-[#7A8A87] mt-1">
                          —— {celebration.verse.ref}
                        </span>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setCelebration(null)}
                        className="px-3.5 py-2 rounded-xl bg-[#1F6E5C] text-white text-xs font-bold hover:bg-[#19594A] transition"
                      >
                        繼續填報其他場次
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('charts')}
                        className="px-3.5 py-2 rounded-xl bg-[#F4F1EA] text-[#1E2B2A] text-xs font-bold hover:bg-[#E9E4D8] transition"
                      >
                        查看祈禱會圖表
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 主填報卡片 */}
            <form
              ref={formCardRef}
              onSubmit={handleSubmit}
              className="bg-white rounded-[26px] border border-[#E8E3D9] p-4 sm:p-5 shadow-xs space-y-5 scroll-mt-16"
            >
              {/* 步驟 1：選擇祈禱會場次（不顯示同工姓名） */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="text-xs font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-[#1F6E5C] text-white text-[11px] flex items-center justify-center font-num">
                      1
                    </span>
                    <span>選擇祈禱會場次</span>
                  </label>
                  <span className="text-[11px] text-[#7A8A87] font-semibold">
                    {month}月已填 {monthData?.summary?.filledCount ?? 0} 格
                  </span>
                </div>

                {/* 每月大祈禱會置頂強調卡 */}
                {PRAYER_SESSIONS.filter((s) => s.isBig).map((s) => {
                  const active = selectedSession === s.key;
                  const row = rows.find((r) => r.key === s.key);
                  const reportedVal = row?.cells?.find((c) => c.status === 'normal' && c.count !== null);
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => handleSelectSession(s.key)}
                      className={`w-full mb-2.5 p-3.5 rounded-2xl border-2 text-left flex items-center justify-between gap-2 transition active:scale-[0.99] ${
                        active
                          ? 'border-amber-500 bg-amber-50/70 shadow-xs'
                          : 'border-[#EAE4D8] bg-[#FCFBF8] hover:border-amber-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-[#1E2B2A]">{s.name}</div>
                          <div className="text-[11px] text-[#6B7C79] truncate">{s.desc}</div>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] px-2.5 py-1 rounded-full font-extrabold shrink-0 font-num ${
                          reportedVal
                            ? 'bg-amber-600 text-white'
                            : 'bg-[#F0ECE4] text-[#6B7C79]'
                        }`}
                      >
                        {reportedVal ? `${reportedVal.count} 人` : '未報'}
                      </span>
                    </button>
                  );
                })}

                {/* 週間四場 2x2 大按鈕 */}
                <div className="grid grid-cols-2 gap-2">
                  {PRAYER_SESSIONS.filter((s) => !s.isBig).map((s) => {
                    const active = selectedSession === s.key;
                    const row = rows.find((r) => r.key === s.key);
                    const reported = row?.reportedWeeks || 0;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => handleSelectSession(s.key)}
                        className={`p-3 rounded-2xl border-2 text-left transition active:scale-[0.98] ${
                          active
                            ? 'border-[#1F6E5C] bg-[#EDF7F4] shadow-xs'
                            : 'border-[#EAE4D8] bg-white hover:border-[#C7DDD6]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#1E2B2A]">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: s.color }}
                            />
                            <span>{s.name}</span>
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px]">
                          <span className="text-[#6B7C79] font-semibold">{s.weekdayZh}</span>
                          <span
                            className={`font-num font-bold ${
                              reported > 0 ? 'text-[#1F6E5C]' : 'text-[#9AA8A5]'
                            }`}
                          >
                            已填 {reported}/{weeks.length || 4} 週
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 步驟 2：選擇週次（清楚標示每週週三起計日期） */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <label className="text-xs font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-[#1F6E5C] text-white text-[11px] flex items-center justify-center font-num">
                      2
                    </span>
                    <span>選擇週次（每週由週三起計）</span>
                  </label>
                </div>

                {loadingMonth && weeks.length === 0 ? (
                  <div className="text-xs text-[#6B7C79] py-3">載入週次中...</div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {weeks.map((w) => {
                      const active = selectedWeek === w.week;
                      const cell = activeRow?.cells?.find((c) => c.week === w.week);
                      const sessionDate = w.sessionDates?.[selectedSession];
                      const isBigRecommended = selectedSession === 'monthly_big' && w.week === 2;
                      return (
                        <button
                          key={w.week}
                          type="button"
                          onClick={() => {
                            setSelectedWeek(w.week);
                            setCelebration(null);
                          }}
                          className={`p-2.5 rounded-2xl border-2 text-left transition active:scale-[0.98] ${
                            active
                              ? 'border-[#1F6E5C] bg-[#1F6E5C] text-white shadow-sm'
                              : 'border-[#EAE4D8] bg-[#FCFBF8] text-[#1E2B2A] hover:border-[#9EC6BA]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold">第 {w.week} 週</span>
                            {cell?.status === 'normal' && cell.count !== null ? (
                              <span
                                className={`font-num text-[11px] px-1.5 py-0.5 rounded-md font-extrabold ${
                                  active
                                    ? 'bg-white/20 text-white'
                                    : 'bg-[#E6F4F0] text-[#1F6E5C]'
                                }`}
                              >
                                {cell.count}人
                              </span>
                            ) : cell?.status ? (
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold truncate max-w-[60px] ${
                                  active
                                    ? 'bg-amber-300/25 text-amber-100'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {cell.note || '暫停'}
                              </span>
                            ) : isBigRecommended ? (
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${
                                  active
                                    ? 'bg-amber-300/25 text-amber-100'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                常規
                              </span>
                            ) : null}
                          </div>
                          <div
                            className={`text-[11px] font-bold mt-1 font-num ${
                              active ? 'text-amber-200' : 'text-[#1F6E5C]'
                            }`}
                          >
                            {w.wedLabel} 週三起
                          </div>
                          {sessionDate && (
                            <div
                              className={`text-[10px] mt-0.5 ${
                                active ? 'text-white/80' : 'text-[#7A8A87]'
                              }`}
                            >
                              本場：{sessionDate.zhDate}（{sessionDate.weekdayZh}）
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 步驟 3：填寫人數或暫停狀態 */}
              <div className="pt-1 border-t border-[#F0ECE4]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <label className="text-xs font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-[#1F6E5C] text-white text-[11px] flex items-center justify-center font-num">
                      3
                    </span>
                    <span>
                      填寫「{activeSessionObj.name}」出席人數
                    </span>
                  </label>
                  {activeExactDate && (
                    <span className="text-[11px] font-bold text-[#1F6E5C] bg-[#E8F4F0] px-2.5 py-0.5 rounded-full">
                      {activeExactDate}
                    </span>
                  )}
                </div>

                {/* 狀態切換（正常聚會 / 暫停休息 / 特別備註） */}
                <div className="grid grid-cols-3 gap-1.5 bg-[#F4F1EA] p-1 rounded-xl mb-3">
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
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => adjustCount(-1)}
                        className="w-12 h-14 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] flex items-center justify-center active:scale-95 transition shrink-0"
                        aria-label="減一人"
                      >
                        <Minus className="w-5 h-5" />
                      </button>
                      <div className="relative flex-1">
                        <input
                          ref={countInputRef}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={countInput}
                          onChange={(e) => setCountInput(e.target.value.replace(/[^\d]/g, ''))}
                          placeholder={selectedSession === 'monthly_big' ? '例：145' : '例：15'}
                          className="w-full h-14 px-4 pr-10 rounded-2xl border-2 border-[#D9D3C7] focus:border-[#1F6E5C] focus:outline-none text-center font-num text-2xl font-extrabold text-[#1E2B2A] bg-[#FCFBF8]"
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-[#7A8A87]">
                          人
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => adjustCount(1)}
                        className="w-12 h-14 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4D8] text-[#1E2B2A] flex items-center justify-center active:scale-95 transition shrink-0"
                        aria-label="加一人"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      maxLength={80}
                      placeholder="可選備註（例如：聯合祈禱、公假後等，留空即可）"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5DFD2] text-xs text-[#1E2B2A] bg-[#FCFBF8] focus:border-[#1F6E5C] focus:outline-none"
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
                      className="w-full px-3.5 py-3 rounded-xl border-2 border-[#D9D3C7] text-sm font-semibold text-[#1E2B2A] bg-[#FCFBF8] focus:border-[#1F6E5C] focus:outline-none"
                    />
                  </div>
                )}

                {submitError && (
                  <div className="mt-3 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {submitError}
                  </div>
                )}

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 h-12 rounded-2xl bg-[#1F6E5C] hover:bg-[#195A4B] disabled:opacity-60 text-white text-sm font-extrabold shadow-sm active:scale-[0.99] transition flex items-center justify-center gap-1.5"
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
                      disabled={submitting}
                      onClick={handleClearCell}
                      className="h-12 px-3.5 rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold flex items-center gap-1 shrink-0 transition"
                      title="清除此格紀錄"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>清除</span>
                    </button>
                  )}
                </div>
              </div>
            </form>

            {/* 本月祈禱會一覽表（教牧點任何一格即可直接編輯） */}
            <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 shadow-2xs">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-extrabold text-[#1E2B2A]">
                    {year} 年 {month} 月祈禱會一覽表
                  </h2>
                  <p className="text-[11px] text-[#6B7C79] mt-0.5">
                    點擊表格中任意一格即可即時修改人數（每週由週三起計）
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto -mx-1 px-1">
                <table className="w-full text-xs border-collapse min-w-[440px]">
                  <thead>
                    <tr className="bg-[#F4F1EA] text-[#4A5B58]">
                      <th className="py-2 px-2 text-left rounded-l-xl font-bold">場次</th>
                      {weeks.map((w) => (
                        <th key={w.week} className="py-2 px-1.5 text-center font-bold">
                          <div>W{w.week}</div>
                          <div className="font-num text-[10px] font-extrabold text-[#1F6E5C]">
                            {w.wedLabel}
                          </div>
                        </th>
                      ))}
                      <th className="py-2 px-2 text-right rounded-r-xl font-extrabold">月均</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE4]">
                    {rows.map((row) => (
                      <tr
                        key={row.key}
                        className={row.isBig ? 'bg-amber-50/45' : 'hover:bg-[#FAF8F4]'}
                      >
                        <td className="py-2 px-2 font-extrabold text-[#1E2B2A] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: row.color }}
                            />
                            <span>{row.shortName}</span>
                          </span>
                        </td>
                        {row.cells.map((cell) => {
                          const isSelected =
                            selectedSession === row.key && selectedWeek === cell.week;
                          return (
                            <td key={cell.week} className="py-1.5 px-1 text-center">
                              <button
                                type="button"
                                onClick={() => handleTapTableCell(row.key, cell.week)}
                                className={`w-full min-h-[34px] px-1 rounded-xl font-num text-xs font-extrabold transition ${
                                  isSelected
                                    ? 'bg-[#1F6E5C] text-white ring-2 ring-[#1F6E5C]/30'
                                    : cell.status === 'normal' && cell.count !== null
                                    ? row.isBig
                                      ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                                      : 'bg-[#EDF7F4] text-[#1F6E5C] hover:bg-[#D8EFE8]'
                                    : cell.status
                                    ? 'bg-rose-50 text-rose-700 text-[10px] hover:bg-rose-100'
                                    : 'bg-[#F7F5F0] text-[#B3BEB9] hover:bg-[#ECE8DE]'
                                }`}
                              >
                                {cell.status === 'normal' && cell.count !== null
                                  ? cell.count
                                  : cell.status
                                  ? (cell.note || '暫停').slice(0, 4)
                                  : '—'}
                              </button>
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-right font-num font-extrabold text-[#1E2B2A]">
                          {row.monthAvg ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[#E5DFD2] bg-[#FAF8F4]">
                      <td className="py-2 px-2 font-extrabold text-[#1F6E5C]">週合計</td>
                      {(monthData?.weeklyTotals || []).map((wt) => (
                        <td
                          key={wt.week}
                          className="py-2 px-1 text-center font-num font-extrabold text-[#1F6E5C]"
                        >
                          {wt.allTotal > 0 ? wt.allTotal : '—'}
                        </td>
                      ))}
                      <td className="py-2 px-2 text-right font-num font-extrabold text-[#1F6E5C]">
                        {monthData?.summary?.regularAvgSum || '—'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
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
    </div>
  );
}
