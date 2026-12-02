// 日本御朱印雲端地圖與收集總表 - 啟動檔（只負責「組裝各模組」與「啟動」）
//
// 【2-3 修改】原本 1000 行的 app.js 已拆成下列檔案，這裡只剩把它們接起來：
//   state.js      共用資料狀態            utils.js     共用小工具（跳脫字元、本地日期）
//   shared.js     社寺/路線合併、距離計算、可見紀錄、共享社寺儲存
//   ui.js         分頁切換、社寺清單、關閉視窗等畫面操作
//   auth.js       登入登出、角色畫面、成員篩選
//   listeners.js  Firestore 即時監聽
//   admin.js      個人資料、管理員成員管理
//   export.js     CSV / JSON 匯出匯入
//   map.js / books.js / records.js / routes.js / social.js / photo-editor.js  各功能模組
//
// 想改某個功能時，只需要看對應的那個檔案。

import { createPhotoEditorModule } from "./photo-editor.js";
import { createMapModule } from "./map.js";
import { createBooksModule } from "./books.js";
import { createRoutesModule } from "./routes.js";
import { createRecordsModule } from "./records.js";
import { createSocialModule } from "./social.js";
import { createAdminModule } from "./admin.js";
import { createExportModule } from "./export.js";
import { createListenersModule } from "./listeners.js";
import { createAuthModule } from "./auth.js";
import { createUiModule } from "./ui.js";
import { state } from "./state.js";
import {
  getAllShrines,
  getAllRoutes,
  calculateDistanceKm,
  formatDistanceText,
  getVisibleMemberRecords,
  isShrineCollected,
  ensureSharedShrineSaved
} from "./shared.js";

// 註：下面有些參數寫成 (...args) => xxx(...args)，是因為那個函式要等後面的模組建立完才存在，
// 這樣寫可以「用到的時候才去找」，避免順序問題。

// ==========================================
// 1. 照片編輯器（御朱印照片 record 與御朱印帳封面 book 共用）
// ==========================================
const { photoEditStates, initPhotoEditor, renderEditedImageToDataUrl } = createPhotoEditorModule();
state.photoEditStates = photoEditStates; // 放進 state，讓 books / records 模組讀得到

// ==========================================
// 2. 各功能模組
// ==========================================
const { renderBooksShelf, populateBookSelectOptions, renderBooksManageList } = createBooksModule({
  getVisibleMemberRecords,
  initPhotoEditor,
  renderEditedImageToDataUrl,
  renderTable: (...args) => renderTable(...args)
});

const mapController = createMapModule({
  getAllRoutes,
  getAllShrines,
  getVisibleMemberRecords,
  isShrineCollected,
  calculateDistanceKm,
  formatDistanceText,
  renderRoutesPanel: (...args) => window.renderRoutesPanel(...args),
  renderShrineList: (...args) => window.renderShrineList(...args)
});

const { renderRoutesPanel, renderCustomStopsPicker } = createRoutesModule({
  getAllShrines,
  getAllRoutes,
  getVisibleMemberRecords,
  ensureSharedShrineSaved,
  calculateDistanceKm,
  formatDistanceText,
  mapController,
  closeModal: (...args) => window.closeModal(...args)
});

const { getFilteredRecords, renderTable } = createRecordsModule({
  getAllShrines,
  mapController,
  getVisibleMemberRecords,
  ensureSharedShrineSaved,
  populateBookSelectOptions,
  initPhotoEditor,
  renderEditedImageToDataUrl,
  closeModal: (...args) => window.closeModal(...args)
});

const { syncMyPublicProfileNow, renderAchievements, renderCommunityShowcase } = createSocialModule({
  getAllRoutes,
  closeModal: (...args) => window.closeModal(...args)
});

// ==========================================
// 3. 帳號、監聽、匯出、畫面操作
// ==========================================
const { renderAdminUsersList } = createAdminModule({
  syncMyPublicProfileNow,
  loadGoogleMapsOnce: mapController.loadGoogleMapsOnce, // 【placeId】查詢工具需要 Google 地圖
  applyRoleUI: (...args) => applyRoleUI(...args)
});

createExportModule({ getFilteredRecords });

const { startListeners, cleanupListeners } = createListenersModule({
  mapController,
  renderBooksShelf,
  renderBooksManageList,
  populateBookSelectOptions,
  renderTable,
  renderRoutesPanel,
  renderCustomStopsPicker,
  renderAchievements,
  renderCommunityShowcase,
  syncMyPublicProfileNow,
  renderAdminUsersList,
  rebuildMemberFilterOptions: (...args) => rebuildMemberFilterOptions(...args)
});

const { startAuthWatcher, applyRoleUI, rebuildMemberFilterOptions } = createAuthModule({
  mapController,
  renderTable,
  cleanupListeners,
  startListeners
});

const { initStaticUI } = createUiModule({
  mapController,
  renderTable,
  renderRoutesPanel,
  renderAchievements,
  renderCommunityShowcase
});

// ==========================================
// 4. 掛載 HTML inline 事件（onclick 等）會呼叫的 window 函式
//    （其餘 window 函式由各模組在建立時自己掛載）
// ==========================================
window.selectRegion = mapController.selectRegion;
window.handleMapSearchInput = mapController.handleMapSearchInput;
window.executeMapSearch = mapController.executeMapSearch;
window.clearMapSearch = mapController.clearMapSearch;
window.selectSearchCandidate = mapController.selectSearchCandidate;
window.clearSelectedRoute = mapController.clearSelectedRoute;
window.focusAndOpenShrine = mapController.focusAndOpenShrine;
window.renderRoutesPanel = renderRoutesPanel;
window.renderTable = renderTable;

// ==========================================
// 5. 啟動
// ==========================================
initStaticUI(); // 初始化下拉選單、預設日期、PWA 顯示模式
startAuthWatcher(); // 開始監聽登入狀態（登入後會自動載入資料與地圖）
