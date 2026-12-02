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
//   以「旋轉／翻轉之後看到的畫面」為準，用 0～1 的比例記錄，和圖片實際像素無關：
//     矩形裁切 crop：{ x, y, w, h }
//     四角校正 quad：[左上, 右上, 右下, 左下] 四個點 { x, y }。存檔時把這個四邊形拉正成矩形，
//                   用來修正拍歪（梯形、斜放）的御朱印。crop 與 quad 同時只會有一個。
//   之後再旋轉或翻轉時，裁切框／四個角會跟著一起轉，不會跑掉。

const PREVIEW_MAX_SIDE = 720;    // 預覽畫布最長邊（像素）：夠清楚，拖滑桿也不會卡
const ORIGINAL_MAX_SIDE = 2000;  // 新選的照片存成原圖時的最長邊（手機原檔常有 4000px 以上，太佔空間）
const ORIGINAL_QUALITY = 0.9;
const MIN_CROP = 0.05;           // 裁切框最小只能縮到圖片的 5%
const LOUPE_SIZE = 120;          // 放大鏡直徑（CSS 像素）
const LOUPE_ZOOM = 3;            // 放大鏡倍率（相對於畫面上看到的大小）
const LOUPE_GAP = 60;            // 放大鏡與手指的距離，避免被手指擋住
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
const FULL_QUAD = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
// 第一次進入四角校正時，四個點先往內縮一點，手指才按得到
const DEFAULT_QUAD = [{ x: 0.08, y: 0.08 }, { x: 0.92, y: 0.08 }, { x: 0.92, y: 0.92 }, { x: 0.08, y: 0.92 }];
const cloneQuad = (q) => q.map((pt) => ({ x: pt.x, y: pt.y }));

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
    if (applyCrop && params.quad) {
      return drawWarpedCanvas(img, params, { maxSide, applyFilter }, targetCanvas);
    }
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

  // 四角校正：把四邊形範圍拉正成矩形
  //   1. 先畫出旋轉／翻轉（與亮度對比）後的整張圖
  //   2. 輸出圖的每個像素，用「透視轉換」算出它在原圖四邊形裡的位置，取附近四個像素做平均（雙線性內插）
  function drawWarpedCanvas(img, params, { maxSide, applyFilter }, targetCanvas = null) {
    const { rw, rh } = getRotatedSize(img, params.angle);
    const q = params.quad.map((pt) => ({ x: pt.x * rw, y: pt.y * rh }));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    // 輸出尺寸：上下邊平均當寬、左右邊平均當高
    const W = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2 || 1;
    const H = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2 || 1;
    const scale = Math.min(1, maxSide / Math.max(W, H));
    const outW = Math.max(1, Math.round(W * scale));
    const outH = Math.max(1, Math.round(H * scale));

    // 來源圖解析度：比輸出略高即可（太大會很慢）
    const srcScale = Math.min(1, scale * 1.5);
    const plain = { ...params, crop: null, quad: null };
    const src = drawEditedCanvas(img, plain, { maxSide: Math.max(rw, rh) * srcScale, applyCrop: false, applyFilter });
    const sw = src.width;
    const sh = src.height;
    const sx = sw / rw;
    const sy = sh / rh;
    const srcData = src.getContext("2d").getImageData(0, 0, sw, sh).data;

    // 單位正方形 → 四邊形 的透視轉換係數（Heckbert 公式）
    const [p0, p1, p2, p3] = q.map((pt) => ({ x: pt.x * sx, y: pt.y * sy }));
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
    const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
    let g = 0, h = 0;
    const den = dx1 * dy2 - dx2 * dy1;
    if ((Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) && Math.abs(den) > 1e-9) {
      g = (dx3 * dy2 - dx2 * dy3) / den;
      h = (dx1 * dy3 - dx3 * dy1) / den;
    }
    const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, c = p0.x;
    const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y, f = p0.y;

    const canvas = targetCanvas || document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    const out = ctx.createImageData(outW, outH);
    const o = out.data;
    const maxX = sw - 1;
    const maxY = sh - 1;

    for (let y = 0; y < outH; y++) {
      const t = (y + 0.5) / outH;
      for (let x = 0; x < outW; x++) {
        const u = (x + 0.5) / outW;
        const w = g * u + h * t + 1;
        let px = (a * u + b * t + c) / w - 0.5;
        let py = (d * u + e * t + f) / w - 0.5;
        px = px < 0 ? 0 : px > maxX ? maxX : px;
        py = py < 0 ? 0 : py > maxY ? maxY : py;
        const x0 = px | 0, y0 = py | 0;
        const x1 = x0 < maxX ? x0 + 1 : x0, y1 = y0 < maxY ? y0 + 1 : y0;
        const fx = px - x0, fy = py - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
        const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        const oi = (y * outW + x) * 4;
        for (let k = 0; k < 3; k++) {
          const top = srcData[i00 + k] + (srcData[i10 + k] - srcData[i00 + k]) * fx;
          const bot = srcData[i01 + k] + (srcData[i11 + k] - srcData[i01 + k]) * fx;
          o[oi + k] = top + (bot - top) * fy;
        }
        o[oi + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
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
    if (showRect) positionCropBox(kind);
    if (showQuad) positionQuad(kind);
  }

  // 四角校正：更新四邊形外框、框外變暗區域與四個拖曳點的位置
  function positionQuad(kind) {
    const els = getPhotoEditorEls(kind);
    const q = photoEditStates[kind].quadDraft || DEFAULT_QUAD;
    const pts = q.map((pt) => `${(pt.x * 100).toFixed(2)} ${(pt.y * 100).toFixed(2)}`);
    els.quadLine.setAttribute("points", pts.join(" "));
    els.quadDim.setAttribute("d", `M0 0H100V100H0Z M${pts.join("L")}Z`);
    els.quadHandles.forEach((hd) => {
      const pt = q[Number(hd.dataset.corner)];
      hd.style.left = `${pt.x * 100}%`;
      hd.style.top = `${pt.y * 100}%`;
    });
  }

  // 四邊形必須是凸的（四個角順序正確、沒有交叉），才拉得正
  function isConvexQuad(q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-6) return false;
      const sg = Math.sign(cross);
      if (sign && sg !== sign) return false;
      sign = sg;
    }
    return true;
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
    if (!on) {
      els.cropBox.style.display = "none";
      els.quadOverlay.style.display = "none";
      els.quadHandles.forEach((hd) => { hd.style.display = "none"; });
      els.stage.classList.remove("cropping");
      els.canvasWrap.classList.remove("quad-mode");
    }
  }

  // 切換矩形／四角校正時，更新按鈕狀態、提示文字與比例列
  function updateShapeUi(kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    els.cropPanel.querySelectorAll("[data-shape]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.shape === st.cropShape);
    });
    els.ratioRow.style.display = st.cropShape === "rect" ? "flex" : "none";
    els.cropHint.textContent = st.cropShape === "rect"
      ? "拖曳框內可移動，拖曳四個角可調整大小"
      : "把四個圓點分別拖到御朱印紙張的四個角，存檔時會自動拉正";
  }

  function exitCropMode(kind) {
    const st = photoEditStates[kind];
    st.cropMode = false;
    st.cropDraft = null;
    st.quadDraft = null;
    drag = null;
    hideLoupe();
    setCropUi(kind, false);
    renderPreview(kind);
  }

  // 把裁切模式中的範圍確定下來（幾乎等於整張時視為不裁切）；成功回傳 true
  //   用哪一種方式完成，就只保留那一種（矩形與四角校正不會同時存在）
  function commitCropDraft(kind) {
    const st = photoEditStates[kind];
    const before = JSON.stringify([st.crop, st.quad]);

    if (st.cropShape === "quad") {
      const q = st.quadDraft;
      if (!q) return true;
      if (!isConvexQuad(q)) return false;
      const isFull = q.every((pt, i) => Math.abs(pt.x - FULL_QUAD[i].x) < 0.002 && Math.abs(pt.y - FULL_QUAD[i].y) < 0.002);
      st.quad = isFull ? null : cloneQuad(q);
      st.crop = null;
    } else {
      const d = st.cropDraft;
      if (!d) return true;
      const isFull = d.x < 0.002 && d.y < 0.002 && d.w > 0.996 && d.h > 0.996;
      st.crop = isFull ? null : d;
      st.quad = null;
    }

    if (JSON.stringify([st.crop, st.quad]) !== before) st.dirty = true;
    return true;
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
      if (drag.handle !== "move") updateLoupe(kind, e.clientX, e.clientY, getRectDragCorner(drag.handle, st.cropDraft));
    });

    els.cropBox.addEventListener("pointermove", (e) => {
      if (!drag || drag.kind !== kind || drag.corner !== undefined) return;
      e.preventDefault();
      updateDrag(e);
    });

    const endDrag = () => {
      drag = null;
      hideLoupe();
    };
    els.cropBox.addEventListener("pointerup", endDrag);
    els.cropBox.addEventListener("pointercancel", endDrag);

    // 四角校正的四個拖曳點：每個點各自移動
    els.quadHandles.forEach((hd) => {
      hd.addEventListener("pointerdown", (e) => {
        const st = photoEditStates[kind];
        if (!st.cropMode || st.cropShape !== "quad" || !st.quadDraft) return;
        e.preventDefault();
        e.stopPropagation();
        const corner = Number(hd.dataset.corner);
        drag = {
          kind,
          corner,
          rect: els.canvasWrap.getBoundingClientRect(),
          startX: e.clientX,
          startY: e.clientY,
          start: { ...st.quadDraft[corner] }
        };
        try { hd.setPointerCapture(e.pointerId); } catch { /* 舊瀏覽器沒有也沒關係 */ }
        updateLoupe(kind, e.clientX, e.clientY, st.quadDraft[corner]);
      });
      hd.addEventListener("pointermove", (e) => {
        if (!drag || drag.kind !== kind || drag.corner === undefined) return;
        e.preventDefault();
        const st = photoEditStates[kind];
        const dx = (e.clientX - drag.startX) / (drag.rect.width || 1);
        const dy = (e.clientY - drag.startY) / (drag.rect.height || 1);
        st.quadDraft[drag.corner] = { x: clamp(drag.start.x + dx, 0, 1), y: clamp(drag.start.y + dy, 0, 1) };
        positionQuad(kind);
        updateLoupe(kind, e.clientX, e.clientY, st.quadDraft[drag.corner]);
      });
      hd.addEventListener("pointerup", endDrag);
      hd.addEventListener("pointercancel", endDrag);
    });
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
    if (drag.handle !== "move") {
      updateLoupe(drag.kind, e.clientX, e.clientY, getRectDragCorner(drag.handle, st.cropDraft));
    }
  }

  // ------------------------------------------------------------
  // 放大鏡：拖曳角落時，在手指上方顯示角落附近的放大畫面，方便對準（滑鼠與手指都會顯示）
  // ------------------------------------------------------------
  let loupeEl = null;

  function getLoupe() {
    if (!loupeEl) {
      loupeEl = document.createElement("canvas");
      loupeEl.className = "crop-loupe";
      loupeEl.style.display = "none";
      document.body.appendChild(loupeEl);
    }
    return loupeEl;
  }

  // clientX / clientY：手指（滑鼠）位置，決定放大鏡擺哪裡
  // point：要放大的點（0～1 比例），也就是正在拖的那個角，放大鏡中央的十字就是它
  function updateLoupe(kind, clientX, clientY, point) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    const rect = els.canvasWrap.getBoundingClientRect();
    const cw = els.canvas.width;
    const ch = els.canvas.height;
    if (!rect.width || !cw) return;

    const loupe = getLoupe();
    const dpr = window.devicePixelRatio || 1;
    const L = Math.round(LOUPE_SIZE * dpr);
    if (loupe.width !== L) {
      loupe.width = L;
      loupe.height = L;
    }
    loupe.style.width = `${LOUPE_SIZE}px`;
    loupe.style.height = `${LOUPE_SIZE}px`;

    // k：預覽畫布的 1 像素，在放大鏡裡是幾個像素
    const k = LOUPE_ZOOM * (rect.width / cw) * dpr;
    const px = point.x * cw;
    const py = point.y * ch;
    const ctx = loupe.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#1a1817";
    ctx.fillRect(0, 0, L, L);

    ctx.save();
    ctx.translate(L / 2, L / 2);
    ctx.scale(k, k);
    ctx.translate(-px, -py);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(els.canvas, 0, 0);

    // 把目前的裁切線也畫進放大鏡，對準時看得到邊線
    ctx.lineWidth = (1.5 * dpr) / k;
    ctx.strokeStyle = "#fff";
    ctx.beginPath();
    if (st.cropShape === "quad" && st.quadDraft) {
      st.quadDraft.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(pt.x * cw, pt.y * ch);
        else ctx.lineTo(pt.x * cw, pt.y * ch);
      });
      ctx.closePath();
    } else if (st.cropDraft) {
      const d = st.cropDraft;
      ctx.rect(d.x * cw, d.y * ch, d.w * cw, d.h * ch);
    }
    ctx.stroke();
    ctx.restore();

    // 中央十字（白邊＋紅線，深淺背景都看得清楚）
    const arm = 12 * dpr;
    const c = L / 2;
    const cross = () => {
      ctx.beginPath();
      ctx.moveTo(c - arm, c); ctx.lineTo(c + arm, c);
      ctx.moveTo(c, c - arm); ctx.lineTo(c, c + arm);
      ctx.stroke();
    };
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 3.5 * dpr;
    cross();
    ctx.strokeStyle = "#9e2a2b";
    ctx.lineWidth = 1.5 * dpr;
    cross();

    // 擺在手指上方；太靠近畫面頂端時改放下方
    const margin = 8;
    const left = clamp(clientX - LOUPE_SIZE / 2, margin, window.innerWidth - LOUPE_SIZE - margin);
    let top = clientY - LOUPE_GAP - LOUPE_SIZE;
    if (top < margin) top = clientY + LOUPE_GAP;
    loupe.style.left = `${left}px`;
    loupe.style.top = `${top}px`;
    loupe.style.filter = els.canvas.style.filter; // 亮度對比跟預覽一致
    loupe.style.display = "block";
  }

  function hideLoupe() {
    if (loupeEl) loupeEl.style.display = "none";
  }

  // 矩形裁切拖角落時，正在拖的那個角的位置
  function getRectDragCorner(handle, d) {
    return {
      x: handle.includes("e") ? d.x + d.w : d.x,
      y: handle.includes("s") ? d.y + d.h : d.y
    };
  }

  // 旋轉／翻轉時，裁切範圍跟著畫面一起轉
  function transformCrop(c, action) {
    if (!c) return c;
    if (action === "rotateRight") return { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w };
    if (action === "rotateLeft") return { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w };
    if (action === "flipX") return { x: 1 - c.x - c.w, y: c.y, w: c.w, h: c.h };
    return c;
  }

  // 旋轉／翻轉時，四角校正的點也跟著轉；並重新排順序，讓第一個點永遠是畫面上的左上角
  function transformQuad(q, action) {
    if (!q) return q;
    if (action === "rotateRight") {
      const m = q.map((pt) => ({ x: 1 - pt.y, y: pt.x }));
      return [m[3], m[0], m[1], m[2]];
    }
    if (action === "rotateLeft") {
      const m = q.map((pt) => ({ x: pt.y, y: 1 - pt.x }));
      return [m[1], m[2], m[3], m[0]];
    }
    if (action === "flipX") {
      const m = q.map((pt) => ({ x: 1 - pt.x, y: pt.y }));
      return [m[1], m[0], m[3], m[2]];
    }
    return q;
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
    let quad = null;
    if (Array.isArray(e.quad) && e.quad.length === 4) {
      const pts = e.quad.map((pt) => ({ x: Number(pt?.x), y: Number(pt?.y) }));
      if (pts.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y) && pt.x >= 0 && pt.x <= 1 && pt.y >= 0 && pt.y <= 1) && isConvexQuad(pts)) {
        quad = pts;
        crop = null;
      }
    }
    return { angle, flipX: Boolean(e.flipX), brightness: num(e.brightness), contrast: num(e.contrast), crop, quad };
  }

  function getEditParams(st) {
    const r = (v) => Math.round(v * 10000) / 10000;
    return {
      angle: st.angle,
      flipX: st.flipX,
      brightness: st.brightness,
      contrast: st.contrast,
      crop: st.crop ? { x: r(st.crop.x), y: r(st.crop.y), w: r(st.crop.w), h: r(st.crop.h) } : null,
      quad: st.quad ? st.quad.map((pt) => ({ x: r(pt.x), y: r(pt.y) })) : null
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
    // （四個角交叉、拉不正時，沿用進入裁切前的設定）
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
    st.quadDraft = null;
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
    st.quadDraft = cloneQuad(st.quad || DEFAULT_QUAD);
    st.cropShape = st.quad ? "quad" : "rect";
    st.cropRatio = "free";
    updateRatioButtons(kind);
    updateShapeUi(kind);
    setCropUi(kind, true);
    renderPreview(kind);
  };

  // 切換裁切方式：矩形／四角校正
  window.setPhotoCropShape = function (kind, shape) {
    const st = photoEditStates[kind];
    if (!st.cropMode || (shape !== "rect" && shape !== "quad")) return;
    // 從矩形切到四角校正時，若有矩形範圍，就用它的四個角當起點
    if (shape === "quad" && st.cropShape === "rect" && !st.quad && st.cropDraft) {
      const d = st.cropDraft;
      const isFull = d.x < 0.002 && d.y < 0.002 && d.w > 0.996 && d.h > 0.996;
      if (!isFull) {
        st.quadDraft = [
          { x: d.x, y: d.y }, { x: d.x + d.w, y: d.y },
          { x: d.x + d.w, y: d.y + d.h }, { x: d.x, y: d.y + d.h }
        ];
      }
    }
    st.cropShape = shape;
    updateShapeUi(kind);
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
    if (st.cropShape === "quad") {
      st.quadDraft = cloneQuad(FULL_QUAD);
      positionQuad(kind);
      return;
    }
    st.cropDraft = { ...FULL_CROP };
    st.cropRatio = "free";
    updateRatioButtons(kind);
    positionCropBox(kind);
  };

  // 完成裁切
  window.finishPhotoCrop = function (kind) {
    if (!photoEditStates[kind].cropMode) return;
    if (!commitCropDraft(kind)) {
      alert("四個角的位置交叉了，請把四個點依「左上、右上、右下、左下」的位置放好再按完成。");
      return;
    }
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
