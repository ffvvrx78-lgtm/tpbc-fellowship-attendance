// 祈禱會原生 Excel (.xlsx) 雙分頁產生器 + CSV 匯出 + 線上祈禱會 Google 試算表免 API Key 同步解析
// 零外部依賴純 ESM，同時支援 Cloudflare Workers、Node.js 與瀏覽器端 (localEngine)

import { PRAYER_SESSIONS, PRAYER_SESSION_MAP, getPrayerMonthWeeks } from './prayerCalendar.mjs';
import { escapeCsvCell } from './monthLock.mjs';
import { extractSpreadsheetId, parseCsv, parseSheetCell } from './sheetSync.mjs';

export const DEFAULT_PRAYER_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1SRSY6Sc60ztSHZyfb6Nz37sZcsY9h2bOsDqXfFb1tkc/edit?usp=drivesdk';
export const PRAYER_SHEET_URL_SETTINGS_KEY = 'google_prayer_sheet_sync_url';

const UTF8_ENCODER = new TextEncoder();

// ==================== XML 與 Store-Mode ZIP 工具 ====================

function sanitizeXmlText(val) {
  return String(val ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(col) {
  let n = col;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function fmtNum(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return String(Math.round(val * 1e6) / 1e6);
}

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
  const hk = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const year = Math.max(1980, hk.getUTCFullYear());
  const month = hk.getUTCMonth() + 1;
  const day = hk.getUTCDate();
  const hours = hk.getUTCHours();
  const mins = hk.getUTCMinutes();
  const secs = Math.floor(hk.getUTCSeconds() / 2);
  return {
    dosTime: ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f),
    dosDate: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f),
  };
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

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, dataBytes);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    centralParts.push(central);
    offset += local.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

// ==================== OOXML 樣式與儲存格輔助 ====================
// Style IDs:
// 0: 預設
// 1: 標題大字（深綠底白字）
// 2: 月份週次表頭（淺灰綠底粗體置中）
// 3: 一般文字置中（含框線）
// 4: 整數人數置中（含框線）
// 5: 浮點平均置中 0.0（淡金底粗體）
// 6: Weekly Total 列標題（淡藍綠底粗體）
// 7: Weekly Total 數值（淡藍綠底粗體置中）
// 8: 大祈禱會列標題（淡琥珀底粗體）
// 9: 大祈禱會人數（淡琥珀底粗體置中）
// 10: 暫停／特殊備註（淡紅灰斜體置中）
// 11: 月份標籤合併欄（粗體置中）

function buildStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="0.0"/>
  </numFmts>
  <fonts count="6">
    <font><sz val="11"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF1E2B2A"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF92400E"/><name val="Microsoft JhengHei"/></font>
    <font><i/><sz val="10"/><color rgb="FF9A3412"/><name val="Microsoft JhengHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF1F6E5C"/><name val="Microsoft JhengHei"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F6E5C"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F2EE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF4F1EA"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD5CFC2"/></left>
      <right style="thin"><color rgb="FFD5CFC2"/></right>
      <top style="thin"><color rgb="FFD5CFC2"/></top>
      <bottom style="thin"><color rgb="FFD5CFC2"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="14">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="2" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="5" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="3" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="5" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

function strCell(ref, text, style = 3) {
  return `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${sanitizeXmlText(text)}</t></is></c>`;
}

function numCell(ref, val, style = 4) {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return `<c r="${ref}" s="${style}"/>`;
  }
  return `<c r="${ref}" s="${style}"><v>${fmtNum(val)}</v></c>`;
}

function formulaCell(ref, formula, cachedNum, style = 5) {
  if (cachedNum !== null && cachedNum !== undefined && Number.isFinite(cachedNum)) {
    return `<c r="${ref}" s="${style}"><f>${sanitizeXmlText(formula)}</f><v>${fmtNum(cachedNum)}</v></c>`;
  }
  return `<c r="${ref}" t="str" s="${style}"><f>${sanitizeXmlText(formula)}</f><v></v></c>`;
}

/**
 * 產生雙分頁祈禱會 Excel（.xlsx）：
 *   分頁 1「祈禱會人數」：1–12月完整每週（週三起計）明細表 ＋ Live 公式
 *   分頁 2「祈禱會月均總表」：對應教會「祈禱會+少崇+兒崇」1–12月平均總覽表
 */
