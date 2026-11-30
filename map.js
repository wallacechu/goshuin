// Google 地圖載入、地點搜尋、地標點擊、標記渲染與路線連線模組


export function createMapModule(deps) {
  const {
    GOOGLE_MAPS_API_KEY,
    PREFECTURES,
    PRESET_SHRINES,
    REGION_VIEWS,
    getContext,
    setContext,
    getAllRoutes,
    getAllShrines,
    getVisibleMemberRecords,
    isShrineCollected,
    calculateDistanceKm,
    formatDistanceText,
    escapeHtml,
    escapeJs,
    openAddFromMap,
    deleteSharedShrineById,
    renderRoutesPanel,
    renderShrineList
  } = deps;

  // 若 app.js 尚未掛載到 window，先補上安全參考，避免 HTML 內聯事件找不到函式
  if (typeof window !== "undefined") {
    if (typeof renderShrineList === "function" && !window.renderShrineList) {
      window.renderShrineList = renderShrineList;
    }
    if (typeof renderRoutesPanel === "function" && !window.renderRoutesPanel) {
      window.renderRoutesPanel = renderRoutesPanel;
    }
    if (typeof openAddFromMap === "function" && !window.openAddFromMap) {
      window.openAddFromMap = openAddFromMap;
    }
    if (typeof deleteSharedShrineById === "function" && !window.deleteSharedShrineById) {
      window.deleteSharedShrineById = deleteSharedShrineById;
    }
  }

  // 搜尋輸入防抖動計時器
  let searchDebounceTimer = null;

  // 將字串安全轉為可放入單引號 JS 參數的字元（移除換行避免中斷 inline onclick）
  function safeJsStr(val) {
    const cleaned = String(val ?? "").replace(/\r?\n/g, " ");
    return typeof escapeJs === "function"
      ? escapeJs(cleaned)
      : cleaned.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
  }

  // 產生「＋ 加入御朱印紀錄」按鈕 HTML，確保點選地標或搜尋結果都能順利呼叫開啟表單
  function buildAddRecordBtnHtml(name, pref, lat, lng, address, info) {
    const safeName = safeJsStr(name);
    const safePref = safeJsStr(pref);
    const safeAddr = safeJsStr(address);
    const safeInfo = safeJsStr(info);
    return `
      <button type="button"
        style="background:#9e2a2b; color:#fff; border:none; border-radius:7px; padding:5px 9px; font-size:12px; font-weight:600; cursor:pointer;"
        onclick="(window.openAddFromMap || function(){ alert('找不到 openAddFromMap 函式，請檢查 app.js 是否掛載至 window'); })('${safeName}', '${safePref}', ${Number(lat)}, ${Number(lng)}, '${safeAddr}', '${safeInfo}')">
        ＋ 加入御朱印紀錄
      </button>
    `;
  }

  // 載入 Google Maps JavaScript API（僅載入一次，並帶入 places 函式庫）
  function loadGoogleMapsOnce() {
    if (window.google && window.google.maps) {
      initJapanMap();
      return;
    }
    const { mapScriptLoaded } = getContext();
    if (mapScriptLoaded) return;
    setContext({ mapScriptLoaded: true });

    window.initJapanMap = initJapanMap;
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&libraries=places&language=zh-TW&callback=initJapanMap`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      console.error("Google Maps 腳本載入失敗，請檢查 API Key 與網路狀態。");
      setContext({ mapScriptLoaded: false });
    };
    document.head.appendChild(script);
  }

  // 透過 placeId 查詢 Google 地圖上被點選地標的詳細名稱與地址
  function fetchPlaceDetailsById(placeId, mapInstance) {
    return new Promise((resolve) => {
      if (!placeId || !window.google?.maps?.places?.PlacesService) {
        resolve(null);
        return;
      }
      const dummyDiv = document.createElement("div");
      const service = new google.maps.places.PlacesService(mapInstance || dummyDiv);
      service.getDetails(
        {
          placeId,
          fields: ["name", "formatted_address", "geometry"]
        },
        (place, status) => {
          if (status !== google.maps.places.PlacesServiceStatus.OK || !place) {
            resolve(null);
            return;
          }
          const lat = place.geometry?.location?.lat?.();
          const lng = place.geometry?.location?.lng?.();
          if (typeof lat !== "number" || typeof lng !== "number") {
            resolve(null);
            return;
          }
          resolve({
            name: place.name || "",
            address: place.formatted_address || "",
            lat,
            lng
          });
        }
      );
    });
  }

  // 初始化日本地圖實例、地標/空白處點擊事件與 InfoWindow
  function initJapanMap() {
    const mapEl = document.getElementById("japanMap");
    if (!mapEl || !window.google || !window.google.maps) return;

    const { gMap } = getContext();
    if (!gMap) {
      const createdMap = new google.maps.Map(mapEl, {
        center: REGION_VIEWS.ALL.center,
        zoom: REGION_VIEWS.ALL.zoom,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true
      });
      const createdInfoWindow = new google.maps.InfoWindow();
      setContext({ gMap: createdMap, activeInfoWindow: createdInfoWindow });

      // 點擊地圖上既有地標（POI）或空白處：若為地標則嘗試帶出地點名稱與地址，方便直接新增御朱印
      createdMap.addListener("click", async (event) => {
        if (!event.latLng) return;
        const lat = event.latLng.lat();
        const lng = event.latLng.lng();
        let guessedPref = guessPrefectureByCoords(lat, lng);
        let placeName = "";
        let placeAddress = guessedPref;
        let placeInfo = "於地圖點擊選取的地點";

        if (event.placeId) {
          // 阻止 Google 預設地標氣泡干擾，改由自訂 InfoWindow 提供「＋ 加入御朱印紀錄」
          if (typeof event.stop === "function") {
            event.stop();
          }
          const detail = await fetchPlaceDetailsById(event.placeId, createdMap);
          if (detail) {
            placeName = detail.name || "";
            placeAddress = detail.address || guessedPref;
            guessedPref = normalizePrefecture(detail.address || guessedPref);
            placeInfo = detail.address ? `地址：${detail.address}` : "於地圖點選的地點";
          }
        }

        const visibleRecs = getVisibleMemberRecords();
        const matchedCount = placeName
          ? visibleRecs.filter((r) => r.shrineName === placeName).length
          : 0;

        createdInfoWindow.setContent(`
          <div style="min-width:205px; max-width:255px; font-size:12px; line-height:1.45;">
            <div style="font-weight:700; font-size:13px; margin-bottom:4px;">
              ${escapeHtml(placeName || "地圖選取地點")}
            </div>
            <div style="color:#9e2a2b; font-size:11px; font-weight:600; margin-bottom:3px;">
              ${escapeHtml(guessedPref)}${placeName ? `・${matchedCount > 0 ? `已收集 ${matchedCount} 筆` : "尚未收集"}` : ""}
            </div>
            <div style="color:#4b5563; font-size:11px; margin-bottom:4px;">${escapeHtml(placeAddress)}</div>
            <div style="color:#6e665f; font-size:11px; margin-bottom:8px;">座標：${lat.toFixed(4)}, ${lng.toFixed(4)}</div>
            ${buildAddRecordBtnHtml(placeName, guessedPref, lat, lng, placeAddress, placeInfo)}
          </div>
        `);
        createdInfoWindow.setPosition(event.latLng);
        createdInfoWindow.open(createdMap);
      });
    }

    renderMapMarkers();
  }

  // 重新繪製目前地區或選定路線的社寺地標，並綁定點擊地標開啟詳情與新增御朱印按鈕
  function renderMapMarkers() {
    const { gMap, gMarkers, activeRegion, activeInfoWindow, selectedRouteId } = getContext();
    if (!gMap || !window.google || !window.google.maps) return;

    gMarkers.forEach((m) => m.setMap(null));
    const nextMarkers = [];

    const allRoutes = getAllRoutes();
    const activeRoute = allRoutes.find((r) => r.id === selectedRouteId) || null;
    const routeStopSet = new Set(activeRoute ? activeRoute.stops : []);

    const shrines = getAllShrines().filter(
      (s) => activeRegion === "ALL" || s.region === activeRegion || routeStopSet.has(s.name)
    );
    const visibleRecs = getVisibleMemberRecords();

    shrines.forEach((shrine) => {
      if (typeof shrine.lat !== "number" || typeof shrine.lng !== "number") return;

      const collected = isShrineCollected(shrine.name);
      const inSelectedRoute = routeStopSet.has(shrine.name);

      const marker = new google.maps.Marker({
        position: { lat: shrine.lat, lng: shrine.lng },
        map: gMap,
        title: `${shrine.name} (${shrine.pref})`,
        zIndex: inSelectedRoute ? 30 : (collected ? 20 : 10),
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: inSelectedRoute ? 9.5 : (collected ? 8 : 7),
          fillColor: inSelectedRoute ? "#9e2a2b" : (collected ? "#f4b400" : "#d93025"),
          fillOpacity: 1,
          strokeColor: inSelectedRoute ? "#fde68a" : "#ffffff",
          strokeWeight: inSelectedRoute ? 2.5 : 1.5
        }
      });

      // 點擊既有地標：顯示社寺資訊、收集狀態與「＋ 加入御朱印紀錄」按鈕
      marker.addListener("click", () => {
        const matched = visibleRecs.filter((r) => r.shrineName === shrine.name);
        const addrText = shrine.address || `${shrine.pref}（${shrine.kind || "社寺"}）`;
        const infoText = shrine.info || "日本神社・神宮・寺廟參拜聖地。";
        const deleteSharedBtn = shrine.isShared && shrine.canDeleteShared
          ? `<button type="button" style="background:#fee2e2; color:#b91c1c; border:none; border-radius:7px; padding:5px 8px; font-size:11px; font-weight:700; cursor:pointer; margin-left:6px;" onclick="(window.deleteSharedShrineById || function(){})('${safeJsStr(shrine.sharedId)}')">移除社群地點</button>`
          : "";

        activeInfoWindow.setContent(`
          <div style="max-width:255px; font-size:12px; line-height:1.45;">
            <div style="font-weight:700; font-size:14px; margin-bottom:2px;">${escapeHtml(shrine.name)}</div>
            <div style="color:#9e2a2b; font-size:11px; font-weight:600; margin-bottom:4px;">${escapeHtml(shrine.pref)}・${escapeHtml(shrine.kind || "社寺")}${inSelectedRoute ? "・★ 路線站點" : ""}</div>
            <div style="color:#4b5563; font-size:11px; margin-bottom:4px;"><strong>地址：</strong>${escapeHtml(addrText)}</div>
            <div style="color:#6e665f; font-size:11px; margin-bottom:6px;">${escapeHtml(infoText)}</div>
            <div style="margin-bottom:8px; font-weight:600;">
              ${collected ? `已收集（${matched.length} 筆紀錄）` : "尚未收集"}
            </div>
            <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
              ${buildAddRecordBtnHtml(shrine.name, shrine.pref, shrine.lat, shrine.lng, addrText, infoText)}
              ${deleteSharedBtn}
            </div>
          </div>
        `);
        activeInfoWindow.open(gMap, marker);
      });

      nextMarkers.push(marker);
    });

    setContext({ gMarkers: nextMarkers });
    renderSelectedRouteOverlay();
  }

  // 在地圖上繪製選定路線的站點連線與站間距離標示
  function renderSelectedRouteOverlay() {
    const { gMap, routePolyline, routeDistanceMarkers, selectedRouteId } = getContext();
    if (routePolyline) {
      routePolyline.setMap(null);
    }
    routeDistanceMarkers.forEach((m) => m.setMap(null));

    const banner = document.getElementById("activeRouteBanner");
    if (!selectedRouteId || !gMap || !window.google?.maps) {
      setContext({ routePolyline: null, routeDistanceMarkers: [] });
      if (banner) banner.classList.remove("open");
      return;
    }

    const route = getAllRoutes().find((r) => r.id === selectedRouteId);
    if (!route || !route.stops || route.stops.length === 0) {
      setContext({ routePolyline: null, routeDistanceMarkers: [] });
      if (banner) banner.classList.remove("open");
      return;
    }

    const allShrines = getAllShrines();
    const stopCoords = route.stops.map((stopName, idx) => {
      const detail = Array.isArray(route.stopDetails) ? route.stopDetails[idx] : null;
      const found = allShrines.find((s) => s.name === stopName);
      if (found) {
        return { name: stopName, lat: found.lat, lng: found.lng, pref: found.pref || "" };
      }
      if (detail && typeof detail.lat === "number" && typeof detail.lng === "number") {
        return { name: stopName, lat: detail.lat, lng: detail.lng, pref: detail.pref || "" };
      }
      return null;
    }).filter(Boolean);

    if (stopCoords.length === 0) {
      setContext({ routePolyline: null, routeDistanceMarkers: [] });
      if (banner) banner.classList.remove("open");
      return;
    }

    const path = stopCoords.map((c) => ({ lat: c.lat, lng: c.lng }));
    const createdPolyline = new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: "#9e2a2b",
      strokeOpacity: 0.9,
      strokeWeight: 4,
      map: gMap
    });

    const createdDistMarkers = [];
    let totalKm = 0;
    const legTexts = [];

    for (let i = 0; i < stopCoords.length - 1; i++) {
      const a = stopCoords[i];
      const b = stopCoords[i + 1];
      const distKm = calculateDistanceKm(a.lat, a.lng, b.lat, b.lng);
      totalKm += distKm;
      const labelStr = formatDistanceText(distKm);
      legTexts.push(`第${i + 1}→${i + 2}站 ${labelStr}`);

      const midLat = (a.lat + b.lat) / 2;
      const midLng = (a.lng + b.lng) / 2;
      const distMarker = new google.maps.Marker({
        position: { lat: midLat, lng: midLng },
        map: gMap,
        clickable: false,
        zIndex: 40,
        label: {
          text: labelStr,
          color: "#9e2a2b",
          fontSize: "11px",
          fontWeight: "700"
        },
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 1,
          fillOpacity: 0,
          strokeOpacity: 0
        }
      });
      createdDistMarkers.push(distMarker);
    }

    setContext({ routePolyline: createdPolyline, routeDistanceMarkers: createdDistMarkers });

    const bounds = new google.maps.LatLngBounds();
    path.forEach((pt) => bounds.extend(pt));
    if (path.length === 1) {
      gMap.setCenter(path[0]);
      gMap.setZoom(13);
    } else {
      gMap.fitBounds(bounds, 60);
    }

    if (banner) {
      document.getElementById("activeRouteTitle").textContent = `路線連線檢視：${route.title}（共 ${stopCoords.length} 站）`;
      document.getElementById("activeRouteSummary").textContent =
        stopCoords.length > 1
          ? `站間直線總長約 ${formatDistanceText(totalKm)}（${legTexts.join("、")}）`
          : `起點：${stopCoords[0].name}`;
      banner.classList.add("open");
    }
  }

  // 取消目前選取的路線連線顯示
  function clearSelectedRoute() {
    setContext({ selectedRouteId: null });
    renderMapMarkers();
    if (typeof renderRoutesPanel === "function") renderRoutesPanel();
    if (typeof renderShrineList === "function") renderShrineList();
  }

  // 從地址或名稱文字標準化對應到 47 都道府縣之一
  function normalizePrefecture(rawText = "") {
    if (!rawText) return "東京都";
    const cleaned = String(rawText).replace(/^(日本|Japan)[、,\s]*/i, "");
    const direct = PREFECTURES.find((p) => cleaned.includes(p));
    if (direct) return direct;

    const aliasMap = {
      "東京": "東京都", "京都": "京都府", "大阪": "大阪府", "北海道": "北海道",
      "神奈川": "神奈川県", "千葉": "千葉県", "埼玉": "埼玉県", "愛知": "愛知県",
      "兵庫": "兵庫県", "福岡": "福岡県", "奈良": "奈良県", "三重": "三重県",
      "靜岡": "静岡県", "静岡": "静岡県", "廣島": "広島県", "広島": "広島県",
      "宮城": "宮城県", "長野": "長野県", "鹿兒島": "鹿児島県", "鹿児島": "鹿児島県",
      "沖繩": "沖縄県", "沖縄": "沖縄県", "香川": "香川県", "愛媛": "愛媛県",
      "德島": "徳島県", "島根": "島根県", "和歌山": "和歌山県", "滋賀": "滋賀県",
      "福井": "福井県", "青森": "青森県", "岩手": "岩手県", "山形": "山形県"
    };
    for (const [k, v] of Object.entries(aliasMap)) {
      if (cleaned.includes(k)) return v;
    }
    return "東京都";
  }

  // 依據經緯度粗略推測所在都道府縣
  function guessPrefectureByCoords(lat, lng) {
    if (lat >= 41.3 && lng >= 139.8) return "北海道";
    if (lat >= 34.4 && lat <= 35.4 && lng >= 135.1 && lng <= 136.0) return "大阪府";
    if (lat >= 34.8 && lat <= 35.6 && lng >= 135.4 && lng <= 136.0) return "京都府";
    if (lat >= 35.5 && lat <= 35.9 && lng >= 139.5 && lng <= 140.0) return "東京都";
    if (lat >= 35.1 && lat <= 35.6 && lng >= 139.0 && lng <= 139.7) return "神奈川県";
    return "東京都";
  }

  // 搜尋本地內建與社群共享社寺清單
  function searchLocalShrines(keyword) {
    const q = String(keyword || "").trim().toLowerCase();
    if (!q) return [];
    return getAllShrines()
      .filter((s) =>
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.pref && s.pref.toLowerCase().includes(q)) ||
        (s.kind && s.kind.toLowerCase().includes(q)) ||
        (s.address && s.address.toLowerCase().includes(q))
      )
      .slice(0, 8)
      .map((s) => ({
        source: "local",
        name: s.name,
        pref: s.pref,
        kind: s.kind || "社寺",
        lat: s.lat,
        lng: s.lng,
        address: s.address || `${s.pref}（${s.kind || "社寺"}）`,
        info: s.info || "日本神社・神宮・寺廟參拜聖地。",
        badge: s.isShared ? "社群地點" : "內建清單"
      }));
  }

  // 將單筆 Google Place 物件標準化為候選地點格式
  function mapPlaceToCandidate(place, fallbackName) {
    if (!place?.location) return null;
    const rawDisplayName = place.displayName;
    const name = typeof rawDisplayName === "string"
      ? rawDisplayName
      : (rawDisplayName?.text || place.name || fallbackName);
    const address = place.formattedAddress || place.formatted_address || "";
    const lat = typeof place.location.lat === "function" ? place.location.lat() : place.location.lat;
    const lng = typeof place.location.lng === "function" ? place.location.lng() : place.location.lng;
    if (typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
      return null;
    }
    const kind = name.includes("神宮") ? "神宮" : (name.includes("寺") || name.includes("院") ? "寺廟" : "神社");
    return {
      source: "google",
      name,
      pref: normalizePrefecture(address),
      kind,
      lat,
      lng,
      address: address || "日本各地社寺",
      info: address ? `地址：${address}` : "透過 Google 地圖搜尋找到的日本社寺。",
      badge: "Google 地圖"
    };
  }

  // 呼叫 Google Places 搜尋日本社寺（支援新版 Place.searchByText 與傳統 PlacesService textSearch）
  function searchPlacesTextNew(queryText) {
    return new Promise((resolve) => {
      if (!window.google || !window.google.maps) {
        resolve([]);
        return;
      }

      const searchQuery = `${queryText} 日本`;

      // 1. 嘗試新版 Place.searchByText
      if (window.google.maps.places?.Place?.searchByText) {
        window.google.maps.places.Place.searchByText({
          textQuery: searchQuery,
          fields: ["displayName", "formattedAddress", "location"],
          language: "zh-TW",
          region: "JP",
          maxResultCount: 8
        })
          .then(({ places }) => {
            const mapped = (places || [])
              .map((p) => mapPlaceToCandidate(p, queryText))
              .filter(Boolean);
            resolve(mapped);
          })
          .catch((err) => {
            console.warn("Place.searchByText 查詢失敗，改用 PlacesService 備援：", err?.message || err);
            runLegacyTextSearch();
          });
        return;
      }

      runLegacyTextSearch();

      function runLegacyTextSearch() {
        const { gMap } = getContext();
        if (window.google.maps.places?.PlacesService) {
          const dummyDiv = document.createElement("div");
          const service = new google.maps.places.PlacesService(gMap || dummyDiv);
          service.textSearch(
            { query: searchQuery },
            (results, status) => {
              if (status !== google.maps.places.PlacesServiceStatus.OK || !Array.isArray(results)) {
                if (status && status !== google.maps.places.PlacesServiceStatus.ZERO_RESULTS) {
                  console.warn("Google Places textSearch 狀態：", status, "（若為 REQUEST_DENIED，請確認 Google Cloud 已啟用 Places API 並允許此網域）");
                }
                resolve([]);
                return;
              }
              const mapped = results
                .slice(0, 8)
                .map((r) => mapPlaceToCandidate(r, queryText))
                .filter(Boolean);
              resolve(mapped);
            }
          );
        } else {
          resolve([]);
        }
      }
    });
  }

  // 渲染搜尋結果下拉選單
  function renderSearchDropdown(candidates) {
    setContext({ currentSearchCandidates: candidates });
    const dropdown = document.getElementById("mapSearchResults");
    if (!dropdown) return;

    if (!candidates.length) {
      dropdown.classList.remove("open");
      dropdown.innerHTML = "";
      return;
    }

    dropdown.innerHTML = candidates.map((item, idx) => `
      <button type="button" class="search-result-item" onclick="selectSearchCandidate(${idx})">
        <div>
          <div class="search-result-title">${escapeHtml(item.name)}</div>
          <div class="search-result-sub">${escapeHtml(item.pref)}・${escapeHtml(item.address)}</div>
        </div>
        <span class="search-result-badge">${escapeHtml(item.badge)}</span>
      </button>
    `).join("");
    dropdown.classList.add("open");
  }

  // 搜尋框輸入時即時比對本地清單並延遲查詢 Google Places（包含尚未建檔的小神社）
  function handleMapSearchInput() {
    const inputEl = document.getElementById("shrineJumpInput");
    if (!inputEl) return;
    const val = inputEl.value.trim();
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);

    if (!val) {
      renderSearchDropdown([]);
      return;
    }

    const localMatches = searchLocalShrines(val);
    renderSearchDropdown(localMatches);

    searchDebounceTimer = setTimeout(async () => {
      const latestVal = document.getElementById("shrineJumpInput")?.value.trim() || "";
      if (latestVal !== val || val.length < 2) return;
      const googleMatches = await searchPlacesTextNew(val);
      const merged = [...localMatches];
      googleMatches.forEach((gm) => {
        if (!merged.some((m) => m.name === gm.name && Math.abs(m.lat - gm.lat) < 0.01)) {
          merged.push(gm);
        }
      });
      renderSearchDropdown(merged.slice(0, 8));
    }, 300);
  }

  // 按下搜尋按鈕或 Enter 執行搜尋並定位到第一筆結果
  async function executeMapSearch() {
    const inputEl = document.getElementById("shrineJumpInput");
    const keyword = (inputEl?.value || "").trim();
    if (!keyword) {
      alert("請先輸入神社、神宮或寺廟名稱！");
      return;
    }

    loadGoogleMapsOnce();

    const localMatches = searchLocalShrines(keyword);
    const googleMatches = await searchPlacesTextNew(keyword);
    const merged = [...localMatches];
    googleMatches.forEach((gm) => {
      if (!merged.some((m) => m.name === gm.name && Math.abs(m.lat - gm.lat) < 0.01)) {
        merged.push(gm);
      }
    });

    if (merged.length > 0) {
      renderSearchDropdown(merged.slice(0, 8));
      focusCandidateOnMap(merged[0]);
      return;
    }

    alert(`找不到「${keyword}」，請確認已啟用 Google Places API，或嘗試輸入更完整的神社／寺廟名稱。`);
  }

  // 清除搜尋框與下拉選單
  function clearMapSearch() {
    const inputEl = document.getElementById("shrineJumpInput");
    if (inputEl) inputEl.value = "";
    renderSearchDropdown([]);
  }

  // 點選搜尋下拉選單中的某個地點
  function selectSearchCandidate(index) {
    const { currentSearchCandidates } = getContext();
    const item = currentSearchCandidates[index];
    if (!item) return;
    const inputEl = document.getElementById("shrineJumpInput");
    if (inputEl) inputEl.value = item.name;
    document.getElementById("mapSearchResults")?.classList.remove("open");
    focusCandidateOnMap(item);
  }

  // 將地圖中心移至候選地點並開啟含「＋ 加入御朱印紀錄」的 InfoWindow
  function focusCandidateOnMap(item) {
    const { gMap, activeInfoWindow } = getContext();
    if (!gMap || !window.google || !window.google.maps) {
      loadGoogleMapsOnce();
      setTimeout(() => {
        const retryCtx = getContext();
        if (retryCtx.gMap && retryCtx.activeInfoWindow) {
          focusCandidateOnMap(item);
        }
      }, 400);
      return;
    }

    const pos = { lat: item.lat, lng: item.lng };
    gMap.setCenter(pos);
    gMap.setZoom(15);

    const visibleRecs = getVisibleMemberRecords();
    const matched = visibleRecs.filter((r) => r.shrineName === item.name);

    activeInfoWindow.setContent(`
      <div style="max-width:255px; font-size:12px; line-height:1.45;">
        <div style="font-weight:700; font-size:14px; margin-bottom:2px;">${escapeHtml(item.name)}</div>
        <div style="color:#9e2a2b; font-size:11px; font-weight:600; margin-bottom:4px;">${escapeHtml(item.pref)}・${escapeHtml(item.kind || "社寺")}</div>
        <div style="color:#4b5563; font-size:11px; margin-bottom:4px;"><strong>地址：</strong>${escapeHtml(item.address)}</div>
        <div style="color:#6e665f; font-size:11px; margin-bottom:6px;">${escapeHtml(item.info)}</div>
        <div style="margin-bottom:8px; font-weight:600;">
          ${matched.length > 0 ? `已收集（${matched.length} 筆紀錄）` : "尚未收集"}
        </div>
        ${buildAddRecordBtnHtml(item.name, item.pref, item.lat, item.lng, item.address, item.info)}
      </div>
    `);
    activeInfoWindow.setPosition(pos);
    activeInfoWindow.open(gMap);
  }

  // 切換日本地區標籤，移動地圖視野並重新渲染標記與清單
  function selectRegion(region, btnEl) {
    setContext({ activeRegion: region });
    document.querySelectorAll("#regionPills .pill").forEach((b) => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const { gMap } = getContext();
    if (gMap && REGION_VIEWS[region]) {
      gMap.setCenter(REGION_VIEWS[region].center);
      gMap.setZoom(REGION_VIEWS[region].zoom);
    }
    renderMapMarkers();
    if (typeof renderShrineList === "function") renderShrineList();
  }

  // 依社寺名稱定位到地圖並打開資訊視窗（找不到本地社寺則改走搜尋）
  function focusAndOpenShrine(shrineName) {
    const target = getAllShrines().find((s) => s.name === shrineName);
    if (!target) {
      const inputEl = document.getElementById("shrineJumpInput");
      if (inputEl) inputEl.value = shrineName;
      executeMapSearch();
      return;
    }
    focusCandidateOnMap({
      name: target.name,
      pref: target.pref,
      kind: target.kind || "社寺",
      lat: target.lat,
      lng: target.lng,
      address: target.address || `${target.pref}（${target.kind || "社寺"}）`,
      info: target.info || "日本神社・神宮・寺廟參拜聖地。"
    });
  }

  return {
    loadGoogleMapsOnce,
    initJapanMap,
    renderMapMarkers,
    renderSelectedRouteOverlay,
    clearSelectedRoute,
    normalizePrefecture,
    guessPrefectureByCoords,
    searchLocalShrines,
    searchPlacesTextNew,
    renderSearchDropdown,
    handleMapSearchInput,
    executeMapSearch,
    clearMapSearch,
    selectSearchCandidate,
    focusCandidateOnMap,
    selectRegion,
    focusAndOpenShrine
  };
}
