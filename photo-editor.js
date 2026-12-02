// 照片編輯器模組：御朱印照片（record）與御朱印帳封面（book）的裁切、旋轉、水平翻轉、亮度對比調整
//
// 【保留原圖的做法】
//   雲端會存兩張圖：
//     1. 原圖（未經任何編輯）：檔名 xxx_original.jpg
//     2. 編輯後的圖：檔名 xxx.jpg（總表、詳情、廣場顯示的都是這張）
//   紀錄裡另外存「編輯參數」（角度、翻轉、亮度、對比、裁切範圍）。
//   再次編輯時載入原圖、套回上次的參數，所以裁掉的部分隨時可以拉回來，畫質也不會越存越差。
//   沒有原圖的舊照片：第一次編輯並存檔時，會把目前的雲端照片原封不動保存成原圖。
//
// 【裁切範圍的記法】
//   以「旋轉／翻轉之後看到的畫面」為準，用 0～1 的比例記錄 { x, y, w, h }，和圖片實際像素無關。
//   之後再旋轉或翻轉時，裁切框會跟著一起轉，不會跑掉。

const PREVIEW_MAX_SIDE = 720;    // 預覽畫布最長邊（像素）：夠清楚，拖滑桿也不會卡
const ORIGINAL_MAX_SIDE = 2000;  // 新選的照片存成原圖時的最長邊（手機原檔常有 4000px 以上，太佔空間）
const ORIGINAL_QUALITY = 0.9;
const MIN_CROP = 0.05;           // 裁切框最小只能縮到圖片的 5%
const PREVIEW_MAX_HEIGHT = 260;  // 一般預覽的顯示高度上限（CSS 像素）
const CROP_MAX_HEIGHT = 360;     // 裁切模式時畫面放大一點，比較好拖

// 裁切比例：數值是「寬 ÷ 高」，free 為自由裁切
const CROP_RATIOS = {
  free: null,
  "2:3": 2 / 3,
  "3:4": 3 / 4,
  "1:1": 1
};

const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };

function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

