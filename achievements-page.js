// 成就頁畫面：分類區塊與徽章卡片、蓋章動畫（自動播放開關、點卡片重播）
// （徽章的定義與計算在 achievements.js，名片上的展示徽章在 social.js）

import { state } from "./state.js";
import { escapeHtml } from "./utils.js";
import { isAdmin } from "./shared.js";
import { BADGE_CATEGORIES, computeMySummary, badgeEmblemHtml } from "./achievements.js";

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

  // 一張徽章卡片：印面 + 名稱 + 說明 + 解鎖日期或進度條；隱藏成就未解鎖時不透露內容
  function badgeCardHtml(b, fresh) {
    const secret = b.hidden && !b.unlocked;
    // 隱藏成就未解鎖時，一般成員只看到「？？？」；管理員可以看到條件（方便說明與確認）
    const adminPeek = secret && isAdmin();
    const name = secret ? "？？？" : b.name;
    const desc = adminPeek
      ? `（管理員可見）${b.name}：${b.desc}`
      : secret ? "達成特定條件後揭曉" : b.desc;
    const pill = b.unlocked ? "已解鎖" : secret ? "隱藏" : `${b.current}/${b.threshold}`;
    const pct = Math.min(100, Math.round((b.current / (b.threshold || 1)) * 100));
    const footer = b.unlocked
      ? `<div class="ach-date">${b.unlockedAt ? `${escapeHtml(b.unlockedAt)} 達成` : "已達成"}</div>`
      : secret
        ? ""
        : `<div class="ach-progress-bar"><div class="ach-progress-fill" style="width:${pct}%;"></div></div>`;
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
    const unlockedIds = summary.allBadges.filter((b) => b.unlocked).map((b) => b.id);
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
          <div class="ach-grid">${badges.map((b) => badgeCardHtml(b, freshIds.has(b.id))).join("")}</div>
        </div>
      `;
    }).join("");
  }

  return { renderAchievements };
}
