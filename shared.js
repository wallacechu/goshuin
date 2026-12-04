// 共用資料與地點工具：權限與目前檢視範圍、距離計算、同一間社寺判斷、社寺／路線合併與查找、
// 路線站點、共享社寺儲存與補 placeId。照片上傳與 Storage 檔案刪除在 photo-storage.js。
// 不依賴其他功能模組，任何檔案都可以直接 import 使用。

import { db, doc, setDoc, updateDoc, serverTimestamp } from "./firebase.js";
import { makeId } from "./utils.js";
import { PRESET_SHRINES, BUILTIN_ROUTES, PREF_REGIONS } from "./data.js";
import { state } from "./state.js";

// ===== 登入者、權限與目前檢視範圍 =====

// 目前登入者是不是管理員
export function isAdmin() {
  return state.currentUserProfile.role === "admin";
}

// 角色顯示名稱（右上角、名片、成員管理共用）
export const ROLE_LABELS = { admin: "管理員", member: "巡禮成員" };
export function roleLabel(role) {
  return role === "admin" ? ROLE_LABELS.admin : ROLE_LABELS.member;
}

// 這個 uid 是不是管理員設定的測試帳號
export function isTestAccount(uid) {
  return Boolean(uid) && state.testAccountUids.has(uid);
}

// 這筆資料（名片、自訂路線、社群地點）是不是測試帳號的、而且要對目前使用者隱藏（管理員與測試帳號本人看得到）
export function isHiddenFromMe(ownerUid) {
  return isTestAccount(ownerUid) && !isAdmin() && ownerUid !== state.currentAuthUser?.uid;
}

// 目前使用者看得到的社群社寺（隱藏測試帳號新增的）
function getVisibleSharedShrines() {
  return state.sharedShrines.filter((s) => !isHiddenFromMe(s.ownerUid));
}

// 目前登入者能不能修改這筆資料（管理員，或資料的擁有者本人）
export function canModifyOwned(ownerUid) {
  return isAdmin() || ownerUid === state.currentAuthUser?.uid;
}

// 目前登入者自己的紀錄／帳本（管理員也只算自己的；成就、巡禮廣場名片用）
export function getMyRecords() {
  return state.records.filter((r) => r.ownerUid === state.currentAuthUser?.uid);
}
export function getMyBooks() {
  return state.books.filter((b) => b.ownerUid === state.currentAuthUser?.uid);
}

// 取得目前檢視範圍內可見的御朱印紀錄
export function getVisibleMemberRecords() {
  if (!isAdmin()) return getMyRecords();
  if (state.selectedMemberFilter === "ALL_MEMBERS") {
    return state.records;
  }
  return state.records.filter((r) => r.ownerUid === state.selectedMemberFilter);
}

// 目前檢視範圍內的御朱印帳：一般成員只有自己的；管理員依成員篩選（全部成員時列出全部）
export function getVisibleMemberBooks() {
  if (!isAdmin()) return getMyBooks();
  if (state.selectedMemberFilter === "ALL_MEMBERS") {
    return state.books;
  }
  return state.books.filter((b) => b.ownerUid === state.selectedMemberFilter);
}

// 帳本篩選選的是「某一本帳本」（不是「全部御朱印」ALL_BOOKS 或「未指定帳本」UNASSIGNED）
export function isSingleBookFilter(filter) {
  return Boolean(filter) && filter !== "ALL_BOOKS" && filter !== "UNASSIGNED";
}

// ===== 距離 =====

