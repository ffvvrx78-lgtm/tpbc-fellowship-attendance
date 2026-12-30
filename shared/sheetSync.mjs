// 大埔浸信會線上 Google 試算表免 API Key 同步解析引擎
// 直接透過公開檢視連結抓取工作表清單（htmlview）與完整 CSV（export?format=csv&gid=...）

export const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1qdJwz4LrZ_Q6znffVxn5cLqSALpy8dZUMw1BOVjiw6c/edit?usp=drivesdk';
export const SHEET_URL_SETTINGS_KEY = 'google_sheet_sync_url';

export function extractSpreadsheetId(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  const m = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(text)) return text;
  return null;
}

function toHalfWidthDigits(str) {
  return String(str || '').replace(/[０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0)
  );
}

export function parseTabYearMonth(tabName) {
  const s = toHalfWidthDigits(tabName).trim();
  const m4 = s.match(/(20\d{2})\s*[年/\-.]\s*(\d{1,2})\s*月?/);
  if (m4) {
    const year = Number(m4[1]);
    const month = Number(m4[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  const m2 = s.match(/(\d{2})\s*年\s*(\d{1,2})\s*月/);
  if (m2) {
    const year = 2000 + Number(m2[1]);
    const month = Number(m2[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  return null;
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function parseSheetCell(raw) {
  if (raw === null || raw === undefined) return null;
  const text = toHalfWidthDigits(raw).trim();
  if (!text || ['/', '~', '～', '--', '-', '—'].includes(text)) return null;
  // 支援純數字或「28人」格式
  const pureNum = text.match(/^(\d+)\s*人?$/);
  if (pureNum) {
    const num = parseInt(pureNum[1], 10);
    if (num >= 0 && num <= 2000) {
      return { count: num, status: 'normal', note: '' };
    }
    return null;
  }
  const suspendedKeywords = [
    '休團', '休會', '休息', '紅雨', '風球', '假期', '農曆年', '無團契', 'postponed', '暫停',
  ];
  const lower = text.toLowerCase();
  const isSuspended = suspendedKeywords.some((kw) => lower.includes(kw));
  return {
    count: null,
    status: isSuspended ? 'suspended' : 'special',
    note: text.slice(0, 80),
  };
}

export function normalizeFellowshipName(raw) {
  const s = String(raw || '').replace(/\s+/g, '').trim();
  if (!s) return '';
  if (s === '悦青團') return '悅青團';
  return s;
}

/**
 * 讀取公開 Google 試算表的可見工作表清單（免 API Key）
 */
export async function fetchGoogleSheetTabs(sheetUrlOrId) {
  const sheetId = extractSpreadsheetId(sheetUrlOrId);
  if (!sheetId) {
    throw new Error('Google 試算表連結格式無效，請貼上完整的 docs.google.com/spreadsheets/d/... 連結');
  }

  const htmlRes = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
    headers: { 'User-Agent': 'TPBC-Attendance-Sync/1.0' },
    signal: AbortSignal.timeout(15000),
  });

  if (!htmlRes.ok) {
    throw new Error(
      `無法讀取線上試算表（HTTP ${htmlRes.status}），請確認試算表已設為「知道連結的使用者可檢視」。`
    );
  }

  const html = await htmlRes.text();
  if (html.includes('accounts.google.com/ServiceLogin') || html.includes('Sign in - Google Accounts')) {
    throw new Error('該試算表目前為私人權限，請先於 Google 試算表開啟「知道連結的使用者可檢視」。');
  }

  const tabs = [];
  const seen = new Set();
  const regex = /items\.push\(\{name:\s*"([^"]+)"[^}]*gid:\s*"(\d+)"/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const rawName = match[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
    const gid = match[2];
    if (seen.has(gid)) continue;
    seen.add(gid);
    const ym = parseTabYearMonth(rawName);
    if (!ym) continue; // 略過如「工作表66」等非月份工作表
    tabs.push({
      name: rawName,
      gid,
      year: ym.year,
      month: ym.month,
    });
  }

  // 按最新月份優先排序
  tabs.sort((a, b) => b.year - a.year || b.month - a.month);

  return { sheetId, tabs };
}

/**
 * 讀取並解析指定月份工作表的 CSV 資料（支援以 gid 精準無損匯出，或以工作表名稱備援讀取）
 */
export async function fetchAndParseSheetMonth({ sheetUrlOrId, gid = null, sheetName = null, year, month, fellowships }) {
  const sheetId = extractSpreadsheetId(sheetUrlOrId);
  if (!sheetId) throw new Error('Google 試算表連結格式無效');

  let csvText = '';
  let usedMethod = 'export_csv';

  if (gid) {
    const res = await fetch(
      `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${encodeURIComponent(gid)}`,
      { headers: { 'User-Agent': 'TPBC-Attendance-Sync/1.0' }, signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) {
      throw new Error(`無法匯出工作表 CSV（HTTP ${res.status}），請確認試算表公開檢視權限。`);
    }
    csvText = await res.text();
  } else if (sheetName) {
    usedMethod = 'gviz_csv';
    const res = await fetch(
      `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(sheetName)}`,
      { headers: { 'User-Agent': 'TPBC-Attendance-Sync/1.0' }, signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) {
      throw new Error(`找不到工作表「${sheetName}」（HTTP ${res.status}）`);
    }
    csvText = await res.text();
  } else {
    throw new Error('請選擇要同步的工作表');
  }

  if (csvText.trimStart().startsWith('<!DOCTYPE html') || csvText.includes('accounts.google.com/ServiceLogin')) {
    throw new Error('無法讀取試算表內容：檔案似乎未開啟「知道連結的使用者可檢視」。');
  }

  const rows = parseCsv(csvText);

  // 偵測標題列（「第1週」..「第5週」欄位索引）
  let headerRowIdx = -1;
  const weekColMap = {};
  let nameColIdx = 1;

  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cols = rows[r];
    const foundWeeks = {};
    for (let c = 0; c < cols.length; c++) {
      const cell = toHalfWidthDigits(cols[c]).replace(/\s+/g, '').toUpperCase();
      const wm = cell.match(/^(?:第([1-5])[週周]|W([1-5]))$/);
      if (wm) foundWeeks[Number(wm[1] || wm[2])] = c;
    }
    if (Object.keys(foundWeeks).length >= 3) {
      headerRowIdx = r;
      Object.assign(weekColMap, foundWeeks);
      // 團契名稱欄為「第1週」左邊最近一欄
      const firstWeekCol = Math.min(...Object.values(foundWeeks));
      nameColIdx = Math.max(0, firstWeekCol - 1);
      // 若僅偵測到部分週次，依序補齊第 1–5 週欄位
      for (let w = 1; w <= 5; w++) {
        if (weekColMap[w] === undefined && weekColMap[1] !== undefined) {
          weekColMap[w] = weekColMap[1] + (w - 1);
        }
      }
      break;
    }
  }

  // 若 gviz 隱藏標題列（fallback）：掃描已知團契名稱出現的欄位
  const fellowshipByName = new Map(
    fellowships.map((f) => [normalizeFellowshipName(f.name), f])
  );

  if (headerRowIdx === -1) {
    for (let r = 0; r < Math.min(rows.length, 20); r++) {
      for (let c = 0; c < Math.min(rows[r].length, 5); c++) {
        if (fellowshipByName.has(normalizeFellowshipName(rows[r][c]))) {
          headerRowIdx = r - 1;
          nameColIdx = c;
          for (let w = 1; w <= 5; w++) weekColMap[w] = c + w;
          break;
        }
      }
      if (headerRowIdx !== -1) break;
    }
  }

  if (headerRowIdx === -1) {
    throw new Error('無法識別此工作表的「團契／第1週–第5週」欄位結構，請確認工作表格式正確。');
  }

  // 若未傳入 year/month，嘗試從工作表上方標題文字偵測
  let resolvedYear = Number(year) || null;
  let resolvedMonth = Number(month) || null;
  if (!resolvedYear || !resolvedMonth) {
    for (let r = 0; r <= Math.max(0, headerRowIdx); r++) {
      const joined = rows[r].join(' ');
      const ym = parseTabYearMonth(joined);
      if (ym) {
        resolvedYear = ym.year;
        resolvedMonth = ym.month;
        break;
      }
    }
  }

  if (!resolvedYear || !resolvedMonth) {
    throw new Error('無法判定工作表的年份與月份');
  }

  const parsedMap = new Map();
  const unmatchedNames = [];

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const cols = rows[r];
    const rawName = normalizeFellowshipName(cols[nameColIdx]);
    if (!rawName) continue;

    const fellowship = fellowshipByName.get(rawName);
    if (!fellowship) {
      // 忽略純註釋或合計列，但記錄看起來像團契名稱的項目
      if (rawName.endsWith('團') || rawName.endsWith('組')) {
        unmatchedNames.push(rawName);
      }
      continue;
    }

    for (let w = 1; w <= 5; w++) {
      const colIdx = weekColMap[w];
      if (colIdx === undefined || colIdx >= cols.length) continue;
      const parsed = parseSheetCell(cols[colIdx]);
      if (!parsed) continue;
      // 依 (fellowshipId, week) 去重，避免工作表重複列導致重複寫入或鍵值衝突
      parsedMap.set(`${fellowship.id}-${w}`, {
        fellowshipId: fellowship.id,
        fellowshipName: fellowship.name,
        zone: fellowship.zone,
        year: resolvedYear,
        month: resolvedMonth,
        week: w,
        count: parsed.count,
        status: parsed.status,
        note: parsed.note,
      });
    }
  }

  return {
    sheetId,
    usedMethod,
    year: resolvedYear,
    month: resolvedMonth,
    parsedRecords: Array.from(parsedMap.values()),
    unmatchedNames,
  };
}

export function formatRecordValue(rec) {
  if (!rec) return '未報數';
  if (rec.status === 'normal' && rec.count !== null && rec.count !== undefined) {
    return `${rec.count} 人`;
  }
  return rec.note || '休團';
}

export function computeSyncDiff(parsedRecords, existingMap) {
  const toInsert = [];
  const conflicts = [];
  const unchanged = [];

  for (const incoming of parsedRecords) {
    const key = `${incoming.fellowshipId}-${incoming.week}`;
    const existing = existingMap.get(key);

    if (!existing) {
      toInsert.push({
        ...incoming,
        displayIncoming: formatRecordValue(incoming),
      });
      continue;
    }

    const sameStatus = existing.status === incoming.status;
    const sameCount = (existing.count ?? null) === (incoming.count ?? null);
    const sameNote =
      incoming.status === 'normal'
        ? true
        : String(existing.note || '').trim() === String(incoming.note || '').trim();

    if (sameStatus && sameCount && sameNote) {
      unchanged.push(incoming);
    } else {
      conflicts.push({
        ...incoming,
        existingCount: existing.count ?? null,
        existingStatus: existing.status,
        existingNote: existing.note || '',
        displayExisting: formatRecordValue(existing),
        displayIncoming: formatRecordValue(incoming),
      });
    }
  }

  return {
    toInsert,
    conflicts,
    unchanged,
    summary: {
      totalParsed: parsedRecords.length,
      insertCount: toInsert.length,
      conflictCount: conflicts.length,
      unchangedCount: unchanged.length,
    },
  };
}
