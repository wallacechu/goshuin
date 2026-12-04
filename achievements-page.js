// 成就頁畫面：分類區塊與徽章卡片、蓋章動畫（自動播放開關、點卡片重播）、徽章等級說明視窗
// （徽章的定義與計算在 achievements.js，名片上的展示徽章在 social.js）

import { state } from "./state.js";
import { escapeHtml } from "./utils.js";
import { isAdmin } from "./shared.js";
import { openModal } from "./ui.js";
import { BADGE_CATEGORIES, LEVEL_NAMES, ANNUAL_LEVELS, computeMySummary, badgeEmblemHtml } from "./achievements.js";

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

  // 記成「看過」的鍵：等級會變的徽章（年度挑戰、年度紀念）連等級一起記，升級時也會播蓋章動畫
  const seenKey = (b) => (b.levelUp ? `${b.id}@${b.level}` : b.id);

  const progressBarHtml = (current, threshold) => {
    const pct = Math.min(100, Math.round((current / (threshold || 1)) * 100));
    return `<div class="ach-progress-bar"><div class="ach-progress-fill" style="width:${pct}%;"></div></div>`;
  };

  // 年度挑戰卡片的狀態標籤與下方內容：今年的進度、達成過的年份、離下一個等級還差幾年
  function yearlyCardParts(b) {
    const y = b.yearly;
    const pill = y.doneThisYear ? "今年 ✓" : `今年 ${b.current}/${b.threshold}`;
    let history = "還沒有達成過";
    if (y.years.length) {
      const next = y.yearsToNext ? `，再 ${y.yearsToNext} 年升${LEVEL_NAMES[b.level + 1]}` : "，已是最高等級";
      history = `達成年份：${y.years.join("、")}（共 ${y.years.length} 年${next}）`;
    }
    const footer = `${y.doneThisYear ? "" : progressBarHtml(b.current, b.threshold)}<div class="ach-yearly-history">${escapeHtml(history)}</div>`;
    return { pill, footer };
  }

  // 年度紀念卡片：當年收集枚數與完成的年度挑戰數、下一個等級的條件（兩條路擇一）
  function annualCardParts(b) {
    const a = b.annual;
    if (!b.unlocked) return { pill: "尚未參拜", footer: `<div class="ach-yearly-history">${escapeHtml(a.year)} 年參拜一次就能得到</div>` };
    const nextLv = b.level + 1;
    const goal = ANNUAL_LEVELS[nextLv];
    let next = "；當年的年度挑戰全部完成！";
    if (goal?.count) next = `；再收集 ${goal.count - a.count} 枚升${LEVEL_NAMES[nextLv]}`;
    else if (goal) next = `；再完成 ${(goal.challenges ?? a.challengeTotal) - a.challengesDone} 項年度挑戰升${LEVEL_NAMES[nextLv]}`;
    return {
      pill: `${a.count} 枚・${a.challengesDone}/${a.challengeTotal} 項`,
      footer: `<div class="ach-date">${escapeHtml(b.unlockedAt)} 首次參拜</div>
        <div class="ach-yearly-history">${escapeHtml(`這一年收集 ${a.count} 枚、完成 ${a.challengesDone} 項年度挑戰${next}`)}</div>`
    };
  }

  // 一張徽章卡片：印面 + 名稱 + 說明 + 解鎖日期或進度條；隱藏成就未解鎖時不透露內容
  function badgeCardHtml(b, fresh) {
    const secret = b.hidden && !b.unlocked;
    // 隱藏成就未解鎖時，一般成員只看到「？？？」；管理員可以看到條件（方便說明與確認）
    const adminPeek = secret && isAdmin();
    const name = secret ? "？？？" : b.name;
    const desc = adminPeek
      ? `（管理員可見）${b.name}：${b.desc}`
      : secret ? "達成特定條件後揭曉" : b.desc;
    let pill = b.unlocked ? "已解鎖" : secret ? "隱藏" : `${b.current}/${b.threshold}`;
    let footer = b.unlocked
      ? `<div class="ach-date">${b.unlockedAt ? `${escapeHtml(b.unlockedAt)} 達成` : "已達成"}</div>`
      : secret ? "" : progressBarHtml(b.current, b.threshold);
    if (b.yearly) ({ pill, footer } = yearlyCardParts(b));
    if (b.annual) ({ pill, footer } = annualCardParts(b));
    return `
      <div class="ach-badge-card ${b.unlocked ? "unlocked" : ""}" ${b.unlocked ? `onclick="replayBadgeStamp(this)" title="點一下重播蓋章動畫"` : ""}>
        ${badgeEmblemHtml(b, { locked: !b.unlocked, fresh })}
        <div class="ach-badge-body">
          <div class="ach-badge-top">
            <span class="ach-badge-name">${escapeHtml(name)}</span>
            <span class="ach-status-pill">${pill}</span>
          </div>
          <div class="ach-desc ${adminPeek ? "ach-desc-admin" : ""}">${escapeHtml(desc)}</div>
          ${footer}
        </div>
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
      const badges = summary.sections[cat.key] || [];
      if (!badges.length) return "";
      const done = badges.filter((b) => b.unlocked).length;
      return `
        <div class="ach-section-card">
          <div class="ach-section-head">
            <h2 class="ach-section-title">${escapeHtml(cat.title)}</h2>
            <span class="ach-section-count">${done} / ${badges.length}</span>
          </div>
          <p class="ach-section-sub">${escapeHtml(cat.sub)}</p>
          <div class="ach-grid">${badges.map((b) => badgeCardHtml(b, freshIds.has(seenKey(b)))).join("")}</div>
        </div>
      `;
    }).join("");
  }

  // 「徽章等級說明」視窗：三種等級的樣子，以及每一類的印面形狀與等級怎麼決定
  window.openBadgeLevelModal = function () {
    const body = document.getElementById("badgeLevelBody");
    if (!body) return;
    const thisYear = String(new Date().getFullYear());
    const sample = (cat, level, extra = {}) =>
      badgeEmblemHtml({ cat, glyph: cat === "annual" ? thisYear : "印", level }, extra);
    const levelSamples = [1, 2, 3].map((lv) => `
        <div class="level-sample">${sample("count", lv)}<span class="level-sample-label">${LEVEL_NAMES[lv]}</span></div>`).join("")
      + `<div class="level-sample">${sample("count", 1, { locked: true })}<span class="level-sample-label">未解鎖</span></div>`;
    // emblems：要顯示的 [分類, 等級] 印面（預設這一類的三個等級）
    const row = (catKey, title, rule, emblems = [1, 2, 3].map((lv) => [catKey, lv])) => `
        <div class="level-cat-row">
          <div class="level-cat-emblems">${emblems.map(([k, lv]) => sample(k, lv, { small: true })).join("")}</div>
          <div class="level-cat-text">
            <div class="level-cat-title">${escapeHtml(title)}</div>
            <div class="level-cat-rule">${escapeHtml(rule)}</div>
          </div>
        </div>`;
    // 等級依難度固定的分類合併成一列，只放第一類的印面當示意；
    // 只有一種樣式的分類也合併成一列，每類放一個印面
    const fixed = BADGE_CATEGORIES.filter((c) => c.fixedLevel);
    const single = BADGE_CATEGORIES.filter((c) => c.singleLevel);
    const rows = BADGE_CATEGORIES.map((cat) => {
      if (cat.fixedLevel) {
        return cat === fixed[0]
          ? row(cat.key, "其他累積型徽章", `${fixed.map((c) => c.title).join("、")}：依難度固定，越難的徽章等級越高`)
          : "";
      }
      if (cat.singleLevel) {
        return cat === single[0]
          ? row(cat.key, single.map((c) => c.title).join("・"),
            `每個徽章只有一種樣式：${single.map((c) => `${c.title}為${LEVEL_NAMES[c.singleLevel]}`).join("，")}`,
            single.map((c) => [c.key, c.singleLevel]))
          : "";
      }
      return row(cat.key, cat.title, cat.levelRule || "");
    }).join("");
    const specialSamples = [4, 5].map((lv) => `
        <div class="level-sample">${sample("annual", lv)}<span class="level-sample-label">${LEVEL_NAMES[lv]}</span></div>`).join("");
    body.innerHTML = `
      <p class="hint-text">每一類徽章有自己的印面形狀和顏色，等級分成三種：</p>
      <div class="level-samples">${levelSamples}</div>
      <p class="hint-text">「年度紀念」另有兩種特別等級：完成 8 項年度挑戰的錦框，以及當年全部完成的極彩。</p>
      <div class="level-samples">${specialSamples}</div>
      <h3 class="level-cat-heading">各類徽章的等級</h3>
      <div class="level-cat-list">${rows}</div>`;
    openModal("badgeLevelModal");
  };

  return { renderAchievements };
}
