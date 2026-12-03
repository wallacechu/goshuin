// 照片編輯的純運算（不碰畫面元素）：依編輯參數畫圖、四角校正的透視拉正、裁切範圍與四角點的旋轉翻轉換算、
// 編輯參數的檢查與輸出。預覽與存檔共用同一套畫法，確保看到的就是存下來的。
//
// 【裁切範圍的記法】
//   以「旋轉／翻轉之後看到的畫面」為準，用 0～1 的比例記錄，和圖片實際像素無關：
//     矩形裁切 crop：{ x, y, w, h }
//     四角校正 quad：[左上, 右上, 右下, 左下] 四個點 { x, y }。存檔時把這個四邊形拉正成矩形，
//                   用來修正拍歪（梯形、斜放）的御朱印。crop 與 quad 同時只會有一個。
//   之後再旋轉或翻轉時，裁切框／四個角會跟著一起轉，不會跑掉。

// 裁切比例：數值是「寬 ÷ 高」，free 為自由裁切
export const CROP_RATIOS = {
  free: null,
  "2:3": 2 / 3,
  "3:4": 3 / 4,
  "1:1": 1
};

export const MIN_CROP = 0.05; // 裁切框最小只能縮到圖片的 5%
export const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };
export const FULL_QUAD = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
// 第一次進入四角校正時，四個點先往內縮一點，手指才按得到
export const DEFAULT_QUAD = [{ x: 0.08, y: 0.08 }, { x: 0.92, y: 0.08 }, { x: 0.92, y: 0.92 }, { x: 0.08, y: 0.92 }];
export const cloneQuad = (q) => q.map((pt) => ({ x: pt.x, y: pt.y }));

export function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

// 矩形裁切範圍幾乎等於整張（視為不裁切）
export function isFullCrop(d) {
  return d.x < 0.002 && d.y < 0.002 && d.w > 0.996 && d.h > 0.996;
}

// 旋轉後畫面的寬高（只會轉 90 的倍數）
export function getRotatedSize(img, angle) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const swap = Math.round((((angle % 360) + 360) % 360) / 90) % 2 === 1;
  return { iw, ih, rw: swap ? ih : iw, rh: swap ? iw : ih };
}

// 依編輯參數把圖片畫到畫布上
//   applyCrop：是否套用裁切（裁切模式時要顯示整張，才看得到可以拉回的範圍）
//   applyFilter：是否把亮度對比畫進去（預覽改用 CSS 濾鏡，比較快，各瀏覽器也都支援）
export function drawEditedCanvas(img, params, { maxSide, applyCrop, applyFilter }, targetCanvas = null) {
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

// 畫布轉成 JPEG 的 data URL（圖片來源沒開放跨來源讀取時，瀏覽器會擋下來）
export function canvasToJpeg(canvas, quality) {
  try {
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    throw new Error("畫布匯出遭跨來源限制封鎖，請重新選擇本機圖片或設定 Storage CORS");
  }
}

// 四邊形必須是凸的（四個角順序正確、沒有交叉），才拉得正
export function isConvexQuad(q) {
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

// 矩形裁切拖角落時，正在拖的那個角的位置
export function getRectDragCorner(handle, d) {
  return {
    x: handle.includes("e") ? d.x + d.w : d.x,
    y: handle.includes("s") ? d.y + d.h : d.y
  };
}

// 旋轉／翻轉時，裁切範圍跟著畫面一起轉
export function transformCrop(c, action) {
  if (!c) return c;
  if (action === "rotateRight") return { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w };
  if (action === "rotateLeft") return { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w };
  if (action === "flipX") return { x: 1 - c.x - c.w, y: c.y, w: c.w, h: c.h };
  return c;
}

// 旋轉／翻轉時，四角校正的點也跟著轉；並重新排順序，讓第一個點永遠是畫面上的左上角
export function transformQuad(q, action) {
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
export function sanitizeEdit(edit) {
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

// 目前的編輯參數（存進紀錄的 photoEdit／帳本的 coverEdit；座標取到小數第 4 位）
export function getEditParams(st) {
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
