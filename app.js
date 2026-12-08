// 日本御朱印雲端地圖與收集總表 - 啟動檔：只負責把各模組接起來並啟動。
// 各檔案負責什麼，見專案文件〈程式架構說明〉第 2 節。

import { createPhotoEditorModule } from "./photo-editor.js";
import { createMapModule } from "./map.js";
import { createBooksModule } from "./books.js";
import { createBookFlipModule } from "./book-flip.js";
import { createRoutesModule } from "./routes.js";
import { createRecordsModule } from "./records.js";
import { createAchievementsPageModule } from "./achievements-page.js";
import { createSocialModule } from "./social.js";
import { createAdminModule } from "./admin.js";
import { createAdminToolsModule } from "./admin-tools.js";
import { createExportModule } from "./export.js";
import { createListenersModule } from "./listeners.js";
import { createAuthModule } from "./auth.js";
import { createUiModule } from "./ui.js";
import { state } from "./state.js";
import { startUpdateCheck } from "./update-check.js";

// deps 只傳「定義在別的模組裡」的函式；shared.js、utils.js 的函式由各模組自己 import。
// 寫成 (...args) => xxx(...args) 的，是因為那個函式要等後面的模組建立完才存在，用到時才去找。

// ==========================================
// 1. 照片編輯器（御朱印照片 record 與御朱印帳封面 book 共用）
// ==========================================
const { photoEditStates, initPhotoEditor, exportEditedPhoto, loadPhotoFile } = createPhotoEditorModule();
state.photoEditStates = photoEditStates; // 放進 state，讓 books / records 模組讀得到

// ==========================================
// 2. 各功能模組
// ==========================================
const { renderBooksShelf, populateBookSelectOptions, renderBooksManageList } = createBooksModule({
  initPhotoEditor,
  exportEditedPhoto,
  loadPhotoFile,
  renderTable: (...args) => renderTable(...args)
});

createBookFlipModule(); // 御朱印帳翻頁瀏覽（書架封面點進去）

const mapController = createMapModule({
  renderRoutesPanel: (...args) => window.renderRoutesPanel(...args),
  renderShrineList: (...args) => window.renderShrineList(...args)
});

const { renderRoutesPanel, renderCustomStopsPicker } = createRoutesModule();

const { getFilteredRecords, renderTable } = createRecordsModule({
  mapController,
  populateBookSelectOptions,
  initPhotoEditor,
  exportEditedPhoto,
  loadPhotoFile
});

const { renderAchievements } = createAchievementsPageModule();

const { syncMyPublicProfileNow, renderCommunityShowcase } = createSocialModule();

// ==========================================
// 3. 帳號、監聽、匯出、畫面操作
// ==========================================
const { renderAdminUsersList } = createAdminModule({
  syncMyPublicProfileNow,
  applyRoleUI: (...args) => applyRoleUI(...args)
});

createAdminToolsModule({ loadGoogleMapsOnce: mapController.loadGoogleMapsOnce });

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
  renderBooksShelf,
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
window.clearSelectedRoute = mapController.clearSelectedRoute;
window.focusAndOpenShrine = mapController.focusAndOpenShrine;
window.renderRoutesPanel = renderRoutesPanel;
window.renderTable = renderTable;

// ==========================================
// 5. 啟動
// ==========================================
initStaticUI(); // 初始化下拉選單、預設日期、PWA 顯示模式
startAuthWatcher(); // 開始監聽登入狀態（登入後會自動載入資料與地圖）
startUpdateCheck(); // 網站有新版本時在畫面上方提示（update-check.js）