function createEmptyState() {
  return {
    src: "",            // 編輯的來源圖（有原圖時就是原圖網址；新選檔案時是 data URL）
    angle: 0,           // 內部旋轉角度（0 / 90 / 180 / 270）
    flipX: false,
    brightness: 100,
    contrast: 100,
    crop: null,         // 已確定的裁切範圍；null 代表不裁切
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
    cropRatio: "free"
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
      mainToolbar: document.getElementById(`${p}MainToolbar`),
      cropPanel: document.getElementById(`${p}CropPanel`),
      sliders: document.getElementById(`${p}Sliders`),
      brightRange: document.getElementById(`${p}BrightRange`),
      contrastRange: document.getElementById(`${p}ContrastRange`),
      brightVal: document.getElementById(`${p}BrightVal`),
      contrastVal: document.getElementById(`${p}ContrastVal`)
    };
  }

  // ------------------------------------------------------------
  // 讀取圖片
  // ------------------------------------------------------------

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

  // ------------------------------------------------------------
  // 畫圖（預覽與存檔共用同一套畫法，確保看到的就是存下來的）
  // ------------------------------------------------------------

  // 旋轉後畫面的寬高（只會轉 90 的倍數）
  function getRotatedSize(img, angle) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const swap = Math.round((((angle % 360) + 360) % 360) / 90) % 2 === 1;
    return { iw, ih, rw: swap ? ih : iw, rh: swap ? iw : ih };
  }

  // 依編輯參數把圖片畫到畫布上
  //   applyCrop：是否套用裁切（裁切模式時要顯示整張，才看得到可以拉回的範圍）
  //   applyFilter：是否把亮度對比畫進去（預覽改用 CSS 濾鏡，比較快，各瀏覽器也都支援）
  function drawEditedCanvas(img, params, { maxSide, applyCrop, applyFilter }, targetCanvas = null) {
    const { iw, ih, rw, rh } = getRotatedSize(img, params.angle);
    const c = applyCrop && params.crop ? params.crop : FULL_CROP;
    const cw = c.w * rw;
    const ch = c.h * rh;
    const scale = Math.min(1, maxSide / Math.max(cw, ch));

    const canvas = targetCanvas || document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cw * scale));
    canvas.height = Math.max(1, Math.round(ch * scale));

    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    if (applyFilter) {
      ctx.filter = `brightness(${params.brightness}%) contrast(${params.contrast}%)`;
    }
    // 由下往上讀：先旋轉圖片 → 再水平翻轉（翻轉永遠是「看到的畫面」左右對調）→ 移到裁切位置 → 縮放
    ctx.scale(scale, scale);
    ctx.translate(-c.x * rw, -c.y * rh);
    ctx.translate(rw / 2, rh / 2);
    if (params.flipX) ctx.scale(-1, 1);
    ctx.rotate((params.angle * Math.PI) / 180);
    ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
    ctx.restore();
    return canvas;
  }

  function canvasToJpeg(canvas, quality) {
    try {
      return canvas.toDataURL("image/jpeg", quality);
    } catch {
      throw new Error("畫布匯出遭跨來源限制封鎖，請重新選擇本機圖片或設定 Storage CORS");
    }
  }

  // ------------------------------------------------------------
  // 預覽畫面
  // ------------------------------------------------------------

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

    drawEditedCanvas(
      st.imgEl,
      st,
      { maxSide: PREVIEW_MAX_SIDE, applyCrop: !st.cropMode, applyFilter: false },
      els.canvas
    );
    els.canvas.style.filter = filter;

    // 依畫框大小決定顯示尺寸（畫框還沒顯示出來時寬度是 0，等下一個畫面再算一次）
    const availW = els.stage.clientWidth;
    if (!availW) {
      requestAnimationFrame(() => {
        if (els.stage.clientWidth) renderPreview(kind);
      });
    }
    const maxH = st.cropMode ? CROP_MAX_HEIGHT : PREVIEW_MAX_HEIGHT;
    const fit = Math.min((availW || 300) / els.canvas.width, maxH / els.canvas.height);
    els.canvas.style.width = `${Math.round(els.canvas.width * fit)}px`;
    els.canvas.style.height = `${Math.round(els.canvas.height * fit)}px`;

    els.cropBox.style.display = st.cropMode ? "block" : "none";
    if (st.cropMode) positionCropBox(kind);
  }

  // ------------------------------------------------------------
  // 裁切
  // ------------------------------------------------------------

  function positionCropBox(kind) {
    const d = photoEditStates[kind].cropDraft || FULL_CROP;
    const box = getPhotoEditorEls(kind).cropBox;
    box.style.left = `${d.x * 100}%`;
    box.style.top = `${d.y * 100}%`;
    box.style.width = `${d.w * 100}%`;
    box.style.height = `${d.h * 100}%`;
  }

  // 目前比例換算成「比例座標下的 寬 ÷ 高」（圖片不是正方形，所以要乘上長寬比）
  function getRatioK(kind) {
    const st = photoEditStates[kind];
    const ratio = CROP_RATIOS[st.cropRatio];
    if (!ratio || !st.imgEl) return null;
    const { rw, rh } = getRotatedSize(st.imgEl, st.angle);
    return (ratio * rh) / rw;
  }

  // 依比例產生最大的裁切框，中心盡量維持在原本裁切框的中心
  function fitDraftToRatio(kind) {
    const st = photoEditStates[kind];
    const k = getRatioK(kind);
    if (!k) return;
    let w = k;
    let h = 1;
    if (w > 1) {
      w = 1;
      h = 1 / k;
    }
    const d = st.cropDraft || FULL_CROP;
    const cx = d.x + d.w / 2;
    const cy = d.y + d.h / 2;
    st.cropDraft = {
      x: clamp(cx - w / 2, 0, 1 - w),
      y: clamp(cy - h / 2, 0, 1 - h),
      w,
      h
    };
  }

  function updateRatioButtons(kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    els.cropPanel.querySelectorAll("[data-ratio]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.ratio === st.cropRatio);
    });
  }

  // 切換「裁切模式」的畫面：裁切時隱藏一般工具列與滑桿，只顯示裁切面板
  function setCropUi(kind, on) {
    const els = getPhotoEditorEls(kind);
    els.mainToolbar.style.display = on ? "none" : "flex";
    els.sliders.style.display = on ? "none" : "grid";
    els.cropPanel.style.display = on ? "block" : "none";
    els.cropBox.style.display = on ? "block" : "none";
  }

  function exitCropMode(kind) {
    const st = photoEditStates[kind];
    st.cropMode = false;
    st.cropDraft = null;
    setCropUi(kind, false);
    renderPreview(kind);
  }

  // 把裁切模式中的範圍確定下來（幾乎等於整張時視為不裁切）
  function commitCropDraft(kind) {
    const st = photoEditStates[kind];
    const d = st.cropDraft;
    if (!d) return;
    const isFull = d.x < 0.002 && d.y < 0.002 && d.w > 0.996 && d.h > 0.996;
    const next = isFull ? null : d;
    if (JSON.stringify(next) !== JSON.stringify(st.crop)) st.dirty = true;
    st.crop = next;
  }

  // 裁切框的拖曳：拖框內移動、拖四個角縮放（滑鼠與手指都適用）
  let drag = null;

  function bindCropEvents(kind) {
    const els = getPhotoEditorEls(kind);
    if (els.cropBox.dataset.bound) return;
    els.cropBox.dataset.bound = "1";

    els.cropBox.addEventListener("pointerdown", (e) => {
      const st = photoEditStates[kind];
      if (!st.cropMode || !st.cropDraft) return;
      e.preventDefault();
      e.stopPropagation();
      drag = {
        kind,
        handle: e.target.dataset.handle || "move",
        rect: els.canvasWrap.getBoundingClientRect(),
        startX: e.clientX,
        startY: e.clientY,
        start: { ...st.cropDraft }
      };
      try { els.cropBox.setPointerCapture(e.pointerId); } catch { /* 舊瀏覽器沒有也沒關係 */ }
    });

    els.cropBox.addEventListener("pointermove", (e) => {
      if (!drag || drag.kind !== kind) return;
      e.preventDefault();
      updateDrag(e);
    });

    const endDrag = () => { drag = null; };
    els.cropBox.addEventListener("pointerup", endDrag);
    els.cropBox.addEventListener("pointercancel", endDrag);
  }

  function updateDrag(e) {
    const st = photoEditStates[drag.kind];
    const dx = (e.clientX - drag.startX) / (drag.rect.width || 1);
    const dy = (e.clientY - drag.startY) / (drag.rect.height || 1);
    const s = drag.start;

    if (drag.handle === "move") {
      st.cropDraft = {
        x: clamp(s.x + dx, 0, 1 - s.w),
        y: clamp(s.y + dy, 0, 1 - s.h),
        w: s.w,
        h: s.h
      };
    } else {
      // 拖某個角時，對角固定不動
      const east = drag.handle.includes("e");
      const south = drag.handle.includes("s");
      const ax = east ? s.x : s.x + s.w;
      const ay = south ? s.y : s.y + s.h;
      const px = clamp((east ? s.x + s.w : s.x) + dx, 0, 1);
      const py = clamp((south ? s.y + s.h : s.y) + dy, 0, 1);
      const maxW = east ? 1 - ax : ax;
      const maxH = south ? 1 - ay : ay;
      let w = clamp(east ? px - ax : ax - px, MIN_CROP, maxW);
      let h = clamp(south ? py - ay : ay - py, MIN_CROP, maxH);

      const k = getRatioK(drag.kind);
      if (k) {
        // 固定比例：以拖得比較多的那一邊為準，再換算另一邊，超出圖片就整體縮小
        if (w / k > h) h = w / k;
        else w = h * k;
        if (w > maxW) { w = maxW; h = w / k; }
        if (h > maxH) { h = maxH; w = h * k; }
      }

      st.cropDraft = {
        x: east ? ax : ax - w,
        y: south ? ay : ay - h,
        w,
        h
      };
    }
    positionCropBox(drag.kind);
  }

  // 旋轉／翻轉時，裁切範圍跟著畫面一起轉
  function transformCrop(c, action) {
    if (!c) return c;
    if (action === "rotateRight") return { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w };
    if (action === "rotateLeft") return { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w };
    if (action === "flipX") return { x: 1 - c.x - c.w, y: c.y, w: c.w, h: c.h };
    return c;
  }

  // 讀入存在紀錄裡的編輯參數（格式不對的值一律改回預設）
  function sanitizeEdit(edit) {
    const e = edit && typeof edit === "object" ? edit : {};
    const angle = [0, 90, 180, 270].includes(Number(e.angle)) ? Number(e.angle) : 0;
    const num = (v) => (Number.isFinite(Number(v)) ? clamp(Number(v), 50, 200) : 100);
    let crop = null;
    if (e.crop && typeof e.crop === "object") {
      const { x, y, w, h } = e.crop;
      if ([x, y, w, h].every((v) => Number.isFinite(v)) && w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= 1.0001 && y + h <= 1.0001) {
        crop = { x, y, w, h };
      }
    }
    return { angle, flipX: Boolean(e.flipX), brightness: num(e.brightness), contrast: num(e.contrast), crop };
  }

  function getEditParams(st) {
    const r = (v) => Math.round(v * 10000) / 10000;
    return {
      angle: st.angle,
      flipX: st.flipX,
      brightness: st.brightness,
      contrast: st.contrast,
      crop: st.crop ? { x: r(st.crop.x), y: r(st.crop.y), w: r(st.crop.w), h: r(st.crop.h) } : null
    };
  }

  // ------------------------------------------------------------
  // 給其他模組使用的函式
  // ------------------------------------------------------------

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
    setCropUi(kind, false);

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
    if (st.cropMode) {
      commitCropDraft(kind);
      exitCropMode(kind);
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
        const plain = { angle: 0, flipX: false, brightness: 100, contrast: 100, crop: null };
        const orig = drawEditedCanvas(st.imgEl, plain, { maxSide: ORIGINAL_MAX_SIDE, applyCrop: false, applyFilter: false });
        originalDataUrl = canvasToJpeg(orig, ORIGINAL_QUALITY);
      } else {
        // 沒有原圖的舊雲端照片：原檔直接保存，不再壓縮一次
        originalDataUrl = st.rawDataUrl;
      }
    }

    return { editedDataUrl, originalDataUrl, edit: getEditParams(st) };
  }

  // ------------------------------------------------------------
  // HTML 按鈕會呼叫的 window 函式
  // ------------------------------------------------------------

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
    const changed = st.angle !== 0 || st.flipX || st.brightness !== 100 || st.contrast !== 100 || st.crop;
    st.angle = 0;
    st.flipX = false;
    st.brightness = 100;
    st.contrast = 100;
    st.crop = null;
    st.removed = false;
    // 原本有編輯過的照片，重設後要重新存成「沒編輯」的版本
    if (changed) st.dirty = true;

    const els = getPhotoEditorEls(kind);
    els.brightRange.value = 100;
    els.contrastRange.value = 100;
    if (st.cropMode) exitCropMode(kind);
    else renderPreview(kind);
  };

  // 移除照片：儲存時會清掉照片網址、原圖網址與編輯參數
  window.removePhoto = function (kind) {
    const st = photoEditStates[kind];
    st.removed = true;
    st.dirty = true;
    st.cropMode = false;
    st.cropDraft = null;
    st.loadToken += 1;
    st.imgEl = null;
    setCropUi(kind, false);

    const els = getPhotoEditorEls(kind);
    els.img.removeAttribute("crossOrigin");
    els.img.src = "";
    renderPreview(kind);
    els.box.classList.remove("open");
    document.getElementById(kind === "record" ? "photoInput" : "bookCoverInput").value = "";
  };

  // 進入裁切模式
  window.startPhotoCrop = function (kind) {
    const st = photoEditStates[kind];
    if (!st.src || st.removed) return;
    if (!st.imgEl) {
      alert(st.loadFailed
        ? "這張照片無法讀取，暫時不能裁切。若是雲端照片，請確認 Storage 已設定 CORS；也可以重新選擇照片。"
        : "照片還在載入中，請稍等一下再按裁切。");
      return;
    }
    bindCropEvents(kind);
    st.cropMode = true;
    st.cropDraft = st.crop ? { ...st.crop } : { ...FULL_CROP };
    st.cropRatio = "free";
    updateRatioButtons(kind);
    setCropUi(kind, true);
    renderPreview(kind);
  };

  // 選擇裁切比例
  window.setPhotoCropRatio = function (kind, ratioKey) {
    const st = photoEditStates[kind];
    if (!st.cropMode || !(ratioKey in CROP_RATIOS)) return;
    st.cropRatio = ratioKey;
    fitDraftToRatio(kind);
    updateRatioButtons(kind);
    positionCropBox(kind);
  };

  // 裁切框拉回整張
  window.resetPhotoCropDraft = function (kind) {
    const st = photoEditStates[kind];
    if (!st.cropMode) return;
    st.cropDraft = { ...FULL_CROP };
    st.cropRatio = "free";
    updateRatioButtons(kind);
    positionCropBox(kind);
  };

  // 完成裁切
  window.finishPhotoCrop = function (kind) {
    if (!photoEditStates[kind].cropMode) return;
    commitCropDraft(kind);
    exitCropMode(kind);
  };

  // 取消裁切（維持進入裁切前的範圍）
  window.cancelPhotoCrop = function (kind) {
    if (!photoEditStates[kind].cropMode) return;
    exitCropMode(kind);
  };

  return {
    photoEditStates,
    initPhotoEditor,
    exportEditedPhoto
  };
}
