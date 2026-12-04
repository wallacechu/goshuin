# 日本御朱印雲端地圖與收集總表

給一群朋友（約 10 人）一起使用的御朱印收集網頁 App。每個人記錄自己在日本神社、寺廟收集的御朱印，在地圖上看收集進度、走巡禮路線、解鎖徽章，也能在「巡禮廣場」看到其他成員的收集成果。

🔗 網站：https://wallacechu.github.io/goshuin/

> 手機可用瀏覽器「加入主畫面」，當作 App 使用（支援 PWA 全螢幕模式）。

---

## 主要功能

| 功能 | 說明 |
|---|---|
| 🗺️ **參拜地圖** | Google 地圖顯示內建 92 間社寺與成員新增的地點；已收集的地點會變色。可依地區篩選、搜尋 Google 地點、點地圖上的地標直接新增紀錄 |
| 📜 **收集總表** | 所有御朱印紀錄的表格，可依御朱印帳、都道府縣、關鍵字篩選，各欄位可排序（含參拜日期、新增日期）。顯示收集枚數、初穗料總計、已制霸都道府縣數 |
| 📕 **御朱印帳** | 建立多本御朱印帳（含封面照片），紀錄可歸到某一本帳裡 |
| 📷 **照片編輯** | 上傳御朱印照片後可**裁切**（自由／2:3／3:4／正方形）、**四角校正**（把拍歪的照片拉正）、旋轉、翻轉、調整亮度對比；拖曳角落時有**放大鏡**方便對準。雲端會保留原圖，之後隨時可以重新裁切 |
| 🚶 **巡禮路線** | 內建 11 條巡禮路線（伊勢神宮兩宮、四國遍路、熊野三山、東京十社、京都五社、都七福神等），也能自己建立路線（所有成員共享；管理員可以把自訂路線列入成就徽章）。地圖上會畫出路線連線、站間距離與完成進度 |
| 🏅 **參拜成就** | 12 類徽章：每年重新開始的「年度挑戰」（達成越多年等級越高）、每年一個的「年度紀念」（全部年度挑戰完成時有特別華麗的「極彩」樣式），以及收集數量、同地多次參拜、地域制霸、御朱印種類、參拜時節、神佛兩道、御朱印帳、巡禮路線、經典代表社寺、隱藏成就。每類有不同的印面形狀與顏色、分三個等級（可看「徽章等級說明」），顯示達成日期；新解鎖或升級時有蓋章動畫（可關閉，點徽章可重播） |
| 🤝 **巡禮廣場** | 成員的公開名片：統計（含今年收集枚數）、簡介、最多 3 個展示徽章、精選的御朱印與帳本封面（也可選擇不顯示照片） |
| 💾 **匯出／匯入** | 匯出 CSV（可用 Excel 開）、JSON 備份；JSON 可匯入回雲端 |
| 👥 **成員管理**（管理員） | 設定成員角色、查看全部成員紀錄、刪除成員資料、清理雲端上沒用到的照片、一鍵補齊社寺的 Google placeId 與座標 |

---

## 技術架構

- **前端**：純 HTML / CSS / JavaScript（ES Modules），**不需要安裝或打包**，檔案放上 GitHub Pages 就能執行
- **Firebase**
  - Authentication：Email／密碼登入
  - Cloud Firestore：資料庫（資料庫名稱 **`goshuinmap`**，不是預設的 `(default)`）
  - Cloud Storage：御朱印照片與帳本封面
- **Google Maps Platform**：Maps JavaScript API、Places API (New)

### 檔案結構

