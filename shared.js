// 共用資料與地點工具（不依賴其他功能模組，任何檔案都可以直接 import 使用）
// 【2-3 新增】從原本的 app.js 搬出：社寺／路線合併、距離計算、可見紀錄、共享社寺儲存。

import { db, doc, setDoc, deleteDoc, serverTimestamp } from "./firebase.js";
import { PRESET_SHRINES, BUILTIN_ROUTES } from "./data.js";
import { state } from "./state.js";

// 合併內建社寺與社群共享社寺（同名時以共享資料補充/覆蓋，並標記刪除權限）
export function getAllShrines() {
  const merged = PRESET_SHRINES.map((s) => ({ ...s, isShared: false }));
  state.sharedShrines.forEach((sh) => {
    if (!sh.name || typeof sh.lat !== "number" || typeof sh.lng !== "number") return;
    const idx = merged.findIndex((m) => m.name === sh.name);
    const sharedObj = {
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
export async function ensureSharedShrineSaved({ name, pref, kind = "社寺", lat, lng, address = "", info = "" }) {
  const cleanName = (name || "").trim();
  if (!cleanName || typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
    return;
  }
  const inPreset = PRESET_SHRINES.some((s) => s.name === cleanName);
  const existingShared = state.sharedShrines.find((s) => s.name === cleanName);
  if (inPreset || existingShared) return;

  const docId = `shrine_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, "shared_shrines", docId), {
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
}

// 依都道府縣名稱推算所屬日本大區
function mapRegionFromPref(pref) {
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

// 判斷指定社寺在目前可見紀錄中是否已收集
export function isShrineCollected(name) {
  return getVisibleMemberRecords().some((r) => r.shrineName === name);
}
