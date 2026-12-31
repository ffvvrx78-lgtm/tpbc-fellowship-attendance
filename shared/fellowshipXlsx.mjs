// 原生 Excel (.xlsx)「團契」格式產生器 ＋ 單月主檔精準貼上區塊 (TSV)
// 零外部依賴純 ESM，同時支援 Cloudflare Workers、Node.js 與瀏覽器端 (localEngine)

const ZONES_ORDER = ['樂齡', '婦女', '成青', '少年'];
const MONTH_CN = [
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月',
];

const UTF8_ENCODER = new TextEncoder();

// ==================== 欄位索引與 XML 工具 ====================

/**
 * 1-indexed 欄位編號轉 Excel 欄名（1 -> A, 26 -> Z, 27 -> AA, 76 -> BX）
 */
export function colIndexToLetter(col) {
  let n = col;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * 取得指定月份在全年主檔「團契」頁中 W1–W5 的左上角貼上儲存格（例如 1月->C4, 12月->BQ4）
 */
export function getMonthPasteStartCell(month) {
  const m = Math.max(1, Math.min(12, Number(month) || 1));
  const baseCol = 3 + (m - 1) * 6;
  return `${colIndexToLetter(baseCol)}4`;
}

function sanitizeXmlText(val) {
  return String(val ?? '')
    // 移除 XML 1.0 不合法控制字元
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeTsvCell(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  let text = String(val).replace(/[\t\r\n]+/g, ' ').trim();
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return text;
}

function formatNumVal(num) {
  if (num === null || num === undefined || !Number.isFinite(num)) return '';
  // 保留足夠精度避免浮點尾數雜訊
  return String(Math.round(num * 1e6) / 1e6);
}

// ==================== 純 JS Store-Mode ZIP 打包器（符合 OOXML 規範） ====================

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()) {
  // 以香港時間 (+8) 寫入 DOS 檔頭時間
  const hk = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const year = Math.max(1980, hk.getUTCFullYear());
  const month = hk.getUTCMonth() + 1;
  const day = hk.getUTCDate();
  const hours = hk.getUTCHours();
  const mins = hk.getUTCMinutes();
  const secs = Math.floor(hk.getUTCSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function buildZip(files) {
  const { dosTime, dosDate } = getDosDateTime();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = UTF8_ENCODER.encode(file.name);
    const dataBytes =
      file.data instanceof Uint8Array ? file.data : UTF8_ENCODER.encode(String(file.data));
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true); // signature
    lhv.setUint16(4, 20, true); // version needed: 2.0
    lhv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lhv.setUint16(8, 0, true); // method: 0 (store)
    lhv.setUint16(10, dosTime, true);
    lhv.setUint16(12, dosDate, true);
    lhv.setUint32(14, crc, true);
    lhv.setUint32(18, size, true);
    lhv.setUint32(22, size, true);
    lhv.setUint16(26, nameBytes.length, true);
    lhv.setUint16(28, 0, true); // extra length
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    // Central Directory File Header (46 bytes + filename)
    const ch = new Uint8Array(46 + nameBytes.length);
    const chv = new DataView(ch.buffer);
    chv.setUint32(0, 0x02014b50, true); // signature
    chv.setUint16(4, 20, true); // version made by
    chv.setUint16(6, 20, true); // version needed
    chv.setUint16(8, 0x0800, true); // UTF-8 flag
    chv.setUint16(10, 0, true); // method: store
    chv.setUint16(12, dosTime, true);
    chv.setUint16(14, dosDate, true);
    chv.setUint32(16, crc, true);
    chv.setUint32(20, size, true);
    chv.setUint32(24, size, true);
    chv.setUint16(28, nameBytes.length, true);
    chv.setUint16(30, 0, true); // extra length
    chv.setUint16(32, 0, true); // comment length
    chv.setUint16(34, 0, true); // disk start
    chv.setUint16(36, 0, true); // internal attrs
    chv.setUint32(38, 0, true); // external attrs
    chv.setUint32(42, offset, true); // local header offset
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdv = new DataView(eocd.buffer);
  eocdv.setUint32(0, 0x06054b50, true);
  eocdv.setUint16(4, 0, true);
  eocdv.setUint16(6, 0, true);
  eocdv.setUint16(8, files.length, true);
  eocdv.setUint16(10, files.length, true);
  eocdv.setUint32(12, centralSize, true);
  eocdv.setUint32(16, offset, true);
  eocdv.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of localParts) {
    out.set(p, cursor);
    cursor += p.length;
  }
  for (const p of centralParts) {
    out.set(p, cursor);
    cursor += p.length;
  }
  out.set(eocd, cursor);
  return out;
}

// ==================== 團契資料正規化與分組 ====================

function normalizeFellowships(fellowships) {
  return (fellowships || [])
    .map((f) => ({
      id: Number(f.id),
      name: String(f.name || '').trim(),
      zone: String(f.zone || '').trim() === '長者' ? '樂齡' : String(f.zone || '').trim(),
      sortOrder: Number(f.sortOrder ?? f.sort_order ?? 999),
      isActive: Boolean(f.isActive ?? f.is_active ?? true),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

function buildRecordLookup(records) {
  const map = new Map();
  for (const r of records || []) {
    const fid = Number(r.fellowship_id ?? r.fellowshipId);
    const m = Number(r.month);
    const w = Number(r.week);
    if (!fid || !m || !w) continue;
    map.set(`${fid}-${m}-${w}`, {
      count: r.count === null || r.count === undefined ? null : Number(r.count),
      status: String(r.status || 'normal'),
      note: String(r.note || '').trim(),
    });
  }
  return map;
}

/**
 * 篩選要輸出的團契：
 * - 預設包含全部現行運作團契（31 團，與 2026+ 教會主檔「團契」頁第 4–40 列 100% 對齊）
 * - 若匯出歷史年份（例如 2024）且有已歸檔團契（如約拿單團）在該範圍內有紀錄，亦自動納入，避免漏失歷史數據
 */
function selectFellowshipsForScope(normalizedFellowships, recMap, months, activeOnly = false) {
  const hasRecordInScope = new Set();
  if (!activeOnly) {
    for (const f of normalizedFellowships) {
      if (f.isActive) continue;
      outer: for (const m of months) {
        for (let w = 1; w <= 5; w++) {
          if (recMap.has(`${f.id}-${m}-${w}`)) {
            hasRecordInScope.add(f.id);
            break outer;
          }
        }
      }
    }
  }
  return normalizedFellowships.filter((f) => f.isActive || hasRecordInScope.has(f.id));
}

function groupByZone(fellowships) {
  const groups = [];
  for (const zone of ZONES_ORDER) {
    const items = fellowships.filter((f) => f.zone === zone);
    groups.push({ zone, items });
  }
  // 防呆：若有額外自訂牧區名稱也一併保留
  const known = new Set(ZONES_ORDER);
  const extraZones = [...new Set(fellowships.map((f) => f.zone).filter((z) => z && !known.has(z)))];
  for (const z of extraZones) {
    groups.push({ zone: z, items: fellowships.filter((f) => f.zone === z) });
  }
  return groups;
}

// ==================== OOXML 樣式定義（忠實還原教會「團契」分頁排版） ====================

// 樣式索引表 (cellXfs index):
// 0: 預設（無框、置中、正黑體 10pt）
// 1: 標題藍字粗體無框靠左 (A2: 2026年團契，加細框版本為 13)
// 2: 第 1 列月份合併標題（細框、淡青底、粗體置中）
// 3: 第 2 列週次／月份平均欄標題（細框、淡青底、粗體置中）
// 4: 第 2 列 AVERAGE(1-12月) 標題（細框、淡琥珀底、粗體置中換行）
// 5: 牧區紅字粗斜體（樂齡、婦女、成青、少年，靠左無框）
// 6: 團契名稱與 B 欄（細框、正黑體 10pt 置中）
// 7: 週次數字格（細框、整數格式 0、置中）
// 8: 週次文字狀態格（細框、暖褐色 9pt、置中，如 休團／紅雨）
// 9: 團契月均公式格（細框、淡米黃底、0.00、粗體置中）
// 10: 團契全年平均公式格 BW（細框、淡琥珀底、整數 0、粗體置中）
// 11: 牧區合共標籤格 B 欄（灰字、淡灰底、上下細框、靠右）
// 12: 牧區合共數值格（淡灰底、上下細框、0.00 隱藏零值、粗體置中）
// 13: A2 年度標題（細框、淡青底、藍字粗體 11pt、置中）
// 14: Row 43 MONTHLY TOTAL / (31團) 總人數 標籤（淡藍底、上細下雙框、藍字粗體 11pt）
// 15: Row 43 全教會月總人數公式格（淡藍底、上細下雙框、藍字粗體 10pt、0.00 隱藏零值）
// 16: Row 44 備註紅字粗體靠左（無框）
// 17: 牧區合共空白過渡格（淡灰底、上下細框）
// 18: 牧區全年合計 BX（淡灰底、上下細框、0.00 隱藏零值、粗體置中）

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="0.00"/>
    <numFmt numFmtId="165" formatCode="0.00;-0.00;&quot;&quot;"/>
    <numFmt numFmtId="166" formatCode="0;-0;&quot;&quot;"/>
  </numFmts>
  <fonts count="9">
    <font><sz val="10"/><color rgb="FF000000"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF0000FF"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Microsoft JhengHei"/></font>
    <font><b/><i/><sz val="11"/><color rgb="FFFF0000"/><name val="Microsoft JhengHei"/></font>
    <font><sz val="10"/><color rgb="FF666666"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="10"/><color rgb="FF1E2B2A"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="10"/><color rgb="FF0000FF"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="10"/><color rgb="FFFF0000"/><name val="Microsoft JhengHei"/></font>
    <font><sz val="9"/><color rgb="FF8A5300"/><name val="Microsoft JhengHei"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFBE6"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F4F0"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F0FE"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF6F5F0"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF555555"/></left>
      <right style="thin"><color rgb="FF555555"/></right>
      <top style="thin"><color rgb="FF555555"/></top>
      <bottom style="thin"><color rgb="FF555555"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF888888"/></left>
      <right style="thin"><color rgb="FF888888"/></right>
      <top style="thin"><color rgb="FF1F4E79"/></top>
      <bottom style="double"><color rgb="FF1F4E79"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/>
      <top style="thin"><color rgb="FFBBBBBB"/></top>
      <bottom style="thin"><color rgb="FFBBBBBB"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="19">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" shrinkToFit="1"/></xf>
    <xf numFmtId="164" fontId="2" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="2" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="6" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="6" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="5" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="6" fillId="5" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="3" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="6" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;

// ==================== 儲存格 XML 建構輔助 ====================

function cellInlineStr(ref, text, styleId) {
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t>${sanitizeXmlText(text)}</t></is></c>`;
}

function cellBlank(ref, styleId) {
  return `<c r="${ref}" s="${styleId}"/>`;
}

function cellNumber(ref, num, styleId) {
  return `<c r="${ref}" s="${styleId}"><v>${formatNumVal(num)}</v></c>`;
}

function cellFormula(ref, formula, cachedValue, styleId) {
  const fXml = `<f>${sanitizeXmlText(formula)}</f>`;
  if (cachedValue === null || cachedValue === undefined || cachedValue === '') {
    return `<c r="${ref}" s="${styleId}" t="str">${fXml}<v></v></c>`;
  }
  return `<c r="${ref}" s="${styleId}">${fXml}<v>${formatNumVal(cachedValue)}</v></c>`;
}

// ==================== 核心 API 1：建立原生「團契」格式 Excel (.xlsx) ====================

/**
 * 產生符合大埔浸信會「團契」分頁排版、樣式與即時公式的原生 .xlsx 二進位檔
 *
 * @param {object} params
 * @param {number} params.year 年份（例如 2026）
 * @param {number|null} [params.month=null] 若為 null 則輸出全年 1–12 月（A–BX）；若為 1..12 則輸出單月對齊版（A–H）
 * @param {Array} params.fellowships 團契清單
 * @param {Array} params.records 該年度（或該月）出席紀錄
 * @returns {Uint8Array} 標準 .xlsx 檔案位元組
 */
export function buildFellowshipWorkbookXlsx({ year, month = null, fellowships, records }) {
  const y = Number(year);
  const singleMonth = month !== null && month !== undefined && month !== '' ? Number(month) : null;
  const isSingleMonth = singleMonth !== null && singleMonth >= 1 && singleMonth <= 12;
  const months = isSingleMonth ? [singleMonth] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  const normalized = normalizeFellowships(fellowships);
  const recMap = buildRecordLookup(records);
  const scopedFellowships = selectFellowshipsForScope(normalized, recMap, months, false);
  const zoneGroups = groupByZone(scopedFellowships);

  const lastMonthCol = 2 + months.length * 6; // 全年: 74 (BV), 單月: 8 (H)
  const yearAvgCol = isSingleMonth ? null : lastMonthCol + 1; // 75 (BW)
  const zoneYearSumCol = isSingleMonth ? null : lastMonthCol + 2; // 76 (BX)
  const maxCol = isSingleMonth ? lastMonthCol : zoneYearSumCol;

  const avgColLetters = months.map((_, idx) => colIndexToLetter(3 + idx * 6 + 5));
  const rowsXml = [];
  const merges = [];

  // ---------- 第 1 列：月份合併標題 ----------
  {
    const cells = [];
    months.forEach((m, idx) => {
      const startCol = 3 + idx * 6;
      const endCol = startCol + 4;
      const startLetter = colIndexToLetter(startCol);
      const endLetter = colIndexToLetter(endCol);
      cells.push(cellInlineStr(`${startLetter}1`, MONTH_CN[m - 1], 2));
      for (let c = startCol + 1; c <= endCol; c++) {
        cells.push(cellBlank(`${colIndexToLetter(c)}1`, 2));
      }
      merges.push(`${startLetter}1:${endLetter}1`);
    });
    rowsXml.push(`<row r="1" ht="22" customHeight="1">${cells.join('')}</row>`);
  }

  // ---------- 第 2 列：{year}年團契 ＋ 週次 1..5 ＋ 月份平均欄標題 ＋ AVERAGE(1-12月) ----------
  {
    const cells = [];
    const titleLabel = isSingleMonth ? `${y}年${singleMonth}月團契` : `${y}年團契`;
    cells.push(cellInlineStr('A2', titleLabel, 13));
    cells.push(cellBlank('B2', 3));

    months.forEach((m, idx) => {
      const startCol = 3 + idx * 6;
      for (let w = 1; w <= 5; w++) {
        cells.push(cellNumber(`${colIndexToLetter(startCol + w - 1)}2`, w, 3));
      }
      cells.push(cellInlineStr(`${colIndexToLetter(startCol + 5)}2`, `${m}月`, 3));
    });

    if (!isSingleMonth) {
      cells.push(cellInlineStr(`${colIndexToLetter(yearAvgCol)}2`, 'AVERAGE(1-12月)', 4));
    }
    rowsXml.push(`<row r="2" ht="24" customHeight="1">${cells.join('')}</row>`);
  }

  // ---------- 第 3 列起：各牧區（牧區紅字標題 -> 團契資料列 -> 牧區合共列） ----------
  let rowNum = 3;
  const zoneSubtotalRows = [];
  const zoneMonthlyTotals = []; // 每個牧區的各月總人數（供計算 Row 43 快取）
  let totalFellowshipCount = 0;

  for (const { zone, items } of zoneGroups) {
    if (items.length === 0) continue;

    // 牧區標題列（紅字粗斜體）
    rowsXml.push(
      `<row r="${rowNum}" ht="20" customHeight="1">${cellInlineStr(`A${rowNum}`, zone, 5)}</row>`
    );
    rowNum += 1;

    const firstDataRow = rowNum;
    const perMonthSums = months.map(() => 0);

    for (const f of items) {
      totalFellowshipCount += 1;
      const cells = [];
      cells.push(cellInlineStr(`A${rowNum}`, f.name, 6));
      cells.push(cellBlank(`B${rowNum}`, 6)); // 保留 B 欄對齊教會主檔（不列負責同工姓名）

      const fellowshipMonthAvgs = [];

      months.forEach((m, idx) => {
        const startCol = 3 + idx * 6;
        const w1Letter = colIndexToLetter(startCol);
        const w5Letter = colIndexToLetter(startCol + 4);
        const avgLetter = colIndexToLetter(startCol + 5);

        const nums = [];
        for (let w = 1; w <= 5; w++) {
          const ref = `${colIndexToLetter(startCol + w - 1)}${rowNum}`;
          const rec = recMap.get(`${f.id}-${m}-${w}`);
          if (!rec) {
            cells.push(cellBlank(ref, 7));
          } else if (rec.status === 'normal' && rec.count !== null && Number.isFinite(rec.count)) {
            cells.push(cellNumber(ref, rec.count, 7));
            nums.push(rec.count);
          } else {
            const label = rec.note || (rec.status === 'suspended' ? '休團' : '特別聚會');
            cells.push(cellInlineStr(ref, label, 8));
          }
        }

        const mAvg = nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
        if (mAvg !== null) {
          fellowshipMonthAvgs.push(mAvg);
          perMonthSums[idx] += mAvg;
        }
        cells.push(
          cellFormula(
            `${avgLetter}${rowNum}`,
            `IFERROR(AVERAGE(${w1Letter}${rowNum}:${w5Letter}${rowNum}),"")`,
            mAvg,
            9
          )
        );
      });

      if (!isSingleMonth) {
        const avgRefs = avgColLetters.map((colL) => `${colL}${rowNum}`).join(',');
        const yearlyAvg =
          fellowshipMonthAvgs.length > 0
            ? fellowshipMonthAvgs.reduce((a, b) => a + b, 0) / fellowshipMonthAvgs.length
            : null;
        cells.push(
          cellFormula(
            `${colIndexToLetter(yearAvgCol)}${rowNum}`,
            `IFERROR(AVERAGE(${avgRefs}),"")`,
            yearlyAvg,
            10
          )
        );
      }

      rowsXml.push(`<row r="${rowNum}" ht="19" customHeight="1">${cells.join('')}</row>`);
      rowNum += 1;
    }

    const lastDataRow = rowNum - 1;

    // 牧區合共列
    const subCells = [];
    subCells.push(cellBlank(`A${rowNum}`, 17));
    subCells.push(cellInlineStr(`B${rowNum}`, `${zone}團合共人數`, 11));

    months.forEach((_, idx) => {
      const startCol = 3 + idx * 6;
      for (let w = 0; w < 5; w++) {
        subCells.push(cellBlank(`${colIndexToLetter(startCol + w)}${rowNum}`, 17));
      }
      const avgLetter = colIndexToLetter(startCol + 5);
      subCells.push(
        cellFormula(
          `${avgLetter}${rowNum}`,
          `SUM(${avgLetter}${firstDataRow}:${avgLetter}${lastDataRow})`,
          perMonthSums[idx],
          12
        )
      );
    });

    if (!isSingleMonth) {
      const firstAvgL = avgColLetters[0];
      const lastAvgL = avgColLetters[avgColLetters.length - 1];
      const nonZeroMonths = perMonthSums.filter((v) => v > 0);
      const zoneYearAvg =
        nonZeroMonths.length > 0
          ? nonZeroMonths.reduce((a, b) => a + b, 0) / nonZeroMonths.length
          : null;
      const zoneYearSum = perMonthSums.reduce((a, b) => a + b, 0);

      subCells.push(
        cellFormula(
          `${colIndexToLetter(yearAvgCol)}${rowNum}`,
          `IFERROR(AVERAGEIF(${firstAvgL}${rowNum}:${lastAvgL}${rowNum},">0"),"")`,
          zoneYearAvg,
          12
        )
      );
      subCells.push(
        cellFormula(
          `${colIndexToLetter(zoneYearSumCol)}${rowNum}`,
          `SUM(${firstAvgL}${rowNum}:${lastAvgL}${rowNum})`,
          zoneYearSum,
          18
        )
      );
    }

    rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${subCells.join('')}</row>`);
    zoneSubtotalRows.push(rowNum);
    zoneMonthlyTotals.push(perMonthSums);
    rowNum += 1;
  }

  // ---------- 空白分隔列（對應原檔第 42 列） ----------
  rowsXml.push(`<row r="${rowNum}" ht="14" customHeight="1"/>`);
  rowNum += 1;

  // ---------- 全教會 MONTHLY TOTAL 列（對應原檔第 43 列） ----------
  {
    const cells = [];
    cells.push(cellInlineStr(`A${rowNum}`, 'MONTHLY TOTAL', 14));
    cells.push(cellInlineStr(`B${rowNum}`, `(${totalFellowshipCount}團) 總人數`, 14));

    const grandMonthly = months.map(() => 0);

    months.forEach((_, idx) => {
      const startCol = 3 + idx * 6;
      for (let w = 0; w < 5; w++) {
        cells.push(cellBlank(`${colIndexToLetter(startCol + w)}${rowNum}`, 15));
      }
      const avgLetter = colIndexToLetter(startCol + 5);
      const sumExpr =
        zoneSubtotalRows.length > 0
          ? zoneSubtotalRows.map((r) => `${avgLetter}${r}`).join('+')
          : '0';
      const val = zoneMonthlyTotals.reduce((acc, arr) => acc + (arr[idx] || 0), 0);
      grandMonthly[idx] = val;
      cells.push(cellFormula(`${avgLetter}${rowNum}`, sumExpr, val, 15));
    });

    if (!isSingleMonth) {
      const firstAvgL = avgColLetters[0];
      const lastAvgL = avgColLetters[avgColLetters.length - 1];
      const activeTotals = grandMonthly.filter((v) => v > 0);
      const grandYearAvg =
        activeTotals.length > 0
          ? activeTotals.reduce((a, b) => a + b, 0) / activeTotals.length
          : null;
      const formula = `IFERROR(AVERAGEIF(${firstAvgL}${rowNum}:${lastAvgL}${rowNum},">0"),"")`;
      cells.push(cellFormula(`${colIndexToLetter(yearAvgCol)}${rowNum}`, formula, grandYearAvg, 15));
      cells.push(
        cellFormula(`${colIndexToLetter(zoneYearSumCol)}${rowNum}`, formula, grandYearAvg, 15)
      );
    }

    rowsXml.push(`<row r="${rowNum}" ht="24" customHeight="1">${cells.join('')}</row>`);
    rowNum += 1;
  }

  // ---------- 底部備註列（對應原檔第 44 列） ----------
  {
    const noteEndLetter = colIndexToLetter(lastMonthCol);
    const cells = [
      cellInlineStr(`A${rowNum}`, '註：', 16),
      cellInlineStr(`B${rowNum}`, '１）如沒有數字，請向負責教牧查詢。', 16),
    ];
    merges.push(`B${rowNum}:${noteEndLetter}${rowNum}`);
    rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${cells.join('')}</row>`);
  }

  // ---------- 欄寬設定 ----------
  const colsXml = [
    '<col min="1" max="1" width="20" customWidth="1"/>',
    '<col min="2" max="2" width="19" customWidth="1"/>',
  ];
  months.forEach((_, idx) => {
    const startCol = 3 + idx * 6;
    colsXml.push(`<col min="${startCol}" max="${startCol + 4}" width="6.5" customWidth="1"/>`);
    colsXml.push(`<col min="${startCol + 5}" max="${startCol + 5}" width="8.5" customWidth="1"/>`);
  });
  if (!isSingleMonth) {
    colsXml.push(`<col min="${yearAvgCol}" max="${yearAvgCol}" width="18" customWidth="1"/>`);
    colsXml.push(`<col min="${zoneYearSumCol}" max="${zoneYearSumCol}" width="11" customWidth="1"/>`);
  }

  const dimensionRef = `A1:${colIndexToLetter(maxCol)}${rowNum}`;
  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges
        .map((m) => `<mergeCell ref="${m}"/>`)
        .join('')}</mergeCells>`
    : '';

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="${dimensionRef}"/>
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane xSplit="2" ySplit="3" topLeftCell="C4" activePane="bottomRight" state="frozen"/>
      <selection pane="bottomRight" activeCell="C4" sqref="C4"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="19"/>
  <cols>${colsXml.join('')}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  ${mergeXml}
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="1"/>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews>
    <workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/>
  </bookViews>
  <sheets>
    <sheet name="團契" sheetId="1" r:id="rId1"/>
  </sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
  ]);
}

// ==================== 核心 API 2：單月主檔精準貼上區塊 (TSV) ====================

/**
 * 產生對應教會主檔「團契」分頁第 4–40 列 × 第 1–5 週 (W1–W5) 的 37×5 TSV 區塊：
 * - 自動於牧區合共列（第 11、17、37 列）與牧區標題列（第 12、18、38 列）留空
 * - 管理員只需在主檔「團契」分頁點選該月起點格（例如 12月→BQ4）按 Ctrl+V，
 *   即可一次過精準填好全部 31 團 5 週數據，完全保留原檔所有公式與其餘 11 個分頁！
 */
export function buildSingleMonthPasteTsv({ year, month, fellowships, records }) {
  const y = Number(year);
  const m = Math.max(1, Math.min(12, Number(month) || 1));
  const normalized = normalizeFellowships(fellowships);
  const recMap = buildRecordLookup(records);
  // 單月貼上主檔必須嚴格以現行運作 31 團對齊第 4–40 列
  const activeFellowships = selectFellowshipsForScope(normalized, recMap, [m], true);
  const zoneGroups = groupByZone(activeFellowships).filter((g) => g.items.length > 0);

  const lines = [];
  let filledCells = 0;
  let reportedFellowships = 0;
  const emptyWeekLine = '\t\t\t\t';

  zoneGroups.forEach((group, gIdx) => {
    // 除第一個牧區（樂齡，第 3 列）外，每個後續牧區前面有 2 列非數據列：上一區合共列 ＋ 本區紅字標題列
    if (gIdx > 0) {
      lines.push(emptyWeekLine); // 上一區合共列（如第 11、17、37 列）
      lines.push(emptyWeekLine); // 本區標題列（如第 12、18、38 列）
    }

    for (const f of group.items) {
      const cells = [];
      let hasAny = false;
      for (let w = 1; w <= 5; w++) {
        const rec = recMap.get(`${f.id}-${m}-${w}`);
        if (!rec) {
          cells.push('');
        } else if (rec.status === 'normal' && rec.count !== null && Number.isFinite(rec.count)) {
          cells.push(String(rec.count));
          filledCells += 1;
          hasAny = true;
        } else {
          const label = rec.note || (rec.status === 'suspended' ? '休團' : '特別聚會');
          cells.push(sanitizeTsvCell(label));
          filledCells += 1;
          hasAny = true;
        }
      }
      if (hasAny) reportedFellowships += 1;
      lines.push(cells.join('\t'));
    }
  });

  const startCell = getMonthPasteStartCell(m);
  const endRow = 4 + lines.length - 1;
  const startColNum = 3 + (m - 1) * 6;
  const endCell = `${colIndexToLetter(startColNum + 4)}${endRow}`;

  return {
    year: y,
    month: m,
    monthLabel: MONTH_CN[m - 1],
    startCell,
    endCell,
    rowCount: lines.length,
    fellowshipCount: activeFellowships.length,
    reportedFellowships,
    filledCells,
    tsv: lines.join('\r\n'),
  };
}
