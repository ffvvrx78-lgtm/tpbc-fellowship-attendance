import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Link2,
  Copy,
  Check,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  BarChart3,
  FileSpreadsheet,
  Download,
  RefreshCw,
  X,
  Trash2,
  CalendarDays,
  AlertTriangle,
} from 'lucide-react';
import { api, IS_STATIC_DEMO } from '../api.js';
import { getCurrentPrayerYearMonthWeek } from '../../shared/prayerCalendar.mjs';
import { getHongKongToday, parseStrictCount } from '../../shared/monthLock.mjs';
import { DEFAULT_PRAYER_SHEET_URL } from '../../shared/prayerXlsx.mjs';
import PrayerCharts from './PrayerCharts.jsx';

async function copyText(text) {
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

function normalizeDigitInput(val) {
  return String(val || '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[^\d]/g, '')
    .slice(0, 4);
}

export default function AdminPrayerPanel({ onDataChanged } = {}) {
  const initialTarget = getCurrentPrayerYearMonthWeek();
  const hkNow = getHongKongToday();
  const [subTab, setSubTab] = useState('board'); // 'board' | 'charts' | 'tools'
  const [copiedLink, setCopiedLink] = useState(false);

  // 月表監察補錄狀態
  const [year, setYear] = useState(initialTarget.year);
  const [month, setMonth] = useState(initialTarget.month);
  const [monthData, setMonthData] = useState(null);
  const [loadingMonth, setLoadingMonth] = useState(true);
  const [boardError, setBoardError] = useState('');
  const [refreshCharts, setRefreshCharts] = useState(0);
  const reqRef = useRef(0);

  // 儲存格快速編輯彈窗
  const [editingCell, setEditingCell] = useState(null); // { sessionKey, sessionName, week, wedLabel, dateLabel }
  const [editMode, setEditMode] = useState('normal');
  const [editCount, setEditCount] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingCell, setSavingCell] = useState(false);
  const [confirmClearCell, setConfirmClearCell] = useState(false);
  const [cellError, setCellError] = useState('');

  // Excel / CSV 匯出與線上 Google 試算表同步
  const [exportYear, setExportYear] = useState(Math.min(Math.max(initialTarget.year, 2024), 2035));
  const [exporting, setExporting] = useState('');
  const [toolError, setToolError] = useState('');
  const [toolSuccess, setToolSuccess] = useState('');

  const [sheetUrl, setSheetUrl] = useState(DEFAULT_PRAYER_SHEET_URL);
  const [sheetTabs, setSheetTabs] = useState([]);
  const [selectedTabGid, setSelectedTabGid] = useState('');
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [syncMode, setSyncMode] = useState('fill_empty');
  const [applyingSync, setApplyingSync] = useState(false);
  const initializedToolsRef = useRef(false);

  const prayerUrl =
    typeof window !== 'undefined'
      ? IS_STATIC_DEMO
        ? `${window.location.origin}${window.location.pathname}#/prayer`
        : `${window.location.origin}/prayer`
      : '/prayer';

  const loadMonth = useCallback(async (y, m) => {
    const id = ++reqRef.current;
    setLoadingMonth(true);
    setBoardError('');
    setMonthData(null);
    try {
      const data = await api.getPrayerMonth(y, m);
      if (reqRef.current === id) setMonthData(data);
    } catch (err) {
      if (reqRef.current === id) setBoardError(err.message || '載入祈禱會月表失敗');
    } finally {
      if (reqRef.current === id) setLoadingMonth(false);
    }
  }, []);

  useEffect(() => {
    loadMonth(year, month);
  }, [year, month, loadMonth]);

  // 進入「匯出與試算表同步」分頁時自動帶出後端已儲存的自訂試算表網址（免重覆輸入）
  useEffect(() => {
    if (subTab !== 'tools' || initializedToolsRef.current || IS_STATIC_DEMO) return;
    initializedToolsRef.current = true;
    setLoadingTabs(true);
    api
      .adminGetPrayerSheetTabs('')
      .then((res) => {
        if (res.sheetUrl) setSheetUrl(res.sheetUrl);
        const tabs = res.tabs || [];
        setSheetTabs(tabs);
        if (tabs.length > 0) setSelectedTabGid(tabs[0].gid);
      })
      .catch(() => {
        // 靜默回退至預設連結，待管理員主動點讀取再報錯
      })
      .finally(() => setLoadingTabs(false));
  }, [subTab]);

  useEffect(() => {
    if (!editingCell) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape' && !savingCell) setEditingCell(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [editingCell, savingCell]);

  const handleCopyPrayerUrl = async () => {
    try {
      await copyText(prayerUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore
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

  const openCellEditor = (row, cell) => {
    setConfirmClearCell(false);
    setEditingCell({
      sessionKey: row.key,
      sessionName: row.name,
      week: cell.week,
      wedLabel: cell.wedLabel,
      dateLabel: cell.dateLabel,
      hadRecord: Boolean(cell.status),
    });
    if (!cell.status) {
      setEditMode('normal');
      setEditCount('');
      setEditNote('');
    } else if (cell.status === 'normal') {
      setEditMode('normal');
      setEditCount(cell.count !== null && cell.count !== undefined ? String(cell.count) : '');
      setEditNote(cell.note || '');
    } else if (cell.status === 'suspended') {
      setEditMode('suspended');
      setEditCount('');
      setEditNote(cell.note || '暫停');
    } else {
      setEditMode('special');
      setEditCount('');
      setEditNote(cell.note || '');
    }
    setCellError('');
  };

  const handleSaveCell = async (overrideStatus = null) => {
    if (!editingCell) return;
    const status = overrideStatus || editMode;
    if (status === 'clear' && !confirmClearCell) {
      setConfirmClearCell(true);
      return;
    }
    setCellError('');

    let parsedCount = null;
    if (status === 'normal') {
      parsedCount = parseStrictCount(editCount);
      if (parsedCount === null) {
        setCellError('請輸入 0 至 2000 之間的整數人數');
        return;
      }
    } else if (status !== 'clear' && !editNote.trim()) {
      setCellError('請輸入暫停或特別聚會說明');
      return;
    }

    setSavingCell(true);
    try {
      const res = await api.adminUpdatePrayerRecord({
        sessionKey: editingCell.sessionKey,
        year,
        month,
        week: editingCell.week,
        count: parsedCount,
        status,
        note: editNote.trim(),
      });
      if (res.monthState) setMonthData(res.monthState);
      setRefreshCharts((n) => n + 1);
      onDataChanged?.();
      setConfirmClearCell(false);
      setEditingCell(null);
    } catch (err) {
      setCellError(err.message || '儲存失敗');
    } finally {
      setSavingCell(false);
    }
  };

  const handleExportXlsx = async () => {
    setToolError('');
    setToolSuccess('');
    setExporting('xlsx');
    try {
      await api.downloadAdminPrayerXlsx(exportYear);
      setToolSuccess(`已成功下載《大埔浸信會_祈禱會人數_${exportYear}.xlsx》（內含每週明細與月均總表）`);
    } catch (err) {
      setToolError(err.message || '匯出祈禱會 Excel 失敗');
    } finally {
      setExporting('');
    }
  };

  const handleExportCsv = async () => {
    setToolError('');
    setToolSuccess('');
    setExporting('csv');
    try {
      await api.downloadAdminPrayerCsv(exportYear);
      setToolSuccess(`已成功下載《大埔浸信會_祈禱會人數_${exportYear}.csv》`);
    } catch (err) {
      setToolError(err.message || '匯出祈禱會 CSV 失敗');
    } finally {
      setExporting('');
    }
  };

  const handleLoadSheetTabs = async () => {
    setToolError('');
    setToolSuccess('');
    setPreviewData(null);
    setLoadingTabs(true);
    try {
      const res = await api.adminGetPrayerSheetTabs(sheetUrl);
      const tabs = res.tabs || [];
      setSheetTabs(tabs);
      if (tabs.length > 0) setSelectedTabGid(tabs[0].gid);
      if (res.sheetUrl) setSheetUrl(res.sheetUrl);
      if (tabs.length === 0) {
        setToolError('找不到年份分頁（如 2025、2026），請檢查試算表連結或權限。');
      }
    } catch (err) {
      setToolError(err.message || '讀取祈禱會試算表失敗');
    } finally {
      setLoadingTabs(false);
    }
  };

  const handlePreviewSync = async () => {
    const tab = sheetTabs.find((t) => t.gid === selectedTabGid);
    if (!tab) return;
    setToolError('');
    setToolSuccess('');
    setLoadingPreview(true);
    try {
      const res = await api.adminPreviewPrayerSheetSync({
        sheetUrl,
        gid: tab.gid,
        sheetName: tab.name,
        year: tab.year,
      });
      setPreviewData(res);
    } catch (err) {
      setToolError(err.message || '預覽祈禱會同步差異失敗');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleApplySync = async () => {
    const tab = sheetTabs.find((t) => t.gid === selectedTabGid);
    if (!tab) return;
    setToolError('');
    setToolSuccess('');
    setApplyingSync(true);
    try {
      const res = await api.adminApplyPrayerSheetSync({
        sheetUrl,
        gid: tab.gid,
        sheetName: tab.name,
        year: tab.year,
        mode: syncMode,
      });
      setToolSuccess(
        `${res.year} 年祈禱會同步完成：新增 ${res.insertedCount} 格、更新 ${res.updatedCount} 格、略過衝突 ${res.skippedConflictCount} 格（一致 ${res.unchangedCount} 格）。`
      );
      setPreviewData(null);
      loadMonth(year, month);
      setRefreshCharts((n) => n + 1);
      onDataChanged?.();
    } catch (err) {
      setToolError(err.message || '套用祈禱會同步失敗');
    } finally {
      setApplyingSync(false);
    }
  };

  const isMonthSynced = Boolean(monthData && monthData.year === year && monthData.month === month);
  const weeks = isMonthSynced ? monthData.weeks || [] : [];
  const rows = isMonthSynced ? monthData.rows || [] : [];
  const exportYearOptions = Array.from(
    new Set([2024, 2025, 2026, hkNow.year, hkNow.year + 1].filter((y) => y >= 2024 && y <= 2035))
  ).sort((a, b) => b - a);

  return (
    <div className="space-y-4 animate-step-in">
      {/* 教牧專屬報數連結分享卡 */}
      <div className="bg-gradient-to-r from-[#EEF4FA] to-[#EDF7F4] rounded-[22px] border border-[#CFE0DD] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-[#1E3A5F] flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>教牧專用祈禱會獨立報數網址（不設每月鎖定、不含團契頁）</span>
          </div>
          <div className="font-mono text-[11px] text-[#33504B] bg-white/85 px-2.5 py-1.5 rounded-xl border border-[#DCE7E4] mt-1.5 truncate select-all">
            {prayerUrl}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyPrayerUrl}
            className="px-3 py-2 rounded-xl bg-[#1F6E5C] hover:bg-[#18594A] text-white text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? '已複製網址' : '複製給教牧'}</span>
          </button>
          <a
            href={prayerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 rounded-xl bg-white hover:bg-[#F4F1EA] text-[#1E2B2A] border border-[#D9D3C7] text-xs font-bold flex items-center gap-1 transition whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>預覽</span>
          </a>
        </div>
      </div>

      {/* 祈禱會管理員三個子頁籤 */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'board', label: '月表監察補錄', icon: ClipboardList },
          { id: 'charts', label: '三年圖表與月均總表', icon: BarChart3 },
          { id: 'tools', label: '匯出 Excel 與試算表同步', icon: FileSpreadsheet },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                active
                  ? 'bg-[#1F6E5C] text-white shadow-xs'
                  : 'bg-white text-[#5C6E6B] border border-[#E8E3D9] hover:text-[#1E2B2A]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 子頁籤 1：月表監察補錄 */}
      {subTab === 'board' && (
        <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-[#1F6E5C]" />
                <span>
                  {year} 年 {month} 月祈禱會出席總表（點格即補錄／修改）
                </span>
              </h3>
              <p className="text-[11px] text-[#6B7C79] mt-0.5">
                每週自動以週三起計（{weeks.length} 週）· 教牧與管理員均可隨時更新
              </p>
            </div>
            <div className="flex items-center gap-1.5 bg-[#F4F1EA] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                disabled={year <= 2024 && month <= 1}
                className="w-8 h-8 rounded-lg bg-white hover:bg-[#FAF8F4] disabled:opacity-40 flex items-center justify-center text-[#1E2B2A]"
                aria-label="上個月"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 font-num text-xs font-extrabold text-[#1E2B2A]">
                {year}年{month}月
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                disabled={year >= 2035 && month >= 12}
                className="w-8 h-8 rounded-lg bg-white hover:bg-[#FAF8F4] disabled:opacity-40 flex items-center justify-center text-[#1E2B2A]"
                aria-label="下個月"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {boardError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs font-bold">
              {boardError}
            </div>
          )}

          {loadingMonth || !isMonthSynced ? (
            <div className="py-8 text-center text-xs text-[#6B7C79]">載入祈禱會資料中...</div>
          ) : (
            <>
              <div className="overflow-x-auto -mx-1 px-1">
                <table className="w-full text-xs border-collapse min-w-[500px]">
                  <thead>
                    <tr className="bg-[#F4F1EA] text-[#4A5B58]">
                      <th className="sticky left-0 z-10 bg-[#F4F1EA] py-2.5 px-2.5 text-left rounded-l-xl font-bold">
                        祈禱會場次
                      </th>
                      {weeks.map((w) => (
                        <th key={w.week} className="py-2 px-1.5 text-center font-bold">
                          <div>Week {w.week}</div>
                          <div className="font-num text-[10px] font-extrabold text-[#1F6E5C]">
                            {w.isExtraHistorical ? '(舊制)' : `(${w.wedLabel} 週三起)`}
                          </div>
                        </th>
                      ))}
                      <th className="py-2.5 px-2.5 text-right rounded-r-xl font-extrabold">本月平均</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE4]">
                    {rows.map((row) => (
                      <tr
                        key={row.key}
                        className={row.isBig ? 'bg-amber-50/45' : 'hover:bg-[#FAF8F4]'}
                      >
                        <td
                          className={`sticky left-0 z-10 py-2.5 px-2.5 font-extrabold text-[#1E2B2A] whitespace-nowrap ${
                            row.isBig ? 'bg-[#FFFBEB]' : 'bg-white'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: row.color }}
                            />
                            <span>{row.name}</span>
                          </span>
                        </td>
                        {row.cells.map((cell) => (
                          <td key={cell.week} className="py-1.5 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => openCellEditor(row, cell)}
                              className={`w-full min-h-[36px] px-1.5 rounded-xl font-num text-xs font-extrabold transition ${
                                cell.status === 'normal' && cell.count !== null
                                  ? row.isBig
                                    ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                                    : 'bg-[#EDF7F4] text-[#1F6E5C] hover:bg-[#D7EEE7]'
                                  : cell.status
                                  ? 'bg-rose-50 text-rose-700 text-[11px] hover:bg-rose-100'
                                  : 'bg-[#F7F5F0] text-[#B3BEB9] hover:bg-[#ECE8DE]'
                              }`}
                              title={`${row.name} · ${cell.dateLabel}`}
                            >
                              {cell.status === 'normal' && cell.count !== null
                                ? cell.count
                                : cell.status
                                ? (cell.note || '暫停').slice(0, 5)
                                : '—'}
                            </button>
                          </td>
                        ))}
                        <td className="py-2.5 px-2.5 text-right font-num font-extrabold text-[#1E2B2A]">
                          {row.monthAvg ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[#E5DFD2] bg-[#FAF8F4]">
                      <td className="sticky left-0 z-10 bg-[#FAF8F4] py-2.5 px-2.5 font-extrabold text-[#1F6E5C]">
                        Weekly Total
                      </td>
                      {(monthData?.weeklyTotals || []).map((wt) => (
                        <td
                          key={wt.week}
                          className="py-2.5 px-1 text-center font-num font-extrabold text-[#1F6E5C]"
                        >
                          {wt.allTotal ?? '—'}
                        </td>
                      ))}
                      <td className="py-2.5 px-2.5 text-right font-num font-extrabold text-[#1F6E5C]">
                        {monthData?.summary?.regularAvgSum ?? '—'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-[11px] text-[#7A8A87]">
                註：Weekly Total 為當週全場次人數合計（含大祈禱會）；右下角數值為週間四場月均合計。
              </p>
            </>
          )}
        </div>
      )}

      {/* 子頁籤 2：三年圖表與月均總表 */}
      {subTab === 'charts' && <PrayerCharts refreshSignal={refreshCharts} />}

      {/* 子頁籤 3：匯出 Excel 與試算表同步 */}
      {subTab === 'tools' && (
        <div className="space-y-4">
          {toolError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-3.5 text-xs font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{toolError}</span>
            </div>
          )}
          {toolSuccess && (
            <div className="bg-[#EDF7F4] border border-[#B8DED3] text-[#1F6E5C] rounded-2xl p-3.5 text-xs font-bold flex items-start gap-2">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{toolSuccess}</span>
            </div>
          )}

          {/* 一鍵匯出祈禱會雙分頁 Excel (.xlsx) & CSV */}
          <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs space-y-3.5">
            <div>
              <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-[#1F6E5C]" />
                <span>一鍵匯出祈禱會 Excel 報表（.xlsx）</span>
              </h3>
              <p className="text-xs text-[#6B7C79] mt-1">
                直接輸出雙分頁活頁簿：分頁 1「祈禱會人數」（自動標示每週週三起計日期與 Weekly Total 公式），分頁 2「祈禱會月均總表」（對應 1–12 月平均總覽）。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={exportYear}
                onChange={(e) => setExportYear(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-[#D9D3C7] bg-[#FCFBF8] text-xs font-extrabold text-[#1E2B2A]"
              >
                {exportYearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y} 年
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={handleExportXlsx}
                className="px-4 py-2 rounded-xl bg-[#1F6E5C] hover:bg-[#18594A] disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exporting === 'xlsx' ? '產生中...' : `下載 ${exportYear} 年祈禱會 Excel (.xlsx)`}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={handleExportCsv}
                className="px-3.5 py-2 rounded-xl bg-[#F4F1EA] hover:bg-[#EAE4D8] disabled:opacity-50 text-[#1E2B2A] text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exporting === 'csv' ? '產生中...' : '下載 CSV 備份'}</span>
              </button>
            </div>
          </div>

          {/* 線上祈禱會 Google 試算表同步（免 API Key，手動預覽確認） */}
          <div className="bg-white rounded-[24px] border border-[#E8E3D9] p-4 sm:p-5 shadow-2xs space-y-3.5">
            <div>
              <h3 className="text-sm font-extrabold text-[#1E2B2A] flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 text-indigo-600" />
                <span>同步線上祈禱會 Google 試算表（免 API Key）</span>
              </h3>
              <p className="text-xs text-[#6B7C79] mt-1">
                如仍有同工於《大埔浸信會祈禱會人數表》填寫，可由管理員手動預覽差異後再選擇「只補齊空白」或「覆蓋更新」，不會自動覆蓋網站正確數字。
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="貼上 Google 祈禱會試算表連結"
                className="flex-1 px-3 py-2 rounded-xl border border-[#D9D3C7] text-[16px] sm:text-xs bg-[#FCFBF8] text-[#1E2B2A]"
              />
              <button
                type="button"
                disabled={loadingTabs}
                onClick={handleLoadSheetTabs}
                className="px-4 py-2 rounded-xl bg-[#1E2B2A] hover:bg-[#2F413F] disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap transition"
              >
                {loadingTabs ? '讀取中...' : '1. 讀取年份分頁'}
              </button>
            </div>

            {sheetTabs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={selectedTabGid}
                  onChange={(e) => {
                    setSelectedTabGid(e.target.value);
                    setPreviewData(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-[#D9D3C7] bg-[#FCFBF8] text-xs font-bold text-[#1E2B2A]"
                >
                  {sheetTabs.map((t) => (
                    <option key={t.gid} value={t.gid}>
                      {t.name} 年分頁
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={loadingPreview}
                  onClick={handlePreviewSync}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition"
                >
                  {loadingPreview ? '比對差異中...' : '2. 預覽差異'}
                </button>
              </div>
            )}

            {previewData && (
              <div className="rounded-2xl border border-[#DCE7E4] bg-[#FAF8F4] p-3.5 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white rounded-xl p-2.5 border border-[#EAE4D8]">
                    <div className="text-[11px] font-bold text-[#1F6E5C]">可新增空白格</div>
                    <div className="font-num text-xl font-extrabold text-[#1F6E5C]">
                      {previewData.summary?.toInsertCount ?? 0}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-[#EAE4D8]">
                    <div className="text-[11px] font-bold text-amber-700">數值有差異</div>
                    <div className="font-num text-xl font-extrabold text-amber-700">
                      {previewData.summary?.conflictCount ?? 0}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-[#EAE4D8]">
                    <div className="text-[11px] font-bold text-[#6B7C79]">已完全一致</div>
                    <div className="font-num text-xl font-extrabold text-[#6B7C79]">
                      {previewData.summary?.unchangedCount ?? 0}
                    </div>
                  </div>
                </div>

                {previewData.conflicts?.length > 0 && (
                  <div className="bg-white rounded-xl border border-amber-200 p-2.5 max-h-40 overflow-y-auto space-y-1 text-[11px]">
                    <div className="font-bold text-amber-800 mb-1">差異明細（最多顯示前 20 筆）：</div>
                    {previewData.conflicts.slice(0, 20).map((c, idx) => (
                      <div key={idx} className="flex justify-between gap-2 text-[#3D4E4B]">
                        <span>
                          {c.month}月W{c.week} · {c.sessionName}
                        </span>
                        <span className="font-num font-bold">
                          網站 {c.current.status === 'normal' ? c.current.count : c.current.note || '暫停'} → 表格{' '}
                          {c.status === 'normal' ? c.count : c.note || '暫停'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-3 text-xs font-bold text-[#1E2B2A]">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="prayerSyncMode"
                        checked={syncMode === 'fill_empty'}
                        onChange={() => setSyncMode('fill_empty')}
                      />
                      <span>僅補齊空白（安全推薦）</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="prayerSyncMode"
                        checked={syncMode === 'overwrite'}
                        onChange={() => setSyncMode('overwrite')}
                      />
                      <span>覆蓋差異格</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={applyingSync}
                    onClick={handleApplySync}
                    className="px-4 py-2 rounded-xl bg-[#1F6E5C] hover:bg-[#18594A] disabled:opacity-50 text-white text-xs font-extrabold transition"
                  >
                    {applyingSync ? '寫入中...' : '3. 確認寫入資料庫'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 管理員補錄祈禱會儲存格彈窗 */}
      {editingCell &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => {
              if (!savingCell) setEditingCell(null);
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCell();
              }}
              className="w-full sm:max-w-md bg-white rounded-t-[28px] sm:rounded-[26px] p-5 shadow-2xl animate-sheet-in sm:animate-pop-in space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-base font-extrabold text-[#1E2B2A]">
                    {editingCell.sessionName}
                  </div>
                  <div className="text-xs font-bold text-[#1F6E5C] mt-0.5">
                    {year} 年 {month} 月 · 第 {editingCell.week} 週（{editingCell.wedLabel === '舊制' ? '舊制紀錄' : `${editingCell.wedLabel} 週三起`}）
                    {editingCell.dateLabel ? ` · ${editingCell.dateLabel}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingCell}
                  onClick={() => setEditingCell(null)}
                  className="w-8 h-8 rounded-full bg-[#F4F1EA] flex items-center justify-center text-[#5C6E6B] disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-[#F4F1EA] p-1 rounded-xl">
                {[
                  { id: 'normal', label: '正常聚會' },
                  { id: 'suspended', label: '暫停／公假' },
                  { id: 'special', label: '特別備註' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setEditMode(m.id);
                      setConfirmClearCell(false);
                      if (m.id === 'suspended' && !editNote.trim()) setEditNote('暫停');
                    }}
                    className={`py-2 rounded-lg text-xs font-bold transition ${
                      editMode === m.id ? 'bg-white text-[#1E2B2A] shadow-2xs' : 'text-[#6B7C79]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {editMode === 'normal' ? (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={editCount}
                    onChange={(e) => setEditCount(normalizeDigitInput(e.target.value))}
                    placeholder="輸入出席人數（整數）"
                    className="w-full h-12 px-4 rounded-2xl border-2 border-[#D9D3C7] focus:border-[#1F6E5C] focus:outline-none text-center font-num text-xl font-extrabold text-[#1E2B2A]"
                  />
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    maxLength={80}
                    placeholder="可選備註（留空即可）"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5DFD2] text-[16px] sm:text-xs"
                  />
                </div>
              ) : (
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  maxLength={80}
                  placeholder="輸入暫停原因或特別備註（例：公假休息）"
                  className="w-full px-3.5 py-3 rounded-xl border-2 border-[#D9D3C7] text-[16px] sm:text-sm font-semibold"
                />
              )}

              {cellError && (
                <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {cellError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingCell}
                  className="flex-1 h-11 rounded-2xl bg-[#1F6E5C] hover:bg-[#18594A] disabled:opacity-50 text-white text-sm font-extrabold transition"
                >
                  {savingCell ? '儲存中...' : '儲存變更'}
                </button>
                {editingCell.hadRecord && (
                  <button
                    type="button"
                    disabled={savingCell}
                    onClick={() => handleSaveCell('clear')}
                    className={`h-11 px-3.5 rounded-2xl border text-xs font-extrabold flex items-center gap-1 transition ${
                      confirmClearCell
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{confirmClearCell ? '再按確認' : '清除'}</span>
                  </button>
                )}
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