export function buildPrayerWorkbookXlsx({ year, records = [] }) {
  const y = Number(year);
  const recMap = new Map();
  for (const r of records) {
    const sKey = r.session_key || r.sessionKey;
    recMap.set(`${sKey}-${Number(r.month)}-${Number(r.week)}`, r);
  }

  // ===== Sheet 1: 祈禱會人數 =====
  const s1Rows = [];
  const s1Merges = [];
  // 記錄每個月各場次的平均格位，方便 Sheet 2 直接用公式參照
  const monthAvgRefs = {}; // `${m}-${sessionKey}` -> { ref, val }

  // Row 1: 標題
  s1Rows.push(
    `<row r="1" ht="28" customHeight="1">${strCell('A1', `大埔浸信會 ${y} 年祈禱會出席人數統計（每週週三起計）`, 1)}${['B','C','D','E','F','G','H'].map((c) => `<c r="${c}1" s="1"/>`).join('')}</row>`
  );
  s1Merges.push('A1:H1');

  let curRow = 3;
  for (let m = 1; m <= 12; m++) {
    const weeks = getPrayerMonthWeeks(y, m);
    // 標題列（Week 1 (d/m) .. Week 5）
    const hdrCells = [strCell(`A${curRow}`, `${m}月（${y}年）`, 2), `<c r="B${curRow}" s="2"/>`];
    s1Merges.push(`A${curRow}:B${curRow}`);
    for (let w = 1; w <= 5; w++) {
      const wInfo = weeks[w - 1];
      const label = wInfo ? wInfo.weekHeader : `Week ${w}`;
      hdrCells.push(strCell(`${colLetter(2 + w)}${curRow}`, label, 2));
    }
    hdrCells.push(strCell(`H${curRow}`, '本月平均', 2));
    s1Rows.push(`<row r="${curRow}" ht="22" customHeight="1">${hdrCells.join('')}</row>`);
    curRow += 1;

    // 每月大祈禱會列
    const bigRowNum = curRow;
    const bigCells = [strCell(`A${bigRowNum}`, '每月大祈禱會', 8), `<c r="B${bigRowNum}" s="8"/>`];
    s1Merges.push(`A${bigRowNum}:B${bigRowNum}`);
    const bigNums = [];
    for (let w = 1; w <= 5; w++) {
      const ref = `${colLetter(2 + w)}${bigRowNum}`;
      const rec = recMap.get(`monthly_big-${m}-${w}`);
      if (!rec) {
        bigCells.push(`<c r="${ref}" s="9"/>`);
      } else if (rec.status === 'normal' && rec.count !== null && rec.count !== undefined) {
        const n = Number(rec.count);
        bigNums.push(n);
        bigCells.push(numCell(ref, n, 9));
      } else {
        bigCells.push(strCell(ref, rec.note || '暫停', 10));
      }
    }
    const bigAvgVal = bigNums.length ? bigNums.reduce((a, b) => a + b, 0) / bigNums.length : null;
    bigCells.push(formulaCell(`H${bigRowNum}`, `IFERROR(AVERAGE(C${bigRowNum}:G${bigRowNum}),"")`, bigAvgVal, 5));
    monthAvgRefs[`${m}-monthly_big`] = { ref: `'祈禱會人數'!H${bigRowNum}`, val: bigAvgVal };
    s1Rows.push(`<row r="${bigRowNum}" ht="21" customHeight="1">${bigCells.join('')}</row>`);
    curRow += 1;

    // 週三、週四、週五、週六四列
    const regStartRow = curRow;
    const regSessions = PRAYER_SESSIONS.filter((s) => !s.isBig);
    const weekSums = [0, 0, 0, 0, 0];
    const weekHasCount = [false, false, false, false, false];
    for (let si = 0; si < regSessions.length; si++) {
      const s = regSessions[si];
      const rNum = curRow;
      const cells = [
        si === 0 ? strCell(`A${rNum}`, `${m}月`, 11) : `<c r="A${rNum}" s="11"/>`,
        strCell(`B${rNum}`, s.shortName, 3),
      ];
      const nums = [];
      for (let w = 1; w <= 5; w++) {
        const ref = `${colLetter(2 + w)}${rNum}`;
        const rec = recMap.get(`${s.key}-${m}-${w}`);
        if (!rec) {
          cells.push(`<c r="${ref}" s="4"/>`);
        } else if (rec.status === 'normal' && rec.count !== null && rec.count !== undefined) {
          const n = Number(rec.count);
          nums.push(n);
          weekSums[w - 1] += n;
          weekHasCount[w - 1] = true;
          cells.push(numCell(ref, n, 4));
        } else {
          cells.push(strCell(ref, rec.note || '暫停', 10));
        }
      }
      const avgVal = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      cells.push(formulaCell(`H${rNum}`, `IFERROR(AVERAGE(C${rNum}:G${rNum}),"")`, avgVal, 5));
      monthAvgRefs[`${m}-${s.key}`] = { ref: `'祈禱會人數'!H${rNum}`, val: avgVal };
      s1Rows.push(`<row r="${rNum}" ht="20" customHeight="1">${cells.join('')}</row>`);
      curRow += 1;
    }
    const regEndRow = curRow - 1;
    s1Merges.push(`A${regStartRow}:A${regEndRow}`);

    // Weekly Total 列（C–G 欄含大祈禱會與週間四場；H 欄為週間四場月均合計；無資料留空不填 0）
    const totRow = curRow;
    const totCells = [strCell(`A${totRow}`, 'Weekly Total（右欄:週間均和）', 6), `<c r="B${totRow}" s="6"/>`];
    s1Merges.push(`A${totRow}:B${totRow}`);
    for (let w = 1; w <= 5; w++) {
      const col = colLetter(2 + w);
      const bigRec = recMap.get(`monthly_big-${m}-${w}`);
      const hasBigNum = bigRec && bigRec.status === 'normal' && bigRec.count !== null && bigRec.count !== undefined;
      const bigN = hasBigNum ? Number(bigRec.count) : 0;
      const hasAnyNum = weekHasCount[w - 1] || hasBigNum;
      totCells.push(
        formulaCell(
          `${col}${totRow}`,
          `IF(COUNT(${col}${bigRowNum}:${col}${regEndRow})>0,SUM(${col}${bigRowNum}:${col}${regEndRow}),"")`,
          hasAnyNum ? weekSums[w - 1] + bigN : null,
          7
        )
      );
    }
    const regAvgVals = regSessions
      .map((s) => monthAvgRefs[`${m}-${s.key}`]?.val)
      .filter((v) => v !== null && v !== undefined);
    const regAvgTotal = regAvgVals.reduce((a, b) => a + b, 0);
    totCells.push(
      formulaCell(
        `H${totRow}`,
        `IF(COUNT(H${regStartRow}:H${regEndRow})>0,SUM(H${regStartRow}:H${regEndRow}),"")`,
        regAvgVals.length > 0 ? regAvgTotal : null,
        5
      )
    );
    s1Rows.push(`<row r="${totRow}" ht="21" customHeight="1">${totCells.join('')}</row>`);
    curRow += 2; // 留空一列分隔月份
  }

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <cols>
    <col min="1" max="1" width="18" customWidth="1"/>
    <col min="2" max="2" width="12" customWidth="1"/>
    <col min="3" max="7" width="15" customWidth="1"/>
    <col min="8" max="8" width="13" customWidth="1"/>
  </cols>
  <sheetData>${s1Rows.join('')}</sheetData>
  <mergeCells count="${s1Merges.length}">${s1Merges.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>
</worksheet>`;

  // ===== Sheet 2: 祈禱會月均總表 =====
  const s2Rows = [];
  const s2Merges = ['A1:H1'];
  s2Rows.push(
    `<row r="1" ht="28" customHeight="1">${strCell('A1', `大埔浸信會 ${y} 年祈禱會每月平均人數總表`, 1)}${['B','C','D','E','F','G','H'].map((c) => `<c r="${c}1" s="1"/>`).join('')}</row>`
  );
  const s2Headers = ['月份', '每月大祈禱會', '週三祈禱會', '週四祈禱會', '週五晚禱會', '週六祈禱會', '週間四場合計', '全月總平均'];
  s2Rows.push(
    `<row r="3" ht="24" customHeight="1">${s2Headers.map((h, i) => strCell(`${colLetter(i + 1)}3`, h, 2)).join('')}</row>`
  );

  const colVals = { monthly_big: [], wed: [], thu: [], fri: [], sat: [], regSum: [], allSum: [] };
  for (let m = 1; m <= 12; m++) {
    const rNum = 3 + m;
    const cells = [strCell(`A${rNum}`, `${m}月`, 11)];
    let regSum = 0;
    let hasReg = false;
    PRAYER_SESSIONS.forEach((s, idx) => {
      const col = colLetter(2 + idx);
      const info = monthAvgRefs[`${m}-${s.key}`];
      const v = info?.val ?? null;
      if (v !== null) {
        colVals[s.key].push(v);
        if (!s.isBig) {
          regSum += v;
          hasReg = true;
        }
      }
      cells.push(formulaCell(`${col}${rNum}`, `IF(${info.ref}="","",${info.ref})`, v, s.isBig ? 13 : 5));
    });
    const bigV = monthAvgRefs[`${m}-monthly_big`]?.val ?? null;
    const regOut = hasReg ? regSum : null;
    const allOut = hasReg || bigV !== null ? (regOut || 0) + (bigV || 0) : null;
    if (regOut !== null) colVals.regSum.push(regOut);
    if (allOut !== null) colVals.allSum.push(allOut);

    cells.push(formulaCell(`G${rNum}`, `IF(COUNT(C${rNum}:F${rNum})>0,SUM(C${rNum}:F${rNum}),"")`, regOut, 12));
    cells.push(formulaCell(`H${rNum}`, `IF(COUNT(B${rNum}:F${rNum})>0,SUM(B${rNum}:F${rNum}),"")`, allOut, 5));
    s2Rows.push(`<row r="${rNum}" ht="21" customHeight="1">${cells.join('')}</row>`);
  }

  // Row 16: 全年平均
  const avgKeys = ['monthly_big', 'wed', 'thu', 'fri', 'sat', 'regSum', 'allSum'];
  const yrCells = [strCell('A16', '全年平均', 6)];
  avgKeys.forEach((k, idx) => {
    const col = colLetter(2 + idx);
    const arr = colVals[k];
    const avg = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    yrCells.push(formulaCell(`${col}16`, `IFERROR(AVERAGE(${col}4:${col}15),"")`, avg, 5));
  });
  s2Rows.push(`<row r="16" ht="24" customHeight="1">${yrCells.join('')}</row>`);

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <cols>
    <col min="1" max="1" width="12" customWidth="1"/>
    <col min="2" max="8" width="15" customWidth="1"/>
  </cols>
  <sheetData>${s2Rows.join('')}</sheetData>
  <mergeCells count="1"><mergeCell ref="${s2Merges[0]}"/></mergeCells>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="祈禱會人數" sheetId="1" r:id="rId1"/>
    <sheet name="祈禱會月均總表" sheetId="2" r:id="rId2"/>
  </sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: buildStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2Xml },
  ]);
}

/**
 * 產生祈禱會年度 CSV 備份（UTF-8 BOM）
 */
export function buildPrayerCsv({ year, records = [] }) {
  const y = Number(year);
  const recMap = new Map();
  for (const r of records) {
    recMap.set(`${r.session_key || r.sessionKey}-${Number(r.month)}-${Number(r.week)}`, r);
  }

  const lines = [['年份', '月份', '聚會場次', '第1週', '第2週', '第3週', '第4週', '第5週', '本月平均'].map(escapeCsvCell).join(',')];
  for (let m = 1; m <= 12; m++) {
    const weeks = getPrayerMonthWeeks(y, m);
    const hasW5Data = PRAYER_SESSIONS.some((s) => recMap.has(`${s.key}-${m}-5`));
    lines.push(
      [
        y,
        `${m}月週三起計`,
        '週次日期',
        ...[0, 1, 2, 3, 4].map((i) =>
          weeks[i] ? weeks[i].weekHeader : i === 4 && hasW5Data ? 'Week 5 (舊制)' : ''
        ),
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    for (const s of PRAYER_SESSIONS) {
      const nums = [];
      const row = [y, `${m}月`, s.name];
      for (let w = 1; w <= 5; w++) {
        const rec = recMap.get(`${s.key}-${m}-${w}`);
        if (!rec) row.push('');
        else if (rec.status === 'normal' && rec.count !== null && rec.count !== undefined) {
          const n = Number(rec.count);
          nums.push(n);
          row.push(n);
        } else {
          row.push(rec.note || '暫停');
        }
      }
      row.push(nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : '');
      lines.push(row.map(escapeCsvCell).join(','));
    }
  }
  return '\uFEFF' + lines.join('\r\n');
}

// ==================== 線上祈禱會 Google 試算表免 API Key 同步解析 ====================

function toHalfWidthDigits(str) {
  return String(str || '').replace(/[０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0)
  );
}

export async function fetchPrayerSheetTabs(sheetUrlOrId) {
  const sheetId = extractSpreadsheetId(sheetUrlOrId);
  if (!sheetId) {
    throw new Error('祈禱會試算表連結格式無效，請貼上完整的 docs.google.com/spreadsheets/d/... 連結');
  }

  const htmlRes = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
    headers: { 'User-Agent': 'TPBC-Prayer-Sync/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!htmlRes.ok) {
    throw new Error(`無法讀取線上祈禱會試算表（HTTP ${htmlRes.status}），請確認已開啟檢視權限。`);
  }
  const html = await htmlRes.text();
  if (html.includes('accounts.google.com/ServiceLogin') || html.includes('Sign in - Google Accounts')) {
    throw new Error('該試算表目前為私人權限，請先設為「知道連結的使用者可檢視」。');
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
    const cleanName = toHalfWidthDigits(rawName).trim();
    const ym = cleanName.match(/^(20\d{2})(?:\s*年?|\s*祈禱會.*)$/);
    if (!ym) continue;
    tabs.push({ name: rawName.trim(), gid, year: Number(ym[1]) });
  }
  tabs.sort((a, b) => b.year - a.year);
  return { sheetId, tabs };
}

function matchPrayerSessionRow(colA, colB) {
  const a = String(colA || '').replace(/\s+/g, '');
  const b = String(colB || '').replace(/\s+/g, '');
  if (a.includes('大祈禱會') || b.includes('大祈禱會') || a.includes('主餐') || b.includes('主餐')) {
    return 'monthly_big';
  }
  if (b === '週三' || b.startsWith('週三') || a === '週三') return 'wed';
  if (b === '週四' || b.startsWith('週四') || a === '週四') return 'thu';
  if (b === '週五' || b.startsWith('週五') || a === '週五') return 'fri';
  if (b === '週六' || b.startsWith('週六') || a === '週六') return 'sat';
  return null;
}

function parseMonthYearLabel(text, fallbackYear) {
  const norm = toHalfWidthDigits(text).trim();
  if (!norm) return null;
  const m = norm.match(/^(\d{1,2})\s*月(?:\s*[（(]\s*(20\d{2})\s*年?\s*[)）])?/);
  if (!m) return null;
  const month = Number(m[1]);
  if (month < 1 || month > 12) return null;
  const blockYear = m[2] ? Number(m[2]) : Number(fallbackYear);
  return { month, blockYear };
}

function detectWeekColumnMap(row) {
  const map = {};
  for (let c = 0; c < row.length; c++) {
    const cell = toHalfWidthDigits(row[c]).trim();
    const wm = cell.match(/^Week\s*([1-5])(?:\b|\s|[（(])/i) || cell.match(/^第\s*([1-5])\s*週/);
    if (wm) {
      map[Number(wm[1])] = c;
    }
  }
  return Object.keys(map).length >= 3 ? map : null;
}

export async function fetchAndParsePrayerSheetYear({ sheetUrlOrId, gid = null, sheetName = null, year }) {
  const sheetId = extractSpreadsheetId(sheetUrlOrId);
  if (!sheetId) throw new Error('祈禱會試算表連結格式無效');

  let csvText = '';
  if (gid) {
    const res = await fetch(
      `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${encodeURIComponent(gid)}`,
      { headers: { 'User-Agent': 'TPBC-Prayer-Sync/1.0' }, signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) throw new Error(`無法匯出試算表分頁（HTTP ${res.status}）`);
    csvText = await res.text();
  } else {
    const targetSheet = sheetName || String(year);
    const res = await fetch(
      `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(targetSheet)}`,
      { headers: { 'User-Agent': 'TPBC-Prayer-Sync/1.0' }, signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) throw new Error(`無法讀取工作表「${targetSheet}」（HTTP ${res.status}）`);
    csvText = await res.text();
  }

  if (
    csvText.trimStart().startsWith('<!DOCTYPE') ||
    csvText.includes('accounts.google.com/ServiceLogin') ||
    csvText.includes('Sign in - Google Accounts')
  ) {
    throw new Error('該試算表目前為私人權限，請先設為「知道連結的使用者可檢視」。');
  }

  const targetYear = Number(year);
  const rows = parseCsv(csvText);
  const dedupMap = new Map();
  let currentMonth = null;
  let currentYear = targetYear;
  let weekColMap = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 };
  let pendingBigRow = null;

  const pushRowWeeks = (sessionKey, rowData, recYear, recMonth, colMap) => {
    if (!recMonth || recYear !== targetYear) return;
    for (let w = 1; w <= 5; w++) {
      const colIdx = colMap[w];
      if (colIdx === undefined) continue;
      const parsed = parseSheetCell(rowData[colIdx]);
      if (!parsed) continue;
      const key = `${sessionKey}-${recYear}-${recMonth}-${w}`;
      dedupMap.set(key, {
        sessionKey,
        sessionName: PRAYER_SESSION_MAP.get(sessionKey).name,
        year: recYear,
        month: recMonth,
        week: w,
        ...parsed,
      });
    }
  };

  for (const row of rows) {
    const c0 = String(row[0] || '').trim();
    const c1 = String(row[1] || '').trim();

    // 1. 偵測 Week 1..5 週次表頭列（動態對應欄位索引，防範中間插欄導致同工名誤讀）
    const detectedCols = detectWeekColumnMap(row);
    if (detectedCols) {
      if (pendingBigRow && currentMonth) {
        pushRowWeeks('monthly_big', pendingBigRow, currentYear, currentMonth, weekColMap);
      }
      pendingBigRow = null;
      weekColMap = detectedCols;
      // 若月份與 Week 1 標頭在同一列（例如本系統匯出格式），同時解析月份；否則歸零避免跨月誤寫
      const sameRowYm = parseMonthYearLabel(c0, targetYear) || parseMonthYearLabel(c1, targetYear);
      if (sameRowYm) {
        currentMonth = sameRowYm.month;
        currentYear = sameRowYm.blockYear;
      } else {
        currentMonth = null;
        currentYear = targetYear;
      }
      continue;
    }

    if (/Weekly\s*Total/i.test(c0) || /Weekly\s*Total/i.test(c1)) {
      if (pendingBigRow && currentMonth) {
        pushRowWeeks('monthly_big', pendingBigRow, currentYear, currentMonth, weekColMap);
        pendingBigRow = null;
      }
      continue;
    }

    // 2. 偵測月份標籤（支援全形數字「８月(2026年)」及跨年列「1月(2027年)」）
    const ym = parseMonthYearLabel(c0, targetYear);
    if (ym) {
      currentMonth = ym.month;
      currentYear = ym.blockYear;
      if (pendingBigRow) {
        pushRowWeeks('monthly_big', pendingBigRow, currentYear, currentMonth, weekColMap);
        pendingBigRow = null;
      }
    }

    const sessionKey = matchPrayerSessionRow(c0, c1);
    if (!sessionKey) continue;

    if (sessionKey === 'monthly_big' && !ym) {
      if (currentMonth) {
        // 若已在本月區塊內（例如本系統匯出或大祈禱會排在月份後），直接歸入本月
        pushRowWeeks('monthly_big', row, currentYear, currentMonth, weekColMap);
      } else {
        // 在教會 2026 表中，大祈禱會列位於「N月(2026年)」上方一列，暫存待月份列確認後歸位
        pendingBigRow = row;
      }
      continue;
    }

    pushRowWeeks(sessionKey, row, currentYear, currentMonth, weekColMap);
  }

  if (pendingBigRow && currentMonth) {
    pushRowWeeks('monthly_big', pendingBigRow, currentYear, currentMonth, weekColMap);
  }

  const parsedRecords = Array.from(dedupMap.values());
  return {
    sheetId,
    year: targetYear,
    totalParsedCells: parsedRecords.length,
    records: parsedRecords,
  };
}

export function computePrayerSyncDiff(parsedRecords, existingRecords) {
  const existMap = new Map();
  for (const r of existingRecords) {
    existMap.set(`${r.session_key || r.sessionKey}-${Number(r.month)}-${Number(r.week)}`, r);
  }

  const toInsert = [];
  const conflicts = [];
  const unchanged = [];

  for (const rec of parsedRecords) {
    const key = `${rec.sessionKey}-${rec.month}-${rec.week}`;
    const cur = existMap.get(key);
    if (!cur) {
      toInsert.push(rec);
    } else {
      const sameStatus = cur.status === rec.status;
      const sameCount = (cur.count ?? null) === (rec.count ?? null);
      const sameNote = String(cur.note || '') === String(rec.note || '');
      if (sameStatus && sameCount && sameNote) {
        unchanged.push(rec);
      } else {
        conflicts.push({
          ...rec,
          current: {
            count: cur.count ?? null,
            status: cur.status,
            note: cur.note || '',
          },
        });
      }
    }
  }

  return { toInsert, conflicts, unchanged };
}
