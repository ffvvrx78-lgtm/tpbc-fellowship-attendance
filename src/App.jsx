import React, { useState, useEffect, useCallback } from 'react';
import {
  ClipboardCheck,
  TrendingUp,
  Church,
  Lock,
} from 'lucide-react';
import { api } from './api.js';
import ReportWizard from './components/ReportWizard.jsx';
import FellowshipCharts from './components/FellowshipCharts.jsx';
import ChurchOverview from './components/ChurchOverview.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import PrayerApp from './components/PrayerApp.jsx';

const SAVED_FELLOWSHIP_KEY = 'tpbc_saved_fellowship_id';

function detectPrayerRoute() {
  if (typeof window === 'undefined') return false;
  const cleanPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = (window.location.hash || '').toLowerCase();
  return (
    cleanPath === '/prayer' ||
    cleanPath.endsWith('/prayer') ||
    cleanPath.includes('/prayer/') ||
    hash.startsWith('#/prayer')
  );
}

export default function App() {
  const [isPrayerRoute, setIsPrayerRoute] = useState(detectPrayerRoute);

  useEffect(() => {
    const onRouteChange = () => setIsPrayerRoute(detectPrayerRoute());
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  useEffect(() => {
    document.title = isPrayerRoute
      ? '大埔浸信會 · 祈禱會出席人數統計'
      : '大埔浸信會 · 團契出席人數統計';
  }, [isPrayerRoute]);

  if (isPrayerRoute) {
    return <PrayerApp />;
  }

  return <FellowshipApp />;
}

function FellowshipApp() {
  const [activeTab, setActiveTab] = useState('report'); // 'report' | 'fellowship' | 'church' | 'admin'
  const [fellowships, setFellowships] = useState([]);
  const [selectedFellowship, setSelectedFellowship] = useState(null);
  const [prefillTarget, setPrefillTarget] = useState(null);
  const [communityPulse, setCommunityPulse] = useState(null);

  const refreshCommunityPulse = useCallback(() => {
    api
      .getPublicStats()
      .then((statsRes) => {
        setCommunityPulse(statsRes.community || null);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    Promise.all([api.getFellowships(false), api.getPublicStats()])
      .then(([fRes, statsRes]) => {
        setFellowships(fRes.fellowships || []);
        setCommunityPulse(statsRes.community || null);
        try {
          const savedId = Number(localStorage.getItem(SAVED_FELLOWSHIP_KEY));
          if (savedId) {
            const found = (fRes.fellowships || []).find((f) => f.id === savedId);
            if (found) setSelectedFellowship(found);
          }
        } catch {
          // 受限瀏覽環境略過
        }
      })
      .catch(console.error);
  }, []);

  const handleSelectFellowship = useCallback((f) => {
    setSelectedFellowship(f);
    if (f?.id) {
      try {
        localStorage.setItem(SAVED_FELLOWSHIP_KEY, String(f.id));
      } catch {
        // 受限瀏覽環境略過
      }
    }
  }, []);

  const handleEditWeekFromCharts = useCallback((log) => {
    setPrefillTarget(log);
    setActiveTab('report');
  }, []);

  const isWideTab = activeTab === 'fellowship' || activeTab === 'church' || activeTab === 'admin';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#FAF8F4]">
      {/* 頂部簡潔教堂品牌導航列（維持穩定寬度，切換分頁時不跳動、不換行） */}
      <header className="sticky top-0 z-30 bg-[#FAF8F4]/90 backdrop-blur-md border-b border-[#EAE4D8]">
        <div className="mx-auto px-4 h-14 max-w-[920px] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            {/* 簡約溫暖十字標誌 */}
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#1F6E5C] to-[#2B8A74] flex items-center justify-center shadow-xs shrink-0">
              <svg className="w-5 h-5 text-amber-200" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 3v18M6.5 9.5h11"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div className="whitespace-nowrap">
              <div className="text-[15px] font-extrabold text-[#1E2B2A] leading-tight tracking-tight">
                大埔浸信會
              </div>
              <div className="text-[11px] font-semibold text-[#6B7C79] leading-tight">
                團契出席人數統計
              </div>
            </div>
          </button>

          {/* 桌面版橫向分頁切換（PC 大畫面更順手） */}
          <nav className="hidden sm:flex items-center gap-1 bg-[#F2EFE8] p-1 rounded-2xl shrink-0">
            {[
              { id: 'report', label: '快速報數', icon: ClipboardCheck },
              { id: 'fellowship', label: '團契圖表', icon: TrendingUp },
              { id: 'church', label: '教會總覽', icon: Church },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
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

          {/* 低調隱藏的管理員入口按鈕（不打擾一般團友，桌機與手機皆清晰可辨） */}
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'admin') {
                setActiveTab('report');
                refreshCommunityPulse();
              } else {
                setActiveTab('admin');
              }
            }}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 whitespace-nowrap transition ${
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
      </header>

      {/* 主要內容區（手機單手精準寬度，圖表／PC 自動優雅延展） */}
      <main
        className={`flex-1 min-w-0 w-full mx-auto px-4 pt-5 pb-28 sm:pb-12 ${
          isWideTab ? 'max-w-[920px]' : 'max-w-[520px]'
        }`}
      >
        {activeTab === 'report' && (
          <ReportWizard
            fellowships={fellowships}
            selectedFellowship={selectedFellowship}
            onSelectFellowship={handleSelectFellowship}
            onGoToCharts={() => setActiveTab('fellowship')}
            prefillTarget={prefillTarget}
            onClearPrefill={() => setPrefillTarget(null)}
            communityPulse={communityPulse}
            onAttendanceSaved={refreshCommunityPulse}
          />
        )}

        {activeTab === 'fellowship' && (
          <FellowshipCharts
            fellowships={fellowships}
            selectedFellowship={selectedFellowship}
            onSelectFellowship={handleSelectFellowship}
            onEditWeek={handleEditWeekFromCharts}
          />
        )}

        {activeTab === 'church' && <ChurchOverview />}

        {activeTab === 'admin' && (
          <AdminPanel
            onClose={() => {
              setActiveTab('report');
              refreshCommunityPulse();
            }}
            onDataChanged={refreshCommunityPulse}
          />
        )}
      </main>

      {/* 手機優先底部拇指區導航列 */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E8E3D9] pb-safe shadow-[0_-6px_24px_rgba(0,0,0,0.04)]">
        <div className="max-w-[520px] mx-auto grid grid-cols-3 px-2 pt-1.5">
          {[
            { id: 'report', label: '快速報數', icon: ClipboardCheck },
            { id: 'fellowship', label: '團契圖表', icon: TrendingUp },
            { id: 'church', label: '教會總覽', icon: Church },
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
                <div
                  className={`px-4 py-1 rounded-full transition ${
                    active ? 'bg-[#E8F4F0]' : ''
                  }`}
                >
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
