// 2024–2026 年大埔浸信會祈禱會出席人數歷史資料
// 來源：大埔浸信會 2024、2025、2026 年《各聚會人數統計》官方 Excel「祈禱會人數」分頁
// 備註：不儲存或顯示任何負責同工姓名；每週週次對應「週三起計」系統規則

export const PRAYER_BLESSING_VERSES = [
  {
    text: '應當一無掛慮，只要凡事藉著禱告、祈求和感謝，將你們所要的告訴神。',
    ref: '腓立比書 4:6',
  },
  {
    text: '因為無論在哪裡，有兩三個人奉我的名聚會，那裡就有我在他們中間。',
    ref: '馬太福音 18:20',
  },
  {
    text: '要常常喜樂，不住地禱告，凡事謝恩。',
    ref: '帖撒羅尼迦前書 5:16-18',
  },
  {
    text: '義人祈禱所發的力量是大有功效的。',
    ref: '雅各書 5:16',
  },
  {
    text: '你們要恆切禱告，在此警醒感恩。',
    ref: '歌羅西書 4:2',
  },
  {
    text: '願耶和華賜福給你，保護你；願耶和華使祂的臉光照你，賜恩給你。',
    ref: '民數記 6:24-25',
  },
];

// 格式：{ [year]: { [sessionKey]: [ M1[W1..W5], M2[W1..W5], ..., M12[W1..W5] ] } }
// 數值意義：數字 = 正常聚會人數；字串 = 暫停／公假休息備註；null = 無聚會或未有紀錄
export const HISTORICAL_PRAYER_DATA = {
  2024: {
    monthly_big: [
      [null, null, null, null, null],
      [153, null, null, null, null],
      [null, null, null, null, null],
      [162, null, null, null, null],
      [null, null, null, null, null],
      [138, null, null, null, null],
      [null, null, null, null, null],
      [155, null, null, null, null],
      [null, null, null, null, null],
      [146, null, null, null, null],
      [null, null, null, null, null],
      [170, null, null, null, null],
    ],
    wed: [
      [11, 15, 14, 19, null],
      [14, 10, 13, 27, null],
      [10, null, 12, 16, null],
      [10, 13, 9, 24, null],
      [null, 12, null, 25, null],
      [10, 17, null, 24, null],
      [8, 15, 12, 9, null],
      [null, null, 6, 8, null],
      [4, 13, null, 17, null],
      [7, 11, 8, 10, null],
      [19, null, 10, 10, null],
      [10, 7, 10, null, null],
    ],
    thu: [
      [11, 13, 9, 10, null],
      [11, 11, 10, 10, null],
      [8, 9, 9, 10, null],
      [null, 10, 8, 10, null],
      [10, 11, 11, 10, null],
      [10, 11, null, 13, null],
      [12, 9, 11, 10, null],
      [null, 10, 15, 11, null],
      [11, 10, null, 15, null],
      [12, 11, 9, 9, null],
      [12, 10, null, 7, null],
      [null, 9, 9, null, null],
    ],
    fri: [
      [10, 12, 10, 9, null],
      [11, 0, 9, 10, null],
      [12, 12, 8, 8, null],
      [12, 11, 12, 12, null],
      [8, 10, 10, 8, null],
      [11, 9, 10, 11, 11],
      [11, 10, 12, 7, null],
      [10, 9, 7, 9, null],
      [null, 12, 12, 9, null],
      [11, 11, 11, 12, null],
      [12, 12, 9, 12, null],
      [8, 12, 11, 4, null],
    ],
    sat: [
      [13, 20, 22, 18, null],
      [20, 0, 19, 18, null],
      [18, 18, 16, 16, null],
      [18, 18, 15, 17, null],
      [16, 21, 13, 16, null],
      [19, 17, 17, 17, 15],
      [18, 21, 14, 13, null],
      [19, 16, 14, 22, null],
      [19, 15, 14, 20, null],
      [13, 16, 11, 13, null],
      [15, 17, 17, 17, null],
      [null, 13, 14, 14, null],
    ],
  },
  2025: {
    monthly_big: [
      [null, null, null, null, null],
      [133, null, null, null, null],
      [null, null, null, null, null],
      [133, null, null, null, null],
      [null, null, null, null, null],
      [147, null, null, null, null],
      [null, null, null, null, null],
      [150, null, null, null, null],
      [null, null, null, null, null],
      [145, null, null, null, null],
      [null, null, null, null, null],
      [140, null, null, null, null],
    ],
    wed: [
      [null, 10, 6, 17, null],
      [9, 7, 7, 25, null],
      [7, 14, 10, 26, null],
      [8, 7, 10, 24, null],
      [9, 9, 8, 13, null],
      [10, 18, null, 17, null],
      [7, 7, 8, 27, 8],
      [null, 16, 9, 16, 16],
      [9, 8, 10, null, null],
      [null, 13, 11, 22, null],
      [null, 11, 11, 17, null],
      [127, 12, 10, null, null],
    ],
    thu: [
      [12, 10, 10, 8, null],
      [10, 12, 11, 12, null],
      [9, null, 13, 12, null],
      [9, 11, 9, 12, null],
      [null, 9, 11, 11, null],
      [11, null, 11, 11, null],
      [11, 4, 12, 8, 12],
      [11, null, 11, 9, 9],
      [null, 12, 13, null, null],
      [12, 13, 11, '暫停', null],
      [6, null, 10, 10, null],
      [11, 11, null, null, null],
    ],
    fri: [
      [14, 15, 17, 12, null],
      [13, 15, 13, 16, null],
      [16, 13, 15, 15, null],
      [0, 11, '暫停', 8, null],
      [12, 12, 14, 14, null],
      [10, 12, 12, 11, null],
      [10, 11, 13, 8, 12],
      [12, 13, 12, 11, 8],
      [11, 15, 15, null, null],
      [15, 10, 13, 13, 13],
      [14, 13, 13, 14, null],
      [13, 12, 15, null, null],
    ],
    sat: [
      [12, 15, 19, 14, null],
      [16, 17, 17, 19, null],
      [17, 19, 17, 21, null],
      [16, 16, '暫停', 17, null],
      [16, 15, 15, 12, null],
      [15, 12, 13, 17, null],
      [15, 19, 17, 18, 16],
      [16, 14, 16, 15, 15],
      [16, 20, 15, null, null],
      [15, 13, 13, 16, 13],
      [16, 12, 13, 16, null],
      [null, 12, 14, 13, null],
    ],
  },
  2026: {
    monthly_big: [
      [null, 156, null, null, null],
      [null, 151, null, null, null],
      [null, 168, null, null, null],
      [null, 144, null, null, null],
      [null, 151, null, null, null],
      [null, 153, null, null, null],
      [null, 130, null, null, null],
      [null, 137, null, null, null],
      [null, 139, null, null, null],
      [null, 135, null, null, null],
      [null, 133, null, null, null],
      [null, 135, null, null, null],
    ],
    wed: [
      [null, 36, 8, 9, null],
      [10, 8, null, 21, null],
      [8, 11, 8, 30, null],
      [10, 6, 24, 11, 6],
      [10, 9, 8, 25, null],
      [11, 11, null, 16, null],
      [null, 9, 9, 20, null],
      [null, 10, 5, 21, null],
      [6, 8, 5, 16, null],
      [27, 7, 7, 6, 17],
      [null, 9, 8, 16, null],
      [10, 12, 8, 23, null],
    ],
    thu: [
      [null, 8, 8, 10, null],
      [11, null, 10, 10, null],
      [null, null, 12, 12, null],
      [14, null, 14, null, 11],
      [14, 12, 12, 13, null],
      [0, 13, 10, 11, null],
      [10, 11, null, null, null],
      [10, 12, 11, null, null],
      [12, 10, 12, 12, null],
      ['暫停', 12, 14, 14, 16],
      ['暫停', 14, 10, 12, null],
      [14, 13, 13, '暫停', null],
    ],
    fri: [
      [13, 15, 15, 16, null],
      [14, 14, null, 16, null],
      [12, 15, 15, 14, null],
      [null, 10, 13, 10, null],
      [12, 13, 10, 13, null],
      [15, 13, null, 15, null],
      [8, 13, 12, 10, null],
      [16, 14, 13, 17, null],
      [14, 15, 15, 15, null],
      [16, 17, 12, 16, 16],
      [16, 14, 15, 15, null],
      [13, 13, 14, '公假休息', null],
    ],
    sat: [
      [15, 14, 19, 15, null],
      [13, 12, 18, 17, null],
      [16, 16, 17, 14, null],
      [null, 13, 17, 15, 17],
      [15, 19, 11, 18, null],
      [16, 13, 16, 13, null],
      [14, 15, 13, 15, null],
      [15, 12, 15, 14, null],
      [16, 17, 12, '公假休息', null],
      [14, 18, 16, 15, 13],
      [12, 15, 15, 18, null],
      [14, 19, 18, '公假休息', null],
    ],
  },
};

