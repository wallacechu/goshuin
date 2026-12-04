// 畫面操作模組：分頁切換、社寺快速清單、地圖下方模式切換、關閉視窗、初始化下拉選單、上方的名稱與角色標籤

import { PREFECTURES } from "./data.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs, getTodayLocal } from "./utils.js";
import { db, doc, deleteDoc } from "./firebase.js";
import { getAllRoutes, getAllShrines, isShrineCollected, getRouteStopMatcher, isAdmin, roleLabel } from "./shared.js";

// 依據目前是否處於 PWA 獨立視窗（standalone）模式切換 body class
export function applyPlatformHeaderMode() {
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  document.body.classList.toggle("is-standalone", Boolean(isStandalone));
}

// 更新網頁版上方與手機「更多」選單裡的顯示名稱與角色標籤
export function renderUserIdentity() {
  const admin = isAdmin();
  ["web", "more"].forEach((prefix) => {
    document.getElementById(`${prefix}UserName`).textContent = state.currentUserProfile.displayName;
    const badge = document.getElementById(`${prefix}UserRoleBadge`);
    badge.textContent = roleLabel(admin ? "admin" : "member");
    badge.className = admin ? "role-badge admin" : "role-badge";
  });
}

// 密碼欄的眼睛按鈕：切換顯示／隱藏密碼（index.html 的 .password-field）
function setPasswordVisible(field, visible) {
  const input = field.querySelector("input");
  const btn = field.querySelector(".password-eye");
  if (!input || !btn) return;
  input.type = visible ? "text" : "password";
  field.classList.toggle("is-visible", visible);
  const label = visible ? "隱藏密碼" : "顯示密碼";
  btn.setAttribute("aria-label", label);
  btn.title = label;
}

window.togglePasswordVisibility = function (btn) {
  const field = btn.closest(".password-field");
  if (!field) return;
  const input = field.querySelector("input");
  setPasswordVisible(field, input.type === "password");
  input.focus();
};

// 把某個區塊裡的密碼欄全部改回隱藏（關視窗、登入或登出後，下次打開不會直接露出密碼）
export function hidePasswords(container = document) {
  container.querySelectorAll(".password-field.is-visible").forEach((field) => setPasswordVisible(field, false));
}

// 開啟指定的視窗（Modal）
export function openModal(id) {
  document.getElementById(id).classList.add("open");
}

// 關閉指定的視窗；關掉帳本視窗時，取消「存檔後回到紀錄表單」
export function closeModal(id) {
  if (id === "booksModal") {
    state.returnToRecordModalAfterBookSave = false;
  }
  const modal = document.getElementById(id);
  modal.classList.remove("open");
  hidePasswords(modal);
}

