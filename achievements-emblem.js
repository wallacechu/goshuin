// 徽章印面：用 SVG 畫出每一類的物品（達磨、小判、鈴、鳥居、菅笠、印章、櫻花、石燈籠、御朱印帳、繪馬、御守、寶珠）。
// 只產生 HTML，不碰規則；徽章的規則在 achievements.js、achievements-annual.js。
//
// 修改注意：
// - 等級＝物品本身的樣子（例如鈴：青銅鈴 → 加紅白鈴緒 → 金鈴），不再用單色／雙線框／金框。
// - 每個徽章用 kind 決定畫哪一種物品；沒有 kind 時用分類的預設物品（CATEGORY_KIND）。
// - 分類顏色（日本傳統色）只用在繩子、邊框、屋簷這類點綴；字一律墨色，黑漆等深色底用金字。
// - 設計來源：claude.ai artifact「徽章風格比較」（第 1～7 版）。

import { escapeHtml } from "./utils.js";

// 分類顏色（日本傳統色）。style.css 的 cat-xxx 用同樣的顏色
export const CATEGORY_COLORS = {
  annual: "#b94047",    // 臙脂
  count: "#eb6101",     // 朱
  repeat: "#223a70",    // 紺
  region: "#745399",    // 江戸紫
  type: "#e16b8c",      // 紅梅
  season: "#e9546b",    // 韓紅
  shinbutsu: "#69821b", // 苔
  book: "#762f07",      // 栗
  route: "#007b43",     // 常磐
  classic: "#b7282e",   // 茜
  hidden: "#17184b"     // 鉄紺
};
const DARUMA_COLOR = "#1e50a2"; // 瑠璃（達磨身上的帶子；紅色身體上用臙脂看不清楚）

// 每一類預設畫的物品
const CATEGORY_KIND = {
  annual: "koban", count: "suzu", repeat: "torii", region: "kasa", type: "inkan", season: "sakura",
  shinbutsu: "toro", book: "book", route: "ema", classic: "omamori", hidden: "hoju"
};
// 舊版名片只存了顏色（tier），換算成分類（見架構說明第 9 節 B-2）
const LEGACY_TIER_TO_CAT = { crimson: "count", indigo: "repeat", jade: "route", gold: "classic" };

const GOLD = "#d4a017", INK = "#2b2118", SHU = "#c0392b", LACQ = "#1f1a17";
const FONT = "'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP','Noto Serif TC',serif";
const M = {
  gold: ["#fbe9a6", "#e2b53a", "#a67c00"], silver: ["#ffffff", "#c9ced6", "#80868f"], copper: ["#f2b48a", "#c27045", "#7c3f1f"],
  bronze: ["#e6c79c", "#a9794a", "#5e3f1f"], stone: ["#e5e4df", "#b5b3ab", "#7d7b73"], straw: ["#f3dfae", "#dcbc79", "#a8854a"],
  pearl: ["#ffffff", "#e9eef5", "#b8c2d0"], wood: ["#e8cfa6", "#c9a36d", "#8b5e34"], jade: ["#e7f0ea", "#a9c3b4", "#5f7d6d"]
};

// SVG 裡的 id 每次都要不同（同一頁有很多印面）
let uid = 0;
const nextId = (p) => `${p}${++uid}`;

