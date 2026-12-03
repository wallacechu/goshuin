// 地點搜尋模組：地圖上已有的社寺＋Google 地點搜尋、縣名判斷、地點資料格式，以及三處共用的「邊打字邊搜尋」搜尋框
// （地圖搜尋、紀錄表單的「重新選擇地點」、自訂路線的站點搜尋）

import { PREFECTURES, PREFECTURE_ALIASES } from "./data.js";
import { escapeHtml, isSearchTextLongEnough } from "./utils.js";
import { getAllShrines, isDuplicateCandidate, guessKindByName, hasCoords } from "./shared.js";

const DEFAULT_SHRINE_INFO = "日本神社・神宮・寺廟參拜聖地。";
const SEARCH_DELAY_MS = 300; // 停止打字多久後才查 Google

// ===== 縣名判斷 =====

// 依經緯度粗略推算都道府縣（只涵蓋幾個主要地區，猜不到時當作東京都）
export function guessPrefectureByCoords(lat, lng) {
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

// 從地址或名稱文字判斷都道府縣：先找完整縣名，再找城市／景點關鍵字（data.js PREFECTURE_ALIASES），最後用經緯度推算
export function normalizePrefecture(rawText = "", lat = null, lng = null) {
  const cleaned = String(rawText || "").replace(/^(日本|Japan)[、,\s]*/i, "");
  const lower = cleaned.toLowerCase();

  if (cleaned) {
    const direct = PREFECTURES.find((p) => cleaned.includes(p));
    if (direct) return direct;
    for (const [keyword, pref] of PREFECTURE_ALIASES) {
      if (cleaned.includes(keyword) || lower.includes(keyword)) return pref;
    }
  }

  if (hasCoords({ lat, lng })) {
    return guessPrefectureByCoords(lat, lng);
  }
  return "東京都";
}

// ===== 地點資料格式 =====

// 把社寺（內建、社群或路線站點）轉成統一的地點格式，沒有地址、說明時補上預設文字
export function shrineToPlace(s) {
  const kind = s.kind || "社寺";
  return {
    placeId: s.placeId || "",
    name: s.name,
    pref: s.pref,
    kind,
    lat: s.lat,
    lng: s.lng,
    address: s.address || `${s.pref}（${kind}）`,
    info: s.info || DEFAULT_SHRINE_INFO
  };
}

// 讀出 Google Place 物件的名稱、地址與座標（新版 API 的 displayName 可能是字串或 { text }，經緯度可能是函式）。
// 座標不正確時回傳 null
export function readGooglePlace(place, fallbackName = "") {
  if (!place?.location) return null;
  const rawName = place.displayName;
  const name = typeof rawName === "string" ? rawName : (rawName?.text || fallbackName);
  const lat = typeof place.location.lat === "function" ? place.location.lat() : place.location.lat;
  const lng = typeof place.location.lng === "function" ? place.location.lng() : place.location.lng;
  if (!hasCoords({ lat, lng })) return null;
  return { placeId: place.id || "", name, address: place.formattedAddress || "", lat, lng };
}

// ===== 搜尋 =====

// 在地圖上已有的社寺（內建＋社群）裡找名稱、縣名、種類或地址含有關鍵字的，最多 8 筆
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
    .map((s) => ({ ...shrineToPlace(s), source: "local", badge: s.isShared ? "社群地點" : "內建清單" }));
}

// 用 Google Places（新版 Place.searchByText）搜尋日本社寺；地圖腳本還沒載入或查詢失敗時回傳空陣列
async function searchGooglePlaces(queryText) {
  if (!window.google?.maps?.places?.Place?.searchByText) return [];
  try {
    const { places } = await window.google.maps.places.Place.searchByText({
      textQuery: `${queryText} 日本`,
      fields: ["id", "displayName", "formattedAddress", "location"],
      language: "zh-TW",
      region: "JP",
      maxResultCount: 8
    });
    return (places || [])
      .map((p) => readGooglePlace(p, queryText))
      .filter(Boolean)
      .map((g) => ({
        ...g,
        source: "google",
        pref: normalizePrefecture(`${g.name} ${g.address}`, g.lat, g.lng),
        kind: guessKindByName(g.name),
        address: g.address || "日本各地社寺",
        info: "透過 Google 地圖搜尋找到的日本社寺。",
        badge: "Google 地圖"
      }));
  } catch (err) {
    console.warn("新版 Place.searchByText 查詢失敗：", err?.message || err);
    return [];
  }
}

