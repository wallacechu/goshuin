// 照片編輯器的裁切畫面：矩形裁切框與四角校正的拖曳、比例選擇、放大鏡，以及裁切相關按鈕的 window 函式。
// 由 photo-editor.js 建立；畫面元素與預覽重畫用 photo-editor.js 傳進來的函式。

import {
  CROP_RATIOS, MIN_CROP, FULL_CROP, FULL_QUAD, DEFAULT_QUAD, cloneQuad, clamp, isFullCrop,
  getRotatedSize, isConvexQuad, getRectDragCorner
} from "./photo-render.js";

const LOUPE_SIZE = 120; // 放大鏡直徑（CSS 像素）
const LOUPE_ZOOM = 3;   // 放大鏡倍率（相對於畫面上看到的大小）
const LOUPE_GAP = 60;   // 放大鏡與手指的距離，避免被手指擋住

// photoEditStates：record／book 兩個編輯器的狀態；getEls(kind)：取得畫面元素；renderPreview(kind)：重畫預覽
export function createPhotoCropUi({ photoEditStates, getEls, renderPreview }) {
  // 四角校正：更新四邊形外框、框外變暗區域與四個拖曳點的位置
  function positionQuad(kind) {
    const els = getEls(kind);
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

  // 依裁切草稿更新矩形裁切框的位置與大小
  function positionCropBox(kind) {
    const d = photoEditStates[kind].cropDraft || FULL_CROP;
    const box = getEls(kind).cropBox;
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

  // 比例按鈕標示目前選的比例
  function updateRatioButtons(kind) {
    const st = photoEditStates[kind];
    const els = getEls(kind);
    els.cropPanel.querySelectorAll("[data-ratio]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.ratio === st.cropRatio);
    });
  }

  // 切換「裁切模式」的畫面：裁切時隱藏一般工具列與滑桿，只顯示裁切面板
  function setCropUi(kind, on) {
    const els = getEls(kind);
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
    const els = getEls(kind);
    els.cropPanel.querySelectorAll("[data-shape]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.shape === st.cropShape);
    });
    els.ratioRow.style.display = st.cropShape === "rect" ? "flex" : "none";
    els.cropHint.textContent = st.cropShape === "rect"
      ? "拖曳框內可移動，拖曳四個角可調整大小"
      : "把四個圓點分別拖到御朱印紙張的四個角，存檔時會自動拉正";
  }

  // 離開裁切模式（不保存草稿），回到一般預覽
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
      st.crop = isFullCrop(d) ? null : d;
      st.quad = null;
    }

    if (JSON.stringify([st.crop, st.quad]) !== before) st.dirty = true;
    return true;
  }

  // 裁切框的拖曳：拖框內移動、拖四個角縮放（滑鼠與手指都適用）
  let drag = null;

  function bindCropEvents(kind) {
    const els = getEls(kind);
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

  // 拖曳矩形裁切框：移動整個框，或拖某個角縮放（固定比例時兩邊一起調整）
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

  // ===== 放大鏡：拖曳角落時，在手指上方顯示角落附近的放大畫面，方便對準（滑鼠與手指都會顯示）=====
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
    const els = getEls(kind);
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
      if (!isFullCrop(d)) {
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

  return { positionCropBox, positionQuad, setCropUi, commitCropDraft, exitCropMode };
}
