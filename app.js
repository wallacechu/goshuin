// 日本御朱印雲端地圖與收集總表 - 主應用程式邏輯

import {
  auth,
  db,
  storage,
  googleProvider,
  GOOGLE_MAPS_API_KEY,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  ref,
  uploadString,
  getDownloadURL
} from "./firebase.js";

import {
  PREFECTURES,
  PRESET_SHRINES,
  BUILTIN_ROUTES,
  CLASSIC_LANDMARKS,
  REGION_VIEWS
} from "./data.js";

import { createMapModule } from "./map.js";

// ==========================================
// 1. 系統執行狀態變數
// ==========================================
let currentAuthUser = null; // 目前登入的 Firebase Auth 使用者物件
let currentUserProfile = { uid: "", displayName: "", email: "", role: "member" }; // 目前使用者在 Firestore users 的資料與角色
let allUsersMap = new Map(); // 管理員用：所有成員 uid -> 使用者資料對照表
let publicProfiles = []; // 社群公開巡禮牆資料列表
let records = []; // 御朱印紀錄列表
let sharedShrines = []; // 社群共享的社寺地點列表
let books = []; // 御朱印帳列表
let customRoutes = []; // 使用者建立的自訂路線列表
let draftRouteStops = []; // 建立/編輯自訂路線時的暫存站點清單
let customStopSearchCandidates = []; // 自訂路線站點搜尋候選結果
let customStopSearchTimer = null; // 自訂路線搜尋防抖計時器
let selectedBookFilter = "ALL_BOOKS"; // 目前篩選的御朱印帳 ID（ALL_BOOKS / UNASSIGNED / 特定帳本 ID）
let selectedMemberFilter = "MINE"; // 目前篩選的成員範圍（MINE / ALL_MEMBERS / 特定 uid）
let mapBottomMode = "shrines"; // 地圖下方列表模式（"shrines" 社寺清單 / "routes" 路線清單）
let selectedRouteId = null; // 目前在地圖上顯示連線的路線 ID
let returnToRecordModalAfterBookSave = false; // 從新增/編輯御朱印表單跳去開帳本視窗時，存檔後是否返回
let gMap = null; // Google Map 實例
let gMarkers = []; // 地圖上的標記陣列
let routePolyline = null; // 路線連線折線實例
let routeDistanceMarkers = []; // 路線站間距離標籤陣列
let activeInfoWindow = null; // 目前開啟的資訊視窗
let activeRegion = "ALL"; // 目前選取的日本地區篩選
let sortKey = "visitDate"; // 總表排序欄位
let sortAsc = false; // 總表排序方向（false 為降冪）
let authMode = "login"; // 登入表單模式（"login" 或 "register"）
let customStopSearchTimerFallback = null;
let currentSearchCandidates = []; // 地圖搜尋候選地點列表
let unsubscribeRecords = null; // 御朱印紀錄即時監聽取消函式
let unsubscribeSharedShrines = null; // 共享社寺即時監聽取消函式
let unsubscribeBooks = null; // 御朱印帳即時監聽取消函式
let unsubscribeRoutes = null; // 自訂路線即時監聽取消函式
let unsubscribeUsers = null; // 成員清單即時監聽取消函式
let unsubscribePublicProfiles = null; // 公開巡禮資料即時監聽取消函式
let mapScriptLoaded = false; // Google Maps 腳本是否已載入
let showcaseSyncTimer = null; // 同步公開巡禮資料延遲計時器
let activeCropDrag = null; // 目前正在拖曳的裁切框狀態

// 照片編輯與互動裁切狀態（分別管理「御朱印照片 record」與「御朱印帳封面 book」）
const photoEditStates = {
  record: {
    src: "",
    angle: 0,
    flipX: false,
    brightness: 100,
    contrast: 100,
    dirty: false,
    removed: false,
    cropping: false,
    ratio: "free",
    cropRect: { left: 0.15, top: 0.15, width: 0.7, height: 0.7 }
  },
  book: {
    src: "",
    angle: 0,
    flipX: false,
    brightness: 100,
    contrast: 100,
    dirty: false,
    removed: false,
    cropping: false,
    ratio: "free",
    cropRect: { left: 0.15, top: 0.15, width: 0.7, height: 0.7 }
  }
};

// ==========================================
// 2. 社寺與路線資料整合、距離計算
// ==========================================

