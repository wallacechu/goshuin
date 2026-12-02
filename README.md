# 御朱印地圖 程式架構說明

網站：https://wallacechu.github.io/goshuin/（GitHub Pages）
技術：純 HTML / CSS / JavaScript（ES modules）＋ Firebase（Auth、Firestore 資料庫名稱 goshuinmap、Storage）＋ Google Maps / Places API (New)

最後整理：2026-12-02（完成 Part 1 的 4 項修正 + Part 2 的 2-1 ~ 2-4 重構）

## 想改什麼，就看哪個檔案

| 想改的東西 | 檔案 |
|---|---|
| 地圖、搜尋地點、點地標、標記、路線連線 | map.js |
| 御朱印紀錄的新增／編輯／刪除、詳情、收集總表篩選排序 | records.js |
| 御朱印帳（書架、新增／編輯／刪除帳本、封面） | books.js |
| 巡禮路線（內建與自訂路線、站點搜尋排序） | routes.js |
| 成就徽章、社群巡禮廣場、精選分享、公開巡禮資料同步 | social.js |
| 照片編輯器（旋轉、翻轉、亮度等） | photo-editor.js |
| 登入、註冊、登出、管理員／成員畫面切換、成員篩選 | auth.js |
| Firestore 即時監聽（哪個集合變動就更新哪些畫面） | listeners.js |
| 個人資料（顯示名稱）、管理員的成員角色管理 | admin.js |
| CSV / JSON 匯出匯入 | export.js |
| 分頁切換、社寺快速清單、關閉視窗、初始化下拉選單 | ui.js |
| 社寺／路線合併、距離計算、可見紀錄、共享社寺儲存 | shared.js |
| 內建社寺、路線、都道府縣、地區視角（資料） | data.js |
| 共用資料狀態（登入者、紀錄、帳本、地圖狀態…） | state.js |
| 共用小工具（跳脫字元、本地日期、搜尋字數判斷） | utils.js |
| Firebase 與 Google Maps 金鑰設定 | firebase.js |
| 各模組怎麼接在一起、啟動順序 | app.js（只有約 150 行） |
| 畫面結構 | index.html |
| 外觀樣式 | style.css |

## 設計慣例（之後修改請維持）

- **共用資料一律放 `state.js` 的 `state` 物件**，各檔案 `import { state }` 後用 `state.xxx` 讀寫。不要再加 getState / setState 之類的傳遞函式。
- **各功能模組**（map / books / records / routes / social / admin / export / listeners / auth / ui）寫成 `createXxxModule(deps)`，deps 只放「定義在別的檔案的函式」。Firebase 函式、state、工具函式由模組自己 import。
- **HTML 裡的 onclick 呼叫的函式必須掛在 `window` 上**（例如 `window.openAddModal = ...`）。新增按鈕時記得掛。
- **放進 onclick 的字串要先 `escapeJs()`，顯示在畫面上的文字要 `escapeHtml()`**（都在 utils.js），避免 XSS。
- **日期預設值用 `getTodayLocal()`**，不要用 `toISOString()`（會差 UTC 一天）。
- **由程式開關顯示的 `display:none` 保持內嵌**，不要搬進 CSS。
- 地圖搜尋邊打字邊查 Google 前，要先過 `isSearchTextLongEnough()`（中日文 2 字、英文 3 字），省 Places API 用量。
- 公開巡禮資料（public_profiles）寫入前會比對內容，沒變動就不寫。

## Firebase / 金鑰重點

- Storage 路徑：御朱印照片 `goshuin_photos/{uid}/...`，帳本封面 `book_covers/{uid}/...`（程式與 rules 要一致）。
- Storage 需設定 CORS（允許 https://wallacechu.github.io 讀取），否則編輯雲端既有照片會失敗。
- Google Maps 金鑰以網站限制保護，需允許 `https://wallacechu.github.io/*`（Places 請求只帶 origin，不含路徑）。
- 建議在 Google Cloud 設定每日配額與預算提醒。

## 已知可再改善（尚未處理）

- 社寺比對目前靠「名稱字串」，未來可改用 shrineId。
- firebase.js 仍匯出用不到的 Google 登入相關函式。
- 若不需要社群／管理員功能，可整塊移除（auth / admin / social 的對應部分）。
