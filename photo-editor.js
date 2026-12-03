// 照片編輯器模組：御朱印照片（record）與御朱印帳封面（book）的載入、預覽、旋轉、水平翻轉、亮度對比與存檔輸出。
// 畫圖運算在 photo-render.js，裁切畫面（矩形裁切、四角校正、放大鏡）在 photo-crop-ui.js。
//
// 【保留原圖的做法】
//   雲端會存兩張圖：
//     1. 原圖（未經任何編輯）：檔名 xxx_original.jpg
//     2. 編輯後的圖：檔名 xxx.jpg（總表、詳情、廣場顯示的都是這張）
//   紀錄裡另外存「編輯參數」（角度、翻轉、亮度、對比、裁切範圍）。
//   再次編輯時載入原圖、套回上次的參數，所以裁掉的部分隨時可以拉回來，畫質也不會越存越差。
//   沒有原圖的舊照片：第一次編輯並存檔時，會把目前的雲端照片原封不動保存成原圖。

import { drawEditedCanvas, canvasToJpeg, sanitizeEdit, getEditParams, transformCrop, transformQuad } from "./photo-render.js";
import { createPhotoCropUi } from "./photo-crop-ui.js";

const PREVIEW_MAX_SIDE = 720;    // 預覽畫布最長邊（像素）：夠清楚，拖滑桿也不會卡
const ORIGINAL_MAX_SIDE = 2000;  // 新選的照片存成原圖時的最長邊（手機原檔常有 4000px 以上，太佔空間）
const ORIGINAL_QUALITY = 0.9;
const PREVIEW_MAX_HEIGHT = 260;  // 一般預覽的顯示高度上限（CSS 像素）
const CROP_MAX_HEIGHT = 360;     // 裁切模式時畫面放大一點，比較好拖

// 一個編輯器（record 或 book）的狀態
function createEmptyState() {
  return {
    src: "",            // 編輯的來源圖（有原圖時就是原圖網址；新選檔案時是 data URL）
    angle: 0,           // 內部旋轉角度（0 / 90 / 180 / 270）
    flipX: false,
    brightness: 100,
    contrast: 100,
    crop: null,         // 已確定的矩形裁切範圍；null 代表不裁切
    quad: null,         // 已確定的四角校正範圍（四個點）；null 代表不校正
    dirty: false,       // 有沒有改過（沒改過就不重新上傳）
    removed: false,
    hasOriginal: false, // 雲端是否已有原圖（有的話存檔時不必再傳原圖）
    isNewFile: false,   // 是否為剛從手機／電腦選的新檔案
    imgEl: null,        // 已載入、可畫到畫布上的圖片
    rawDataUrl: "",     // 來源圖的原始檔案內容（舊照片保存為原圖時直接用，不重新壓縮）
    loadPromise: null,
    loadToken: 0,
    loadFailed: false,
    cropMode: false,
    cropDraft: null,    // 裁切模式中正在調整、尚未按「完成」的範圍
    cropRatio: "free",
    cropShape: "rect",  // 裁切模式中選的方式：rect 矩形、quad 四角校正
    quadDraft: null,    // 四角校正模式中正在調整的四個點
    warpCache: null     // 四角校正的預覽結果（拖亮度滑桿時不必重算）
  };
}

