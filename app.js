// 日本御朱印雲端地圖與收集總表 - 主應用程式邏輯（已移除照片裁切功能）

import {
  auth,
  db,
  storage,
  GOOGLE_MAPS_API_KEY,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  ref,
  uploadString,
  getDownloadURL
} from "./firebase.js";

import {
  PREFECTURES,
  PRESET_SHRINES,
  BUILTIN_ROUTES,
  CLASSIC_LANDMARKS,
  REGION_VIEWS
} from "./data.js";

// 【修改】共用小工具改由 utils.js 提供（escapeHtml、escapeJs 已從本檔移出；新增 getTodayLocal）
import { escapeHtml, escapeJs, getTodayLocal } from "./utils.js";

// 【2-2 新增】共用狀態
import { state } from "./state.js";

import { createMapModule } from "./map.js";
import { createPhotoEditorModule } from "./photo-editor.js";
import { createBooksModule } from "./books.js";
import { createRoutesModule } from "./routes.js";
import { createRecordsModule } from "./records.js";
import { createSocialModule } from "./social.js";

// ==========================================
// 1. 系統執行狀態變數
// ==========================================
// 【2-2 修改】共用資料（登入者、紀錄、帳本、地圖狀態等）已搬到 state.js，
// 本檔改成用 state.xxx 讀寫，例如 state.records、state.gMap。
// 下面這些只有 app.js 自己會用到，所以留在這裡：
let authMode = "login"; // 登入表單模式（"login" 或 "register"）
let unsubscribeRecords = null; // 御朱印紀錄即時監聽取消函式
let unsubscribeSharedShrines = null; // 共享社寺即時監聽取消函式
let unsubscribeBooks = null; // 御朱印帳即時監聽取消函式
let unsubscribeRoutes = null; // 自訂路線即時監聽取消函式
let unsubscribeUsers = null; // 成員清單即時監聽取消函式
let unsubscribePublicProfiles = null; // 公開巡禮資料即時監聽取消函式
let showcaseSyncTimer = null; // 同步公開巡禮資料延遲計時器

// 初始化照片編輯器模組（御朱印照片 record 與御朱印帳封面 book 共用，已移除裁切功能）
const photoEditor = createPhotoEditorModule();
const {
  photoEditStates,
  initPhotoEditor,
  renderEditedImageToDataUrl
} = photoEditor;

// 【2-2 新增】照片編輯狀態也放進 state，讓 books / records 模組讀得到
state.photoEditStates = photoEditStates;

// 初始化御朱印帳模組並注入所需狀態與工具函式
const booksModule = createBooksModule({
  db,
  storage,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  ref,
  uploadString,
  getDownloadURL,
  // 【2-2 修改】直接共用 state，不再逐項列出（階段 B 會再改成讓模組自己 import）
  getState: () => state,
  setState: (patch) => Object.assign(state, patch),
  getVisibleMemberRecords,
  initPhotoEditor,
  renderEditedImageToDataUrl,
  renderTable: (...args) => renderTable(...args),
  escapeHtml,
  escapeJs
});

const {
  renderBooksShelf,
  populateBookSelectOptions,
  renderBooksManageList
} = booksModule;

// ==========================================
// 2. 社寺與路線資料整合、距離計算
// ==========================================

// 合併內建社寺與社群共享社寺（同名時以共享資料補充/覆蓋，並標記刪除權限）
function getAllShrines() {
  const merged = PRESET_SHRINES.map((s) => ({ ...s, isShared: false }));
  state.sharedShrines.forEach((sh) => {
    if (!sh.name || typeof sh.lat !== "number" || typeof sh.lng !== "number") return;
    const idx = merged.findIndex((m) => m.name === sh.name);
    const sharedObj = {
      name: sh.name,
      kind: sh.kind || "社寺",
      pref: sh.pref || "東京都",
      region: sh.region || "關東",
      lat: sh.lat,
      lng: sh.lng,
      address: sh.address || `${sh.pref || "日本"}（${sh.kind || "社寺"}）`,
      info: sh.info || "社群成員新增之神社・神宮・寺廟。",
      isShared: true,
      sharedId: sh.id,
      ownerUid: sh.ownerUid || "",
      canDeleteShared: state.currentUserProfile.role === "admin" || sh.ownerUid === state.currentAuthUser?.uid
    };
    if (idx >= 0) {
      merged[idx] = { ...merged[idx], ...sharedObj };
    } else {
      merged.push(sharedObj);
    }
  });
  return merged;
}

