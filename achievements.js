// 成就徽章：所有徽章的定義、解鎖進度與解鎖日期計算，以及徽章印面的 HTML。
// 這個檔案只做計算與產生 HTML，不碰 Firebase；成就頁畫面在 achievements-page.js，名片同步在 social.js。
//
// 修改注意：
// - 徽章 id 一旦上線就不要改，名片的「展示徽章」是用 id 記住的（改了會自動失效）。
// - 新增徽章時，在對應分類的 buildXxxBadges 函式裡加一筆 makeBadge(...) 即可，畫面會自動出現。
// - 新增分類時，在 BADGE_CATEGORIES 加一筆、寫一個 build 函式，並加進 computeAchievementSummary 的 sections。
// - 「解鎖日期」用參拜日期推算：條件第一次成立的那筆紀錄的參拜日期。
// - 年度挑戰（yearly）每年 1 月 1 日重新計算，等級依「達成過幾個年份」；年度紀念（annual）每年一個徽章，
//   id 含年份（annual-2026）。這兩類的等級會變動，徽章帶 levelUp: true，蓋章動畫用「id＋等級」判斷是否看過。
// - 一般徽章 3 個等級；年度紀念另有第 4 級「錦框」與第 5 級「極彩」（印面外面多包一層 emblem-wrap 做發光與星光）。

import { CLASSIC_LANDMARKS, PREF_REGIONS } from "./data.js";
import {
  getAllShrines, isSameShrineStrict, recordToPlace, getRouteStopPlaces, recordMatchesShrine, mapRegionFromPref,
  getMyRecords, getMyBooks, getBadgeRoutes
} from "./shared.js";
import { escapeHtml, getRecordCreatedDate, formatLocalDateTime, getTodayLocal } from "./utils.js";

// 徽章分類：畫面上的區塊順序、標題、印面形狀與顏色。
// 「徽章等級說明」視窗：levelRule 是這類等級怎麼決定；fixedLevel 的分類（等級依難度固定）合併成一列，
// singleLevel 的分類（每個徽章只有一種樣式，值為那個等級）也合併成一列
export const BADGE_CATEGORIES = [
  { key: "yearly", title: "年度挑戰", sub: "每年 1 月 1 日重新開始；同一個挑戰達成越多年，等級越高", shape: "sensu",
    levelRule: "達成 1 年為單色，累計 3 年升雙線框，5 年升金框" },
  { key: "annual", title: "年度紀念", sub: "每一年只要參拜過就得到當年的紀念徽章；收集越多枚等級越高，完成大部分年度挑戰還有特別的錦框與極彩", shape: "koban",
    levelRule: "當年參拜過為單色，收集 10 枚雙線框、30 枚金框；完成 8 項年度挑戰升錦框，全部完成升極彩" },
  { key: "count", title: "累積收集數量", sub: "依據你累積收集的御朱印總枚數解鎖", shape: "round", fixedLevel: true },
  { key: "repeat", title: "同地多次參拜", sub: "在同一間神社、神宮或寺廟多次收集御朱印", shape: "square", fixedLevel: true },
  { key: "region", title: "地域制霸", sub: "走訪更多都道府縣與地區", shape: "octagon", fixedLevel: true },
  { key: "type", title: "御朱印種類", sub: "收集期間限定、剪紙刺繡等不同種類的御朱印", shape: "tanzaku", fixedLevel: true },
  { key: "season", title: "參拜時節", sub: "初詣、四季、月參り等跟著時節的參拜", shape: "diamond", fixedLevel: true },
  { key: "shinbutsu", title: "神佛兩道", sub: "神社與寺院、八幡・天神・稻荷三大信仰系統", shape: "hexagon", fixedLevel: true },
  { key: "book", title: "御朱印帳", sub: "準備與填滿你的御朱印帳", shape: "book", fixedLevel: true },
  { key: "route", title: "朝聖之旅與主題路線", sub: "集滿該路線列出的所有社寺即可完成巡禮（自訂路線由管理員選定後才會列入）", shape: "ema",
    levelRule: "依路線站數：3 站以內單色、6 站以內雙線框、7 站以上金框" },
  { key: "classic", title: "經典代表社寺", sub: "收集日本最具代表性的名社古剎御朱印", shape: "omamori", singleLevel: 2 },
  { key: "hidden", title: "隱藏成就", sub: "達成特定條件後才會揭曉", shape: "hoju", singleLevel: 3 }
];

// 等級的名稱（說明視窗與卡片提示共用）
export const LEVEL_NAMES = { 1: "單色", 2: "雙線框", 3: "金框", 4: "錦框", 5: "極彩" };

const CATEGORY_KEYS = BADGE_CATEGORIES.map((c) => c.key);
// 舊版名片只存了顏色（tier），換算成分類
const LEGACY_TIER_TO_CAT = { crimson: "count", indigo: "repeat", jade: "route", gold: "classic" };