/**
 * 將三年祈禱會歷史資料展開成資料庫匯入列陣列
 */
export function buildPrayerSeedRows() {
  const rows = [];
  const years = Object.keys(HISTORICAL_PRAYER_DATA)
    .map(Number)
    .sort((a, b) => a - b);

  for (const year of years) {
    const yearObj = HISTORICAL_PRAYER_DATA[year];
    for (const [sessionKey, monthsArr] of Object.entries(yearObj)) {
      monthsArr.forEach((weeksArr, mIdx) => {
        const month = mIdx + 1;
        weeksArr.forEach((val, wIdx) => {
          if (val === null || val === undefined || val === '') return;
          const week = wIdx + 1;
          if (typeof val === 'number' && Number.isFinite(val)) {
            rows.push({
              session_key: sessionKey,
              year,
              month,
              week,
              count: Math.round(val),
              status: 'normal',
              note: '',
              source: 'historical_excel',
            });
          } else {
            const text = String(val).trim();
            if (!text) return;
            const isSuspended = ['暫停', '休息', '公假', '休會', '假期'].some((k) =>
              text.includes(k)
            );
            rows.push({
              session_key: sessionKey,
              year,
              month,
              week,
              count: null,
              status: isSuspended ? 'suspended' : 'special',
              note: text,
              source: 'historical_excel',
            });
          }
        });
      });
    }
  }
  return rows;
}
