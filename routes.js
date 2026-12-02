// 巡禮路線模組：負責路線面板渲染、自訂路線建立/編輯/刪除與站點搜尋/排序

// 【2-2 階段 B 修改】Firebase 函式、內建社寺、共用狀態與工具函式改成這裡直接 import，
// 不再從 app.js 一項一項傳進來。
import { db, doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from "./firebase.js";
import { PRESET_SHRINES } from "./data.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs, isSearchTextLongEnough } from "./utils.js";
// 【同名社寺修正】用「名稱＋位置」判斷是不是同一間社寺
import { isSameShrine, getRouteStopPlaces, isStopCollected, isDuplicateCandidate } from "./shared.js";

// 建立「巡禮路線」模組：路線面板、自訂路線的建立／編輯／刪除與站點搜尋排序。
export function createRoutesModule(deps) {
  // 只剩「定義在 app.js / 其他模組」的函式需要傳入（共 8 項）
  const {
    getAllShrines,
    getAllRoutes,
    getVisibleMemberRecords,
    ensureSharedShrineSaved,
    calculateDistanceKm,
    formatDistanceText,
    mapController,
    closeModal
  } = deps;

  // 將站點加入草稿路線（避免重複加入同名站點）
  function addStopToDraft(stopObj) {
    if (!stopObj || !stopObj.name) return;
    const { draftRouteStops } = state; // 【2-2 階段 B 修改】
    if (draftRouteStops.some((s) => isSameShrine(s, stopObj))) return; // 同名但不同地點的社寺可以分別加入

    const nextStops = [...draftRouteStops, stopObj];
    state.draftRouteStops = nextStops; // 【2-2 階段 B 修改】
    renderCustomOrderedStops();
    renderCustomStopsPicker();
  }

  // 渲染已排序的草稿路線站點清單（並標示尚未建檔於內建清單的站點）
  function renderCustomOrderedStops() {
    const box = document.getElementById("customOrderedStopsList");
    if (!box) return;

    const { draftRouteStops } = state; // 【2-2 階段 B 修改】
    const presetNames = new Set(PRESET_SHRINES.map((s) => s.name));

    if (!draftRouteStops.length) {
      box.innerHTML = `<div style="font-size:12px; color:var(--muted); padding:6px;">尚未加入任何站點，請使用上方搜尋框或下方內建清單加入。</div>`;
      return;
    }

    box.innerHTML = draftRouteStops.map((st, idx) => {
      const isNewPlace = !presetNames.has(st.name);
      return `
        <div class="ordered-stop-row">
          <div class="ordered-stop-info">
            <span class="ordered-stop-title">${idx + 1}. ${escapeHtml(st.name)}${isNewPlace ? ` <span class="tag">地圖新地點</span>` : ""}</span>
            <span class="ordered-stop-meta">${escapeHtml(st.pref || "日本")}${st.address ? `・${escapeHtml(st.address)}` : ""}</span>
          </div>
          <div class="ordered-stop-actions">
            <button type="button" class="order-mini-btn" ${idx === 0 ? "disabled" : ""} onclick="moveDraftStop(${idx}, -1)">↑</button>
            <button type="button" class="order-mini-btn" ${idx === draftRouteStops.length - 1 ? "disabled" : ""} onclick="moveDraftStop(${idx}, 1)">↓</button>
            <button type="button" class="order-mini-btn del" onclick="removeDraftStop(${idx})">移除</button>
          </div>
        </div>
      `;
    }).join("");
  }

  // 渲染自訂路線站點搜尋下拉選單
  function renderCustomStopDropdown(candidates) {
    state.customStopSearchCandidates = candidates; // 【2-2 階段 B 修改】
    const dropdown = document.getElementById("customStopSearchDropdown");
    if (!candidates.length) {
      dropdown.classList.remove("open");
      dropdown.innerHTML = "";
      return;
    }

    dropdown.innerHTML = candidates.map((c, idx) => `
      <button type="button" class="search-result-item" onclick="selectCustomStopCandidate(${idx})">
        <div>
          <div class="search-result-title">${escapeHtml(c.name)}</div>
          <div class="search-result-sub">${escapeHtml(c.pref)}・${escapeHtml(c.address)}</div>
        </div>
        <span class="search-result-badge">${escapeHtml(c.badge || "＋ 加入站點")}</span>
      </button>
    `).join("");
    dropdown.classList.add("open");
  }

  // 渲染內建社寺勾選清單供快速加入路線
  function renderCustomStopsPicker() {
    const picker = document.getElementById("customStopsPicker");
    if (!picker) return;

    const { draftRouteStops } = state; // 【2-2 階段 B 修改】

    picker.innerHTML = PRESET_SHRINES.map((s) => {
      const checked = draftRouteStops.some((d) => isSameShrine(d, s)) ? "checked" : ""; // 【同名社寺修正】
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

    const { selectedRouteId } = state; // 【2-2 階段 B 修改】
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
        <span style="font-size:12px; color:var(--muted);">點擊路線卡片即可在地圖上凸顯該路線的站點與連線，再點一次即可隱藏；所有成員自訂路線皆共享顯示</span>
        <button type="button" class="btn-primary btn-sm" onclick="openCustomRouteModal()">＋ 建立自訂路線</button>
      </div>
    `;

    if (!filteredRoutes.length) {
      panel.innerHTML = toolbarHtml + `<div style="font-size:12px; color:var(--muted); padding:8px 0;">沒有符合條件的巡禮路線。</div>`;
      return;
    }

    const cardsHtml = filteredRoutes.map((route) => {
      // 【同名社寺修正】每一站用「名稱＋位置」判斷是否收集，同名不同縣的紀錄不會被算進來
      const stopPlaces = getRouteStopPlaces(route);
      const stopDoneList = stopPlaces.map((p) => isStopCollected(p, visibleRecs));
      const total = route.stops.length;
      const done = stopDoneList.filter(Boolean).length;
      const isCompleted = total > 0 && done >= total;
      const isSelected = selectedRouteId === route.id;

      const coordsList = stopPlaces.map((p) => (typeof p.lat === "number" && typeof p.lng === "number" ? p : null));

      let routeDistKm = 0;
      let validPairs = 0;
      for (let i = 0; i < coordsList.length - 1; i++) {
        if (coordsList[i] && coordsList[i + 1]) {
          routeDistKm += calculateDistanceKm(coordsList[i].lat, coordsList[i].lng, coordsList[i + 1].lat, coordsList[i + 1].lng);
          validPairs += 1;
        }
      }

      const stopsHtml = route.stops.map((stopName, idx) => {
        const stopDone = stopDoneList[idx];
        const pos = coordsList[idx];
        let legHtml = "";
        if (idx < route.stops.length - 1 && coordsList[idx] && coordsList[idx + 1]) {
          const legKm = calculateDistanceKm(coordsList[idx].lat, coordsList[idx].lng, coordsList[idx + 1].lat, coordsList[idx + 1].lng);
          legHtml = `<span class="route-leg-tag">→ ${formatDistanceText(legKm)} →</span>`;
        } else if (idx < route.stops.length - 1) {
          legHtml = `<span class="route-leg-tag">→</span>`;
        }

        return `
          <button type="button" class="route-stop-btn ${stopDone ? "done" : ""}" onclick="event.stopPropagation(); selectRouteOnMap('${escapeJs(route.id)}'); focusAndOpenShrine('${escapeJs(stopName)}', ${pos ? pos.lat : "null"}, ${pos ? pos.lng : "null"}, '${escapeJs(stopPlaces[idx]?.placeId || "")}')">
            ${idx + 1}. ${stopDone ? "✓ " : ""}${escapeHtml(stopName)}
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

      const ownerTag = route.isCustom && route.ownerName
        ? `・建立者：${escapeHtml(route.ownerName)}`
        : "";

      const distBadge = validPairs > 0 ? `・直線總長 ${formatDistanceText(routeDistKm)}` : "";

      return `
        <div class="route-card clickable ${isCompleted ? "completed" : ""} ${isSelected ? "selected-route" : ""}" onclick="toggleRouteOnMap('${escapeJs(route.id)}')" title="${isSelected ? "再點一次隱藏路線" : "點擊在地圖上凸顯這條路線"}">
          <div class="route-header">
            <span class="route-title">${escapeHtml(route.title)}</span>
            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
              ${actionButtons}
              ${isSelected ? `<span class="route-badge showing">地圖顯示中</span>` : ""}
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

  // 掛載 HTML inline 事件會呼叫的路線相關 window 函式
  window.openCustomRouteModal = function (routeId = null) {
    const { customRoutes, currentAuthUser, currentUserProfile } = state; // 【2-2 階段 B 修改】
    state.customStopSearchCandidates = []; // 【2-2 階段 B 修改】
    document.getElementById("customStopSearchInput").value = "";
    document.getElementById("customStopSearchDropdown").classList.remove("open");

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

      const allShrines = getAllShrines();
      const nextStops = (target.stops || []).map((name, idx) => {
        const detail = Array.isArray(target.stopDetails) ? target.stopDetails[idx] : null;
        // 【同名社寺修正】有存座標就用座標找，才不會把同名的另一間社寺帶進來
        // 【placeId】有存 placeId 就優先用 placeId 找
        const hasDetailPos = detail && typeof detail.lat === "number" && typeof detail.lng === "number";
        const found = (detail?.placeId && allShrines.find((s) => s.placeId === detail.placeId))
          || (hasDetailPos
            ? allShrines.find((s) => isSameShrine(s, { name, lat: detail.lat, lng: detail.lng, placeId: detail.placeId || "" }))
            : allShrines.find((s) => s.name === name));
        if (found) {
          return { name: found.name, pref: found.pref, kind: found.kind || "社寺", lat: found.lat, lng: found.lng, address: found.address || "", info: found.info || "", placeId: found.placeId || detail?.placeId || "" };
        }
        if (detail && typeof detail.lat === "number") {
          return { name, pref: detail.pref || "東京都", kind: detail.kind || "社寺", lat: detail.lat, lng: detail.lng, address: detail.address || "", info: detail.info || "", placeId: detail.placeId || "" };
        }
        return { name, pref: "東京都", kind: "社寺", lat: null, lng: null, address: "", info: "", placeId: detail?.placeId || "" };
      });
      state.draftRouteStops = nextStops; // 【2-2 階段 B 修改】
    } else {
      document.getElementById("customRouteModalTitle").textContent = "建立自訂巡禮路線";
      document.getElementById("editCustomRouteId").value = "";
      document.getElementById("editCustomRouteOwnerUid").value = currentAuthUser?.uid || "";
      document.getElementById("editCustomRouteOwnerName").value = currentUserProfile.displayName || "旅人";
      document.getElementById("customRouteTitle").value = "";
      document.getElementById("customRouteCategory").value = "自訂巡禮";
      document.getElementById("customRouteDesc").value = "";
      state.draftRouteStops = []; // 【2-2 階段 B 修改】
    }

    renderCustomOrderedStops();
    renderCustomStopsPicker();
    document.getElementById("customRouteModal").classList.add("open");
  };

  // 調整草稿路線站點順序（delta 為 -1 往前、+1 往後）
  window.moveDraftStop = function (index, delta) {
    const { draftRouteStops } = state; // 【2-2 階段 B 修改】
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= draftRouteStops.length) return;

    const nextStops = [...draftRouteStops];
    const temp = nextStops[index];
    nextStops[index] = nextStops[targetIdx];
    nextStops[targetIdx] = temp;
    state.draftRouteStops = nextStops; // 【2-2 階段 B 修改】
    renderCustomOrderedStops();
  };

  // 從草稿路線移除指定位置的站點
  window.removeDraftStop = function (index) {
    const { draftRouteStops } = state; // 【2-2 階段 B 修改】
    const nextStops = draftRouteStops.filter((_, idx) => idx !== index);
    state.draftRouteStops = nextStops; // 【2-2 階段 B 修改】
    renderCustomOrderedStops();
    renderCustomStopsPicker();
  };

  // 站點搜尋框輸入時：先顯示內建結果，停止打字 0.32 秒後（且字數足夠）才補查 Google
  window.handleCustomStopSearchInput = function () {
    const { customStopSearchTimer } = state; // 【2-2 階段 B 修改】
    const q = document.getElementById("customStopSearchInput").value.trim();
    clearTimeout(customStopSearchTimer);

    if (!q) {
      renderCustomStopDropdown([]);
      return;
    }

    const localMatches = mapController.searchLocalShrines(q);
    renderCustomStopDropdown(localMatches);

    const timer = setTimeout(async () => {
      const latest = document.getElementById("customStopSearchInput").value.trim();
      // 【2-4 修改 #2】字數不足就不呼叫 Google Places（中日文 2 字、英文 3 字）
      if (latest !== q || !isSearchTextLongEnough(q)) return;
      const googleMatches = await mapController.searchPlacesTextNew(q);
      const merged = [...localMatches];
      googleMatches.forEach((gm) => {
        if (!merged.some((m) => isDuplicateCandidate(m, gm))) {
          merged.push({ ...gm, badge: "＋ 加入站點" });
        }
      });
      renderCustomStopDropdown(merged.slice(0, 8));
    }, 320);

    state.customStopSearchTimer = timer; // 【2-2 階段 B 修改】
  };

  // 點選站點搜尋結果，加入草稿路線
  window.selectCustomStopCandidate = function (index) {
    const { customStopSearchCandidates } = state; // 【2-2 階段 B 修改】
    const item = customStopSearchCandidates[index];
    if (!item) return;

    addStopToDraft({
      placeId: item.placeId || "",
      name: item.name,
      pref: item.pref,
      kind: item.kind || "社寺",
      lat: item.lat,
      lng: item.lng,
      address: item.address || "",
      info: item.info || ""
    });
    document.getElementById("customStopSearchInput").value = "";
    document.getElementById("customStopSearchDropdown").classList.remove("open");
  };

  // 勾選／取消勾選內建清單中的社寺，加入或移出草稿路線
  window.togglePresetDraftStop = function (shrineName, isChecked) {
    if (isChecked) {
      const found = PRESET_SHRINES.find((s) => s.name === shrineName);
      if (found) {
        addStopToDraft({
          placeId: found.placeId || "",
          name: found.name,
          pref: found.pref,
          kind: found.kind || "社寺",
          lat: found.lat,
          lng: found.lng,
          address: found.address || "",
          info: found.info || ""
        });
      }
    } else {
      const { draftRouteStops } = state; // 【2-2 階段 B 修改】
      const preset = PRESET_SHRINES.find((s) => s.name === shrineName);
      state.draftRouteStops = draftRouteStops.filter((s) => !(preset ? isSameShrine(s, preset) : s.name === shrineName)); // 【同名社寺修正】只移除這一間
      renderCustomOrderedStops();
    }
  };

  // 儲存自訂路線（新增或編輯）：站點若是新地點會先存進共享社寺，再寫入路線資料
  window.saveCustomRoute = async function (event) {
    event.preventDefault();
    const { currentAuthUser, currentUserProfile, draftRouteStops } = state; // 【2-2 階段 B 修改】
    if (!currentAuthUser) return;

    const title = document.getElementById("customRouteTitle").value.trim();
    const category = document.getElementById("customRouteCategory").value.trim() || "自訂巡禮";
    const desc = document.getElementById("customRouteDesc").value.trim() || "使用者自訂的參拜巡禮路線。";

    if (!draftRouteStops.length) {
      alert("請至少選擇或搜尋加入 1 個神社、神宮或寺廟站點！");
      return;
    }

    const btn = document.getElementById("saveCustomRouteBtn");
    btn.disabled = true;
    btn.textContent = "儲存中...";

    try {
      for (const st of draftRouteStops) {
        if (typeof st.lat === "number" && typeof st.lng === "number") {
          await ensureSharedShrineSaved(st);
        }
      }

      const existingId = document.getElementById("editCustomRouteId").value;
      const routeId = existingId || `route_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const ownerUid = existingId
        ? (document.getElementById("editCustomRouteOwnerUid").value || currentAuthUser.uid)
        : currentAuthUser.uid;
      const ownerName = existingId
        ? (document.getElementById("editCustomRouteOwnerName").value || currentUserProfile.displayName || "旅人")
        : (currentUserProfile.displayName || "旅人");

      const stops = draftRouteStops.map((s) => s.name);
      const stopDetails = draftRouteStops.map((s) => ({
        placeId: s.placeId || "",
        name: s.name,
        pref: s.pref || "東京都",
        kind: s.kind || "社寺",
        lat: s.lat ?? null,
        lng: s.lng ?? null,
        address: s.address || "",
        info: s.info || ""
      }));

      const payload = {
        title,
        category,
        desc,
        stops,
        stopDetails,
        ownerUid,
        ownerName,
        updatedAt: serverTimestamp()
      };

      if (existingId) {
        await updateDoc(doc(db, "custom_routes", routeId), payload);
      } else {
        await setDoc(doc(db, "custom_routes", routeId), {
          ...payload,
          createdAt: serverTimestamp()
        });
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
      const { selectedRouteId } = state; // 【2-2 階段 B 修改】
      if (selectedRouteId === routeId) {
        state.selectedRouteId = null; // 【2-2 階段 B 修改】
      }
    } catch (err) {
      alert(`刪除路線失敗：${err.message}`);
    }
  };

  return {
    renderRoutesPanel,
    renderCustomStopsPicker
  };
}