const darken = (hex, k = 0.35) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.round(v * (1 - k)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
const lighten = (hex, k = 0.35) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.round(v + (255 - v) * k); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
const grad = (id, [a, b, c]) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
const svg = (defs, body) => `<svg class="emblem-svg" viewBox="0 0 100 100" focusable="false">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>`;

// 系統設定「減少動態效果」時，千兩箱的光帶與星光不畫
function reduceMotion() {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// 印面上的字：2 個字以上自動縮小，西元年 4 碼另外縮；小尺寸時放大一點比較看得清楚
function txt(x, y, size, fill, g, sm) {
  const len = Array.from(g).length, four = /^\d{4}$/.test(g);
  let s = four ? size * 0.66 : len >= 3 ? size * 0.55 : len === 2 ? size * 0.68 : size;
  if (sm) s *= 1.25;
  return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-weight="900" font-size="${s.toFixed(1)}" fill="${fill}">${escapeHtml(g)}</text>`;
}

const PETAL = "M50,50 C35,40 33,18 44,9 L50,15 L56,9 C67,18 65,40 50,50 Z";
function flower(cx, cy, s, fill, stroke, rot = 0) {
  let b = "";
  for (let i = 0; i < 5; i++) b += `<path d="${PETAL}" fill="${fill}" stroke="${stroke}" stroke-width="${(1.2 / s).toFixed(2)}" transform="translate(${cx} ${cy}) scale(${s}) translate(-50 -52) rotate(${rot + i * 72} 50 52)"/>`;
  return b;
}

// ===== 年度紀念 =====

// 達磨：當年參拜過＝沒有眼睛 → 左眼 → 雙眼（加金邊）
function daruma(lv, sm, g) {
  const id = nextId("dm"), c = DARUMA_COLOR;
  const eye = (x, on) => `<circle cx="${x}" cy="38" r="5.5" fill="#fff" stroke="#2b2118" stroke-width="1.4"/>${on ? `<circle cx="${x}" cy="38" r="3.6" fill="#1a1410"/>` : ""}`;
  let b = `<ellipse cx="50" cy="56" rx="37" ry="39" fill="url(#${id}r)"/>`;
  if (lv >= 3) b += `<ellipse cx="50" cy="56" rx="37" ry="39" fill="none" stroke="url(#${id}g)" stroke-width="3.4"/>`;
  b += `<path d="M24,89 Q50,98 76,89" stroke="${c}" stroke-width="4" fill="none"/>
    <ellipse cx="50" cy="40" rx="21" ry="17" fill="#fffaf0"/>
    <path d="M36,30 Q41,26 46,30 M54,30 Q59,26 64,30" stroke="#1a1410" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    ${eye(41, lv >= 2)}${eye(59, lv >= 3)}
    <path d="M40,49 Q45,53 50,49 Q55,53 60,49" stroke="#1a1410" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  if (!sm) b += `<path d="M18,52 Q22,40 30,36 M82,52 Q78,40 70,36" stroke="#f3c94b" stroke-width="1.6" fill="none"/>`;
  b += txt(50, 74, 22, "#f6d56b", g, sm);
  return svg(`<radialGradient id="${id}r" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#e2574c"/><stop offset="1" stop-color="#9f1d16"/></radialGradient>${grad(id + "g", M.gold)}`, b);
}

// 金小判本體（七寶燒、千兩箱共用）
function kobanBody(id, sm, c, { rx = 34, ry = 46, cx = 50, cy = 50, m = M.gold, ring = true } = {}) {
  let lines = "";
  if (!sm) for (let y = cy - ry + 4; y <= cy + ry - 4; y += 5) lines += `<line x1="${cx - rx}" y1="${y}" x2="${cx + rx}" y2="${y}" stroke="${m[2]}" stroke-width="1" opacity=".5"/>`;
  return `<clipPath id="${id}c"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></clipPath>
    <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${id}m)"/>
    <g clip-path="url(#${id}c)">${lines}<ellipse cx="${cx - rx * 0.35}" cy="${cy - ry * 0.45}" rx="${rx * 0.26}" ry="${ry * 0.32}" fill="#fff" opacity=".35" transform="rotate(-20 ${cx - rx * 0.35} ${cy - ry * 0.45})"/></g>
    <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${m[2]}" stroke-width="3"/>
    ${ring && !sm ? `<ellipse cx="${cx}" cy="${cy}" rx="${rx - 4.5}" ry="${ry - 4.5}" fill="none" stroke="${c}" stroke-width="1" opacity=".6"/>` : ""}`;
}

// 小判：銅 → 銀 → 金 → 七寶燒 → 千兩箱
function koban(lv, sm, g, c) {
  if (lv === 4) return shippo(sm, g, c);
  if (lv >= 5) return senryo(sm, g, c);
  const id = nextId("k"), m = M[lv === 1 ? "copper" : lv === 2 ? "silver" : "gold"];
  let lines = "";
  if (!sm) for (let y = 10; y <= 90; y += 5) lines += `<line x1="14" y1="${y}" x2="86" y2="${y}" stroke="${m[2]}" stroke-width="1" opacity=".5"/>`;
  const shine = lv === 3 ? `<ellipse cx="38" cy="28" rx="9" ry="15" fill="#fff" opacity=".35" transform="rotate(-20 38 28)"/>` : "";
  const b = `<ellipse cx="50" cy="50" rx="34" ry="46" fill="url(#${id}m)"/><g clip-path="url(#${id}c)">${lines}${shine}</g>
    <ellipse cx="50" cy="50" rx="34" ry="46" fill="none" stroke="${m[2]}" stroke-width="${lv === 3 ? 3.5 : 2}"/>
    ${sm ? "" : `<ellipse cx="50" cy="50" rx="29.5" ry="41.5" fill="none" stroke="${c}" stroke-width="1" opacity=".55"/><rect x="42" y="12" width="16" height="11" rx="2" fill="${m[2]}"/><circle cx="50" cy="82" r="5" fill="${m[2]}"/>`}
    ${txt(50, 50, 26, INK, g, sm)}`;
  return svg(grad(id + "m", m) + `<clipPath id="${id}c"><ellipse cx="50" cy="50" rx="34" ry="46"/></clipPath>`, b);
}

// 七寶燒：金小判外面加一圈臙脂色琺瑯外圈，鑲青磁色圓點
function shippo(sm, g, c) {
  const id = nextId("sp");
  let b = `<ellipse cx="50" cy="50" rx="44" ry="49" fill="${c}" stroke="#a67c00" stroke-width="2.4"/>`;
  if (!sm) for (let i = 0; i < 14; i++) { const a = i * (360 / 14) * Math.PI / 180; b += `<circle cx="${(50 + 39.5 * Math.cos(a)).toFixed(1)}" cy="${(50 + 44.5 * Math.sin(a)).toFixed(1)}" r="3" fill="#7ebea5" stroke="#f3c94b" stroke-width="1"/>`; }
  b += kobanBody(id, sm, c, { rx: 34, ry: 40, ring: false });
  return svg(grad(id + "m", M.gold), b + txt(50, 50, 26, INK, g, sm));
}

// 千兩箱：裝滿小判的木箱，金具、臙脂色繩，前面貼年份；光帶掃過、星光閃爍
function senryo(sm, g, c) {
  const id = nextId("sr"), anim = !reduceMotion();
  let b = `<path d="M14,34 L86,34 L80,22 L20,22 Z" fill="#4a2c17" stroke="#2b1a0e" stroke-width="1.2"/>`;
  for (const [x, y] of [[30, 30], [44, 27], [58, 27], [72, 30], [37, 33], [51, 31], [65, 33]]) b += `<ellipse cx="${x}" cy="${y}" rx="7" ry="5" fill="url(#${id}m)" stroke="#a67c00" stroke-width="1"/>`;
  b += `<rect x="10" y="36" width="80" height="56" rx="3" fill="#5a3620" stroke="#2b1a0e" stroke-width="1.5"/>`;
  if (!sm) b += `<path d="M14,52 Q50,48 86,53 M14,74 Q50,70 86,75" stroke="#7a4a2c" stroke-width="1" fill="none"/>`;
  b += `<path d="M10,36 h12 v5 h-7 v7 h-5z M90,36 h-12 v5 h7 v7 h5z M10,92 h12 v-5 h-7 v-7 h-5z M90,92 h-12 v-5 h7 v-7 h5z" fill="url(#${id}m)"/>`;
  b += `<path d="M10,62 L90,62" stroke="${c}" stroke-width="3"/>`;
  b += `<rect x="28" y="44" width="44" height="34" fill="#fbf3e0" stroke="#cbbd9f"/>`;
  if (anim) {
    b += `<g clip-path="url(#${id}k)"><rect x="-30" y="-10" width="18" height="130" fill="#fff" opacity=".55" transform="rotate(25 50 50)">
      <animateTransform attributeName="transform" type="translate" values="-20 0; 120 0; 120 0" keyTimes="0;.6;1" dur="3.6s" repeatCount="indefinite" additive="sum"/></rect></g>`;
    if (!sm) b += [[20, 14, 5, 0], [82, 12, 4, 1.1], [88, 44, 3.5, 0.6]].map(([x, y, s, d]) =>
      `<path d="M${x},${y - s} L${x + s * 0.3},${y - s * 0.3} L${x + s},${y} L${x + s * 0.3},${y + s * 0.3} L${x},${y + s} L${x - s * 0.3},${y + s * 0.3} L${x - s},${y} L${x - s * 0.3},${y - s * 0.3} Z" fill="#fff6c8">
      <animate attributeName="opacity" values="0;1;0" dur="2.4s" begin="${d}s" repeatCount="indefinite"/></path>`).join("");
  }
  return svg(grad(id + "m", M.gold) + `<clipPath id="${id}k"><rect x="10" y="22" width="80" height="70"/></clipPath>`, b + txt(50, 61, 26, INK, g, sm));
}

// ===== 累積收集：鈴（青銅鈴 → 加紅白鈴緒 → 金鈴） =====
function suzu(lv, sm, g) {
  const id = nextId("z"), m = lv >= 3 ? M.gold : M.bronze;
  let b = "";
  if (lv >= 2) b += `<rect x="46" y="0" width="8" height="26" fill="#fff"/><path d="M46,2 L54,8 M46,10 L54,16 M46,18 L54,24" stroke="${SHU}" stroke-width="3.2"/>`;
  else b += `<line x1="50" y1="0" x2="50" y2="26" stroke="#b9a07a" stroke-width="3"/>`;
  b += `<circle cx="50" cy="28" r="6" fill="none" stroke="${m[2]}" stroke-width="3"/>
    <circle cx="50" cy="60" r="31" fill="url(#${id}m)" stroke="${m[2]}" stroke-width="2"/>`;
  if (lv >= 2 && !sm) b += `<path d="M21,56 Q50,62 79,56" stroke="${m[2]}" stroke-width="1.6" fill="none"/><path d="M25,46 Q50,51 75,46" stroke="${m[2]}" stroke-width="1" fill="none"/>`;
  if (lv >= 3) b += `<ellipse cx="38" cy="44" rx="7" ry="10" fill="#fff" opacity=".35" transform="rotate(-30 38 44)"/>`;
  b += `<path d="M36,80 L64,80" stroke="${m[2]}" stroke-width="4" stroke-linecap="round"/><circle cx="36" cy="80" r="3.5" fill="${m[2]}"/><circle cx="64" cy="80" r="3.5" fill="${m[2]}"/>`;
  return svg(grad(id + "m", m), b + txt(50, 62, 24, INK, g, sm));
}

// ===== 同地多次參拜：鳥居（石鳥居 → 朱塗鳥居 → 千本鳥居） =====
function toriiShape(body, kasa) {
  return `<rect x="23" y="26" width="8" height="68" fill="${body}"/><rect x="69" y="26" width="8" height="68" fill="${body}"/>
    <rect x="14" y="40" width="72" height="7" fill="${body}"/>
    <path d="M4,16 Q50,26 96,16 L94,24 Q50,32 6,24 Z" fill="${kasa}"/><rect x="12" y="26" width="76" height="5" fill="${body}"/>`;
}
function torii(lv, sm, g, c) {
  const id = nextId("t");
  let b = "";
  if (lv >= 3) b += `<g transform="translate(34 54) scale(.32)">${toriiShape("#e58a78", "#6b5d52")}</g><g transform="translate(25 42) scale(.5)">${toriiShape("#dd6a52", "#4a3f36")}</g>`;
  b += toriiShape(lv === 1 ? `url(#${id}s)` : "#d4402b", lv === 1 ? "#8e8c84" : "#262019");
  if (lv >= 2 && !sm) b += `<rect x="21" y="86" width="12" height="8" fill="#262019"/><rect x="67" y="86" width="12" height="8" fill="#262019"/>`;
  b += `<rect x="37" y="28" width="26" height="30" rx="1.5" fill="#fbf3e0" stroke="${c}" stroke-width="2.4"/>`;
  return svg(grad(id + "s", M.stone), b + txt(50, 43, 22, INK, g, sm));
}

// ===== 地域制霸、年度足跡：菅笠（新草笠 → 加笠繩 → 加金剛杖與鈴） =====
function kasa(lv, sm, g, c) {
  const id = nextId("h"), m = M.straw;
  let b = "";
  if (lv >= 3) b += `<line x1="84" y1="6" x2="60" y2="98" stroke="#c9a77a" stroke-width="5" stroke-linecap="round"/>
    <path d="M80,10 L90,12 L87,26 L77,24 Z" fill="${c}"/><circle cx="80" cy="30" r="4" fill="url(#${id}b)" stroke="#7a5a2a"/>`;
  if (lv >= 2) b += `<path d="M26,66 Q34,88 50,94 Q66,88 74,66" fill="none" stroke="${c}" stroke-width="2.6"/>`;
  b += `<path d="M4,66 Q50,0 96,66 Q50,78 4,66 Z" fill="url(#${id}m)" stroke="${m[2]}" stroke-width="1.6"/>`;
  if (lv >= 2 && !sm) for (const k of [-36, -22, -8, 8, 22, 36]) b += `<path d="M50,16 Q${50 + k * 0.6},40 ${50 + k * 1.25},71" stroke="${m[2]}" stroke-width=".9" fill="none" opacity=".7"/>`;
  b += `<path d="M10,66 Q50,76 90,66" stroke="${m[2]}" stroke-width="1.4" fill="none"/>`;
  return svg(grad(id + "m", m) + grad(id + "b", M.bronze), b + txt(50, 50, 22, INK, g, sm));
}

// ===== 御朱印種類：印章（木章 → 石章加雕紋 → 雕花印鈕＋印綬） =====
function inkan(lv, sm, g, c) {
  const id = nextId("i"), m = lv === 1 ? M.wood : M.jade;
  let b = "";
  if (lv >= 3) {
    b += `<path d="M66,14 Q80,20 78,40" stroke="${c}" stroke-width="2.2" fill="none"/><path d="M76,40 L74,56 M78,40 L78,58 M80,40 L82,56" stroke="${c}" stroke-width="2"/><circle cx="78" cy="40" r="3" fill="${c}"/>`;
    b += `<path d="M36,22 Q34,8 46,8 Q50,2 56,8 Q68,8 64,22 Z" fill="url(#${id}m)" stroke="${m[2]}" stroke-width="1.3"/>`;
    if (!sm) b += `<path d="M42,18 q4,-6 8,0 q4,-6 8,0 M46,12 q4,3 8,0" stroke="${m[2]}" stroke-width="1" fill="none"/>`;
  }
  b += `<path d="M34,${lv >= 3 ? 22 : 10} ${lv >= 3 ? "L66,22" : "Q50,2 66,10"} L68,44 L32,44 Z" fill="url(#${id}m)" stroke="${m[2]}" stroke-width="1.4"/>`;
  if (lv >= 2) b += `<rect x="31" y="40" width="38" height="6" fill="${c}"/>`;
  if (lv >= 2 && !sm) b += `<path d="M38,${lv >= 3 ? 30 : 26} Q50,${lv >= 3 ? 26 : 22} 62,${lv >= 3 ? 30 : 26} M38,36 Q50,32 62,36" stroke="${m[2]}" stroke-width="1" fill="none"/>`;
  b += `<rect x="24" y="52" width="52" height="42" rx="3" fill="${SHU}"/><rect x="27" y="55" width="46" height="36" rx="2" fill="none" stroke="#fbe3dc" stroke-width="1.2"/>`;
  return svg(grad(id + "m", m), b + txt(50, 73, 26, "#fff6f0", g, sm));
}

// ===== 參拜時節：櫻花 =====
// stage 0 花苞、1 白色一重、2 淡粉一重、3 八重櫻
function sakuraStage(stage, sm, g, c) {
  if (stage <= 0) {
    const b = `<path d="M50,96 Q48,86 50,78" stroke="#7a5236" stroke-width="3" fill="none"/>
      <path d="M50,14 C70,32 70,64 50,80 C30,64 30,32 50,14 Z" fill="#f8c6d2" stroke="#e3a3b4" stroke-width="1.2"/>
      <path d="M50,14 C40,34 40,62 50,80 M50,14 C60,34 60,62 50,80" stroke="#e3a3b4" stroke-width="1" fill="none"/>
      <path d="M36,72 Q44,70 50,80 Q56,70 64,72 Q58,84 50,84 Q42,84 36,72 Z" fill="#6b8f4e"/>`;
    return svg("", b + txt(50, 48, 22, INK, g, sm));
  }
  let b = "";
  if (stage >= 3) b += flower(50, 52, 1.04, "#f2a3b8", "#d27d95", 36);
  const fill = stage === 1 ? "#fff6f8" : stage === 2 ? "#fbdde4" : "#f8c6d2";
  b += flower(50, 52, stage >= 3 ? 0.86 : 1, fill, stage === 1 ? "#ecc5cf" : "#e3a3b4");
  if (stage >= 2 && !sm) for (let i = 0; i < 5; i++) b += `<path d="M50,38 L50,${stage >= 3 ? 26 : 20}" stroke="#e3a3b4" stroke-width="1" transform="rotate(${i * 72} 50 52)"/>`;
  b += `<circle cx="50" cy="52" r="${stage >= 3 ? 13 : 15}" fill="#fffaf2" stroke="${c}" stroke-width="${stage >= 2 ? 2.2 : 1.2}"/>`;
  return svg("", b + txt(50, 52, stage >= 3 ? 18 : 20, INK, g, sm));
}
// 參拜時節（3 個等級）：白色一重 → 淡粉一重 → 八重
const sakura = (lv, sm, g, c) => sakuraStage(lv, sm, g, c);
// 年度四季（4 個等級）：花苞 → 白色一重 → 淡粉一重 → 八重
const sakura4 = (lv, sm, g, c) => sakuraStage(lv - 1, sm, g, c);

// ===== 神佛兩道、年度神社／古剎巡禮者：石燈籠（新石 → 長青苔 → 青苔＋點燈） =====
function toro(lv, sm, g) {
  // 青苔一律用苔色（年度紀念的分類色是臙脂，畫成紅色青苔會很奇怪）
  const c = CATEGORY_COLORS.shinbutsu;
  const id = nextId("l"), m = M.stone, f = `url(#${id}m)`, lit = lv >= 3, moss = lv >= 2;
  let b = "";
  if (lit && !sm) b += `<circle cx="50" cy="48" r="40" fill="url(#${id}h)"/>`;
  b += `<circle cx="50" cy="9" r="4.5" fill="${f}" stroke="${m[2]}"/>
    <path d="M14,28 L50,13 L86,28 L80,33 L20,33 Z" fill="${f}" stroke="${m[2]}" stroke-width="1.2"/>
    <rect x="30" y="33" width="40" height="30" fill="${f}" stroke="${m[2]}" stroke-width="1.2"/>
    <rect x="36" y="37" width="28" height="22" fill="${lit ? "#ffe9a8" : "#e9e6de"}" stroke="${m[2]}"/>
    <rect x="24" y="63" width="52" height="6" fill="${f}" stroke="${m[2]}"/>
    <rect x="42" y="69" width="16" height="16" fill="${f}" stroke="${m[2]}"/>
    <rect x="28" y="85" width="44" height="8" fill="${f}" stroke="${m[2]}"/>`;
  if (moss) b += `<path d="M14,28 Q22,22 32,25 L30,30 L20,32 Z M66,23 Q78,22 86,28 L80,32 L70,30 Z M28,93 Q30,84 40,86 Q46,82 52,88 L50,93 Z M60,93 Q64,86 72,88 L72,93 Z M24,66 Q30,60 38,65 L38,69 L24,69 Z M62,66 Q70,62 76,66 L76,69 L62,69 Z M42,78 Q46,74 50,80 L42,84 Z M46,7 Q50,3 54,7 L50,9 Z" fill="${c}"/>`;
  if (moss && !sm) b += `<circle cx="34" cy="60" r="1.6" fill="${c}"/><circle cx="66" cy="45" r="1.4" fill="${c}"/><circle cx="57" cy="74" r="1.4" fill="${c}"/>`;
  return svg(grad(id + "m", m) + `<radialGradient id="${id}h"><stop offset=".3" stop-color="#ffd36b" stop-opacity=".5"/><stop offset="1" stop-color="#ffd36b" stop-opacity="0"/></radialGradient>`,
    b + txt(50, 48, 18, INK, g, sm));
}

// ===== 御朱印帳（素布 → 花紋布 → 刺繡封面＋房 → 五冊疊放＋紅白水引） =====
function book(lv, sm, g, c) {
  if (lv >= 4) return bookStack(sm, g, c);
  return svg("", bookBody(lv, sm, g, c));
}
function bookBody(lv, sm, g, c) {
  const x = 18, y = 8;
  let b = `<rect x="${x + 8}" y="${y + 2}" width="56" height="82" rx="3" fill="#efe6d6" stroke="#b9a88f"/>
    <rect x="${x}" y="${y}" width="58" height="84" rx="3" fill="${lighten(c, 0.15)}"/><path d="M${x},${y} h7 v84 h-7z" fill="${darken(c, 0.25)}"/>`;
  if (lv === 2 && !sm) b += [10, 22, 34, 46, 58, 70].map((d) => `<path d="M${x + 12},${y + d} q7,-4 14,0 t14,0 t14,0" stroke="${lighten(c, 0.45)}" fill="none" stroke-width="1.1"/>`).join("");
  b += `<rect x="${x + 20}" y="${y + 8}" width="22" height="62" fill="#fffaf0" stroke="${darken(c, 0.2)}" stroke-width="1"/>`;
  if (lv >= 3) {
    b += flower(64, 80, 0.32, "#fbdde4", "#fff", 0) + flower(70, 66, 0.22, "#fff", "#f3d9a0", 20);
    if (!sm) b += `<path d="M40,88 Q52,78 64,80 M56,82 Q62,72 70,66" stroke="#f3d9a0" stroke-width="1.4" fill="none"/>`;
    b += `<path d="M21,30 Q14,40 16,52" stroke="${c}" stroke-width="2" fill="none"/><path d="M14,52 L14,66 M16,52 L16,68 M18,52 L18,66" stroke="${SHU}" stroke-width="1.8"/><circle cx="16" cy="52" r="3" fill="${SHU}"/>`;
  }
  return b + txt(49, 47, 22, INK, g, sm);
}
// 第 4 級（五冊圓滿）：後面疊著 4 本不同顏色的御朱印帳，前面是刺繡封面那本，綁上紅白水引
function bookStack(sm, g, c) {
  const id = nextId("bs");
  const covers = [lighten(c, 0.5), "#1e50a2", "#69821b", "#b94047"];
  let b = "";
  covers.forEach((col, i) => {
    const k = 4 - i; // 最後面的先畫
    b += `<rect x="${10 + k * 5}" y="${12 - k * 2.6}" width="58" height="84" rx="3" fill="${col}" stroke="${darken(c, 0.3)}" stroke-width=".8"/>`;
  });
  b += `<g transform="translate(-8 6)">${bookBody(3, sm, g, c)}</g>`;
  // 紅白水引（橫綁在前面那本的下方，中間打結）
  b += `<rect x="10" y="80" width="58" height="3.2" fill="#fff" stroke="#e5d9c2" stroke-width=".4"/><rect x="10" y="83.2" width="58" height="3.2" fill="${SHU}"/>
    <path d="M39,83 q-8,-9 -14,-2 q6,6 14,2 q8,-9 14,-2 q-6,6 -14,2" fill="none" stroke="url(#${id}g)" stroke-width="1.8"/>`;
  return svg(grad(id + "g", M.gold), b);
}

// ===== 巡禮路線：繪馬 =====
// 1 白木 → 2 加木紋 → 3 黑漆金字 → 4 黑漆金字＋紅白繩與房穗 → 5 繪馬掛（好幾片繪馬掛在木架上，只有 5 站以上的路線）
function emaBody(id, lv, sm, g, c, withText = true) {
  const outer = "M12,40 L50,14 L88,40 L88,88 L12,88 Z", inner = "M18,44 L50,22 L82,44 L82,82 L18,82 Z";
  const lacq = lv >= 3;
  let b = "";
  if (lv >= 4) b += `<path d="M38,22 Q50,2 62,22" fill="none" stroke="#fff" stroke-width="3.4"/><path d="M38,22 Q50,2 62,22" fill="none" stroke="${SHU}" stroke-width="3.4" stroke-dasharray="3 3"/>`;
  else b += `<path d="M38,22 Q50,2 62,22" fill="none" stroke="${lv >= 2 ? c : "#b9a07a"}" stroke-width="3"/>`;
  b += `<path d="${outer}" fill="#d6b48a" stroke="#8b5e34" stroke-width="2"/><path d="${inner}" fill="${lacq ? LACQ : "#e9d1aa"}"/>`;
  if (lv >= 2) b += `<path d="M18,44 L50,22 L82,44 L82,49 L50,27 L18,49 Z" fill="${c}"/>`;
  if (lv === 2 && !sm) b += `<path d="M22,56 Q50,52 78,57 M22,66 Q46,62 78,68 M22,76 Q52,72 78,77" stroke="#c49a6c" stroke-width="1" fill="none"/>`;
  if (lacq) b += `<path d="${outer}" fill="none" stroke="url(#${id}g)" stroke-width="3"/>`;
  if (lv >= 4) b += `<path d="M50,88 L50,92" stroke="${SHU}" stroke-width="2"/><circle cx="50" cy="92" r="3" fill="${SHU}"/>
    <path d="M47,94 L46,100 M50,94 L50,100 M53,94 L54,100" stroke="${SHU}" stroke-width="2"/>`;
  b += `<circle cx="50" cy="31" r="3" fill="#5b3a1e"/>`;
  if (withText) b += txt(50, 62, 26, lacq ? `url(#${id}g)` : INK, g, sm);
  return b;
}
function ema(lv, sm, g, c) {
  const id = nextId("e");
  if (lv < 5) return svg(grad(id + "g", M.gold), emaBody(id, lv, sm, g, c));
  // 繪馬掛：屋簷＋兩根柱子＋橫木，後面兩片白木繪馬，前面一片黑漆繪馬
  let b = `<rect x="6" y="12" width="4" height="86" fill="#8b5e34"/><rect x="90" y="12" width="4" height="86" fill="#8b5e34"/>
    <path d="M2,14 L98,14 L92,6 L8,6 Z" fill="#5a3620"/><rect x="6" y="22" width="88" height="3.5" fill="#a0703f"/>`;
  b += `<g transform="translate(4 21) scale(.4)">${emaBody(id, 2, true, g, c, false)}</g>`;
  b += `<g transform="translate(56 21) scale(.4)">${emaBody(id, 2, true, g, c, false)}</g>`;
  b += `<g transform="translate(15 22) scale(.7)">${emaBody(id, 4, true, g, c)}</g>`;
  return svg(grad(id + "g", M.gold), b);
}

// ===== 經典代表社寺：御守（目前只用中間的錦緞等級） =====
function omamori(lv, sm, g, c) {
  const id = nextId("m");
  let b = `<path d="M42,14 C34,2 30,14 44,16 M58,14 C66,2 70,14 56,16" fill="none" stroke="${GOLD}" stroke-width="2.6"/>
    <path d="M26,20 L74,20 L82,30 L82,94 L18,94 L18,30 Z" fill="${c}" stroke="${darken(c)}" stroke-width="1.5"/>`;
  if (lv >= 2) { b += `<rect x="18" y="78" width="64" height="11" fill="${darken(c, 0.2)}"/>`; if (!sm) for (let x = 24; x <= 76; x += 8) b += `<path d="M${x},83.5 l4,-4 l4,4 l-4,4z" fill="${lighten(c, 0.45)}"/>`; }
  if (lv >= 3) {
    b += flower(26, 38, 0.2, "#fff", "#f3d9a0") + flower(74, 64, 0.2, "#fff", "#f3d9a0", 30);
    b += `<path d="M50,14 L50,4" stroke="${SHU}" stroke-width="1.6"/><circle cx="62" cy="8" r="5" fill="url(#${id}b)" stroke="#7a5a2a"/>`;
  }
  b += `<rect x="35" y="29" width="30" height="44" rx="2" fill="#fffaf0"/><circle cx="50" cy="17" r="4" fill="${GOLD}"/>`;
  return svg(grad(id + "b", M.bronze), b + txt(50, 51, 24, INK, g, sm));
}

// ===== 隱藏成就：寶珠（目前只用最高的「放出光芒」等級） =====
function hoju(lv, sm, g, c) {
  const id = nextId("j"), m = lv >= 3 ? M.pearl : ["#f3f8ff", "#d5e4f5", "#9fb5cf"];
  let b = "";
  if (lv >= 2) b += `<circle cx="50" cy="52" r="${lv >= 3 ? 48 : 40}" fill="url(#${id}h)"/>`;
  if (lv >= 3) for (let i = 0; i < 12; i++) { const a = i * 30 * Math.PI / 180; b += `<line x1="${(50 + 34 * Math.cos(a)).toFixed(1)}" y1="${(50 + 38 * Math.sin(a)).toFixed(1)}" x2="${(50 + 46 * Math.cos(a)).toFixed(1)}" y2="${(50 + 48 * Math.sin(a)).toFixed(1)}" stroke="#f6d56b" stroke-width="${i % 2 ? 1.2 : 2.4}" stroke-linecap="round"/>`; }
  b += `<path d="M50,10 C58,24 76,36 76,58 C76,74 64,84 50,84 C36,84 24,74 24,58 C24,36 42,24 50,10 Z" fill="url(#${id}m)" stroke="${m[2]}" stroke-width="1.6"/>
    <ellipse cx="40" cy="44" rx="6" ry="10" fill="#fff" opacity=".6" transform="rotate(-25 40 44)"/>`;
  if (lv >= 3 && !sm) b += `<path d="M70,22 l2,5 l5,2 l-5,2 l-2,5 l-2,-5 l-5,-2 l5,-2z M22,30 l1.5,3.5 l3.5,1.5 l-3.5,1.5 l-1.5,3.5 l-1.5,-3.5 l-3.5,-1.5 l3.5,-1.5z" fill="#fff6c8"/>`;
  b += `<path d="M30,88 Q50,82 70,88 L66,95 L34,95 Z" fill="${c}"/>`;
  return svg(grad(id + "m", m) + `<radialGradient id="${id}h"><stop offset=".45" stop-color="#fff2b3" stop-opacity=".8"/><stop offset="1" stop-color="#fff2b3" stop-opacity="0"/></radialGradient>`,
    b + txt(50, 60, 22, INK, g, sm));
}

// 年度紀念的年份小牌子（畫在印面最下方；小尺寸時放大才看得清楚）
function yearTag(year, sm, c) {
  const w = sm ? 64 : 40, h = sm ? 22 : 14, y = 100 - h;
  return `<rect x="${50 - w / 2}" y="${y}" width="${w}" height="${h}" rx="3" fill="#fffaf0" stroke="${c}" stroke-width="${sm ? 2.4 : 1.4}"/>
    <text x="50" y="${y + h / 2}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-weight="900" font-size="${sm ? 18 : 11}" fill="${INK}">${year}</text>`;
}

// 物品 → [畫法, 最高等級]
const KINDS = {
  daruma: [daruma, 3], koban: [koban, 5], suzu: [suzu, 3], torii: [torii, 3], kasa: [kasa, 3], inkan: [inkan, 3],
  sakura: [sakura, 3], sakura4: [sakura4, 4], toro: [toro, 3], book: [book, 4], ema: [ema, 5], omamori: [omamori, 3], hoju: [hoju, 3]
};

// 徽章印面的 HTML。badge 需要 cat、glyph、level，以及（可省略的）kind
// badge.year（年度紀念）：印面下方加年份小牌子
// options.small：名片與選擇器用的小尺寸（省略細節）；options.locked：未解鎖（灰色、等級 1 的樣子）；options.fresh：播蓋章動畫
export function badgeEmblemHtml(badge, { small = false, locked = false, fresh = false } = {}) {
  const cat = CATEGORY_COLORS[badge.cat] ? badge.cat : LEGACY_TIER_TO_CAT[badge.tier] || "classic";
  const kind = KINDS[badge.kind] ? badge.kind : CATEGORY_KIND[cat];
  const [draw, maxLevel] = KINDS[kind];
  const rawLevel = Math.round(Number(badge.level)) || 1;
  const level = locked ? 1 : Math.min(Math.max(rawLevel, 1), maxLevel);
  let glyph = String(badge.glyph || Array.from(String(badge.name || "印"))[0] || "印");
  if (locked && (cat === "hidden" || badge.secret)) glyph = "？";
  const classes = [
    "emblem",
    `cat-${cat}`,
    `kind-${kind}`,
    locked ? "locked" : `lv-${level}`,
    small ? "emblem-sm" : "",
    fresh ? "just-unlocked" : ""
  ].filter(Boolean).join(" ");
  let html = draw(level, small, glyph, CATEGORY_COLORS[cat]);
  // 年度紀念：印面字不是年份的（菅笠、櫻花、石燈籠），在下方加一塊寫著年份的小牌子
  const year = String(badge.year || "");
  if (/^\d{4}$/.test(year) && glyph !== year) html = html.replace(/<\/svg>$/, `${yearTag(year, small, CATEGORY_COLORS[cat])}</svg>`);
  return `<span class="${classes}" aria-hidden="true">${html}</span>`;
}