export function createPhotoEditorModule() {
  const photoEditStates = {
    record: createEmptyState(),
    book: createEmptyState()
  };

  // 取得指定照片編輯器（record 或 book）的畫面元素；兩邊的 id 只差在前綴
  function getPhotoEditorEls(kind) {
    const p = kind === "book" ? "book" : "record";
    return {
      box: document.getElementById(`${p}PhotoEditor`),
      stage: document.getElementById(`${p}PhotoStage`),
      img: document.getElementById(kind === "book" ? "bookCoverPreview" : "photoPreview"),
      canvasWrap: document.getElementById(`${p}CanvasWrap`),
      canvas: document.getElementById(`${p}PreviewCanvas`),
      cropBox: document.getElementById(`${p}CropBox`),
      quadOverlay: document.getElementById(`${p}QuadOverlay`),
      quadDim: document.getElementById(`${p}QuadDim`),
      quadLine: document.getElementById(`${p}QuadLine`),
      quadHandles: document.querySelectorAll(`#${p}CanvasWrap .quad-handle`),
      cropHint: document.getElementById(`${p}CropHint`),
      ratioRow: document.getElementById(`${p}CropRatioRow`),
      mainToolbar: document.getElementById(`${p}MainToolbar`),
      cropPanel: document.getElementById(`${p}CropPanel`),
      sliders: document.getElementById(`${p}Sliders`),
      brightRange: document.getElementById(`${p}BrightRange`),
      contrastRange: document.getElementById(`${p}ContrastRange`),
      brightVal: document.getElementById(`${p}BrightVal`),
      contrastVal: document.getElementById(`${p}ContrastVal`)
    };
  }

  const crop = createPhotoCropUi({ photoEditStates, getEls: getPhotoEditorEls, renderPreview: (kind) => renderPreview(kind) });

  // ===== 讀取圖片 =====

  // 將 Blob 轉換為 Data URL（雲端圖片轉成同源資料，畫布才能匯出）
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") resolve(reader.result);
        else reject(new Error("無法讀取圖片資料"));
      };
      reader.onerror = () => reject(new Error("讀取圖片檔案失敗"));
      reader.readAsDataURL(blob);
    });
  }

  // 雲端圖片先用 CORS 抓下來轉成 Data URL；失敗就回傳原網址（通常代表 Storage CORS 沒設定）
  async function resolveSafeImageSrc(src) {
    if (!src) return "";
    if (src.startsWith("data:") || src.startsWith("blob:")) return src;
    try {
      const resp = await fetch(src, { mode: "cors", cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await blobToDataUrl(await resp.blob());
    } catch (err) {
      console.warn("雲端圖片轉 Blob 失敗（可能尚未設定 Storage CORS）：", err?.message || err);
      return src;
    }
  }

  // 載入一張可以畫到畫布上的圖片
  function loadHtmlImageForCanvas(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const isRemote = typeof src === "string" && !src.startsWith("data:") && !src.startsWith("blob:");
      if (isRemote) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => {
        reject(new Error(
          isRemote
            ? "雲端圖片尚未開放跨來源（CORS）讀取，目前無法編輯雲端照片；可重新上傳本機照片或至 Storage 設定 CORS。"
            : "圖片格式無效或無法讀取"
        ));
      };
      img.src = src;
    });
  }

  // 背景載入來源圖；載入完成後改用畫布預覽（才能顯示裁切結果）
  function loadSourceImage(kind) {
    const st = photoEditStates[kind];
    const token = ++st.loadToken; // 換照片時，舊的載入結果直接丟掉
    st.imgEl = null;
    st.rawDataUrl = "";
    st.loadFailed = false;

    st.loadPromise = (async () => {
      try {
        const safeSrc = await resolveSafeImageSrc(st.src);
        const img = await loadHtmlImageForCanvas(safeSrc);
        if (token !== st.loadToken) return;
        st.imgEl = img;
        st.rawDataUrl = safeSrc.startsWith("data:") ? safeSrc : "";
      } catch (err) {
        if (token !== st.loadToken) return;
        st.loadFailed = true;
        console.warn("照片載入失敗：", err?.message || err);
      }
      renderPreview(kind);
    })();
    return st.loadPromise;
  }

  // ===== 預覽畫面 =====

  // 更新亮度／對比滑桿旁的數字
  function updateSliderLabels(kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    els.brightVal.textContent = `${st.brightness}%`;
    els.contrastVal.textContent = `${st.contrast}%`;
  }

  // 重新畫預覽：圖片已載入就用畫布（含裁切）；還在載入或載入失敗時，用 <img> 加 CSS 效果暫代
  function renderPreview(kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    updateSliderLabels(kind);

    if (!st.src || st.removed) {
      els.canvasWrap.style.display = "none";
      els.img.style.display = "none";
      return;
    }

    const filter = `brightness(${st.brightness}%) contrast(${st.contrast}%)`;

    if (!st.imgEl) {
      els.canvasWrap.style.display = "none";
      els.img.style.display = "block";
      els.img.style.transform = `scaleX(${st.flipX ? -1 : 1}) rotate(${st.angle}deg)`;
      els.img.style.filter = filter;
      return;
    }

    els.img.style.display = "none";
    els.canvasWrap.style.display = "inline-block";

    if (!st.cropMode && st.quad) {
      // 四角校正的運算比較重，結果先存起來；只拖亮度對比滑桿時直接沿用
      const key = JSON.stringify([st.angle, st.flipX, st.quad]);
      if (!st.warpCache || st.warpCache.key !== key || st.warpCache.img !== st.imgEl) {
        const warped = drawEditedCanvas(st.imgEl, st, { maxSide: PREVIEW_MAX_SIDE, applyCrop: true, applyFilter: false });
        st.warpCache = { key, img: st.imgEl, canvas: warped };
      }
      const cached = st.warpCache.canvas;
      els.canvas.width = cached.width;
      els.canvas.height = cached.height;
      els.canvas.getContext("2d").drawImage(cached, 0, 0);
    } else {
      drawEditedCanvas(
        st.imgEl,
        st,
        { maxSide: PREVIEW_MAX_SIDE, applyCrop: !st.cropMode, applyFilter: false },
        els.canvas
      );
    }
    els.canvas.style.filter = filter;

    // 裁切模式時畫框四周留空間，四個角的拖曳點才不會被切掉
    els.stage.classList.toggle("cropping", st.cropMode);
    els.canvasWrap.classList.toggle("quad-mode", st.cropMode && st.cropShape === "quad");

    // 依畫框大小決定顯示尺寸（畫框還沒顯示出來時寬度是 0，等下一個畫面再算一次）
    const stagePad = st.cropMode ? 28 : 0;
    const availW = Math.max(0, els.stage.clientWidth - stagePad);
    if (!availW) {
      requestAnimationFrame(() => {
        if (els.stage.clientWidth) renderPreview(kind);
      });
    }
    const maxH = st.cropMode ? CROP_MAX_HEIGHT : PREVIEW_MAX_HEIGHT;
    const fit = Math.min((availW || 300) / els.canvas.width, maxH / els.canvas.height);
    els.canvas.style.width = `${Math.round(els.canvas.width * fit)}px`;
    els.canvas.style.height = `${Math.round(els.canvas.height * fit)}px`;

    const showRect = st.cropMode && st.cropShape === "rect";
    const showQuad = st.cropMode && st.cropShape === "quad";
    els.cropBox.style.display = showRect ? "block" : "none";
    els.quadOverlay.style.display = showQuad ? "block" : "none";
    els.quadHandles.forEach((hd) => { hd.style.display = showQuad ? "block" : "none"; });
    if (showRect) crop.positionCropBox(kind);
    if (showQuad) crop.positionQuad(kind);
  }

  // ===== 給其他模組使用的函式 =====

  // 初始化照片編輯器
  //   imageSrc：要編輯的圖（有原圖就傳原圖網址）
  //   options.hasOriginal：雲端已有原圖
  //   options.edit：上次存下的編輯參數（只有在 imageSrc 是原圖時才傳）
  //   options.isNewFile：剛選的新檔案（視為已修改，存檔時一定會上傳）
  function initPhotoEditor(kind, imageSrc = "", options = {}) {
    const st = photoEditStates[kind];
    const edit = sanitizeEdit(options.edit);
    st.src = imageSrc || "";
    st.angle = edit.angle;
    st.flipX = edit.flipX;
    st.brightness = edit.brightness;
    st.contrast = edit.contrast;
    st.crop = edit.crop;
    st.quad = edit.quad;
    st.cropShape = "rect";
    st.quadDraft = null;
    st.warpCache = null;
    st.hasOriginal = Boolean(options.hasOriginal);
    st.isNewFile = Boolean(options.isNewFile);
    st.dirty = st.isNewFile;
    st.removed = false;
    st.cropMode = false;
    st.cropDraft = null;
    st.cropRatio = "free";
    st.imgEl = null;
    st.loadToken += 1;

    const els = getPhotoEditorEls(kind);
    els.brightRange.value = st.brightness;
    els.contrastRange.value = st.contrast;
    crop.setCropUi(kind, false);

    // 預覽用的 <img> 不加 crossOrigin，避免 CORS 沒設定時連預覽都看不到
    els.img.removeAttribute("crossOrigin");
    if (st.src) {
      els.img.src = st.src;
      els.box.classList.add("open");
      renderPreview(kind);
      loadSourceImage(kind);
    } else {
      els.img.src = "";
      els.img.style.transform = "";
      els.img.style.filter = "";
      els.box.classList.remove("open");
      renderPreview(kind);
    }
  }

  // 存檔用：輸出編輯後的圖，並在需要時一併輸出原圖
  //   回傳 { editedDataUrl, originalDataUrl（不需上傳時為 null）, edit（編輯參數） }
  async function exportEditedPhoto(kind, { maxSide = 950, quality = 0.78 } = {}) {
    const st = photoEditStates[kind];
    if (!st.src || st.removed) return null;

    // 還在裁切模式就按了儲存：以目前的裁切框為準
    // （四個角交叉、拉不正時，沿用進入裁切前的設定）
    if (st.cropMode) {
      crop.commitCropDraft(kind);
      crop.exitCropMode(kind);
    }

    if (!st.imgEl) {
      if (!st.loadPromise || st.loadFailed) await loadSourceImage(kind);
      else await st.loadPromise;
    }
    if (!st.imgEl) {
      throw new Error("照片無法讀取，請重新選擇照片；若是雲端照片，請確認 Storage 已設定 CORS。");
    }

    const edited = drawEditedCanvas(st.imgEl, st, { maxSide, applyCrop: true, applyFilter: true });
    const editedDataUrl = canvasToJpeg(edited, quality);

    let originalDataUrl = null;
    if (!st.hasOriginal) {
      if (st.isNewFile || !st.rawDataUrl) {
        // 新選的照片：只縮小尺寸，不做任何編輯
        const plain = { angle: 0, flipX: false, brightness: 100, contrast: 100, crop: null, quad: null };
        const orig = drawEditedCanvas(st.imgEl, plain, { maxSide: ORIGINAL_MAX_SIDE, applyCrop: false, applyFilter: false });
        originalDataUrl = canvasToJpeg(orig, ORIGINAL_QUALITY);
      } else {
        // 沒有原圖的舊雲端照片：原檔直接保存，不再壓縮一次
        originalDataUrl = st.rawDataUrl;
      }
    }

    return { editedDataUrl, originalDataUrl, edit: getEditParams(st) };
  }

  // ===== HTML 按鈕會呼叫的 window 函式（裁切相關的在 photo-crop-ui.js）=====

  // 旋轉、翻轉（以「看到的畫面」為準；已翻轉時，內部角度要反方向轉，畫面才會是順時針）
  window.adjustPhoto = function (kind, action) {
    const st = photoEditStates[kind];
    if (!st.src || st.removed || st.cropMode) return;

    if (action === "rotateLeft" || action === "rotateRight") {
      const clockwise = action === "rotateRight";
      const step = clockwise !== st.flipX ? 90 : -90;
      st.angle = (st.angle + step + 360) % 360;
    } else if (action === "flipX") {
      st.flipX = !st.flipX;
    } else {
      return;
    }
    st.crop = transformCrop(st.crop, action);
    st.quad = transformQuad(st.quad, action);
    st.dirty = true;
    renderPreview(kind);
  };

  // 拖動亮度／對比滑桿
  window.onPhotoSliderChange = function (kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    st.brightness = Number(els.brightRange.value) || 100;
    st.contrast = Number(els.contrastRange.value) || 100;
    st.dirty = true;
    renderPreview(kind);
  };

  // 重設調整：旋轉、翻轉、亮度、對比、裁切全部回到原圖的樣子
  window.resetPhotoAdjust = function (kind) {
    const st = photoEditStates[kind];
    if (!st.src) return;
    const changed = st.angle !== 0 || st.flipX || st.brightness !== 100 || st.contrast !== 100 || st.crop || st.quad;
    st.angle = 0;
    st.flipX = false;
    st.brightness = 100;
    st.contrast = 100;
    st.crop = null;
    st.quad = null;
    st.removed = false;
    // 原本有編輯過的照片，重設後要重新存成「沒編輯」的版本
    if (changed) st.dirty = true;

    const els = getPhotoEditorEls(kind);
    els.brightRange.value = 100;
    els.contrastRange.value = 100;
    if (st.cropMode) crop.exitCropMode(kind);
    else renderPreview(kind);
  };

  // 移除照片：儲存時會清掉照片網址、原圖網址與編輯參數
  window.removePhoto = function (kind) {
    const st = photoEditStates[kind];
    st.removed = true;
    st.dirty = true;
    st.cropMode = false;
    st.cropDraft = null;
    st.quadDraft = null;
    st.loadToken += 1;
    st.imgEl = null;
    crop.setCropUi(kind, false);

    const els = getPhotoEditorEls(kind);
    els.img.removeAttribute("crossOrigin");
    els.img.src = "";
    renderPreview(kind);
    els.box.classList.remove("open");
    document.getElementById(kind === "record" ? "photoInput" : "bookCoverInput").value = "";
  };

  // 從 <input type="file"> 選了照片：讀成 data URL 後載入編輯器（新選的照片會被當成新的原圖，存檔時一定會上傳）
  function loadPhotoFile(kind, event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => initPhotoEditor(kind, reader.result, { isNewFile: true });
    reader.readAsDataURL(file);
  }

  return {
    photoEditStates,
    initPhotoEditor,
    exportEditedPhoto,
    loadPhotoFile
  };
}
