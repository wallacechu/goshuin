// 共用狀態：整個程式「共同需要的資料」都集中放在這個 state 物件裡
// （【2-2 新增檔案】原本這些資料是散落在 app.js 開頭的一堆變數，
//   其他模組要用還得靠 getState / setState 一層層傳遞。）
//
// 使用方式：在任何檔案裡寫  import { state } from "./state.js";
//   讀取：state.records        寫入：state.records = 新資料
// 因為所有檔案拿到的是「同一個」state 物件，所以任何地方改了，大家看到的都會是最新的。

export const state = {
  // ---------- 登入與使用者 ----------
  currentAuthUser: null,                                        // 目前登入的 Firebase Auth 使用者物件
  currentUserProfile: { uid: "", displayName: "", email: "", role: "member" }, // 目前使用者在 Firestore users 的資料與角色
  allUsersMap: new Map(),                                       // 管理員用：所有成員 uid -> 使用者資料對照表

  // ---------- 從雲端同步下來的資料 ----------
  publicProfiles: [],        // 社群公開巡禮牆資料列表
  records: [],               // 御朱印紀錄列表
  sharedShrines: [],         // 社群共享的社寺地點列表
  books: [],                 // 御朱印帳列表
  customRoutes: [],          // 使用者建立的自訂路線列表
  sharedShrinesLoaded: false, // 共享社寺是否已從雲端載入第一次（舊資料補救要等它）
  recordsLoaded: false,       // 御朱印紀錄是否已從雲端載入第一次（舊資料補救要等它）
  presetPlacesLoaded: false,  // 管理員工具存在雲端的內建社寺 placeId／座標是否已載入（補 placeId 要等它）
  customRoutesLoaded: false,  // 【placeId】自訂路線是否已從雲端載入第一次（補 placeId 要等它）

  // ---------- 建立/編輯自訂路線時的暫存資料 ----------
  draftRouteStops: [],             // 暫存站點清單
  customStopSearchCandidates: [],  // 站點搜尋候選結果
  customStopSearchTimer: null,     // 站點搜尋防抖計時器

  // ---------- 目前的篩選與排序選擇 ----------
  selectedBookFilter: "ALL_BOOKS",  // 篩選的御朱印帳 ID（ALL_BOOKS / UNASSIGNED / 特定帳本 ID）
  selectedMemberFilter: "MINE",     // 篩選的成員範圍（MINE / ALL_MEMBERS / 特定 uid）
  selectedRouteId: null,            // 目前在地圖上顯示連線的路線 ID
  activeRegion: "ALL",              // 目前選取的日本地區篩選
  sortKey: "visitDate",             // 總表排序欄位
  sortAsc: false,                   // 總表排序方向（false 為降冪）
  returnToRecordModalAfterBookSave: false, // 從御朱印表單跳去帳本視窗，存檔後是否返回

  // ---------- Google 地圖相關 ----------
  gMap: null,                  // Google Map 實例
  gMarkers: [],                // 地圖上的標記陣列
  routePolyline: null,         // 路線連線折線實例
  routeDistanceMarkers: [],    // 路線站間距離標籤陣列
  activeInfoWindow: null,      // 目前開啟的資訊視窗
  mapScriptLoaded: false,      // Google Maps 腳本是否已載入
  currentSearchCandidates: [], // 地圖搜尋候選地點列表

  // ---------- 照片編輯狀態（app.js 在啟動時會放進來）----------
  photoEditStates: null
};
