// 照片編輯器模組：負責御朱印照片與御朱印帳封面的旋轉、鏡像、亮度對比與互動裁切

export function createPhotoEditorModule() {
  // 分別管理「御朱印照片 record」與「御朱印帳封面 book」的編輯狀態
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

  let activeCropDrag = null; // 目前正在拖曳的裁切框狀態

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

  // 將 Blob 轉換為 Data URL（供遠端圖片轉為同源資料網址使用）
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

  // 若圖片為遠端網址（例如 Firebase Storage），先嘗試以 CORS 抓取 Blob 並轉為 Data URL
  async function resolveSafeImageSrc(src) {
    if (!src) return "";
    if (src.startsWith("data:") || src.startsWith("blob:")) {
      return src;
    }

    try {
      const resp = await fetch(src, {
        mode: "cors",
        cache: "no-cache"
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      return await blobToDataUrl(blob);
    } catch (err) {
      console.warn("遠端圖片轉 Blob 失敗（可能尚未設定 Storage CORS）：", err?.message || err);
      return src;
    }
  }

  // 載入單張 HTMLImageElement，遠端網址會加上 crossOrigin = "anonymous"
  function loadHtmlImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const isRemote = typeof src === "string" && !src.startsWith("data:") && !src.startsWith("blob:");
      if (isRemote) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => resolve(img);
      img.onerror = () => {
        reject(
          new Error(
            isRemote
              ? "無法載入遠端圖片（可能受跨來源 CORS 限制，請確認 Firebase Storage CORS 設定）"
              : "圖片格式無效或無法讀取"
          )
        );
      };
      img.src = src;
    });
  }

  // 將目前的旋轉、鏡像與濾鏡調整繪製到 Canvas 並輸出圖片
  async function renderAdjustedCanvas(kind, maxSide = 1200, quality = 0.85) {
    const st = photoEditStates[kind];
    if (!st.src || st.removed) {
      return null;
    }

    const safeSrc = await resolveSafeImageSrc(st.src);
    const img = await loadHtmlImage(safeSrc);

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

    const rotatedBoundingW = img.width * cos + img.height * sin || 1;
    const rotatedBoundingH = img.width * sin + img.height * cos || 1;
    const scaleFactor = Math.min(outW / rotatedBoundingW, outH / rotatedBoundingH);
    const drawW = Math.round(img.width * scaleFactor);
    const drawH = Math.round(img.height * scaleFactor);

    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    try {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      return { canvas, dataUrl };
    } catch {
      throw new Error("畫布匯出遭跨來源限制封鎖，請設定 Firebase Storage CORS 或重新選擇本機圖片");
    }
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

  // 取消裁切模式並隱藏裁切控制面板
  function cancelCropMode(kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    st.cropping = false;
    activeCropDrag = null;
    els.overlay.classList.remove("active");
    els.cropPanel.classList.remove("open");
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
      const isRemote = !st.src.startsWith("data:") && !st.src.startsWith("blob:");
      if (isRemote) {
        els.img.crossOrigin = "anonymous";
      } else {
        els.img.removeAttribute("crossOrigin");
      }
      els.img.src = st.src;
      els.img.style.display = "block";
      els.box.classList.add("open");
      applyPhotoLivePreview(kind);
    } else {
      els.img.removeAttribute("crossOrigin");
      els.img.src = "";
      els.img.style.display = "none";
      els.img.style.transform = "";
      els.img.style.filter = "";
      els.box.classList.remove("open");
    }
  }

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

  // 將編輯後的照片轉為壓縮後的 JPEG Data URL 供上傳 Storage
  async function renderEditedImageToDataUrl(kind, maxSide = 950, quality = 0.78) {
    const rendered = await renderAdjustedCanvas(kind, maxSide, quality);
    return rendered ? rendered.dataUrl : null;
  }

  // 掛載 HTML inline 事件會呼叫的 window 函式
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

  window.cancelCropMode = cancelCropMode;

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
      els.img.removeAttribute("crossOrigin");
      els.img.src = croppedUrl;
      applyPhotoLivePreview(kind);
      cancelCropMode(kind);
    } catch (err) {
      const msg = err?.message || String(err || "未知原因");
      alert(`裁切失敗：${msg}`);
    }
  };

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

  window.onPhotoSliderChange = function (kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    st.brightness = Number(els.brightRange.value) || 100;
    st.contrast = Number(els.contrastRange.value) || 100;
    st.dirty = true;
    applyPhotoLivePreview(kind);
  };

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

  window.removePhoto = function (kind) {
    const st = photoEditStates[kind];
    cancelCropMode(kind);
    st.removed = true;
    st.dirty = true;
    const els = getPhotoEditorEls(kind);
    els.img.removeAttribute("crossOrigin");
    els.img.src = "";
    els.img.style.display = "none";
    els.box.classList.remove("open");
    if (kind === "record") {
      document.getElementById("photoInput").value = "";
    } else {
      document.getElementById("bookCoverInput").value = "";
    }
  };

  return {
    photoEditStates,
    initPhotoEditor,
    bindCropInteractions,
    handleCropPointerMove,
    handleCropPointerUp,
    renderEditedImageToDataUrl
  };
}
