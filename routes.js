// 巡禮路線模組：路線面板、自訂路線的建立／編輯／刪除、站點搜尋與排序

import { db, doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from "./firebase.js";
import { PRESET_SHRINES } from "./data.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs, makeId } from "./utils.js";
import {
  isAdmin, isSameShrine, getRouteStopPlaces, isStopCollected, computeRouteLegs, findShrineByName,
  getAllRoutes, getVisibleMemberRecords, ensureSharedShrineSaved, formatDistanceText, hasCoords
} from "./shared.js";
import { createPlaceSearchBox } from "./place-search.js";
import { openModal, closeModal } from "./ui.js";

// 站點組成的比對字串（名稱＋placeId，依順序）：用來判斷編輯時有沒有改到站點
function stopsKeyOf(stops = [], details = []) {
  return JSON.stringify(stops.map((name, idx) => [name, (Array.isArray(details) && details[idx]?.placeId) || ""]));
}

// 正在編輯的路線原本的狀態（新建路線時為 null）：一般成員改了已列入徽章路線的站點時，要自動取消列入
let editingRouteOriginal = null;

// 草稿路線站點的格式（存進 stopDetails 的欄位）
function toDraftStop(s, placeIdFallback = "") {
  return {
    placeId: s.placeId || placeIdFallback || "",
    name: s.name,
    pref: s.pref,
    kind: s.kind || "社寺",
    lat: s.lat,
    lng: s.lng,
    address: s.address || "",
    info: s.info || ""
  };
}

// 建立「巡禮路線」模組
export function createRoutesModule() {

  // 將站點加入草稿路線（同一間不重複加入；同名但不同地點的社寺可以分別加入）
  function addStopToDraft(stopObj) {
    if (!stopObj || !stopObj.name) return;
    if (state.draftRouteStops.some((s) => isSameShrine(s, stopObj))) return;
    state.draftRouteStops = [...state.draftRouteStops, stopObj];
    renderCustomOrderedStops();
    renderCustomStopsPicker();
  }

  // 站點搜尋框：地圖上已有的社寺顯示「內建清單／社群地點」，Google 結果顯示「＋ 加入站點」
  const stopSearch = createPlaceSearchBox({
    inputId: "customStopSearchInput",
    dropdownId: "customStopSearchDropdown",
    containerId: "customStopSearchContainer",
    badgeFor: (item) => (item.source === "google" ? "＋ 加入站點" : item.badge),
    onSelect: (item) => {
      addStopToDraft(toDraftStop(item));
      document.getElementById("customStopSearchInput").value = "";
      stopSearch.close();
    }
  });
  window.handleCustomStopSearchInput = stopSearch.handleInput;

  // 渲染已排序的草稿路線站點清單（並標示不在內建清單的站點）
  function renderCustomOrderedStops() {
    const box = document.getElementById("customOrderedStopsList");
    if (!box) return;

    const { draftRouteStops } = state;
    const presetNames = new Set(PRESET_SHRINES.map((s) => s.name));

    if (!draftRouteStops.length) {
      box.innerHTML = `<div class="empty-hint">尚未加入任何站點，請使用上方搜尋框或下方內建清單加入。</div>`;
      return;
    }

    box.innerHTML = draftRouteStops.map((st, idx) => `
      <div class="ordered-stop-row">
        <div class="ordered-stop-info">
          <span class="ordered-stop-title">${idx + 1}. ${escapeHtml(st.name)}${presetNames.has(st.name) ? "" : ` <span class="tag">地圖新地點</span>`}</span>
          <span class="ordered-stop-meta">${escapeHtml(st.pref || "日本")}${st.address ? `・${escapeHtml(st.address)}` : ""}</span>
        </div>
        <div class="ordered-stop-actions">
          <button type="button" class="order-mini-btn" ${idx === 0 ? "disabled" : ""} onclick="moveDraftStop(${idx}, -1)">↑</button>
          <button type="button" class="order-mini-btn" ${idx === draftRouteStops.length - 1 ? "disabled" : ""} onclick="moveDraftStop(${idx}, 1)">↓</button>
          <button type="button" class="order-mini-btn del" onclick="removeDraftStop(${idx})">移除</button>
        </div>
      </div>
    `).join("");
  }

  // 渲染內建社寺勾選清單供快速加入路線
  function renderCustomStopsPicker() {
    const picker = document.getElementById("customStopsPicker");
    if (!picker) return;
    picker.innerHTML = PRESET_SHRINES.map((s) => {
      const checked = state.draftRouteStops.some((d) => isSameShrine(d, s)) ? "checked" : "";
      return `
        <label class="stop-check-item">
          <input type="checkbox" value="${escapeHtml(s.name)}" ${checked} onchange="togglePresetDraftStop('${escapeJs(s.name)}', this.checked)" />
          <span>${escapeHtml(s.name)}（${escapeHtml(s.pref)}）</span>
        </label>
      `;
    }).join("");
  }

  // 渲染地圖下方路線面板（含站間距離、總距離、收集進度與地圖連線切換）
  function renderRoutesPanel() {
    const panel = document.getElementById("routesPanel");
    if (!panel) return;

    const { selectedRouteId } = state;
    const filterText = (document.getElementById("mapShrineSearch")?.value || "").trim().toLowerCase();
    const visibleRecs = getVisibleMemberRecords();

    const filteredRoutes = getAllRoutes().filter((r) => {
      if (!filterText) return true;
      return (
        r.title.toLowerCase().includes(filterText) ||
        (r.category && r.category.toLowerCase().includes(filterText)) ||
        (r.desc && r.desc.toLowerCase().includes(filterText)) ||
        r.stops.some((st) => st.toLowerCase().includes(filterText))
      );
    });

    const toolbarHtml = `
      <div class="route-toolbar">
        <span class="route-toolbar-hint">點擊路線卡片即可在地圖上凸顯該路線的站點與連線，再點一次即可隱藏；所有成員自訂路線皆共享顯示</span>
        <button type="button" class="btn-primary btn-sm" onclick="openCustomRouteModal()">＋ 建立自訂路線</button>
      </div>
    `;

    if (!filteredRoutes.length) {
      panel.innerHTML = toolbarHtml + `<div class="empty-hint">沒有符合條件的巡禮路線。</div>`;
      return;
    }

    const cardsHtml = filteredRoutes.map((route) => {
      // 每一站用「名稱＋位置」（或 placeId）判斷是否收集，同名不同縣的紀錄不會被算進來
      const stopPlaces = getRouteStopPlaces(route);
      const stopDoneList = stopPlaces.map((p) => isStopCollected(p, visibleRecs));
      const total = route.stops.length;
      const done = stopDoneList.filter(Boolean).length;
      const isCompleted = total > 0 && done >= total;
      const isSelected = selectedRouteId === route.id;
      const { legs, totalKm, count: legCount } = computeRouteLegs(stopPlaces);

      const stopsHtml = route.stops.map((stopName, idx) => {
        const p = stopPlaces[idx];
        const hasPos = hasCoords(p);
        let legHtml = "";
        if (idx < route.stops.length - 1) {
          legHtml = legs[idx] !== null
            ? `<span class="route-leg-tag">→ ${formatDistanceText(legs[idx])} →</span>`
            : `<span class="route-leg-tag">→</span>`;
        }
        return `
          <button type="button" class="route-stop-btn ${stopDoneList[idx] ? "done" : ""}" onclick="event.stopPropagation(); selectRouteOnMap('${escapeJs(route.id)}'); focusAndOpenShrine('${escapeJs(stopName)}', ${hasPos ? p.lat : "null"}, ${hasPos ? p.lng : "null"}, '${escapeJs(p.placeId || "")}')">
            ${idx + 1}. ${stopDoneList[idx] ? "✓ " : ""}${escapeHtml(stopName)}
          </button>
          ${legHtml}
        `;
      }).join("");

      const actionButtons = route.isCustom && route.canModify
        ? `
          <button type="button" class="btn-secondary btn-xxs" onclick="event.stopPropagation(); openCustomRouteModal('${escapeJs(route.id)}')">編輯</button>
          <button type="button" class="btn-danger btn-xxs" onclick="event.stopPropagation(); deleteCustomRoute('${escapeJs(route.id)}')">刪除</button>
        `
        : "";
      const ownerTag = route.isCustom && route.ownerName ? `・建立者：${escapeHtml(route.ownerName)}` : "";
      const distBadge = legCount > 0 ? `・直線總長 ${formatDistanceText(totalKm)}` : "";

      return `
        <div class="route-card clickable ${isCompleted ? "completed" : ""} ${isSelected ? "selected-route" : ""}" onclick="toggleRouteOnMap('${escapeJs(route.id)}')" title="${isSelected ? "再點一次隱藏路線" : "點擊在地圖上凸顯這條路線"}">
          <div class="route-header">
            <span class="route-title">${escapeHtml(route.title)}</span>
            <div class="route-header-actions">
              ${actionButtons}
              ${isSelected ? `<span class="route-badge showing">地圖顯示中</span>` : ""}
              ${route.isBadgeRoute ? `<span class="route-badge achv" title="完成這條路線可以解鎖成就徽章">🏅 成就路線</span>` : ""}
              <span class="route-badge ${isCompleted ? "done" : ""}">${isCompleted ? "巡禮完成" : `${done} / ${total} 站`}</span>
            </div>
          </div>
          <div class="route-desc">${escapeHtml(route.category || "主題路線")}${ownerTag}${distBadge} — ${escapeHtml(route.desc || "")}</div>
          <div class="route-stops">${stopsHtml}</div>
        </div>
      `;
    }).join("");

    panel.innerHTML = toolbarHtml + cardsHtml;
  }

  // 開啟自訂路線視窗：routeId 有值時編輯該路線，沒有時建立新路線
  window.openCustomRouteModal = function (routeId = null) {
    const { customRoutes, currentAuthUser, currentUserProfile } = state;
    document.getElementById("customStopSearchInput").value = "";
    stopSearch.reset();
    // 「列入成就徽章」開關只有管理員看得到
    document.getElementById("customRouteBadgeGroup").style.display = isAdmin() ? "" : "none";

    if (routeId) {
      const target = customRoutes.find((r) => r.id === routeId);
      if (!target) return;
      document.getElementById("customRouteModalTitle").textContent = "編輯自訂巡禮路線";
      document.getElementById("editCustomRouteId").value = target.id;
      document.getElementById("editCustomRouteOwnerUid").value = target.ownerUid || currentAuthUser.uid;
      document.getElementById("editCustomRouteOwnerName").value = target.ownerName || currentUserProfile.displayName;
      document.getElementById("customRouteTitle").value = target.title || "";
      document.getElementById("customRouteCategory").value = target.category || "自訂巡禮";
      document.getElementById("customRouteDesc").value = target.desc || "";
      document.getElementById("customRouteIsBadge").checked = target.isBadgeRoute === true;
      editingRouteOriginal = { isBadgeRoute: target.isBadgeRoute === true, stopsKey: stopsKeyOf(target.stops, target.stopDetails) };

      // 站點換回地圖上的社寺資料（有存 placeId／座標時用它們找，才不會帶到同名的另一間）
      state.draftRouteStops = (target.stops || []).map((name, idx) => {
        const detail = Array.isArray(target.stopDetails) ? target.stopDetails[idx] : null;
        const found = findShrineByName(name, { lat: detail?.lat ?? null, lng: detail?.lng ?? null, placeId: detail?.placeId || "" });
        if (found) return toDraftStop(found, detail?.placeId);
        if (detail && typeof detail.lat === "number") return toDraftStop({ ...detail, name, pref: detail.pref || "東京都" });
        return toDraftStop({ name, pref: "東京都", lat: null, lng: null, placeId: detail?.placeId || "" });
      });
    } else {
      document.getElementById("customRouteModalTitle").textContent = "建立自訂巡禮路線";
      document.getElementById("editCustomRouteId").value = "";
      document.getElementById("editCustomRouteOwnerUid").value = currentAuthUser?.uid || "";
      document.getElementById("editCustomRouteOwnerName").value = currentUserProfile.displayName || "旅人";
      document.getElementById("customRouteTitle").value = "";
      document.getElementById("customRouteCategory").value = "自訂巡禮";
      document.getElementById("customRouteDesc").value = "";
      document.getElementById("customRouteIsBadge").checked = false;
      editingRouteOriginal = null;
      state.draftRouteStops = [];
    }

    renderCustomOrderedStops();
    renderCustomStopsPicker();
    openModal("customRouteModal");
  };

  // 調整草稿路線站點順序（delta 為 -1 往前、+1 往後）
  window.moveDraftStop = function (index, delta) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= state.draftRouteStops.length) return;
    const nextStops = [...state.draftRouteStops];
    [nextStops[index], nextStops[targetIdx]] = [nextStops[targetIdx], nextStops[index]];
    state.draftRouteStops = nextStops;
    renderCustomOrderedStops();
  };

  // 從草稿路線移除指定位置的站點
  window.removeDraftStop = function (index) {
    state.draftRouteStops = state.draftRouteStops.filter((_, idx) => idx !== index);
    renderCustomOrderedStops();
    renderCustomStopsPicker();
  };

  // 勾選／取消勾選內建清單中的社寺，加入或移出草稿路線（取消時只移除這一間，不影響同名的別間）
  window.togglePresetDraftStop = function (shrineName, isChecked) {
    const preset = PRESET_SHRINES.find((s) => s.name === shrineName);
    if (isChecked) {
      if (preset) addStopToDraft(toDraftStop(preset));
      return;
    }
    state.draftRouteStops = state.draftRouteStops.filter((s) => !(preset ? isSameShrine(s, preset) : s.name === shrineName));
    renderCustomOrderedStops();
  };

  // 儲存自訂路線（新增或編輯）：站點若是新地點會先存進共享社寺，再寫入路線資料
  window.saveCustomRoute = async function (event) {
    event.preventDefault();
    const { currentAuthUser, currentUserProfile, draftRouteStops } = state;
    if (!currentAuthUser) return;

    const title = document.getElementById("customRouteTitle").value.trim();
    const category = document.getElementById("customRouteCategory").value.trim() || "自訂巡禮";
    const desc = document.getElementById("customRouteDesc").value.trim() || "使用者自訂的參拜巡禮路線。";

    if (!draftRouteStops.length) {
      alert("請至少選擇或搜尋加入 1 個神社、神宮或寺廟站點！");
      return;
    }

    // 一般成員改了已列入成就徽章路線的站點：先提醒，儲存後取消列入，等管理員重新確認（只改名稱或簡介不影響）
    const newStopsKey = stopsKeyOf(draftRouteStops.map((s) => s.name), draftRouteStops.map((s) => toDraftStop(s)));
    const unlistBadge = !isAdmin() && editingRouteOriginal?.isBadgeRoute && editingRouteOriginal.stopsKey !== newStopsKey;
    if (unlistBadge && !confirm("這條路線已列入成就徽章，修改站點後會取消列入，需要管理員重新確認。確定要儲存嗎？")) return;

    const btn = document.getElementById("saveCustomRouteBtn");
    btn.disabled = true;
    btn.textContent = "儲存中...";

    try {
      for (const st of draftRouteStops) {
        if (hasCoords(st)) {
          await ensureSharedShrineSaved(st);
        }
      }

      const existingId = document.getElementById("editCustomRouteId").value;
      const routeId = existingId || makeId("route");
      const ownerUid = existingId
        ? (document.getElementById("editCustomRouteOwnerUid").value || currentAuthUser.uid)
        : currentAuthUser.uid;
      const ownerName = existingId
        ? (document.getElementById("editCustomRouteOwnerName").value || currentUserProfile.displayName || "旅人")
        : (currentUserProfile.displayName || "旅人");

      const payload = {
        title,
        category,
        desc,
        stops: draftRouteStops.map((s) => s.name),
        stopDetails: draftRouteStops.map((s) => ({
          ...toDraftStop(s),
          pref: s.pref || "東京都",
          lat: s.lat ?? null,
          lng: s.lng ?? null
        })),
        ownerUid,
        ownerName,
        updatedAt: serverTimestamp()
      };
      // 只有管理員可以打開「列入成就徽章」；一般成員存檔時不帶這個欄位（原本的設定不變），改了站點時才取消列入
      if (isAdmin()) payload.isBadgeRoute = document.getElementById("customRouteIsBadge").checked;
      else if (unlistBadge) payload.isBadgeRoute = false;

      if (existingId) {
        await updateDoc(doc(db, "custom_routes", routeId), payload);
      } else {
        await setDoc(doc(db, "custom_routes", routeId), { ...payload, createdAt: serverTimestamp() });
      }
      closeModal("customRouteModal");
    } catch (err) {
      alert(`儲存自訂路線失敗：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "儲存自訂路線";
    }
  };

  // 刪除自訂路線（路線裡的地點仍保留在地圖資料庫）
  window.deleteCustomRoute = async function (routeId) {
    if (!confirm("確定要刪除這條自訂巡禮路線嗎？（路線中的地點仍會保留於地圖資料庫）")) return;
    try {
      await deleteDoc(doc(db, "custom_routes", routeId));
      if (state.selectedRouteId === routeId) state.selectedRouteId = null;
    } catch (err) {
      alert(`刪除路線失敗：${err.message}`);
    }
  };

  return { renderRoutesPanel, renderCustomStopsPicker };
}