// 有沒有有效的經緯度（lat、lng 都是數字且不是 NaN）
export function hasCoords(p) {
  return typeof p?.lat === "number" && typeof p?.lng === "number" && !Number.isNaN(p.lat) && !Number.isNaN(p.lng);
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

// ===== 判斷「是不是同一間社寺」的共用規則 =====
// 優先用 Google placeId：兩邊都有 placeId 時，只看 placeId 是否相同（名稱寫法不同也算同一間）。
// 任何一邊沒有 placeId 時，才退回原本的「名稱＋位置」規則（日本有不少同名神社，例如猿田彦神社、八幡宮）：
//   1. 名稱必須相同
//   2. 兩邊都有座標 → 距離在 SAME_SHRINE_MAX_KM 以內才算同一間
//   3. 有一邊沒座標 → 兩邊都有都道府縣時比對縣名；都沒有才只看名稱
const SAME_SHRINE_MAX_KM = 1.5;

// 兩邊都有 placeId 時回傳 true/false；有一邊沒有時回傳 null（代表要改用名稱＋位置判斷）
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

// ===== 社寺與路線：合併、分類、查找 =====

// 合併內建社寺與社群共享社寺（同名時以共享資料補充/覆蓋，並標記刪除權限；測試帳號新增的只有管理員與本人看得到）
export function getAllShrines() {
  // 地區一律由縣名推算：社群社寺雲端存的 region 可能是改成八地方之前的舊名稱，不使用
  const merged = PRESET_SHRINES.map((s) => ({ ...s, region: mapRegionFromPref(s.pref), isShared: false }));
  getVisibleSharedShrines().forEach((sh) => {
    if (!sh.name || typeof sh.lat !== "number" || typeof sh.lng !== "number") return;
    // 同名但距離很遠（例如不同縣的猿田彦神社）視為不同地點，不合併
    const idx = merged.findIndex((m) => isSameShrine(m, sh));
    const sharedObj = {
      // 共享社寺沒有 placeId 時，保留內建社寺原本的 placeId（不要被空值蓋掉）
      placeId: sh.placeId || (idx >= 0 ? merged[idx].placeId : "") || "",
      name: sh.name,
      kind: sh.kind || "社寺",
      pref: sh.pref || "東京都",
      region: mapRegionFromPref(sh.pref || "東京都"),
      lat: sh.lat,
      lng: sh.lng,
      address: sh.address || `${sh.pref || "日本"}（${sh.kind || "社寺"}）`,
      info: sh.info || "社群成員新增之神社・神宮・寺廟。",
      isShared: true,
      sharedId: sh.id,
      ownerUid: sh.ownerUid || "",
      canDeleteShared: canModifyOwned(sh.ownerUid)
    };
    if (idx >= 0) {
      merged[idx] = { ...merged[idx], ...sharedObj };
    } else {
      merged.push(sharedObj);
    }
  });
  return merged;
}

// 合併內建路線與所有成員的自訂路線（測試帳號的路線只有管理員與本人看得到）。
// isBadgeRoute：是否列入成就徽章（內建路線一律是；自訂路線要管理員打開「列入成就徽章」才是）
export function getAllRoutes() {
  const builtin = BUILTIN_ROUTES.map((r) => ({ ...r, isBadgeRoute: true }));
  const visibleCustom = state.customRoutes.filter((r) => !isHiddenFromMe(r.ownerUid)).map((r) => ({
    ...r,
    isCustom: true,
    isBadgeRoute: r.isBadgeRoute === true,
    canModify: canModifyOwned(r.ownerUid)
  }));
  return [...builtin, ...visibleCustom];
}

// 列入成就徽章的路線（成就頁的路線徽章、「年度巡禮」挑戰、已完成路線數都只算這些）
export function getBadgeRoutes() {
  return getAllRoutes().filter((r) => r.isBadgeRoute);
}

// 依都道府縣名稱推算所屬地方（八地方區分；地圖地區篩選與成就「日本縱斷」共用）。
// 縣名不在清單時（空白或寫法不同）歸到關東，和社寺預設縣名「東京都」一致。
export function mapRegionFromPref(pref) {
  return Object.keys(PREF_REGIONS).find((region) => PREF_REGIONS[region].includes(pref)) || "關東";
}

// 依名稱推測社寺種類
export function guessKindByName(name) {
  if (name.includes("神宮")) return "神宮";
  if (name.includes("寺") || name.includes("院")) return "寺廟";
  return "神社";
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

// 依名稱找社寺（路線站點、社寺清單點選時用）：有 placeId 時先用 placeId 找；
// 有座標時用「名稱＋座標」找（才分得出同名的不同社寺）；沒有座標時只看名稱
export function findShrineByName(name, { lat = null, lng = null, placeId = "" } = {}) {
  const all = getAllShrines();
  const byId = placeId ? all.find((s) => s.placeId === placeId) : null;
  if (byId) return byId;
  const place = { name, lat, lng, placeId };
  return (hasCoords(place) ? all.find((s) => isSameShrine(s, place)) : all.find((s) => s.name === name)) || null;
}

// 搜尋結果去重複：placeId 相同，或名稱相同且座標非常接近，就視為同一筆候選
export function isDuplicateCandidate(a, b) {
  if (a?.placeId && b?.placeId) return a.placeId === b.placeId;
  return !!a && !!b && a.name === b.name && Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lng - b.lng) < 0.01;
}

// 找出目前可見紀錄中屬於這間社寺的紀錄
function getShrineRecords(shrine) {
  return getVisibleMemberRecords().filter((r) => recordMatchesShrine(r, shrine));
}

// 判斷指定社寺在目前可見紀錄中是否已收集（傳入社寺物件，含座標與縣名）
export function isShrineCollected(shrine) {
  return getShrineRecords(shrine).length > 0;
}

// ===== 路線站點 =====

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

// 產生「這間社寺在不在路線上」的判斷函式（站點用名稱＋位置或 placeId 比對；沒選路線時一律 false）
export function getRouteStopMatcher(route) {
  const stopPlaces = route ? getRouteStopPlaces(route) : [];
  return (shrine) => stopPlaces.some((st) => isSameShrine(st, shrine));
}

// 相鄰兩站的直線距離：legs[i] 是第 i 站到第 i+1 站的公里數（任一站沒有座標時為 null）；
// totalKm 為有距離的各段總和，count 為有距離的段數
export function computeRouteLegs(points) {
  const legs = points.slice(0, -1).map((a, i) => {
    const b = points[i + 1];
    return hasCoords(a) && hasCoords(b) ? calculateDistanceKm(a.lat, a.lng, b.lat, b.lng) : null;
  });
  const valid = legs.filter((km) => km !== null);
  return { legs, totalKm: valid.reduce((sum, km) => sum + km, 0), count: valid.length };
}

// 這筆紀錄集合中，有沒有在這個路線站點收集過
export function isStopCollected(stopPlace, records) {
  return records.some((r) => recordMatchesShrine(r, stopPlace));
}

// ===== 共享社寺儲存與舊資料補救 =====

// 本次開啟網頁後剛寫入、但 Firestore 還沒回傳的共享社寺（防止重複寫入）
const pendingSharedShrines = [];

// 若新地點不在內建或共享清單中，自動寫入 shared_shrines 供社群共享
export async function ensureSharedShrineSaved({ name, pref, kind = "社寺", lat, lng, address = "", info = "", placeId = "" }) {
  const cleanName = (name || "").trim();
  if (!cleanName || !hasCoords({ lat, lng })) {
    return;
  }
  // 「同一間」才算已存在（兩邊都有 placeId 時只比 placeId，否則同名且在附近）；同名但在別處的會另外新增
  const place = { name: cleanName, lat, lng, placeId: placeId || "" };
  const inPreset = PRESET_SHRINES.some((s) => isSameShrine(s, place));
  // 測試帳號新增的地點對一般成員是隱藏的，所以一般成員會另外存一筆自己的（大家才看得到）
  const existingShared = getVisibleSharedShrines().some((s) => isSameShrine(s, place));
  const justSaved = pendingSharedShrines.some((s) => isSameShrine(s, place));
  if (inPreset || existingShared || justSaved) return;
  pendingSharedShrines.push(place); // 避免 Firestore 還沒回傳前重複寫入同一個地點

  const docId = makeId("shrine");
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

// 舊資料補救：以前同名社寺只會存第一間，這裡把自己紀錄中「有座標、但地圖上找不到」的地點補存進共享社寺。
// 必須等共享社寺、紀錄、自訂路線都載入完才執行，每次開網頁只跑一次。
// 補存完後，接著幫自己的紀錄與自訂路線補上 placeId（backfillPlaceIds）。
let backfillDone = false;
export async function backfillMissingSharedShrines() {
  if (backfillDone || !state.sharedShrinesLoaded || !state.recordsLoaded || !state.customRoutesLoaded || !state.presetPlacesLoaded || !state.currentAuthUser) return;
  backfillDone = true;
  const myRecords = getMyRecords().filter((r) => hasCoords(r) && r.shrineName);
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

// 地圖上的社寺有沒有這個 placeId
function catalogHasPlaceId(placeId) {
  return !!placeId && getAllShrines().some((s) => s.placeId === placeId);
}

// 用「名稱＋位置」找到地圖上的社寺，回傳它的 placeId（找不到或該社寺還沒有 placeId 時回傳空字串）
function lookupPlaceIdByNameAndPos(place, strict) {
  const plain = { ...place, placeId: "" }; // 不帶 placeId，強制用名稱＋位置比對
  const found = getAllShrines().find((s) => s.placeId && (strict ? isSameShrineStrict(plain, s) : isSameShrine(plain, s)));
  return found?.placeId || "";
}

// 登入時自動補 placeId：只處理自己的紀錄與自己建立的自訂路線。
// - 已有 placeId、且地圖上找得到這個 placeId → 不動
// - 沒有 placeId，或 placeId 在地圖上找不到 → 用「名稱＋位置」找到地圖上的社寺，改存那間的 placeId
// - 找不到對應社寺（例如座標存錯的舊紀錄）→ 不動，繼續用名稱＋位置比對
// 內建社寺的 placeId 由管理員的「查詢並儲存」陸續補上，所以每次開網頁都會再檢查一次。
async function backfillPlaceIds() {
  const uid = state.currentAuthUser?.uid;
  if (!uid) return;

  let recordCount = 0;
  const myRecords = getMyRecords().filter((r) => r.shrineName);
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