const GOSHUIN_TYPES = ["手寫直書", "書置單張", "期間限定", "剪紙刺繡", "御朱印帳"];
const REGION_COUNT = Object.keys(PREF_REGIONS).length; // 八地方：北海道、東北、關東、中部、關西、中國、四國、九州・沖繩

// 建立一個徽章物件。unlockedAt 只在已解鎖時有意義（空字串代表日期不明）
function makeBadge(cat, id, name, desc, glyph, level, current, threshold, unlockedAt = "") {
  const unlocked = current >= threshold;
  return {
    cat,
    id,
    name,
    desc,
    glyph,
    level,
    current: Math.min(current, threshold),
    threshold,
    unlocked,
    unlockedAt: unlocked ? unlockedAt || "" : "",
    hidden: cat === "hidden"
  };
}

// 紀錄的參拜日期（YYYY-MM-DD）；沒有時用新增時間
function getRecordDate(r) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(r.visitDate || ""))) return r.visitDate;
  return formatLocalDateTime(getRecordCreatedDate(r));
}

// 排好序的日期陣列中第 n 個（從 1 算起），沒有就回傳空字串
function nthDate(sortedDates, n) {
  return sortedDates[n - 1] || "";
}

// 一組日期中最早／最晚的
function minDate(dates) {
  const list = dates.filter(Boolean).sort();
  return list[0] || "";
}
function maxDate(dates) {
  const list = dates.filter(Boolean).sort();
  return list[list.length - 1] || "";
}

// 判斷是神社還是寺院：先找地圖上的社寺（內建＋社群，有分類的才算），找不到再看名稱字尾
const SHRINE_KINDS = ["神社", "神宮"];
const TEMPLE_KINDS = ["寺廟"];
function classifyShrineKind(r, allShrines) {
  const known = allShrines.find((s) => (SHRINE_KINDS.includes(s.kind) || TEMPLE_KINDS.includes(s.kind)) && recordMatchesShrine(r, s));
  if (known) return TEMPLE_KINDS.includes(known.kind) ? "temple" : "shrine";
  const name = String(r.shrineName || "").replace(/[（(].*?[）)]/g, "").trim();
  if (/(神社|神宮|大社|宮|明神|権現|權現|稲荷|稻荷|天神|社)$/.test(name)) return "shrine";
  if (/(寺|院|観音|觀音|堂|不動|大師|庵|坊)$/.test(name)) return "temple";
  if (/(神社|神宮|大社)/.test(name)) return "shrine";
  if (/(寺|院)/.test(name)) return "temple";
  return "";
}

// 依參拜日期的西元年分組：年份 → 那一年的紀錄（保持日期順序）
function groupByYear(recs) {
  const byYear = new Map();
  recs.forEach((x) => {
    const y = x.date.slice(0, 4);
    if (!/^\d{4}$/.test(y)) return;
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(x);
  });
  return byYear;
}

// 季節：3～5 月春、6～8 月夏、9～11 月秋、12～2 月冬
function seasonOf(date) {
  const m = Number(date.slice(5, 7));
  if (m >= 3 && m <= 5) return "spring";
  if (m >= 6 && m <= 8) return "summer";
  if (m >= 9 && m <= 11) return "autumn";
  return "winter";
}