// 合併內建路線與所有成員的自訂路線
function getAllRoutes() {
  const visibleCustom = state.customRoutes.map((r) => ({
    ...r,
    isCustom: true,
    canModify: state.currentUserProfile.role === "admin" || r.ownerUid === state.currentAuthUser?.uid
  }));
  return [...BUILTIN_ROUTES, ...visibleCustom];
}

// 使用 Haversine 公式計算兩組經緯度之間的直線距離（公里）
function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

// 將公里數格式化為公尺（小於 1 km）或公里（1 位小數）
function formatDistanceText(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

// ==========================================
// 3. 各功能模組初始化與全域掛載
// ==========================================
const mapController = createMapModule({
  GOOGLE_MAPS_API_KEY,
  PREFECTURES,
  PRESET_SHRINES,
  REGION_VIEWS,
  // 【2-2 修改】直接共用 state，不再逐項列出
  getContext: () => state,
  setContext: (patch) => Object.assign(state, patch),
  getAllRoutes,
  getAllShrines,
  getVisibleMemberRecords,
  isShrineCollected,
  calculateDistanceKm,
  formatDistanceText,
  // 【2-1 修改】已移除 escapeHtml、escapeJs（map.js 自己引入）
  // 以及 openAddFromMap、deleteSharedShrineById（HTML 按鈕直接呼叫 window 上的函式，map.js 用不到）
  renderRoutesPanel: (...args) => window.renderRoutesPanel(...args),
  renderShrineList: (...args) => window.renderShrineList(...args)
});

const routesModule = createRoutesModule({
  db,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  PRESET_SHRINES,
  // 【2-2 修改】直接共用 state，不再逐項列出（階段 B 會再改成讓模組自己 import）
  getState: () => state,
  setState: (patch) => Object.assign(state, patch),
  getAllShrines,
  getAllRoutes,
  getVisibleMemberRecords,
  ensureSharedShrineSaved,
  calculateDistanceKm,
  formatDistanceText,
  mapController,
  closeModal: (...args) => window.closeModal(...args),
  escapeHtml,
  escapeJs
});

const {
  renderRoutesPanel,
  renderCustomStopsPicker
} = routesModule;

const recordsModule = createRecordsModule({
  db,
  storage,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  ref,
  uploadString,
  getDownloadURL,
  PREFECTURES,
  // 【2-2 修改】直接共用 state，不再逐項列出（階段 B 會再改成讓模組自己 import）
  getState: () => state,
  getAllShrines,
  getVisibleMemberRecords,
  ensureSharedShrineSaved,
  populateBookSelectOptions,
  initPhotoEditor,
  renderEditedImageToDataUrl,
  closeModal: (...args) => window.closeModal(...args),
  escapeHtml,
  escapeJs
});

const {
  getFilteredRecords,
  renderTable
} = recordsModule;

const socialModule = createSocialModule({
  db,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  CLASSIC_LANDMARKS,
  // 【2-2 修改】直接共用 state，不再逐項列出（階段 B 會再改成讓模組自己 import）
  getState: () => state,
  getAllRoutes,
  closeModal: (...args) => window.closeModal(...args),
  escapeHtml,
  escapeJs
});

const {
  syncMyPublicProfileNow,
  renderAchievements,
  renderCommunityShowcase
} = socialModule;

// 確保所有供 HTML inline 事件（onclick / oninput / onchange）呼叫的函式皆已掛載至 window
window.selectRegion = mapController.selectRegion;
window.handleMapSearchInput = mapController.handleMapSearchInput;
window.executeMapSearch = mapController.executeMapSearch;
window.clearMapSearch = mapController.clearMapSearch;
window.selectSearchCandidate = mapController.selectSearchCandidate;
window.clearSelectedRoute = mapController.clearSelectedRoute;
window.focusAndOpenShrine = mapController.focusAndOpenShrine;
window.renderRoutesPanel = renderRoutesPanel;
window.renderTable = renderTable;
// 【2-1 修改】已刪除 window.getFilteredRecords（HTML 沒有任何按鈕呼叫它，匯出功能直接使用本檔內的 getFilteredRecords）

// ==========================================
// 4. 介面模式、初始化與 Firebase 登入驗證
// ==========================================

// 依據目前是否處於 PWA 獨立視窗（standalone）模式切換 body class
function applyPlatformHeaderMode() {
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  document.body.classList.toggle("is-standalone", Boolean(isStandalone));
}

// 初始化下拉選單、預設日期、外部點擊收合與 PWA 顯示模式監聽（已移除裁切互動）
function initStaticUI() {
  const prefSelect = document.getElementById("prefecture");
  const prefFilter = document.getElementById("prefFilter");
  PREFECTURES.forEach((p) => {
    prefSelect.add(new Option(p, p));
    prefFilter.add(new Option(p, p));
  });
  // 【修改 #2】預設參拜日期改用本地時間，避免在日本早上變成前一天
  document.getElementById("visitDate").value = getTodayLocal();

  document.addEventListener("click", (e) => {
    const mapSearchBox = document.getElementById("mapSearchContainer");
    if (mapSearchBox && !mapSearchBox.contains(e.target)) {
      document.getElementById("mapSearchResults")?.classList.remove("open");
    }
    const customStopBox = document.getElementById("customStopSearchContainer");
    if (customStopBox && !customStopBox.contains(e.target)) {
      document.getElementById("customStopSearchDropdown")?.classList.remove("open");
    }
  });

  applyPlatformHeaderMode();
  const displayModeQuery = window.matchMedia?.("(display-mode: standalone)");
  if (displayModeQuery?.addEventListener) {
    displayModeQuery.addEventListener("change", applyPlatformHeaderMode);
  }
}

// 監聽 Firebase 登入狀態變化：未登入顯示 authGate，已登入載入資料與地圖
onAuthStateChanged(auth, async (user) => {
  cleanupListeners();

  if (!user) {
    state.currentAuthUser = null;
    state.currentUserProfile = { uid: "", displayName: "", email: "", role: "member" };
    state.allUsersMap = new Map();
    state.publicProfiles = [];
    state.records = [];
    state.sharedShrines = [];
    state.books = [];
    state.customRoutes = [];
    state.selectedRouteId = null;

    // 未登入時加上 not-logged-in 樣式，隱藏上方工具列，僅顯示登入畫面
    document.body.classList.add("not-logged-in");
    document.getElementById("authGate").style.display = "block";
    document.getElementById("appMain").style.display = "none";
    document.getElementById("bottomNav").style.display = "none";
    document.getElementById("syncStatusText").textContent = "請先登入以同步雲端資料";
    applyPlatformHeaderMode();
    return;
  }

  state.currentAuthUser = user;
  // 已登入時移除 not-logged-in 樣式，讓上方工具列依網頁版／PWA 模式正常顯示
  document.body.classList.remove("not-logged-in");
  document.getElementById("authGate").style.display = "none";
  document.getElementById("appMain").style.display = "block";
  document.getElementById("bottomNav").style.display = "grid";
  applyPlatformHeaderMode();

  await ensureUserDoc(user);
  applyRoleUI();

  subscribeBooksCollection();
  subscribeSharedShrinesCollection();
  subscribeCustomRoutesCollection();
  subscribeRecordsCollection();
  subscribePublicProfilesCollection();
  if (state.currentUserProfile.role === "admin") {
    subscribeUsersCollection();
  }

  mapController.loadGoogleMapsOnce();
});

// 確保登入者在 Firestore users 集合中有對應文件並更新頂部/選單顯示名稱與角色徽章
async function ensureUserDoc(user) {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  const fallbackName = user.displayName || (user.email ? user.email.split("@")[0] : "旅人");

  if (!snap.exists()) {
    const newProfile = {
      uid: user.uid,
      email: user.email || "",
      displayName: fallbackName,
      role: "member",
      createdAt: serverTimestamp()
    };
    await setDoc(userRef, newProfile);
    state.currentUserProfile = newProfile;
  } else {
    const data = snap.data();
    state.currentUserProfile = {
      uid: user.uid,
      email: user.email || data.email || "",
      displayName: data.displayName || fallbackName,
      role: data.role === "admin" ? "admin" : "member"
    };
  }

  document.getElementById("webUserName").textContent = state.currentUserProfile.displayName;
  document.getElementById("moreUserName").textContent = state.currentUserProfile.displayName;

  const isAdmin = state.currentUserProfile.role === "admin";
  const webBadge = document.getElementById("webUserRoleBadge");
  const moreBadge = document.getElementById("moreUserRoleBadge");
  webBadge.textContent = isAdmin ? "管理員" : "成員";
  webBadge.className = isAdmin ? "role-badge admin" : "role-badge";
  moreBadge.textContent = isAdmin ? "管理員" : "成員";
  moreBadge.className = isAdmin ? "role-badge admin" : "role-badge";
}

// 依據使用者角色（admin / member）顯示或隱藏管理功能與成員篩選器
function applyRoleUI() {
  const isAdmin = state.currentUserProfile.role === "admin";
  const memberFilter = document.getElementById("memberFilter");
  document.getElementById("webAdminUsersBtn").style.display = isAdmin ? "inline-block" : "none";
  document.getElementById("moreAdminUsersBtn").style.display = isAdmin ? "flex" : "none";
  memberFilter.style.display = isAdmin ? "inline-block" : "none";

  if (!isAdmin) {
    state.selectedMemberFilter = "MINE";
  } else if (state.selectedMemberFilter === "MINE") {
    state.selectedMemberFilter = "ALL_MEMBERS";
  }

  rebuildMemberFilterOptions();
  updateScopeHint();
}

// 重新建立管理員專用的成員篩選下拉選單選項
function rebuildMemberFilterOptions() {
  const memberFilter = document.getElementById("memberFilter");
  if (state.currentUserProfile.role !== "admin") return;

  const prev = memberFilter.value || state.selectedMemberFilter || "ALL_MEMBERS";
  memberFilter.innerHTML = `<option value="ALL_MEMBERS">全部成員紀錄</option>`;

  const optionsMap = new Map();
  state.allUsersMap.forEach((u, uid) => optionsMap.set(uid, u.displayName || u.email || uid));
  state.records.forEach((r) => {
    if (r.ownerUid && !optionsMap.has(r.ownerUid)) {
      optionsMap.set(r.ownerUid, r.ownerName || r.ownerUid);
    }
  });

  optionsMap.forEach((name, uid) => {
    memberFilter.add(new Option(`${name} 的紀錄`, uid));
  });

  memberFilter.value = Array.from(optionsMap.keys()).includes(prev) || prev === "ALL_MEMBERS" ? prev : "ALL_MEMBERS";
  state.selectedMemberFilter = memberFilter.value;
}

// 更新地圖上方目前檢視範圍的提示文字
function updateScopeHint() {
  const isAdmin = state.currentUserProfile.role === "admin";
  if (!isAdmin) {
    document.getElementById("mapScopeHint").textContent = "目前顯示：我的收集＋社群共享";
    return;
  }
  if (state.selectedMemberFilter === "ALL_MEMBERS") {
    document.getElementById("mapScopeHint").textContent = "管理員檢視：全部成員紀錄＋社群共享";
  } else {
    const targetName = state.allUsersMap.get(state.selectedMemberFilter)?.displayName || state.selectedMemberFilter;
    document.getElementById("mapScopeHint").textContent = `管理員檢視：${targetName} 的紀錄＋社群共享`;
  }
}

// ==========================================
// 5. Firestore 即時監聽與公開巡禮資料同步
// ==========================================

// 監聽 users 集合（僅管理員啟用）
function subscribeUsersCollection() {
  unsubscribeUsers = onSnapshot(collection(db, "users"), (snapshot) => {
    state.allUsersMap.clear();
    snapshot.forEach((docSnap) => {
      state.allUsersMap.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
    });
    rebuildMemberFilterOptions();
    renderTable();
    renderAdminUsersList();
  });
}

// 監聽 public_profiles 集合，更新社群成員展示牆（自己排在最前，其餘依徽章數排序）
function subscribePublicProfilesCollection() {
  unsubscribePublicProfiles = onSnapshot(collection(db, "public_profiles"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ uid: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => {
      if (a.uid === state.currentAuthUser?.uid) return -1;
      if (b.uid === state.currentAuthUser?.uid) return 1;
      return (b.badgeCount || 0) - (a.badgeCount || 0);
    });
    state.publicProfiles = list;
    renderCommunityShowcase();
  });
}

