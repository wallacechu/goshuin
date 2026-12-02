// 共用資料與地點工具（不依賴其他功能模組，任何檔案都可以直接 import 使用）
// 【2-3 新增】從原本的 app.js 搬出：社寺／路線合併、距離計算、可見紀錄、共享社寺儲存。

import { db, storage, doc, setDoc, updateDoc, deleteDoc, serverTimestamp, ref, deleteObject } from "./firebase.js";
import { PRESET_SHRINES, BUILTIN_ROUTES } from "./data.js";
import { state } from "./state.js";

// 合併內建社寺與社群共享社寺（同名時以共享資料補充/覆蓋，並標記刪除權限）
export function getAllShrines() {
  const merged = PRESET_SHRINES.map((s) => ({ ...s, isShared: false }));
  state.sharedShrines.forEach((sh) => {
    if (!sh.name || typeof sh.lat !== "number" || typeof sh.lng !== "number") return;
    // 【同名社寺修正】同名但距離很遠（例如不同縣的猿田彦神社）視為不同地點，不再合併
    const idx = merged.findIndex((m) => isSameShrine(m, sh));
    const sharedObj = {
      // 【placeId】共享社寺沒有 placeId 時，保留內建社寺原本的 placeId（不要被空值蓋掉）
      placeId: sh.placeId || (idx >= 0 ? merged[idx].placeId : "") || "",
      name: sh.name,
      kind: sh.kind || "社寺",
      pref: sh.pref || "東京都",
      region: sh.region || "關東",
      lat: sh.lat,
      lng: sh.lng,
      address: sh.address || `${sh.pref || "日本"}（${sh.kind || "社寺"}）`,
      info: sh.info || "社群成員新增之神社・神宮・寺廟。",
      isShared: true,
      sharedId: sh.id,
      ownerUid: sh.ownerUid || "",
      canDeleteShared: state.currentUserProfile.role === "admin" || sh.ownerUid === state.currentAuthUser?.uid
    };
    if (idx >= 0) {
      merged[idx] = { ...merged[idx], ...sharedObj };
    } else {
      merged.push(sharedObj);
    }
  });
  return merged;
}

// 合併內建路線與所有成員的自訂路線
export function getAllRoutes() {
  const visibleCustom = state.customRoutes.map((r) => ({
    ...r,
    isCustom: true,
    canModify: state.currentUserProfile.role === "admin" || r.ownerUid === state.currentAuthUser?.uid
  }));
  return [...BUILTIN_ROUTES, ...visibleCustom];
}

// 使用 Haversine 公式計算兩組經緯度之間的直線距離（公里）
export function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

