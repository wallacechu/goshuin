// 年度紀念：每一年固定 6 個徽章（年度挑戰＝達磨、年度收集枚數＝小判、年度足跡＝菅笠、年度四季＝櫻花、
// 年度神社巡禮者／年度古剎巡禮者＝石燈籠）。以參拜日期的西元年計算，每年 1 月 1 日重新開始。
// 成就頁用年份按鈕切換年份；任何年份的徽章都可以放上名片。
//
// 修改注意：
// - 徽章 id 是「yr-年份-種類」（例如 yr-2026-count），上線後不要改。
// - 年度紀念不算進「已解鎖徽章總數」，在自己的區塊另外顯示（例如「2026・3 / 6」）。
// - 等級會變動，徽章帶 levelUp: true，蓋章動畫用「id@等級」判斷是否看過。
// - 這個檔案和 achievements.js 互相 import：achievements.js 的工具函式只能在函式裡面用，
//   不要在這個檔案的最上層直接呼叫（那時 achievements.js 可能還沒載入完）。

import { makeBadge, maxDate, minDate, seasonOf, groupByYear, routeStopHits } from "./achievements.js";

// 達磨卡片上的 4 項打勾清單。check 回傳那一年完成的日期（沒完成為空字串）
const DARUMA_TASKS = [
  {
    key: "new", name: "年度新緣", desc: "一年內參拜 5 間以前沒去過的社寺",
    check: ({ firstVisitInYear }) => firstVisitInYear[4]?.date || ""
  },
  {
    key: "route", name: "年度巡禮", desc: "同一年走完一整條成就路線",
    // 所有站點都在同一年參拜過；有好幾條時取最早走完的那條
    check: ({ yearRecs, routes }) => minDate(routes.filter((r) => r.stops.length).map((route) => {
      const hits = routeStopHits(yearRecs, route);
      return hits.every((h) => h.length) ? maxDate(hits.map((h) => h[0].date)) : "";
    }))
  },
  {
    key: "hatsumode", name: "年度初詣", desc: "1 月 1 日～7 日參拜",
    check: ({ yearRecs }) => yearRecs.find((x) => x.date.slice(5, 7) === "01" && Number(x.date.slice(8, 10)) <= 7)?.date || ""
  },
  {
    key: "bookends", name: "年頭年尾", desc: "同一年 1 月和 12 月都有參拜",
    check: ({ yearRecs }) => {
      const jan = yearRecs.find((x) => x.date.slice(5, 7) === "01");
      const dec = yearRecs.find((x) => x.date.slice(5, 7) === "12");
      return jan && dec ? maxDate([jan.date, dec.date]) : "";
    }
  }
];
export const DARUMA_TASK_COUNT = DARUMA_TASKS.length;

// 達磨：當年參拜過＝等級 1（沒有眼睛）；完成 2 項＝等級 2（左眼）；4 項全部完成＝等級 3（雙眼加金邊）
function buildDaruma(year, data) {
  const { yearRecs } = data;
  const tasks = DARUMA_TASKS.map((t) => ({ key: t.key, name: t.name, desc: t.desc, date: t.check(data) }));
  const doneCount = tasks.filter((t) => t.date).length;
  const level = doneCount >= DARUMA_TASKS.length ? 3 : doneCount >= 2 ? 2 : 1;
  const badge = makeBadge("annual", `yr-${year}-daruma`, `${year} 年度挑戰`, "完成這一年的參拜挑戰", year, level,
    yearRecs.length ? 1 : 0, 1, yearRecs[0]?.date || "", { kind: "daruma", levelUp: true, year });
  // 下一級還要完成幾項（已是雙眼時為 0）
  const nextNeed = level === 1 ? 2 - doneCount : level === 2 ? DARUMA_TASKS.length - doneCount : 0;
  return { ...badge, daruma: { tasks, doneCount, nextNeed } };
}

// 依門檻升級的年度徽章。dates：每多一個單位（枚、縣、季…）的達成日期，依日期排序；
// thresholds：各等級的門檻，第一個門檻就是解鎖條件
function buildTiered(year, key, name, desc, glyph, kind, unit, dates, thresholds) {
  const current = dates.length;
  const level = thresholds.filter((t) => current >= t).length;
  const next = thresholds[level] ?? null;
  // 卡片名稱前面加年份（例如「2026 年度足跡」），切換年份或放上名片時一看就知道是哪一年
  const badge = makeBadge("annual", `yr-${year}-${key}`, `${year} ${name}`, desc, glyph, Math.max(level, 1),
    current, thresholds[0], dates[thresholds[0] - 1] || "", { kind, levelUp: true, year, unit });
  return { ...badge, current, progress: { current, next, remaining: next === null ? 0 : next - current } };
}

// 每個「第一次出現」的日期（例如每個縣第一次參拜），依日期排序
function firstDatesBy(yearRecs, keyOf) {
  const first = new Map();
  yearRecs.forEach((x) => {
    const k = keyOf(x);
    if (k && !first.has(k)) first.set(k, x.date);
  });
  return [...first.values()].sort();
}

// 某一年的 6 個徽章
function buildYear(year, data) {
  const { yearRecs } = data;
  return [
    buildDaruma(year, data),
    buildTiered(year, "count", "年度收集枚數", "這一年收集的御朱印枚數", year, "koban", "枚",
      yearRecs.map((x) => x.date), [3, 10, 20, 35, 50]),
    buildTiered(year, "foot", "年度足跡", "這一年走訪的都道府縣數", "跡", "kasa", "縣",
      firstDatesBy(yearRecs, (x) => x.r.prefecture), [3, 5, 10]),
    buildTiered(year, "season", "年度四季", "這一年在幾個季節參拜過（冬季算 1、2、12 月）", "季", "sakura4", "季",
      firstDatesBy(yearRecs, (x) => seasonOf(x.date)), [1, 2, 3, 4]),
    buildTiered(year, "shrine", "年度神社巡禮者", "這一年收集神社・神宮的御朱印", "社", "toro", "枚",
      yearRecs.filter((x) => x.kind === "shrine").map((x) => x.date), [5, 10, 20]),
    buildTiered(year, "temple", "年度古剎巡禮者", "這一年收集寺院的御朱印", "寺", "toro", "枚",
      yearRecs.filter((x) => x.kind === "temple").map((x) => x.date), [5, 10, 20])
  ];
}

// 所有年份的年度紀念：[{ year, badges }]，新的年份在前；今年即使還沒參拜也列出來當目標
export function buildAnnualYears(ctx, routes, thisYear) {
  const years = [...new Set([...ctx.byYear.keys(), thisYear])].sort().reverse();
  // 年份 → 第一次參拜落在那年的社寺（每間取第一筆紀錄，依日期排序）
  const firstVisitByYear = groupByYear(ctx.shrineGroups
    .map((g) => g.items[0])
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
  return years.map((year) => ({
    year,
    badges: buildYear(year, {
      yearRecs: ctx.byYear.get(year) || [],
      firstVisitInYear: firstVisitByYear.get(year) || [],
      routes
    })
  }));
}