// 合併內建社寺與社群共享社寺（同名時以共享資料補充/覆蓋，並標記刪除權限）
function getAllShrines() {
  const merged = PRESET_SHRINES.map((s) => ({ ...s, isShared: false }));
  sharedShrines.forEach((sh) => {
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
      canDeleteShared: currentUserProfile.role === "admin" || sh.ownerUid === currentAuthUser?.uid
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
function getAllRoutes() {
  const visibleCustom = customRoutes.map((r) => ({
    ...r,
    isCustom: true,
    canModify: currentUserProfile.role === "admin" || r.ownerUid === currentAuthUser?.uid
  }));
  return [...BUILTIN_ROUTES, ...visibleCustom];
}

// 使用 Haversine 公式計算兩組經緯度之間的直線距離（公里）
function calculateDistanceKm(lat1, lng1, lat2, lng2) {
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
function formatDistanceText(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

// ==========================================
// 3. 照片編輯器、旋轉鏡像、亮度對比與裁切
// ==========================================

// 取得指定照片編輯器（record 或 book）相關的 DOM 元素
function getPhotoEditorEls(kind) {
  if (kind === "book") {
    return {
      box: document.getElementById("bookPhotoEditor"),
      stage: document.getElementById("bookPhotoStage"),
      img: document.getElementById("bookCoverPreview"),
      overlay: document.getElementById("bookCropOverlay"),
      cropBox: document.getElementById("bookCropBox"),
      cropPanel: document.getElementById("bookCropPanel"),
      ratioBtns: document.getElementById("bookRatioBtns"),
      brightRange: document.getElementById("bookBrightRange"),
      contrastRange: document.getElementById("bookContrastRange"),
      brightVal: document.getElementById("bookBrightVal"),
      contrastVal: document.getElementById("bookContrastVal")
    };
  }
  return {
    box: document.getElementById("recordPhotoEditor"),
    stage: document.getElementById("recordPhotoStage"),
    img: document.getElementById("photoPreview"),
    overlay: document.getElementById("recordCropOverlay"),
    cropBox: document.getElementById("recordCropBox"),
    cropPanel: document.getElementById("recordCropPanel"),
    ratioBtns: document.getElementById("recordRatioBtns"),
    brightRange: document.getElementById("recordBrightRange"),
    contrastRange: document.getElementById("recordContrastRange"),
    brightVal: document.getElementById("recordBrightVal"),
    contrastVal: document.getElementById("recordContrastVal")
  };
}

// 初始化或重設照片編輯器狀態與預覽畫面
function initPhotoEditor(kind, imageSrc = "") {
  const st = photoEditStates[kind];
  st.src = imageSrc || "";
  st.angle = 0;
  st.flipX = false;
  st.brightness = 100;
  st.contrast = 100;
  st.dirty = false;
  st.removed = false;
  st.cropping = false;
  st.ratio = "free";
  st.cropRect = { left: 0.15, top: 0.15, width: 0.7, height: 0.7 };

  const els = getPhotoEditorEls(kind);
  els.brightRange.value = 100;
  els.contrastRange.value = 100;
  els.brightVal.textContent = "100%";
  els.contrastVal.textContent = "100%";
  els.overlay.classList.remove("active");
  els.cropPanel.classList.remove("open");

  if (st.src) {
    els.img.src = st.src;
    els.img.style.display = "block";
    els.box.classList.add("open");
    applyPhotoLivePreview(kind);
  } else {
    els.img.src = "";
    els.img.style.display = "none";
    els.img.style.transform = "";
    els.img.style.filter = "";
    els.box.classList.remove("open");
  }
}

// 即時更新照片預覽的旋轉、水平鏡像、亮度與對比度樣式
function applyPhotoLivePreview(kind) {
  const st = photoEditStates[kind];
  const els = getPhotoEditorEls(kind);
  if (!st.src || st.removed) return;

  const scaleX = st.flipX ? -1 : 1;
  els.img.style.transform = `rotate(${st.angle}deg) scaleX(${scaleX})`;
  els.img.style.filter = `brightness(${st.brightness}%) contrast(${st.contrast}%)`;
  els.brightVal.textContent = `${st.brightness}%`;
  els.contrastVal.textContent = `${st.contrast}%`;
}

// 將目前的旋轉、鏡像與濾鏡調整繪製到 Canvas 並輸出圖片
function renderAdjustedCanvas(kind, maxSide = 1200, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const st = photoEditStates[kind];
    if (!st.src || st.removed) {
      resolve(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const rad = (st.angle * Math.PI) / 180;
      const sin = Math.abs(Math.sin(rad));
      const cos = Math.abs(Math.cos(rad));
      let outW = Math.round(img.width * cos + img.height * sin);
      let outH = Math.round(img.width * sin + img.height * cos);

      if (outW > maxSide || outH > maxSide) {
        if (outW > outH) {
          outH = Math.round((outH * maxSide) / outW);
          outW = maxSide;
        } else {
          outW = Math.round((outW * maxSide) / outH);
          outH = maxSide;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");

      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate(rad);
      if (st.flipX) {
        ctx.scale(-1, 1);
      }
      ctx.filter = `brightness(${st.brightness}%) contrast(${st.contrast}%)`;

      const drawW = Math.round(img.width * (outW / (img.width * cos + img.height * sin || 1)));
      const drawH = Math.round(img.height * (outH / (img.width * cos + img.height * sin || 1)));
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      resolve({ canvas, dataUrl: canvas.toDataURL("image/jpeg", quality) });
    };
    img.onerror = (err) => reject(err);
    img.src = st.src;
  });
}

// 依據比例設定同步裁切框在舞台上的像素位置與大小
function syncCropBoxDom(kind) {
  const st = photoEditStates[kind];
  const els = getPhotoEditorEls(kind);
  const stageRect = els.stage.getBoundingClientRect();
  const w = stageRect.width || 280;
  const h = stageRect.height || 200;

  els.cropBox.style.left = `${st.cropRect.left * w}px`;
  els.cropBox.style.top = `${st.cropRect.top * h}px`;
  els.cropBox.style.width = `${st.cropRect.width * w}px`;
  els.cropBox.style.height = `${st.cropRect.height * h}px`;
}

// 切換照片裁切模式開關
window.toggleCropMode = function (kind) {
  const st = photoEditStates[kind];
  if (!st.src || st.removed) return;
  if (st.cropping) {
    cancelCropMode(kind);
    return;
  }
  st.cropping = true;
  st.ratio = "free";
  st.cropRect = { left: 0.14, top: 0.14, width: 0.72, height: 0.72 };

  const els = getPhotoEditorEls(kind);
  els.ratioBtns.querySelectorAll(".ratio-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.ratio === "free");
  });
  els.overlay.classList.add("active");
  els.cropPanel.classList.add("open");
  requestAnimationFrame(() => syncCropBoxDom(kind));
};

// 取消裁切模式並隱藏裁切控制面板
window.cancelCropMode = function (kind) {
  const st = photoEditStates[kind];
  const els = getPhotoEditorEls(kind);
  st.cropping = false;
  activeCropDrag = null;
  els.overlay.classList.remove("active");
  els.cropPanel.classList.remove("open");
};

// 設定裁切比例（自由比例或指定寬高比）
window.setCropRatio = function (kind, ratioVal) {
  const st = photoEditStates[kind];
  const els = getPhotoEditorEls(kind);
  st.ratio = ratioVal;

  els.ratioBtns.querySelectorAll(".ratio-btn").forEach((b) => {
    b.classList.toggle("active", String(b.dataset.ratio) === String(ratioVal));
  });

  if (ratioVal === "free") return;

  const stageRect = els.stage.getBoundingClientRect();
  const stageW = stageRect.width || 280;
  const stageH = stageRect.height || 200;
  const numRatio = Number(ratioVal);

  let boxW = stageW * 0.68;
  let boxH = boxW / numRatio;
  if (boxH > stageH * 0.75) {
    boxH = stageH * 0.75;
    boxW = boxH * numRatio;
  }
  if (boxW > stageW * 0.85) {
    boxW = stageW * 0.85;
    boxH = boxW / numRatio;
  }

  const normW = Math.min(0.9, boxW / stageW);
  const normH = Math.min(0.9, boxH / stageH);
  st.cropRect = {
    left: Math.max(0.05, (1 - normW) / 2),
    top: Math.max(0.05, (1 - normH) / 2),
    width: normW,
    height: normH
  };
  syncCropBoxDom(kind);
};

// 綁定裁切框拖曳與縮放手勢起點
function bindCropInteractions(kind) {
  const els = getPhotoEditorEls(kind);
  els.cropBox.addEventListener("pointerdown", (e) => {
    const st = photoEditStates[kind];
    if (!st.cropping) return;
    e.preventDefault();
    e.stopPropagation();

    const handle = e.target.dataset?.handle || "move";
    activeCropDrag = {
      kind,
      mode: handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...st.cropRect },
      stageRect: els.stage.getBoundingClientRect()
    };
  });
}

// 處理裁切框拖曳移動與邊角縮放計算
function handleCropPointerMove(e) {
  if (!activeCropDrag) return;
  const { kind, mode, startX, startY, startRect, stageRect } = activeCropDrag;
  const st = photoEditStates[kind];
  const w = stageRect.width || 280;
  const h = stageRect.height || 200;
  const dx = (e.clientX - startX) / w;
  const dy = (e.clientY - startY) / h;

  let { left, top, width, height } = startRect;
  const minSize = 0.14;

  if (mode === "move") {
    left = Math.min(Math.max(0, left + dx), 1 - width);
    top = Math.min(Math.max(0, top + dy), 1 - height);
  } else {
    if (mode.includes("e")) {
      width = Math.min(Math.max(minSize, width + dx), 1 - left);
    }
    if (mode.includes("w")) {
      const nextLeft = Math.min(Math.max(0, left + dx), left + width - minSize);
      width = left + width - nextLeft;
      left = nextLeft;
    }
    if (mode.includes("s")) {
      height = Math.min(Math.max(minSize, height + dy), 1 - top);
    }
    if (mode.includes("n")) {
      const nextTop = Math.min(Math.max(0, top + dy), top + height - minSize);
      height = top + height - nextTop;
      top = nextTop;
    }

    if (st.ratio !== "free") {
      const targetRatio = Number(st.ratio);
      const pixelW = width * w;
      const desiredPixelH = pixelW / targetRatio;
      const desiredNormH = desiredPixelH / h;
      if (top + desiredNormH <= 1) {
        height = Math.max(minSize, desiredNormH);
      } else {
        height = 1 - top;
        width = Math.max(minSize, ((height * h) * targetRatio) / w);
      }
    }
  }

  st.cropRect = { left, top, width, height };
  syncCropBoxDom(kind);
}

// 結束裁切框拖曳
function handleCropPointerUp() {
  activeCropDrag = null;
}

// 套用裁切範圍並產生裁切後的圖片資料
window.applyCropMode = async function (kind) {
  const st = photoEditStates[kind];
  if (!st.src || st.removed) return;

  try {
    const rendered = await renderAdjustedCanvas(kind, 1200, 0.88);
    if (!rendered) return;
    const { canvas } = rendered;

    const els = getPhotoEditorEls(kind);
    const stageRect = els.stage.getBoundingClientRect();
    const stageW = stageRect.width || canvas.width;
    const stageH = stageRect.height || canvas.height;

    const imgAspect = canvas.width / canvas.height;
    const stageAspect = stageW / stageH;
    let dispW = stageW;
    let dispH = stageH;
    let offsetX = 0;
    let offsetY = 0;

    if (imgAspect > stageAspect) {
      dispW = stageW;
      dispH = stageW / imgAspect;
      offsetY = (stageH - dispH) / 2;
    } else {
      dispH = stageH;
      dispW = stageH * imgAspect;
      offsetX = (stageW - dispW) / 2;
    }

    const cropLeftPx = st.cropRect.left * stageW - offsetX;
    const cropTopPx = st.cropRect.top * stageH - offsetY;
    const cropWidthPx = st.cropRect.width * stageW;
    const cropHeightPx = st.cropRect.height * stageH;

    const normX = Math.max(0, Math.min(1, cropLeftPx / dispW));
    const normY = Math.max(0, Math.min(1, cropTopPx / dispH));
    const normW = Math.max(0.05, Math.min(1 - normX, cropWidthPx / dispW));
    const normH = Math.max(0.05, Math.min(1 - normY, cropHeightPx / dispH));

    const sx = Math.round(normX * canvas.width);
    const sy = Math.round(normY * canvas.height);
    const sw = Math.max(20, Math.min(canvas.width - sx, Math.round(normW * canvas.width)));
    const sh = Math.max(20, Math.min(canvas.height - sy, Math.round(normH * canvas.height)));

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    const cctx = cropCanvas.getContext("2d");
    cctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    const croppedUrl = cropCanvas.toDataURL("image/jpeg", 0.85);
    st.src = croppedUrl;
    st.angle = 0;
    st.flipX = false;
    st.brightness = 100;
    st.contrast = 100;
    st.dirty = true;
    st.removed = false;

    els.brightRange.value = 100;
    els.contrastRange.value = 100;
    els.img.src = croppedUrl;
    applyPhotoLivePreview(kind);
    cancelCropMode(kind);
  } catch (err) {
    alert(`裁切失敗（可能是跨來源圖片限制）：${err.message}`);
  }
};

// 執行左轉 90 度、右轉 90 度或左右鏡像翻轉
window.adjustPhoto = function (kind, action) {
  const st = photoEditStates[kind];
  if (!st.src || st.removed) return;
  if (st.cropping) cancelCropMode(kind);

  if (action === "rotateLeft") {
    st.angle = (st.angle - 90 + 360) % 360;
    st.dirty = true;
  } else if (action === "rotateRight") {
    st.angle = (st.angle + 90) % 360;
    st.dirty = true;
  } else if (action === "flipX") {
    st.flipX = !st.flipX;
    st.dirty = true;
  }
  applyPhotoLivePreview(kind);
};

// 亮度或對比度滑桿變動時更新狀態與預覽
window.onPhotoSliderChange = function (kind) {
  const st = photoEditStates[kind];
  const els = getPhotoEditorEls(kind);
  st.brightness = Number(els.brightRange.value) || 100;
  st.contrast = Number(els.contrastRange.value) || 100;
  st.dirty = true;
  applyPhotoLivePreview(kind);
};

// 重設照片所有角度、鏡像與亮度/對比度調整
window.resetPhotoAdjust = function (kind) {
  const st = photoEditStates[kind];
  if (!st.src) return;
  cancelCropMode(kind);
  st.angle = 0;
  st.flipX = false;
  st.brightness = 100;
  st.contrast = 100;
  st.dirty = false;
  st.removed = false;

  const els = getPhotoEditorEls(kind);
  els.brightRange.value = 100;
  els.contrastRange.value = 100;
  els.img.style.display = "block";
  applyPhotoLivePreview(kind);
};

// 移除已選取或現有的照片
window.removePhoto = function (kind) {
  const st = photoEditStates[kind];
  cancelCropMode(kind);
  st.removed = true;
  st.dirty = true;
  const els = getPhotoEditorEls(kind);
  els.img.src = "";
  els.img.style.display = "none";
  els.box.classList.remove("open");
  if (kind === "record") {
    document.getElementById("photoInput").value = "";
  } else {
    document.getElementById("bookCoverInput").value = "";
  }
};

// 將編輯後的照片轉為壓縮後的 JPEG Data URL 供上傳 Storage
async function renderEditedImageToDataUrl(kind, maxSide = 950, quality = 0.78) {
  const rendered = await renderAdjustedCanvas(kind, maxSide, quality);
  return rendered ? rendered.dataUrl : null;
}

// ==========================================
// 4. 地圖模組初始化與全域掛載
// ==========================================
const mapController = createMapModule({
  GOOGLE_MAPS_API_KEY,
  PREFECTURES,
  PRESET_SHRINES,
  REGION_VIEWS,
  getContext: () => ({
    gMap,
    gMarkers,
    routePolyline,
    routeDistanceMarkers,
    activeInfoWindow,
    activeRegion,
    selectedRouteId,
    mapScriptLoaded,
    currentSearchCandidates
  }),
  setContext: (patch) => {
    if ("gMap" in patch) gMap = patch.gMap;
    if ("gMarkers" in patch) gMarkers = patch.gMarkers;
    if ("routePolyline" in patch) routePolyline = patch.routePolyline;
    if ("routeDistanceMarkers" in patch) routeDistanceMarkers = patch.routeDistanceMarkers;
    if ("activeInfoWindow" in patch) activeInfoWindow = patch.activeInfoWindow;
    if ("activeRegion" in patch) activeRegion = patch.activeRegion;
    if ("selectedRouteId" in patch) selectedRouteId = patch.selectedRouteId;
    if ("mapScriptLoaded" in patch) mapScriptLoaded = patch.mapScriptLoaded;
    if ("currentSearchCandidates" in patch) currentSearchCandidates = patch.currentSearchCandidates;
  },
  getAllRoutes,
  getAllShrines,
  getVisibleMemberRecords,
  isShrineCollected,
  calculateDistanceKm,
  formatDistanceText,
  escapeHtml,
  escapeJs,
  openAddFromMap: (...args) => window.openAddFromMap(...args),
  deleteSharedShrineById: (...args) => window.deleteSharedShrineById(...args),
  renderRoutesPanel: (...args) => window.renderRoutesPanel(...args),
  renderShrineList: (...args) => window.renderShrineList(...args)
});

// 確保所有供 HTML inline 事件（onclick / oninput / onchange）呼叫的函式皆已掛載至 window
window.selectRegion = mapController.selectRegion;
window.handleMapSearchInput = mapController.handleMapSearchInput;
window.executeMapSearch = mapController.executeMapSearch;
window.clearMapSearch = mapController.clearMapSearch;
window.selectSearchCandidate = mapController.selectSearchCandidate;
window.clearSelectedRoute = mapController.clearSelectedRoute;
window.focusAndOpenShrine = mapController.focusAndOpenShrine;

// ==========================================
// 5. 介面模式、初始化與 Firebase 登入驗證
// ==========================================

// 放在全域作用域，讓 initStaticUI 與 onAuthStateChanged 都能正常呼叫，
// 依據目前是否處於 PWA 獨立視窗（standalone）模式切換 body class。
function applyPlatformHeaderMode() {
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  document.body.classList.toggle("is-standalone", Boolean(isStandalone));
}

// 初始化下拉選單、預設日期、裁切互動、外部點擊收合與 PWA 顯示模式監聽
function initStaticUI() {
  const prefSelect = document.getElementById("prefecture");
  const prefFilter = document.getElementById("prefFilter");
  PREFECTURES.forEach((p) => {
    prefSelect.add(new Option(p, p));
    prefFilter.add(new Option(p, p));
  });
  document.getElementById("visitDate").value = new Date().toISOString().slice(0, 10);

  bindCropInteractions("record");
  bindCropInteractions("book");
  document.addEventListener("pointermove", handleCropPointerMove);
  document.addEventListener("pointerup", handleCropPointerUp);
  document.addEventListener("pointercancel", handleCropPointerUp);

  document.addEventListener("click", (e) => {
    const mapSearchBox = document.getElementById("mapSearchContainer");
    if (mapSearchBox && !mapSearchBox.contains(e.target)) {
      document.getElementById("mapSearchResults")?.classList.remove("open");
    }
    const customStopBox = document.getElementById("customStopSearchContainer");
    if (customStopBox && !customStopBox.contains(e.target)) {
      document.getElementById("customStopSearchDropdown")?.classList.remove("open");
    }
  });

  applyPlatformHeaderMode();
  const displayModeQuery = window.matchMedia?.("(display-mode: standalone)");
  if (displayModeQuery?.addEventListener) {
    displayModeQuery.addEventListener("change", applyPlatformHeaderMode);
  }
}

// 監聽 Firebase 登入狀態變化：未登入顯示 authGate，已登入載入資料與地圖
onAuthStateChanged(auth, async (user) => {
  cleanupListeners();

  if (!user) {
    currentAuthUser = null;
    currentUserProfile = { uid: "", displayName: "", email: "", role: "member" };
    allUsersMap = new Map();
    publicProfiles = [];
    records = [];
    sharedShrines = [];
    books = [];
    customRoutes = [];
    selectedRouteId = null;

    // 未登入時加上 not-logged-in 樣式，隱藏上方工具列，僅顯示登入畫面
    document.body.classList.add("not-logged-in");
    document.getElementById("authGate").style.display = "block";
    document.getElementById("appMain").style.display = "none";
    document.getElementById("bottomNav").style.display = "none";
    document.getElementById("syncStatusText").textContent = "請先登入以同步雲端資料";
    applyPlatformHeaderMode();
    return;
  }

  currentAuthUser = user;
  // 已登入時移除 not-logged-in 樣式，讓上方工具列依網頁版／PWA 模式正常顯示
  document.body.classList.remove("not-logged-in");
  document.getElementById("authGate").style.display = "none";
  document.getElementById("appMain").style.display = "block";
  document.getElementById("bottomNav").style.display = "grid";
  applyPlatformHeaderMode();

  await ensureUserDoc(user);
  applyRoleUI();

  subscribeBooksCollection();
  subscribeSharedShrinesCollection();
  subscribeCustomRoutesCollection();
  subscribeRecordsCollection();
  subscribePublicProfilesCollection();
  if (currentUserProfile.role === "admin") {
    subscribeUsersCollection();
  }

  mapController.loadGoogleMapsOnce();
});

// 確保登入者在 Firestore users 集合中有對應文件並更新頂部/選單顯示名稱與角色徽章
async function ensureUserDoc(user) {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  const fallbackName = user.displayName || (user.email ? user.email.split("@")[0] : "旅人");

  if (!snap.exists()) {
    const newProfile = {
      uid: user.uid,
      email: user.email || "",
      displayName: fallbackName,
      role: "member",
      createdAt: serverTimestamp()
    };
    await setDoc(userRef, newProfile);
    currentUserProfile = newProfile;
  } else {
    const data = snap.data();
    currentUserProfile = {
      uid: user.uid,
      email: user.email || data.email || "",
      displayName: data.displayName || fallbackName,
      role: data.role === "admin" ? "admin" : "member"
    };
  }

  document.getElementById("webUserName").textContent = currentUserProfile.displayName;
  document.getElementById("moreUserName").textContent = currentUserProfile.displayName;

  const isAdmin = currentUserProfile.role === "admin";
  const webBadge = document.getElementById("webUserRoleBadge");
  const moreBadge = document.getElementById("moreUserRoleBadge");
  webBadge.textContent = isAdmin ? "管理員" : "成員";
  webBadge.className = isAdmin ? "role-badge admin" : "role-badge";
  moreBadge.textContent = isAdmin ? "管理員" : "成員";
  moreBadge.className = isAdmin ? "role-badge admin" : "role-badge";
}

// 依據使用者角色（admin / member）顯示或隱藏管理功能與成員篩選器
function applyRoleUI() {
  const isAdmin = currentUserProfile.role === "admin";
  const memberFilter = document.getElementById("memberFilter");
  document.getElementById("webAdminUsersBtn").style.display = isAdmin ? "inline-block" : "none";
  document.getElementById("moreAdminUsersBtn").style.display = isAdmin ? "flex" : "none";
  memberFilter.style.display = isAdmin ? "inline-block" : "none";

  if (!isAdmin) {
    selectedMemberFilter = "MINE";
  } else if (selectedMemberFilter === "MINE") {
    selectedMemberFilter = "ALL_MEMBERS";
  }

  rebuildMemberFilterOptions();
  updateScopeHint();
}

// 重新建立管理員專用的成員篩選下拉選單選項
function rebuildMemberFilterOptions() {
  const memberFilter = document.getElementById("memberFilter");
  if (currentUserProfile.role !== "admin") return;

  const prev = memberFilter.value || selectedMemberFilter || "ALL_MEMBERS";
  memberFilter.innerHTML = `<option value="ALL_MEMBERS">全部成員紀錄</option>`;

  const optionsMap = new Map();
  allUsersMap.forEach((u, uid) => optionsMap.set(uid, u.displayName || u.email || uid));
  records.forEach((r) => {
    if (r.ownerUid && !optionsMap.has(r.ownerUid)) {
      optionsMap.set(r.ownerUid, r.ownerName || r.ownerUid);
    }
  });

  optionsMap.forEach((name, uid) => {
    memberFilter.add(new Option(`${name} 的紀錄`, uid));
  });

  memberFilter.value = Array.from(optionsMap.keys()).includes(prev) || prev === "ALL_MEMBERS" ? prev : "ALL_MEMBERS";
  selectedMemberFilter = memberFilter.value;
}

// 更新地圖上方目前檢視範圍的提示文字
function updateScopeHint() {
  const isAdmin = currentUserProfile.role === "admin";
  if (!isAdmin) {
    document.getElementById("mapScopeHint").textContent = "目前顯示：我的收集＋社群共享";
    return;
  }
  if (selectedMemberFilter === "ALL_MEMBERS") {
    document.getElementById("mapScopeHint").textContent = "管理員檢視：全部成員紀錄＋社群共享";
  } else {
    const targetName = allUsersMap.get(selectedMemberFilter)?.displayName || selectedMemberFilter;
    document.getElementById("mapScopeHint").textContent = `管理員檢視：${targetName} 的紀錄＋社群共享`;
  }
}

// ==========================================
// 6. Firestore 即時監聽與公開巡禮資料同步
// ==========================================

// 監聽 users 集合（僅管理員啟用）
function subscribeUsersCollection() {
  unsubscribeUsers = onSnapshot(collection(db, "users"), (snapshot) => {
    allUsersMap.clear();
    snapshot.forEach((docSnap) => {
      allUsersMap.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
    });
    rebuildMemberFilterOptions();
    renderTable();
    renderAdminUsersList();
  });
}

// 監聽 public_profiles 集合，更新社群成員展示牆（自己排在最前，其餘依徽章數排序）
function subscribePublicProfilesCollection() {
  unsubscribePublicProfiles = onSnapshot(collection(db, "public_profiles"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ uid: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => {
      if (a.uid === currentAuthUser?.uid) return -1;
      if (b.uid === currentAuthUser?.uid) return 1;
      return (b.badgeCount || 0) - (a.badgeCount || 0);
    });
    publicProfiles = list;
    renderCommunityShowcase();
  });
}

// 計算指定紀錄集合的徽章解鎖進度與路線完成數
function computeAchievementSummary(targetRecords) {
  const totalCount = targetRecords.length;
  const countMap = new Map();
  targetRecords.forEach((r) => {
    if (!r.shrineName) return;
    countMap.set(r.shrineName, (countMap.get(r.shrineName) || 0) + 1);
  });
  const maxRepeat = countMap.size > 0 ? Math.max(...countMap.values()) : 0;

  const countMilestones = [
    { id: "cnt-1", threshold: 1, name: "初踏聖域", desc: "累積收集 1 枚御朱印" },
    { id: "cnt-5", threshold: 5, name: "參拜旅人", desc: "累積收集 5 枚御朱印" },
    { id: "cnt-15", threshold: 15, name: "朱印行者", desc: "累積收集 15 枚御朱印" },
    { id: "cnt-30", threshold: 30, name: "巡禮達人", desc: "累積收集 30 枚御朱印" },
    { id: "cnt-50", threshold: 50, name: "名社通達", desc: "累積收集 50 枚御朱印" },
    { id: "cnt-100", threshold: 100, name: "御朱印仙人", desc: "累積收集 100 枚御朱印" }
  ];
  const countBadges = countMilestones.map((m) => ({
    ...m,
    current: Math.min(totalCount, m.threshold),
    unlocked: totalCount >= m.threshold
  }));

  const repeatMilestones = [
    { id: "rep-2", threshold: 2, name: "再訪之緣", desc: "同一聖地收集 2 次御朱印" },
    { id: "rep-3", threshold: 3, name: "三顧靈場", desc: "同一聖地收集 3 次御朱印" },
    { id: "rep-5", threshold: 5, name: "常連信眾", desc: "同一聖地收集 5 次御朱印" }
  ];
  const repeatBadges = repeatMilestones.map((m) => ({
    ...m,
    current: Math.min(maxRepeat, m.threshold),
    unlocked: maxRepeat >= m.threshold
  }));

  const allRoutes = getAllRoutes();
  const routeBadges = allRoutes.map((route) => {
    const doneCount = route.stops.filter((s) => (countMap.get(s) || 0) > 0).length;
    const totalStops = route.stops.length || 1;
    return {
      id: `rt-${route.id}`,
      name: route.title,
      desc: `完成 ${doneCount} / ${totalStops} 站`,
      current: doneCount,
      threshold: totalStops,
      unlocked: route.stops.length > 0 && doneCount >= route.stops.length
    };
  });

  const classicBadges = CLASSIC_LANDMARKS.map((item) => {
    const done = (countMap.get(item.name) || 0) > 0;
    return {
      id: item.id,
      name: item.title,
      desc: item.desc,
      current: done ? 1 : 0,
      threshold: 1,
      unlocked: done
    };
  });

  const allBadges = [...countBadges, ...repeatBadges, ...routeBadges, ...classicBadges];
  const unlockedCount = allBadges.filter((b) => b.unlocked).length;
  const completedRoutesCount = routeBadges.filter((r) => r.unlocked).length;

  return {
    totalCount,
    maxRepeat,
    unlockedCount,
    totalBadgeCount: allBadges.length,
    completedRoutesCount,
    countBadges,
    repeatBadges,
    routeBadges,
    classicBadges
  };
}

// 延遲同步目前使用者的公開巡禮統計與精選照片至 public_profiles
function scheduleSyncMyPublicProfile() {
  if (!currentAuthUser) return;
  clearTimeout(showcaseSyncTimer);
  showcaseSyncTimer = setTimeout(() => {
    syncMyPublicProfileNow().catch((err) => console.warn("同步公開巡禮資料略過：", err.message));
  }, 500);
}

// 立即將目前使用者的公開巡禮統計與精選照片寫入 public_profiles
async function syncMyPublicProfileNow(overridePatch = null) {
  if (!currentAuthUser) return;
  const myRecs = records.filter((r) => r.ownerUid === currentAuthUser.uid);
  const myBooks = books.filter((b) => b.ownerUid === currentAuthUser.uid);
  const summary = computeAchievementSummary(myRecs);
  const prefsSet = new Set(myRecs.map((r) => r.prefecture).filter(Boolean));

  const profDocRef = doc(db, "public_profiles", currentAuthUser.uid);
  const existingSnap = await getDoc(profDocRef);
  const prev = existingSnap.exists() ? existingSnap.data() : {};

  let featuredRecordId = prev.featuredRecordId || "";
  const photoRecs = myRecs.filter((r) => Boolean(r.photoUrl));
  let featuredRec = photoRecs.find((r) => r.id === featuredRecordId) || photoRecs[0] || null;

  let featuredBookId = prev.featuredBookId || "";
  const coverBooks = myBooks.filter((b) => Boolean(b.coverUrl));
  let featuredBook = coverBooks.find((b) => b.id === featuredBookId) || coverBooks[0] || null;

  let bio = typeof prev.bio === "string" ? prev.bio : "";

  if (overridePatch) {
    if ("bio" in overridePatch) bio = overridePatch.bio;
    if ("featuredRecordId" in overridePatch) {
      featuredRecordId = overridePatch.featuredRecordId;
      featuredRec = photoRecs.find((r) => r.id === featuredRecordId) || null;
    }
    if ("featuredBookId" in overridePatch) {
      featuredBookId = overridePatch.featuredBookId;
      featuredBook = coverBooks.find((b) => b.id === featuredBookId) || null;
    }
  }

  await setDoc(
    profDocRef,
    {
      uid: currentAuthUser.uid,
      displayName: currentUserProfile.displayName || "旅人",
      role: currentUserProfile.role || "member",
      bio,
      goshuinCount: summary.totalCount,
      prefectureCount: prefsSet.size,
      badgeCount: summary.unlockedCount,
      totalBadgeCount: summary.totalBadgeCount,
      completedRoutesCount: summary.completedRoutesCount,
      featuredRecordId: featuredRec ? featuredRec.id : "",
      featuredRecordName: featuredRec ? featuredRec.shrineName : "",
      featuredRecordDate: featuredRec ? featuredRec.visitDate || "" : "",
      featuredRecordPhotoUrl: featuredRec ? featuredRec.photoUrl : "",
      featuredBookId: featuredBook ? featuredBook.id : "",
      featuredBookName: featuredBook ? featuredBook.name : "",
      featuredBookCoverUrl: featuredBook ? featuredBook.coverUrl : "",
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

// 監聽御朱印帳集合（管理員看全部，一般成員看自己的）
function subscribeBooksCollection() {
  if (!currentAuthUser) return;
  const qBooks = currentUserProfile.role === "admin"
    ? collection(db, "goshuin_books")
    : query(collection(db, "goshuin_books"), where("ownerUid", "==", currentAuthUser.uid));

  unsubscribeBooks = onSnapshot(qBooks, (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => (a.name || "").localeCompare(b.name || "", "zh-Hant"));
    books = list;

    if (selectedBookFilter !== "ALL_BOOKS" && selectedBookFilter !== "UNASSIGNED") {
      if (!books.some((b) => b.id === selectedBookFilter)) {
        selectedBookFilter = "ALL_BOOKS";
      }
    }

    renderBooksShelf();
    renderBooksManageList();
    populateBookSelectOptions();
    renderTable();
    scheduleSyncMyPublicProfile();
  });
}

// 監聽社群共享社寺集合
function subscribeSharedShrinesCollection() {
  unsubscribeSharedShrines = onSnapshot(collection(db, "shared_shrines"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    sharedShrines = list;
    mapController.renderMapMarkers();
    window.renderShrineList();
    window.renderRoutesPanel();
    renderCustomStopsPicker();
  });
}

// 監聽自訂路線集合
function subscribeCustomRoutesCollection() {
  unsubscribeRoutes = onSnapshot(collection(db, "custom_routes"), (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => (a.title || "").localeCompare(b.title || "", "zh-Hant"));
    customRoutes = list;

    if (selectedRouteId && !getAllRoutes().some((r) => r.id === selectedRouteId)) {
      selectedRouteId = null;
    }

    mapController.renderMapMarkers();
    window.renderShrineList();
    window.renderRoutesPanel();
    renderAchievements();
    scheduleSyncMyPublicProfile();
  });
}

// 監聽御朱印紀錄集合並更新統計、地圖與列表畫面
function subscribeRecordsCollection() {
  if (!currentAuthUser) return;
  const qRecords = currentUserProfile.role === "admin"
    ? collection(db, "goshuin_records")
    : query(collection(db, "goshuin_records"), where("ownerUid", "==", currentAuthUser.uid));

  unsubscribeRecords = onSnapshot(
    qRecords,
    (snapshot) => {
      const list = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      records = list;
      document.getElementById("syncStatusText").textContent =
        `雲端已同步（${currentUserProfile.displayName}・共 ${records.length} 筆紀錄）`;

      if (currentUserProfile.role === "admin") {
        rebuildMemberFilterOptions();
      }
      renderBooksShelf();
      mapController.renderMapMarkers();
      window.renderShrineList();
      window.renderRoutesPanel();
      renderTable();
      renderAchievements();
      scheduleSyncMyPublicProfile();
    },
    (error) => {
      console.error("讀取雲端紀錄失敗：", error);
      document.getElementById("syncStatusText").textContent = `同步錯誤：${error.message}`;
    }
  );
}

// 登出或切換帳號時取消所有 Firestore 即時監聽並清除同步計時器
function cleanupListeners() {
  if (unsubscribeRecords) { unsubscribeRecords(); unsubscribeRecords = null; }
  if (unsubscribeSharedShrines) { unsubscribeSharedShrines(); unsubscribeSharedShrines = null; }
  if (unsubscribeBooks) { unsubscribeBooks(); unsubscribeBooks = null; }
  if (unsubscribeRoutes) { unsubscribeRoutes(); unsubscribeRoutes = null; }
  if (unsubscribeUsers) { unsubscribeUsers(); unsubscribeUsers = null; }
  if (unsubscribePublicProfiles) { unsubscribePublicProfiles(); unsubscribePublicProfiles = null; }
  clearTimeout(showcaseSyncTimer);
}

// ==========================================
// 7. 共享社寺、成員篩選與御朱印帳管理
// ==========================================

// 若新地點不在內建或共享清單中，自動寫入 shared_shrines 供社群共享
async function ensureSharedShrineSaved({ name, pref, kind = "社寺", lat, lng, address = "", info = "" }) {
  const cleanName = (name || "").trim();
  if (!cleanName || typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
    return;
  }
  const inPreset = PRESET_SHRINES.some((s) => s.name === cleanName);
  const existingShared = sharedShrines.find((s) => s.name === cleanName);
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
    ownerUid: currentAuthUser?.uid || "",
    ownerName: currentUserProfile.displayName || "旅人",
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
    if (activeInfoWindow) activeInfoWindow.close();
  } catch (err) {
    alert(`移除地點失敗：${err.message}`);
  }
};

// 取得目前檢視範圍內可見的御朱印紀錄
function getVisibleMemberRecords() {
  if (currentUserProfile.role !== "admin") {
    return records.filter((r) => r.ownerUid === currentAuthUser?.uid);
  }
  if (selectedMemberFilter === "ALL_MEMBERS") {
    return records;
  }
  return records.filter((r) => r.ownerUid === selectedMemberFilter);
}

// 管理員切換成員篩選時更新地圖、社寺清單與總表
window.onMemberFilterChange = function () {
  selectedMemberFilter = document.getElementById("memberFilter").value;
  updateScopeHint();
  mapController.renderMapMarkers();
  window.renderShrineList();
  renderTable();
};

// 判斷指定社寺在目前可見紀錄中是否已收集
function isShrineCollected(name) {
  return getVisibleMemberRecords().some((r) => r.shrineName === name);
}

// 渲染總表上方的御朱印帳書架篩選卡片
function renderBooksShelf() {
  const shelf = document.getElementById("booksShelfList");
  if (!shelf) return;

  const visibleRecs = getVisibleMemberRecords();
  const countByBook = new Map();
  let unassignedCount = 0;
  visibleRecs.forEach((r) => {
    if (r.bookId) {
      countByBook.set(r.bookId, (countByBook.get(r.bookId) || 0) + 1);
    } else {
      unassignedCount += 1;
    }
  });

  let html = `
    <button type="button" class="book-filter-card ${selectedBookFilter === "ALL_BOOKS" ? "active" : ""}" onclick="selectBookFilter('ALL_BOOKS')">
      <div class="book-filter-cover">全帳</div>
      <div class="book-filter-info">
        <div class="book-filter-name">全部御朱印</div>
        <div class="book-filter-meta">共 ${visibleRecs.length} 枚</div>
      </div>
    </button>
  `;

  books.forEach((b) => {
    const cnt = countByBook.get(b.id) || 0;
    const coverHtml = b.coverUrl
      ? `<img src="${escapeHtml(b.coverUrl)}" class="book-filter-cover" alt="${escapeHtml(b.name)}" />`
      : `<div class="book-filter-cover">帳本</div>`;
    html += `
      <button type="button" class="book-filter-card ${selectedBookFilter === b.id ? "active" : ""}" onclick="selectBookFilter('${escapeJs(b.id)}')">
        ${coverHtml}
        <div class="book-filter-info">
          <div class="book-filter-name">${escapeHtml(b.name)}</div>
          <div class="book-filter-meta">${cnt} 枚</div>
        </div>
      </button>
    `;
  });

  if (unassignedCount > 0) {
    html += `
      <button type="button" class="book-filter-card ${selectedBookFilter === "UNASSIGNED" ? "active" : ""}" onclick="selectBookFilter('UNASSIGNED')">
        <div class="book-filter-cover">未歸</div>
        <div class="book-filter-info">
          <div class="book-filter-name">未指定帳本</div>
          <div class="book-filter-meta">${unassignedCount} 枚</div>
        </div>
      </button>
    `;
  }

  shelf.innerHTML = html;
}

// 選取特定御朱印帳進行篩選
window.selectBookFilter = function (bookId) {
  selectedBookFilter = bookId;
  renderBooksShelf();
  renderTable();
};

// 更新御朱印表單中的御朱印帳下拉選單
function populateBookSelectOptions(preferredId = "") {
  const select = document.getElementById("bookSelect");
  if (!select) return;
  const currentVal = preferredId || select.value;
  select.innerHTML = `<option value="">（未指定御朱印帳）</option>`;
  books.forEach((b) => {
    select.add(new Option(b.name, b.id));
  });
  if (currentVal && Array.from(select.options).some((o) => o.value === currentVal)) {
    select.value = currentVal;
  }
}

// 開啟御朱印帳管理視窗
window.openBooksModal = function (fromRecordForm = false) {
  returnToRecordModalAfterBookSave = Boolean(fromRecordForm);
  resetBookForm();
  renderBooksManageList();
  document.getElementById("booksModal").classList.add("open");
};

// 重設新增/編輯御朱印帳表單
function resetBookForm() {
  document.getElementById("editBookId").value = "";
  document.getElementById("editBookOwnerUid").value = "";
  document.getElementById("editBookCoverUrl").value = "";
  document.getElementById("bookNameInput").value = "";
  document.getElementById("bookDescInput").value = "";
  document.getElementById("bookCoverInput").value = "";
  document.getElementById("bookFormHeading").textContent = "新增御朱印帳";
  document.getElementById("cancelEditBookBtn").style.display = "none";
  initPhotoEditor("book", "");
}

// 載入既有御朱印帳資料至表單進行編輯
window.editBookItem = function (bookId) {
  const b = books.find((item) => item.id === bookId);
  if (!b) return;
  document.getElementById("editBookId").value = b.id;
  document.getElementById("editBookOwnerUid").value = b.ownerUid || currentAuthUser.uid;
  document.getElementById("editBookCoverUrl").value = b.coverUrl || "";
  document.getElementById("bookNameInput").value = b.name || "";
  document.getElementById("bookDescInput").value = b.description || "";
  document.getElementById("bookCoverInput").value = "";
  document.getElementById("bookFormHeading").textContent = "編輯御朱印帳";
  document.getElementById("cancelEditBookBtn").style.display = "inline-block";
  initPhotoEditor("book", b.coverUrl || "");
};

// 處理御朱印帳封面檔案選取
window.handleBookCoverChange = function (event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => initPhotoEditor("book", reader.result);
  reader.readAsDataURL(file);
};

// 儲存御朱印帳（含封面圖片上傳至 Firebase Storage 與寫入 Firestore）
window.saveBook = async function (event) {
  event.preventDefault();
  if (!currentAuthUser) return;

  const btn = document.getElementById("saveBookBtn");
  btn.disabled = true;
  btn.textContent = "儲存中...";

  try {
    const existingId = document.getElementById("editBookId").value;
    const bookId = existingId || `book_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const name = document.getElementById("bookNameInput").value.trim();
    const description = document.getElementById("bookDescInput").value.trim();

    let coverUrl = document.getElementById("editBookCoverUrl").value || "";
    const st = photoEditStates.book;

    if (st.removed) {
      coverUrl = "";
    } else if (st.dirty && st.src) {
      const editedDataUrl = await renderEditedImageToDataUrl("book", 900, 0.78);
      if (editedDataUrl) {
        const storageRef = ref(storage, `goshuin_books/${currentAuthUser.uid}/${bookId}.jpg`);
        await uploadString(storageRef, editedDataUrl, "data_url");
        coverUrl = await getDownloadURL(storageRef);
      }
    }

    const ownerUid = existingId
      ? (document.getElementById("editBookOwnerUid").value || currentAuthUser.uid)
      : currentAuthUser.uid;

    const payload = {
      name,
      description,
      coverUrl,
      ownerUid,
      updatedAt: serverTimestamp()
    };

    if (existingId) {
      await updateDoc(doc(db, "goshuin_books", bookId), payload);
    } else {
      await setDoc(doc(db, "goshuin_books", bookId), {
        ...payload,
        createdAt: serverTimestamp()
      });
    }

    populateBookSelectOptions(bookId);
    resetBookForm();

    if (returnToRecordModalAfterBookSave) {
      returnToRecordModalAfterBookSave = false;
      closeModal("booksModal");
    }
  } catch (err) {
    alert(`儲存御朱印帳失敗：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "儲存御朱印帳";
  }
};

// 刪除御朱印帳文件
window.deleteBookItem = async function (bookId) {
  if (!confirm("確定要刪除這本御朱印帳嗎？（既有御朱印紀錄不會被刪除）")) return;
  try {
    await deleteDoc(doc(db, "goshuin_books", bookId));
    if (selectedBookFilter === bookId) selectedBookFilter = "ALL_BOOKS";
  } catch (err) {
    alert(`刪除御朱印帳失敗：${err.message}`);
  }
};

// 渲染御朱印帳管理清單
function renderBooksManageList() {
  const wrap = document.getElementById("booksManageList");
  if (!wrap) return;

  if (!books.length) {
    wrap.innerHTML = `<div style="font-size:12px; color:var(--muted);">尚未建立任何御朱印帳，可在上方新增。</div>`;
    return;
  }

  wrap.innerHTML = books.map((b) => {
    const cnt = records.filter((r) => r.bookId === b.id).length;
    const coverHtml = b.coverUrl
      ? `<img src="${escapeHtml(b.coverUrl)}" class="book-manage-cover" alt="${escapeHtml(b.name)}" />`
      : `<div class="book-manage-cover">無封面</div>`;

    return `
      <div class="book-manage-card">
        <div class="book-manage-left">
          ${coverHtml}
          <div style="overflow:hidden;">
            <div style="font-size:13px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(b.name)}</div>
            <div style="font-size:11px; color:var(--muted);">${cnt} 枚御朱印${b.description ? `・${escapeHtml(b.description)}` : ""}</div>
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-shrink:0;">
          <button type="button" class="btn-secondary" style="padding:5px 9px; font-size:12px;" onclick="editBookItem('${escapeJs(b.id)}')">編輯</button>
          <button type="button" class="btn-danger" style="padding:5px 9px; font-size:12px;" onclick="deleteBookItem('${escapeJs(b.id)}')">刪除</button>
        </div>
      </div>
    `;
  }).join("");
}

// ==========================================
// 8. 社寺快速清單與巡禮路線管理（掛載至 window 供 HTML 事件呼叫）
// ==========================================

// 渲染地圖下方社寺快速點選晶片
window.renderShrineList = function renderShrineList() {
  const grid = document.getElementById("quickShrineGrid");
  if (!grid) return;

  const filterText = (document.getElementById("mapShrineSearch")?.value || "").trim().toLowerCase();
  const activeRoute = getAllRoutes().find((r) => r.id === selectedRouteId) || null;
  const routeStopSet = new Set(activeRoute ? activeRoute.stops : []);

  const list = getAllShrines().filter((s) => {
    const matchRegion = activeRegion === "ALL" || s.region === activeRegion || routeStopSet.has(s.name);
    const matchText = !filterText || s.name.toLowerCase().includes(filterText) || s.pref.toLowerCase().includes(filterText);
    return matchRegion && matchText;
  });

  grid.innerHTML = list.map((s) => {
    const collected = isShrineCollected(s.name);
    const inRoute = routeStopSet.has(s.name);
    const delBtn = s.isShared && s.canDeleteShared
      ? `<span class="shrine-chip-del" onclick="event.stopPropagation(); deleteSharedShrineById('${escapeJs(s.sharedId)}')">移除</span>`
      : "";

    return `
      <div class="shrine-chip ${collected ? "collected" : ""} ${inRoute ? "route-highlight" : ""}" onclick="focusAndOpenShrine('${escapeJs(s.name)}')">
        <div class="shrine-chip-top">
          <span class="shrine-chip-name">${collected ? "★ " : ""}${inRoute ? "【路線】" : ""}${escapeHtml(s.name)}</span>
          ${delBtn}
        </div>
        <div class="shrine-chip-sub">
          <span>${escapeHtml(s.pref)}・${escapeHtml(s.kind || "社寺")}</span>
          <span>${collected ? "已收集" : "未收集"}</span>
        </div>
      </div>
    `;
  }).join("");
};

// 渲染地圖下方路線面板（含站間距離、總距離、收集進度與地圖連線切換）
window.renderRoutesPanel = function renderRoutesPanel() {
  const panel = document.getElementById("routesPanel");
  if (!panel) return;

  const filterText = (document.getElementById("mapShrineSearch")?.value || "").trim().toLowerCase();
  const collectedSet = new Set(getVisibleMemberRecords().map((r) => r.shrineName));
  const allShrines = getAllShrines();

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
      <span style="font-size:12px; color:var(--muted);">點擊「地圖顯示路線」可連線站點與計算站間距離；所有成員自訂路線皆共享顯示</span>
      <button type="button" class="btn-primary" style="padding:5px 10px; font-size:12px;" onclick="openCustomRouteModal()">＋ 建立自訂路線</button>
    </div>
  `;

  if (!filteredRoutes.length) {
    panel.innerHTML = toolbarHtml + `<div style="font-size:12px; color:var(--muted); padding:8px 0;">沒有符合條件的巡禮路線。</div>`;
    return;
  }

  const cardsHtml = filteredRoutes.map((route) => {
    const total = route.stops.length;
    const done = route.stops.filter((s) => collectedSet.has(s)).length;
    const isCompleted = total > 0 && done >= total;
    const isSelected = selectedRouteId === route.id;

    const coordsList = route.stops.map((stopName, idx) => {
      const detail = Array.isArray(route.stopDetails) ? route.stopDetails[idx] : null;
      const found = allShrines.find((sh) => sh.name === stopName);
      if (found) return { lat: found.lat, lng: found.lng };
      if (detail && typeof detail.lat === "number" && typeof detail.lng === "number") return { lat: detail.lat, lng: detail.lng };
      return null;
    });

    let routeDistKm = 0;
    let validPairs = 0;
    for (let i = 0; i < coordsList.length - 1; i++) {
      if (coordsList[i] && coordsList[i + 1]) {
        routeDistKm += calculateDistanceKm(coordsList[i].lat, coordsList[i].lng, coordsList[i + 1].lat, coordsList[i + 1].lng);
        validPairs += 1;
      }
    }

    const stopsHtml = route.stops.map((stopName, idx) => {
      const stopDone = collectedSet.has(stopName);
      let legHtml = "";
      if (idx < route.stops.length - 1 && coordsList[idx] && coordsList[idx + 1]) {
        const legKm = calculateDistanceKm(coordsList[idx].lat, coordsList[idx].lng, coordsList[idx + 1].lat, coordsList[idx + 1].lng);
        legHtml = `<span class="route-leg-tag">→ ${formatDistanceText(legKm)} →</span>`;
      } else if (idx < route.stops.length - 1) {
        legHtml = `<span class="route-leg-tag">→</span>`;
      }

      return `
        <button type="button" class="route-stop-btn ${stopDone ? "done" : ""}" onclick="focusAndOpenShrine('${escapeJs(stopName)}')">
          ${idx + 1}. ${stopDone ? "✓ " : ""}${escapeHtml(stopName)}
        </button>
        ${legHtml}
      `;
    }).join("");

    const actionButtons = route.isCustom && route.canModify
      ? `
        <button type="button" class="btn-secondary" style="padding:4px 8px; font-size:11px;" onclick="openCustomRouteModal('${escapeJs(route.id)}')">編輯</button>
        <button type="button" class="btn-danger" style="padding:4px 8px; font-size:11px;" onclick="deleteCustomRoute('${escapeJs(route.id)}')">刪除</button>
      `
      : "";

    const ownerTag = route.isCustom && route.ownerName
      ? `・建立者：${escapeHtml(route.ownerName)}`
      : "";

    const distBadge = validPairs > 0 ? `・直線總長 ${formatDistanceText(routeDistKm)}` : "";

    return `
      <div class="route-card ${isCompleted ? "completed" : ""} ${isSelected ? "selected-route" : ""}">
        <div class="route-header">
          <span class="route-title">${escapeHtml(route.title)}</span>
          <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
            <button type="button" class="${isSelected ? "btn-primary" : "btn-secondary"}" style="padding:4px 8px; font-size:11px;" onclick="toggleRouteOnMap('${escapeJs(route.id)}')">
              ${isSelected ? "隱藏路線連線" : "地圖顯示路線"}
            </button>
            ${actionButtons}
            <span class="route-badge ${isCompleted ? "done" : ""}">${isCompleted ? "巡禮完成" : `${done} / ${total} 站`}</span>
          </div>
        </div>
        <div class="route-desc">${escapeHtml(route.category || "主題路線")}${ownerTag}${distBadge} — ${escapeHtml(route.desc || "")}</div>
        <div class="route-stops">${stopsHtml}</div>
      </div>
    `;
  }).join("");

  panel.innerHTML = toolbarHtml + cardsHtml;
};

// 開啟建立或編輯自訂巡禮路線視窗
window.openCustomRouteModal = function (routeId = null) {
  customStopSearchCandidates = [];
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
    draftRouteStops = (target.stops || []).map((name, idx) => {
      const detail = Array.isArray(target.stopDetails) ? target.stopDetails[idx] : null;
      const found = allShrines.find((s) => s.name === name);
      if (found) {
        return { name: found.name, pref: found.pref, kind: found.kind || "社寺", lat: found.lat, lng: found.lng, address: found.address || "", info: found.info || "" };
      }
      if (detail && typeof detail.lat === "number") {
        return { name, pref: detail.pref || "東京都", kind: detail.kind || "社寺", lat: detail.lat, lng: detail.lng, address: detail.address || "", info: detail.info || "" };
      }
      return { name, pref: "東京都", kind: "社寺", lat: null, lng: null, address: "", info: "" };
    });
  } else {
    document.getElementById("customRouteModalTitle").textContent = "建立自訂巡禮路線";
    document.getElementById("editCustomRouteId").value = "";
    document.getElementById("editCustomRouteOwnerUid").value = currentAuthUser?.uid || "";
    document.getElementById("editCustomRouteOwnerName").value = currentUserProfile.displayName || "旅人";
    document.getElementById("customRouteTitle").value = "";
    document.getElementById("customRouteCategory").value = "自訂巡禮";
    document.getElementById("customRouteDesc").value = "";
    draftRouteStops = [];
  }

  renderCustomOrderedStops();
  renderCustomStopsPicker();
  document.getElementById("customRouteModal").classList.add("open");
};

// 將站點加入草稿路線（避免重複）
function addStopToDraft(stopObj) {
  if (!stopObj || !stopObj.name) return;
  if (draftRouteStops.some((s) => s.name === stopObj.name)) return;
  draftRouteStops.push(stopObj);
  renderCustomOrderedStops();
  renderCustomStopsPicker();
}

// 調整草稿路線站點前後順序
window.moveDraftStop = function (index, delta) {
  const targetIdx = index + delta;
  if (targetIdx < 0 || targetIdx >= draftRouteStops.length) return;
  const temp = draftRouteStops[index];
  draftRouteStops[index] = draftRouteStops[targetIdx];
  draftRouteStops[targetIdx] = temp;
  renderCustomOrderedStops();
};

// 從草稿路線移除指定站點
window.removeDraftStop = function (index) {
  draftRouteStops.splice(index, 1);
  renderCustomOrderedStops();
  renderCustomStopsPicker();
};

// 渲染已排序的草稿路線站點清單
function renderCustomOrderedStops() {
  const box = document.getElementById("customOrderedStopsList");
  if (!box) return;

  if (!draftRouteStops.length) {
    box.innerHTML = `<div style="font-size:12px; color:var(--muted); padding:6px;">尚未加入任何站點，請使用上方搜尋框或下方內建清單加入。</div>`;
    return;
  }

  box.innerHTML = draftRouteStops.map((st, idx) => `
    <div class="ordered-stop-row">
      <div class="ordered-stop-info">
        <span class="ordered-stop-title">${idx + 1}. ${escapeHtml(st.name)}</span>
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

// 渲染自訂路線站點搜尋下拉選單
function renderCustomStopDropdown(candidates) {
  customStopSearchCandidates = candidates;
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
      <span class="search-result-badge">＋ 加入站點</span>
    </button>
  `).join("");
  dropdown.classList.add("open");
}

// 處理自訂路線站點搜尋輸入（先查本地社寺，再延遲補查 Places）
window.handleCustomStopSearchInput = function () {
  const q = document.getElementById("customStopSearchInput").value.trim();
  clearTimeout(customStopSearchTimer);
  if (!q) {
    renderCustomStopDropdown([]);
    return;
  }

  const localMatches = mapController.searchLocalShrines(q);
  renderCustomStopDropdown(localMatches);

  customStopSearchTimer = setTimeout(async () => {
    const latest = document.getElementById("customStopSearchInput").value.trim();
    if (latest !== q || q.length < 2) return;
    const googleMatches = await mapController.searchPlacesTextNew(q);
    const merged = [...localMatches];
    googleMatches.forEach((gm) => {
      if (!merged.some((m) => m.name === gm.name && Math.abs(m.lat - gm.lat) < 0.01)) {
        merged.push(gm);
      }
    });
    renderCustomStopDropdown(merged.slice(0, 8));
  }, 320);
};

// 點選搜尋候選地點並加入草稿路線
window.selectCustomStopCandidate = function (index) {
  const item = customStopSearchCandidates[index];
  if (!item) return;
  addStopToDraft({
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

// 渲染內建社寺勾選清單供快速加入路線
function renderCustomStopsPicker() {
  const picker = document.getElementById("customStopsPicker");
  if (!picker) return;
  const selectedNames = new Set(draftRouteStops.map((s) => s.name));

  picker.innerHTML = PRESET_SHRINES.map((s) => {
    const checked = selectedNames.has(s.name) ? "checked" : "";
    return `
      <label class="stop-check-item">
        <input type="checkbox" value="${escapeHtml(s.name)}" ${checked} onchange="togglePresetDraftStop('${escapeJs(s.name)}', this.checked)" />
        <span>${escapeHtml(s.name)}（${escapeHtml(s.pref)}）</span>
      </label>
    `;
  }).join("");
}

// 勾選或取消內建社寺時同步更新草稿路線
window.togglePresetDraftStop = function (shrineName, isChecked) {
  if (isChecked) {
    const found = PRESET_SHRINES.find((s) => s.name === shrineName);
    if (found) {
      addStopToDraft({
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
    draftRouteStops = draftRouteStops.filter((s) => s.name !== shrineName);
    renderCustomOrderedStops();
  }
};

// 儲存自訂路線並將含座標的新站點同步至 shared_shrines
window.saveCustomRoute = async function (event) {
  event.preventDefault();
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

// 刪除自訂路線
window.deleteCustomRoute = async function (routeId) {
  if (!confirm("確定要刪除這條自訂巡禮路線嗎？（路線中的地點仍會保留於地圖資料庫）")) return;
  try {
    await deleteDoc(doc(db, "custom_routes", routeId));
    if (selectedRouteId === routeId) {
      selectedRouteId = null;
    }
  } catch (err) {
    alert(`刪除路線失敗：${err.message}`);
  }
};

// ==========================================
// 9. 御朱印紀錄 CRUD、詳情與總表渲染
// ==========================================

// 開啟空白的「新增御朱印紀錄」視窗
window.openAddModal = function () {
  document.getElementById("formModalTitle").textContent = "新增御朱印紀錄";
  document.getElementById("recordForm").reset();
  document.getElementById("editId").value = "";
  document.getElementById("editOwnerUid").value = "";
  document.getElementById("editOwnerName").value = "";
  document.getElementById("editPhotoUrl").value = "";
  document.getElementById("shrineLat").value = "";
  document.getElementById("shrineLng").value = "";
  document.getElementById("shrineAddress").value = "";
  document.getElementById("shrineInfo").value = "";
  document.getElementById("visitDate").value = new Date().toISOString().slice(0, 10);
  document.getElementById("fee").value = 500;
  populateBookSelectOptions(selectedBookFilter !== "ALL_BOOKS" && selectedBookFilter !== "UNASSIGNED" ? selectedBookFilter : "");
  initPhotoEditor("record", "");
  document.getElementById("formModal").classList.add("open");
};

// 從地圖標記或搜尋結果帶入地點資訊開啟新增御朱印視窗
window.openAddFromMap = function (name, pref, lat, lng, address = "", info = "") {
  window.openAddModal();
  if (name) document.getElementById("shrineName").value = name;
  if (pref && PREFECTURES.includes(pref)) document.getElementById("prefecture").value = pref;
  if (typeof lat === "number" && !Number.isNaN(lat)) document.getElementById("shrineLat").value = String(lat);
  if (typeof lng === "number" && !Number.isNaN(lng)) document.getElementById("shrineLng").value = String(lng);
  if (address) document.getElementById("shrineAddress").value = address;
  if (info) document.getElementById("shrineInfo").value = info;
};

// 開啟「編輯御朱印紀錄」視窗並填入原有資料
window.openEditModal = function (id) {
  const item = records.find((r) => r.id === id);
  if (!item) return;

  document.getElementById("formModalTitle").textContent = "編輯御朱印紀錄";
  document.getElementById("editId").value = item.id;
  document.getElementById("editOwnerUid").value = item.ownerUid || currentAuthUser.uid;
  document.getElementById("editOwnerName").value = item.ownerName || currentUserProfile.displayName;
  document.getElementById("editPhotoUrl").value = item.photoUrl || "";
  document.getElementById("shrineLat").value = item.lat ?? "";
  document.getElementById("shrineLng").value = item.lng ?? "";
  document.getElementById("shrineAddress").value = item.address ?? "";
  document.getElementById("shrineInfo").value = item.info ?? "";
  document.getElementById("shrineName").value = item.shrineName;
  document.getElementById("prefecture").value = item.prefecture;
  populateBookSelectOptions(item.bookId || "");
  document.getElementById("visitDate").value = item.visitDate;
  document.getElementById("goshuinType").value = item.goshuinType;
  document.getElementById("fee").value = item.fee ?? 500;
  document.getElementById("notes").value = item.notes || "";
  document.getElementById("photoInput").value = "";
  initPhotoEditor("record", item.photoUrl || "");

  closeModal("detailModal");
  document.getElementById("formModal").classList.add("open");
};

// 處理御朱印照片檔案選取
window.handlePhotoChange = function (event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => initPhotoEditor("record", reader.result);
  reader.readAsDataURL(file);
};

// 儲存御朱印紀錄（含照片上傳 Storage、地點補齊與寫入 goshuin_records）
window.saveRecord = async function (event) {
  event.preventDefault();
  if (!currentAuthUser) return;

  const btn = document.getElementById("saveRecordBtn");
  btn.disabled = true;
  btn.textContent = "上傳同步中...";

  try {
    const existingId = document.getElementById("editId").value;
    const recordId = existingId || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const shrineName = document.getElementById("shrineName").value.trim();
    const prefecture = document.getElementById("prefecture").value;
    const bookId = document.getElementById("bookSelect").value || "";
    const visitDate = document.getElementById("visitDate").value;
    const goshuinType = document.getElementById("goshuinType").value;
    const fee = Number(document.getElementById("fee").value || 0);
    const notes = document.getElementById("notes").value.trim();

    let lat = document.getElementById("shrineLat").value ? Number(document.getElementById("shrineLat").value) : null;
    let lng = document.getElementById("shrineLng").value ? Number(document.getElementById("shrineLng").value) : null;
    let address = document.getElementById("shrineAddress").value || "";
    let info = document.getElementById("shrineInfo").value || "";

    const preset = getAllShrines().find((s) => s.name === shrineName);
    if (preset) {
      if (lat === null || Number.isNaN(lat)) lat = preset.lat;
      if (lng === null || Number.isNaN(lng)) lng = preset.lng;
      if (!address) address = preset.address || "";
      if (!info) info = preset.info || "";
    }

    if (typeof lat === "number" && !Number.isNaN(lat) && typeof lng === "number" && !Number.isNaN(lng)) {
      await ensureSharedShrineSaved({
        name: shrineName,
        pref: prefecture,
        kind: shrineName.includes("神宮") ? "神宮" : (shrineName.includes("寺") || shrineName.includes("院") ? "寺廟" : "神社"),
        lat,
        lng,
        address,
        info
      });
    }

    let photoUrl = document.getElementById("editPhotoUrl").value || "";
    const st = photoEditStates.record;

    if (st.removed) {
      photoUrl = "";
    } else if (st.dirty && st.src) {
      const editedDataUrl = await renderEditedImageToDataUrl("record", 950, 0.78);
      if (editedDataUrl) {
        const storageRef = ref(storage, `goshuin_photos/${currentAuthUser.uid}/${recordId}.jpg`);
        await uploadString(storageRef, editedDataUrl, "data_url");
        photoUrl = await getDownloadURL(storageRef);
      }
    }

    const ownerUid = existingId
      ? (document.getElementById("editOwnerUid").value || currentAuthUser.uid)
      : currentAuthUser.uid;
    const ownerName = existingId
      ? (document.getElementById("editOwnerName").value || currentUserProfile.displayName)
      : currentUserProfile.displayName;

    const payload = {
      shrineName,
      prefecture,
      bookId,
      visitDate,
      goshuinType,
      fee,
      notes,
      photoUrl,
      lat,
      lng,
      address,
      info,
      ownerUid,
      ownerName,
      updatedAt: serverTimestamp()
    };

    if (existingId) {
      await updateDoc(doc(db, "goshuin_records", recordId), payload);
    } else {
      await setDoc(doc(db, "goshuin_records", recordId), {
        ...payload,
        createdAt: serverTimestamp()
      });
    }

    closeModal("formModal");
  } catch (err) {
    alert(`儲存失敗：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "儲存至雲端";
  }
};

// 開啟單筆御朱印紀錄詳情視窗
window.openDetailModal = function (id) {
  const item = records.find((r) => r.id === id);
  if (!item) return;

  const bookObj = books.find((b) => b.id === item.bookId);
  const bookLabel = bookObj ? bookObj.name : "未指定御朱印帳";
  const ownerLabel = item.ownerName || allUsersMap.get(item.ownerUid)?.displayName || "成員";

  document.getElementById("detailTitle").textContent = item.shrineName;
  document.getElementById("detailContent").innerHTML = `
    ${item.photoUrl ? `<img src="${escapeHtml(item.photoUrl)}" class="detail-img" alt="${escapeHtml(item.shrineName)}" />` : ""}
    <p style="margin:6px 0;"><strong>都道府縣：</strong>${escapeHtml(item.prefecture)}</p>
    <p style="margin:6px 0;"><strong>所屬御朱印帳：</strong>${escapeHtml(bookLabel)}</p>
    <p style="margin:6px 0;"><strong>記錄成員：</strong>${escapeHtml(ownerLabel)}</p>
    <p style="margin:6px 0;"><strong>參拜日期：</strong>${escapeHtml(item.visitDate)}</p>
    <p style="margin:6px 0;"><strong>御朱印種類：</strong>${escapeHtml(item.goshuinType)}</p>
    <p style="margin:6px 0;"><strong>初穗料：</strong>¥${Number(item.fee || 0).toLocaleString()}</p>
    ${item.address ? `<p style="margin:6px 0;"><strong>地址：</strong>${escapeHtml(item.address)}</p>` : ""}
    <div style="margin-top:10px;">
      <strong>參拜筆記：</strong>
      <div class="detail-notes" style="margin-top:6px;">${escapeHtml(item.notes || "（無筆記）")}</div>
    </div>
  `;

  const canModify = currentUserProfile.role === "admin" || item.ownerUid === currentAuthUser.uid;
  const footer = document.getElementById("detailFooterActions");
  footer.style.display = canModify ? "flex" : "none";

  document.getElementById("detailEditBtn").onclick = () => window.openEditModal(item.id);
  document.getElementById("detailDeleteBtn").onclick = () => deleteRecord(item.id);

  document.getElementById("detailModal").classList.add("open");
};

// 放大預覽社群成員公開分享的御朱印或御朱印帳封面照片
window.openPublicPhotoPreview = function (title, subtitle, photoUrl) {
  if (!photoUrl) return;
  document.getElementById("detailTitle").textContent = title || "精選分享照片";
  document.getElementById("detailContent").innerHTML = `
    <img src="${escapeHtml(photoUrl)}" class="detail-img" alt="${escapeHtml(title || "照片")}" />
    <p style="margin:6px 0; color:var(--muted); font-size:13px;">${escapeHtml(subtitle || "")}</p>
  `;
  document.getElementById("detailFooterActions").style.display = "none";
  document.getElementById("detailModal").classList.add("open");
};

// 刪除指定御朱印紀錄
async function deleteRecord(id) {
  if (!confirm("確定要刪除這筆御朱印紀錄嗎？")) return;
  try {
    await deleteDoc(doc(db, "goshuin_records", id));
    closeModal("detailModal");
  } catch (err) {
    alert(`刪除失敗：${err.message}`);
  }
}

// 依帳本、都道府縣、關鍵字篩選並排序紀錄
function getFilteredRecords() {
  const kw = (document.getElementById("searchInput").value || "").trim().toLowerCase();
  const pref = document.getElementById("prefFilter").value;
  const bookMap = new Map(books.map((b) => [b.id, b.name]));

  return getVisibleMemberRecords()
    .map((r) => ({
      ...r,
      bookName: r.bookId ? (bookMap.get(r.bookId) || "已刪除帳本") : "未指定帳本",
      ownerDisplay: r.ownerName || allUsersMap.get(r.ownerUid)?.displayName || "成員"
    }))
    .filter((r) => {
      if (selectedBookFilter === "UNASSIGNED" && r.bookId) return false;
      if (selectedBookFilter !== "ALL_BOOKS" && selectedBookFilter !== "UNASSIGNED" && r.bookId !== selectedBookFilter) {
        return false;
      }
      const matchPref = !pref || r.prefecture === pref;
      const matchKw =
        !kw ||
        r.shrineName.toLowerCase().includes(kw) ||
        r.bookName.toLowerCase().includes(kw) ||
        r.goshuinType.toLowerCase().includes(kw) ||
        r.ownerDisplay.toLowerCase().includes(kw) ||
        (r.notes || "").toLowerCase().includes(kw);
      return matchPref && matchKw;
    })
    .sort((a, b) => {
      let va = a[sortKey] ?? "";
      let vb = b[sortKey] ?? "";
      if (sortKey === "fee") {
        va = Number(va);
        vb = Number(vb);
      }
      if (va < vb) return sortAsc ? -1 : 1;
      if (va > vb) return sortAsc ? 1 : -1;
      return 0;
    });
}

// 渲染總表統計數據列與表格資料列
function renderTable() {
  const list = getFilteredRecords();
  const tbody = document.getElementById("recordsTableBody");

  const totalFee = list.reduce((sum, r) => sum + Number(r.fee || 0), 0);
  const uniquePrefs = new Set(list.map((r) => r.prefecture));
  document.getElementById("statCount").textContent = `${list.length} 枚`;
  document.getElementById("statFee").textContent = `¥${totalFee.toLocaleString()}`;
  document.getElementById("statPref").textContent = `${uniquePrefs.size} / 47`;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:var(--muted); padding:24px;">目前分類尚無御朱印紀錄。</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((r) => {
    const canModify = currentUserProfile.role === "admin" || r.ownerUid === currentAuthUser.uid;
    return `
      <tr>
        <td>
          ${r.photoUrl
            ? `<img src="${escapeHtml(r.photoUrl)}" class="table-thumb" alt="${escapeHtml(r.shrineName)}" onclick="openDetailModal('${escapeJs(r.id)}')" style="cursor:pointer;" />`
            : `<div class="table-no-img">無圖</div>`}
        </td>
        <td><strong>${escapeHtml(r.shrineName)}</strong></td>
        <td><span class="tag tag-book">${escapeHtml(r.bookName)}</span></td>
        <td>${escapeHtml(r.ownerDisplay)}</td>
        <td>${escapeHtml(r.prefecture)}</td>
        <td>${escapeHtml(r.visitDate)}</td>
        <td><span class="tag">${escapeHtml(r.goshuinType)}</span></td>
        <td>¥${Number(r.fee || 0).toLocaleString()}</td>
        <td class="notes-cell" title="${escapeHtml(r.notes || "")}">${escapeHtml(r.notes || "")}</td>
        <td style="white-space:nowrap;">
          <button class="btn-secondary" style="padding:5px 8px; font-size:12px;" onclick="openDetailModal('${escapeJs(r.id)}')">詳情</button>
          ${canModify ? `<button class="btn-secondary" style="padding:5px 8px; font-size:12px;" onclick="openEditModal('${escapeJs(r.id)}')">編輯</button>` : ""}
        </td>
      </tr>
    `;
  }).join("");
}

// 切換總表欄位排序方式
window.toggleSort = function (key) {
  if (sortKey === key) sortAsc = !sortAsc;
  else {
    sortKey = key;
    sortAsc = true;
  }
  renderTable();
};

// ==========================================
// 10. 成就徽章、社群巡禮牆與帳號管理
// ==========================================

// 渲染個人成就徽章分區與進度條
function renderAchievements() {
  const myRecs = records.filter((r) => r.ownerUid === currentAuthUser?.uid);
  const summary = computeAchievementSummary(myRecs);

  document.getElementById("achUnlockedCount").textContent = `${summary.unlockedCount} / ${summary.totalBadgeCount}`;
  document.getElementById("achMaxRepeat").textContent = `${summary.maxRepeat} 次`;
  document.getElementById("achCompletedRoutes").textContent = `${summary.completedRoutesCount} 條`;

  const renderGrid = (containerId, badges, tierClass) => {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = badges.map((b) => {
      const pct = Math.min(100, Math.round((b.current / (b.threshold || 1)) * 100));
      const stampText = b.unlocked ? "印" : "未";
      return `
        <div class="ach-badge-card ${b.unlocked ? "unlocked" : ""}">
          <div class="ach-emblem ${tierClass}" aria-hidden="true">${stampText}</div>
          <div class="ach-badge-body">
            <div class="ach-badge-top">
              <span class="ach-badge-name">${escapeHtml(b.name)}</span>
              <span class="ach-status-pill">${b.unlocked ? "已解鎖" : `${b.current}/${b.threshold}`}</span>
            </div>
            <div class="ach-desc">${escapeHtml(b.desc)}</div>
            <div class="ach-progress-bar">
              <div class="ach-progress-fill" style="width:${pct}%;"></div>
            </div>
          </div>
        </div>
      `;
    }).join("");
  };

  renderGrid("achCountGrid", summary.countBadges, "tier-crimson");
  renderGrid("achRepeatGrid", summary.repeatBadges, "tier-indigo");
  renderGrid("achRoutesGrid", summary.routeBadges, "tier-jade");
  renderGrid("achClassicGrid", summary.classicBadges, "tier-gold");
}

// 渲染社群成員公開巡禮展示卡片
function renderCommunityShowcase() {
  const grid = document.getElementById("communityProfilesGrid");
  if (!grid) return;

  if (!publicProfiles.length) {
    grid.innerHTML = `<div class="ach-section-card" style="grid-column:1/-1; color:var(--muted); font-size:13px;">目前尚無公開巡禮成員資料，登入並收集御朱印後將自動出現在此。</div>`;
    return;
  }

  grid.innerHTML = publicProfiles.map((p) => {
    const isMe = p.uid === currentAuthUser?.uid;
    const name = p.displayName || "旅人";
    const initial = name.slice(0, 1).toUpperCase();
    const roleText = p.role === "admin" ? "管理員" : "巡禮成員";
    const badgeCount = Number(p.badgeCount || 0);
    const totalBadges = Number(p.totalBadgeCount || 0);
    const routesDone = Number(p.completedRoutesCount || 0);
    const goshuinCount = Number(p.goshuinCount || 0);

    const recPhotoHtml = p.featuredRecordPhotoUrl
      ? `<img src="${escapeHtml(p.featuredRecordPhotoUrl)}" class="showcase-photo" alt="${escapeHtml(p.featuredRecordName || "御朱印")}" onclick="openPublicPhotoPreview('${escapeJs(name)} 的御朱印：${escapeJs(p.featuredRecordName || "")}', '${escapeJs(p.featuredRecordDate || "")}', '${escapeJs(p.featuredRecordPhotoUrl)}')" />`
      : `<div class="showcase-photo-empty">尚未分享御朱印照片</div>`;

    const bookPhotoHtml = p.featuredBookCoverUrl
      ? `<img src="${escapeHtml(p.featuredBookCoverUrl)}" class="showcase-photo" alt="${escapeHtml(p.featuredBookName || "御朱印帳")}" onclick="openPublicPhotoPreview('${escapeJs(name)} 的御朱印帳：${escapeJs(p.featuredBookName || "")}', '御朱印帳封面分享', '${escapeJs(p.featuredBookCoverUrl)}')" />`
      : `<div class="showcase-photo-empty">尚未分享御朱印帳封面</div>`;

    return `
      <div class="member-showcase-card ${isMe ? "is-me" : ""}">
        <div class="showcase-header">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            <div class="showcase-avatar">${escapeHtml(initial)}</div>
            <div style="min-width:0;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <strong style="font-size:15px;">${escapeHtml(name)}</strong>
                <span class="role-badge ${p.role === "admin" ? "admin" : ""}">${roleText}</span>
                ${isMe ? `<span class="tag">我自己</span>` : ""}
              </div>
              <div style="font-size:12px; color:var(--muted); margin-top:2px;">${escapeHtml(p.bio || "正在日本各地收集御朱印與巡禮徽章。")}</div>
            </div>
          </div>
          ${isMe ? `<button type="button" class="btn-secondary" style="padding:4px 8px; font-size:11px; flex-shrink:0;" onclick="openShowcaseEditModal()">編輯</button>` : ""}
        </div>

        <div class="showcase-stats">
          <div>
            <div class="showcase-stat-num">${badgeCount}${totalBadges ? `/${totalBadges}` : ""}</div>
            <div class="showcase-stat-lbl">解鎖徽章</div>
          </div>
          <div>
            <div class="showcase-stat-num">${routesDone} 條</div>
            <div class="showcase-stat-lbl">達成路線</div>
          </div>
          <div>
            <div class="showcase-stat-num">${goshuinCount} 枚</div>
            <div class="showcase-stat-lbl">收集御朱印</div>
          </div>
        </div>

        <div class="showcase-media-grid">
          <div class="showcase-media-box">
            <div class="showcase-media-label">精選御朱印</div>
            ${recPhotoHtml}
            <div class="showcase-caption">${escapeHtml(p.featuredRecordName || "—")}</div>
            <div class="showcase-subcaption">${escapeHtml(p.featuredRecordDate || "")}</div>
          </div>
          <div class="showcase-media-box">
            <div class="showcase-media-label">精選御朱印帳</div>
            ${bookPhotoHtml}
            <div class="showcase-caption">${escapeHtml(p.featuredBookName || "—")}</div>
            <div class="showcase-subcaption">${p.featuredBookCoverUrl ? "點圖放大檢視" : ""}</div>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

// 開啟編輯個人公開巡禮簡介與精選照片的視窗
window.openShowcaseEditModal = async function () {
  if (!currentAuthUser) return;
  const myRecsWithPhoto = records.filter((r) => r.ownerUid === currentAuthUser.uid && Boolean(r.photoUrl));
  const myBooksWithCover = books.filter((b) => b.ownerUid === currentAuthUser.uid && Boolean(b.coverUrl));

  const profSnap = await getDoc(doc(db, "public_profiles", currentAuthUser.uid));
  const prof = profSnap.exists() ? profSnap.data() : {};

  document.getElementById("showcaseBioInput").value = prof.bio || "";

  const recSel = document.getElementById("showcaseRecordSelect");
  recSel.innerHTML = `<option value="">（不指定／自動選第一張）</option>`;
  myRecsWithPhoto.forEach((r) => {
    recSel.add(new Option(`${r.shrineName}（${r.visitDate || ""}）`, r.id));
  });
  recSel.value = prof.featuredRecordId || (myRecsWithPhoto[0]?.id || "");

  const bookSel = document.getElementById("showcaseBookSelect");
  bookSel.innerHTML = `<option value="">（不指定／自動選第一本）</option>`;
  myBooksWithCover.forEach((b) => {
    bookSel.add(new Option(b.name, b.id));
  });
  bookSel.value = prof.featuredBookId || (myBooksWithCover[0]?.id || "");

  updateShowcasePreview();
  document.getElementById("showcaseEditModal").classList.add("open");
};

// 更新精選御朱印與精選御朱印帳的即時預覽
window.updateShowcasePreview = function () {
  const myRecsWithPhoto = records.filter((r) => r.ownerUid === currentAuthUser?.uid && Boolean(r.photoUrl));
  const myBooksWithCover = books.filter((b) => b.ownerUid === currentAuthUser?.uid && Boolean(b.coverUrl));

  const selRecId = document.getElementById("showcaseRecordSelect").value;
  const selBookId = document.getElementById("showcaseBookSelect").value;

  const chosenRec = myRecsWithPhoto.find((r) => r.id === selRecId) || myRecsWithPhoto[0] || null;
  const chosenBook = myBooksWithCover.find((b) => b.id === selBookId) || myBooksWithCover[0] || null;

  document.getElementById("showcaseRecPreviewWrap").innerHTML = chosenRec
    ? `<img src="${escapeHtml(chosenRec.photoUrl)}" class="showcase-photo" alt="${escapeHtml(chosenRec.shrineName)}" /><div class="showcase-caption">${escapeHtml(chosenRec.shrineName)}</div>`
    : `<div class="showcase-photo-empty">尚無含照片的御朱印紀錄</div>`;

  document.getElementById("showcaseBookPreviewWrap").innerHTML = chosenBook
    ? `<img src="${escapeHtml(chosenBook.coverUrl)}" class="showcase-photo" alt="${escapeHtml(chosenBook.name)}" /><div class="showcase-caption">${escapeHtml(chosenBook.name)}</div>`
    : `<div class="showcase-photo-empty">尚無含封面的御朱印帳</div>`;
};

// 儲存個人公開巡禮設定
window.saveMyShowcaseSettings = async function (event) {
  event.preventDefault();
  if (!currentAuthUser) return;
  const btn = document.getElementById("saveShowcaseBtn");
  btn.disabled = true;
  btn.textContent = "儲存中...";

  try {
    const bio = document.getElementById("showcaseBioInput").value.trim();
    const featuredRecordId = document.getElementById("showcaseRecordSelect").value;
    const featuredBookId = document.getElementById("showcaseBookSelect").value;

    await syncMyPublicProfileNow({ bio, featuredRecordId, featuredBookId });
    closeModal("showcaseEditModal");
  } catch (err) {
    alert(`儲存精選分享失敗：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "儲存並公開分享";
  }
};

// 開啟使用說明視窗
window.openGuideModal = function () {
  document.getElementById("guideModal").classList.add("open");
};

// 開啟手機版「更多」功能選單
window.openMoreMenuModal = function () {
  document.getElementById("moreMenuModal").classList.add("open");
};

// 開啟個人資料設定視窗
window.openProfileModal = function () {
  document.getElementById("profileEmailInput").value = currentUserProfile.email || "";
  document.getElementById("profileNameInput").value = currentUserProfile.displayName || "";
  document.getElementById("profileModal").classList.add("open");
};

// 儲存更新後的顯示名稱（同步 Auth、users 文件與公開巡禮資料）
window.saveProfileName = async function () {
  if (!currentAuthUser) return;
  const newName = document.getElementById("profileNameInput").value.trim();
  if (!newName) {
    alert("請輸入顯示名稱");
    return;
  }

  try {
    await updateProfile(currentAuthUser, { displayName: newName });
    await updateDoc(doc(db, "users", currentAuthUser.uid), { displayName: newName });
    currentUserProfile.displayName = newName;
    document.getElementById("webUserName").textContent = newName;
    document.getElementById("moreUserName").textContent = newName;
    await syncMyPublicProfileNow();
    closeModal("profileModal");
  } catch (err) {
    alert(`更新名稱失敗：${err.message}`);
  }
};

// 開啟管理員成員角色管理視窗
window.openAdminUsersModal = function () {
  if (currentUserProfile.role !== "admin") return;
  renderAdminUsersList();
  document.getElementById("adminUsersModal").classList.add("open");
};

// 渲染成員角色清單
function renderAdminUsersList() {
  const wrap = document.getElementById("adminUsersList");
  if (!wrap) return;
  const usersArr = Array.from(allUsersMap.values());
  wrap.innerHTML = usersArr.map((u) => {
    const isSelf = u.uid === currentAuthUser?.uid;
    return `
      <div class="member-row">
        <div>
          <div><strong>${escapeHtml(u.displayName || "未命名")}</strong> ${isSelf ? `<span class="tag">你</span>` : ""}</div>
          <div style="font-size:11px; color:var(--muted);">${escapeHtml(u.email || u.uid)}</div>
        </div>
        <select onchange="changeUserRole('${escapeJs(u.uid)}', this.value)" style="width:auto; padding:6px 8px; font-size:12px;">
          <option value="member" ${u.role !== "admin" ? "selected" : ""}>member</option>
          <option value="admin" ${u.role === "admin" ? "selected" : ""}>admin</option>
        </select>
      </div>
    `;
  }).join("");
}

// 變更成員角色（member / admin）
window.changeUserRole = async function (targetUid, newRole) {
  if (currentUserProfile.role !== "admin") return;
  try {
    await updateDoc(doc(db, "users", targetUid), { role: newRole });
    if (targetUid === currentAuthUser.uid) {
      currentUserProfile.role = newRole;
      applyRoleUI();
    }
  } catch (err) {
    alert(`更新角色失敗：${err.message}`);
  }
};

// ==========================================
// 11. 匯出匯入、帳密/Google 登入、分頁切換與工具函式
// ==========================================

// 匯出目前篩選後的御朱印紀錄為 UTF-8 BOM CSV 檔
window.exportCSV = function () {
  const rows = getFilteredRecords();
  const headers = ["神社/寺廟", "所屬御朱印帳", "記錄成員", "都道府縣", "參拜日期", "御朱印種類", "初穗料", "參拜筆記"];
  const lines = [
    headers.join(","),
    ...rows.map((r) => [
      r.shrineName, r.bookName, r.ownerDisplay, r.prefecture, r.visitDate, r.goshuinType, r.fee ?? 0, r.notes || ""
    ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","))
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `goshuin_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};

// 匯出目前篩選後的御朱印紀錄為 JSON 檔
window.exportJSON = function () {
  const rows = getFilteredRecords();
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `goshuin_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};

// 匯入 JSON 備份檔至目前登入者的 Firestore 紀錄
window.importJSONToCloud = async function (event) {
  const file = event.target.files?.[0];
  if (!file || !currentAuthUser) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data)) throw new Error("格式不正確");

    for (const item of data) {
      if (!item.shrineName) continue;
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await setDoc(doc(db, "goshuin_records", id), {
        shrineName: String(item.shrineName),
        prefecture: PREFECTURES.includes(item.prefecture) ? item.prefecture : "東京都",
        bookId: "",
        visitDate: item.visitDate || new Date().toISOString().slice(0, 10),
        goshuinType: item.goshuinType || "手寫直書",
        fee: Number(item.fee || 0),
        notes: item.notes || "",
        photoUrl: item.photoUrl || "",
        ownerUid: currentAuthUser.uid,
        ownerName: currentUserProfile.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    alert(`已匯入 ${data.length} 筆資料至雲端！`);
  } catch (err) {
    alert(`匯入失敗：${err.message}`);
  } finally {
    event.target.value = "";
  }
};

// 切換登入與註冊表單模式
window.switchAuthMode = function (mode) {
  authMode = mode;
  document.getElementById("tabAuthLogin").classList.toggle("active", mode === "login");
  document.getElementById("tabAuthRegister").classList.toggle("active", mode === "register");
  document.getElementById("registerNameGroup").style.display = mode === "register" ? "block" : "none";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "登入" : "註冊並登入";
  document.getElementById("authErrorMsg").textContent = "";
};

// 處理 Email + 密碼登入或註冊
window.handleEmailAuth = async function (event) {
  event.preventDefault();
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const displayName = document.getElementById("authDisplayName").value.trim();
  const errEl = document.getElementById("authErrorMsg");
  errEl.textContent = "";

  try {
    if (authMode === "login") {
      await signInWithEmailAndPassword(auth, email, password);
    } else {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const finalName = displayName || email.split("@")[0];
      await updateProfile(cred.user, { displayName: finalName });
      await setDoc(doc(db, "users", cred.user.uid), {
        uid: cred.user.uid,
        email,
        displayName: finalName,
        role: "member",
        createdAt: serverTimestamp()
      });
    }
  } catch (err) {
    errEl.textContent = `驗證失敗：${err.message}`;
  }
};

// 處理 Google 彈窗登入
window.handleGoogleLogin = async function () {
  const errEl = document.getElementById("authErrorMsg");
  errEl.textContent = "";
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    errEl.textContent = `Google 登入失敗：${err.message}`;
  }
};

// 登出目前帳號
window.handleLogout = async function () {
  await signOut(auth);
};

// 切換主分頁（地圖、總表、成就徽章、社群巡禮）
window.switchTab = function (tab) {
  document.getElementById("pageMap").classList.toggle("active", tab === "map");
  document.getElementById("pageTable").classList.toggle("active", tab === "table");
  document.getElementById("pageAchievements").classList.toggle("active", tab === "achievements");
  document.getElementById("pageCommunity").classList.toggle("active", tab === "community");

  document.getElementById("tabMap").classList.toggle("active", tab === "map");
  document.getElementById("tabTable").classList.toggle("active", tab === "table");
  document.getElementById("tabAchievements").classList.toggle("active", tab === "achievements");
  document.getElementById("tabCommunity").classList.toggle("active", tab === "community");

  if (tab === "map") {
    mapController.loadGoogleMapsOnce();
    setTimeout(() => {
      if (gMap && window.google?.maps) {
        google.maps.event.trigger(gMap, "resize");
        mapController.renderMapMarkers();
      }
    }, 120);
  } else if (tab === "achievements") {
    renderAchievements();
  } else if (tab === "community") {
    renderCommunityShowcase();
  }
};

// 切換地圖下方顯示「社寺清單」或「巡禮路線」
window.switchMapBottomMode = function (mode) {
  mapBottomMode = mode;
  const isShrines = mode === "shrines";
  document.getElementById("modeShrinesBtn").classList.toggle("active", isShrines);
  document.getElementById("modeRoutesBtn").classList.toggle("active", !isShrines);
  document.getElementById("shrinesPanel").style.display = isShrines ? "block" : "none";
  document.getElementById("routesPanel").style.display = isShrines ? "none" : "block";
  document.getElementById("mapShrineSearch").placeholder = isShrines ? "篩選下方社寺清單..." : "篩選朝聖之旅或路線...";

  if (!isShrines) {
    window.renderRoutesPanel();
  } else {
    window.renderShrineList();
  }
};

// 切換是否在 Google 地圖上顯示指定路線連線
window.toggleRouteOnMap = function (routeId) {
  if (selectedRouteId === routeId) {
    selectedRouteId = null;
  } else {
    selectedRouteId = routeId;
  }
  mapController.renderMapMarkers();
  window.renderRoutesPanel();
  window.renderShrineList();
};

// 關閉指定 Modal 視窗並清理相關裁切狀態
window.closeModal = function (id) {
  if (id === "formModal") {
    window.cancelCropMode("record");
  } else if (id === "booksModal") {
    window.cancelCropMode("book");
    returnToRecordModalAfterBookSave = false;
  }
  document.getElementById(id).classList.remove("open");
};

// 跳脫 HTML 特殊字元，避免 XSS
function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// 跳脫插入於 inline JS 字串中的反斜線與單引號
function escapeJs(str) {
  return String(str ?? "").replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

// 啟動頁面初始化
initStaticUI();
