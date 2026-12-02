// 成就與社群廣場模組：成就頁渲染（徽章計算在 achievements.js）、社群巡禮牆渲染、精選分享設定與照片預覽

import { db, doc, getDoc, setDoc, serverTimestamp } from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
import { BADGE_CATEGORIES, computeAchievementSummary, listUnlockedBadges, badgeEmblemHtml } from "./achievements.js";

// 建立「成就與社群」模組：徽章、社群廣場、精選分享、公開巡禮資料同步。
export function createSocialModule(deps) {
  // 只剩「定義在 app.js 的函式」需要傳入（共 2 項）
  const { getAllRoutes, closeModal } = deps;

  // 精選照片選「不顯示照片」時存入的特殊值（存在 featuredRecordId / featuredBookId）
  const HIDDEN_PHOTO = "__hidden__";
  // 名片上最多展示幾個徽章
  const MAX_SHOWCASE_BADGES = 3;

  // 編輯視窗中目前勾選的展示徽章 id（依點選順序，也是名片上的顯示順序）
  let pickedShowcaseBadgeIds = [];

  // 計算目前登入者自己的徽章（自己的紀錄與帳本）
  function getMySummary() {
    const { records, books, currentAuthUser } = state;
    const uid = currentAuthUser?.uid;
    const myRecs = records.filter((r) => r.ownerUid === uid);
    const myBooks = books.filter((b) => b.ownerUid === uid);
    return computeAchievementSummary(myRecs, myBooks, getAllRoutes());
  }

  // 比對名片欄位是否相同（展示徽章是陣列，用 JSON 字串比對）
  function sameProfileValue(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // 立即將目前使用者的公開巡禮統計與精選照片寫入 public_profiles
  async function syncMyPublicProfileNow(overridePatch = null) {
    const { currentAuthUser, currentUserProfile, records, books } = state;
    if (!currentAuthUser) return;

    const myRecs = records.filter((r) => r.ownerUid === currentAuthUser.uid);
    const myBooks = books.filter((b) => b.ownerUid === currentAuthUser.uid);
    const summary = computeAchievementSummary(myRecs, myBooks, getAllRoutes());
    const prefsSet = new Set(myRecs.map((r) => r.prefecture).filter(Boolean));

    const profDocRef = doc(db, "public_profiles", currentAuthUser.uid);
    const existingSnap = await getDoc(profDocRef);
    const prev = existingSnap.exists() ? existingSnap.data() : {};

    let featuredRecordId = prev.featuredRecordId || "";
    let featuredBookId = prev.featuredBookId || "";
    let bio = typeof prev.bio === "string" ? prev.bio : "";
    let showcaseBadgeIds = Array.isArray(prev.showcaseBadgeIds) ? prev.showcaseBadgeIds : [];

    if (overridePatch) {
      if ("bio" in overridePatch) bio = overridePatch.bio;
      if ("featuredRecordId" in overridePatch) featuredRecordId = overridePatch.featuredRecordId;
      if ("featuredBookId" in overridePatch) featuredBookId = overridePatch.featuredBookId;
      if ("showcaseBadgeIds" in overridePatch) showcaseBadgeIds = overridePatch.showcaseBadgeIds;
    }

    // 精選照片：選「不顯示照片」就不放照片；選「不指定」或原本那張已不存在時，自動用第一張／第一本
    const photoRecs = myRecs.filter((r) => Boolean(r.photoUrl));
    const recHidden = featuredRecordId === HIDDEN_PHOTO;
    const featuredRec = recHidden
      ? null
      : photoRecs.find((r) => r.id === featuredRecordId) || photoRecs[0] || null;

    const coverBooks = myBooks.filter((b) => Boolean(b.coverUrl));
    const bookHidden = featuredBookId === HIDDEN_PHOTO;
    const featuredBook = bookHidden
      ? null
      : coverBooks.find((b) => b.id === featuredBookId) || coverBooks[0] || null;

    // 展示徽章：保留使用者的選擇（最多 3 個），名片上只放目前仍解鎖的徽章。
    // 名稱、分類、印面文字與等級一起存進名片，別人的畫面不必重算徽章。
    showcaseBadgeIds = showcaseBadgeIds.filter((id) => typeof id === "string").slice(0, MAX_SHOWCASE_BADGES);
    const unlockedBadges = listUnlockedBadges(summary);
    const showcaseBadges = showcaseBadgeIds
      .map((id) => unlockedBadges.find((b) => b.id === id))
      .filter(Boolean);

    // 先組出「這次要寫入的內容」（不含 updatedAt），
    // 若和雲端上現有內容每個欄位都一樣，就不重複寫入，省下不必要的 Firestore 寫入，
    // 也避免社群廣場多觸發一次即時更新。
    const nextProfile = {
      uid: currentAuthUser.uid,
      displayName: currentUserProfile.displayName || "旅人",
      role: currentUserProfile.role || "member",
      bio,
      goshuinCount: summary.totalCount,
      prefectureCount: prefsSet.size,
      badgeCount: summary.unlockedCount,
      totalBadgeCount: summary.totalBadgeCount,
      completedRoutesCount: summary.completedRoutesCount,
      featuredRecordId: recHidden ? HIDDEN_PHOTO : featuredRec ? featuredRec.id : "",
      featuredRecordName: featuredRec ? featuredRec.shrineName : "",
      featuredRecordDate: featuredRec ? featuredRec.visitDate || "" : "",
      featuredRecordPhotoUrl: featuredRec ? featuredRec.photoUrl : "",
      featuredBookId: bookHidden ? HIDDEN_PHOTO : featuredBook ? featuredBook.id : "",
      featuredBookName: featuredBook ? featuredBook.name : "",
      featuredBookCoverUrl: featuredBook ? featuredBook.coverUrl : "",
      showcaseBadgeIds,
      showcaseBadges
    };

    // 雲端已有文件，且每個欄位都相同 → 不需要更新
    const unchanged = existingSnap.exists() &&
      Object.keys(nextProfile).every((key) => sameProfileValue(prev[key], nextProfile[key]));
    if (unchanged) return;

    await setDoc(
      profDocRef,
      { ...nextProfile, updatedAt: serverTimestamp() },
      { merge: true }
    );
  }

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
    const adminPeek = secret && state.currentUserProfile.role === "admin";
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
    const summary = getMySummary();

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

  // 渲染社群成員公開巡禮展示卡片
  function renderCommunityShowcase() {
    const { publicProfiles, currentAuthUser } = state;
    const grid = document.getElementById("communityProfilesGrid");
    if (!grid) return;

    if (!publicProfiles.length) {
      grid.innerHTML = `<div class="ach-section-card" style="grid-column:1/-1; color:var(--muted); font-size:13px;">目前尚無公開巡禮成員資料，登入並收集御朱印後將自動出現在此。</div>`;
      return;
    }

    grid.innerHTML = publicProfiles.map((p) => {
      const isMe = p.uid === currentAuthUser?.uid;
      const name = p.displayName || "旅人";
      const initial = name.slice(0, 1).toUpperCase();
      const roleText = p.role === "admin" ? "管理員" : "巡禮成員";
      const badgeCount = Number(p.badgeCount || 0);
      const totalBadges = Number(p.totalBadgeCount || 0);
      const routesDone = Number(p.completedRoutesCount || 0);
      const goshuinCount = Number(p.goshuinCount || 0);

      // 選了「不顯示照片」的那一格整個不顯示
      const recHidden = p.featuredRecordId === HIDDEN_PHOTO;
      const bookHidden = p.featuredBookId === HIDDEN_PHOTO;

      const recPhotoHtml = p.featuredRecordPhotoUrl
        ? `<img src="${escapeHtml(p.featuredRecordPhotoUrl)}" class="showcase-photo" alt="${escapeHtml(p.featuredRecordName || "御朱印")}" onclick="openPublicPhotoPreview('${escapeJs(name)} 的御朱印：${escapeJs(p.featuredRecordName || "")}', '${escapeJs(p.featuredRecordDate || "")}', '${escapeJs(p.featuredRecordPhotoUrl)}')" />`
        : `<div class="showcase-photo-empty">尚未分享御朱印照片</div>`;

      const bookPhotoHtml = p.featuredBookCoverUrl
        ? `<img src="${escapeHtml(p.featuredBookCoverUrl)}" class="showcase-photo" alt="${escapeHtml(p.featuredBookName || "御朱印帳")}" onclick="openPublicPhotoPreview('${escapeJs(name)} 的御朱印帳：${escapeJs(p.featuredBookName || "")}', '御朱印帳封面分享', '${escapeJs(p.featuredBookCoverUrl)}')" />`
        : `<div class="showcase-photo-empty">尚未分享御朱印帳封面</div>`;

      const mediaBoxes = [];
      if (!recHidden) {
        mediaBoxes.push(`
            <div class="showcase-media-box">
              <div class="showcase-media-label">精選御朱印</div>
              ${recPhotoHtml}
              <div class="showcase-caption">${escapeHtml(p.featuredRecordName || "—")}</div>
              <div class="showcase-subcaption">${escapeHtml(p.featuredRecordDate || "")}</div>
            </div>`);
      }
      if (!bookHidden) {
        mediaBoxes.push(`
            <div class="showcase-media-box">
              <div class="showcase-media-label">精選御朱印帳</div>
              ${bookPhotoHtml}
              <div class="showcase-caption">${escapeHtml(p.featuredBookName || "—")}</div>
              <div class="showcase-subcaption">${p.featuredBookCoverUrl ? "點圖放大檢視" : ""}</div>
            </div>`);
      }
      const mediaHtml = mediaBoxes.length
        ? `<div class="showcase-media-grid ${mediaBoxes.length === 1 ? "single" : ""}">${mediaBoxes.join("")}</div>`
        : "";

      // 展示徽章（最多 3 個，名稱與顏色在同步時已存進名片）
      const shownBadges = Array.isArray(p.showcaseBadges) ? p.showcaseBadges.slice(0, MAX_SHOWCASE_BADGES) : [];
      const badgesHtml = shownBadges.length
        ? `<div class="showcase-badges">${shownBadges.map((b) => `
            <div class="showcase-badge-chip" title="${escapeHtml(b.name || "")}">
              ${badgeEmblemHtml(b, { small: true })}
              <span class="showcase-badge-name">${escapeHtml(b.name || "")}</span>
            </div>`).join("")}</div>`
        : "";

      return `
        <div class="member-showcase-card ${isMe ? "is-me" : ""}">
          <div class="showcase-header">
            <div style="display:flex; align-items:center; gap:10px; min-width:0;">
              <div class="showcase-avatar">${escapeHtml(initial)}</div>
              <div style="min-width:0;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <strong style="font-size:15px;">${escapeHtml(name)}</strong>
                  <span class="role-badge ${p.role === "admin" ? "admin" : ""}">${roleText}</span>
                  ${isMe ? `<span class="tag">我自己</span>` : ""}
                </div>
                <div style="font-size:12px; color:var(--muted); margin-top:2px;">${escapeHtml(p.bio || "正在日本各地收集御朱印與巡禮徽章。")}</div>
              </div>
            </div>
            ${isMe ? `<button type="button" class="btn-secondary" style="padding:4px 8px; font-size:11px; flex-shrink:0;" onclick="openShowcaseEditModal()">編輯</button>` : ""}
          </div>

          ${badgesHtml}

          <div class="showcase-stats">
            <div>
              <div class="showcase-stat-num">${badgeCount}${totalBadges ? `/${totalBadges}` : ""}</div>
              <div class="showcase-stat-lbl">解鎖徽章</div>
            </div>
            <div>
              <div class="showcase-stat-num">${routesDone} 條</div>
              <div class="showcase-stat-lbl">達成路線</div>
            </div>
            <div>
              <div class="showcase-stat-num">${goshuinCount} 枚</div>
              <div class="showcase-stat-lbl">收集御朱印</div>
            </div>
          </div>

          ${mediaHtml}
        </div>
      `;
    }).join("");
  }

  // 掛載 HTML inline 事件會呼叫的社群與照片預覽相關 window 函式
  window.openPublicPhotoPreview = function (title, subtitle, photoUrl) {
    if (!photoUrl) return;
    document.getElementById("detailTitle").textContent = title || "精選分享照片";
    document.getElementById("detailContent").innerHTML = `
      <img src="${escapeHtml(photoUrl)}" class="detail-img" alt="${escapeHtml(title || "照片")}" />
      <p style="margin:6px 0; color:var(--muted); font-size:13px;">${escapeHtml(subtitle || "")}</p>
    `;
    document.getElementById("detailFooterActions").style.display = "none";
    document.getElementById("detailModal").classList.add("open");
  };

  // 開啟「編輯我的精選分享」視窗：帶入目前簡介、展示徽章，並列出可選的精選御朱印與帳本封面
  window.openShowcaseEditModal = async function () {
    const { currentAuthUser, records, books } = state;
    if (!currentAuthUser) return;

    const myRecsWithPhoto = records.filter((r) => r.ownerUid === currentAuthUser.uid && Boolean(r.photoUrl));
    const myBooksWithCover = books.filter((b) => b.ownerUid === currentAuthUser.uid && Boolean(b.coverUrl));

    const profSnap = await getDoc(doc(db, "public_profiles", currentAuthUser.uid));
    const prof = profSnap.exists() ? profSnap.data() : {};

    document.getElementById("showcaseBioInput").value = prof.bio || "";

    // 只帶入目前仍解鎖的徽章（已失效的選擇不列出，存檔後就會拿掉）
    const unlockedIds = new Set(getMyUnlockedBadges().map((b) => b.id));
    pickedShowcaseBadgeIds = (Array.isArray(prof.showcaseBadgeIds) ? prof.showcaseBadgeIds : [])
      .filter((id) => unlockedIds.has(id))
      .slice(0, MAX_SHOWCASE_BADGES);
    renderShowcaseBadgePicker();

    const recSel = document.getElementById("showcaseRecordSelect");
    recSel.innerHTML = `<option value="">（不指定／自動選第一張）</option><option value="${HIDDEN_PHOTO}">（不顯示照片）</option>`;
    myRecsWithPhoto.forEach((r) => {
      recSel.add(new Option(`${r.shrineName}（${r.visitDate || ""}）`, r.id));
    });
    recSel.value = prof.featuredRecordId || (myRecsWithPhoto[0]?.id || "");
    // 原本選的那筆已刪除或沒照片時，退回「不指定」
    if (recSel.selectedIndex < 0) recSel.value = "";

    const bookSel = document.getElementById("showcaseBookSelect");
    bookSel.innerHTML = `<option value="">（不指定／自動選第一本）</option><option value="${HIDDEN_PHOTO}">（不顯示照片）</option>`;
    myBooksWithCover.forEach((b) => {
      bookSel.add(new Option(b.name, b.id));
    });
    bookSel.value = prof.featuredBookId || (myBooksWithCover[0]?.id || "");
    if (bookSel.selectedIndex < 0) bookSel.value = "";

    window.updateShowcasePreview();
    document.getElementById("showcaseEditModal").classList.add("open");
  };

  // 目前登入者已解鎖的徽章
  function getMyUnlockedBadges() {
    return listUnlockedBadges(getMySummary());
  }

  // 畫出「展示徽章」選擇區：已解鎖的徽章都列出來，最多選 3 個，選滿後其他的不能按
  function renderShowcaseBadgePicker() {
    const wrap = document.getElementById("showcaseBadgePicker");
    const countEl = document.getElementById("showcaseBadgeCount");
    if (!wrap) return;

    const unlocked = getMyUnlockedBadges();
    if (countEl) countEl.textContent = `已選 ${pickedShowcaseBadgeIds.length} / ${MAX_SHOWCASE_BADGES}`;

    if (!unlocked.length) {
      wrap.innerHTML = `<div class="badge-picker-empty">尚未解鎖任何徽章，收集御朱印後就能選擇展示。</div>`;
      return;
    }

    const isFull = pickedShowcaseBadgeIds.length >= MAX_SHOWCASE_BADGES;
    wrap.innerHTML = unlocked.map((b) => {
      const order = pickedShowcaseBadgeIds.indexOf(b.id);
      const picked = order >= 0;
      const disabled = !picked && isFull;
      return `
        <button type="button" class="badge-pick ${picked ? "picked" : ""}" aria-pressed="${picked}"
          ${disabled ? "disabled" : ""} onclick="toggleShowcaseBadge('${escapeJs(b.id)}')" title="${escapeHtml(b.name)}">
          ${badgeEmblemHtml(b, { small: true })}
          <span class="badge-pick-name">${escapeHtml(b.name)}</span>
          ${picked ? `<span class="badge-pick-order">${order + 1}</span>` : ""}
        </button>
      `;
    }).join("");
  }

  // 點選／取消展示徽章（點選順序就是名片上的顯示順序）
  window.toggleShowcaseBadge = function (badgeId) {
    const idx = pickedShowcaseBadgeIds.indexOf(badgeId);
    if (idx >= 0) {
      pickedShowcaseBadgeIds.splice(idx, 1);
    } else if (pickedShowcaseBadgeIds.length < MAX_SHOWCASE_BADGES) {
      pickedShowcaseBadgeIds.push(badgeId);
    }
    renderShowcaseBadgePicker();
  };

  // 切換精選下拉選單時，更新視窗內的照片預覽
  window.updateShowcasePreview = function () {
    const { currentAuthUser, records, books } = state;
    const myRecsWithPhoto = records.filter((r) => r.ownerUid === currentAuthUser?.uid && Boolean(r.photoUrl));
    const myBooksWithCover = books.filter((b) => b.ownerUid === currentAuthUser?.uid && Boolean(b.coverUrl));

    const selRecId = document.getElementById("showcaseRecordSelect").value;
    const selBookId = document.getElementById("showcaseBookSelect").value;

    const hiddenHtml = `<div class="showcase-photo-empty">不在巡禮廣場顯示</div>`;

    if (selRecId === HIDDEN_PHOTO) {
      document.getElementById("showcaseRecPreviewWrap").innerHTML = hiddenHtml;
    } else {
      const chosenRec = myRecsWithPhoto.find((r) => r.id === selRecId) || myRecsWithPhoto[0] || null;
      document.getElementById("showcaseRecPreviewWrap").innerHTML = chosenRec
        ? `<img src="${escapeHtml(chosenRec.photoUrl)}" class="showcase-photo" alt="${escapeHtml(chosenRec.shrineName)}" /><div class="showcase-caption">${escapeHtml(chosenRec.shrineName)}</div>`
        : `<div class="showcase-photo-empty">尚無含照片的御朱印紀錄</div>`;
    }

    if (selBookId === HIDDEN_PHOTO) {
      document.getElementById("showcaseBookPreviewWrap").innerHTML = hiddenHtml;
    } else {
      const chosenBook = myBooksWithCover.find((b) => b.id === selBookId) || myBooksWithCover[0] || null;
      document.getElementById("showcaseBookPreviewWrap").innerHTML = chosenBook
        ? `<img src="${escapeHtml(chosenBook.coverUrl)}" class="showcase-photo" alt="${escapeHtml(chosenBook.name)}" /><div class="showcase-caption">${escapeHtml(chosenBook.name)}</div>`
        : `<div class="showcase-photo-empty">尚無含封面的御朱印帳</div>`;
    }
  };

  // 儲存精選分享設定（簡介、展示徽章、精選御朱印、精選帳本），並同步到公開巡禮資料
  window.saveMyShowcaseSettings = async function (event) {
    event.preventDefault();
    const { currentAuthUser } = state;
    if (!currentAuthUser) return;

    const btn = document.getElementById("saveShowcaseBtn");
    btn.disabled = true;
    btn.textContent = "儲存中...";

    try {
      const bio = document.getElementById("showcaseBioInput").value.trim();
      const featuredRecordId = document.getElementById("showcaseRecordSelect").value;
      const featuredBookId = document.getElementById("showcaseBookSelect").value;
      const showcaseBadgeIds = pickedShowcaseBadgeIds.slice(0, MAX_SHOWCASE_BADGES);

      await syncMyPublicProfileNow({ bio, featuredRecordId, featuredBookId, showcaseBadgeIds });
      closeModal("showcaseEditModal");
    } catch (err) {
      alert(`儲存精選分享失敗：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "儲存並公開分享";
    }
  };

  return {
    syncMyPublicProfileNow,
    renderAchievements,
    renderCommunityShowcase
  };
}