```
index.html          畫面結構（含「平台使用說明」）
style.css           外觀樣式
app.js              啟動檔：把各模組接起來
version.js          網站版本號（每次修改都要改）
update-check.js     新版本提示（網站更新時提示重新載入）
firebase.js         Firebase 與 Google Maps 金鑰設定
state.js            共用資料狀態
utils.js            共用小工具（跳脫字元、日期格式、文件 ID、下載檔案）
shared.js           權限、社寺／路線合併、同一間社寺判斷、路線站點、共享社寺等共用邏輯
photo-storage.js    資料＋照片一起存檔、Storage 檔案刪除
data.js             內建社寺、巡禮路線、經典地標、都道府縣等靜態資料
auth.js             登入、註冊、角色畫面切換
listeners.js        Firestore 即時監聽
map.js              Google 地圖、標記與資訊視窗、路線連線、地圖搜尋框
place-search.js     地點搜尋（地圖上的社寺＋Google）、縣名判斷、共用搜尋框
records.js          御朱印紀錄、收集總表
books.js            御朱印帳
photo-editor.js     照片編輯器（載入、預覽、旋轉翻轉、亮度對比、存檔）
photo-render.js     照片編輯的畫圖運算（裁切、四角校正拉正）
photo-crop-ui.js    照片裁切畫面（裁切框、四角校正拖曳、放大鏡）
routes.js           巡禮路線
achievements.js     成就徽章的定義與計算、徽章印面
achievements-page.js 成就頁畫面（徽章卡片、蓋章動畫、徽章等級說明）
social.js           巡禮廣場、精選分享
admin.js            個人資料、成員管理
admin-tools.js      管理員工具（社寺 placeId 查詢、清理沒用到的照片）
export.js           CSV／JSON 匯出匯入
ui.js               分頁切換、清單、視窗開關、移除社群地點
firestore.rules     Firestore 安全規則（與 Firebase 主控台同步）
storage.rules       Storage 安全規則（與 Firebase 主控台同步）
程式架構說明.md      給開發／維護用的詳細說明（設計慣例、資料格式、待辦事項）
精簡目錄.md          程式架構說明的精簡版（想改什麼看哪個檔案、必守慣例）

（以下只用在自動化測試，網站本身不會載入）
package.json        測試工具設定（npm test）
playwright.config.js 測試設定（桌機與手機尺寸）
tests/fakes/        假的 Firebase 與假的 Google Maps
tests/helpers.js    測試共用工具（測試帳號、初始資料、網路攔截）
tests/e2e/          各功能的測試
tests/static-server.mjs 測試用的小型網站伺服器
.github/workflows/test.yml 推上 GitHub 時自動跑測試
.github/workflows/release.yml PR 合併後自動發布版本
```

### 自動化測試

每次推上 GitHub 會自動用假的 Firebase／Google Maps 把主要功能跑一遍（不會碰到真正的資料，也不花 API 用量），結果在「Actions」頁籤。本機執行：`npm install`、`npx playwright install chromium`，之後 `npm test`。詳見 [程式架構說明.md](./程式架構說明.md) 第 11 節。

想修改程式前，請先看 **[程式架構說明.md](./程式架構說明.md)**：裡面有「想改什麼就看哪個檔案」的對照表、資料格式、必須遵守的設計慣例，以及之後可以再處理的項目。

---

## 資料結構（Firestore）

| 集合 | 內容 | 讀取範圍 |
|---|---|---|
| `users` | 成員資料、角色（`admin` / `member`） | 管理員 |
| `goshuin_records` | 御朱印紀錄（社寺名稱、縣、座標、placeId、參拜日期、種類、初穗料、筆記、照片網址、原圖網址、編輯參數、新增時間…） | 本人；管理員看全部 |
| `goshuin_books` | 御朱印帳（名稱、說明、封面網址、原圖網址、編輯參數） | 本人；管理員看全部 |
| `shared_shrines` | 成員新增的社寺地點（地圖上共享） | 所有成員 |
| `custom_routes` | 自訂巡禮路線 | 所有成員 |
| `app_config` | 網站設定（目前是內建社寺的 placeId 與座標 `preset_places`） | 所有成員可讀；管理員可寫 |
| `public_profiles` | 巡禮廣場的名片（統計、簡介、精選照片、展示徽章） | 所有成員 |

Storage 路徑：

- 御朱印照片：`goshuin_photos/{uid}/{紀錄ID}.jpg`（原圖：`{紀錄ID}_original.jpg`）
- 帳本封面：`book_covers/{uid}/{帳本ID}.jpg`（原圖：`{帳本ID}_original.jpg`）

---

## 自己架設一份（從零開始）

### 1. 建立 Firebase 專案