// 延遲同步目前使用者的公開巡禮統計與精選照片至 public_profiles
function scheduleSyncMyPublicProfile() {
  if (!state.currentAuthUser) return;
  clearTimeout(showcaseSyncTimer);
  showcaseSyncTimer = setTimeout(() => {
    syncMyPublicProfileNow().catch((err) => console.warn("同步公開巡禮資料略過：", err.message));
  }, 500);
}

// 監聽御朱印帳集合（管理員看全部，一般成員看自己的）
function subscribeBooksCollection() {
  if (!state.currentAuthUser) return;
  const qBooks = state.currentUserProfile.role === "admin"
    ? collection(db, "goshuin_books")
    : query(collection(db, "goshuin_books"), where("ownerUid", "==", state.currentAuthUser.uid));

  unsubscribeBooks = onSnapshot(qBooks, (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => (a.name || "").localeCompare(b.name || "", "zh-Hant"));
    state.books = list;

    if (state.selectedBookFilter !== "ALL_BOOKS" && state.selectedBookFilter !== "UNASSIGNED") {
      if (!state.books.some((b) => b.id === state.selectedBookFilter)) {
        state.selectedBookFilter = "ALL_BOOKS";
      }
    }

    renderBooksShelf();
    renderBooksManageList();
    populateBookSelectOptions();
    renderTable();
    scheduleSyncMyPublicProfile();
  });
}

