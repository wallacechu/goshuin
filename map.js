// Google 地圖載入、地點搜尋、標記渲染與路線連線模組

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
    document.head.appendChild(script);
  }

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

      createdMap.addListener("click", (event) => {
        if (!event.latLng) return;
        const lat = event.latLng.lat();
        const lng = event.latLng.lng();
        const guessedPref = guessPrefectureByCoords(lat, lng);

        createdInfoWindow.setContent(`
          <div style="min-width:190px; font-size:12px;">
            <div style="font-weight:700; font-size:13px; margin-bottom:4px;">地圖選取地點</div>
            <div style="color:#6e665f; margin-bottom:4px;">都道府縣：${escapeHtml(guessedPref)}</div>
            <div style="color:#6e665f; font-size:11px; margin-bottom:8px;">座標：${lat.toFixed(4)}, ${lng.toFixed(4)}</div>
            <button type="button" style="background:#9e2a2b; color:#fff; border:none; border-radius:7px; padding:5px 9px; font-size:12px; font-weight:600; cursor:pointer;"
              onclick="openAddFromMap('', '${escapeJs(guessedPref)}', ${lat}, ${lng}, '${escapeJs(guessedPref)}', '於地圖點擊選取的地點')">＋ 加入御朱印紀錄</button>
          </div>
        `);
        createdInfoWindow.setPosition(event.latLng);
        createdInfoWindow.open(createdMap);
      });
    }

    renderMapMarkers();
  }

  function renderMapMarkers() {
    const { gMap, gMarkers, activeRegion, activeInfoWindow, selectedRouteId } = getContext();
    if (!gMap || !window.google || !window.google.maps) return;

    gMarkers.forEach((m) => m.setMap(null));
    const nextMarkers = [];

    const allRoutes = getAllRoutes();
    const activeRoute = allRoutes.find((r) => r.id === selectedRouteId) || null;
    const routeStopSet = new Set(activeRoute ? activeRoute.stops : []);

    const shrines = getAllShrines().filter((s) => activeRegion === "ALL" || s.region === activeRegion || routeStopSet.has(s.name));
    const visibleRecs = getVisibleMemberRecords();

    shrines.forEach((shrine) => {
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

      marker.addListener("click", () => {
        const matched = visibleRecs.filter((r) => r.shrineName === shrine.name);
        const addrText = shrine.address || `${shrine.pref}（${shrine.kind || "社寺"}）`;
        const infoText = shrine.info || "日本神社・神宮・寺廟參拜聖地。";
        const deleteSharedBtn = shrine.isShared && shrine.canDeleteShared
          ? `<button type="button" style="background:#fee2e2; color:#b91c1c; border:none; border-radius:7px; padding:5px 8px; font-size:11px; font-weight:700; cursor:pointer; margin-left:6px;" onclick="deleteSharedShrineById('${escapeJs(shrine.sharedId)}')">移除社群地點</button>`
          : "";

        activeInfoWindow.setContent(`
          <div style="max-width:250px; font-size:12px; line-height:1.45;">
            <div style="font-weight:700; font-size:14px; margin-bottom:2px;">${escapeHtml(shrine.name)}</div>
            <div style="color:#9e2a2b; font-size:11px; font-weight:600; margin-bottom:4px;">${escapeHtml(shrine.pref)}・${escapeHtml(shrine.kind || "社寺")}${inSelectedRoute ? "・★ 路線站點" : ""}</div>
            <div style="color:#4b5563; font-size:11px; margin-bottom:4px;"><strong>地址：</strong>${escapeHtml(addrText)}</div>
            <div style="color:#6e665f; font-size:11px; margin-bottom:6px;">${escapeHtml(infoText)}</div>
            <div style="margin-bottom:8px; font-weight:600;">
              ${collected ? `已收集（${matched.length} 筆紀錄）` : "尚未收集"}
            </div>
            <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
              <button type="button" style="background:#9e2a2b; color:#fff; border:none; border-radius:7px; padding:5px 9px; font-size:12px; font-weight:600; cursor:pointer;"
                onclick="openAddFromMap('${escapeJs(shrine.name)}', '${escapeJs(shrine.pref)}', ${shrine.lat}, ${shrine.lng}, '${escapeJs(addrText)}', '${escapeJs(infoText)}')">＋ 加入御朱印紀錄</button>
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

  function renderSelectedRouteOverlay() {
    const { gMap, routePolyline, routeDistanceMarkers, selectedRouteId } = getContext();
    if (routePolyline) {
      routePolyline.setMap(null);
    }
    routeDistanceMarkers.forEach((m) => m.setMap(null));

    const banner = document.getElementById("activeRouteBanner");
    if (!selectedRouteId || !gMap || !window.google?.maps) {
      setContext({ routePolyline: null, routeDistanceMarkers: [] });
      banner.classList.remove("open");
      return;
    }

    const route = getAllRoutes().find((r) => r.id === selectedRouteId);
    if (!route || !route.stops || route.stops.length === 0) {
      setContext({ routePolyline: null, routeDistanceMarkers: [] });
      banner.classList.remove("open");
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
      banner.classList.remove("open");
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

    document.getElementById("activeRouteTitle").textContent = `路線連線檢視：${route.title}（共 ${stopCoords.length} 站）`;
    document.getElementById("activeRouteSummary").textContent =
      stopCoords.length > 1
        ? `站間直線總長約 ${formatDistanceText(totalKm)}（${legTexts.join("、")}）`
        : `起點：${stopCoords[0].name}`;
    banner.classList.add("open");
  }

  function clearSelectedRoute() {
    setContext({ selectedRouteId: null });
    renderMapMarkers();
    renderRoutesPanel();
    renderShrineList();
  }

  function normalizePrefecture(rawText = "") {
    if (!rawText) return "東京都";
    const cleaned = rawText.replace(/^(日本|Japan)[、,\s]*/i, "");
    const direct = PREFECTURES.find((p) => cleaned.includes(p));
    if (direct) return direct;

    const aliasMap = {
      "東京": "東京都", "京都": "京都府", "大阪": "大阪府", "北海道": "北海道",
      "神奈川": "神奈川県", "千葉": "千葉県", "埼玉": "埼玉県", "愛知": "愛知県",
      "兵庫": "兵庫県", "福岡": "福岡県", "奈良": "奈良県", "三重": "三重県",
      "靜岡": "静岡県", "静岡": "静岡県", "廣島": "廣島県", "広島": "広島県",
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

  function guessPrefectureByCoords(lat, lng) {
    if (lat >= 41.3 && lng >= 139.8) return "北海道";
    if (lat >= 34.4 && lat <= 35.4 && lng >= 135.1 && lng <= 136.0) return "大阪府";
    if (lat >= 34.8 && lat <= 35.6 && lng >= 135.4 && lng <= 136.0) return "京都府";
    if (lat >= 35.5 && lat <= 35.9 && lng >= 139.5 && lng <= 140.0) return "東京都";
    if (lat >= 35.1 && lat <= 35.6 && lng >= 139.0 && lng <= 139.7) return "神奈川県";
    return "東京都";
  }

  function searchLocalShrines(keyword) {
    const q = keyword.trim().toLowerCase();
    if (!q) return [];
    return getAllShrines()
      .filter((s) =>
        s.name.toLowerCase().includes(q) ||
        s.pref.toLowerCase().includes(q) ||
        (s.kind && s.kind.toLowerCase().includes(q)) ||
        (s.address && s.address.toLowerCase().includes(q))
      )
      .slice(0, 6)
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

  function searchPlacesTextNew(queryText) {
    return new Promise((resolve) => {
      if (!window.google || !window.google.maps) {
        resolve([]);
        return;
      }

      if (window.google.maps.places?.Place?.searchByText) {
        window.google.maps.places.Place.searchByText({
          textQuery: `${queryText} 日本 神社 神宮 寺`,
          fields: ["displayName", "formattedAddress", "location", "types"],
          language: "zh-TW",
          region: "JP",
          maxResultCount: 8
        })
          .then(({ places }) => {
            const mapped = (places || [])
              .filter((p) => p.location)
              .map((p) => {
                const name = p.displayName || queryText;
                const address = p.formattedAddress || "";
                const lat = typeof p.location.lat === "function" ? p.location.lat() : p.location.lat;
                const lng = typeof p.location.lng === "function" ? p.location.lng() : p.location.lng;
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
              });
            resolve(mapped);
          })
          .catch(() => resolve([]));
        return;
      }

      if (gMap && window.google.maps.places?.PlacesService) {
        const service = new google.maps.places.PlacesService(gMap);
        service.textSearch(
          { query: `${queryText} 日本 神社 神宮 寺` },
          (results, status) => {
            if (status !== google.maps.places.PlacesServiceStatus.OK || !Array.isArray(results)) {
              resolve([]);
              return;
            }
            const mapped = results.slice(0, 8).map((r) => {
              const name = r.name || queryText;
              const address = r.formatted_address || "";
              const lat = r.geometry.location.lat();
              const lng = r.geometry.location.lng();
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
            });
            resolve(mapped);
          }
        );
      } else {
        resolve([]);
      }
    });
  }

  function renderSearchDropdown(candidates) {
    setContext({ currentSearchCandidates: candidates });
    const dropdown = document.getElementById("mapSearchResults");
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

  function handleMapSearchInput() {
    const val = document.getElementById("shrineJumpInput").value.trim();
    clearTimeout(searchDebounceTimer);

    if (!val) {
      renderSearchDropdown([]);
      return;
    }

    const localMatches = searchLocalShrines(val);
    renderSearchDropdown(localMatches);

    searchDebounceTimer = setTimeout(async () => {
      const latestVal = document.getElementById("shrineJumpInput").value.trim();
      if (latestVal !== val || val.length < 2) return;
      const googleMatches = await searchPlacesTextNew(val);
      const merged = [...localMatches];
      googleMatches.forEach((gm) => {
        if (!merged.some((m) => m.name === gm.name && Math.abs(m.lat - gm.lat) < 0.01)) {
          merged.push(gm);
        }
      });
      renderSearchDropdown(merged.slice(0, 8));
    }, 320);
  }

  async function executeMapSearch() {
    const keyword = document.getElementById("shrineJumpInput").value.trim();
    if (!keyword) {
      alert("請先輸入神社、神宮或寺廟名稱！");
      return;
    }

    const localMatches = searchLocalShrines(keyword);
    if (localMatches.length > 0) {
      renderSearchDropdown(localMatches);
      focusCandidateOnMap(localMatches[0]);
      return;
    }

    const googleMatches = await searchPlacesTextNew(keyword);
    if (googleMatches.length > 0) {
      renderSearchDropdown(googleMatches);
      focusCandidateOnMap(googleMatches[0]);
      return;
    }

    alert(`找不到「${keyword}」，請嘗試輸入更完整的神社或寺廟名稱（例如：伏見稻荷大社、淺草寺、今宮神社）。`);
  }

  function clearMapSearch() {
    document.getElementById("shrineJumpInput").value = "";
    renderSearchDropdown([]);
  }

  function selectSearchCandidate(index) {
    const { currentSearchCandidates } = getContext();
    const item = currentSearchCandidates[index];
    if (!item) return;
    document.getElementById("shrineJumpInput").value = item.name;
    document.getElementById("mapSearchResults").classList.remove("open");
    focusCandidateOnMap(item);
  }

  function focusCandidateOnMap(item) {
    const { gMap, activeInfoWindow } = getContext();
    if (!gMap || !window.google || !window.google.maps) {
      loadGoogleMapsOnce();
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
        <button type="button" style="background:#9e2a2b; color:#fff; border:none; border-radius:7px; padding:5px 9px; font-size:12px; font-weight:600; cursor:pointer;"
          onclick="openAddFromMap('${escapeJs(item.name)}', '${escapeJs(item.pref)}', ${item.lat}, ${item.lng}, '${escapeJs(item.address)}', '${escapeJs(item.info)}')">＋ 加入御朱印紀錄</button>
      </div>
    `);
    activeInfoWindow.setPosition(pos);
    activeInfoWindow.open(gMap);
  }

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
    renderShrineList();
  }

  function focusAndOpenShrine(shrineName) {
    const target = getAllShrines().find((s) => s.name === shrineName);
    if (!target) {
      document.getElementById("shrineJumpInput").value = shrineName;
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
