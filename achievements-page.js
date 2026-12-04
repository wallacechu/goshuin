// 成就頁畫面：分類區塊與徽章卡片、年度紀念的年份切換、蓋章動畫（自動播放開關、點卡片重播）
// （徽章的定義與計算在 achievements.js／achievements-annual.js，印面在 achievements-emblem.js，名片上的展示徽章在 social.js）
//
// 呈現原則（F-11）：不顯示等級名稱與等級圖例，讓使用者自己發現印面的變化；進度只寫「再 N 枚升下一級」。
// 同一系列還沒解鎖的徽章只露出下一個，更後面的顯示「？？？」。

import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
import { isAdmin } from "./shared.js";
import { openModal } from "./ui.js";
import { BADGE_CATEGORIES, computeMySummary } from "./achievements.js";
import { badgeEmblemHtml } from "./achievements-emblem.js";

// 建立「成就頁」模組。回傳 renderAchievements（資料變動、切到成就頁時呼叫）
export function createAchievementsPageModule() {
  // 「已看過的解鎖徽章」存在這台裝置，用來決定哪些徽章要播蓋章動畫
  function seenBadgesKey() {
    return `goshuin_seen_badges_${state.currentAuthUser?.uid || ""}`;
  }
  function loadSeenBadges() {
    try {
      const raw = localStorage.getItem(seenBadgesKey());
      return raw ? new Set(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }
  function saveSeenBadges(ids) {
    try {
      localStorage.setItem(seenBadgesKey(), JSON.stringify(ids));
    } catch {
      // 無痕模式等情況存不了，只是不播動畫，不影響功能
    }
  }

  // 「新解鎖時自動播放蓋章動畫」的開關，存在這台裝置（預設開啟）
  const STAMP_ANIM_KEY = "goshuin_stamp_animation";
  function isStampAnimationOn() {
    try {
      return localStorage.getItem(STAMP_ANIM_KEY) !== "off";
    } catch {
      return true;
    }
  }
  window.toggleStampAnimation = function (on) {
    try {
      localStorage.setItem(STAMP_ANIM_KEY, on ? "on" : "off");
    } catch {
      // 存不了就只在這次有效
    }
  };

  // 點已解鎖的徽章卡片：重播一次蓋章動畫（不受開關影響）
  window.replayBadgeStamp = function (cardEl) {
    const emblem = cardEl?.querySelector(".emblem");
    if (!emblem) return;
    emblem.classList.remove("just-unlocked");
    void emblem.offsetWidth; // 讓瀏覽器重新開始動畫
    emblem.classList.add("just-unlocked");
  };

  // 「徽章說明」視窗（內容直接寫在 index.html 的 #badgeInfoModal）
  window.openBadgeInfoModal = function () {
    openModal("badgeInfoModal");
  };

  // 年度紀念目前選的年份（空字串＝今年）
  let selectedYear = "";
  window.selectAnnualYear = function (year) {
    selectedYear = String(year);
    renderAchievements();
  };

  // 記成「看過」的鍵：等級會變的徽章（年度紀念、巡禮路線）連等級一起記，升級時也會播蓋章動畫
  const seenKey = (b) => (b.levelUp ? `${b.id}@${b.level}` : b.id);

  const progressBarHtml = (current, threshold) => {
    const pct = Math.min(100, Math.round((current / (threshold || 1)) * 100));
    return `<div class="ach-progress-bar"><div class="ach-progress-fill" style="width:${pct}%;"></div></div>`;
  };
  const noteHtml = (text) => `<div class="ach-next">${escapeHtml(text)}</div>`;
  const dateHtml = (b, suffix = "達成") => `<div class="ach-date">${b.unlockedAt ? `${escapeHtml(b.unlockedAt)} ${suffix}` : "已達成"}</div>`;

  // 一般徽章：已解鎖顯示日期；未解鎖顯示進度條與「再 N 枚解鎖」
  function normalCardParts(b) {
    if (b.unlocked) return { pill: "已解鎖", footer: dateHtml(b) };
    const left = b.threshold - b.current;
    return {
      pill: `${b.current}/${b.threshold}`,
      footer: progressBarHtml(b.current, b.threshold) + (b.unit ? noteHtml(`再 ${left} ${b.unit}解鎖`) : "")
    };
  }

  // 巡禮路線：參拜第 1 站就有繪馬（可展示），整條走完才算解鎖；之後二巡、三巡只換樣子
  function routeCardParts(b) {
    const r = b.route;
    if (!r.stops) return { pill: "0 站", footer: noteHtml("這條路線還沒有站點") };
    let next = "已達最高等級";
    if (!r.done) next = "參拜任 1 站就能拿到";
    else if (b.level < r.maxLevel) next = `再 ${r.nextRemaining} 站升下一級`;
    if (b.unlocked) return { pill: "已解鎖", footer: dateHtml(b) + noteHtml(next) };
    return { pill: `${r.done}/${r.stops} 站`, footer: progressBarHtml(r.done, r.stops) + noteHtml(next) };
  }

  // 年度紀念（小判、菅笠、櫻花、石燈籠）：當年的數量與下一級還差多少
  function tieredCardParts(b) {
    const p = b.progress;
    let next = "已達最高等級";
    if (!b.unlocked) next = `再 ${p.remaining} ${b.unit}解鎖`;
    else if (p.next !== null) next = `再 ${p.remaining} ${b.unit}升下一級`;
    const bar = p.next !== null ? progressBarHtml(p.current, p.next) : "";
    return { pill: `${p.current} ${b.unit}`, footer: (b.unlocked ? dateHtml(b) : "") + bar + noteHtml(next) };
  }

  // 年度挑戰（達磨）：4 項打勾清單
  function darumaCardParts(b) {
    const d = b.daruma;
    const list = `<ul class="ach-task-list">${d.tasks.map((t) => `
      <li class="${t.date ? "done" : ""}"><span class="ach-task-mark">${t.date ? "✓" : "○"}</span>
        <span><b>${escapeHtml(t.name)}</b>：${escapeHtml(t.desc)}</span></li>`).join("")}</ul>`;
    if (!b.unlocked) return { pill: "尚未參拜", footer: list + noteHtml(`${b.year} 年參拜一次就能得到`) };
    const next = d.nextNeed ? `再完成 ${d.nextNeed} 項升下一級` : "這一年的挑戰全部完成！";
    return { pill: `${d.doneCount}/${d.tasks.length} 項`, footer: list + dateHtml(b, "首次參拜") + noteHtml(next) };
  }

  // 一張徽章卡片：印面 + 名稱 + 說明 + 解鎖日期或進度。
  // concealed：同一系列更後面的徽章，名稱與條件都先不透露
  function badgeCardHtml(b, fresh, concealed = false) {
    const secret = (b.hidden && !b.unlocked) || concealed;
    // 隱藏成就未解鎖時，一般成員只看到「？？？」；管理員可以看到條件（方便說明與確認）
    const adminPeek = b.hidden && !b.unlocked && isAdmin();
    const name = secret ? "？？？" : b.name;
    let desc = b.desc;
    if (concealed) desc = "解鎖上一個後揭曉";
    else if (adminPeek) desc = `（管理員可見）${b.name}：${b.desc}`;
    else if (secret) desc = "達成特定條件後揭曉";

    let parts;
    if (secret) parts = { pill: concealed ? "？" : "隱藏", footer: "" };
    else if (b.daruma) parts = darumaCardParts(b);
    else if (b.progress) parts = tieredCardParts(b);
    else if (b.route) parts = routeCardParts(b);
    else parts = normalCardParts(b);

    const classes = ["ach-badge-card", b.unlocked ? "unlocked" : "", b.showcasable && !b.unlocked ? "partial" : "", b.daruma ? "wide" : ""];
    return `
      <div class="${classes.filter(Boolean).join(" ")}" ${b.unlocked ? `onclick="replayBadgeStamp(this)" title="點一下重播蓋章動畫"` : ""}>
        ${badgeEmblemHtml({ ...b, secret: concealed }, { locked: !b.showcasable, fresh })}
        <div class="ach-badge-body">
          <div class="ach-badge-top">
            <span class="ach-badge-name">${escapeHtml(name)}</span>
            <span class="ach-status-pill">${parts.pill}</span>
          </div>
          <div class="ach-desc ${adminPeek ? "ach-desc-admin" : ""}">${escapeHtml(desc)}</div>
          ${parts.footer}
        </div>
      </div>
    `;
  }

  // 一般分類的卡片：同一系列只露出下一個還沒解鎖的
  function sectionCardsHtml(badges, freshIds) {
    const revealed = new Set();
    return badges.map((b) => {
      let concealed = false;
      if (b.series && !b.unlocked) {
        concealed = revealed.has(b.series);
        revealed.add(b.series);
      }
      return badgeCardHtml(b, freshIds.has(seenKey(b)), concealed);
    }).join("");
  }

  // 年度紀念區塊：年份按鈕＋選定年份的 6 個徽章
  function annualSectionHtml(cat, summary, freshIds) {
    const years = summary.annualYears;
    if (!years.length) return "";
    const current = years.find((y) => y.year === selectedYear) || years.find((y) => y.year === summary.thisYear) || years[0];
    const done = current.badges.filter((b) => b.unlocked).length;
    const buttons = years.map((y) => `
      <button type="button" class="ach-year-btn ${y === current ? "active" : ""}" aria-pressed="${y === current}"
        onclick="selectAnnualYear('${escapeJs(y.year)}')">${escapeHtml(y.year)}</button>`).join("");
    return `
      <div class="ach-section-card">
        <div class="ach-section-head">
          <h2 class="ach-section-title cat-${cat.key}">${escapeHtml(cat.title)}</h2>
          <span class="ach-section-count">${escapeHtml(current.year)}・${done} / ${current.badges.length}</span>
        </div>
        <p class="ach-section-sub">${escapeHtml(cat.sub)}</p>
        <div class="ach-year-tabs">${buttons}</div>
        <div class="ach-grid">${current.badges.map((b) => badgeCardHtml(b, freshIds.has(seenKey(b)))).join("")}</div>
      </div>
    `;
  }

  // 渲染成就頁：上方統計 + 各分類徽章區塊
  function renderAchievements() {
    if (!state.currentAuthUser) return;
    const summary = computeMySummary();

    document.getElementById("achUnlockedCount").textContent = `${summary.unlockedCount} / ${summary.totalBadgeCount}`;
    document.getElementById("achMaxRepeat").textContent = `${summary.maxRepeat} 次`;
    document.getElementById("achCompletedRoutes").textContent = `${summary.completedRoutesCount} 條`;

    const container = document.getElementById("achSections");
    if (!container) return;

    // 只有正在看成就頁時才播動畫並記為已看過（在別頁時資料更新不算看過）。
    // 這台裝置第一次開成就頁時，把目前已解鎖的全部記為已看過，不一次播一大堆動畫。
    const pageActive = document.getElementById("pageAchievements")?.classList.contains("active");
    const unlockedIds = summary.allBadges.filter((b) => b.unlocked).map(seenKey);
    const seen = pageActive ? loadSeenBadges() : null;
    // 動畫關閉時一樣記為已看過，之後再打開不會一次補播
    const freshIds = new Set(seen && isStampAnimationOn() ? unlockedIds.filter((id) => !seen.has(id)) : []);
    if (pageActive) saveSeenBadges(unlockedIds);

    const animToggle = document.getElementById("achAnimToggle");
    if (animToggle) animToggle.checked = isStampAnimationOn();

    container.innerHTML = BADGE_CATEGORIES.map((cat) => {
      if (cat.key === "annual") return annualSectionHtml(cat, summary, freshIds);
      const badges = summary.sections[cat.key] || [];
      if (!badges.length) return "";
      const done = badges.filter((b) => b.unlocked).length;
      return `
        <div class="ach-section-card">
          <div class="ach-section-head">
            <h2 class="ach-section-title cat-${cat.key}">${escapeHtml(cat.title)}</h2>
            <span class="ach-section-count">${done} / ${badges.length}</span>
          </div>
          <p class="ach-section-sub">${escapeHtml(cat.sub)}</p>
          <div class="ach-grid">${sectionCardsHtml(badges, freshIds)}</div>
        </div>
      `;
    }).join("");
  }

  return { renderAchievements };
}
