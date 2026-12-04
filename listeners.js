// Firestore 即時監聽模組：訂閱各集合，資料變動時更新 state 並重畫用到的畫面；延遲同步公開巡禮資料

import { db, collection, doc, query, where, onSnapshot } from "./firebase.js";
import { state } from "./state.js";
import { applyPresetPlaceOverrides } from "./data.js";
import { getAllRoutes, backfillMissingSharedShrines, resetBackfillFlag, isAdmin, isSingleBookFilter } from "./shared.js";

// 快照轉成陣列，每筆加上文件 id（idKey 預設為 id；public_profiles 用 uid）
function snapshotToList(snapshot, idKey = "id") {
  const list = [];
  snapshot.forEach((docSnap) => list.push({ [idKey]: docSnap.id, ...docSnap.data() }));
  return list;
}

// 依指定欄位的文字排序（中文）
const byText = (key) => (a, b) => (a[key] || "").localeCompare(b[key] || "", "zh-Hant");

// 建立「Firestore 即時監聽」模組。回傳 startListeners（登入後啟動）與 cleanupListeners（登出時取消）
export function createListenersModule(deps) {
  const {
    mapController, renderBooksShelf, renderBooksManageList, populateBookSelectOptions,
    renderTable, renderRoutesPanel, renderCustomStopsPicker, renderAchievements,
    renderCommunityShowcase, syncMyPublicProfileNow, rebuildMemberFilterOptions, renderAdminUsersList
  } = deps;

  const unsubscribers = []; // 各監聽的取消函式（登出時一次取消）
  let showcaseSyncTimer = null; // 同步公開巡禮資料的延遲計時器

  // 開始監聽；讀取失敗一律記到 console，onError 可另外處理畫面
  function listen(target, onData, errorLabel, onError) {
    unsubscribers.push(onSnapshot(target, onData, (error) => {
      console.error(`${errorLabel}：`, error);
      if (onError) onError(error);
    }));
  }

  // 管理員看全部，一般成員只看自己的
  function ownedQuery(collectionName) {
    const col = collection(db, collectionName);
    return isAdmin() ? col : query(col, where("ownerUid", "==", state.currentAuthUser.uid));
  }

  // 地圖標記、社寺清單、路線面板：社寺、紀錄、路線有變動時要一起重畫
  function refreshPlaceViews() {
    mapController.renderMapMarkers();
    window.renderShrineList();
    renderRoutesPanel();
  }

  // 資料變動後延遲 0.5 秒同步自己的公開巡禮資料（連續變動只同步一次）
  function scheduleSyncMyPublicProfile() {
    if (!state.currentAuthUser) return;
    clearTimeout(showcaseSyncTimer);
    showcaseSyncTimer = setTimeout(() => {
      syncMyPublicProfileNow().catch((err) => console.warn("同步公開巡禮資料略過：", err.message));
    }, 500);
  }

  // 成員清單（只有管理員會監聽）
  function subscribeUsers() {
    listen(collection(db, "users"), (snapshot) => {
      state.allUsersMap.clear();
      snapshotToList(snapshot).forEach((u) => state.allUsersMap.set(u.id, u));
      rebuildMemberFilterOptions();
      renderTable();
      renderBooksShelf(); // 書架的帳本擁有者名稱要用成員清單，成員清單比帳本晚到時要重畫
      renderAdminUsersList();
    }, "讀取成員清單失敗");
  }

  // 巡禮廣場名片：自己排在最前，其餘依徽章數排序
  function subscribePublicProfiles() {
    listen(collection(db, "public_profiles"), (snapshot) => {
      const myUid = state.currentAuthUser?.uid;
      state.publicProfiles = snapshotToList(snapshot, "uid").sort((a, b) => {
        if (a.uid === myUid) return -1;
        if (b.uid === myUid) return 1;
        return (b.badgeCount || 0) - (a.badgeCount || 0);
      });
      renderCommunityShowcase();
    }, "讀取巡禮廣場資料失敗");
  }

  // 御朱印帳
  function subscribeBooks() {
    listen(ownedQuery("goshuin_books"), (snapshot) => {
      state.books = snapshotToList(snapshot).sort(byText("name"));
      // 篩選中的帳本被刪掉時，改回「全部」
      const filter = state.selectedBookFilter;
      if (isSingleBookFilter(filter) && !state.books.some((b) => b.id === filter)) {
        state.selectedBookFilter = "ALL_BOOKS";
      }
      renderBooksShelf();
      renderBooksManageList();
      populateBookSelectOptions();
      renderTable();
      renderAchievements(); // 「御朱印帳」類徽章會用到帳本數
      scheduleSyncMyPublicProfile();
    }, "讀取御朱印帳失敗");
  }

  // 管理員工具存在雲端的內建社寺 placeId 與座標（app_config/preset_places），套用到內建社寺後重畫。
  // 讀取失敗（例如 Firestore 規則還沒加上 app_config）時沿用 data.js 的資料，不影響使用
  function subscribePresetPlaces() {
    const onLoaded = () => {
      state.presetPlacesLoaded = true;
      refreshPlaceViews();
      renderCustomStopsPicker();
      renderTable();
      renderAchievements();
      scheduleSyncMyPublicProfile();
      backfillMissingSharedShrines(); // 補 placeId 要等內建社寺的 placeId 載入（只會跑一次）
    };
    listen(doc(db, "app_config", "preset_places"), (snap) => {
      applyPresetPlaceOverrides(snap.exists() ? snap.data() : {});
      onLoaded();
    }, "讀取內建社寺 placeId／座標失敗（沿用 data.js 的資料）", onLoaded);
  }

  // 測試帳號名單（app_config/test_accounts）：名單變動時重畫地圖、路線、成就與巡禮廣場
  function subscribeTestAccounts() {
    const apply = (uids) => {
      state.testAccountUids = new Set(Array.isArray(uids) ? uids : []);
      refreshPlaceViews();
      renderAchievements();
      renderCommunityShowcase();
      renderAdminUsersList();
    };
    listen(doc(db, "app_config", "test_accounts"), (snap) => {
      apply(snap.exists() ? snap.data().uids : []);
    }, "讀取測試帳號名單失敗", () => apply([]));
  }

  // 社群共享社寺
  function subscribeSharedShrines() {
    listen(collection(db, "shared_shrines"), (snapshot) => {
      state.sharedShrines = snapshotToList(snapshot);
      state.sharedShrinesLoaded = true;
      refreshPlaceViews();
      renderCustomStopsPicker();
      backfillMissingSharedShrines(); // 舊資料補救（要等各項資料都載入，只會跑一次）
    }, "讀取共享社寺失敗");
  }

  // 自訂路線
  function subscribeCustomRoutes() {
    listen(collection(db, "custom_routes"), (snapshot) => {
      state.customRoutes = snapshotToList(snapshot).sort(byText("title"));
      state.customRoutesLoaded = true;
      // 地圖上顯示中的路線被刪掉時，取消顯示
      if (state.selectedRouteId && !getAllRoutes().some((r) => r.id === state.selectedRouteId)) {
        state.selectedRouteId = null;
      }
      refreshPlaceViews();
      renderAchievements();
      scheduleSyncMyPublicProfile();
      backfillMissingSharedShrines();
    }, "讀取自訂路線失敗");
  }

  // 御朱印紀錄
  function subscribeRecords() {
    const statusEl = document.getElementById("syncStatusText");
    listen(ownedQuery("goshuin_records"), (snapshot) => {
      state.records = snapshotToList(snapshot);
      state.recordsLoaded = true;
      statusEl.textContent = `雲端已同步（${state.currentUserProfile.displayName}・共 ${state.records.length} 筆紀錄）`;
      if (isAdmin()) rebuildMemberFilterOptions(); // 成員篩選也要列出「有紀錄、但沒有成員資料」的人
      renderBooksShelf();
      refreshPlaceViews();
      renderTable();
      renderAchievements();
      scheduleSyncMyPublicProfile();
      backfillMissingSharedShrines();
    }, "讀取雲端紀錄失敗", (error) => {
      statusEl.textContent = `同步錯誤：${error.message}`;
    });
  }

  // 登出或切換帳號時取消所有監聽，並清除計時器與「已載入」旗標
  function cleanupListeners() {
    unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
    clearTimeout(showcaseSyncTimer);
    state.sharedShrinesLoaded = false;
    state.recordsLoaded = false;
    state.customRoutesLoaded = false;
    state.presetPlacesLoaded = false;
    resetBackfillFlag();
  }

  // 登入後一次啟動所有監聽
  function startListeners() {
    if (!state.currentAuthUser) return;
    subscribePresetPlaces();
    subscribeTestAccounts();
    subscribeBooks();
    subscribeSharedShrines();
    subscribeCustomRoutes();
    subscribeRecords();
    subscribePublicProfiles();
    if (isAdmin()) subscribeUsers();
  }

  return { startListeners, cleanupListeners };
}
