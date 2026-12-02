// Google 地圖載入、地點搜尋、地標點擊、標記渲染與路線連線模組

// 【2-1 修改】escapeHtml、escapeJs 改成直接從 utils.js 引入，
// 不再由 app.js 一層一層傳進來；本檔原本自己寫的一份重複版本也已刪除。
import { escapeHtml, escapeJs, isSearchTextLongEnough } from "./utils.js";
// 【2-2 階段 B 修改】Google Maps 金鑰、地區與社寺資料、共用狀態改成這裡直接 import，
// 不再從 app.js 傳進來。
import { GOOGLE_MAPS_API_KEY } from "./firebase.js";
import { PREFECTURES, REGION_VIEWS } from "./data.js";
import { state } from "./state.js";
// 【同名社寺修正】用「名稱＋位置」判斷是不是同一間社寺
import { recordMatchesShrine, isSameShrine, getRouteStopPlaces, isDuplicateCandidate } from "./shared.js";

// 建立「地圖」模組：載入 Google 地圖、搜尋地點、標記、路線連線。回傳給 app.js 與路線模組使用的函式
export function createMapModule(deps) {
  // 只剩「定義在 app.js / 其他模組」的函式需要傳入（共 9 項）
  const {
    getAllRoutes,
    getAllShrines,
    getVisibleMemberRecords,
    isShrineCollected,
    calculateDistanceKm,
    formatDistanceText,
    renderRoutesPanel,
    renderShrineList
  } = deps;

  // 【2-1 修改】這裡原本有一段「重複註冊 window 函式」的程式碼，已刪除。
  // 原因：app.js 與 records.js 本來就會註冊同名函式（renderShrineList、renderRoutesPanel、
  // openAddFromMap、deleteSharedShrineById），這段只是多餘的備份，還可能造成混淆。

  let searchDebounceTimer = null;

  // 產生地圖資訊視窗裡「＋ 加入御朱印紀錄」按鈕的 HTML（名稱與地址等會先做跳脫，避免 XSS）
  // 【placeId】多帶 placeId，讓新增的紀錄記住是哪一個 Google 地點
  function buildAddRecordBtnHtml(name, pref, lat, lng, address, info, placeId = "") {
    const safeName = escapeJs(name);
    const safePref = escapeJs(pref);
    const safeAddr = escapeJs(address);
    const safeInfo = escapeJs(info);
    const safePlaceId = escapeJs(placeId || "");
    return `
      <button type="button"
        style="background:#9e2a2b; color:#fff; border:none; border-radius:7px; padding:5px 9px; font-size:12px; font-weight:600; cursor:pointer;"
        onclick="(window.openAddFromMap || function(){ alert('找不到 openAddFromMap 函式'); })('${safeName}', '${safePref}', ${Number(lat)}, ${Number(lng)}, '${safeAddr}', '${safeInfo}', '${safePlaceId}')">
        ＋ 加入御朱印紀錄
      </button>
    `;
  }

  // 載入 Google Maps JavaScript API（加入 loading=async 與 places 函式庫）
  function loadGoogleMapsOnce() {
    if (window.google && window.google.maps) {
      initJapanMap();
      return;
    }
    const { mapScriptLoaded } = state; // 【2-2 階段 B 修改】
    if (mapScriptLoaded) return;
    state.mapScriptLoaded = true; // 【2-2 階段 B 修改】

    window.initJapanMap = initJapanMap;
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&libraries=places&loading=async&language=zh-TW&callback=initJapanMap`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      console.error("Google Maps 腳本載入失敗，請檢查 API Key 與網路狀態。");
      state.mapScriptLoaded = false; // 【2-2 階段 B 修改】
    };
    document.head.appendChild(script);
  }

  // 使用新版 Place API 透過 placeId 取得地點詳情
  async function fetchPlaceDetailsNew(placeId) {
    if (!placeId || !window.google?.maps?.places?.Place) return null;
    try {
      const place = new window.google.maps.places.Place({
        id: placeId,
        requestedLanguage: "zh-TW"
      });
      await place.fetchFields({
        fields: ["displayName", "formattedAddress", "location"]
      });
      if (!place.location) return null;
      const lat = typeof place.location.lat === "function" ? place.location.lat() : place.location.lat;
      const lng = typeof place.location.lng === "function" ? place.location.lng() : place.location.lng;
      const rawName = place.displayName;
      const name = typeof rawName === "string" ? rawName : (rawName?.text || "");
      return {
        name,
        address: place.formattedAddress || "",
        lat,
        lng
      };
    } catch (err) {
      console.warn("新版 Place.fetchFields 查詢失敗：", err?.message || err);
      return null;
    }
  }

  // 初始化日本地圖實例與點擊事件
  function initJapanMap() {
    const mapEl = document.getElementById("japanMap");
    if (!mapEl || !window.google || !window.google.maps) return;

    const { gMap } = state; // 【2-2 階段 B 修改】
    if (!gMap) {
      const createdMap = new google.maps.Map(mapEl, {
        center: REGION_VIEWS.ALL.center,
        zoom: REGION_VIEWS.ALL.zoom,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true
      });
      const createdInfoWindow = new google.maps.InfoWindow();
      Object.assign(state, { gMap: createdMap, activeInfoWindow: createdInfoWindow }); // 【2-2 階段 B 修改】

      createdMap.addListener("click", async (event) => {
        if (!event.latLng) return;
        const lat = event.latLng.lat();
        const lng = event.latLng.lng();
        let resolvedPref = guessPrefectureByCoords(lat, lng);
        let placeName = "";
        let placeAddress = resolvedPref;
        let placeInfo = "於地圖點擊選取的地點";
        let clickedPlaceId = ""; // 【placeId】點到 Google 地標時記下 placeId

        if (event.placeId) {
          if (typeof event.stop === "function") {
            event.stop();
          }
          const detail = await fetchPlaceDetailsNew(event.placeId);
          if (detail) {
            clickedPlaceId = event.placeId;
            placeName = detail.name || "";
            placeAddress = detail.address || resolvedPref;
            resolvedPref = normalizePrefecture(`${detail.name} ${detail.address}`, lat, lng);
            placeInfo = "透過 Google 地圖點選的地標";
          }
        }

        const visibleRecs = getVisibleMemberRecords();
        const matchedCount = placeName
          ? visibleRecs.filter((r) => recordMatchesShrine(r, { name: placeName, lat, lng, pref: resolvedPref, placeId: clickedPlaceId })).length
          : 0;

        createdInfoWindow.setContent(`
          <div style="min-width:205px; max-width:255px; font-size:12px; line-height:1.45;">
            <div style="font-weight:700; font-size:13px; margin-bottom:4px;">
              ${escapeHtml(placeName || "地圖選取地點")}
            </div>
            <div style="color:#9e2a2b; font-size:11px; font-weight:600; margin-bottom:3px;">
              ${escapeHtml(resolvedPref)}${placeName ? `・${matchedCount > 0 ? `已收集 ${matchedCount} 筆` : "尚未收集"}` : ""}
            </div>
            <div style="color:#4b5563; font-size:11px; margin-bottom:4px;">${escapeHtml(placeAddress)}</div>
            <div style="color:#6e665f; font-size:11px; margin-bottom:8px;">座標：${lat.toFixed(4)}, ${lng.toFixed(4)}</div>
            ${buildAddRecordBtnHtml(placeName, resolvedPref, lat, lng, placeAddress, placeInfo, clickedPlaceId)}
          </div>
        `);
        createdInfoWindow.setPosition(event.latLng);
        createdInfoWindow.open(createdMap);
      });
    }

    renderMapMarkers();
  }

  // 重新繪製目前地區或選定路線的社寺地標
  function renderMapMarkers() {
    const { gMap, gMarkers, activeRegion, activeInfoWindow, selectedRouteId } = state; // 【2-2 階段 B 修改】
    if (!gMap || !window.google || !window.google.maps) return;

    gMarkers.forEach((m) => m.setMap(null));
    const nextMarkers = [];

    const allRoutes = getAllRoutes();
    const activeRoute = allRoutes.find((r) => r.id === selectedRouteId) || null;
    // 【同名社寺修正】路線站點改用「名稱＋位置」比對，同名但不在路線上的社寺不會被誤標成路線站點
    const routeStopPlaces = activeRoute ? getRouteStopPlaces(activeRoute) : [];
    const isInRoute = (shrine) => routeStopPlaces.some((st) => isSameShrine(st, shrine));

    const shrines = getAllShrines().filter(
      (s) => activeRegion === "ALL" || s.region === activeRegion || isInRoute(s)
    );
    const visibleRecs = getVisibleMemberRecords();

    shrines.forEach((shrine) => {
      if (typeof shrine.lat !== "number" || typeof shrine.lng !== "number") return;

      const collected = isShrineCollected(shrine);
      const inSelectedRoute = isInRoute(shrine);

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
        const matched = visibleRecs.filter((r) => recordMatchesShrine(r, shrine));
        const addrText = shrine.address || `${shrine.pref}（${shrine.kind || "社寺"}）`;
        const infoText = shrine.info || "日本神社・神宮・寺廟參拜聖地。";
        const deleteSharedBtn = shrine.isShared && shrine.canDeleteShared
          ? `<button type="button" style="background:#fee2e2; color:#b91c1c; border:none; border-radius:7px; padding:5px 8px; font-size:11px; font-weight:700; cursor:pointer; margin-left:6px;" onclick="(window.deleteSharedShrineById || function(){})('${escapeJs(shrine.sharedId)}')">移除社群地點</button>`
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
              ${buildAddRecordBtnHtml(shrine.name, shrine.pref, shrine.lat, shrine.lng, addrText, infoText, shrine.placeId || "")}
              ${deleteSharedBtn}
            </div>
          </div>
        `);
        activeInfoWindow.open(gMap, marker);
      });

      nextMarkers.push(marker);
    });

    state.gMarkers = nextMarkers; // 【2-2 階段 B 修改】
    renderSelectedRouteOverlay();
  }

  // 在地圖上繪製選定路線的站點連線與站間距離標示
  function renderSelectedRouteOverlay() {
    const { gMap, routePolyline, routeDistanceMarkers, selectedRouteId } = state; // 【2-2 階段 B 修改】
    if (routePolyline) routePolyline.setMap(null);
    routeDistanceMarkers.forEach((m) => m.setMap(null));

    const banner = document.getElementById("activeRouteBanner");
    if (!selectedRouteId || !gMap || !window.google?.maps) {
      Object.assign(state, { routePolyline: null, routeDistanceMarkers: [] }); // 【2-2 階段 B 修改】
      if (banner) banner.classList.remove("open");
      return;
    }

    const route = getAllRoutes().find((r) => r.id === selectedRouteId);
    if (!route || !route.stops || route.stops.length === 0) {
      Object.assign(state, { routePolyline: null, routeDistanceMarkers: [] }); // 【2-2 階段 B 修改】
      if (banner) banner.classList.remove("open");
      return;
    }

    // 【同名社寺修正】站點座標改用共用的 getRouteStopPlaces（自訂路線優先用存下的座標）
    const stopCoords = getRouteStopPlaces(route).filter((p) => typeof p.lat === "number" && typeof p.lng === "number");

    if (stopCoords.length === 0) {
      Object.assign(state, { routePolyline: null, routeDistanceMarkers: [] }); // 【2-2 階段 B 修改】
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

    Object.assign(state, { routePolyline: createdPolyline, routeDistanceMarkers: createdDistMarkers }); // 【2-2 階段 B 修改】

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

  // 取消地圖上目前選取的路線顯示，並更新標記與下方清單
  function clearSelectedRoute() {
    state.selectedRouteId = null; // 【2-2 階段 B 修改】
    renderMapMarkers();
    if (typeof renderRoutesPanel === "function") renderRoutesPanel();
    if (typeof renderShrineList === "function") renderShrineList();
  }

  // 依據經緯度推算日本主要地區對應的都道府縣
  function guessPrefectureByCoords(lat, lng) {
    if (lat >= 41.3 && lng >= 139.8) return "北海道";
    if (lat >= 34.5 && lat <= 35.4 && lng >= 136.6 && lng <= 137.8) return "愛知県";
    if (lat >= 34.4 && lat <= 35.4 && lng >= 135.1 && lng <= 136.0) return "大阪府";
    if (lat >= 34.8 && lat <= 35.6 && lng >= 135.4 && lng <= 136.0) return "京都府";
    if (lat >= 35.5 && lat <= 35.9 && lng >= 139.5 && lng <= 140.0) return "東京都";
    if (lat >= 35.1 && lat <= 35.6 && lng >= 139.0 && lng <= 139.7) return "神奈川県";
    if (lat >= 34.1 && lat <= 34.8 && lng >= 135.6 && lng <= 136.2) return "奈良県";
    if (lat >= 34.5 && lat <= 35.6 && lng >= 134.3 && lng <= 135.4) return "兵庫県";
    if (lat >= 33.2 && lat <= 34.0 && lng >= 130.0 && lng <= 131.2) return "福岡県";
    return "東京都";
  }

  // 從地址或名稱文字標準化對應到 47 都道府縣，無法從文字辨識時以經緯度輔助判斷
  function normalizePrefecture(rawText = "", lat = null, lng = null) {
    const cleaned = String(rawText || "").replace(/^(日本|Japan)[、,\s]*/i, "");
    const lower = cleaned.toLowerCase();

    if (cleaned) {
      const direct = PREFECTURES.find((p) => cleaned.includes(p));
      if (direct) return direct;

      const aliasMap = [
        ["愛知", "愛知県"], ["aichi", "愛知県"], ["名古屋", "愛知県"], ["nagoya", "愛知県"], ["犬山", "愛知県"],
        ["京都", "京都府"], ["kyoto", "京都府"],
        ["大阪", "大阪府"], ["osaka", "大阪府"],
        ["北海道", "北海道"], ["hokkaido", "北海道"], ["札幌", "北海道"], ["sapporo", "北海道"],
        ["神奈川", "神奈川県"], ["kanagawa", "神奈川県"], ["橫濱", "神奈川県"], ["横浜", "神奈川県"], ["鎌倉", "神奈川県"],
        ["千葉", "千葉県"], ["chiba", "千葉県"], ["成田", "千葉県"],
        ["埼玉", "埼玉県"], ["saitama", "埼玉県"], ["川越", "埼玉県"],
        ["兵庫", "兵庫県"], ["hyogo", "兵庫県"], ["神戶", "兵庫県"], ["神戸", "兵庫県"], ["姬路", "兵庫県"],
        ["福岡", "福岡県"], ["fukuoka", "福岡県"], ["博多", "福岡県"], ["太宰府", "福岡県"],
        ["奈良", "奈良県"], ["nara", "奈良県"],
        ["三重", "三重県"], ["mie", "三重県"], ["伊勢", "三重県"], ["ise", "三重県"],
        ["靜岡", "静岡県"], ["静岡", "静岡県"], ["shizuoka", "静岡県"], ["熱海", "静岡県"], ["伊豆", "静岡県"],
        ["廣島", "広島県"], ["広島", "広島県"], ["hiroshima", "広島県"], ["宮島", "広島県"],
        ["宮城", "宮城県"], ["miyagi", "宮城県"], ["仙台", "宮城県"],
        ["長野", "長野県"], ["nagano", "長野県"], ["松本", "長野県"], ["輕井澤", "長野県"],
        ["岐阜", "岐阜県"], ["gifu", "岐阜県"], ["高山", "岐阜県"],
        ["石川", "石川県"], ["ishikawa", "石川県"], ["金澤", "石川県"], ["金沢", "石川県"],
        ["富山", "富山県"], ["toyama", "富山県"],
        ["福井", "福井県"], ["fukui", "福井県"],
        ["山梨", "山梨県"], ["yamanashi", "山梨県"], ["富士吉田", "山梨県"],
        ["新潟", "新潟県"], ["niigata", "新潟県"],
        ["栃木", "栃木県"], ["tochigi", "栃木県"], ["日光", "栃木県"],
        ["茨城", "茨城県"], ["ibaraki", "茨城県"], ["水戶", "茨城県"],
        ["群馬", "群馬県"], ["gunma", "群馬県"],
        ["鹿兒島", "鹿児島県"], ["鹿児島", "鹿児島県"], ["kagoshima", "鹿児島県"],
        ["熊本", "熊本県"], ["kumamoto", "熊本県"],
        ["大分", "大分県"], ["oita", "大分県"], ["別府", "大分県"], ["由布", "大分県"],
        ["長崎", "長崎県"], ["nagasaki", "長崎県"],
        ["宮崎", "宮崎県"], ["miyazaki", "宮崎県"], ["高千穗", "宮崎県"],
        ["佐賀", "佐賀県"], ["saga", "佐賀県"],
        ["沖繩", "沖縄県"], ["沖縄", "沖縄県"], ["okinawa", "沖縄県"], ["那霸", "沖縄県"],
        ["香川", "香川県"], ["kagawa", "香川県"], ["高松", "香川県"],
        ["愛媛", "愛媛県"], ["ehime", "愛媛県"], ["松山", "愛媛県"],
        ["德島", "徳島県"], ["徳島", "徳島県"], ["tokushima", "徳島県"],
        ["高知", "高知県"], ["kochi", "高知県"],
        ["岡山", "岡山県"], ["okayama", "岡山県"], ["倉敷", "岡山県"],
        ["島根", "島根県"], ["shimane", "島根県"], ["出雲", "島根県"],
        ["鳥取", "鳥取県"], ["tottori", "鳥取県"],
        ["山口", "山口県"], ["yamaguchi", "山口県"], ["下關", "山口県"],
        ["和歌山", "和歌山県"], ["wakayama", "和歌山県"], ["熊野", "和歌山県"],
        ["滋賀", "滋賀県"], ["shiga", "滋賀県"], ["大津", "滋賀県"],
        ["青森", "青森県"], ["aomori", "青森県"],
        ["岩手", "岩手県"], ["iwate", "岩手県"], ["盛岡", "岩手県"],
        ["山形", "山形県"], ["yamagata", "山形県"],
        ["秋田", "秋田県"], ["akita", "秋田県"],
        ["福島", "福島県"], ["fukushima", "福島県"],
        ["東京", "東京都"], ["tokyo", "東京都"]
      ];
      for (const [k, v] of aliasMap) {
        if (cleaned.includes(k) || lower.includes(k)) return v;
      }
    }

    if (typeof lat === "number" && typeof lng === "number" && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      return guessPrefectureByCoords(lat, lng);
    }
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
        placeId: s.placeId || "",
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

  // 將單筆新版 Google Place 物件標準化為候選地點格式
  function mapPlaceToCandidate(place, fallbackName) {
    if (!place?.location) return null;
    const rawDisplayName = place.displayName;
    const name = typeof rawDisplayName === "string"
      ? rawDisplayName
      : (rawDisplayName?.text || fallbackName);
    const address = place.formattedAddress || "";
    const lat = typeof place.location.lat === "function" ? place.location.lat() : place.location.lat;
    const lng = typeof place.location.lng === "function" ? place.location.lng() : place.location.lng;
    if (typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
      return null;
    }
    const kind = name.includes("神宮") ? "神宮" : (name.includes("寺") || name.includes("院") ? "寺廟" : "神社");
    return {
      source: "google",
      placeId: place.id || "",
      name,
      pref: normalizePrefecture(`${name} ${address}`, lat, lng),
      kind,
      lat,
      lng,
      address: address || "日本各地社寺",
      info: "透過 Google 地圖搜尋找到的日本社寺。",
      badge: "Google 地圖"
    };
  }

  // 呼叫新版 Google Places API (Place.searchByText) 搜尋日本社寺
  async function searchPlacesTextNew(queryText) {
    if (!window.google?.maps?.places?.Place?.searchByText) {
      return [];
    }

    const searchQuery = `${queryText} 日本`;
    try {
      const { places } = await window.google.maps.places.Place.searchByText({
        textQuery: searchQuery,
        fields: ["id", "displayName", "formattedAddress", "location"],
        language: "zh-TW",
        region: "JP",
        maxResultCount: 8
      });

      return (places || [])
        .map((p) => mapPlaceToCandidate(p, queryText))
        .filter(Boolean);
    } catch (err) {
      console.warn("新版 Place.searchByText 查詢失敗：", err?.message || err);
      return [];
    }
  }

  // 渲染地圖搜尋框下方的候選結果下拉清單（內建＋Google 搜尋結果）
  function renderSearchDropdown(candidates) {
    state.currentSearchCandidates = candidates; // 【2-2 階段 B 修改】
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

  // 地圖搜尋框輸入時：立即顯示內建清單結果，停止打字 0.3 秒後（且字數足夠）才補查 Google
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
      // 【2-4 修改 #2】字數不足就不呼叫 Google Places（中日文 2 字、英文 3 字）
      if (latestVal !== val || !isSearchTextLongEnough(val)) return;
      const googleMatches = await searchPlacesTextNew(val);
      const merged = [...localMatches];
      googleMatches.forEach((gm) => {
        if (!merged.some((m) => isDuplicateCandidate(m, gm))) {
          merged.push(gm);
        }
      });
      renderSearchDropdown(merged.slice(0, 8));
    }, 300);
  }

  // 按下搜尋按鈕或 Enter：合併內建與 Google 結果，跳到第一筆；找不到時提示（不受字數限制）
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
      if (!merged.some((m) => isDuplicateCandidate(m, gm))) {
        merged.push(gm);
      }
    });

    if (merged.length > 0) {
      renderSearchDropdown(merged.slice(0, 8));
      focusCandidateOnMap(merged[0]);
      return;
    }

    alert(`找不到「${keyword}」，請確認已在 Google Cloud 啟用 Places API (New)，或嘗試輸入更完整的神社／寺廟名稱。`);
  }

  // 清除地圖搜尋框與下拉清單
  function clearMapSearch() {
    const inputEl = document.getElementById("shrineJumpInput");
    if (inputEl) inputEl.value = "";
    renderSearchDropdown([]);
  }

  // 點選搜尋候選結果：填入搜尋框並讓地圖移過去
  function selectSearchCandidate(index) {
    const { currentSearchCandidates } = state; // 【2-2 階段 B 修改】
    const item = currentSearchCandidates[index];
    if (!item) return;
    const inputEl = document.getElementById("shrineJumpInput");
    if (inputEl) inputEl.value = item.name;
    document.getElementById("mapSearchResults")?.classList.remove("open");
    focusCandidateOnMap(item);
  }

  // 讓地圖移動到指定地點、放大並開啟資訊視窗（地圖尚未載入完成時會稍後重試）
  function focusCandidateOnMap(item) {
    const { gMap, activeInfoWindow } = state; // 【2-2 階段 B 修改】
    if (!gMap || !window.google || !window.google.maps) {
      loadGoogleMapsOnce();
      setTimeout(() => {
        const retryCtx = state; // 【2-2 階段 B 修改】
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
    const matched = visibleRecs.filter((r) => recordMatchesShrine(r, item));

    activeInfoWindow.setContent(`
      <div style="max-width:255px; font-size:12px; line-height:1.45;">
        <div style="font-weight:700; font-size:14px; margin-bottom:2px;">${escapeHtml(item.name)}</div>
        <div style="color:#9e2a2b; font-size:11px; font-weight:600; margin-bottom:4px;">${escapeHtml(item.pref)}・${escapeHtml(item.kind || "社寺")}</div>
        <div style="color:#4b5563; font-size:11px; margin-bottom:4px;"><strong>地址：</strong>${escapeHtml(item.address)}</div>
        <div style="color:#6e665f; font-size:11px; margin-bottom:6px;">${escapeHtml(item.info)}</div>
        <div style="margin-bottom:8px; font-weight:600;">
          ${matched.length > 0 ? `已收集（${matched.length} 筆紀錄）` : "尚未收集"}
        </div>
        ${buildAddRecordBtnHtml(item.name, item.pref, item.lat, item.lng, item.address, item.info, item.placeId || "")}
      </div>
    `);
    activeInfoWindow.setPosition(pos);
    activeInfoWindow.open(gMap);
  }

  // 點選上方地區按鈕：地圖移到該地區，標記與社寺清單同步更新
  function selectRegion(region, btnEl) {
    state.activeRegion = region; // 【2-2 階段 B 修改】
    document.querySelectorAll("#regionPills .pill").forEach((b) => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const { gMap } = state; // 【2-2 階段 B 修改】
    if (gMap && REGION_VIEWS[region]) {
      gMap.setCenter(REGION_VIEWS[region].center);
      gMap.setZoom(REGION_VIEWS[region].zoom);
    }
    renderMapMarkers();
    if (typeof renderShrineList === "function") renderShrineList();
  }

  // 依名稱找到社寺並在地圖上開啟；清單裡沒有時，改用該名稱去搜尋
  // 【同名社寺修正】有傳座標時用「名稱＋座標」找，才能分出同名的不同社寺
  // 【placeId】有傳 placeId 時優先用 placeId 找
  function focusAndOpenShrine(shrineName, lat = null, lng = null, placeId = "") {
    const all = getAllShrines();
    const hasPos = Number.isFinite(lat) && Number.isFinite(lng);
    const target = (placeId && all.find((s) => s.placeId === placeId))
      || (hasPos
        ? all.find((s) => isSameShrine(s, { name: shrineName, lat, lng, placeId }))
        : all.find((s) => s.name === shrineName));
    if (!target && hasPos) {
      // 清單裡沒有，但知道座標（例如自訂路線的站點）：直接移到該位置
      const pref = guessPrefectureByCoords(lat, lng);
      focusCandidateOnMap({ name: shrineName, pref, kind: "社寺", lat, lng, address: pref, info: "日本神社・神宮・寺廟參拜聖地。", placeId });
      return;
    }
    if (!target) {
      const inputEl = document.getElementById("shrineJumpInput");
      if (inputEl) inputEl.value = shrineName;
      executeMapSearch();
      return;
    }
    focusCandidateOnMap({
      placeId: target.placeId || "",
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
