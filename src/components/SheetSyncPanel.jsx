import React, { useState, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  CloudDownload,
  Sparkles,
} from 'lucide-react';
import { api } from '../api.js';

export default function SheetSyncPanel({ onSynced }) {
  const [sheetUrl, setSheetUrl] = useState('');
  const [tabs, setTabs] = useState([]);
  const [selectedGid, setSelectedGid] = useState('');
  const [manualSheetName, setManualSheetName] = useState('');
  const [useManualName, setUseManualName] = useState(false);

  const [loadingTabs, setLoadingTabs] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [preview, setPreview] = useState(null);
  const [syncMode, setSyncMode] = useState('fill_missing'); // 'fill_missing' | 'overwrite'
  const [applyResult, setApplyResult] = useState(null);

  const loadTabs = useCallback(async (overrideUrl = '') => {
    setLoadingTabs(true);
    setErrorMsg('');
    setPreview(null);
    setApplyResult(null);
    try {
      const res = await api.adminGetSheetTabs(overrideUrl);
      setSheetUrl(res.sheetUrl || '');
      setTabs(res.tabs || []);
      if (res.tabs?.length > 0) {
        // 優先預選當前月份或最新一個工作表
        const now = new Date();
        const curY = now.getFullYear();
        const curM = now.getMonth() + 1;
        const matchCur = res.tabs.find((t) => t.year === curY && t.month === curM);
        setSelectedGid((matchCur || res.tabs[0]).gid);
      }
    } catch (err) {
      setErrorMsg(err.message || '無法讀取線上試算表工作表清單');
    } finally {
      setLoadingTabs(false);
    }
  }, []);

  useEffect(() => {
    loadTabs();
  }, [loadTabs]);

  const activeTabObj = tabs.find((t) => t.gid === selectedGid) || null;

  const buildRequestPayload = () => {
    if (useManualName) {
      return {
        sheetUrl: sheetUrl.trim(),
        sheetName: manualSheetName.trim(),
      };
    }
    return {
      sheetUrl: sheetUrl.trim(),
      gid: activeTabObj?.gid,
      sheetName: activeTabObj?.name,
      year: activeTabObj?.year,
      month: activeTabObj?.month,
    };
  };

  const handlePreview = async () => {
    if (useManualName && !manualSheetName.trim()) {
      setErrorMsg('請輸入要同步的工作表名稱（例如：26年11月）');
      return;
    }
    if (!useManualName && !activeTabObj) {
      setErrorMsg('請先選擇一個月份工作表');
      return;
    }

    setPreviewing(true);
    setErrorMsg('');
    setApplyResult(null);
    try {
      const res = await api.adminPreviewSheetSync(buildRequestPayload());
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setErrorMsg(err.message || '預覽線上表格差異失敗');
    } finally {
      setPreviewing(false);
    }
  };

  const handleApply = async () => {
    if (!preview) return;
    setApplying(true);
    setErrorMsg('');
    try {
      const res = await api.adminApplySheetSync({
        ...buildRequestPayload(),
        mode: syncMode,
        saveSheetUrl: true,
      });
      setApplyResult(res);
      onSynced?.();
      // 同步成功後嘗試重新整理預覽（若重新整理失敗不影響已寫入結果）
      try {
        const refreshed = await api.adminPreviewSheetSync(buildRequestPayload());
        setPreview(refreshed);
      } catch {
        setPreview(null);
      }
    } catch (err) {
      setErrorMsg(err.message || '寫入同步資料失敗');
    } finally {
      setApplying(false);
    }
  };

  const pendingWriteCount = preview
    ? syncMode === 'overwrite'
      ? preview.summary.insertCount + preview.summary.conflictCount
      : preview.summary.insertCount
    : 0;

  return (
    <div className="space-y-4">
      {/* 標題與試算表連結設定卡 */}
      <div className="bg-white rounded-[26px] p-5 border border-[#E8E3D9] space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#E8F4F0] text-[#1F6E5C] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[16px] font-extrabold text-[#1E2B2A]">
                  同步線上 Google 試算表
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  免 API Key · 免費直連
                </span>
              </div>
              <p className="text-xs text-[#6B7C79] mt-1 leading-relaxed">
                如有團契只在教會線上表格報數、未填進本網站，可在此直接抓取並補錄進雲端資料庫（支援先預覽差異再確認寫入）。
              </p>
            </div>
          </div>
        </div>

        {/* Google 試算表連結 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-[#4C5F5C]">
              線上試算表連結（須設為「知道連結的使用者可檢視」）
            </label>
            {/^https:\/\//i.test(sheetUrl) && (
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold text-[#1F6E5C] hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0"
              >
                <span>開啟表格</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="url"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="貼上 Google 試算表連結"
              className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#F6F3EC] text-[16px] sm:text-xs text-[#1E2B2A] border border-transparent focus:border-[#1F6E5C] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingTabs}
              onClick={() => loadTabs(sheetUrl)}
              className="px-3 h-11 rounded-xl bg-[#F4F1EA] hover:bg-[#E8E3D9] text-[#1E2B2A] text-xs font-bold flex items-center gap-1 shrink-0 whitespace-nowrap transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTabs ? 'animate-spin' : ''}`} />
              <span>偵測分頁</span>
            </button>
          </div>
        </div>

        {/* 工作表選擇區 */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#4C5F5C]">
              選擇要同步的月份工作表
            </span>
            <button
              type="button"
              onClick={() => {
                setUseManualName((v) => !v);
                setPreview(null);
                setErrorMsg('');
              }}
              className="text-[11px] font-bold text-[#1F6E5C] underline"
            >
              {useManualName ? '改回點選可見工作表' : '同步隱藏舊月份？'}
            </button>
          </div>

          {useManualName ? (
            <div className="space-y-1.5">
              <input
                type="text"
                value={manualSheetName}
                onChange={(e) => {
                  setManualSheetName(e.target.value);
                  setPreview(null);
                }}
                placeholder="輸入工作表名稱（例：26年11月）"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F6F3EC] text-[16px] sm:text-sm text-[#1E2B2A] border border-transparent focus:border-[#1F6E5C] focus:bg-white focus:outline-none"
              />
              <p className="text-[11px] text-[#7D8E8B]">
                提示：Google 試算表若將舊月份分頁設為隱藏，可直接輸入其分頁名稱（如 26年11月）抓取。
              </p>
            </div>
          ) : loadingTabs ? (
            <div className="h-12 rounded-2xl bg-[#F4F1EA] animate-pulse" />
          ) : tabs.length === 0 ? (
            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE5DC] text-xs text-[#6B7C79]">
              暫未偵測到可見月份分頁，請點擊上方「偵測分頁」或改以手動輸入工作表名稱。
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tabs.map((t) => {
                const active = t.gid === selectedGid;
                return (
                  <button
                    key={t.gid}
                    type="button"
                    onClick={() => {
                      setSelectedGid(t.gid);
                      setPreview(null);
                      setApplyResult(null);
                      setErrorMsg('');
                    }}
                    className={`px-3.5 py-2 rounded-2xl text-xs font-bold font-num transition active:scale-95 ${
                      active
                        ? 'bg-[#1F6E5C] text-white shadow-xs'
                        : 'bg-[#F4F1EA] text-[#4C5F5C] hover:bg-[#E9E4DA]'
                    }`}
                  >
                    {t.name}
                    <span className={`ml-1 text-[10px] ${active ? 'text-white/75' : 'text-[#849491]'}`}>
                      ({t.year}/{t.month})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={previewing || loadingTabs}
            onClick={handlePreview}
            className="w-full h-12 rounded-2xl bg-[#1E2B2A] hover:bg-[#131C1B] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition active:scale-[0.98]"
          >
            <CloudDownload className={`w-4 h-4 text-amber-300 ${previewing ? 'animate-bounce' : ''}`} />
            <span>{previewing ? '正在讀取線上試算表並比對…' : '讀取線上表格並預覽差異'}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {errorMsg}
          </div>
        )}
      </div>

      {/* 同步成功回饋卡 */}
      {applyResult && (
        <div className="bg-[#EEF7F4] border border-[#B5DDD0] rounded-[24px] p-4 flex items-start gap-3 animate-step-in">
          <div className="w-9 h-9 rounded-xl bg-[#1F6E5C] text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-[#174F42]">
              {applyResult.year}年{applyResult.month}月 同步完成！
            </div>
            <p className="text-xs text-[#2E6B5C] mt-0.5 leading-relaxed font-num">
              共寫入 <strong>{applyResult.totalWritten}</strong> 筆雲端紀錄（新增補漏 {applyResult.insertedCount} 筆、覆蓋更新 {applyResult.updatedCount} 筆；略過衝突 {applyResult.skippedConflictCount} 筆、原有已一致 {applyResult.unchangedCount} 筆）。
            </p>
          </div>
        </div>
      )}

      {/* 差異預覽與確認寫入卡 */}
      {preview && (
        <div className="bg-white rounded-[26px] p-5 border border-[#E8E3D9] space-y-4 animate-step-in">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-[15px] font-extrabold text-[#1E2B2A] font-num">
                {preview.year} 年 {preview.month} 月 同步預覽結果
              </h4>
              <p className="text-[11px] text-[#738481] mt-0.5">
                已從線上表格解析共 {preview.summary.totalParsed} 筆有效週次紀錄
              </p>
            </div>
          </div>

          {/* 三項統計概覽 */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl p-3 bg-emerald-50/70 border border-emerald-200 text-center">
              <div className="text-[11px] font-bold text-emerald-800">新增補漏</div>
              <div className="text-xl font-extrabold font-num text-emerald-700 mt-0.5">
                {preview.summary.insertCount}
              </div>
            </div>
            <div className="rounded-2xl p-3 bg-amber-50/70 border border-amber-200 text-center">
              <div className="text-[11px] font-bold text-amber-800">數值不同</div>
              <div className="text-xl font-extrabold font-num text-amber-700 mt-0.5">
                {preview.summary.conflictCount}
              </div>
            </div>
            <div className="rounded-2xl p-3 bg-[#F6F4EF] border border-[#E6E1D6] text-center">
              <div className="text-[11px] font-bold text-[#5C6E6B]">已完全一致</div>
              <div className="text-xl font-extrabold font-num text-[#394B48] mt-0.5">
                {preview.summary.unchangedCount}
              </div>
            </div>
          </div>

          {/* 寫入策略選擇 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSyncMode('fill_missing')}
              className={`text-left p-3 rounded-2xl border-2 transition ${
                syncMode === 'fill_missing'
                  ? 'bg-[#EEF7F4] border-[#1F6E5C]'
                  : 'bg-white border-[#EAE5DC]'
              }`}
            >
              <div className="text-xs font-extrabold text-[#1E2B2A]">
                只補漏（推薦 · 最安全）
              </div>
              <p className="text-[11px] text-[#617370] mt-0.5 leading-snug">
                只補入網站尚未填寫的週次，保留已在網站報好的數字。
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSyncMode('overwrite')}
              className={`text-left p-3 rounded-2xl border-2 transition ${
                syncMode === 'overwrite'
                  ? 'bg-[#FFF8EC] border-[#D98A2B]'
                  : 'bg-white border-[#EAE5DC]'
              }`}
            >
              <div className="text-xs font-extrabold text-[#1E2B2A]">
                全部以線上表格為準（覆蓋衝突）
              </div>
              <p className="text-[11px] text-[#617370] mt-0.5 leading-snug">
                除了補漏，亦會將數值不同的週次改寫為線上表格數字。
              </p>
            </button>
          </div>

          {/* 差異明細列表 */}
          {preview.toInsert.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-emerald-800">
                將新增補錄的週次（{preview.toInsert.length} 筆）
              </div>
              <div className="max-h-52 overflow-y-auto divide-y divide-[#F2EFE8] border border-[#E8E3D9] rounded-2xl px-3">
                {preview.toInsert.map((item) => (
                  <div
                    key={`ins-${item.fellowshipId}-${item.week}`}
                    className="py-2 flex items-center justify-between text-xs gap-2"
                  >
                    <span className="font-bold text-[#1E2B2A]">
                      {item.fellowshipName}
                      <span className="font-normal text-[#738481] ml-1.5 font-num">
                        第 {item.week} 週
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 font-bold font-num">
                      + {item.displayIncoming}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {preview.conflicts.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-amber-800 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  網站與線上表格數值不同（{preview.conflicts.length} 筆 ·{' '}
                  {syncMode === 'overwrite' ? '將會覆蓋更新' : '目前將略過保留網站數字'}）
                </span>
              </div>
              <div className="max-h-52 overflow-y-auto divide-y divide-[#F5EAD8] border border-[#F0D9B2] bg-[#FFFDF9] rounded-2xl px-3">
                {preview.conflicts.map((item) => (
                  <div
                    key={`cnf-${item.fellowshipId}-${item.week}`}
                    className="py-2 flex items-center justify-between text-xs gap-2"
                  >
                    <span className="font-bold text-[#1E2B2A]">
                      {item.fellowshipName}
                      <span className="font-normal text-[#738481] ml-1.5 font-num">
                        W{item.week}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-num text-[11px]">
                      <span className="px-1.5 py-0.5 rounded bg-[#F3F0E9] text-[#5C6E6B] font-semibold">
                        網站 {item.displayExisting}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#B77019]" />
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                        表格 {item.displayIncoming}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {preview.unmatchedNames?.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
              以下工作表名稱未在系統團契清單中找到（已自動略過）：{preview.unmatchedNames.join('、')}
            </div>
          )}

          {/* 最終寫入按鈕 */}
          {pendingWriteCount > 0 ? (
            <button
              type="button"
              disabled={applying}
              onClick={handleApply}
              className="w-full h-12 rounded-2xl bg-[#1F6E5C] hover:bg-[#17594A] disabled:opacity-50 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {applying
                  ? '正在同步寫入雲端資料庫…'
                  : `確認同步寫入 ${pendingWriteCount} 筆紀錄`}
              </span>
            </button>
          ) : (
            <div className="p-3.5 rounded-2xl bg-[#F4F8F6] border border-[#D4E8E0] text-[#1F6E5C] text-xs font-bold flex items-center justify-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>
                {preview.summary.conflictCount > 0 && syncMode === 'fill_missing'
                  ? '沒有缺漏紀錄需要補入（如要改以線上表格覆蓋衝突，可切換上方選項）'
                  : `${preview.year}年${preview.month}月資料已與線上表格完全同步！`}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