// 監聽社群共享社寺集合
function subscribeSharedShrinesCollection() {
  unsubscribeSharedShrines = onSnapshot(collection(db, "shared_shrines"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    state.sharedShrines = list;
    mapController.renderMapMarkers();
    window.renderShrineList();
    renderRoutesPanel();
    renderCustomStopsPicker();
  });
}

// 監聽自訂路線集合
function subscribeCustomRoutesCollection() {
  unsubscribeRoutes = onSnapshot(collection(db, "custom_routes"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => (a.title || "").localeCompare(b.title || "", "zh-Hant"));
    state.customRoutes = list;

    if (state.selectedRouteId && !getAllRoutes().some((r) => r.id === state.selectedRouteId)) {
      state.selectedRouteId = null;
    }

    mapController.renderMapMarkers();
    window.renderShrineList();
    renderRoutesPanel();
    renderAchievements();
    scheduleSyncMyPublicProfile();
  });
}

// 監聽御朱印紀錄集合並更新統計、地圖與列表畫面
function subscribeRecordsCollection() {
  if (!state.currentAuthUser) return;
  const qRecords = state.currentUserProfile.role === "admin"
    ? collection(db, "goshuin_records")
    : query(collection(db, "goshuin_records"), where("ownerUid", "==", state.currentAuthUser.uid));

  unsubscribeRecords = onSnapshot(
    qRecords,
    (snapshot) => {
      const list = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      state.records = list;
      document.getElementById("syncStatusText").textContent =
        `雲端已同步（${state.currentUserProfile.displayName}・共 ${state.records.length} 筆紀錄）`;

      if (state.currentUserProfile.role === "admin") {
        rebuildMemberFilterOptions();
      }
      renderBooksShelf();
      mapController.renderMapMarkers();
      window.renderShrineList();
      renderRoutesPanel();
      renderTable();
      renderAchievements();
      scheduleSyncMyPublicProfile();
    },
    (error) => {
      console.error("讀取雲端紀錄失敗：", error);
      document.getElementById("syncStatusText").textContent = `同步錯誤：${error.message}`;
    }
  );
}