// 將公里數格式化為公尺（小於 1 km）或公里（1 位小數）
export function formatDistanceText(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

// 若新地點不在內建或共享清單中，自動寫入 shared_shrines 供社群共享
export async function ensureSharedShrineSaved({ name, pref, kind = "社寺", lat, lng, address = "", info = "", placeId = "" }) {
  const cleanName = (name || "").trim();
  if (!cleanName || typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
    return;
  }
  // 【同名社寺修正】改成「同名且在附近」才算已存在；同名但在別的地方會另外新增一個地點
  // 【placeId】有 placeId 時，兩邊都有 placeId 就只比 placeId（isSameShrine 內處理）
  const place = { name: cleanName, lat, lng, placeId: placeId || "" };
  const inPreset = PRESET_SHRINES.some((s) => isSameShrine(s, place));
  const existingShared = state.sharedShrines.some((s) => isSameShrine(s, place));
  const justSaved = pendingSharedShrines.some((s) => isSameShrine(s, place));
  if (inPreset || existingShared || justSaved) return;
  pendingSharedShrines.push(place); // 避免 Firestore 還沒回傳前重複寫入同一個地點

  const docId = `shrine_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, "shared_shrines", docId), {
      placeId: placeId || "",
      name: cleanName,
      kind: kind || "社寺",
      pref: pref || "東京都",
      region: mapRegionFromPref(pref || "東京都"),
      lat,
      lng,
      address: address || `${pref || "日本"}（${kind || "社寺"}）`,
      info: info || "由巡禮成員新增的神社・神宮・寺廟地點。",
      ownerUid: state.currentAuthUser?.uid || "",
      ownerName: state.currentUserProfile.displayName || "旅人",
      createdAt: serverTimestamp()
    });
  } catch (err) {
    // 寫入失敗時從「剛存過」清單移除，下次存紀錄時才會再試一次
    const idx = pendingSharedShrines.indexOf(place);
    if (idx >= 0) pendingSharedShrines.splice(idx, 1);
    throw err;
  }
}

// 依都道府縣名稱推算所屬日本大區（成就徽章的「地域制霸」也會用到）
export function mapRegionFromPref(pref) {
  if (["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県"].includes(pref)) return "北海道・東北";
  if (["茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県"].includes(pref)) return "關東";
  if (["新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県"].includes(pref)) return "中部";
  if (["三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県"].includes(pref)) return "關西";
  if (["鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県", "香川県", "愛媛県", "高知県"].includes(pref)) return "中國・四國";
  return "九州・沖繩";
}

// 刪除社群共享的社寺地點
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

// 取得目前檢視範圍內可見的御朱印紀錄
export function getVisibleMemberRecords() {
  if (state.currentUserProfile.role !== "admin") {
    return state.records.filter((r) => r.ownerUid === state.currentAuthUser?.uid);
  }
  if (state.selectedMemberFilter === "ALL_MEMBERS") {
    return state.records;
  }
  return state.records.filter((r) => r.ownerUid === state.selectedMemberFilter);
}

// 目前檢視範圍內的御朱印帳：一般成員只有自己的；管理員依成員篩選（全部成員時列出全部）
export function getVisibleMemberBooks() {
  if (state.currentUserProfile.role !== "admin") {
    return state.books.filter((b) => b.ownerUid === state.currentAuthUser?.uid);
  }
  if (state.selectedMemberFilter === "ALL_MEMBERS") {
    return state.books;
  }
  return state.books.filter((b) => b.ownerUid === state.selectedMemberFilter);
}

// ===== 判斷「是不是同一間社寺」的共用規則 =====
// 【placeId】優先用 Google placeId：兩邊都有 placeId 時，只看 placeId 是否相同（名稱寫法不同也算同一間）。
// 任何一邊沒有 placeId 時，才退回原本的「名稱＋位置」規則（日本有不少同名神社，例如猿田彦神社、八幡宮）：
//   1. 名稱必須相同
//   2. 兩邊都有座標 → 距離在 SAME_SHRINE_MAX_KM 以內才算同一間
//   3. 有一邊沒座標 → 兩邊都有都道府縣時比對縣名；都沒有才只看名稱
const SAME_SHRINE_MAX_KM = 1.5;

const hasCoords = (p) => typeof p?.lat === "number" && typeof p?.lng === "number" && !Number.isNaN(p.lat) && !Number.isNaN(p.lng);

// 本次開啟網頁後剛寫入、但 Firestore 還沒回傳的共享社寺（防止重複寫入）
const pendingSharedShrines = [];

// 【placeId】兩邊都有 placeId 時回傳 true/false；有一邊沒有時回傳 null（代表要改用名稱＋位置判斷）
function comparePlaceId(a, b) {
  if (a?.placeId && b?.placeId) return a.placeId === b.placeId;
  return null;
}

// 原本的「名稱＋位置」規則（沒有 placeId 時的備援）
function isSameShrineByNameAndPos(a, b) {
  if (!a || !b || !a.name || a.name !== b.name) return false;
  if (hasCoords(a) && hasCoords(b)) {
    return calculateDistanceKm(a.lat, a.lng, b.lat, b.lng) <= SAME_SHRINE_MAX_KM;
  }
  if (a.pref && b.pref) return a.pref === b.pref;
  return true;
}

// a、b 可以是社寺（name / lat / lng / pref / placeId）或用 recordToPlace() 轉過的紀錄
export function isSameShrine(a, b) {
  if (!a || !b) return false;
  const byId = comparePlaceId(a, b);
  if (byId !== null) return byId;
  return isSameShrineByNameAndPos(a, b);
}

// 把御朱印紀錄轉成可比對的地點格式
export function recordToPlace(r) {
  return { name: r.shrineName, lat: r.lat, lng: r.lng, pref: r.prefecture, placeId: r.placeId || "" };
}

// 比對「紀錄」用的嚴格版：沒有 placeId 時，除了名稱＋位置，兩邊都有都道府縣時縣名也必須相同。
// 用來擋掉舊資料中「縣名選愛知、座標卻是三重那間」這類座標錯誤的紀錄，避免被算到別間社寺頭上。
export function isSameShrineStrict(a, b) {
  if (!a || !b) return false;
  const byId = comparePlaceId(a, b);
  if (byId !== null) return byId;
  if (a.pref && b.pref && a.pref !== b.pref) return false;
  return isSameShrineByNameAndPos(a, b);
}

// 這筆紀錄是不是在這間社寺收集的
export function recordMatchesShrine(record, shrine) {
  return isSameShrineStrict(recordToPlace(record), shrine);
}

// 找出目前可見紀錄中屬於這間社寺的紀錄
function getShrineRecords(shrine) {
  return getVisibleMemberRecords().filter((r) => recordMatchesShrine(r, shrine));
}

// 判斷指定社寺在目前可見紀錄中是否已收集（傳入社寺物件，含座標與縣名）
export function isShrineCollected(shrine) {
  return getShrineRecords(shrine).length > 0;
}

// 依 placeId（或名稱＋座標／縣名）找出對應的社寺
export function findShrine(place) {
  const all = getAllShrines();
  if (place?.placeId) {
    const byId = all.find((s) => s.placeId === place.placeId);
    if (byId) return byId;
  }
  return all.find((s) => isSameShrine(s, place)) || null;
}

// 【placeId】搜尋結果去重複：placeId 相同，或名稱相同且座標非常接近，就視為同一筆候選
export function isDuplicateCandidate(a, b) {
  if (a?.placeId && b?.placeId) return a.placeId === b.placeId;
  return !!a && !!b && a.name === b.name && Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lng - b.lng) < 0.01;
}

// 取得路線每一站的地點資料：自訂路線優先用當初存下的 placeId／座標（才分得出同名社寺），
// 內建路線或沒有座標的站點才用名稱去找
export function getRouteStopPlaces(route) {
  const allShrines = getAllShrines();
  return (route?.stops || []).map((stopName, idx) => {
    const detail = Array.isArray(route.stopDetails) ? route.stopDetails[idx] : null;
    if (detail?.placeId) {
      const foundById = allShrines.find((s) => s.placeId === detail.placeId);
      if (foundById && hasCoords(foundById)) {
        return { name: stopName, lat: foundById.lat, lng: foundById.lng, pref: foundById.pref || detail.pref || "", placeId: detail.placeId };
      }
    }
    if (hasCoords(detail)) {
      const found = allShrines.find((s) => isSameShrine(s, { name: stopName, lat: detail.lat, lng: detail.lng, placeId: detail.placeId || "" }));
      return { name: stopName, lat: detail.lat, lng: detail.lng, pref: found?.pref || detail.pref || "", placeId: detail.placeId || found?.placeId || "" };
    }
    const found = allShrines.find((s) => s.name === stopName && (!detail?.pref || s.pref === detail.pref))
      || allShrines.find((s) => s.name === stopName);
    if (found && hasCoords(found)) return { name: stopName, lat: found.lat, lng: found.lng, pref: found.pref || "", placeId: found.placeId || "" };
    return { name: stopName, lat: null, lng: null, pref: detail?.pref || "", placeId: detail?.placeId || "" };
  });
}

// 這筆紀錄集合中，有沒有在這個路線站點收集過
export function isStopCollected(stopPlace, records) {
  return records.some((r) => recordMatchesShrine(r, stopPlace));
}

// 舊資料補救：以前同名社寺只會存第一間，這裡把自己紀錄中「有座標、但地圖上找不到」的地點補存進共享社寺。
// 必須等共享社寺、紀錄、自訂路線都載入完才執行，每次開網頁只跑一次。
// 【placeId】補存完後，接著幫自己的紀錄與自訂路線補上 placeId（backfillPlaceIds）。
let backfillDone = false;
export async function backfillMissingSharedShrines() {
  if (backfillDone || !state.sharedShrinesLoaded || !state.recordsLoaded || !state.customRoutesLoaded || !state.presetPlacesLoaded || !state.currentAuthUser) return;
  backfillDone = true;
  const myRecords = state.records.filter((r) => r.ownerUid === state.currentAuthUser.uid && hasCoords(r) && r.shrineName);
  for (const r of myRecords) {
    try {
      await ensureSharedShrineSaved({
        name: r.shrineName,
        pref: r.prefecture,
        kind: guessKindByName(r.shrineName),
        lat: r.lat,
        lng: r.lng,
        address: r.address || "",
        info: r.info || "",
        placeId: r.placeId || ""
      });
    } catch (err) {
      console.warn("補存共享社寺失敗：", r.shrineName, err);
    }
  }
  await backfillPlaceIds();
}

// 【placeId】地圖上的社寺有沒有這個 placeId
function catalogHasPlaceId(placeId) {
  return !!placeId && getAllShrines().some((s) => s.placeId === placeId);
}

// 【placeId】用「名稱＋位置」找到地圖上的社寺，回傳它的 placeId（找不到或該社寺還沒有 placeId 時回傳空字串）
function lookupPlaceIdByNameAndPos(place, strict) {
  const plain = { ...place, placeId: "" }; // 不帶 placeId，強制用名稱＋位置比對
  const found = getAllShrines().find((s) => s.placeId && (strict ? isSameShrineStrict(plain, s) : isSameShrine(plain, s)));
  return found?.placeId || "";
}

// 【placeId】登入時自動補 placeId：只處理自己的紀錄與自己建立的自訂路線。
// - 已有 placeId、且地圖上找得到這個 placeId → 不動
// - 沒有 placeId，或 placeId 在地圖上找不到 → 用「名稱＋位置」找到地圖上的社寺，改存那間的 placeId
// - 找不到對應社寺（例如座標存錯的舊紀錄）→ 不動，繼續用名稱＋位置比對
// 內建社寺的 placeId 要等管理員用查詢工具產生並更新 data.js 後才有，所以這裡每次開網頁都會再檢查一次。
async function backfillPlaceIds() {
  const uid = state.currentAuthUser?.uid;
  if (!uid) return;

  let recordCount = 0;
  const myRecords = state.records.filter((r) => r.ownerUid === uid && r.shrineName);
  for (const r of myRecords) {
    if (catalogHasPlaceId(r.placeId)) continue;
    const placeId = lookupPlaceIdByNameAndPos(recordToPlace(r), true);
    if (!placeId || placeId === r.placeId) continue;
    try {
      await updateDoc(doc(db, "goshuin_records", r.id), { placeId });
      recordCount += 1;
    } catch (err) {
      console.warn("補 placeId 失敗（紀錄）：", r.shrineName, err);
    }
  }

  let routeCount = 0;
  const myRoutes = state.customRoutes.filter((rt) => rt.ownerUid === uid && Array.isArray(rt.stops));
  for (const rt of myRoutes) {
    const oldDetails = Array.isArray(rt.stopDetails) ? rt.stopDetails : [];
    let changed = false;
    const nextDetails = rt.stops.map((stopName, idx) => {
      const detail = oldDetails[idx] ? { ...oldDetails[idx] } : { name: stopName };
      if (catalogHasPlaceId(detail.placeId)) return detail;
      const place = { name: stopName, lat: detail.lat, lng: detail.lng, pref: detail.pref };
      const placeId = hasCoords(detail)
        ? lookupPlaceIdByNameAndPos(place, false)
        : (getAllShrines().find((s) => s.placeId && s.name === stopName && (!detail.pref || s.pref === detail.pref))?.placeId || "");
      if (placeId && placeId !== detail.placeId) {
        detail.placeId = placeId;
        changed = true;
      }
      return detail;
    });
    if (!changed) continue;
    try {
      await updateDoc(doc(db, "custom_routes", rt.id), { stopDetails: nextDetails });
      routeCount += 1;
    } catch (err) {
      console.warn("補 placeId 失敗（路線）：", rt.title, err);
    }
  }

  if (recordCount || routeCount) {
    console.info(`已自動補上 placeId：紀錄 ${recordCount} 筆、自訂路線 ${routeCount} 條`);
  }
}

// 登出時重設補救旗標（換帳號登入時會再跑一次）
export function resetBackfillFlag() {
  backfillDone = false;
}

// 依名稱推測社寺種類
export function guessKindByName(name) {
  if (name.includes("神宮")) return "神宮";
  if (name.includes("寺") || name.includes("院")) return "寺廟";
  return "神社";
}

// 取得 Storage 下載網址對應的檔案路徑（例如 goshuin_photos/uid/rec_xxx.jpg）；不是 Storage 網址時回傳空字串
export function getStoragePathFromUrl(url) {
  if (!url) return "";
  try {
    return ref(storage, url).fullPath;
  } catch {
    return "";
  }
}

// 目前還有其他紀錄或帳本在用的照片網址（排除指定的紀錄／帳本本身）。
// 刪照片前要先排除這些：例如用 JSON 匯入的紀錄，會和原本那筆共用同一張雲端照片，
// 刪掉其中一筆時，不能把另一筆還在用的照片一起刪掉。
export function getPhotoUrlsInUse({ exceptRecordId = "", exceptBookId = "" } = {}) {
  const urls = [];
  state.records.forEach((r) => {
    if (r.id !== exceptRecordId) urls.push(r.photoUrl, r.photoOriginalUrl);
  });
  state.books.forEach((b) => {
    if (b.id !== exceptBookId) urls.push(b.coverUrl, b.coverOriginalUrl);
  });
  return urls.filter(Boolean);
}

// 刪除 Storage 上的檔案（傳入下載網址）。
//   keepUrls：這些網址指到的檔案不要刪（例如同一路徑剛上傳的新照片）
//   找不到檔案、網址不是 Storage 的都直接略過；回傳刪除失敗的原因清單
export async function deleteStorageFilesByUrl(urls, keepUrls = []) {
  const keep = new Set(keepUrls.map(getStoragePathFromUrl).filter(Boolean));
  const paths = new Set(urls.map(getStoragePathFromUrl).filter((p) => p && !keep.has(p)));
  const failures = [];
  for (const path of paths) {
    try {
      await deleteObject(ref(storage, path));
    } catch (err) {
      if (err?.code !== "storage/object-not-found") failures.push(`${path}：${err.message}`);
    }
  }
  if (failures.length) console.warn("Storage 檔案刪除失敗：", failures);
  return failures;
}
