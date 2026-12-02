// Firestore 即時監聽模組：訂閱各集合並在資料變動時更新畫面、延遲同步公開巡禮資料
// 【2-3 新增】從原本的 app.js 搬出。

import { db, collection, doc, query, where, onSnapshot } from "./firebase.js";
import { state } from "./state.js";
import { applyPresetPlaceOverrides } from "./data.js";
import { getAllRoutes, backfillMissingSharedShrines, resetBackfillFlag } from "./shared.js";

// 建立「Firestore 即時監聽」模組。回傳 startListeners（登入後啟動）與 cleanupListeners（登出時取消）
export function createListenersModule(deps) {
  const {
    mapController, renderBooksShelf, renderBooksManageList, populateBookSelectOptions,
    renderTable, renderRoutesPanel, renderCustomStopsPicker, renderAchievements,
    renderCommunityShowcase, syncMyPublicProfileNow, rebuildMemberFilterOptions, renderAdminUsersList
  } = deps;

  // 這些只有監聽模組自己會用到（取消監聽的函式與同步計時器）
  let unsubscribeRecords = null; // 御朱印紀錄即時監聽取消函式
  let unsubscribeSharedShrines = null; // 共享社寺即時監聽取消函式
  let unsubscribeBooks = null; // 御朱印帳即時監聽取消函式
  let unsubscribeRoutes = null; // 自訂路線即時監聽取消函式
  let unsubscribeUsers = null; // 成員清單即時監聽取消函式
  let unsubscribePublicProfiles = null; // 公開巡禮資料即時監聽取消函式
  let unsubscribePresetPlaces = null; // 內建社寺 placeId／座標（app_config/preset_places）即時監聽取消函式
  let showcaseSyncTimer = null; // 同步公開巡禮資料延遲計時器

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
    }, (error) => console.error("讀取成員清單失敗：", error));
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
    }, (error) => console.error("讀取巡禮廣場資料失敗：", error));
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
      renderAchievements(); // 「御朱印帳」類徽章會用到帳本數
      scheduleSyncMyPublicProfile();
    }, (error) => console.error("讀取御朱印帳失敗：", error));
  }

  // 監聽管理員工具存在雲端的內建社寺 placeId 與座標，套用到 PRESET_SHRINES 後重畫用到社寺位置的畫面。
  // 讀取失敗（例如 Firestore 規則還沒加上 app_config）時沿用 data.js 的資料，不影響使用。
  function subscribePresetPlacesDoc() {
    const onLoaded = () => {
      state.presetPlacesLoaded = true;
      mapController.renderMapMarkers();
      window.renderShrineList();
      renderRoutesPanel();
      renderCustomStopsPicker();
      renderTable();
      renderAchievements();
      scheduleSyncMyPublicProfile();
      backfillMissingSharedShrines(); // 補 placeId 要等內建社寺的 placeId 載入（只會跑一次）
    };
    unsubscribePresetPlaces = onSnapshot(doc(db, "app_config", "preset_places"), (snap) => {
      applyPresetPlaceOverrides(snap.exists() ? snap.data() : {});
      onLoaded();
    }, (error) => {
      console.error("讀取內建社寺 placeId／座標失敗（沿用 data.js 的資料）：", error);
      onLoaded();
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
      state.sharedShrinesLoaded = true;
      mapController.renderMapMarkers();
      window.renderShrineList();
      renderRoutesPanel();
      renderCustomStopsPicker();
      backfillMissingSharedShrines(); // 【同名社寺修正】舊資料補救（只會跑一次）
    }, (error) => console.error("讀取共享社寺失敗：", error));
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
      state.customRoutesLoaded = true; // 【placeId】補 placeId 要等自訂路線載入

      if (state.selectedRouteId && !getAllRoutes().some((r) => r.id === state.selectedRouteId)) {
        state.selectedRouteId = null;
      }

      mapController.renderMapMarkers();
      window.renderShrineList();
      renderRoutesPanel();
      renderAchievements();
      scheduleSyncMyPublicProfile();
      backfillMissingSharedShrines(); // 【placeId】舊資料補救＋補 placeId（只會跑一次）
    }, (error) => console.error("讀取自訂路線失敗：", error));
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
        state.recordsLoaded = true;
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
        backfillMissingSharedShrines(); // 【同名社寺修正】舊資料補救（只會跑一次）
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
    if (unsubscribePresetPlaces) { unsubscribePresetPlaces(); unsubscribePresetPlaces = null; }
    clearTimeout(showcaseSyncTimer);
    state.sharedShrinesLoaded = false;
    state.recordsLoaded = false;
    state.customRoutesLoaded = false;
    state.presetPlacesLoaded = false;
    resetBackfillFlag();
  }

  // 登入後一次啟動所有即時監聽（原本寫在登入狀態監聽裡的六行）
  function startListeners() {
    subscribePresetPlacesDoc();
    subscribeBooksCollection();
    subscribeSharedShrinesCollection();
    subscribeCustomRoutesCollection();
    subscribeRecordsCollection();
    subscribePublicProfilesCollection();
    if (state.currentUserProfile.role === "admin") {
      subscribeUsersCollection();
    }
  }

  return { startListeners, cleanupListeners };
}
