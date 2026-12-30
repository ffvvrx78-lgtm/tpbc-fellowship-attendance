# 大埔浸信會 · 團契出席人數統計系統

專為手機小屏幕優先設計、同時完美適配平板與電腦的教會團契出席報數與統計分析系統。

## 核心特色

1. **三步極簡報數流程（手機單手友善）**
   - **步驟 1**：首頁問候「平安，請問你所屬的團契是？」，點擊彈出搜尋及分區團契選單（樂齡區／婦女區／成青區／少年區）。
   - **步驟 2**：選擇年份、月份及「第 1 週至第 5 週」，即時顯示已報數或待報數狀態與本月進度條。
   - **步驟 3**：大字體觸控人數輸入（支援 `+1/-1/+5/-5`、數字鍵盤、上次人數一鍵參考，以及「休團／紅雨／特別情況」標記）。
   - **成就慶祝回饋**：提交後彈出「**報數成功，願主祝福你**」、彩帶慶祝、聖經鼓勵金句、本月忠心進度、連續記錄月數與全教會同心報數見證。
2. **大眾版正向統計圖表（保護士氣）**
   - **團契圖表**：查看所屬團契近 18 次每週出席折線圖、2024–2026 三年月平均對比（折線／棒形圖一鍵切換）、正向成就徽章與近期紀錄。
   - **教會總覽**：全教會三年總出席面積趨勢圖、四大牧區堆疊棒形圖與圓環比例分佈——完全不公開個別團契跌幅或排名。
3. **隱藏式教牧／管理員專區（密碼保護）**
   - 點擊右上角鎖頭圖示「同工」進入（預設測試密碼：`tpbc2026`，登入後可於「匯出與設定」隨時修改，或透過環境變數 `ADMIN_PASSCODE` 設定）。
   - 查看**增長最多團契棒形圖**、**縮減最多／優先牧養關顧預警**、全體 32 團健康矩陣、**每月截數監察表＋一鍵複製 WhatsApp 催報清單**、以及**匯出 Excel 相容 CSV 年度報表**。
4. **已預先匯入三年完整歷史數據庫**
   - SQLite 數據庫（`data/church_attendance.db`）已完整匯入 **2024、2025、2026 三年共 32 個團契、2,545 筆每週出席紀錄**（含線上表格最新 26 年 11–12 月更新）。

## Cloudflare Workers + D1 雲端多人同步版（正式推薦）

本專案已整合 **Cloudflare Workers + Workers Static Assets + Cloudflare D1（亞太區雲端 SQLite）**，所有團長透過手機提交的報數都會即時寫入同一個雲端資料庫並同步更新圖表：
- **線上正式網址**：https://tpbc-fellowship-attendance.ffvvrx78.workers.dev
- **設定與程式碼**：`cloudflare.config.ts`、`worker/index.js`、`migrations/0001_schema.sql`、`migrations/0002_seed_historical.sql`
- **常用指令**：
  - `npm run cf:dev`：本機預覽 Workers + D1
  - `npm run cf:deploy`：建置並正式發佈至 Cloudflare

## 本地伺服器啟動方式

```bash
# 1. 安裝依賴（初次執行）
npm install

# 2. 建置本地前端並啟動 Node + SQLite 伺服器
npm run build:local
npm start
```

或直接雙擊 `啟動系統.bat`，啟動後：
- 電腦開啟 `http://localhost:3000`
- 同 Wi-Fi 手機可直接開啟終端機顯示的區域網路網址（`http://192.168.x.x:3000`）

## GitHub Pages 手機試用版自動部署

專案已內建 [deploy-pages.yml](.github/workflows/deploy-pages.yml) 與瀏覽器獨立數據引擎（`npm run build:pages`），推送至 GitHub `main` 分支並於 Repository Settings → Pages 選擇 **GitHub Actions** 後，即可直接獲得手機可開啟的公開試用網址（三年歷史數據內建於前端，新報數與管理員修改會即時儲存於該手機瀏覽器 `localStorage`）。正式全教會多人同步使用時，則可部署本專案內附的 Node.js + SQLite 後端或串接雲端資料庫。
