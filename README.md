# 御朱印地圖 程式架構說明

網站：https://wallacechu.github.io/goshuin/（GitHub Pages）
技術：純 HTML / CSS / JavaScript（ES modules，不需打包工具）＋ Firebase（Auth、Firestore 資料庫名稱 goshuinmap、Storage）＋ Google Maps / Places API (New)

最後整理：2026-12-02

## 修改紀錄摘要

- Part 1 的 4 項修正、Part 2 的 2-1 ~ 2-4 重構（app.js 拆成多個模組）
- 朝聖路線改為點擊卡片切換顯示；御朱印表單可重新選擇地點
- **社寺比對改用 Google placeId**：內建 72 間中 70 間已有 placeId（善通寺、靈山寺查不到，沿用名稱＋位置）；11 間內建社寺座標已依 Google 修正
- 成員管理新增「刪除資料」按鈕（管理員刪除成員的紀錄、帳本、照片、廣場資料）
- 全站檢查整理：移除未使用的 Google 登入、未使用的匯出／參數／CSS、過時的修改註解；修正註冊時顯示名稱可能被蓋掉的問題；JSON 匯入的筆數提示改為實際匯入數

## 想改什麼，就看哪個檔案

| 想改的東西 | 檔案 |
|---|---|
| 地圖、搜尋地點、點地標、標記、路線連線 | map.js |
| 御朱印紀錄的新增／編輯／刪除、詳情、收集總表篩選排序、表單「地圖位置」欄與重新選擇地點 | records.js |
| 御朱印帳（書架、新增／編輯／刪除帳本、封面） | books.js |
| 巡禮路線（內建與自訂路線、站點搜尋排序） | routes.js |
| 成就徽章、社群巡禮廣場、精選分享、公開巡禮資料同步 | social.js |
| 照片編輯器（旋轉、翻轉、亮度等） | photo-editor.js |
| 登入、註冊、登出、管理員／成員畫面切換、成員篩選 | auth.js |
| Firestore 即時監聽（哪個集合變動就更新哪些畫面） | listeners.js |
| 個人資料（顯示名稱）、管理員的成員角色管理與**刪除成員資料**、社寺 placeId 查詢工具、內建社寺座標修正工具 | admin.js |
| CSV / JSON 匯出匯入 | export.js |
| 分頁切換、社寺快速清單、關閉視窗、初始化下拉選單、路線卡片點擊切換（toggleRouteOnMap / selectRouteOnMap） | ui.js |
| 社寺／路線合併、距離計算、可見紀錄、共享社寺儲存、同一間社寺判斷（placeId 優先）、舊資料補存與補 placeId | shared.js |
| 內建社寺、內建社寺 placeId 對照表（PRESET_PLACE_IDS）、座標修正表（PRESET_COORD_FIXES）、路線、經典地標、都道府縣、地區視角 | data.js |
| 共用資料狀態（登入者、紀錄、帳本、地圖狀態…） | state.js |
| 共用小工具（跳脫字元、本地日期、搜尋字數判斷） | utils.js |
| Firebase 與 Google Maps 金鑰設定（登入只用 Email／密碼） | firebase.js |
| 各模組怎麼接在一起、啟動順序 | app.js（約 150 行） |
| 畫面結構 | index.html |
| 外觀樣式 | style.css |

## Firestore 資料集合

| 集合 | 內容 | 誰看得到 |
|---|---|---|
| users | 成員資料、角色（admin / member） | 管理員 |
| goshuin_records | 御朱印紀錄（shrineName、prefecture、lat/lng、address、**placeId**、照片網址…） | 本人；管理員看全部 |
| goshuin_books | 御朱印帳 | 本人；管理員看全部 |
| shared_shrines | 社群共享的社寺地點（含 **placeId**） | 所有成員 |
| custom_routes | 自訂巡禮路線（stops 名稱＋ stopDetails，含 **placeId**） | 所有成員 |
| public_profiles | 社群廣場的公開統計與精選照片 | 所有成員 |

