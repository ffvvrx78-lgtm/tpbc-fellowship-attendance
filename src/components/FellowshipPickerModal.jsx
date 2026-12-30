import React, { useMemo, useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Check, Users } from 'lucide-react';

const ZONE_META = {
  樂齡: { dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-800 border-amber-200' },
  婦女: { dot: 'bg-rose-500', pill: 'bg-rose-50 text-rose-800 border-rose-200' },
  成青: { dot: 'bg-emerald-600', pill: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  少年: { dot: 'bg-sky-500', pill: 'bg-sky-50 text-sky-800 border-sky-200' },
};

export default function FellowshipPickerModal({
  open,
  onClose,
  fellowships,
  selectedId,
  onSelect,
}) {
  const [query, setQuery] = useState('');
  const [activeZone, setActiveZone] = useState('全部');
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [open]);

  const zones = useMemo(() => ['全部', '樂齡', '婦女', '成青', '少年'], []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fellowships.filter((f) => {
      if (activeZone !== '全部' && f.zone !== activeZone) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.pastor.toLowerCase().includes(q) ||
        f.zone.toLowerCase().includes(q)
      );
    });
  }, [fellowships, activeZone, query]);

  const grouped = useMemo(() => {
    const groups = [];
    const order = ['樂齡', '婦女', '成青', '少年'];
    for (const z of order) {
      const items = filtered.filter((f) => f.zone === z);
      if (items.length > 0) groups.push({ zone: z, items });
    }
    return groups;
  }, [filtered]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#182221]/50 backdrop-blur-[3px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="選擇所屬團契"
    >
      <div
        className="animate-sheet-in w-full max-w-[480px] bg-[#FAF8F4] rounded-t-[28px] sm:rounded-[28px] max-h-[86dvh] flex flex-col shadow-2xl border border-[#E8E3D9] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 頂部把手與標題 */}
        <div className="bg-white px-5 pt-3 pb-4 border-b border-[#E8E3D9]">
          <div className="w-10 h-1 bg-[#D8D2C5] rounded-full mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-[18px] font-bold text-[#1E2B2A] tracking-tight">
                請選擇你所屬的團契
              </h2>
              <p className="text-xs text-[#6B7C79] mt-0.5">
                大埔浸信會共 {fellowships.length} 個活躍團契
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#F3F0E9] hover:bg-[#E7E2D8] flex items-center justify-center text-[#4F615E] transition active:scale-95"
              aria-label="關閉選單"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 搜尋框 */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#7D8E8B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜尋團契名稱或負責同工（如：恩青、以諾）"
              className="w-full h-11 pl-10 pr-9 rounded-2xl bg-[#F5F2EB] text-[15px] text-[#1E2B2A] placeholder:text-[#8E9C99] border border-transparent focus:border-[#1F6E5C] focus:bg-white focus:outline-none transition"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#DFDAD0] flex items-center justify-center text-[#4F615E]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 牧區快速篩選膠囊（自動換行，手機 390px 完整呈現不裁切） */}
          <div className="flex flex-wrap gap-1.5 mt-3">
            {zones.map((z) => {
              const active = activeZone === z;
              const count =
                z === '全部'
                  ? fellowships.length
                  : fellowships.filter((f) => f.zone === z).length;
              return (
                <button
                  key={z}
                  type="button"
                  onClick={() => setActiveZone(z)}
                  className={`px-2.5 py-1.5 rounded-full text-[12px] font-semibold transition flex items-center gap-1 active:scale-95 ${
                    active
                      ? 'bg-[#1F6E5C] text-white shadow-sm'
                      : 'bg-[#F3F0E9] text-[#4E615E] hover:bg-[#E7E2D8]'
                  }`}
                >
                  {z !== '全部' && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        active ? 'bg-amber-300' : ZONE_META[z]?.dot || 'bg-teal-500'
                      }`}
                    />
                  )}
                  <span>{z === '全部' ? '全部' : `${z}區`}</span>
                  <span className={`text-[11px] font-num ${active ? 'text-white/80' : 'text-[#83928F]'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 團契清單（手機雙欄大按鍵，極易點選） */}
        <div className="overflow-y-auto px-4 py-4 space-y-5 flex-1 pb-safe">
          {grouped.length === 0 ? (
            <div className="text-center py-12 text-[#7D8E8B]">
              <Users className="w-10 h-10 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-medium">找不到符合「{query}」的團契</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setActiveZone('全部');
                }}
                className="mt-3 text-xs font-semibold text-[#1F6E5C] underline"
              >
                顯示全部團契
              </button>
            </div>
          ) : (
            grouped.map(({ zone, items }) => (
              <div key={zone}>
                <div className="flex items-center gap-2 mb-2.5 px-1">
                  <span className={`w-2.5 h-2.5 rounded-full ${ZONE_META[zone]?.dot}`} />
                  <span className="text-xs font-bold tracking-wider text-[#5A6E6B]">
                    {zone}區團契（{items.length}）
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {items.map((f) => {
                    const isSelected = f.id === selectedId;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          if (navigator.vibrate) navigator.vibrate(15);
                          onSelect(f);
                          onClose();
                        }}
                        className={`relative text-left p-3.5 rounded-2xl border-2 transition-all active:scale-[0.97] ${
                          isSelected
                            ? 'bg-[#E8F4F0] border-[#1F6E5C] shadow-sm'
                            : 'bg-white border-[#EAE5DC] hover:border-[#B8D4CC] shadow-[0_1px_2px_rgba(0,0,0,0.03)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-[16px] font-bold text-[#1E2B2A] leading-snug">
                            {f.name}
                          </span>
                          {isSelected && (
                            <span className="w-5 h-5 rounded-full bg-[#1F6E5C] text-white flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                              ZONE_META[f.zone]?.pill || 'bg-stone-100 text-stone-700'
                            }`}
                          >
                            {f.zone}區
                          </span>
                          {f.pastor && (
                            <span className="text-[11px] text-[#7D8E8B] truncate">
                              {f.pastor}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