// 整理計算徽章時共用的資料：依參拜日期排序的紀錄、同一間社寺的分組、地圖上的社寺。
// 各分類的 build 函式都從這裡取資料，不必各自重算。
function buildContext(targetRecords, targetBooks) {
  // 依參拜日期排序，之後各種「第 n 次」的日期都從這裡取
  const recs = targetRecords
    .filter((r) => r && r.shrineName)
    .map((r) => ({ r, date: getRecordDate(r), place: recordToPlace(r) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // 成就指定的社寺（經典地標、出雲大社、伊勢兩宮）從「內建＋社群社寺」用名稱找，
  // 找到後用 placeId（或名稱＋位置）比對紀錄；所以指定社群社寺也可以，不必改成內建。
  // 內建社寺排在前面，同名時以內建為準。
  const allShrines = getAllShrines();

  // 依「同一間社寺」分組（同名不同縣不會被算成同一間），記下每間的參拜日期
  const shrineGroups = [];
  recs.forEach((x) => {
    const group = shrineGroups.find((g) => isSameShrineStrict(g.place, x.place));
    if (group) group.items.push(x);
    else shrineGroups.push({ place: x.place, name: x.r.shrineName, items: [x] });
  });

  return {
    recs,
    byYear: groupByYear(recs),
    allDates: recs.map((x) => x.date).filter(Boolean),
    books: targetBooks,
    totalCount: targetRecords.length,
    allShrines,
    shrineGroups,
    maxRepeat: shrineGroups.length ? Math.max(...shrineGroups.map((g) => g.items.length)) : 0,
    findShrineByName: (name) => allShrines.find((s) => s.name === name) || null
  };
}

// 紀錄是不是成就指定的社寺：地圖上找得到就用社寺比對，找不到退回「紀錄名稱完全相同」
function matchesNamed(r, name, shrine) {
  return shrine ? recordMatchesShrine(r, shrine) : r.shrineName === name;
}

// 指定社寺的所有參拜紀錄（依日期排序）
function recordsOfNamedShrine(ctx, name) {
  const shrine = ctx.findShrineByName(name);
  return ctx.recs.filter((x) => matchesNamed(x.r, name, shrine));
}

// ---- 累積收集數量 ----
function buildCountBadges({ totalCount, allDates }) {
  return [
    [1, "cnt-1", "初踏聖域", "一", 1],
    [5, "cnt-5", "參拜旅人", "五", 1],
    [15, "cnt-15", "朱印行者", "十五", 1],
    [30, "cnt-30", "巡禮達人", "三十", 2],
    [50, "cnt-50", "名社通達", "五十", 2],
    [75, "cnt-75", "神佛結緣", "七五", 2],
    [100, "cnt-100", "御朱印仙人", "百", 3],
    [150, "cnt-150", "朱印大師", "百五十", 3],
    [200, "cnt-200", "八百萬巡禮", "二百", 3]
  ].map(([n, id, name, glyph, level]) =>
    makeBadge("count", id, name, `累積收集 ${n} 枚御朱印`, glyph, level, totalCount, n, nthDate(allDates, n)));
}

// ---- 同地多次參拜 ----
function buildRepeatBadges({ shrineGroups, maxRepeat }) {
  const repeatDate = (n) => minDate(shrineGroups.map((g) => nthDate(g.items.map((x) => x.date), n)));
  // 每間社寺「每個年份第一次參拜」的日期
  const yearsOf = (g) => {
    const firstByYear = new Map();
    g.items.forEach((x) => { const y = x.date.slice(0, 4); if (y && !firstByYear.has(y)) firstByYear.set(y, x.date); });
    return [...firstByYear.values()].sort();
  };
  const maxYears = shrineGroups.length ? Math.max(...shrineGroups.map((g) => yearsOf(g).length)) : 0;
  return [
    makeBadge("repeat", "rep-2", "再訪之緣", "同一聖地收集 2 次御朱印", "再", 1, maxRepeat, 2, repeatDate(2)),
    makeBadge("repeat", "rep-3", "三顧靈場", "同一聖地收集 3 次御朱印", "三", 1, maxRepeat, 3, repeatDate(3)),
    makeBadge("repeat", "rep-5", "常連信眾", "同一聖地收集 5 次御朱印", "五", 2, maxRepeat, 5, repeatDate(5)),
    makeBadge("repeat", "rep-10", "十度參詣", "同一聖地收集 10 次御朱印", "十", 3, maxRepeat, 10, repeatDate(10)),
    makeBadge("repeat", "rep-years3", "年年參拜", "同一聖地在 3 個不同年份收集御朱印", "年", 2, maxYears, 3,
      minDate(shrineGroups.map((g) => nthDate(yearsOf(g), 3))))
  ];
}

// ---- 地域制霸 ----
function buildRegionBadges({ recs }) {
  const prefFirst = new Map();   // 縣 → 第一次參拜日期
  const prefDates = new Map();   // 縣 → 所有參拜日期
  const regionFirst = new Map(); // 地區 → 第一次參拜日期
  recs.forEach((x) => {
    const pref = x.r.prefecture;
    if (!pref) return;
    if (!prefFirst.has(pref)) prefFirst.set(pref, x.date);
    if (!prefDates.has(pref)) prefDates.set(pref, []);
    prefDates.get(pref).push(x.date);
    const region = mapRegionFromPref(pref);
    if (!regionFirst.has(region)) regionFirst.set(region, x.date);
  });
  const prefFirstSorted = [...prefFirst.values()].sort();
  const maxInPref = prefDates.size ? Math.max(...[...prefDates.values()].map((d) => d.length)) : 0;
  return [
    makeBadge("region", "pref-5", "五縣行腳", "在 5 個都道府縣收集御朱印", "五", 1, prefFirst.size, 5, nthDate(prefFirstSorted, 5)),
    makeBadge("region", "pref-10", "十縣遊歷", "在 10 個都道府縣收集御朱印", "十", 1, prefFirst.size, 10, nthDate(prefFirstSorted, 10)),
    makeBadge("region", "pref-20", "二十縣踏破", "在 20 個都道府縣收集御朱印", "二十", 2, prefFirst.size, 20, nthDate(prefFirstSorted, 20)),
    makeBadge("region", "pref-47", "全國行腳", "47 個都道府縣全部收集過御朱印", "全", 3, prefFirst.size, 47, nthDate(prefFirstSorted, 47)),
    makeBadge("region", "region-all", "日本縱斷", `北海道到九州・沖繩，${REGION_COUNT} 個地方都收集過御朱印`, "縦", 2,
      regionFirst.size, REGION_COUNT, regionFirst.size >= REGION_COUNT ? maxDate([...regionFirst.values()]) : ""),
    makeBadge("region", "pref-deep", "一縣深耕", "在同一個都道府縣收集 10 枚御朱印", "郷", 2, maxInPref, 10,
      minDate([...prefDates.values()].map((d) => nthDate(d, 10))))
  ];
}

// ---- 御朱印種類 ----
function buildTypeBadges({ recs }) {
  const typeDates = (type) => recs.filter((x) => x.r.goshuinType === type).map((x) => x.date);
  const limited = typeDates("期間限定");
  const art = typeDates("剪紙刺繡");
  const typeFirst = GOSHUIN_TYPES.map((t) => typeDates(t)[0] || "").filter(Boolean);
  return [
    makeBadge("type", "lim-1", "限定初遇", "收集 1 枚期間限定／特別御朱印", "限", 1, limited.length, 1, nthDate(limited, 1)),
    makeBadge("type", "lim-5", "季節收藏家", "收集 5 枚期間限定／特別御朱印", "限", 2, limited.length, 5, nthDate(limited, 5)),
    makeBadge("type", "lim-10", "限定蒐集王", "收集 10 枚期間限定／特別御朱印", "限", 3, limited.length, 10, nthDate(limited, 10)),
    makeBadge("type", "art-1", "匠心之印", "收集 1 枚剪紙或刺繡御朱印", "繡", 2, art.length, 1, nthDate(art, 1)),
    makeBadge("type", "types-all", "種類圖鑑", `${GOSHUIN_TYPES.length} 種御朱印種類都收集過`, "全", 3,
      typeFirst.length, GOSHUIN_TYPES.length, typeFirst.length >= GOSHUIN_TYPES.length ? maxDate(typeFirst) : "")
  ];
}

// 月參り：連續月份（YYYY-MM）的最長長度，以及第一次連續滿 12 個月的日期
function monthlyStreak(allDates) {
  const monthFirst = new Map();
  allDates.forEach((d) => { const ym = d.slice(0, 7); if (!monthFirst.has(ym)) monthFirst.set(ym, d); });
  let run = 0, maxRun = 0, prevIdx = null, date = "";
  [...monthFirst.keys()].sort().forEach((ym) => {
    const idx = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));
    run = prevIdx !== null && idx === prevIdx + 1 ? run + 1 : 1;
    prevIdx = idx;
    maxRun = Math.max(maxRun, run);
    if (run >= 12 && !date) date = monthFirst.get(ym);
  });
  return { maxRun, date };
}

// ---- 參拜時節 ----
function buildSeasonBadges(ctx) {
  const { allDates } = ctx;
  const hatsumode = allDates.filter((d) => d.slice(5, 7) === "01" && Number(d.slice(8, 10)) <= 7);
  const seasonFirst = new Map();
  allDates.forEach((d) => { const s = seasonOf(d); if (!seasonFirst.has(s)) seasonFirst.set(s, d); });
  const monthly = monthlyStreak(allDates);

  // 一日巡拜：同一天收集的枚數
  const dayCount = new Map();
  allDates.forEach((d) => dayCount.set(d, (dayCount.get(d) || 0) + 1));
  const maxDay = dayCount.size ? Math.max(...dayCount.values()) : 0;
  const firstDayWith = (n) => [...dayCount.entries()].filter(([, c]) => c >= n).map(([d]) => d).sort()[0] || "";

  // 神在月：11 月（約為舊曆十月）參拜出雲大社
  const kamiari = recordsOfNamedShrine(ctx, "出雲大社").filter((x) => x.date.slice(5, 7) === "11").map((x) => x.date);

  return [
    makeBadge("season", "hatsumode", "初詣", "在 1 月 1 日～7 日參拜", "初", 1, hatsumode.length, 1, nthDate(hatsumode, 1)),
    makeBadge("season", "four-seasons", "四季巡禮", "春、夏、秋、冬四季都有參拜", "季", 2, seasonFirst.size, 4,
      seasonFirst.size >= 4 ? maxDate([...seasonFirst.values()]) : ""),
    makeBadge("season", "tsukimairi", "月參り", "連續 12 個月，每個月都有參拜", "月", 3, monthly.maxRun, 12, monthly.date),
    makeBadge("season", "oneday-3", "一日三社", "同一天收集 3 枚御朱印", "三", 1, maxDay, 3, firstDayWith(3)),
    makeBadge("season", "oneday-5", "一日五社", "同一天收集 5 枚御朱印", "五", 2, maxDay, 5, firstDayWith(5)),
    makeBadge("season", "kamiari", "神在月詣", "在 11 月（約為舊曆十月・神在月）參拜出雲大社", "神", 2, kamiari.length, 1, nthDate(kamiari, 1))
  ];
}

// ---- 神佛兩道 ----
function buildShinbutsuBadges({ recs, allShrines, shrineGroups }) {
  const shrineDates = [], templeDates = [];
  recs.forEach((x) => {
    const kind = classifyShrineKind(x.r, allShrines);
    if (kind === "shrine") shrineDates.push(x.date);
    if (kind === "temple") templeDates.push(x.date);
  });
  // 信仰系統：名稱含關鍵字的「不同社寺」數，日期取每間第一次參拜
  const familyFirstDates = (pattern) => shrineGroups
    .filter((g) => pattern.test(String(g.name || "")))
    .map((g) => g.items[0].date)
    .sort();
  const hachiman = familyFirstDates(/八幡/);
  const tenjin = familyFirstDates(/(天滿宮|天満宮|天神)/);
  const inari = familyFirstDates(/(稻荷|稲荷)/);
  const bothTen = Math.min(shrineDates.length, templeDates.length);
  return [
    makeBadge("shinbutsu", "shrine-10", "神社巡禮者", "收集 10 枚神社・神宮的御朱印", "社", 1, shrineDates.length, 10, nthDate(shrineDates, 10)),
    makeBadge("shinbutsu", "temple-10", "古剎巡禮者", "收集 10 枚寺院的御朱印", "寺", 1, templeDates.length, 10, nthDate(templeDates, 10)),
    makeBadge("shinbutsu", "shinbutsu", "神佛習合", "神社與寺院的御朱印各收集 10 枚以上", "和", 2, bothTen, 10,
      bothTen >= 10 ? maxDate([nthDate(shrineDates, 10), nthDate(templeDates, 10)]) : ""),
    makeBadge("shinbutsu", "hachiman-3", "八幡三社", "收集 3 間不同八幡宮・八幡神社的御朱印", "八", 2, hachiman.length, 3, nthDate(hachiman, 3)),
    makeBadge("shinbutsu", "tenjin-3", "天神三社", "收集 3 間不同天滿宮・天神社的御朱印", "天", 2, tenjin.length, 3, nthDate(tenjin, 3)),
    makeBadge("shinbutsu", "inari-3", "稻荷三社", "收集 3 間不同稻荷神社的御朱印", "稲", 2, inari.length, 3, nthDate(inari, 3))
  ];
}

// ---- 御朱印帳 ----
function buildBookBadges({ recs, books }) {
  // 帳本的建立日期（沒有 createdAt 的舊帳本日期不明，只顯示「已達成」）
  const bookDates = books
    .map((b) => formatLocalDateTime(getRecordCreatedDate({ createdAt: b.createdAt })))
    .filter(Boolean)
    .sort();
  const perBook = new Map();
  recs.forEach((x) => {
    if (!x.r.bookId) return;
    if (!perBook.has(x.r.bookId)) perBook.set(x.r.bookId, []);
    perBook.get(x.r.bookId).push(x.date);
  });
  const maxInBook = perBook.size ? Math.max(...[...perBook.values()].map((d) => d.length)) : 0;
  return [
    makeBadge("book", "book-1", "初帳開卷", "建立第 1 本御朱印帳", "帳", 1, books.length, 1, nthDate(bookDates, 1)),
    makeBadge("book", "book-3", "三冊之誓", "擁有 3 本御朱印帳", "三", 2, books.length, 3, nthDate(bookDates, 3)),
    makeBadge("book", "book-full", "一冊圓滿", "同一本御朱印帳收集 20 枚御朱印", "滿", 3, maxInBook, 20,
      minDate([...perBook.values()].map((d) => nthDate(d, 20))))
  ];
}

// ---- 巡禮路線 ----
function buildRouteBadges({ recs }, routes) {
  return routes.map((route) => {
    const stopHits = getRouteStopPlaces(route).map((p) => recs.find((x) => recordMatchesShrine(x.r, p)) || null);
    const doneCount = stopHits.filter(Boolean).length;
    const totalStops = route.stops.length || 1;
    const level = totalStops <= 3 ? 1 : totalStops <= 6 ? 2 : 3;
    const badge = makeBadge("route", `rt-${route.id}`, route.title, `完成 ${doneCount} / ${totalStops} 站`,
      route.glyph || Array.from(String(route.title || "巡"))[0] || "巡", level, doneCount, totalStops,
      doneCount >= totalStops ? maxDate(stopHits.map((h) => h?.date)) : "");
    // 沒有站點的路線不算完成
    if (!route.stops.length) badge.unlocked = false;
    return badge;
  });
}

// ---- 經典代表社寺 ----
function buildClassicBadges(ctx) {
  return CLASSIC_LANDMARKS.map((item) => {
    // 用地圖上的社寺比對（placeId 優先，沒有時用名稱＋位置），名稱寫法不同也能解鎖
    const hit = recordsOfNamedShrine(ctx, item.name)[0];
    return makeBadge("classic", item.id, item.title, item.desc, item.glyph || Array.from(item.name)[0], 2,
      hit ? 1 : 0, 1, hit ? hit.date : "");
  });
}

// ---- 年度挑戰 ----
// 每個挑戰：check(那一年的資料) 回傳 { current, threshold, date }，date 是那一年達成的日期（沒達成為空字串）。
// 「那一年的資料」：yearRecs 為那年的紀錄；firstVisitInYear 為「第一次參拜落在那年」的社寺第一筆紀錄。
const YEARLY_CHALLENGES = [
  ...[[12, "十二"], [24, "二四"], [36, "三六"]].map(([n, glyph]) => ({
    id: `y-cnt-${n}`, name: `年度收集 ${n} 枚`, desc: `一年內收集 ${n} 枚御朱印`, glyph,
    check: ({ yearRecs }) => ({ current: yearRecs.length, threshold: n, date: yearRecs[n - 1]?.date || "" })
  })),
  {
    id: "y-new-5", name: "年度新緣", desc: "一年內參拜 5 間以前沒去過的社寺", glyph: "新",
    check: ({ firstVisitInYear }) => ({ current: firstVisitInYear.length, threshold: 5, date: firstVisitInYear[4]?.date || "" })
  },
  ...[[1, "一"], [3, "三"], [5, "五"]].map(([n, num]) => ({
    id: `y-foot-${n}`, name: `年度足跡・${n} 地方`, desc: `一年內走訪 ${n} 個地方`, glyph: `跡${num}`,
    check: ({ yearRecs }) => {
      const firstByRegion = new Map();
      yearRecs.forEach((x) => {
        if (!x.r.prefecture) return;
        const region = mapRegionFromPref(x.r.prefecture);
        if (!firstByRegion.has(region)) firstByRegion.set(region, x.date);
      });
      return { current: firstByRegion.size, threshold: n, date: nthDate([...firstByRegion.values()].sort(), n) };
    }
  })),
  ...[[3, "三"], [5, "五"], [10, "十"]].map(([n, num]) => ({
    id: `y-pref-${n}`, name: `年度足跡・${n} 縣`, desc: `一年內走訪 ${n} 個都道府縣`, glyph: `縣${num}`,
    check: ({ yearRecs }) => {
      const firstByPref = new Map();
      yearRecs.forEach((x) => { const pref = x.r.prefecture; if (pref && !firstByPref.has(pref)) firstByPref.set(pref, x.date); });
      return { current: firstByPref.size, threshold: n, date: nthDate([...firstByPref.values()].sort(), n) };
    }
  })),
  {
    id: "y-seasons", name: "年度四季", desc: "同一年春、夏、秋、冬都有參拜（冬季算 1、2、12 月）", glyph: "季",
    check: ({ yearRecs }) => {
      const seasonFirst = new Map();
      yearRecs.forEach((x) => { const s = seasonOf(x.date); if (!seasonFirst.has(s)) seasonFirst.set(s, x.date); });
      return { current: seasonFirst.size, threshold: 4, date: seasonFirst.size >= 4 ? maxDate([...seasonFirst.values()]) : "" };
    }
  },
  {
    id: "y-route", name: "年度巡禮", desc: "一年內走完一整條巡禮路線（所有站點都在同一年參拜）", glyph: "巡",
    // 進度顯示「完成比例最高的那條路線」；達成日期取最早走完的那條路線的最後一站
    check: ({ yearRecs, routes }) => {
      let best = { current: 0, threshold: 1, ratio: -1 };
      const doneDates = [];
      routes.forEach((route) => {
        if (!route.stops.length) return;
        const hits = getRouteStopPlaces(route).map((p) => yearRecs.find((x) => recordMatchesShrine(x.r, p)) || null);
        const done = hits.filter(Boolean).length;
        const total = route.stops.length;
        if (done / total > best.ratio) best = { current: done, threshold: total, ratio: done / total };
        if (done >= total) doneDates.push(maxDate(hits.map((h) => h.date)));
      });
      if (doneDates.length) return { current: 1, threshold: 1, date: minDate(doneDates) };
      return { current: best.current, threshold: best.threshold, date: "" };
    }
  }
];
export const YEARLY_CHALLENGE_COUNT = YEARLY_CHALLENGES.length;

// 依達成年數決定等級：1 年單色、3 年雙線框、5 年金框
function levelByYears(n) {
  return n >= 5 ? 3 : n >= 3 ? 2 : 1;
}
// 下一個等級還差幾年（已是金框時為 0）
function yearsToNextLevel(n) {
  return n >= 5 ? 0 : n >= 3 ? 5 - n : 3 - n;
}

// 每一年、每個年度挑戰的結果：Map(年份 → [{ id, current, threshold, date }])
function computeYearlyResults(ctx, routes, thisYear) {
  const years = new Set([...ctx.byYear.keys(), thisYear]);
  // 年份 → 第一次參拜落在那年的社寺（每間取第一筆紀錄，依日期排序）
  const firstVisitByYear = groupByYear(ctx.shrineGroups
    .map((g) => g.items[0])
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
  const results = new Map();
  [...years].sort().forEach((y) => {
    const data = { yearRecs: ctx.byYear.get(y) || [], firstVisitInYear: firstVisitByYear.get(y) || [], routes };
    results.set(y, YEARLY_CHALLENGES.map((c) => ({ id: c.id, ...c.check(data) })));
  });
  return results;
}

function buildYearlyBadges(yearlyResults, thisYear) {
  return YEARLY_CHALLENGES.map((c, i) => {
    const achieved = [...yearlyResults.entries()]
      .map(([year, list]) => ({ year, ...list[i] }))
      .filter((r) => r.current >= r.threshold);
    const now = yearlyResults.get(thisYear)[i];
    const years = achieved.map((r) => r.year);
    const badge = makeBadge("yearly", c.id, c.name, c.desc, c.glyph, levelByYears(years.length),
      years.length ? 1 : 0, 1, achieved[0]?.date || "");
    return {
      ...badge,
      levelUp: true,
      // 卡片上顯示的是「今年」的進度，解鎖與否看「有沒有任何一年達成過」
      current: Math.min(now.current, now.threshold),
      threshold: now.threshold,
      yearly: {
        thisYear,
        doneThisYear: now.current >= now.threshold,
        years,
        yearsToNext: years.length ? yearsToNextLevel(years.length) : 0
      }
    };
  });
}

// ---- 年度紀念 ----
// 單色～金框看當年收集枚數（一年只去一次日本的人也有目標）；錦框、極彩看當年完成的年度挑戰數（看走得多廣）。
// 年度挑戰裡已有「年度收集 12／24／36 枚」，所以錦框的門檻要高到「光靠枚數湊不到」：36 枚最多自動拿 3 項。
// 極彩的門檻是全部年度挑戰（challenges 為 null 時代表全部）。
export const ANNUAL_LEVELS = { 2: { count: 10 }, 3: { count: 30 }, 4: { challenges: 8 }, 5: { challenges: null } };
function annualLevel(count, challenges) {
  if (challenges >= YEARLY_CHALLENGES.length) return 5;
  if (challenges >= ANNUAL_LEVELS[4].challenges) return 4;
  if (count >= ANNUAL_LEVELS[3].count) return 3;
  if (count >= ANNUAL_LEVELS[2].count) return 2;
  return 1;
}

// 有參拜紀錄的每一年各一個徽章（新的年份在前），今年即使還沒參拜也列出來當目標
function buildAnnualBadges(ctx, yearlyResults, thisYear) {
  const years = [...new Set([...ctx.byYear.keys(), thisYear])].sort().reverse();
  return years.map((y) => {
    const yearRecs = ctx.byYear.get(y) || [];
    const done = (yearlyResults.get(y) || []).filter((r) => r.current >= r.threshold).length;
    // 升級條件寫在卡片下方（離下一級還差多少）與等級說明視窗，說明只寫怎麼獲得
    const badge = makeBadge("annual", `annual-${y}`, `${y} 巡禮之年`, `${y} 年參拜過即獲得`, y, annualLevel(yearRecs.length, done),
      yearRecs.length ? 1 : 0, 1, yearRecs[0]?.date || "");
    return { ...badge, levelUp: true, annual: { year: y, challengesDone: done, challengeTotal: YEARLY_CHALLENGES.length, count: yearRecs.length } };
  });
}

// ---- 隱藏成就 ----
function buildHiddenBadges(ctx) {
  const { allDates, shrineGroups } = ctx;
  const outerDays = new Set(recordsOfNamedShrine(ctx, "伊勢神宮（外宮）").map((x) => x.date));
  const iseSameDay = recordsOfNamedShrine(ctx, "伊勢神宮（內宮）").filter((x) => outerDays.has(x.date)).map((x) => x.date);
  const omisoka = allDates.filter((d) => d.slice(5) === "12-31");
  const leapDay = allDates.filter((d) => d.slice(5) === "02-29");
  // 同一間社寺同一天第 2 枚以後的日期
  const doubleDays = shrineGroups.flatMap((g) => {
    const seen = new Set();
    return g.items.map((x) => x.date).filter((d) => { if (seen.has(d)) return true; seen.add(d); return false; });
  }).sort();
  return [
    makeBadge("hidden", "h-ise-sameday", "外宮內宮・正式參拜", "同一天參拜伊勢神宮的外宮與內宮", "伊", 3, iseSameDay.length, 1, nthDate(iseSameDay, 1)),
    makeBadge("hidden", "h-omisoka", "除夜參拜", "在 12 月 31 日參拜", "除", 3, omisoka.length, 1, nthDate(omisoka, 1)),
    makeBadge("hidden", "h-double", "雙印之日", "同一天在同一間社寺收集 2 枚御朱印", "双", 3, doubleDays.length, 1, nthDate(doubleDays, 1)),
    makeBadge("hidden", "h-leap", "四年一度", "在 2 月 29 日參拜", "閏", 3, leapDay.length, 1, nthDate(leapDay, 1))
  ];
}

// 計算指定紀錄（與帳本）的所有徽章。routes 為要計算的巡禮路線（內建＋管理員列入徽章的自訂路線）；today 為今天（YYYY-MM-DD，決定「今年」）
export function computeAchievementSummary(targetRecords, targetBooks = [], routes = [], today = getTodayLocal()) {
  const ctx = buildContext(targetRecords, targetBooks);
  const thisYear = today.slice(0, 4);
  const yearlyResults = computeYearlyResults(ctx, routes, thisYear);
  const sections = {
    yearly: buildYearlyBadges(yearlyResults, thisYear),
    annual: buildAnnualBadges(ctx, yearlyResults, thisYear),
    count: buildCountBadges(ctx),
    repeat: buildRepeatBadges(ctx),
    region: buildRegionBadges(ctx),
    type: buildTypeBadges(ctx),
    season: buildSeasonBadges(ctx),
    shinbutsu: buildShinbutsuBadges(ctx),
    book: buildBookBadges(ctx),
    route: buildRouteBadges(ctx, routes),
    classic: buildClassicBadges(ctx),
    hidden: buildHiddenBadges(ctx)
  };

  const allBadges = CATEGORY_KEYS.flatMap((k) => sections[k] || []);
  return {
    totalCount: ctx.totalCount,
    maxRepeat: ctx.maxRepeat,
    unlockedCount: allBadges.filter((b) => b.unlocked).length,
    totalBadgeCount: allBadges.length,
    completedRoutesCount: sections.route.filter((b) => b.unlocked).length,
    thisYear,
    thisYearCount: (ctx.byYear.get(thisYear) || []).length,
    sections,
    allBadges
  };
}

// 目前登入者自己的徽章（自己的紀錄與帳本、列入成就徽章的路線；管理員也只算自己的）。成就頁與巡禮廣場名片共用
export function computeMySummary() {
  return computeAchievementSummary(getMyRecords(), getMyBooks(), getBadgeRoutes());
}

// 已解鎖的徽章（給名片展示用，只留名片需要的欄位）
export function listUnlockedBadges(summary) {
  return summary.allBadges
    .filter((b) => b.unlocked)
    .map(({ id, name, cat, glyph, level }) => ({ id, name, cat, glyph, level }));
}

// 徽章印面的 HTML。badge 需要 cat、glyph、level（舊版名片資料只有 tier、name 也能顯示）
// options.small：名片與選擇器用的小尺寸；options.locked：未解鎖樣式
export function badgeEmblemHtml(badge, { small = false, locked = false, fresh = false } = {}) {
  const cat = CATEGORY_KEYS.includes(badge.cat) ? badge.cat : LEGACY_TIER_TO_CAT[badge.tier] || "classic";
  const shape = BADGE_CATEGORIES.find((c) => c.key === cat).shape;
  const level = [1, 2, 3, 4, 5].includes(Number(badge.level)) ? Number(badge.level) : 2;
  let glyph = String(badge.glyph || Array.from(String(badge.name || "印"))[0] || "印");
  if (locked && cat === "hidden") glyph = "？";
  // 年度紀念的印面是西元年 4 碼，用專用的字級
  const len = /^\d{4}$/.test(glyph) ? "y" : Math.min(Array.from(glyph).length, 3);
  const classes = [
    "emblem",
    `shape-${shape}`,
    `cat-${cat}`,
    locked ? "locked" : `lv-${level}`,
    small ? "emblem-sm" : "",
    fresh ? "just-unlocked" : ""
  ].filter(Boolean).join(" ");
  const html = `<span class="${classes}" aria-hidden="true"><span class="emblem-glyph g${len}">${escapeHtml(glyph)}</span></span>`;
  // 錦框、極彩：外面再包一層，發光與星光放在這層（印面本身有 clip-path，畫在裡面會被裁掉）
  if (!locked && level >= 4) return `<span class="emblem-wrap wrap-lv-${level} ${small ? "emblem-wrap-sm" : ""}">${html}</span>`;
  return html;
}