## 設計慣例（之後修改請維持）

- **共用資料一律放 `state.js` 的 `state` 物件**，各檔案 `import { state }` 後用 `state.xxx` 讀寫。不要再加 getState / setState 之類的傳遞函式。
- **各功能模組**（map / books / records / routes / social / admin / export / listeners / auth / ui）寫成 `createXxxModule(deps)`，deps 只放「定義在別的檔案的函式」。Firebase 函式、state、工具函式由模組自己 import；shared.js 的函式也可以直接 import。
- **HTML 裡的 onclick 呼叫的函式必須掛在 `window` 上**（例如 `window.openAddModal = ...`）。新增按鈕時記得掛。
- **放進 onclick 的字串要先 `escapeJs()`，顯示在畫面上的文字要 `escapeHtml()`**（都在 utils.js），避免 XSS。
- **可點擊的卡片裡若還有按鈕，按鈕的 onclick 要先 `event.stopPropagation()`**，避免同時觸發卡片點擊（例：路線卡片）。
- **表單裡的搜尋框要擋 Enter**（`onkeydown` 裡 `preventDefault()`），否則會直接送出表單。
- **判斷「是不是同一間社寺」一律用 shared.js 的函式，不要再寫 `name === name`**：
  - 規則：**兩邊都有 `placeId` 時只比 placeId**（名稱寫法不同也算同一間）；任一邊沒有 placeId 時，退回「名稱＋位置」。
  - `isSameShrine`：備援規則是名稱相同，且兩邊都有座標時距離 1.5 km 內；沒座標時比對都道府縣。用於社寺之間（合併內建／共享、避免重複寫入 shared_shrines）。
  - `isSameShrineStrict` / `recordMatchesShrine`：備援規則再加上「兩邊都有縣名時必須相同」。用於紀錄與社寺、紀錄與紀錄的比對（收集狀態、紀錄數、路線進度、徽章），擋掉座標錯誤的舊紀錄。
  - `findShrine(place)`：先用 placeId 找，再用名稱＋位置找。
  - `isDuplicateCandidate`：搜尋結果去重複（placeId 相同，或同名且座標很近）。
  - 路線站點用 `getRouteStopPlaces(route)`（自訂路線優先用存下的 placeId／座標）；`focusAndOpenShrine(name, lat, lng, placeId)` 要傳 placeId 或座標才分得出同名社寺。
- **地點物件要一路帶著 `placeId`**：社寺、搜尋候選、紀錄、自訂路線站點、共享社寺。新增會產生地點的功能時記得帶上；沒有就給空字串。
- **內建社寺的 placeId 與座標修正不要直接改 PRESET_SHRINES**，改 data.js 裡的 `PRESET_PLACE_IDS`、`PRESET_COORD_FIXES`（由管理員工具產生），載入時會自動套用。
- **users 文件只由 auth.js 的 `ensureUserDoc` 建立**（註冊時輸入的名稱透過 `pendingRegisterName` 傳過去），不要在別處另外寫入新成員資料。
- **日期預設值用 `getTodayLocal()`**，不要用 `toISOString()`（會差 UTC 一天）。
- **由程式開關顯示的 `display:none` 保持內嵌**，不要搬進 CSS。
- 地圖搜尋邊打字邊查 Google 前，要先過 `isSearchTextLongEnough()`（中日文 2 字、英文 3 字），省 Places API 用量。
- 公開巡禮資料（public_profiles）寫入前會比對內容，沒變動就不寫。
- **firebase.js 只匯出有用到的函式**。要用新的 Firebase 函式時，在 firebase.js 的 import 與 export 兩處都要加上。
- 程式註解寫「這段在做什麼、為什麼」，不必標註修改編號；修改歷史記在本文件的「修改紀錄摘要」。

## 協作方式（交付修改時）

- 交付修改後的完整檔案（直接覆蓋 repo 同名檔案即可），不需附 patch。
- 每次交付時一併附上**網頁測試清單**：①確認本次修改成功的項目；②可能受影響的相關功能回歸檢查；③手機版畫面檢查（若有改到畫面）。