1. 到 [Firebase 主控台](https://console.firebase.google.com/) 建立專案，新增一個「網頁應用程式」，取得設定值。
2. **Authentication**：啟用「電子郵件／密碼」登入；在「已授權網域」加入你的網站網域（例如 `你的帳號.github.io`）。
3. **Firestore**：建立資料庫，資料庫 ID 設為 **`goshuinmap`**（或改 `firebase.js` 裡 `getFirestore(app, "goshuinmap")` 的名稱）。
4. **Storage**：啟用 Cloud Storage。
5. 把設定值填進 `firebase.js` 的 `firebaseConfig`。

### 2. 設定安全規則

repo 裡已經有現成的規則檔，直接使用：

1. 把 `firestore.rules` 的內容貼到 Firebase 主控台 → Firestore（資料庫 `goshuinmap`）→ 規則，並發布。
2. 把 `storage.rules` 的內容貼到 Storage → 規則。**記得把裡面的管理員 uid 名單改成你自己的**（見第 6 步）。

規則的重點：

- 一般成員只能讀寫自己的紀錄、帳本與照片
- 管理員（`users/{uid}.role == "admin"`）可以讀取、修改、刪除所有成員的資料
- `shared_shrines`、`custom_routes`、`public_profiles`、`app_config` 所有登入成員都能讀；寫入限建立者本人或管理員（`app_config` 只有管理員）
- 成員不能自己把 role 改成 admin

> ⚠️ Storage 規則**讀不到**名稱不是 `(default)` 的 Firestore 資料庫，所以 Storage 規則裡的管理員必須**直接寫 uid 名單**。之後新增或移除管理員，也要記得更新這份名單。
>
> 之後在主控台修改規則時，也同步更新 repo 裡的規則檔。

### 3. 設定 Storage CORS（編輯雲端照片需要）

照片編輯器需要讀取雲端上的照片，Storage 必須允許你的網站跨來源讀取。建立 `cors.json`：

```json
[
  {
    "origin": ["https://你的帳號.github.io"],
    "method": ["GET"],
    "maxAgeSeconds": 3600
  }
]
```

用 Google Cloud SDK 套用（bucket 名稱見 `firebase.js` 的 `storageBucket`）：

```bash
gsutil cors set cors.json gs://你的-bucket-名稱
```

沒設定的話，新上傳的照片可以編輯，但**已經存到雲端的照片無法再裁切或編輯**。

### 4. 設定 Google Maps 金鑰

1. 在 [Google Cloud Console](https://console.cloud.google.com/) 啟用 **Maps JavaScript API** 與 **Places API (New)**。
2. 建立 API 金鑰，填進 `firebase.js` 的 `GOOGLE_MAPS_API_KEY`。
3. 金鑰的「應用程式限制」選 **網站**，加入 `https://你的帳號.github.io/*`（本機測試時另外加 `http://localhost:*`）。
4. 建議設定每日配額與預算提醒，避免意外產生費用。

> 網頁版的 Firebase 設定值與 Maps 金鑰本來就會出現在前端程式碼中，安全性靠的是**資料庫規則**與**金鑰的網站限制**，所以這兩項一定要設好。

### 5. 部署到 GitHub Pages

1. 把所有檔案放到 GitHub repo 的根目錄。
2. repo 的 **Settings → Pages**，Source 選 `main` 分支、根目錄（`/`）。
3. 幾分鐘後即可透過 `https://你的帳號.github.io/repo名稱/` 開啟。

### 6. 設定第一位管理員

1. 在網站上註冊帳號。
2. 到 Firebase 主控台 → Firestore（資料庫 `goshuinmap`）→ `users` → 找到自己的 uid 文件，把 `role` 改成 `admin`。
3. 把這個 uid 加進 Storage 規則的管理員名單。
4. 重新整理網頁，上方工具列（手機版在「更多」選單）會出現「成員管理」。之後的管理員可以直接在「成員管理」裡設定（Storage 規則名單仍需手動更新）。

---

## 本機開發

因為使用 ES Modules，**不能直接雙擊 `index.html` 開啟**（`file://` 會被瀏覽器擋），要用任何靜態網頁伺服器：

```bash
# 在專案資料夾中執行，然後打開 http://localhost:8000
python3 -m http.server 8000
```

本機測試前，記得把 `localhost` 加進 Firebase Authentication 的「已授權網域」與 Maps 金鑰的網站限制。

---

## 維護小提醒

- **刪除成員**：在「成員管理」按「刪除資料」後，還要到 Firebase 主控台 **Authentication → Users** 刪除他的登入帳號，否則對方再登入時資料會重建。
- **清理雲端照片**：刪除紀錄、帳本或更換照片時會自動刪掉舊檔案；若有以前留下的檔案，可在「成員管理」底部按「檢查並清理」。
- **新增社寺**：一般情況下，成員在地圖上搜尋新增的地點會自動共享並記下 placeId，不需要改程式。要放進內建路線或經典地標時，才在 `data.js` 加入內建社寺（座標填大概位置即可）→ 部署 → 在「成員管理」按「查詢並儲存」，placeId 與正確座標會自動存進資料庫。
- 更多細節請見 [程式架構說明.md](./程式架構說明.md)。