// 用 placeId 查 Google 地點的名稱、地址與座標（點地圖上的 Google 地標時用）
export async function fetchPlaceDetails(placeId) {
  if (!placeId || !window.google?.maps?.places?.Place) return null;
  try {
    const place = new window.google.maps.places.Place({ id: placeId, requestedLanguage: "zh-TW" });
    await place.fetchFields({ fields: ["displayName", "formattedAddress", "location"] });
    const g = readGooglePlace(place);
    return g ? { name: g.name, address: g.address, lat: g.lat, lng: g.lng } : null;
  } catch (err) {
    console.warn("新版 Place.fetchFields 查詢失敗：", err?.message || err);
    return null;
  }
}

// 地圖上已有的社寺排前面，再補上不重複的 Google 結果
function mergeCandidates(localMatches, googleMatches, maxResults) {
  const merged = [...localMatches];
  googleMatches.forEach((gm) => {
    if (!merged.some((m) => isDuplicateCandidate(m, gm))) merged.push(gm);
  });
  return merged.slice(0, maxResults);
}

// ===== 共用搜尋框 =====
// 輸入時立刻列出地圖上已有的社寺，停止打字一下、且字數夠（isSearchTextLongEnough）才補查 Google。
//   inputId / dropdownId：搜尋框與結果清單的元素 id
//   maxResults：合併 Google 結果後最多列幾筆
//   badgeFor(item)：結果右邊的小標籤文字（預設用候選地點本身的 badge）
//   onSelect(item)：點選某筆結果時要做的事
//   containerId：有傳的話，點這個區塊以外的地方會收起結果清單
export function createPlaceSearchBox({ inputId, dropdownId, containerId = "", maxResults = 8, badgeFor = (item) => item.badge, onSelect }) {
  let candidates = [];
  let timer = null;
  const inputEl = () => document.getElementById(inputId);
  const dropdownEl = () => document.getElementById(dropdownId);

  function render(list) {
    candidates = list;
    const dropdown = dropdownEl();
    if (!dropdown) return;
    if (!list.length) {
      dropdown.classList.remove("open");
      dropdown.innerHTML = "";
      return;
    }
    dropdown.innerHTML = list.map((item, idx) => `
      <button type="button" class="search-result-item" data-index="${idx}">
        <div>
          <div class="search-result-title">${escapeHtml(item.name)}</div>
          <div class="search-result-sub">${escapeHtml(item.pref || "")}・${escapeHtml(item.address || "")}</div>
        </div>
        <span class="search-result-badge">${escapeHtml(badgeFor(item))}</span>
      </button>
    `).join("");
    dropdown.classList.add("open");
  }

  // 點選結果（用事件委派，清單重畫也不必重新綁定）
  dropdownEl()?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-index]");
    const item = btn ? candidates[Number(btn.dataset.index)] : null;
    if (item) onSelect(item);
  });

  // 點搜尋區塊以外的地方：收起結果清單
  if (containerId) {
    document.addEventListener("click", (event) => {
      const container = document.getElementById(containerId);
      if (container && !container.contains(event.target)) close();
    });
  }

  // 搜尋框的 oninput 呼叫這個
  function handleInput() {
    const q = (inputEl()?.value || "").trim();
    clearTimeout(timer);
    if (!q) {
      render([]);
      return;
    }
    const localMatches = searchLocalShrines(q);
    render(localMatches);
    timer = setTimeout(async () => {
      const latest = (inputEl()?.value || "").trim();
      if (latest !== q || !isSearchTextLongEnough(q)) return;
      render(mergeCandidates(localMatches, await searchGooglePlaces(q), maxResults));
    }, SEARCH_DELAY_MS);
  }

  // 立刻查詢（不受字數限制，按搜尋按鈕時用），回傳合併後的結果
  async function searchNow(q) {
    clearTimeout(timer);
    const merged = mergeCandidates(searchLocalShrines(q), await searchGooglePlaces(q), maxResults);
    render(merged);
    return merged;
  }

  // 清空結果並收起清單
  function reset() {
    clearTimeout(timer);
    render([]);
  }

  // 只收起清單（保留結果，例如點選後）
  function close() {
    dropdownEl()?.classList.remove("open");
  }

  return { handleInput, searchNow, reset, close };
}