## Firebase / 金鑰重點

- Storage 路徑：御朱印照片 `goshuin_photos/{uid}/...`，帳本封面 `book_covers/{uid}/...`（程式與 rules 要一致）。
- Storage 規則讀不到 Firestore 的 goshuinmap 資料庫（跨服務規則只支援 (default) 資料庫），所以 Storage 規則裡的管理員是**直接寫 uid 名單**。之後新增或移除管理員時，除了在成員管理改角色，也要同步修改 Storage 規則的 uid 名單，否則該管理員無法刪除其他成員的照片。
- Storage 需設定 CORS（允許 https://wallacechu.github.io 讀取），否則編輯雲端既有照片會失敗。
- Google Maps 金鑰以網站限制保護，需允許 `https://wallacechu.github.io/*`（Places 請求只帶 origin，不含路徑）。
- 建議在 Google Cloud 設定每日配額與預算提醒。
- 登入後，共享社寺、紀錄、自訂路線都載入完成時，每次開網頁跑一次 `backfillMissingSharedShrines`：
  1. 把「自己紀錄中有座標、但地圖上沒有的地點」補存進 shared_shrines。
  2. 接著 `backfillPlaceIds`：幫**自己的**紀錄與自己建立的自訂路線補 placeId（用名稱＋位置找到地圖上已有 placeId 的社寺）。找不到的舊紀錄不動，繼續用名稱＋位置比對。
- 管理員工具（成員管理視窗底部）：
  - 「開始查詢」：為沒有 placeId 的內建／社群社寺查 Google。社群社寺直接寫回 shared_shrines；內建社寺產生 `PRESET_PLACE_IDS` 文字，貼回 data.js。
  - 「更新內建社寺座標」：用 placeId 向 Google 取回座標，偏差超過 200 公尺的產生 `PRESET_COORD_FIXES` 文字，貼回 data.js。
  - 之後新增內建社寺時：在 data.js 加入社寺 → 跑「開始查詢」→ 把新的對照表貼回 data.js。

## 刪除成員

1. 管理員打開「成員管理」，在該成員那一列按「刪除資料」，輸入「刪除」確認。會刪除：御朱印紀錄、御朱印帳、Storage 照片與封面（`goshuin_photos/{uid}/`、`book_covers/{uid}/`）、`public_profiles/{uid}`、`users/{uid}`。
   - 會保留：`shared_shrines`、`custom_routes`（其他成員也看得到、可能也在用）。
   - 「users 已刪除、但還留有廣場資料／紀錄／帳本」的殘留帳號也會列在清單中（標示「成員資料已刪除」），一樣可以按「刪除資料」清掉。
   - 有項目失敗時會列出原因，通常是 Firestore／Storage 規則不允許管理員刪除他人資料；可再按一次重試。
2. 到 Firebase 主控台 **Authentication → Users** 刪除登入帳號（網頁沒有權限刪除）。**一定要做**，否則對方一登入就會自動重建 users 與廣場資料。

## 已知可再改善（尚未處理，皆非必要）

- 舊程式曾把同名社寺的座標套到另一縣的紀錄上。編輯表單的「地圖位置」欄會用紅字提醒，按「重新選擇地點」即可修正（也會順便補上正確的 placeId）。
- 地圖搜尋、紀錄表單「重新選擇地點」、自訂路線站點搜尋三處都有「先查內建清單、停止打字後再查 Google、合併去重複」的相似程式，可合併成 map.js 的一個共用函式（約可省 30 行）。
- 選取路線時，每次資料更新都會重新把地圖縮放到整條路線（fitBounds），使用者手動拖曳的位置會被重設。
- google.maps.Marker 已被 Google 標為 deprecated（尚無停用日期），map.js 兩處標記之後可改 AdvancedMarkerElement（需建立 Map ID）。
- 若不需要社群／管理員功能，可整塊移除（auth / admin / social 的對應部分）。