// 建立「畫面操作」模組：分頁切換、社寺清單、關閉視窗等。回傳 initStaticUI（頁面啟動時呼叫）
export function createUiModule(deps) {
  const { mapController, renderTable, renderRoutesPanel, renderAchievements, renderCommunityShowcase } = deps;

  // 初始化下拉選單、預設日期、PWA 顯示模式監聽
  function initStaticUI() {
    const prefSelect = document.getElementById("prefecture");
    const prefFilter = document.getElementById("prefFilter");
    PREFECTURES.forEach((p) => {
      prefSelect.add(new Option(p, p));
      prefFilter.add(new Option(p, p));
    });
    document.getElementById("visitDate").value = getTodayLocal();

    applyPlatformHeaderMode();
    const displayModeQuery = window.matchMedia?.("(display-mode: standalone)");
    if (displayModeQuery?.addEventListener) {
      displayModeQuery.addEventListener("change", applyPlatformHeaderMode);
    }
  }

  // 渲染地圖下方社寺快速點選晶片
  window.renderShrineList = function renderShrineList() {
    const grid = document.getElementById("quickShrineGrid");
    if (!grid) return;

    const filterText = (document.getElementById("mapShrineSearch")?.value || "").trim().toLowerCase();
    const activeRoute = getAllRoutes().find((r) => r.id === state.selectedRouteId) || null;
    const isInRoute = getRouteStopMatcher(activeRoute);

    const list = getAllShrines().filter((s) => {
      const matchRegion = state.activeRegion === "ALL" || s.region === state.activeRegion || isInRoute(s);
      const matchText = !filterText || s.name.toLowerCase().includes(filterText) || s.pref.toLowerCase().includes(filterText);
      return matchRegion && matchText;
    });

    grid.innerHTML = list.map((s) => {
      const collected = isShrineCollected(s);
      const inRoute = isInRoute(s);
      const delBtn = s.isShared && s.canDeleteShared
        ? `<span class="shrine-chip-del" onclick="event.stopPropagation(); deleteSharedShrineById('${escapeJs(s.sharedId)}')">移除</span>`
        : "";

      return `
        <div class="shrine-chip ${collected ? "collected" : ""} ${inRoute ? "route-highlight" : ""}" onclick="focusAndOpenShrine('${escapeJs(s.name)}', ${Number.isFinite(s.lat) ? s.lat : "null"}, ${Number.isFinite(s.lng) ? s.lng : "null"}, '${escapeJs(s.placeId || "")}')">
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

  // 刪除社群共享的社寺地點（地圖資訊視窗與社寺清單的「移除」按鈕）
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

  // 切換總表欄位排序方式
  window.toggleSort = function (key) {
    if (state.sortKey === key) state.sortAsc = !state.sortAsc;
    else {
      state.sortKey = key;
      state.sortAsc = true;
    }
    renderTable();
  };

  // 開啟使用說明視窗
  window.openGuideModal = function () {
    openModal("guideModal");
  };

  // 開啟手機版「更多」功能選單
  window.openMoreMenuModal = function () {
    openModal("moreMenuModal");
  };

  // 切換主分頁（地圖、總表、成就徽章、社群巡禮）
  window.switchTab = function (tab) {
    // 分頁 id 是 page＋名稱、下方按鈕 id 是 tab＋名稱（例如 pageMap / tabMap）
    ["map", "table", "achievements", "community"].forEach((name) => {
      const suffix = name.charAt(0).toUpperCase() + name.slice(1);
      document.getElementById(`page${suffix}`).classList.toggle("active", tab === name);
      document.getElementById(`tab${suffix}`).classList.toggle("active", tab === name);
    });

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

  // 地圖下方篩選框打字時：依目前顯示的是社寺清單或巡禮路線，重畫對應的清單
  window.filterMapBottomList = function () {
    const showingRoutes = document.getElementById("modeRoutesBtn").classList.contains("active");
    if (showingRoutes) renderRoutesPanel();
    else window.renderShrineList();
  };

  // 點擊路線卡片：切換是否在 Google 地圖上凸顯該路線（再點一次即隱藏）
  window.toggleRouteOnMap = function (routeId) {
    if (state.selectedRouteId === routeId) {
      state.selectedRouteId = null;
    } else {
      state.selectedRouteId = routeId;
    }
    mapController.renderMapMarkers();
    renderRoutesPanel();
    window.renderShrineList();
    if (state.selectedRouteId) scrollMapIntoViewIfHidden();
  };

  // 點擊卡片中的站點時使用：確保該路線顯示中（已顯示就維持，不會被關掉）
  window.selectRouteOnMap = function (routeId) {
    if (state.selectedRouteId !== routeId) {
      state.selectedRouteId = routeId;
      mapController.renderMapMarkers();
      renderRoutesPanel();
      window.renderShrineList();
    }
    scrollMapIntoViewIfHidden();
  };

  // 手機上路線清單在地圖下方，點卡片時若地圖不在畫面內就捲回地圖
  function scrollMapIntoViewIfHidden() {
    const mapEl = document.getElementById("japanMap");
    if (!mapEl) return;
    const rect = mapEl.getBoundingClientRect();
    const mostlyHidden = rect.bottom < rect.height * 0.5 || rect.top > window.innerHeight - rect.height * 0.5;
    if (mostlyHidden) mapEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // 視窗的「關閉」按鈕與背景用 onclick="closeModal(...)" 呼叫
  window.closeModal = closeModal;

  return { initStaticUI };
}