// 登出或切換帳號時取消所有 Firestore 即時監聽並清除同步計時器
function cleanupListeners() {
  if (unsubscribeRecords) { unsubscribeRecords(); unsubscribeRecords = null; }
  if (unsubscribeSharedShrines) { unsubscribeSharedShrines(); unsubscribeSharedShrines = null; }
  if (unsubscribeBooks) { unsubscribeBooks(); unsubscribeBooks = null; }
  if (unsubscribeRoutes) { unsubscribeRoutes(); unsubscribeRoutes = null; }
  if (unsubscribeUsers) { unsubscribeUsers(); unsubscribeUsers = null; }
  if (unsubscribePublicProfiles) { unsubscribePublicProfiles(); unsubscribePublicProfiles = null; }
  clearTimeout(showcaseSyncTimer);
}

// ==========================================
// 6. 共享社寺與成員篩選
// ==========================================

// 若新地點不在內建或共享清單中，自動寫入 shared_shrines 供社群共享
async function ensureSharedShrineSaved({ name, pref, kind = "社寺", lat, lng, address = "", info = "" }) {
  const cleanName = (name || "").trim();
  if (!cleanName || typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
    return;
  }
  const inPreset = PRESET_SHRINES.some((s) => s.name === cleanName);
  const existingShared = state.sharedShrines.find((s) => s.name === cleanName);
  if (inPreset || existingShared) return;

  const docId = `shrine_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, "shared_shrines", docId), {
    name: cleanName,
    kind: kind || "社寺",
    pref: pref || "東京都",
    region: mapRegionFromPref(pref || "東京都"),
    lat,
    lng,
    address: address || `${pref || "日本"}（${kind || "社寺"}）`,
    info: info || "由巡禮成員新增的神社・神宮・寺廟地點。",
    ownerUid: state.currentAuthUser?.uid || "",
    ownerName: state.currentUserProfile.displayName || "旅人",
    createdAt: serverTimestamp()
  });
}

// 依都道府縣名稱推算所屬日本大區
function mapRegionFromPref(pref) {
  if (["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県"].includes(pref)) return "北海道・東北";
  if (["茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県"].includes(pref)) return "關東";
  if (["新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県"].includes(pref)) return "中部";
  if (["三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県"].includes(pref)) return "關西";
  if (["鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県", "香川県", "愛媛県", "高知県"].includes(pref)) return "中國・四國";
  return "九州・沖繩";
}

// 刪除社群共享的社寺地點
window.deleteSharedShrineById = async function (sharedId) {
  if (!sharedId) return;
  if (!confirm("確定要從社群地圖資料庫移除此地點嗎？（內建神社不受影響）")) return;
  try {
    await deleteDoc(doc(db, "shared_shrines", sharedId));
    if (state.activeInfoWindow) state.activeInfoWindow.close();
  } catch (err) {
    alert(`移除地點失敗：${err.message}`);
  }
};

// 取得目前檢視範圍內可見的御朱印紀錄
function getVisibleMemberRecords() {
  if (state.currentUserProfile.role !== "admin") {
    return state.records.filter((r) => r.ownerUid === state.currentAuthUser?.uid);
  }
  if (state.selectedMemberFilter === "ALL_MEMBERS") {
    return state.records;
  }
  return state.records.filter((r) => r.ownerUid === state.selectedMemberFilter);
}

// 管理員切換成員篩選時更新地圖、社寺清單與總表
window.onMemberFilterChange = function () {
  state.selectedMemberFilter = document.getElementById("memberFilter").value;
  updateScopeHint();
  mapController.renderMapMarkers();
  window.renderShrineList();
  renderTable();
};

// 判斷指定社寺在目前可見紀錄中是否已收集
function isShrineCollected(name) {
  return getVisibleMemberRecords().some((r) => r.shrineName === name);
}

// ==========================================
// 7. 社寺快速清單渲染與總表排序
// ==========================================

// 渲染地圖下方社寺快速點選晶片
window.renderShrineList = function renderShrineList() {
  const grid = document.getElementById("quickShrineGrid");
  if (!grid) return;

  const filterText = (document.getElementById("mapShrineSearch")?.value || "").trim().toLowerCase();
  const activeRoute = getAllRoutes().find((r) => r.id === state.selectedRouteId) || null;
  const routeStopSet = new Set(activeRoute ? activeRoute.stops : []);

  const list = getAllShrines().filter((s) => {
    const matchRegion = state.activeRegion === "ALL" || s.region === state.activeRegion || routeStopSet.has(s.name);
    const matchText = !filterText || s.name.toLowerCase().includes(filterText) || s.pref.toLowerCase().includes(filterText);
    return matchRegion && matchText;
  });

  grid.innerHTML = list.map((s) => {
    const collected = isShrineCollected(s.name);
    const inRoute = routeStopSet.has(s.name);
    const delBtn = s.isShared && s.canDeleteShared
      ? `<span class="shrine-chip-del" onclick="event.stopPropagation(); deleteSharedShrineById('${escapeJs(s.sharedId)}')">移除</span>`
      : "";

    return `
      <div class="shrine-chip ${collected ? "collected" : ""} ${inRoute ? "route-highlight" : ""}" onclick="focusAndOpenShrine('${escapeJs(s.name)}')">
        <div class="shrine-chip-top">
          <span class="shrine-chip-name">${collected ? "★ " : ""}${inRoute ? "【路線】" : ""}${escapeHtml(s.name)}</span>
          ${delBtn}
        </div>
        <div class="shrine-chip-sub">
          <span>${escapeHtml(s.pref)}・${escapeHtml(s.kind || "社寺")}</span>
          <span>${collected ? "已收集" : "未收集"}</span>
        </div>
      </div>
    `;
  }).join("");
};

// 切換總表欄位排序方式
window.toggleSort = function (key) {
  if (state.sortKey === key) state.sortAsc = !state.sortAsc;
  else {
    state.sortKey = key;
    state.sortAsc = true;
  }
  renderTable();
};

// ==========================================
// 8. 帳號與成員角色管理視窗
// ==========================================

// 開啟使用說明視窗
window.openGuideModal = function () {
  document.getElementById("guideModal").classList.add("open");
};

// 開啟手機版「更多」功能選單
window.openMoreMenuModal = function () {
  document.getElementById("moreMenuModal").classList.add("open");
};

// 開啟個人資料設定視窗
window.openProfileModal = function () {
  document.getElementById("profileEmailInput").value = state.currentUserProfile.email || "";
  document.getElementById("profileNameInput").value = state.currentUserProfile.displayName || "";
  document.getElementById("profileModal").classList.add("open");
};

// 儲存更新後的顯示名稱（同步 Auth、users 文件與公開巡禮資料）
window.saveProfileName = async function () {
  if (!state.currentAuthUser) return;
  const newName = document.getElementById("profileNameInput").value.trim();
  if (!newName) {
    alert("請輸入顯示名稱");
    return;
  }

  try {
    await updateProfile(state.currentAuthUser, { displayName: newName });
    await updateDoc(doc(db, "users", state.currentAuthUser.uid), { displayName: newName });
    state.currentUserProfile.displayName = newName;
    document.getElementById("webUserName").textContent = newName;
    document.getElementById("moreUserName").textContent = newName;
    await syncMyPublicProfileNow();
    closeModal("profileModal");
  } catch (err) {
    alert(`更新名稱失敗：${err.message}`);
  }
};

// 開啟管理員成員角色管理視窗
window.openAdminUsersModal = function () {
  if (state.currentUserProfile.role !== "admin") return;
  renderAdminUsersList();
  document.getElementById("adminUsersModal").classList.add("open");
};

// 渲染成員角色清單
function renderAdminUsersList() {
  const wrap = document.getElementById("adminUsersList");
  if (!wrap) return;
  const usersArr = Array.from(state.allUsersMap.values());
  wrap.innerHTML = usersArr.map((u) => {
    const isSelf = u.uid === state.currentAuthUser?.uid;
    return `
      <div class="member-row">
        <div>
          <div><strong>${escapeHtml(u.displayName || "未命名")}</strong> ${isSelf ? `<span class="tag">你</span>` : ""}</div>
          <div style="font-size:11px; color:var(--muted);">${escapeHtml(u.email || u.uid)}</div>
        </div>
        <select onchange="changeUserRole('${escapeJs(u.uid)}', this.value)" style="width:auto; padding:6px 8px; font-size:12px;">
          <option value="member" ${u.role !== "admin" ? "selected" : ""}>member</option>
          <option value="admin" ${u.role === "admin" ? "selected" : ""}>admin</option>
        </select>
      </div>
    `;
  }).join("");
}

// 變更成員角色（member / admin）
window.changeUserRole = async function (targetUid, newRole) {
  if (state.currentUserProfile.role !== "admin") return;
  try {
    await updateDoc(doc(db, "users", targetUid), { role: newRole });
    if (targetUid === state.currentAuthUser.uid) {
      state.currentUserProfile.role = newRole;
      applyRoleUI();
    }
  } catch (err) {
    alert(`更新角色失敗：${err.message}`);
  }
};

// ==========================================
// 9. 匯出匯入、帳密/Google 登入、分頁切換與工具函式
// ==========================================

// 匯出目前篩選後的御朱印紀錄為 UTF-8 BOM CSV 檔
window.exportCSV = function () {
  const rows = getFilteredRecords();
  const headers = ["神社/寺廟", "所屬御朱印帳", "記錄成員", "都道府縣", "參拜日期", "御朱印種類", "初穗料", "參拜筆記"];
  const lines = [
    headers.join(","),
    ...rows.map((r) => [
      r.shrineName, r.bookName, r.ownerDisplay, r.prefecture, r.visitDate, r.goshuinType, r.fee ?? 0, r.notes || ""
    ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","))
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `goshuin_${getTodayLocal()}.csv`; // 【修改 #2】檔名日期改用本地時間
  a.click();
};

// 匯出目前篩選後的御朱印紀錄為 JSON 檔
window.exportJSON = function () {
  const rows = getFilteredRecords();
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `goshuin_${getTodayLocal()}.json`; // 【修改 #2】檔名日期改用本地時間
  a.click();
};

// 匯入 JSON 備份檔至目前登入者的 Firestore 紀錄
window.importJSONToCloud = async function (event) {
  const file = event.target.files?.[0];
  if (!file || !state.currentAuthUser) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data)) throw new Error("格式不正確");

    for (const item of data) {
      if (!item.shrineName) continue;
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await setDoc(doc(db, "goshuin_records", id), {
        shrineName: String(item.shrineName),
        prefecture: PREFECTURES.includes(item.prefecture) ? item.prefecture : "東京都",
        bookId: "",
        visitDate: item.visitDate || getTodayLocal(), // 【修改 #2】匯入資料沒有日期時，用本地今天
        goshuinType: item.goshuinType || "手寫直書",
        fee: Number(item.fee || 0),
        notes: item.notes || "",
        photoUrl: item.photoUrl || "",
        ownerUid: state.currentAuthUser.uid,
        ownerName: state.currentUserProfile.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    alert(`已匯入 ${data.length} 筆資料至雲端！`);
  } catch (err) {
    alert(`匯入失敗：${err.message}`);
  } finally {
    event.target.value = "";
  }
};

// 切換登入與註冊表單模式
window.switchAuthMode = function (mode) {
  authMode = mode;
  document.getElementById("tabAuthLogin").classList.toggle("active", mode === "login");
  document.getElementById("tabAuthRegister").classList.toggle("active", mode === "register");
  document.getElementById("registerNameGroup").style.display = mode === "register" ? "block" : "none";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "登入" : "註冊並登入";
  document.getElementById("authErrorMsg").textContent = "";
};

// 處理 Email + 密碼登入或註冊
window.handleEmailAuth = async function (event) {
  event.preventDefault();
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const displayName = document.getElementById("authDisplayName").value.trim();
  const errEl = document.getElementById("authErrorMsg");
  errEl.textContent = "";

  try {
    if (authMode === "login") {
      await signInWithEmailAndPassword(auth, email, password);
    } else {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const finalName = displayName || email.split("@")[0];
      await updateProfile(cred.user, { displayName: finalName });
      await setDoc(doc(db, "users", cred.user.uid), {
        uid: cred.user.uid,
        email,
        displayName: finalName,
        role: "member",
        createdAt: serverTimestamp()
      });
    }
  } catch (err) {
    errEl.textContent = `驗證失敗：${err.message}`;
  }
};

// 【2-1 修改】已刪除「Google 彈窗登入」函式 handleGoogleLogin：
// 登入畫面沒有 Google 登入按鈕（只有帳號密碼），這段程式不會被執行到。

// 登出目前帳號
window.handleLogout = async function () {
  await signOut(auth);
};

// 切換主分頁（地圖、總表、成就徽章、社群巡禮）
window.switchTab = function (tab) {
  document.getElementById("pageMap").classList.toggle("active", tab === "map");
  document.getElementById("pageTable").classList.toggle("active", tab === "table");
  document.getElementById("pageAchievements").classList.toggle("active", tab === "achievements");
  document.getElementById("pageCommunity").classList.toggle("active", tab === "community");

  document.getElementById("tabMap").classList.toggle("active", tab === "map");
  document.getElementById("tabTable").classList.toggle("active", tab === "table");
  document.getElementById("tabAchievements").classList.toggle("active", tab === "achievements");
  document.getElementById("tabCommunity").classList.toggle("active", tab === "community");

  if (tab === "map") {
    mapController.loadGoogleMapsOnce();
    setTimeout(() => {
      if (state.gMap && window.google?.maps) {
        google.maps.event.trigger(state.gMap, "resize");
        mapController.renderMapMarkers();
      }
    }, 120);
  } else if (tab === "achievements") {
    renderAchievements();
  } else if (tab === "community") {
    renderCommunityShowcase();
  }
};

// 切換地圖下方顯示「社寺清單」或「巡禮路線」
window.switchMapBottomMode = function (mode) {
  const isShrines = mode === "shrines";
  document.getElementById("modeShrinesBtn").classList.toggle("active", isShrines);
  document.getElementById("modeRoutesBtn").classList.toggle("active", !isShrines);
  document.getElementById("shrinesPanel").style.display = isShrines ? "block" : "none";
  document.getElementById("routesPanel").style.display = isShrines ? "none" : "block";
  document.getElementById("mapShrineSearch").placeholder = isShrines ? "篩選下方社寺清單..." : "篩選朝聖之旅或路線...";

  if (!isShrines) {
    renderRoutesPanel();
  } else {
    window.renderShrineList();
  }
};

// 切換是否在 Google 地圖上顯示指定路線連線
window.toggleRouteOnMap = function (routeId) {
  if (state.selectedRouteId === routeId) {
    state.selectedRouteId = null;
  } else {
    state.selectedRouteId = routeId;
  }
  mapController.renderMapMarkers();
  renderRoutesPanel();
  window.renderShrineList();
};

// 關閉指定 Modal 視窗
window.closeModal = function (id) {
  if (id === "booksModal") {
    state.returnToRecordModalAfterBookSave = false;
  }
  document.getElementById(id).classList.remove("open");
};

// 啟動頁面初始化
initStaticUI();
