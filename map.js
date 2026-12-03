// 地圖模組：載入 Google 地圖、點地圖與地標、社寺標記、路線連線、地圖搜尋框、地區切換
// （地點搜尋、縣名判斷與地點格式在 place-search.js）

import { escapeHtml, escapeJs } from "./utils.js";
import { GOOGLE_MAPS_API_KEY } from "./firebase.js";
import { REGION_VIEWS } from "./data.js";
import { state } from "./state.js";
import {
  recordMatchesShrine, getRouteStopPlaces, getRouteStopMatcher, computeRouteLegs, findShrineByName,
  getAllRoutes, getAllShrines, getVisibleMemberRecords, isShrineCollected, formatDistanceText
} from "./shared.js";
import {
  createPlaceSearchBox, shrineToPlace, fetchPlaceDetails, normalizePrefecture, guessPrefectureByCoords
} from "./place-search.js";

// 建立「地圖」模組。回傳給 app.js 與其他模組使用的函式
export function createMapModule(deps) {
  const { renderRoutesPanel, renderShrineList } = deps;

  // 上次把地圖縮放到哪條路線：只有「換了一條路線」時才自動縮放，
  // 之後資料更新重畫時不再縮放，使用者手動拖曳的位置才不會被重設
  let lastFittedRouteId = null;

  // ===== 資訊視窗 =====

  // 資訊視窗的 HTML。每一行都可省略（不傳就不顯示）：
  //   title 名稱、subtitle 縣名與種類等（紅字）、address 地址、addressLabel 地址前是否加「地址：」、
  //   info 說明、coords 座標文字、status 收集狀態、place（傳入時顯示「加入御朱印紀錄」按鈕）、sharedId（可移除的社群地點）
  function infoWindowHtml({ title, subtitle, address, addressLabel = true, info, coords, status, place, sharedId }) {
    const addBtn = place
      ? `<button type="button" class="iw-btn-add" onclick="openAddFromMap('${escapeJs(place.name)}', '${escapeJs(place.pref)}', ${Number(place.lat)}, ${Number(place.lng)}, '${escapeJs(place.address)}', '${escapeJs(place.info)}', '${escapeJs(place.placeId || "")}')">＋ 加入御朱印紀錄</button>`
      : "";
    const deleteBtn = sharedId
      ? `<button type="button" class="iw-btn-delete" onclick="deleteSharedShrineById('${escapeJs(sharedId)}')">移除社群地點</button>`
      : "";
    return `
      <div class="iw">
        <div class="iw-title">${escapeHtml(title)}</div>
        ${subtitle ? `<div class="iw-sub">${escapeHtml(subtitle)}</div>` : ""}
        ${address ? `<div class="iw-addr">${addressLabel ? "<strong>地址：</strong>" : ""}${escapeHtml(address)}</div>` : ""}
        ${info ? `<div class="iw-info">${escapeHtml(info)}</div>` : ""}
        ${coords ? `<div class="iw-info">${escapeHtml(coords)}</div>` : ""}
        ${status ? `<div class="iw-status">${escapeHtml(status)}</div>` : ""}
        <div class="iw-actions">${addBtn}${deleteBtn}</div>
      </div>
    `;
  }

  // 目前檢視範圍內，這個地點有幾筆紀錄
  function countRecordsAt(place) {
    return getVisibleMemberRecords().filter((r) => recordMatchesShrine(r, place)).length;
  }

  // ===== 地圖載入 =====

  // 載入 Google Maps JavaScript API（loading=async，含 places 函式庫）；已載入時直接初始化
  function loadGoogleMapsOnce() {
    if (window.google && window.google.maps) {
      initJapanMap();
      return;
    }
    if (state.mapScriptLoaded) return;
    state.mapScriptLoaded = true;

    window.initJapanMap = initJapanMap;
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&libraries=places&loading=async&language=zh-TW&callback=initJapanMap`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      console.error("Google Maps 腳本載入失敗，請檢查 API Key 與網路狀態。");
      state.mapScriptLoaded = false;
    };
    document.head.appendChild(script);
  }

  // 建立地圖與點擊事件（只建立一次），並畫出標記
  function initJapanMap() {
    const mapEl = document.getElementById("japanMap");
    if (!mapEl || !window.google || !window.google.maps) return;

    if (!state.gMap) {
      const gMap = new google.maps.Map(mapEl, {
        center: REGION_VIEWS.ALL.center,
        zoom: REGION_VIEWS.ALL.zoom,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true
      });
      const infoWindow = new google.maps.InfoWindow();
      Object.assign(state, { gMap, activeInfoWindow: infoWindow });
      gMap.addListener("click", (event) => handleMapClick(event, gMap, infoWindow));
    }

    renderMapMarkers();
  }

  // 點地圖：點到 Google 地標時查出名稱與地址；點空白處只用座標推算縣名
  async function handleMapClick(event, gMap, infoWindow) {
    if (!event.latLng) return;
    const lat = event.latLng.lat();
    const lng = event.latLng.lng();
    let pref = guessPrefectureByCoords(lat, lng);
    let name = "";
    let address = pref;
    let info = "於地圖點擊選取的地點";
    let placeId = "";

    if (event.placeId) {
      if (typeof event.stop === "function") event.stop(); // 不要跳出 Google 預設的地標視窗
      const detail = await fetchPlaceDetails(event.placeId);
      if (detail) {
        placeId = event.placeId;
        name = detail.name || "";
        address = detail.address || pref;
        pref = normalizePrefecture(`${detail.name} ${detail.address}`, lat, lng);
        info = "透過 Google 地圖點選的地標";
      }
    }

    const count = name ? countRecordsAt({ name, lat, lng, pref, placeId }) : 0;
    infoWindow.setContent(infoWindowHtml({
      title: name || "地圖選取地點",
      subtitle: `${pref}${name ? `・${count > 0 ? `已收集 ${count} 筆` : "尚未收集"}` : ""}`,
      address,
      addressLabel: false,
      coords: `座標：${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      place: { name, pref, lat, lng, address, info, placeId }
    }));
    infoWindow.setPosition(event.latLng);
    infoWindow.open(gMap);
  }

  // ===== 標記與路線 =====

  // 重新繪製目前地區（或選定路線）的社寺標記：路線站點紅底黃框、已收集黃色、未收集紅色
  function renderMapMarkers() {
    const { gMap, activeRegion, activeInfoWindow, selectedRouteId } = state;
    if (!gMap || !window.google || !window.google.maps) return;

    state.gMarkers.forEach((m) => m.setMap(null));
    const activeRoute = getAllRoutes().find((r) => r.id === selectedRouteId) || null;
    const isInRoute = getRouteStopMatcher(activeRoute);

    state.gMarkers = getAllShrines()
      .filter((s) => activeRegion === "ALL" || s.region === activeRegion || isInRoute(s))
      .filter((s) => typeof s.lat === "number" && typeof s.lng === "number")
      .map((shrine) => {
        const collected = isShrineCollected(shrine);
        const inRoute = isInRoute(shrine);
        const marker = new google.maps.Marker({
          position: { lat: shrine.lat, lng: shrine.lng },
          map: gMap,
          title: `${shrine.name} (${shrine.pref})`,
          zIndex: inRoute ? 30 : (collected ? 20 : 10),
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: inRoute ? 9.5 : (collected ? 8 : 7),
            fillColor: inRoute ? "#9e2a2b" : (collected ? "#f4b400" : "#d93025"),
            fillOpacity: 1,
            strokeColor: inRoute ? "#fde68a" : "#ffffff",
            strokeWeight: inRoute ? 2.5 : 1.5
          }
        });

        marker.addListener("click", () => {
          const place = shrineToPlace(shrine);
          const count = countRecordsAt(shrine);
          activeInfoWindow.setContent(infoWindowHtml({
            title: shrine.name,
            subtitle: `${shrine.pref}・${place.kind}${inRoute ? "・★ 路線站點" : ""}`,
            address: place.address,
            info: place.info,
            status: collected ? `已收集（${count} 筆紀錄）` : "尚未收集",
            place,
            sharedId: shrine.isShared && shrine.canDeleteShared ? shrine.sharedId : ""
          }));
          activeInfoWindow.open(gMap, marker);
        });
        return marker;
      });

    renderSelectedRouteOverlay();
  }

  // 清掉路線連線，並收起上方的路線說明
  function clearRouteOverlay() {
    if (state.routePolyline) state.routePolyline.setMap(null);
    state.routeDistanceMarkers.forEach((m) => m.setMap(null));
    Object.assign(state, { routePolyline: null, routeDistanceMarkers: [] });
    document.getElementById("activeRouteBanner")?.classList.remove("open");
  }

  // 在地圖上畫出選定路線的站點連線與站間距離（沒有座標的站點略過）
  function renderSelectedRouteOverlay() {
    const { gMap, selectedRouteId } = state;
    clearRouteOverlay();
    if (!selectedRouteId) lastFittedRouteId = null;
    if (!selectedRouteId || !gMap || !window.google?.maps) return;

    const route = getAllRoutes().find((r) => r.id === selectedRouteId);
    const stops = route ? getRouteStopPlaces(route).filter((p) => typeof p.lat === "number" && typeof p.lng === "number") : [];
    if (!stops.length) return;

    const path = stops.map((p) => ({ lat: p.lat, lng: p.lng }));
    const polyline = new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: "#9e2a2b",
      strokeOpacity: 0.9,
      strokeWeight: 4,
      map: gMap
    });

    // 每段中間放一個只有文字的標記顯示距離
    const { legs, totalKm } = computeRouteLegs(stops);
    const distanceMarkers = legs.map((km, i) => new google.maps.Marker({
      position: { lat: (stops[i].lat + stops[i + 1].lat) / 2, lng: (stops[i].lng + stops[i + 1].lng) / 2 },
      map: gMap,
      clickable: false,
      zIndex: 40,
      label: { text: formatDistanceText(km), color: "#9e2a2b", fontSize: "11px", fontWeight: "700" },
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 1, fillOpacity: 0, strokeOpacity: 0 }
    }));
    Object.assign(state, { routePolyline: polyline, routeDistanceMarkers: distanceMarkers });

    if (lastFittedRouteId !== selectedRouteId) {
      lastFittedRouteId = selectedRouteId;
      if (path.length === 1) {
        gMap.setCenter(path[0]);
        gMap.setZoom(13);
      } else {
        const bounds = new google.maps.LatLngBounds();
        path.forEach((pt) => bounds.extend(pt));
        gMap.fitBounds(bounds, 60);
      }
    }

    const banner = document.getElementById("activeRouteBanner");
    if (banner) {
      const legTexts = legs.map((km, i) => `第${i + 1}→${i + 2}站 ${formatDistanceText(km)}`);
      document.getElementById("activeRouteTitle").textContent = `路線連線檢視：${route.title}（共 ${stops.length} 站）`;
      document.getElementById("activeRouteSummary").textContent = stops.length > 1
        ? `站間直線總長約 ${formatDistanceText(totalKm)}（${legTexts.join("、")}）`
        : `起點：${stops[0].name}`;
      banner.classList.add("open");
    }
  }

  // 取消地圖上目前選取的路線，並更新標記與下方清單
  function clearSelectedRoute() {
    state.selectedRouteId = null;
    renderMapMarkers();
    renderRoutesPanel();
    renderShrineList();
  }

  // ===== 地圖搜尋框 =====

  const mapSearch = createPlaceSearchBox({
    inputId: "shrineJumpInput",
    dropdownId: "mapSearchResults",
    onSelect: (item) => {
      document.getElementById("shrineJumpInput").value = item.name;
      mapSearch.close();
      focusCandidateOnMap(item);
    }
  });

  // 按下搜尋按鈕或 Enter：合併內建與 Google 結果，跳到第一筆；找不到時提示（不受字數限制）
  async function executeMapSearch() {
    const keyword = (document.getElementById("shrineJumpInput")?.value || "").trim();
    if (!keyword) {
      alert("請先輸入神社、神宮或寺廟名稱！");
      return;
    }
    loadGoogleMapsOnce();
    const merged = await mapSearch.searchNow(keyword);
    if (merged.length > 0) {
      focusCandidateOnMap(merged[0]);
      return;
    }
    alert(`找不到「${keyword}」，請確認已在 Google Cloud 啟用 Places API (New)，或嘗試輸入更完整的神社／寺廟名稱。`);
  }

  // 清除地圖搜尋框與下拉清單
  function clearMapSearch() {
    const inputEl = document.getElementById("shrineJumpInput");
    if (inputEl) inputEl.value = "";
    mapSearch.reset();
  }

  // 讓地圖移到指定地點、放大並開啟資訊視窗。
  // 地圖還沒載入完成時，每 0.4 秒重試一次，最多約 6 秒
  function focusCandidateOnMap(item, attempt = 0) {
    const { gMap, activeInfoWindow } = state;
    if (!gMap || !activeInfoWindow || !window.google || !window.google.maps) {
      if (attempt === 0) loadGoogleMapsOnce();
      if (attempt < 15) setTimeout(() => focusCandidateOnMap(item, attempt + 1), 400);
      return;
    }

    const pos = { lat: item.lat, lng: item.lng };
    gMap.setCenter(pos);
    gMap.setZoom(15);
    const count = countRecordsAt(item);
    activeInfoWindow.setContent(infoWindowHtml({
      title: item.name,
      subtitle: `${item.pref}・${item.kind || "社寺"}`,
      address: item.address,
      info: item.info,
      status: count > 0 ? `已收集（${count} 筆紀錄）` : "尚未收集",
      place: item
    }));
    activeInfoWindow.setPosition(pos);
    activeInfoWindow.open(gMap);
  }

  // 點選上方地區按鈕：地圖移到該地區，標記與社寺清單同步更新
  function selectRegion(region, btnEl) {
    state.activeRegion = region;
    document.querySelectorAll("#regionPills .pill").forEach((b) => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const { gMap } = state;
    if (gMap && REGION_VIEWS[region]) {
      gMap.setCenter(REGION_VIEWS[region].center);
      gMap.setZoom(REGION_VIEWS[region].zoom);
    }
    renderMapMarkers();
    renderShrineList();
  }

  // 找到社寺並在地圖上開啟（路線站點、社寺清單點選時用）。
  // 有 placeId 時優先用 placeId 找，有座標時用「名稱＋座標」找（才分得出同名的不同社寺）；
  // 清單裡沒有但知道座標時直接移過去；都沒有時改用名稱搜尋
  function focusAndOpenShrine(shrineName, lat = null, lng = null, placeId = "") {
    const hasPos = Number.isFinite(lat) && Number.isFinite(lng);
    const target = findShrineByName(shrineName, { lat, lng, placeId });
    if (target) {
      focusCandidateOnMap(shrineToPlace(target));
      return;
    }
    if (hasPos) {
      const pref = guessPrefectureByCoords(lat, lng);
      focusCandidateOnMap(shrineToPlace({ name: shrineName, pref, kind: "社寺", lat, lng, address: pref, placeId }));
      return;
    }
    const inputEl = document.getElementById("shrineJumpInput");
    if (inputEl) inputEl.value = shrineName;
    executeMapSearch();
  }

  return {
    loadGoogleMapsOnce,
    renderMapMarkers,
    clearSelectedRoute,
    handleMapSearchInput: mapSearch.handleInput,
    executeMapSearch,
    clearMapSearch,
    selectRegion,
    focusAndOpenShrine
  };
}
