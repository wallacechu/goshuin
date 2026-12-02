// 成就與社群廣場模組：負責徽章進度計算與渲染、社群巡禮牆渲染、精選分享設定與照片預覽

import { db, doc, getDoc, setDoc, serverTimestamp } from "./firebase.js";
import { CLASSIC_LANDMARKS, PRESET_SHRINES } from "./data.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
// 【同名社寺修正】用「名稱＋位置」判斷是不是同一間社寺
import { isSameShrineStrict, recordToPlace, getRouteStopPlaces, isStopCollected, recordMatchesShrine } from "./shared.js";

// 建立「成就與社群」模組：徽章、社群廣場、精選分享、公開巡禮資料同步。
export function createSocialModule(deps) {
  // 只剩「定義在 app.js 的函式」需要傳入（共 2 項）
  const { getAllRoutes, closeModal } = deps;

  // 精選照片選「不顯示照片」時存入的特殊值（存在 featuredRecordId / featuredBookId）
  const HIDDEN_PHOTO = "__hidden__";
  // 名片上最多展示幾個徽章
  const MAX_SHOWCASE_BADGES = 3;
  // 徽章顏色只接受這幾種，避免把雲端資料直接塞進 class
  const BADGE_TIERS = ["crimson", "indigo", "jade", "gold"];

  // 編輯視窗中目前勾選的展示徽章 id（依點選順序，也是名片上的顯示順序）
  let pickedShowcaseBadgeIds = [];

  // 計算指定紀錄集合的徽章解鎖進度與路線完成數
  function computeAchievementSummary(targetRecords) {
    const totalCount = targetRecords.length;
    // 【同名社寺修正】把紀錄依「同一間社寺」分組計數，同名不同縣的神社不會被算成同地多次參拜
    const shrineGroups = [];
    targetRecords.forEach((r) => {
      if (!r.shrineName) return;
      const place = recordToPlace(r);
      const group = shrineGroups.find((g) => isSameShrineStrict(g.place, place));
      if (group) group.count += 1;
      else shrineGroups.push({ place, count: 1 });
    });
    const maxRepeat = shrineGroups.length > 0 ? Math.max(...shrineGroups.map((g) => g.count)) : 0;

    const countMilestones = [
      { id: "cnt-1", threshold: 1, name: "初踏聖域", desc: "累積收集 1 枚御朱印" },
      { id: "cnt-5", threshold: 5, name: "參拜旅人", desc: "累積收集 5 枚御朱印" },
      { id: "cnt-15", threshold: 15, name: "朱印行者", desc: "累積收集 15 枚御朱印" },
      { id: "cnt-30", threshold: 30, name: "巡禮達人", desc: "累積收集 30 枚御朱印" },
      { id: "cnt-50", threshold: 50, name: "名社通達", desc: "累積收集 50 枚御朱印" },
      { id: "cnt-100", threshold: 100, name: "御朱印仙人", desc: "累積收集 100 枚御朱印" }
    ];
    const countBadges = countMilestones.map((m) => ({
      ...m,
      current: Math.min(totalCount, m.threshold),
      unlocked: totalCount >= m.threshold
    }));

    const repeatMilestones = [
      { id: "rep-2", threshold: 2, name: "再訪之緣", desc: "同一聖地收集 2 次御朱印" },
      { id: "rep-3", threshold: 3, name: "三顧靈場", desc: "同一聖地收集 3 次御朱印" },
      { id: "rep-5", threshold: 5, name: "常連信眾", desc: "同一聖地收集 5 次御朱印" }
    ];
    const repeatBadges = repeatMilestones.map((m) => ({
      ...m,
      current: Math.min(maxRepeat, m.threshold),
      unlocked: maxRepeat >= m.threshold
    }));

    const allRoutes = getAllRoutes();
    const routeBadges = allRoutes.map((route) => {
      const doneCount = getRouteStopPlaces(route).filter((p) => isStopCollected(p, targetRecords)).length;
      const totalStops = route.stops.length || 1;
      return {
        id: `rt-${route.id}`,
        name: route.title,
        desc: `完成 ${doneCount} / ${totalStops} 站`,
        current: doneCount,
        threshold: totalStops,
        unlocked: route.stops.length > 0 && doneCount >= route.stops.length
      };
    });

    const classicBadges = CLASSIC_LANDMARKS.map((item) => {
      // 【placeId】經典地標改用內建社寺比對（placeId 優先，沒有時用名稱＋位置），名稱寫法不同也能解鎖
      const shrine = PRESET_SHRINES.find((s) => s.name === item.name);
      const done = shrine
        ? targetRecords.some((r) => recordMatchesShrine(r, shrine))
        : targetRecords.some((r) => r.shrineName === item.name);
      return {
        id: item.id,
        name: item.title,
        desc: item.desc,
        current: done ? 1 : 0,
        threshold: 1,
        unlocked: done
      };
    });

    const allBadges = [...countBadges, ...repeatBadges, ...routeBadges, ...classicBadges];
    const unlockedCount = allBadges.filter((b) => b.unlocked).length;
    const completedRoutesCount = routeBadges.filter((r) => r.unlocked).length;

    return {
      totalCount,
      maxRepeat,
      unlockedCount,
      totalBadgeCount: allBadges.length,
      completedRoutesCount,
      countBadges,
      repeatBadges,
      routeBadges,
      classicBadges
    };
  }

  // 列出已解鎖的徽章（含顏色），給名片展示徽章使用；只留名片需要的欄位
  function listUnlockedBadges(summary) {
    return [
      ...summary.countBadges.map((b) => ({ ...b, tier: "crimson" })),
      ...summary.repeatBadges.map((b) => ({ ...b, tier: "indigo" })),
      ...summary.routeBadges.map((b) => ({ ...b, tier: "jade" })),
      ...summary.classicBadges.map((b) => ({ ...b, tier: "gold" }))
    ]
      .filter((b) => b.unlocked)
      .map(({ id, name, tier }) => ({ id, name, tier }));
  }

  // 比對名片欄位是否相同（展示徽章是陣列，用 JSON 字串比對）
  function sameProfileValue(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // 徽章的小圓章：顯示名稱第一個字，顏色依徽章分類
  function badgeEmblemHtml(badge) {
    const tier = BADGE_TIERS.includes(badge.tier) ? badge.tier : "gold";
    const firstChar = Array.from(String(badge.name || "印"))[0] || "印";
    return `<span class="showcase-badge-emblem tier-${tier}" aria-hidden="true">${escapeHtml(firstChar)}</span>`;
  }

  // 立即將目前使用者的公開巡禮統計與精選照片寫入 public_profiles
  async function syncMyPublicProfileNow(overridePatch = null) {
    const { currentAuthUser, currentUserProfile, records, books } = state;
    if (!currentAuthUser) return;

    const myRecs = records.filter((r) => r.ownerUid === currentAuthUser.uid);
    const myBooks = books.filter((b) => b.ownerUid === currentAuthUser.uid);
    const summary = computeAchievementSummary(myRecs);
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
    // 名稱與顏色一起存進名片，別人的畫面不必重算徽章。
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

  // 渲染個人成就徽章分區與進度條
  function renderAchievements() {
    const { records, currentAuthUser } = state;
    const myRecs = records.filter((r) => r.ownerUid === currentAuthUser?.uid);
    const summary = computeAchievementSummary(myRecs);

    document.getElementById("achUnlockedCount").textContent = `${summary.unlockedCount} / ${summary.totalBadgeCount}`;
    document.getElementById("achMaxRepeat").textContent = `${summary.maxRepeat} 次`;
    document.getElementById("achCompletedRoutes").textContent = `${summary.completedRoutesCount} 條`;

    const renderGrid = (containerId, badges, tierClass) => {
      const el = document.getElementById(containerId);
      if (!el) return;
      el.innerHTML = badges.map((b) => {
        const pct = Math.min(100, Math.round((b.current / (b.threshold || 1)) * 100));
        const stampText = b.unlocked ? "印" : "未";
        return `
          <div class="ach-badge-card ${b.unlocked ? "unlocked" : ""}">
            <div class="ach-emblem ${tierClass}" aria-hidden="true">${stampText}</div>
            <div class="ach-badge-body">
              <div class="ach-badge-top">
                <span class="ach-badge-name">${escapeHtml(b.name)}</span>
                <span class="ach-status-pill">${b.unlocked ? "已解鎖" : `${b.current}/${b.threshold}`}</span>
              </div>
              <div class="ach-desc">${escapeHtml(b.desc)}</div>
              <div class="ach-progress-bar">
                <div class="ach-progress-fill" style="width:${pct}%;"></div>
              </div>
            </div>
          </div>
        `;
      }).join("");
    };

    renderGrid("achCountGrid", summary.countBadges, "tier-crimson");
    renderGrid("achRepeatGrid", summary.repeatBadges, "tier-indigo");
    renderGrid("achRoutesGrid", summary.routeBadges, "tier-jade");
    renderGrid("achClassicGrid", summary.classicBadges, "tier-gold");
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
              ${badgeEmblemHtml(b)}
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
    const { records, currentAuthUser } = state;
    const myRecs = records.filter((r) => r.ownerUid === currentAuthUser?.uid);
    return listUnlockedBadges(computeAchievementSummary(myRecs));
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
          ${badgeEmblemHtml(b)}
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
