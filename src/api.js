import { localEngine } from './localEngine.js';

const ADMIN_TOKEN_KEY = 'tpbc_admin_token';
export const IS_STATIC_DEMO = import.meta.env.VITE_STATIC_MODE === 'true';

export function getStoredAdminToken() {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminToken(token) {
  try {
    if (token) sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // 受限瀏覽環境略過
  }
}

async function request(url, options = {}) {
  const { headers: extraHeaders, ...restOptions } = options;
  const res = await fetch(url, {
    ...restOptions,
    headers: {
      'Content-Type': 'application/json',
      ...(extraHeaders || {}),
    },
  });

  if (!res.ok) {
    let errMsg = '伺服器發生錯誤，請稍後再試';
    try {
      const data = await res.json();
      if (data.error) errMsg = data.error;
    } catch {
      // ignore
    }
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

function adminHeaders() {
  const token = getStoredAdminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const serverApi = {
  getFellowships: (includeInactive = false) =>
    request(`/api/fellowships${includeInactive ? '?includeInactive=1' : ''}`),

  getFellowshipMonth: (fellowshipId, year, month) =>
    request(`/api/fellowships/${fellowshipId}/month?year=${year}&month=${month}`),

  submitAttendance: (payload) =>
    request('/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPublicStats: ({ fellowshipId, year } = {}) => {
    const params = new URLSearchParams();
    if (fellowshipId) params.set('fellowshipId', String(fellowshipId));
    if (year) params.set('year', String(year));
    const q = params.toString();
    return request(`/api/stats/public${q ? `?${q}` : ''}`);
  },

  // 管理員專用 API
  adminLogin: (passcode) =>
    request('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),

  adminVerify: () =>
    request('/api/admin/verify', {
      headers: adminHeaders(),
    }),

  adminChangePasscode: (newPasscode, targetRole = 'admin') =>
    request('/api/admin/change-passcode', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ newPasscode, targetRole }),
    }),

  getAdminAnalytics: ({ mode = 'yoy_25_26', zone = 'all' } = {}) =>
    request(`/api/admin/analytics?mode=${encodeURIComponent(mode)}&zone=${encodeURIComponent(zone)}`, {
      headers: adminHeaders(),
    }),

  getAdminMonthlyBoard: (year, month) =>
    request(`/api/admin/monthly-board?year=${year}&month=${month}`, {
      headers: adminHeaders(),
    }),

  adminSetMonthLock: (payload) =>
    request('/api/admin/month-lock', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),

  adminUpdateRecord: (payload) =>
    request('/api/admin/records', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),

  adminGetSheetTabs: (url = '') =>
    request(`/api/admin/sheet-sync/tabs${url ? `?url=${encodeURIComponent(url)}` : ''}`, {
      headers: adminHeaders(),
    }),

  adminPreviewSheetSync: (payload) =>
    request('/api/admin/sheet-sync/preview', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),

  adminApplySheetSync: (payload) =>
    request('/api/admin/sheet-sync/apply', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),

  downloadAdminCsv: async (year) => {
    const res = await fetch(`/api/admin/export-csv?year=${year}`, {
      headers: adminHeaders(),
    });
    if (!res.ok) throw new Error('匯出失敗，請確認管理員權限');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `大埔浸信會_團契人數_${year}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  downloadAdminXlsx: async (year, month = null) => {
    const params = new URLSearchParams({ year: String(year) });
    if (month !== null && month !== undefined && month !== '') {
      params.set('month', String(month));
    }
    const res = await fetch(`/api/admin/export-xlsx?${params.toString()}`, {
      headers: adminHeaders(),
    });
    if (!res.ok) {
      let msg = '匯出 Excel 失敗，請確認管理員權限';
      try {
        const data = await res.json();
        if (data.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      month !== null && month !== undefined && month !== ''
        ? `大埔浸信會_團契人數_${year}年${month}月.xlsx`
        : `大埔浸信會_團契人數_${year}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getAdminMonthPasteTsv: (year, month) =>
    request(`/api/admin/export-month-tsv?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`, {
      headers: adminHeaders(),
    }),

  // 祈禱會 API（教牧專屬 /prayer + 管理員統一檢視）
  getPrayerMonth: (year, month) => {
    const params = new URLSearchParams();
    if (year) params.set('year', String(year));
    if (month) params.set('month', String(month));
    const q = params.toString();
    return request(`/api/prayer/month${q ? `?${q}` : ''}`);
  },

  submitPrayerAttendance: (payload) =>
    request('/api/prayer/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdatePrayerRecord: (payload) =>
    request('/api/admin/prayer/records', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),

  getPrayerStats: (year = null) => {
    const q = year ? `?year=${encodeURIComponent(year)}` : '';
    return request(`/api/prayer/stats${q}`);
  },

  downloadAdminPrayerXlsx: async (year) => {
    const res = await fetch(`/api/admin/prayer/export-xlsx?year=${encodeURIComponent(year)}`, {
      headers: adminHeaders(),
    });
    if (!res.ok) {
      let msg = '匯出祈禱會 Excel 失敗，請確認管理員權限';
      try {
        const data = await res.json();
        if (data.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `大埔浸信會_祈禱會人數_${year}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  downloadAdminPrayerCsv: async (year) => {
    const res = await fetch(`/api/admin/prayer/export-csv?year=${encodeURIComponent(year)}`, {
      headers: adminHeaders(),
    });
    if (!res.ok) throw new Error('匯出祈禱會 CSV 失敗，請確認管理員權限');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `大埔浸信會_祈禱會人數_${year}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  adminGetPrayerSheetTabs: (url = '') =>
    request(`/api/admin/prayer/sheet-sync/tabs${url ? `?url=${encodeURIComponent(url)}` : ''}`, {
      headers: adminHeaders(),
    }),

  adminPreviewPrayerSheetSync: (payload) =>
    request('/api/admin/prayer/sheet-sync/preview', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),

  adminApplyPrayerSheetSync: (payload) =>
    request('/api/admin/prayer/sheet-sync/apply', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }),
};

export const api = IS_STATIC_DEMO ? localEngine : serverApi;
