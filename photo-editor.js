// 照片編輯器模組：負責御朱印照片與御朱印帳封面的旋轉、鏡像與亮度對比調整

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
      removed: false
    },
    book: {
      src: "",
      angle: 0,
      flipX: false,
      brightness: 100,
      contrast: 100,
      dirty: false,
      removed: false
    }
  };

  // 取得指定照片編輯器（record 或 book）相關的 DOM 元素
  function getPhotoEditorEls(kind) {
    if (kind === "book") {
      return {
        box: document.getElementById("bookPhotoEditor"),
        stage: document.getElementById("bookPhotoStage"),
        img: document.getElementById("bookCoverPreview"),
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

  // 若圖片為遠端網址，先嘗試以 CORS 抓取 Blob 並轉為 Data URL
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

  // 載入單張 HTMLImageElement 供 Canvas 繪製使用（僅在需要匯出編輯後圖片時呼叫）
  function loadHtmlImageForCanvas(src) {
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
              ? "雲端圖片尚未開放跨來源（CORS）讀取，目前無法直接匯出編輯後的雲端原圖；可重新上傳本機照片或至 Storage 設定 CORS。"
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
    const img = await loadHtmlImageForCanvas(safeSrc);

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
      throw new Error("畫布匯出遭跨來源限制封鎖，請重新選擇本機圖片或設定 Storage CORS");
    }
  }

  // 初始化或重設照片編輯器狀態與預覽畫面（直接顯示圖片，不強制附加 crossOrigin 避免預覽被擋）
  function initPhotoEditor(kind, imageSrc = "") {
    const st = photoEditStates[kind];
    st.src = imageSrc || "";
    st.angle = 0;
    st.flipX = false;
    st.brightness = 100;
    st.contrast = 100;
    st.dirty = false;
    st.removed = false;

    const els = getPhotoEditorEls(kind);
    els.brightRange.value = 100;
    els.contrastRange.value = 100;
    els.brightVal.textContent = "100%";
    els.contrastVal.textContent = "100%";

    if (st.src) {
      els.img.removeAttribute("crossOrigin");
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

  // 將編輯後的照片轉為壓縮後的 JPEG Data URL 供上傳 Storage
  async function renderEditedImageToDataUrl(kind, maxSide = 950, quality = 0.78) {
    const rendered = await renderAdjustedCanvas(kind, maxSide, quality);
    return rendered ? rendered.dataUrl : null;
  }

  // 掛載 HTML inline 事件會呼叫的 window 函式
  window.adjustPhoto = function (kind, action) {
    const st = photoEditStates[kind];
    if (!st.src || st.removed) return;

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

  // 拖動亮度／對比滑桿時：記錄數值並即時預覽（kind 為 "record" 或 "book"）
  window.onPhotoSliderChange = function (kind) {
    const st = photoEditStates[kind];
    const els = getPhotoEditorEls(kind);
    st.brightness = Number(els.brightRange.value) || 100;
    st.contrast = Number(els.contrastRange.value) || 100;
    st.dirty = true;
    applyPhotoLivePreview(kind);
  };

  // 重設照片調整（旋轉、翻轉、亮度、對比都回到原樣）
  window.resetPhotoAdjust = function (kind) {
    const st = photoEditStates[kind];
    if (!st.src) return;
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

  // 移除照片：清空預覽，並標記為「已移除」，儲存時會一併清掉雲端照片網址
  window.removePhoto = function (kind) {
    const st = photoEditStates[kind];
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
    renderEditedImageToDataUrl
  };
}
