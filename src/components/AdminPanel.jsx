import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldCheck,
  Lock,
  Unlock,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Download,
  Copy,
  Check,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Search,
  KeyRound,
  X,
  ClipboardList,
  BarChart3,
  Table2,
  Settings,
  FileSpreadsheet,
  Crown,
  Users,
  HeartHandshake,
} from 'lucide-react';
import { api, getStoredAdminToken, setStoredAdminToken } from '../api.js';
import ResponsiveChart from './ResponsiveChart.jsx';
import SheetSyncPanel from './SheetSyncPanel.jsx';
import AdminPrayerPanel from './AdminPrayerPanel.jsx';
import { getHongKongToday, parseStrictCount } from '../../shared/monthLock.mjs';
import { getMonthPasteStartCell, colIndexToLetter } from '../../shared/fellowshipXlsx.mjs';

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
}

export default function AdminPanel({ onClose, onDataChanged, initialModule = 'fellowship' }) {
  const hkNow = getHongKongToday();
  const [authed, setAuthed] = useState(Boolean(getStoredAdminToken()));
  const [adminRole, setAdminRole] = useState(''); // 'super_admin' | 'admin'
  const [verifying, setVerifying] = useState(Boolean(getStoredAdminToken()));
  const [passcode, setPasscode] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // 管理員頂層模組：fellowship（團契）| prayer（祈禱會）
  const [adminModule, setAdminModule] = useState(initialModule === 'prayer' ? 'prayer' : 'fellowship');
  // 團契管理員分頁：insights | matrix | board | sync | settings
  const [tab, setTab] = useState('insights');
  const [mode, setMode] = useState('yoy_25_26');
  const [zone, setZone] = useState('all');
  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const analyticsReqRef = useRef(0);

  // 全體矩陣排序與搜尋
  const [matrixQuery, setMatrixQuery] = useState('');
  const [matrixSort, setMatrixSort] = useState('pct_desc'); // pct_desc | pct_asc | avg26_desc | default

  // 本月截數監察板（動態預設香港當前年月）
  const [boardYear, setBoardYear] = useState(hkNow.year);
  const [boardMonth, setBoardMonth] = useState(hkNow.month);
  const [boardData, setBoardData] = useState(null);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [boardError, setBoardError] = useState('');
  const [copiedWa, setCopiedWa] = useState(false);
  const boardReqRef = useRef(0);

  // 格子快速編輯彈窗（保留原本備註與 special 狀態）
  const [editingCell, setEditingCell] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editMode, setEditMode] = useState('normal'); // normal | suspended | special | clear
  const [cellError, setCellError] = useState('');

  // 更改密碼（總管理員專屬）與 Excel 匯出
  const [passcodeTarget, setPasscodeTarget] = useState('admin'); // 'admin' | 'super_admin'
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exportYear, setExportYear] = useState(hkNow.year);
  const [exportMonth, setExportMonth] = useState(hkNow.month);
  const [exportingKey, setExportingKey] = useState('');
  const [copiedPasteInfo, setCopiedPasteInfo] = useState(null);
  const [boardExcelNotice, setBoardExcelNotice] = useState(null);

  useEffect(() => {
    if (!getStoredAdminToken()) return;
    api
      .adminVerify()
      .then((res) => {
        setAuthed(true);
        setAdminRole(res?.role === 'super_admin' ? 'super_admin' : 'admin');
      })
      .catch(() => {
        setStoredAdminToken('');
        setAuthed(false);
        setAdminRole('');
      })
      .finally(() => setVerifying(false));
  }, []);

  const loadAnalytics = useCallback(async () => {
    const reqId = ++analyticsReqRef.current;
    setLoadingAnalytics(true);
    try {
      const data = await api.getAdminAnalytics({ mode, zone });
      if (analyticsReqRef.current === reqId) setAnalytics(data);
    } catch (err) {
      if (err.status === 401) {
        setStoredAdminToken('');
        setAuthed(false);
      }
    } finally {
      if (analyticsReqRef.current === reqId) setLoadingAnalytics(false);
    }
  }, [mode, zone]);

  const loadBoard = useCallback(async () => {
    const reqId = ++boardReqRef.current;
    setLoadingBoard(true);
    setBoardError('');
    try {
      const data = await api.getAdminMonthlyBoard(boardYear, boardMonth);
      if (boardReqRef.current === reqId) setBoardData(data);
    } catch (err) {
      if (err.status === 401) {
        setStoredAdminToken('');
        setAuthed(false);
      } else if (boardReqRef.current === reqId) {
        setBoardError(err.message || '載入監察表失敗');
      }
    } finally {
      if (boardReqRef.current === reqId) setLoadingBoard(false);
    }
  }, [boardYear, boardMonth]);

  // 編輯格子彈窗開啟時鎖定背景捲動並支援 Escape 關閉
  useEffect(() => {
    if (!editingCell) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setEditingCell(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editingCell]);

  useEffect(() => {
    if (authed) {
      loadAnalytics();
    }
  }, [authed, loadAnalytics]);

  useEffect(() => {
    if (authed && tab === 'board') {
      loadBoard();
    }
  }, [authed, tab, loadBoard]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await api.adminLogin(passcode);
      setStoredAdminToken(res.token);
      setAdminRole(res.role === 'super_admin' ? 'super_admin' : 'admin');
      setAuthed(true);
      setPasscode('');
    } catch (err) {
      setLoginError(err.message || '密碼不正確');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    setStoredAdminToken('');
    setAuthed(false);
    setAdminRole('');
    onClose?.();
  };

  const handleCopyWhatsapp = async () => {
    if (!boardData?.whatsappReminder) return;
    try {
      await copyTextToClipboard(boardData.whatsappReminder);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2200);
    } catch {
      setBoardError('無法自動複製，請手動長按複製');
    }
  };

  const handleCopyBoardMonthPaste = async () => {
    setBoardError('');
    setExportingKey('board-paste');
    try {
      const res = await api.getAdminMonthPasteTsv(boardYear, boardMonth);
      await copyTextToClipboard(res.tsv);
      setBoardExcelNotice({
        year: res.year,
        month: res.month,
        startCell: res.startCell,
        endCell: res.endCell,
        filledCells: res.filledCells,
        reportedFellowships: res.reportedFellowships,
      });
    } catch (err) {
      setBoardError(err.message || '複製本月 Excel 貼上區塊失敗');
    } finally {
      setExportingKey('');
    }
  };

  const handleDownloadBoardMonthXlsx = async () => {
    setBoardError('');
    setExportingKey('board-xlsx');
    try {
      await api.downloadAdminXlsx(boardYear, boardMonth);
    } catch (err) {
      setBoardError(err.message || '匯出本月 Excel 失敗');
    } finally {
      setExportingKey('');
    }
  };

  const handleToggleMonthLock = async (action) => {
    setTogglingLock(true);
    setBoardError('');
    try {
      const res = await api.adminSetMonthLock({
        year: boardYear,
        month: boardMonth,
        action,
      });
      setBoardData((prev) => (prev ? { ...prev, lockInfo: res.lockInfo } : prev));
    } catch (err) {
      setBoardError(err.message || '變更鎖定狀態失敗');
    } finally {
      setTogglingLock(false);
    }
  };

  const handleSaveCell = async (e) => {
    e.preventDefault();
    if (!editingCell) return;
    setCellError('');

    let payload;
    if (editMode === 'clear') {
      payload = {
        fellowshipId: editingCell.fellowshipId,
        year: boardYear,
        month: boardMonth,
        week: editingCell.week,
        status: 'clear',
      };
    } else if (editMode === 'suspended' || editMode === 'special') {
      payload = {
        fellowshipId: editingCell.fellowshipId,
        year: boardYear,
        month: boardMonth,
        week: editingCell.week,
        status: editMode,
        note: editValue.trim() || (editMode === 'suspended' ? '休團' : '特別聚會'),
      };
    } else {
      const parsed = parseStrictCount(editValue);
      if (parsed === null) {
        setCellError('請輸入 0 至 2000 之間的有效整數人數');
        return;
      }
      payload = {
        fellowshipId: editingCell.fellowshipId,
        year: boardYear,
        month: boardMonth,
        week: editingCell.week,
        status: 'normal',
        count: parsed,
        note: editNote.trim(),
      };
    }

    try {
      await api.adminUpdateRecord(payload);
      setEditingCell(null);
      loadBoard();
      loadAnalytics();
      onDataChanged?.();
    } catch (err) {
      setCellError(err.message || '更新失敗，請再試一次');
    }
  };

  const handleChangePasscode = async (e) => {
    e.preventDefault();
    setSettingsMsg('');
    setSettingsError('');
    const clean = newPasscode.trim();
    if (clean.length < 4) {
      setSettingsError('新密碼長度必須至少為 4 個字元');
      return;
    }
    if (clean !== confirmPasscode.trim()) {
      setSettingsError('兩次輸入的新密碼不一致，請重新確認');
      return;
    }
    setSavingPasscode(true);
    try {
      const res = await api.adminChangePasscode(clean, passcodeTarget);
      if (res.token) setStoredAdminToken(res.token);
      setSettingsMsg(res.message || '密碼已更新');
      setNewPasscode('');
      setConfirmPasscode('');
    } catch (err) {
      setSettingsError(err.message || '更新失敗');
    } finally {
      setSavingPasscode(false);
    }
  };

  const handleDownloadCsv = async (y) => {
    setExportError('');
    setExportingKey(`csv-${y}`);
    try {
      await api.downloadAdminCsv(y);
    } catch (err) {
      setExportError(err.message || '匯出報表失敗，請重新登入後再試');
    } finally {
      setExportingKey('');
    }
  };

  const handleDownloadXlsx = async (y, m = null) => {
    setExportError('');
    const key = m !== null ? `xlsx-month-${y}-${m}` : `xlsx-year-${y}`;
    setExportingKey(key);
    try {
      await api.downloadAdminXlsx(y, m);
    } catch (err) {
      setExportError(err.message || '匯出 Excel 失敗，請重新登入後再試');
    } finally {
      setExportingKey('');
    }
  };

  const handleCopyMonthPaste = async (y, m) => {
    setExportError('');
    setExportingKey(`paste-${y}-${m}`);
    try {
      const res = await api.getAdminMonthPasteTsv(y, m);
      await copyTextToClipboard(res.tsv);
      setCopiedPasteInfo({
        year: res.year,
        month: res.month,
        startCell: res.startCell,
        endCell: res.endCell,
        filledCells: res.filledCells,
        reportedFellowships: res.reportedFellowships,
      });
    } catch (err) {
      setExportError(err.message || '複製本月貼上區塊失敗，請重新登入後再試');
    } finally {
      setExportingKey('');
    }
  };

  // ---------- 未登入：管理員密碼驗證畫面 ----------
  if (verifying) {
    return (
      <div className="py-16 text-center text-sm text-[#6B7C79]">正在驗證管理員身份…</div>
    );
  }

  if (!authed) {
    return (
      <div className="animate-step-in max-w-[420px] mx-auto mt-4">
        <div className="bg-white rounded-[28px] p-6 border border-[#E8E3D9] shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <div className="w-12 h-12 rounded-2xl bg-[#1E2B2A] text-amber-300 flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#F4F1EA] flex items-center justify-center text-[#5A6D6A]"
              aria-label="返回一般畫面"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <h2 className="text-xl font-extrabold text-[#1E2B2A]">
            教牧及管理員專區
          </h2>
          <p className="text-xs text-[#6B7C79] mt-1.5 leading-relaxed">
            {initialModule === 'prayer'
              ? '此專區供管理員查閱祈禱會與教會整體出席統計、補錄資料、匯出 Excel 報表及同步試算表，僅供授權同工登入。'
              : '此專區包含個別團契增長與縮減深度分析、牧養關顧名單及執事會截數報表。為免引起不必要比較心態，僅供授權同工查閱。'}
          </p>

          <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-[#4C5F5C] mb-1.5">
                請輸入管理員密碼
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="請輸入管理員或總管理員密碼"
                autoComplete="current-password"
                className="w-full h-12 px-4 rounded-2xl bg-[#F6F3EC] text-[16px] sm:text-[15px] border border-transparent focus:border-[#1E2B2A] focus:bg-white focus:outline-none transition"
              />
            </div>

            {loginError && (
              <div className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn || !passcode}
              className="w-full h-12 rounded-2xl bg-[#1E2B2A] hover:bg-[#141E1D] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition active:scale-[0.98]"
            >
              <ShieldCheck className="w-4 h-4 text-amber-300" />
              <span>{loggingIn ? '驗證中…' : '登入管理員後台'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ---------- 已登入：管理員牧養分析後台 ----------
  const growingList = analytics?.topGrowing || [];
  const decliningList = analytics?.topDeclining || [];

  const growingChartData = {
    labels: growingList.map((g) => g.name),
    datasets: [
      {
        label: '增長幅度 (%)',
        data: growingList.map((g) => g.pctChange),
        backgroundColor: '#1F6E5C',
        borderRadius: 8,
        barThickness: 20,
      },
    ],
  };

  const decliningChartData = {
    labels: decliningList.map((d) => d.name),
    datasets: [
      {
        label: '縮減幅度 (%)',
        data: decliningList.map((d) => Math.abs(d.pctChange)),
        backgroundColor: '#D9654C',
        borderRadius: 8,
        barThickness: 20,
      },
    ],
  };

  const horizontalBarOpts = (isDecline) => ({
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#1E2B2A',
        padding: 10,
        cornerRadius: 10,
        callbacks: {
          label: (ctx) => {
            const list = isDecline ? decliningList : growingList;
            const item = list[ctx.dataIndex];
            if (!item) return '';
            const sign = item.delta > 0 ? '+' : '';
            return ` ${item.baseVal} → ${item.currVal} 人 (${sign}${item.delta}人 / ${sign}${item.pctChange}%) · ${item.zone}區`;
          },
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grid: { color: '#F0ECE4' },
        ticks: {
          font: { size: 11 },
          callback: (v) => (isDecline ? `-${v}%` : `+${v}%`),
        },
      },
      y: { grid: { display: false }, ticks: { font: { size: 12, weight: '600' } } },
    },
  });

  const filteredMatrix = (analytics?.matrix || [])
    .filter((m) => {
      const q = matrixQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.zone.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (matrixSort === 'pct_desc') return (b.pctChange ?? -999) - (a.pctChange ?? -999);
      if (matrixSort === 'pct_asc') return (a.pctChange ?? 999) - (b.pctChange ?? 999);
      if (matrixSort === 'avg26_desc') return (b.avgLatest ?? b.avg2026 ?? -1) - (a.avgLatest ?? a.avg2026 ?? -1);
      return 0;
    });

  const matrixYears = analytics?.years || [2024, 2025, 2026];
  const latestMatrixYear = analytics?.latestYear || 2026;
  const modeLabels = analytics?.modeLabels || {
    yoy_25_26: '2025 vs 2026',
    yoy_24_26: '2024 vs 2026 (三年)',
    recent_3m: '近3月 vs 前3月',
    same_period: '1–11月同期',
  };
  const boardMinYm = 2024 * 12 + 1;
  const boardMaxYm = (hkNow.year + 1) * 12 + 12;
  const canBoardPrev = boardYear * 12 + boardMonth > boardMinYm;
  const canBoardNext = boardYear * 12 + boardMonth < boardMaxYm;

  return (
    <div className="space-y-4 animate-step-in">
      {/* 管理員頂部橫幅 */}
      <div className="bg-[#1E2B2A] text-white rounded-[26px] p-4 shadow-md flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              adminRole === 'super_admin'
                ? 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-300/40'
                : 'bg-amber-400/20 text-amber-300'
            }`}
          >
            {adminRole === 'super_admin' ? (
              <Crown className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[14px] sm:text-[15px] font-extrabold flex items-center gap-1.5 flex-wrap">
              <span className="whitespace-nowrap">
                {adminRole === 'super_admin' ? '總管理員專區' : '管理員牧養分析專區'}
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap shrink-0 ${
                  adminRole === 'super_admin'
                    ? 'bg-amber-400 text-[#1E2B2A]'
                    : 'bg-amber-400/20 text-amber-200'
                }`}
              >
                {adminRole === 'super_admin' ? '總管理員' : '一般管理員'}
              </span>
            </div>
            <p className="text-[11px] text-white/70 mt-0.5">
              {adminRole === 'super_admin'
                ? '擁有全部管理權限及更改其他管理員密碼權限'
                : '增長趨勢、關顧預警、每月截數監察與報表匯出'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1 shrink-0 whitespace-nowrap transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>離開</span>
        </button>
      </div>

      {/* 管理員頂層模組切換：團契統計 ／ 祈禱會統計 */}
      <div className="bg-white rounded-2xl p-1.5 border border-[#E8E3D9] shadow-2xs grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setAdminModule('fellowship')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition ${
            adminModule === 'fellowship'
              ? 'bg-[#1F6E5C] text-white shadow-xs'
              : 'text-[#5A6D6A] hover:bg-[#F4F1EA] hover:text-[#1E2B2A]'
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>團契出席統計</span>
        </button>
        <button
          type="button"
          onClick={() => setAdminModule('prayer')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition ${
            adminModule === 'prayer'
              ? 'bg-[#1F3A52] text-white shadow-xs'
              : 'text-[#5A6D6A] hover:bg-[#F4F1EA] hover:text-[#1E2B2A]'
          }`}
        >
          <HeartHandshake className="w-4 h-4 shrink-0" />
          <span>祈禱會出席統計</span>
        </button>
      </div>

      {adminModule === 'prayer' ? (
        <AdminPrayerPanel onDataChanged={onDataChanged} />
      ) : (
        <>
          {/* 管理員五個子頁籤 */}
          <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'insights', label: '增長 / 縮減分析', icon: BarChart3 },
          { id: 'matrix', label: '全體團契矩陣', icon: Table2 },
          { id: 'board', label: '截數監察補錄', icon: ClipboardList },
          { id: 'sync', label: '線上表格同步', icon: FileSpreadsheet },
          { id: 'settings', label: '匯出與設定', icon: Settings },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition ${
                active
                  ? 'bg-[#1F6E5C] text-white shadow-xs'
                  : 'bg-white text-[#5A6D6A] border border-[#E8E3D9]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================= 子頁 1：增長最多 vs 縮減最多分析 ================= */}
      {tab === 'insights' && (
        <div className="space-y-4">
          {/* 比較維度與牧區篩選 */}
          <div className="bg-white rounded-2xl p-3.5 border border-[#E8E3D9] space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'yoy_25_26', label: modeLabels.yoy_25_26 },
                { id: 'yoy_24_26', label: modeLabels.yoy_24_26 },
                { id: 'recent_3m', label: modeLabels.recent_3m },
                { id: 'same_period', label: modeLabels.same_period },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    mode === m.id
                      ? 'bg-[#1E2B2A] text-white'
                      : 'bg-[#F4F1EA] text-[#5C6E6B]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['all', '樂齡', '婦女', '成青', '少年'].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZone(z)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                    zone === z
                      ? 'bg-[#E8F4F0] text-[#1F6E5C] border border-[#B5DDD0]'
                      : 'bg-[#FAF8F4] text-[#738481] border border-[#EAE5DC]'
                  }`}
                >
                  {z === 'all' ? '全部牧區' : `${z}區`}
                </button>
              ))}
            </div>
          </div>

          {loadingAnalytics || !analytics ? (
            <div className="h-60 rounded-2xl bg-white border border-[#E8E3D9] animate-pulse" />
          ) : (
            <>
              {/* 總覽 KPI */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3">
                  <div className="text-[11px] font-bold text-emerald-800">顯著增長 (≥5%)</div>
                  <div className="text-2xl font-extrabold font-num text-emerald-700 mt-1">
                    {analytics.overview.growingCount}
                    <span className="text-xs font-semibold ml-0.5">團</span>
                  </div>
                </div>
                <div className="bg-white border border-[#E8E3D9] rounded-2xl p-3">
                  <div className="text-[11px] font-bold text-[#5C6E6B]">表現平穩</div>
                  <div className="text-2xl font-extrabold font-num text-[#1E2B2A] mt-1">
                    {analytics.overview.stableCount}
                    <span className="text-xs font-semibold ml-0.5">團</span>
                  </div>
                </div>
                <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-3">
                  <div className="text-[11px] font-bold text-rose-800">需關顧 (≤-10%)</div>
                  <div className="text-2xl font-extrabold font-num text-rose-700 mt-1">
                    {analytics.overview.needsCareCount}
                    <span className="text-xs font-semibold ml-0.5">團</span>
                  </div>
                </div>
              </div>

              {/* 增長最多 vs 縮減最多 棒形圖 */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="min-w-0 overflow-hidden bg-white rounded-[26px] p-5 border border-[#E8E3D9]">
                  <h3 className="text-[15px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5 mb-1">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                    <span>增長幅度最多團契</span>
                  </h3>
                  <p className="text-xs text-[#738481] mb-3">
                    可借鏡其牧養模式與新朋友融入經驗
                  </p>
                  {growingList.length > 0 ? (
                    <ResponsiveChart
                      type="bar"
                      data={growingChartData}
                      options={horizontalBarOpts(false)}
                      height={240}
                    />
                  ) : (
                    <div className="h-[240px] flex items-center justify-center text-xs text-[#8A9A97]">
                      此條件暫無增長數據
                    </div>
                  )}
                  <div className="mt-3 space-y-1.5">
                    {growingList.slice(0, 4).map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-emerald-50/60"
                      >
                        <span className="font-bold text-[#1E2B2A]">
                          {g.name}
                          <span className="font-normal text-[#6B7C79] ml-1.5">({g.zone}區)</span>
                        </span>
                        <span className="font-num font-bold text-emerald-700">
                          {g.baseVal} → {g.currVal}人（+{g.pctChange}%）
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="min-w-0 overflow-hidden bg-white rounded-[26px] p-5 border border-rose-200/80">
                  <h3 className="text-[15px] font-extrabold text-[#1E2B2A] flex items-center gap-1.5 mb-1">
                    <TrendingDown className="w-4 h-4 text-rose-600" />
                    <span>人數縮減最多／優先牧養關顧</span>
                  </h3>
                  <p className="text-xs text-[#738481] mb-3">
                    僅內部同工查閱，方便主動關心團契近況與需要
                  </p>
                  {decliningList.length > 0 ? (
                    <ResponsiveChart
                      type="bar"
                      data={decliningChartData}
                      options={horizontalBarOpts(true)}
                      height={240}
                    />
                  ) : (
                    <div className="h-[240px] flex items-center justify-center text-xs text-[#8A9A97]">
                      此條件暫無縮減團契
                    </div>
                  )}
                  <div className="mt-3 space-y-1.5">
                    {decliningList.slice(0, 4).map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-rose-50/70"
                      >
                        <span className="font-bold text-[#1E2B2A]">
                          {d.name}
                          <span className="font-normal text-[#6B7C79] ml-1.5">({d.zone}區)</span>
                        </span>
                        <span className="font-num font-bold text-rose-700">
                          {d.baseVal} → {d.currVal}人（{d.pctChange}%）
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 牧養關顧提醒清單 */}
              {analytics.careWatchlist?.length > 0 && (
                <div className="bg-[#FFF9F2] rounded-[24px] p-4 border border-[#F2D5B0]">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#96550D] mb-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      建議優先跟進關顧名單（跌幅 ≥12% 或 {latestMatrixYear}年報數 ≤{analytics.minWatchMonths ?? 6} 個月）
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {analytics.careWatchlist.map((c) => (
                      <div
                        key={c.id}
                        className="bg-white rounded-xl px-3 py-2.5 border border-[#F2E0C8] flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-[#1E2B2A]">{c.name}</span>
                          <span className="text-[#738481] ml-1.5">
                            {c.zone}區
                          </span>
                          <div className="text-[11px] text-[#8B7356] mt-0.5 font-num">
                            {latestMatrixYear}已報 {c.monthsReportedLatest ?? c.monthsReported2026} 個月 · 均 {c.avgLatest ?? c.avg2026 ?? '—'} 人
                          </div>
                        </div>
                        {c.pctChange !== null && (
                          <span className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold font-num">
                            {c.pctChange > 0 ? `+${c.pctChange}%` : `${c.pctChange}%`}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= 子頁 2：全體團契健康度矩陣 ================= */}
      {tab === 'matrix' && (
        <div className="bg-white rounded-[26px] p-4 border border-[#E8E3D9] space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#83928F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={matrixQuery}
                onChange={(e) => setMatrixQuery(e.target.value)}
                placeholder="搜尋團契名稱或牧區…"
                className="w-full h-11 pl-9 pr-3 rounded-xl bg-[#F5F2EB] text-[16px] sm:text-xs text-[#1E2B2A] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1F6E5C]/30"
              />
            </div>
            <select
              value={matrixSort}
              onChange={(e) => setMatrixSort(e.target.value)}
              className="h-11 px-3 py-2 rounded-xl bg-[#F5F2EB] text-[16px] sm:text-xs leading-normal font-bold text-[#394B48] focus:outline-none focus:ring-2 focus:ring-[#1F6E5C]/30"
            >
              <option value="pct_desc">排序：增長率（高→低）</option>
              <option value="pct_asc">排序：縮減率（優先關顧）</option>
              <option value="avg26_desc">排序：{latestMatrixYear} 人數（多→少）</option>
              <option value="default">排序：教會預設次序</option>
            </select>
          </div>

          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-xs min-w-[500px]">
              <thead>
                <tr className="text-[#738481] border-b border-[#EFECE5] text-left">
                  <th className="py-2 font-bold">團契 / 牧區</th>
                  {matrixYears.map((y) => (
                    <th key={y} className="py-2 font-bold text-right font-num">
                      {y}均
                    </th>
                  ))}
                  <th className="py-2 font-bold text-right">變幅</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F1EA]">
                {filteredMatrix.map((m) => (
                  <tr key={m.id} className={!m.isActive ? 'opacity-50' : ''}>
                    <td className="py-2.5">
                      <div className="font-bold text-[#1E2B2A]">
                        {m.name}
                        {!m.isActive && (
                          <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-stone-200 text-stone-600">
                            歷史
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#7D8E8B]">
                        {m.zone}區
                      </div>
                    </td>
                    {matrixYears.map((y, idx) => (
                      <td
                        key={y}
                        className={`py-2.5 text-right font-num ${
                          idx === matrixYears.length - 1
                            ? 'font-bold text-[#1E2B2A]'
                            : 'text-[#5C6E6B]'
                        }`}
                      >
                        {m.yearAvgs?.[y] ?? m[`avg${y}`] ?? '—'}
                      </td>
                    ))}
                    <td className="py-2.5 text-right font-num font-bold">
                      {m.pctChange === null ? (
                        <span className="text-[#9AA8A5]">
                          {m.healthStatus === 'new' ? '新團' : '—'}
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-lg ${
                            m.pctChange >= 8
                              ? 'bg-emerald-50 text-emerald-700'
                              : m.pctChange <= -12
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-[#F4F1EA] text-[#5C6E6B]'
                          }`}
                        >
                          {m.pctChange > 0 ? `+${m.pctChange}%` : `${m.pctChange}%`}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= 子頁 3：每月截數監察與管理員補錄 ================= */}
      {tab === 'board' && (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl p-4 border border-[#E8E3D9] space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                disabled={!canBoardPrev}
                onClick={() => {
                  if (!canBoardPrev) return;
                  if (boardMonth === 1) {
                    setBoardYear((y) => y - 1);
                    setBoardMonth(12);
                  } else {
                    setBoardMonth((m) => m - 1);
                  }
                }}
                className="w-9 h-9 rounded-xl bg-[#F4F1EA] flex items-center justify-center disabled:opacity-35"
                aria-label="上一個月"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-extrabold font-num text-[#1E2B2A]">
                {boardYear} 年 {boardMonth} 月 截數監察表
              </div>
              <button
                type="button"
                disabled={!canBoardNext}
                onClick={() => {
                  if (!canBoardNext) return;
                  if (boardMonth === 12) {
                    setBoardYear((y) => y + 1);
                    setBoardMonth(1);
                  } else {
                    setBoardMonth((m) => m + 1);
                  }
                }}
                className="w-9 h-9 rounded-xl bg-[#F4F1EA] flex items-center justify-center disabled:opacity-35"
                aria-label="下一個月"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {boardError && (
              <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {boardError}
              </div>
            )}

            {boardData && (
              <div className="space-y-2.5 pt-1">
                {/* 報數月份鎖定與管理員解鎖開關 */}
                {boardData.lockInfo && (
                  <div
                    className={`rounded-2xl p-3 border flex flex-wrap items-center justify-between gap-2.5 ${
                      boardData.lockInfo.isLocked
                        ? 'bg-[#F5F4F0] border-[#DCD8CE]'
                        : boardData.lockInfo.reason === 'admin_unlocked'
                        ? 'bg-[#EEF7F4] border-[#B6DDD0]'
                        : 'bg-[#FAF8F4] border-[#EAE5DC]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          boardData.lockInfo.isLocked
                            ? 'bg-[#1E2B2A] text-amber-300'
                            : 'bg-[#1F6E5C] text-white'
                        }`}
                      >
                        {boardData.lockInfo.isLocked ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <Unlock className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#1E2B2A]">
                          {boardData.lockInfo.isLocked
                            ? boardData.lockInfo.reason === 'admin_locked'
                              ? '遊客已鎖定（管理員手動鎖定）'
                              : `遊客已鎖定（次月 ${boardData.lockInfo.lockDeadlineShort} 自動截數）`
                            : boardData.lockInfo.reason === 'admin_unlocked'
                            ? '管理員已臨時解鎖（開放遊客補報）'
                            : `開放遊客報數中（將於 ${boardData.lockInfo.lockDeadlineShort} 自動鎖定）`}
                        </div>
                        <div className="text-[11px] text-[#6B7C79]">
                          管理員隨時可點下方格子補錄或修改，不受鎖定影響
                        </div>
                      </div>
                    </div>

                    {boardData.lockInfo.isLocked ? (
                      <button
                        type="button"
                        disabled={togglingLock}
                        onClick={() => handleToggleMonthLock('unlock')}
                        className="px-3.5 py-2 rounded-xl bg-[#1F6E5C] hover:bg-[#17594A] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition active:scale-95"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>{togglingLock ? '處理中…' : '解鎖本月'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={togglingLock}
                        onClick={() => handleToggleMonthLock('lock')}
                        className="px-3.5 py-2 rounded-xl bg-[#1E2B2A] hover:bg-[#121B1A] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition active:scale-95"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-300" />
                        <span>
                          {togglingLock
                            ? '處理中…'
                            : boardData.lockInfo.autoLocked
                            ? '恢復鎖定'
                            : '手動鎖定'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[#5C6E6B]">
                    已報 <strong className="font-num text-[#1F6E5C]">{boardData.reportedCount}</strong> / {boardData.totalActive} 團
                    （完成率 <strong className="font-num">{boardData.completionRate}%</strong>）
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyWhatsapp}
                      className="px-3 py-1.5 rounded-xl bg-[#E8F4F0] hover:bg-[#D4EBE3] text-[#1F6E5C] text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      {copiedWa ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedWa ? '已複製提醒！' : 'WhatsApp 催報'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingKey === 'board-paste'}
                      onClick={handleCopyBoardMonthPaste}
                      className="px-3 py-1.5 rounded-xl bg-[#1F6E5C] hover:bg-[#17594A] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition active:scale-95"
                    >
                      {boardExcelNotice &&
                      boardExcelNotice.year === boardYear &&
                      boardExcelNotice.month === boardMonth ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {exportingKey === 'board-paste' ? '複製中…' : '複製本月貼上塊'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingKey === 'board-xlsx'}
                      onClick={handleDownloadBoardMonthXlsx}
                      className="px-3 py-1.5 rounded-xl bg-[#F4F1EA] hover:bg-[#E8E3D9] disabled:opacity-50 text-[#1E2B2A] text-xs font-bold flex items-center gap-1.5 transition active:scale-95"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[#1F6E5C]" />
                      <span>
                        {exportingKey === 'board-xlsx' ? '匯出中…' : '下載本月 .xlsx'}
                      </span>
                    </button>
                  </div>
                </div>

                {boardExcelNotice &&
                  boardExcelNotice.year === boardYear &&
                  boardExcelNotice.month === boardMonth && (
                    <div className="rounded-xl px-3 py-2 bg-[#EEF7F4] border border-[#B6DDD0] text-[#17594A] text-[11px] leading-relaxed flex items-start justify-between gap-2">
                      <div>
                        <strong>
                          已複製 {boardExcelNotice.year} 年 {boardExcelNotice.month} 月貼上區塊
                        </strong>
                        （{boardExcelNotice.reportedFellowships} 團、共{' '}
                        <span className="font-num">{boardExcelNotice.filledCells}</span> 格）！打開教會主檔 Excel「團契」分頁，點選{' '}
                        <span className="font-num font-extrabold px-1.5 py-0.5 rounded bg-white border border-[#B6DDD0]">
                          {boardExcelNotice.startCell}
                        </span>{' '}
                        按 <strong>Ctrl+V</strong> 即可對齊貼入（範圍{' '}
                        <span className="font-num">
                          {boardExcelNotice.startCell}:{boardExcelNotice.endCell}
                        </span>
                        ），保留原有全部公式。
                      </div>
                      <button
                        type="button"
                        onClick={() => setBoardExcelNotice(null)}
                        className="text-[#1F6E5C]/70 hover:text-[#1F6E5C] shrink-0"
                        aria-label="關閉提示"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
              </div>
            )}
          </div>

          <div className="bg-white rounded-[24px] p-4 border border-[#E8E3D9] overflow-x-auto">
            <p className="text-[11px] text-[#7D8E8B] mb-2">
              提示：點擊任何週次格子可直接由管理員補錄或修改數字
            </p>
            {loadingBoard || !boardData ? (
              <div className="h-48 animate-pulse bg-[#F4F1EA] rounded-xl" />
            ) : (
              <table className="w-full text-xs min-w-[480px]">
                <thead>
                  <tr className="text-[#738481] border-b border-[#EFECE5]">
                    <th className="py-2 text-left font-bold">團契</th>
                    <th className="py-2 text-center font-bold">W1</th>
                    <th className="py-2 text-center font-bold">W2</th>
                    <th className="py-2 text-center font-bold">W3</th>
                    <th className="py-2 text-center font-bold">W4</th>
                    <th className="py-2 text-center font-bold">W5</th>
                    <th className="py-2 text-right font-bold">月均</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {boardData.rows.map((r) => (
                    <tr key={r.fellowshipId} className={!r.hasAnyRecord ? 'bg-amber-50/40' : ''}>
                      <td className="py-2 pr-2">
                        <div className="font-bold text-[#1E2B2A]">{r.name}</div>
                        <div className="text-[10px] text-[#83928F]">{r.zone}區</div>
                      </td>
                      {r.weeks.map((w) => (
                        <td key={w.week} className="py-1.5 px-1 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setCellError('');
                              setEditingCell({
                                fellowshipId: r.fellowshipId,
                                name: r.name,
                                week: w.week,
                              });
                              if (w.status === 'normal' && w.count !== null) {
                                setEditMode('normal');
                                setEditValue(String(w.count));
                                setEditNote(w.note || '');
                              } else if (w.status === 'special') {
                                setEditMode('special');
                                setEditValue(w.note || '特別聚會');
                                setEditNote('');
                              } else if (w.status === 'suspended') {
                                setEditMode('suspended');
                                setEditValue(w.note || '休團');
                                setEditNote('');
                              } else {
                                setEditMode('normal');
                                setEditValue('');
                                setEditNote('');
                              }
                            }}
                            className={`min-w-[42px] h-8 px-1.5 rounded-lg font-num font-bold text-xs transition ${
                              w.status === 'normal'
                                ? 'bg-[#E8F4F0] text-[#1F6E5C]'
                                : w.status
                                ? 'bg-[#FDF4E7] text-[#9C6117] text-[10px]'
                                : 'bg-[#F6F3EC] text-[#B3BEB9] hover:bg-[#EBE6DC]'
                            }`}
                          >
                            {w.status === 'normal'
                              ? w.count
                              : w.status
                              ? (w.note || '休').slice(0, 3)
                              : '+'}
                          </button>
                        </td>
                      ))}
                      <td className="py-2 text-right font-num font-bold text-[#1E2B2A]">
                        {r.monthAvg ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ================= 子頁 4：同步線上 Google 試算表 ================= */}
      {tab === 'sync' && (
        <SheetSyncPanel
          onSynced={() => {
            loadAnalytics();
            if (boardData) loadBoard();
            onDataChanged?.();
          }}
        />
      )}

      {/* ================= 子頁 5：執事會報表匯出與管理員密碼設定 ================= */}
      {tab === 'settings' && (
        <div className="space-y-4">
          {/* 1. 一鍵下載全年「團契」格式 Excel (.xlsx) */}
          <div className="bg-white rounded-[24px] p-5 border border-[#E8E3D9] space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-[#1F6E5C]" />
                  <span>一鍵輸出教會「團契」格式 Excel（.xlsx）</span>
                </h3>
                <p className="text-xs text-[#6B7C79] leading-relaxed mt-1">
                  完全比照教會總表「團契」分頁排版：保留 A–BX 欄對齊（B 欄留白對齊）、凍結標題窗格、樂齡／婦女／成青／少年分區及即時公式（各團月均、全年平均、牧區合共及全教會總人數），無 <span className="font-num">#DIV/0!</span> 雜訊。
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
              {[2024, 2025, 2026, 2027].map((y) => {
                const busy = exportingKey === `xlsx-year-${y}`;
                return (
                  <button
                    key={y}
                    type="button"
                    disabled={Boolean(exportingKey)}
                    onClick={() => handleDownloadXlsx(y)}
                    className="py-3 rounded-2xl bg-[#1F6E5C] hover:bg-[#17594A] disabled:opacity-55 text-white font-bold text-xs font-num flex items-center justify-center gap-1.5 transition active:scale-95 shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{busy ? '產生中…' : `${y} 年 .xlsx`}</span>
                  </button>
                );
              })}
            </div>

            {/* 2. 月尾快速匯入教會主檔（單月對齊複製貼上 ＋ 單月 .xlsx） */}
            <div className="rounded-2xl bg-[#FAF8F4] border border-[#EAE5DC] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-[#1E2B2A]">
                    月尾快速匯入主檔（單月對齊，保留原檔所有分頁與公式）
                  </div>
                  <div className="text-[11px] text-[#6B7C79] mt-0.5">
                    複製本月 31 團 × 5 週區塊（已自動留空牧區標題與合共列），直接貼入教會主檔「團契」分頁即可！
                  </div>
                </div>
                <span className="text-[11px] font-bold font-num px-2.5 py-1 rounded-xl bg-white border border-[#DCD8CE] text-[#1F6E5C] shrink-0">
                  主檔貼上位置：{getMonthPasteStartCell(exportMonth)}:
                  {colIndexToLetter(3 + (exportMonth - 1) * 6 + 4)}40
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={exportYear}
                  onChange={(e) => {
                    setExportYear(Number(e.target.value));
                    setCopiedPasteInfo(null);
                  }}
                  aria-label="選擇匯出年份"
                  className="h-10 px-3 rounded-xl bg-white border border-[#E2DDD3] text-[16px] sm:text-xs font-bold font-num text-[#1E2B2A] focus:outline-none focus:ring-2 focus:ring-[#1F6E5C]/30"
                >
                  {[2024, 2025, 2026, 2027].map((y) => (
                    <option key={y} value={y}>
                      {y} 年
                    </option>
                  ))}
                </select>
                <select
                  value={exportMonth}
                  onChange={(e) => {
                    setExportMonth(Number(e.target.value));
                    setCopiedPasteInfo(null);
                  }}
                  aria-label="選擇匯出月份"
                  className="h-10 px-3 rounded-xl bg-white border border-[#E2DDD3] text-[16px] sm:text-xs font-bold font-num text-[#1E2B2A] focus:outline-none focus:ring-2 focus:ring-[#1F6E5C]/30"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      {m} 月（起點 {getMonthPasteStartCell(m)}）
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => handleCopyMonthPaste(exportYear, exportMonth)}
                  className="h-11 px-4 rounded-xl bg-[#E8F4F0] hover:bg-[#D4EBE3] disabled:opacity-55 text-[#1F6E5C] font-extrabold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  {copiedPasteInfo &&
                  copiedPasteInfo.year === exportYear &&
                  copiedPasteInfo.month === exportMonth ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>
                    {exportingKey === `paste-${exportYear}-${exportMonth}`
                      ? '正在準備資料…'
                      : `一鍵複製 ${exportMonth} 月主檔貼上區塊`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => handleDownloadXlsx(exportYear, exportMonth)}
                  className="h-11 px-4 rounded-xl bg-white hover:bg-[#F2EFE8] disabled:opacity-55 border border-[#DDD7CB] text-[#1E2B2A] font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#1F6E5C]" />
                  <span>
                    {exportingKey === `xlsx-month-${exportYear}-${exportMonth}`
                      ? '產生中…'
                      : `下載 ${exportYear}年${exportMonth}月 單月 .xlsx`}
                  </span>
                </button>
              </div>

              {copiedPasteInfo &&
                copiedPasteInfo.year === exportYear &&
                copiedPasteInfo.month === exportMonth && (
                  <div className="rounded-xl p-3 bg-[#EEF7F4] border border-[#B6DDD0] text-[#17594A] text-xs leading-relaxed">
                    <div className="font-extrabold">
                      已複製 {copiedPasteInfo.year} 年 {copiedPasteInfo.month} 月貼上區塊！（
                      {copiedPasteInfo.reportedFellowships} 團、共{' '}
                      <span className="font-num">{copiedPasteInfo.filledCells}</span> 格資料）
                    </div>
                    <div className="mt-1 text-[11px]">
                      1. 打開你的教會總表 Excel，切到「<strong>團契</strong>」分頁
                      <br />
                      2. 點選{' '}
                      <span className="font-num font-extrabold px-1.5 py-0.5 rounded bg-white border border-[#B6DDD0]">
                        {copiedPasteInfo.startCell}
                      </span>{' '}
                      格子，直接按 <strong>Ctrl+V</strong>（Mac 按 <strong>Cmd+V</strong>）即可精準填入{' '}
                      <span className="font-num">
                        {copiedPasteInfo.startCell}:{copiedPasteInfo.endCell}
                      </span>
                      ，完全不影響月均及總人數公式。
                    </div>
                  </div>
                )}
            </div>

            {exportError && (
              <p className="text-xs font-semibold text-rose-600">{exportError}</p>
            )}

            {/* 保留純文字 CSV 備用選項 */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F0ECE4]">
              <span className="text-[11px] text-[#7D8E8B]">如需純文字 CSV 備份：</span>
              <div className="flex flex-wrap gap-1.5">
                {[2024, 2025, 2026, 2027].map((y) => (
                  <button
                    key={y}
                    type="button"
                    disabled={Boolean(exportingKey)}
                    onClick={() => handleDownloadCsv(y)}
                    className="px-2.5 py-1 rounded-lg bg-[#F4F1EA] hover:bg-[#EAE5DC] text-[#5C6E6B] font-bold text-[11px] font-num transition"
                  >
                    {y} CSV
                  </button>
                ))}
              </div>
            </div>
          </div>

          {adminRole === 'super_admin' ? (
            <form
              onSubmit={handleChangePasscode}
              className="bg-white rounded-[24px] p-5 border border-[#E8E3D9] space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                  <Crown className="w-4 h-4 text-[#D98A2B]" />
                  <span>管理員密碼管理</span>
                </h3>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900">
                  總管理員專屬
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 bg-[#F4F1EA] p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setPasscodeTarget('admin');
                    setSettingsError('');
                    setSettingsMsg('');
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold transition ${
                    passcodeTarget === 'admin'
                      ? 'bg-white text-[#1E2B2A] shadow-2xs'
                      : 'text-[#6A7B78] hover:text-[#1E2B2A]'
                  }`}
                >
                  更改一般管理員密碼
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPasscodeTarget('super_admin');
                    setSettingsError('');
                    setSettingsMsg('');
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold transition ${
                    passcodeTarget === 'super_admin'
                      ? 'bg-white text-[#1E2B2A] shadow-2xs'
                      : 'text-[#6A7B78] hover:text-[#1E2B2A]'
                  }`}
                >
                  更改總管理員密碼
                </button>
              </div>

              <p className="text-[11px] text-[#6B7C79] leading-relaxed">
                {passcodeTarget === 'admin'
                  ? '修改後，其他一般管理員的舊登入狀態會自動失效，必須使用新密碼重新登入；您的總管理員登入狀態不受影響。'
                  : '修改總管理員自己的登入密碼（不可與一般管理員密碼相同），修改後其他裝置的總管理員連線將即時失效。'}
              </p>

              <div className="space-y-2.5">
                <input
                  type="password"
                  value={newPasscode}
                  onChange={(e) => {
                    setNewPasscode(e.target.value);
                    setSettingsError('');
                  }}
                  placeholder={
                    passcodeTarget === 'admin'
                      ? '輸入新的一般管理員密碼（至少 4 字元）'
                      : '輸入新的總管理員密碼（至少 4 字元）'
                  }
                  autoComplete="new-password"
                  className="w-full h-11 px-4 rounded-2xl bg-[#F6F3EC] text-[16px] sm:text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1F6E5C]/30"
                />
                <input
                  type="password"
                  value={confirmPasscode}
                  onChange={(e) => {
                    setConfirmPasscode(e.target.value);
                    setSettingsError('');
                  }}
                  placeholder="再次輸入以確認新密碼"
                  autoComplete="new-password"
                  className="w-full h-11 px-4 rounded-2xl bg-[#F6F3EC] text-[16px] sm:text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1F6E5C]/30"
                />
              </div>

              {settingsError && (
                <p className="text-xs font-semibold text-rose-600">{settingsError}</p>
              )}
              {settingsMsg && (
                <p className="text-xs font-semibold text-[#1F6E5C]">{settingsMsg}</p>
              )}

              <button
                type="submit"
                disabled={savingPasscode || newPasscode.trim().length < 4 || !confirmPasscode.trim()}
                className="w-full h-11 rounded-2xl bg-[#1E2B2A] hover:bg-[#121B1A] text-white text-xs font-bold disabled:opacity-50 transition"
              >
                {savingPasscode
                  ? '更新中…'
                  : passcodeTarget === 'admin'
                  ? '更新一般管理員密碼'
                  : '更新總管理員密碼'}
              </button>
            </form>
          ) : (
            <div className="bg-white rounded-[24px] p-5 border border-[#E8E3D9] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#83928F]" />
                  <span>管理員密碼管理</span>
                </h3>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#F4F1EA] text-[#6B7C79]">
                  僅限總管理員
                </span>
              </div>
              <p className="text-xs text-[#6B7C79] leading-relaxed">
                您目前以<strong>一般管理員</strong>身份登入，可使用數據分析、截數補錄、月份解鎖、表格同步及 Excel 報表匯出功能。更改管理員密碼僅限<strong>總管理員</strong>操作，如需重設密碼請聯絡總管理員。
              </p>
            </div>
          )}
        </div>
      )}

      {/* 管理員快捷編輯儲存格彈窗（以 Portal 掛載於 body，避免父層動畫影響定位） */}
      {editingCell &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
            onClick={() => setEditingCell(null)}
            role="dialog"
            aria-modal="true"
            aria-label="編輯週次報數"
          >
            <form
              onSubmit={handleSaveCell}
              onClick={(e) => e.stopPropagation()}
              className="animate-pop-in w-full max-w-[360px] bg-white rounded-3xl p-5 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-extrabold text-[#1E2B2A] text-base">
                  {editingCell.name} · {boardYear}年{boardMonth}月 W{editingCell.week}
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="w-8 h-8 rounded-full bg-[#F4F1EA] flex items-center justify-center"
                  aria-label="關閉視窗"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1 bg-[#F4F1EA] p-1 rounded-xl">
                {[
                  { id: 'normal', label: '人數' },
                  { id: 'suspended', label: '休團' },
                  { id: 'special', label: '特別' },
                  { id: 'clear', label: '清除' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setEditMode(m.id);
                      setCellError('');
                    }}
                    className={`py-2 rounded-lg text-xs font-bold ${
                      editMode === m.id ? 'bg-white text-[#1F6E5C] shadow-2xs' : 'text-[#6A7B78]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {editMode === 'normal' && (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    required
                    value={editValue}
                    onChange={(e) => {
                      const v = e.target.value
                        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
                        .replace(/[^\d]/g, '')
                        .slice(0, 4);
                      setEditValue(v);
                      setCellError('');
                    }}
                    placeholder="輸入人數（0–2000）"
                    className="w-full h-12 px-4 rounded-2xl bg-[#F6F3EC] text-lg font-bold font-num text-center"
                  />
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    maxLength={60}
                    placeholder="備註（選填，保留原備註）"
                    className="w-full h-10 px-3.5 rounded-xl bg-[#F6F3EC] text-[16px] sm:text-xs text-[#1E2B2A]"
                  />
                </div>
              )}

              {(editMode === 'suspended' || editMode === 'special') && (
                <input
                  type="text"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  maxLength={60}
                  placeholder={editMode === 'suspended' ? '例如：休團、紅雨、假期' : '例如：營會、聯合聚會、外展'}
                  className="w-full h-11 px-4 rounded-2xl bg-[#F6F3EC] text-[16px] sm:text-sm"
                />
              )}

              {editMode === 'clear' && (
                <p className="text-xs text-rose-600 text-center py-2">
                  將會刪除此週次的報數紀錄，恢復為未填寫狀態。
                </p>
              )}

              {cellError && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">
                  {cellError}
                </div>
              )}

              <button
                type="submit"
                className="w-full h-11 rounded-2xl bg-[#1F6E5C] text-white text-sm font-bold"
              >
                儲存變更
              </button>
            </form>
          </div>,
          document.body
        )}
        </>
      )}
    </div>
  );
}
