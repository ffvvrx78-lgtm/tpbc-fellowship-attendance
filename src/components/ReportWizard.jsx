import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import confetti from 'canvas-confetti';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Sparkles,
  Flame,
  Trophy,
  Coffee,
  Minus,
  Plus,
  BarChart3,
  RotateCcw,
  Users,
  CalendarDays,
  ArrowRight,
  HeartHandshake,
  Lock,
  Unlock,
  Clock,
} from 'lucide-react';
import { api } from '../api.js';
import FellowshipPickerModal from './FellowshipPickerModal.jsx';
import { getHongKongToday } from '../../shared/monthLock.mjs';

const SPECIAL_REASONS = [
  { label: '休團', status: 'suspended' },
  { label: '紅雨 / 風球', status: 'suspended' },
  { label: '公眾假期', status: 'suspended' },
  { label: '農曆年', status: 'suspended' },
  { label: '營會 / 旅行', status: 'special' },
  { label: '聯合聚會', status: 'special' },
];

function getGreetingByHour() {
  const h = new Date().getHours();
  if (h < 12) return '早安';
  if (h < 18) return '午安';
  return '晚安';
}

export default function ReportWizard({
  fellowships,
  selectedFellowship,
  onSelectFellowship,
  onGoToCharts,
  prefillTarget,
  onClearPrefill,
  communityPulse,
  onAttendanceSaved,
}) {
  // 三步精靈狀態：1 = 問所屬團契, 2 = 選月份及第1-5週, 3 = 輸入人數並提交
  const [step, setStep] = useState(1);
  const [pickerOpen, setPickerOpen] = useState(false);

  // 預設為香港時間當前年月
  const hkNow = getHongKongToday();
  const [year, setYear] = useState(hkNow.year);
  const [month, setMonth] = useState(hkNow.month);
  const [selectedWeek, setSelectedWeek] = useState(null);

  // 該團契本月 1-5 週實時狀態（含序號防競態與錯誤顯示）
  const [monthState, setMonthState] = useState(null);
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [monthLoadError, setMonthLoadError] = useState('');
  const monthReqIdRef = useRef(0);

  // 步驟 3 表單欄位
  const [entryMode, setEntryMode] = useState('normal'); // 'normal' | 'special'
  const [countInput, setCountInput] = useState('');
  const [specialNote, setSpecialNote] = useState('休團');
  const [specialStatus, setSpecialStatus] = useState('suspended');
  const [normalNote, setNormalNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // 報數成功心理慶祝彈窗
  const [celebration, setCelebration] = useState(null);

  const loadMonthState = useCallback(async (fid, y, m) => {
    if (!fid) return;
    const reqId = ++monthReqIdRef.current;
    setLoadingMonth(true);
    setMonthLoadError('');
    setMonthState(null);
    try {
      const data = await api.getFellowshipMonth(fid, y, m);
      if (monthReqIdRef.current === reqId) {
        setMonthState(data);
      }
    } catch (err) {
      if (monthReqIdRef.current === reqId) {
        setMonthLoadError(err.message || '載入本月報數資料失敗，請重試');
      }
    } finally {
      if (monthReqIdRef.current === reqId) {
        setLoadingMonth(false);
      }
    }
  }, []);

  useEffect(() => {
    if (selectedFellowship && step >= 2) {
      loadMonthState(selectedFellowship.id, year, month);
    }
  }, [selectedFellowship, year, month, step, loadMonthState]);

  // 慶祝彈窗開啟時鎖定背景捲動並支援 Escape 關閉
  useEffect(() => {
    if (!celebration) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setCelebration(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [celebration]);

  // 支援從「團契圖表」點擊某週直接跳入修改（自動忽略已鎖定月份）
  useEffect(() => {
    if (prefillTarget && selectedFellowship) {
      if (prefillTarget.isLocked) {
        onClearPrefill?.();
        return;
      }
      setYear(prefillTarget.year);
      setMonth(prefillTarget.month);
      setSelectedWeek(prefillTarget.week);
      if (prefillTarget.status && prefillTarget.status !== 'normal') {
        setEntryMode('special');
        setSpecialStatus(prefillTarget.status);
        setSpecialNote(prefillTarget.note || '休團');
      } else {
        setEntryMode('normal');
        setCountInput(prefillTarget.count !== null && prefillTarget.count !== undefined ? String(prefillTarget.count) : '');
        setNormalNote(prefillTarget.note || '');
      }
      setStep(3);
      onClearPrefill?.();
    }
  }, [prefillTarget, selectedFellowship, onClearPrefill]);

  const handleChooseFellowship = (f) => {
    onSelectFellowship(f);
    setErrorMsg('');
    setStep(2);
  };

  const maxAllowedYm = hkNow.year * 12 + hkNow.month;
  const minAllowedYm = 2024 * 12 + 1;
  const canShiftPrev = year * 12 + month > minAllowedYm;
  const canShiftNext = year * 12 + month < maxAllowedYm;

  const handleShiftMonth = (delta) => {
    let nextM = month + delta;
    let nextY = year;
    if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    } else if (nextM < 1) {
      nextM = 12;
      nextY -= 1;
    }
    const nextYm = nextY * 12 + nextM;
    if (nextYm < minAllowedYm || nextYm > maxAllowedYm) return;
    setYear(nextY);
    setMonth(nextM);
  };

  const handleChooseWeek = (wObj) => {
    if (monthState?.lockInfo?.isLocked) return;
    if (navigator.vibrate) navigator.vibrate(12);
    setSelectedWeek(wObj.week);
    setErrorMsg('');
    if (wObj.reported) {
      if (wObj.status === 'normal' && wObj.count !== null) {
        setEntryMode('normal');
        setCountInput(String(wObj.count));
        setNormalNote(wObj.note || '');
      } else {
        setEntryMode('special');
        setSpecialStatus(wObj.status || 'suspended');
        setSpecialNote(wObj.note || '休團');
      }
    } else {
      setEntryMode('normal');
      // 若有上次聚會人數，先保留空白但提供一鍵填入參考，避免誤按提交舊數字
      setCountInput('');
      setNormalNote('');
    }
    setStep(3);
  };

  const adjustCount = (delta) => {
    if (navigator.vibrate) navigator.vibrate(10);
    // 空白時從 0 起算，避免與畫面上顯示的 placeholder 0 落差（一鍵填入上次人數已有獨立按鈕）
    const base = countInput === '' ? 0 : Math.max(0, parseInt(countInput, 10) || 0);
    const next = Math.max(0, Math.min(2000, base + delta));
    setCountInput(String(next));
    setErrorMsg('');
  };

  const fireBlessingConfetti = () => {
    try {
      confetti({
        particleCount: 55,
        spread: 68,
        origin: { y: 0.58 },
        colors: ['#1F6E5C', '#D98A2B', '#52B788', '#F4C95D', '#FFFFFF'],
        disableForReducedMotion: true,
      });
      setTimeout(() => {
        confetti({
          particleCount: 28,
          angle: 60,
          spread: 50,
          origin: { x: 0.1, y: 0.65 },
          colors: ['#1F6E5C', '#D98A2B', '#F4C95D'],
          disableForReducedMotion: true,
        });
        confetti({
          particleCount: 28,
          angle: 120,
          spread: 50,
          origin: { x: 0.9, y: 0.65 },
          colors: ['#1F6E5C', '#D98A2B', '#F4C95D'],
          disableForReducedMotion: true,
        });
      }, 220);
    } catch {
      // ignore on headless environments
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (entryMode === 'normal') {
      const normalized = countInput
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .trim();
      if (normalized === '' || !/^\d+$/.test(normalized)) {
        setErrorMsg('請先輸入本週出席人數（或點按 + / - 調整）');
        return;
      }
      const numVal = parseInt(normalized, 10);
      if (numVal < 0 || numVal > 2000) {
        setErrorMsg('出席人數須為 0 至 2000 之間的整數');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload =
        entryMode === 'normal'
          ? {
              fellowshipId: selectedFellowship.id,
              year,
              month,
              week: selectedWeek,
              count: parseInt(countInput.trim(), 10),
              status: 'normal',
              note: normalNote.trim(),
            }
          : {
              fellowshipId: selectedFellowship.id,
              year,
              month,
              week: selectedWeek,
              count: null,
              status: specialStatus,
              note: specialNote.trim() || '休團',
            };

      const res = await api.submitAttendance(payload);
      setMonthState(res.monthState);
      setCelebration(res);
      onAttendanceSaved?.();
      if (navigator.vibrate) navigator.vibrate([25, 45, 35]);
      fireBlessingConfetti();
    } catch (err) {
      setErrorMsg(err.message || '提交失敗，請再試一次');
    } finally {
      setSubmitting(false);
    }
  };

  const reportedWeeksCount = monthState?.reportedWeeksCount || 0;
  const progressPct = Math.min(100, Math.round((reportedWeeksCount / 4) * 100));
  const lockInfo = monthState?.lockInfo || null;
  const isMonthLocked = Boolean(lockInfo?.isLocked);

  return (
    <div className="space-y-4">
      {/* 頂部三步進度指示器（減少認知負荷，營造順暢節奏感） */}
      <div className="flex items-center justify-between px-1">
        {[
          { num: 1, label: '所屬團契' },
          { num: 2, label: '選擇週次' },
          { num: 3, label: '填報人數' },
        ].map((item, idx) => {
          const isDone = step > item.num;
          const isActive = step === item.num;
          const clickable =
            item.num === 1 || (item.num === 2 && Boolean(selectedFellowship));
          return (
            <React.Fragment key={item.num}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStep(item.num)}
                className={`flex items-center gap-1.5 transition ${
                  clickable ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold font-num flex items-center justify-center transition-all ${
                    isDone
                      ? 'bg-[#1F6E5C] text-white'
                      : isActive
                      ? 'bg-[#1F6E5C] text-white ring-4 ring-[#1F6E5C]/15 scale-105'
                      : 'bg-[#EAE5DC] text-[#7D8E8B]'
                  }`}
                >
                  {isDone ? '✓' : item.num}
                </span>
                <span
                  className={`text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
                    isActive
                      ? 'text-[#1E2B2A]'
                      : isDone
                      ? 'text-[#1F6E5C]'
                      : 'text-[#8C9B98]'
                  }`}
                >
                  {item.label}
                </span>
              </button>
              {idx < 2 && (
                <div className="flex-1 h-[2px] mx-1.5 sm:mx-2 rounded-full bg-[#E8E3D9] overflow-hidden">
                  <div
                    className="h-full bg-[#1F6E5C] transition-all duration-300"
                    style={{ width: step > item.num ? '100%' : '0%' }}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* ================= 步驟 1：「平安，請問你所屬的團契是？」 ================= */}
      {step === 1 && (
        <div key="step-1" className="animate-step-in space-y-4">
          <div className="relative overflow-hidden bg-white rounded-[28px] p-6 border border-[#E8E3D9] shadow-[0_10px_30px_-12px_rgba(31,110,92,0.12)]">
            {/* 柔和晨光漸層光暈 */}
            <div
              className="absolute -top-16 -right-16 w-44 h-44 rounded-full pointer-events-none opacity-60"
              style={{
                background:
                  'radial-gradient(circle, rgba(217,138,43,0.18) 0%, rgba(31,110,92,0.06) 55%, transparent 75%)',
              }}
            />

            <div className="relative">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8F4F0] text-[#1F6E5C] text-xs font-bold mb-4">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{getGreetingByHour()} · 輕鬆 15 秒完成報數</span>
              </div>

              <h1 className="text-[22px] sm:text-[27px] font-extrabold text-[#1E2B2A] leading-snug tracking-tight">
                平安，請問你所屬的團契是？
              </h1>
              <p className="text-sm text-[#617370] mt-2 leading-relaxed">
                點按下方選單選擇你的團契，系統會即時為你記錄每週相聚並繪製專屬統計圖表。
              </p>

              {/* 大型觸控選單觸發按鈕 */}
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="mt-6 w-full min-h-[64px] px-4 sm:px-5 py-3.5 rounded-2xl bg-[#1F6E5C] hover:bg-[#195A4B] text-white shadow-[0_8px_20px_-6px_rgba(31,110,92,0.45)] flex items-center justify-between gap-3 transition-all active:scale-[0.98]"
              >
                <div className="flex items-center gap-3 text-left min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5 text-amber-200" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-white/75 font-medium">
                      {selectedFellowship ? `目前：${selectedFellowship.name} · 點按更換` : '點按開啟團契選單'}
                    </div>
                    <div className="text-[16px] sm:text-[17px] font-bold tracking-wide truncate">
                      {selectedFellowship ? '選擇或更換其他團契' : '請選擇你的團契'}
                    </div>
                  </div>
                </div>
                <ChevronDown className="w-5 h-5 text-white/85 shrink-0" />
              </button>

              {/* 若曾經選過團契，提供一鍵快速繼續卡（減少重複摩擦） */}
              {selectedFellowship && (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="mt-3 w-full px-4 py-3.5 rounded-2xl bg-[#FDF4E7] hover:bg-[#FCEAD1] border border-[#F2D9B3] flex items-center justify-between gap-2 transition active:scale-[0.98]"
                >
                  <div className="flex items-center gap-2.5 text-left">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#D98A2B] shrink-0" />
                    <div>
                      <div className="text-xs text-[#9C6117] font-medium">
                        上次所屬團契 · 直接繼續
                      </div>
                      <div className="text-[15px] font-bold text-[#472F0F]">
                        繼續以「{selectedFellowship.name}」報數
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#B77019] shrink-0" />
                </button>
              )}

              {/* 當眼截數鎖定提示（次月 5 日自動鎖定） */}
              <div className="mt-4 p-3.5 rounded-2xl bg-[#FFF8EC] border border-[#F3D8A8] flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-[#D98A2B]/15 text-[#B46910] flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="text-xs leading-relaxed text-[#6E4713]">
                  <span className="font-extrabold text-[#8A500B]">截數鎖定提示：</span>
                  每月報數將於<strong className="font-extrabold text-[#8A500B]">次月 5 日自動鎖定</strong>（例如 11 月人數於 12 月 5 日起鎖定），過期後需聯絡管理員解鎖方可補報。
                </div>
              </div>
            </div>
          </div>

          {/* 教會同心社群暖心提示卡（Social Proof + 歸屬感） */}
          <div className="bg-white/90 rounded-2xl p-4 border border-[#E8E3D9] flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#FDF4E7] text-[#D98A2B] flex items-center justify-center shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#1E2B2A]">
                全教會同心守望牧養
              </div>
              <p className="text-xs text-[#6B7C79] mt-0.5 leading-relaxed">
                {communityPulse
                  ? `最新月份已有 ${communityPulse.latestMonthReported} / ${communityPulse.activeFellowships} 個團契同心完成報數，每月月頭截數呈交執事會報告。`
                  : '請於每月月尾前報齊人數，月頭將截數呈交執事會報告。'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================= 步驟 2：選擇報數月份與第 1 週至第 5 週 ================= */}
      {step === 2 && selectedFellowship && (
        <div key="step-2" className="animate-step-in space-y-4">
          {/* 已選團契卡片（320px 維持牧區標籤與團契名皆不折行截斷） */}
          <div className="bg-white rounded-[24px] p-3.5 sm:p-4 border border-[#E8E3D9] shadow-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#E8F4F0] text-[#1F6E5C] font-extrabold text-base sm:text-lg flex items-center justify-center shrink-0">
                {selectedFellowship.name.slice(0, 1)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[16px] sm:text-[17px] font-extrabold text-[#1E2B2A] whitespace-nowrap">
                    {selectedFellowship.name}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#F3F0E9] text-[#5C6E6B] whitespace-nowrap shrink-0">
                    {selectedFellowship.zone}區
                  </span>
                </div>
                <div className="text-xs text-[#738481] mt-0.5 flex flex-wrap items-center gap-x-1.5">
                  <span className="whitespace-nowrap">{selectedFellowship.zone}區團契</span>
                  {monthState?.consecutiveMonths > 0 && (
                    <span className="text-[#C87A1E] font-semibold whitespace-nowrap">
                      · 🔥 連續記錄 {monthState.consecutiveMonths} 個月
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="shrink-0 whitespace-nowrap px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#F4F1EA] hover:bg-[#E9E4DA] text-xs font-bold text-[#1F6E5C] transition active:scale-95"
            >
              更換
            </button>
          </div>

          {/* 選擇月份與第 1–5 週卡片 */}
          <div className="bg-white rounded-[28px] p-5 border border-[#E8E3D9] shadow-[0_10px_28px_-14px_rgba(31,110,92,0.12)]">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-[20px] font-extrabold text-[#1E2B2A]">
                  請問你要報數哪一週？
                </h2>
                <p className="text-xs text-[#6B7C79] mt-0.5">
                  每月提供第 1 週至第 5 週，已報週次亦可點擊修改
                </p>
              </div>
            </div>

            {/* 月份切換列（上限至香港時間當月，避免遊客誤入未來月份） */}
            <div className="flex items-center justify-between bg-[#F6F3EC] rounded-2xl p-1.5 mb-4">
              <button
                type="button"
                disabled={!canShiftPrev}
                onClick={() => handleShiftMonth(-1)}
                className="w-10 h-10 rounded-xl bg-white shadow-xs flex items-center justify-center text-[#394B48] hover:text-[#1F6E5C] disabled:opacity-35 disabled:cursor-not-allowed active:scale-95 transition"
                aria-label="上一個月"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-[16px] font-extrabold text-[#1E2B2A] font-num">
                <CalendarDays className="w-4 h-4 text-[#1F6E5C]" />
                <span>
                  {year} 年 {month} 月
                </span>
              </div>
              <button
                type="button"
                disabled={!canShiftNext}
                onClick={() => handleShiftMonth(1)}
                className="w-10 h-10 rounded-xl bg-white shadow-xs flex items-center justify-center text-[#394B48] hover:text-[#1F6E5C] disabled:opacity-35 disabled:cursor-not-allowed active:scale-95 transition"
                aria-label="下一個月"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {monthLoadError && (
              <div className="mb-4 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-2">
                <span>{monthLoadError}</span>
                <button
                  type="button"
                  onClick={() => loadMonthState(selectedFellowship.id, year, month)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold shrink-0"
                >
                  重試
                </button>
              </div>
            )}

            {/* 報數月份鎖定／解鎖狀態提示（次月 5 日起自動鎖定，管理員可解鎖） */}
            {!loadingMonth && isMonthLocked && (
              <div className="mb-4 p-3.5 rounded-2xl bg-[#F4F3F0] border border-[#DBD7CE] flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#2C3A38] text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-extrabold text-[#1E2B2A]">
                    {year} 年 {month} 月報數已鎖定
                  </div>
                  <p className="text-[11px] text-[#5E6E6B] mt-0.5 leading-relaxed">
                    {lockInfo?.reason === 'admin_locked'
                      ? '此月份已由管理員手動鎖定，目前僅供查閱，遊客未能報數或修改；如需補報請聯絡管理員解鎖。'
                      : lockInfo?.reason === 'future'
                      ? '此月份尚未到達，目前僅開放當月及已解鎖月份報數。'
                      : `已過次月 5 日（${lockInfo?.lockDeadlineLabel}）截數期限，目前僅供查閱，遊客未能報數或修改；如需補報請聯絡管理員解鎖。`}
                  </p>
                </div>
              </div>
            )}

            {!loadingMonth && !isMonthLocked && lockInfo?.reason === 'admin_unlocked' && (
              <div className="mb-4 px-3.5 py-2.5 rounded-2xl bg-[#E8F4F0] border border-[#B5DDD0] flex items-center gap-2 text-xs font-bold text-[#1F6E5C]">
                <Unlock className="w-4 h-4 shrink-0" />
                <span>管理員已臨時解鎖 {year}年{month}月，現開放補報</span>
              </div>
            )}

            {!loadingMonth && !isMonthLocked && lockInfo?.reason === 'open' && (
              <div className="mb-4 p-3 rounded-2xl bg-[#FFF8EC] border border-[#F3D8A8] flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-[#C67714] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#6E4713]">
                  <strong className="font-extrabold text-[#8A500B]">
                    {year}年{month}月截數日：{lockInfo.lockDeadlineLabel}
                  </strong>
                  （次月 5 日起將自動鎖定，遊客不能報數，需由管理員解鎖）
                </div>
              </div>
            )}

            {/* 目標梯度心理進度條 (Goal-Gradient Effect) */}
            <div className="mb-4 px-1">
              <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                <span className="font-semibold text-[#5A6D6A]">
                  本月報數進度（已記錄 <span className="font-num font-bold text-[#1F6E5C]">{reportedWeeksCount}</span> 週）
                </span>
                {monthState?.monthAvg !== null && monthState?.monthAvg !== undefined && (
                  <span className="text-[#1F6E5C] font-bold font-num shrink-0">
                    本月均 {monthState.monthAvg} 人
                  </span>
                )}
              </div>
              <div className="h-2 rounded-full bg-[#EFECE5] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isMonthLocked
                      ? 'bg-[#8F9E9B]'
                      : 'bg-gradient-to-r from-[#1F6E5C] to-[#34A085]'
                  }`}
                  style={{ width: `${Math.max(reportedWeeksCount > 0 ? 18 : 6, progressPct)}%` }}
                />
              </div>
            </div>

            {/* 第 1 週至第 5 週大型觸控選項 */}
            {loadingMonth ? (
              <div className="space-y-2.5 py-2">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-[64px] rounded-2xl bg-[#F3F0E9] animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {(monthState?.weeks || [1, 2, 3, 4, 5].map((w) => ({ week: w, reported: false }))).map(
                  (wObj) => {
                    const isNormal = wObj.reported && wObj.status === 'normal';
                    const isSpecial = wObj.reported && wObj.status !== 'normal';
                    return (
                      <button
                        key={wObj.week}
                        type="button"
                        disabled={isMonthLocked}
                        onClick={() => handleChooseWeek(wObj)}
                        className={`w-full min-h-[64px] px-4 py-3 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all ${
                          isMonthLocked
                            ? 'bg-[#F8F7F4] border-[#E8E4DC] cursor-not-allowed opacity-85'
                            : isNormal
                            ? 'bg-[#EEF7F4] border-[#B6DDD0] hover:border-[#1F6E5C] active:scale-[0.98]'
                            : isSpecial
                            ? 'bg-[#FEF8EE] border-[#F0D6AA] hover:border-[#D98A2B] active:scale-[0.98]'
                            : 'bg-white border-[#EAE5DC] hover:border-[#1F6E5C] hover:bg-[#FAFDFC] active:scale-[0.98]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-10 h-10 rounded-xl font-bold text-sm font-num flex items-center justify-center shrink-0 ${
                              isMonthLocked
                                ? 'bg-[#E5E2DA] text-[#6B7A77]'
                                : isNormal
                                ? 'bg-[#1F6E5C] text-white'
                                : isSpecial
                                ? 'bg-[#D98A2B] text-white'
                                : 'bg-[#F4F1EA] text-[#4C5F5C]'
                            }`}
                          >
                            W{wObj.week}
                          </div>
                          <div className="text-left">
                            <div className="text-[16px] font-bold text-[#1E2B2A]">
                              第 {wObj.week} 週
                            </div>
                            <div className="text-xs text-[#6B7C79]">
                              {isMonthLocked
                                ? isNormal
                                  ? `已報數${wObj.note ? ` · ${wObj.note}` : ''} · 已鎖定`
                                  : isSpecial
                                  ? `${wObj.note || '休團'} · 已鎖定`
                                  : '已過截數期 · 已鎖定'
                                : isNormal
                                ? `已報數${wObj.note ? ` · ${wObj.note}` : ' · 點擊可更新'}`
                                : isSpecial
                                ? `${wObj.note || '休團'} · 點擊可更改`
                                : '尚未報數 · 點擊填寫'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isMonthLocked ? (
                            isNormal ? (
                              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-[#52625F] font-extrabold font-num text-[14px] border border-[#DDD9D0]">
                                <Lock className="w-3.5 h-3.5 text-[#7E8E8B]" />
                                {wObj.count} 人
                              </span>
                            ) : isSpecial ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white text-[#7A6B55] font-bold text-xs border border-[#E5DEC9]">
                                <Lock className="w-3 h-3" />
                                {wObj.note || '休團'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#ECEAE4] text-[#7D8C89] text-xs font-bold">
                                <Lock className="w-3.5 h-3.5" />
                                已鎖定
                              </span>
                            )
                          ) : isNormal ? (
                            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-[#1F6E5C] font-extrabold font-num text-[15px] shadow-2xs border border-[#CBE8DE]">
                              <CheckCircle2 className="w-4 h-4" />
                              {wObj.count} 人
                            </span>
                          ) : isSpecial ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white text-[#B36C14] font-bold text-xs border border-[#F2D9B3]">
                              <Coffee className="w-3.5 h-3.5" />
                              {wObj.note || '休團'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#F6F3EC] text-[#1F6E5C] text-xs font-bold">
                              報數 <ArrowRight className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 步驟 3：輸入出席人數並提交 ================= */}
      {step === 3 && selectedFellowship && selectedWeek && (
        <form
          key="step-3"
          onSubmit={handleSubmit}
          className="animate-step-in space-y-4"
        >
          <div className="bg-white rounded-[28px] p-5 border border-[#E8E3D9] shadow-[0_10px_28px_-14px_rgba(31,110,92,0.14)]">
            {/* 返回與位置標記 */}
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#5A6D6A] hover:text-[#1F6E5C] py-1 pr-2 active:scale-95 transition"
              >
                <ChevronLeft className="w-4 h-4" />
                重選週次
              </button>
              <span className="px-3 py-1 rounded-full bg-[#E8F4F0] text-[#1F6E5C] text-xs font-bold">
                {selectedFellowship.name} · {year}年{month}月 第{selectedWeek}週
              </span>
            </div>

            <h2 className="text-[21px] font-extrabold text-[#1E2B2A] text-center">
              本週出席人數是多少？
            </h2>

            {!isMonthLocked && lockInfo && (
              <div className="mt-2.5 flex justify-center">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF8EC] border border-[#F3D8A8] text-[11px] font-bold text-[#8A500B]">
                  <Clock className="w-3.5 h-3.5 text-[#C67714] shrink-0" />
                  <span>
                    {lockInfo.reason === 'admin_unlocked'
                      ? `管理員已臨時解鎖 ${year}年${month}月補報`
                      : `截數提示：${year}年${month}月將於 ${lockInfo.lockDeadlineShort} 起自動鎖定`}
                  </span>
                </span>
              </div>
            )}

            {/* 聚會狀態切換（正常聚會 vs 休團／特別情況） */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F4F1EA] rounded-2xl mt-4">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('normal');
                  setErrorMsg('');
                }}
                className={`py-2.5 rounded-xl text-sm font-bold transition ${
                  entryMode === 'normal'
                    ? 'bg-white text-[#1F6E5C] shadow-xs'
                    : 'text-[#6A7B78]'
                }`}
              >
                正常聚會報數
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('special');
                  setErrorMsg('');
                }}
                className={`py-2.5 rounded-xl text-sm font-bold transition ${
                  entryMode === 'special'
                    ? 'bg-white text-[#B77019] shadow-xs'
                    : 'text-[#6A7B78]'
                }`}
              >
                休團 / 特別情況
              </button>
            </div>

            {entryMode === 'normal' ? (
              <div className="mt-6 space-y-5">
                {/* 特大數字顯示＋手機數字鍵盤直接輸入 */}
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => adjustCount(-1)}
                    className="w-14 h-14 rounded-2xl bg-[#F4F1EA] hover:bg-[#E7E2D7] text-[#1E2B2A] flex items-center justify-center active:scale-90 transition shadow-2xs"
                    aria-label="減 1 人"
                  >
                    <Minus className="w-6 h-6" />
                  </button>

                  <div className="relative flex-1 max-w-[170px]">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={countInput}
                      onChange={(e) => {
                        const v = e.target.value
                          .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
                          .replace(/[^\d]/g, '')
                          .slice(0, 4);
                        setCountInput(v);
                        setErrorMsg('');
                      }}
                      placeholder="0"
                      aria-label="出席人數"
                      className="w-full h-20 text-center text-[46px] font-extrabold font-num text-[#1F6E5C] bg-[#F7FAF9] rounded-3xl border-2 border-[#CBE4DC] focus:border-[#1F6E5C] focus:bg-white focus:outline-none transition"
                    />
                    <span className="absolute right-3.5 bottom-2.5 text-xs font-bold text-[#7F9792] pointer-events-none">
                      人
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => adjustCount(1)}
                    className="w-14 h-14 rounded-2xl bg-[#E8F4F0] hover:bg-[#D5ECE4] text-[#1F6E5C] flex items-center justify-center active:scale-90 transition shadow-2xs"
                    aria-label="加 1 人"
                  >
                    <Plus className="w-6 h-6" />
                  </button>
                </div>

                {/* 快速微調 -5 / +5 與 上次聚會一鍵參考（對稱雙層，手機不換行錯位） */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => adjustCount(-5)}
                      className="px-4 py-1.5 rounded-full bg-[#F4F1EA] hover:bg-[#E7E2D7] text-xs font-bold font-num text-[#546562] active:scale-95 transition"
                    >
                      -5 人
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustCount(5)}
                      className="px-4 py-1.5 rounded-full bg-[#E8F4F0] hover:bg-[#D4ECE3] text-xs font-bold font-num text-[#1F6E5C] active:scale-95 transition"
                    >
                      +5 人
                    </button>
                  </div>
                  {monthState?.lastNormal && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.vibrate) navigator.vibrate(12);
                          setCountInput(String(monthState.lastNormal.count));
                          setErrorMsg('');
                        }}
                        className="px-4 py-1.5 rounded-full bg-[#FDF4E7] hover:bg-[#FBE6C7] border border-[#F2D9B3] text-xs font-bold text-[#9C6117] active:scale-95 transition"
                      >
                        參考上次：{monthState.lastNormal.count} 人（一鍵填入）
                      </button>
                    </div>
                  )}
                </div>

                {/* 選填備註 */}
                <div>
                  <label className="block text-xs font-semibold text-[#6A7B78] mb-1.5 px-1">
                    備註（選填，如：新朋友、愛筵、聯合聚會）
                  </label>
                  <input
                    type="text"
                    value={normalNote}
                    onChange={(e) => setNormalNote(e.target.value)}
                    maxLength={60}
                    placeholder="沒有可留空"
                    className="w-full h-11 px-4 rounded-2xl bg-[#F6F3EC] text-[16px] sm:text-sm text-[#1E2B2A] placeholder:text-[#9AA8A5] border border-transparent focus:border-[#1F6E5C] focus:bg-white focus:outline-none transition"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <p className="text-xs text-[#6B7C79] text-center">
                  標記為休團或特別情況將不會拉低團契每月平均出席人數
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {SPECIAL_REASONS.map((r) => {
                    const active = specialNote === r.label;
                    return (
                      <button
                        key={r.label}
                        type="button"
                        onClick={() => {
                          setSpecialNote(r.label);
                          setSpecialStatus(r.status);
                        }}
                        className={`py-3 px-3 rounded-2xl text-sm font-bold border-2 transition active:scale-95 ${
                          active
                            ? 'bg-[#FDF4E7] border-[#D98A2B] text-[#8E530B]'
                            : 'bg-white border-[#EAE5DC] text-[#4C5F5C]'
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6A7B78] mb-1.5 px-1">
                    自訂說明（可自由修改）
                  </label>
                  <input
                    type="text"
                    value={specialNote}
                    onChange={(e) => setSpecialNote(e.target.value)}
                    maxLength={60}
                    placeholder="例如：團友婚禮、營會"
                    className="w-full h-11 px-4 rounded-2xl bg-[#F6F3EC] text-[16px] sm:text-sm text-[#1E2B2A] border border-transparent focus:border-[#D98A2B] focus:bg-white focus:outline-none transition"
                  />
                </div>
              </div>
            )}

            {isMonthLocked && (
              <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-[#F4F3F0] border border-[#DBD7CE] text-[#4C5C59] text-xs font-semibold text-center flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{year}年{month}月報數已鎖定，遊客未能提交；如需補報請聯絡管理員解鎖。</span>
              </div>
            )}

            {errorMsg && (
              <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">
                {errorMsg}
              </div>
            )}

            {/* 提交主按鈕 */}
            <button
              type="submit"
              disabled={submitting || isMonthLocked}
              className="mt-6 w-full h-14 rounded-2xl bg-[#1F6E5C] hover:bg-[#185B4C] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[17px] font-extrabold tracking-wide shadow-[0_10px_24px_-8px_rgba(31,110,92,0.55)] flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              {isMonthLocked ? (
                <>
                  <Lock className="w-5 h-5" />
                  <span>此月份已鎖定</span>
                </>
              ) : submitting ? (
                <span>正在呈交記錄…</span>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  <span>確認提交報數</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* ================= 報數成功心理成就慶祝彈窗 ================= */}
      {celebration &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162120]/60 backdrop-blur-[4px]"
            role="dialog"
            aria-modal="true"
            aria-label="報數成功，願主祝福你"
          >
          <div className="animate-pop-in w-full max-w-[400px] max-h-[90dvh] overflow-y-auto overscroll-contain bg-white rounded-[32px] p-5 sm:p-6 shadow-2xl border border-[#E8E3D9] text-center relative">
            {/* 頂部柔光 */}
            <div
              className="absolute inset-x-0 top-0 h-32 pointer-events-none"
              style={{
                background:
                  'linear-gradient(180deg, rgba(232,244,240,0.9) 0%, rgba(255,255,255,0) 100%)',
              }}
            />

            <div className="relative">
              {/* 動態勾選徽章 */}
              <div className="relative w-20 h-20 mx-auto mb-4 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-[#1F6E5C]/15 animate-pulse-ring" />
                <div className="relative w-18 h-18 rounded-full bg-gradient-to-br from-[#1F6E5C] to-[#2E947B] flex items-center justify-center shadow-lg">
                  <svg className="w-10 h-10" viewBox="0 0 40 40" fill="none" aria-hidden="true">
                    <path
                      d="M10.5 20.5L17 27L29.5 13.5"
                      stroke="#FFFFFF"
                      strokeWidth="4.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="animate-check-draw"
                    />
                  </svg>
                </div>
              </div>

              <h3 className="text-[24px] font-extrabold text-[#1E2B2A] tracking-tight">
                {celebration.message}
              </h3>

              {/* 已提交摘要標籤 */}
              <div className="inline-flex items-center gap-1.5 mt-2.5 px-3.5 py-1.5 rounded-full bg-[#F5F2EB] text-[#394B48] text-xs font-bold">
                <span>{celebration.record.fellowshipName}</span>
                <span>·</span>
                <span className="font-num">
                  {celebration.record.year}年{celebration.record.month}月 第{celebration.record.week}週
                </span>
                <span>·</span>
                <span className="text-[#1F6E5C] font-num">
                  {celebration.record.status === 'normal'
                    ? `${celebration.record.count} 人`
                    : celebration.record.note || '休團'}
                </span>
              </div>

              {/* 個人年度新高特別徽章（純自我突破，零比較壓力） */}
              {celebration.celebration.isPersonalBest && (
                <div className="mt-3 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-[#FDF4E7] to-[#FEF9EF] border border-[#F2D5A5] text-[#9A5D0F] text-xs font-bold flex items-center justify-center gap-1.5">
                  <Trophy className="w-4 h-4 text-[#D98A2B]" />
                  <span>
                    感謝主！寫下本團 {celebration.record.year} 年單週出席新高！
                  </span>
                </div>
              )}

              {/* 心理成就回饋格（成就感 + 社群歸屬感） */}
              <div className="grid grid-cols-2 gap-2.5 mt-4">
                <div className="rounded-2xl bg-[#F7FAF9] border border-[#DDEEE8] p-3 text-left">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-[#1F6E5C]">
                    <Flame className="w-3.5 h-3.5 text-[#D98A2B]" />
                    <span>本月忠心進度</span>
                  </div>
                  <div className="mt-1 text-lg font-extrabold font-num text-[#1E2B2A]">
                    已報 {celebration.celebration.reportedWeeksThisMonth} 週
                  </div>
                  <div className="text-[11px] text-[#6B7C79]">
                    連續參與 {celebration.celebration.consecutiveMonths} 個月
                  </div>
                </div>

                <div className="rounded-2xl bg-[#FDF9F2] border border-[#F2E3C9] p-3 text-left">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-[#9C6117]">
                    <HeartHandshake className="w-3.5 h-3.5 text-[#D98A2B]" />
                    <span>教會同心見證</span>
                  </div>
                  <div className="mt-1 text-lg font-extrabold font-num text-[#1E2B2A]">
                    {celebration.celebration.churchReportedCount} / {celebration.celebration.activeFellowshipTotal} 團
                  </div>
                  <div className="text-[11px] text-[#6B7C79]">
                    本月全教會已完成報數
                  </div>
                </div>
              </div>

              {/* 溫暖聖經祝福卡 */}
              {celebration.celebration.verse && (
                <div className="mt-4 p-4 rounded-2xl bg-[#FAF8F4] border border-[#EAE4D8] text-left">
                  <p className="text-[13px] text-[#354644] leading-relaxed font-medium">
                    「{celebration.celebration.verse.text}」
                  </p>
                  <p className="text-[11px] text-[#8A7553] font-bold mt-1.5 text-right">
                    — {celebration.celebration.verse.ref}
                  </p>
                </div>
              )}

              {/* 下一步行動按鈕 */}
              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setCelebration(null);
                    onGoToCharts?.();
                  }}
                  className="w-full h-12 rounded-2xl bg-[#1F6E5C] hover:bg-[#195B4C] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition"
                >
                  <BarChart3 className="w-4 h-4" />
                  <span>查看「{celebration.record.fellowshipName}」統計圖表</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCelebration(null);
                      setStep(2);
                    }}
                    className="h-11 rounded-2xl bg-[#F4F1EA] hover:bg-[#E9E4DA] text-[#3B4C49] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>再報另一週</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCelebration(null);
                      setStep(1);
                    }}
                    className="h-11 rounded-2xl bg-white border border-[#E2DDD2] hover:bg-[#F7F5F0] text-[#4C5F5C] text-xs font-bold active:scale-[0.98] transition"
                  >
                    完成返回首頁
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* 團契選擇彈窗 */}
      <FellowshipPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        fellowships={fellowships}
        selectedId={selectedFellowship?.id}
        onSelect={handleChooseFellowship}
      />
    </div>
  );
}
