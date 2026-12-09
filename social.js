// 巡禮廣場模組：成員名片牆、精選分享設定與照片預覽、公開巡禮資料（public_profiles）與公開帳本精簡版（public_books）同步
// （成就頁畫面在 achievements-page.js，徽章計算在 achievements.js）

import { db, doc, getDoc, setDoc, deleteDoc, serverTimestamp } from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs, getTodayLocal } from "./utils.js";
import { getMyRecords, getMyBooks, isTestAccount, isHiddenFromMe, roleLabel } from "./shared.js";
import { openModal, closeModal } from "./ui.js";
import { computeMySummary, listUnlockedBadges } from "./achievements.js";
import { badgeEmblemHtml } from "./achievements-emblem.js";
import { getFlipPages } from "./book-flip.js";

// 建立「巡禮廣場」模組：名片牆、精選分享、公開巡禮資料同步。
export function createSocialModule() {

  // 精選照片選「不顯示照片」時存入的特殊值（存在 featuredRecordId / featuredBookId）
  const HIDDEN_PHOTO = "__hidden__";
  // 名片上最多展示幾個徽章
  const MAX_SHOWCASE_BADGES = 3;

  // 編輯視窗中目前勾選的展示徽章 id（依點選順序，也是名片上的顯示順序）
  let pickedShowcaseBadgeIds = [];

  // 可以當精選照片的：自己有照片的紀錄、有封面的帳本
  const myRecordsWithPhoto = () => getMyRecords().filter((r) => Boolean(r.photoUrl));
  const myBooksWithCover = () => getMyBooks().filter((b) => Boolean(b.coverUrl));

  // 精選照片：選「不顯示照片」時為 null；沒指定或指定的那筆已不存在時，用第一筆
  function pickFeatured(list, selectedId) {
    if (selectedId === HIDDEN_PHOTO) return null;
    return list.find((item) => item.id === selectedId) || list[0] || null;
  }

  // 比對名片欄位是否相同（展示徽章是陣列，用 JSON 字串比對）
  function sameProfileValue(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // 同步「公開帳本精簡版」public_books/{uid}（F-14 第二步）：每人最多一本，只放照片網址、社寺名、參拜日期、帳本名稱與封面。
  // book 為 null 代表不公開：之前公開過（wasPublic）就刪掉。內容沒變動就不寫入。
  async function syncMyPublicBook(book, wasPublic) {
    const uid = state.currentAuthUser.uid;
    const ref = doc(db, "public_books", uid);
    if (!book) {
      if (wasPublic) await deleteDoc(ref);
      return;
    }
    const next = {
      uid,
      bookId: book.id,
      bookName: book.name || "",
      coverUrl: book.coverUrl || "",
      pages: getFlipPages(getMyRecords(), book.id).map((r) => ({
        photoUrl: r.photoUrl,
        shrineName: r.shrineName || "",
        visitDate: r.visitDate || ""
      }))
    };
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : null;
    if (prev && Object.keys(next).every((key) => sameProfileValue(prev[key], next[key]))) return;
    await setDoc(ref, { ...next, updatedAt: serverTimestamp() });
  }

  // 立即將目前使用者的公開巡禮統計與精選照片寫入 public_profiles
  async function syncMyPublicProfileNow(overridePatch = null) {
    const { currentAuthUser, currentUserProfile } = state;
    if (!currentAuthUser) return;

    const myRecs = getMyRecords();
    const summary = computeMySummary();
    const prefsSet = new Set(myRecs.map((r) => r.prefecture).filter(Boolean));

    const profDocRef = doc(db, "public_profiles", currentAuthUser.uid);
    const existingSnap = await getDoc(profDocRef);
    const prev = existingSnap.exists() ? existingSnap.data() : {};

    let featuredRecordId = prev.featuredRecordId || "";
    let featuredBookId = prev.featuredBookId || "";
    let bio = typeof prev.bio === "string" ? prev.bio : "";
    let showcaseBadgeIds = Array.isArray(prev.showcaseBadgeIds) ? prev.showcaseBadgeIds : [];
    let bookPublic = prev.featuredBookPublic === true;

    if (overridePatch) {
      if ("bio" in overridePatch) bio = overridePatch.bio;
      if ("featuredRecordId" in overridePatch) featuredRecordId = overridePatch.featuredRecordId;
      if ("featuredBookId" in overridePatch) featuredBookId = overridePatch.featuredBookId;
      if ("showcaseBadgeIds" in overridePatch) showcaseBadgeIds = overridePatch.showcaseBadgeIds;
      if ("featuredBookPublic" in overridePatch) bookPublic = overridePatch.featuredBookPublic === true;
    }

    // 精選照片：選「不顯示照片」就不放照片；選「不指定」或原本那張已不存在時，自動用第一張／第一本
    const recHidden = featuredRecordId === HIDDEN_PHOTO;
    const featuredRec = pickFeatured(myRecordsWithPhoto(), featuredRecordId);
    const bookHidden = featuredBookId === HIDDEN_PHOTO;
    const featuredBook = pickFeatured(myBooksWithCover(), featuredBookId);

    // 公開帳本：只有「明確選了一本有封面的帳本」才能公開（選「不指定」「不顯示照片」都不公開），預設不公開
    const chosenBook = featuredBookId && !bookHidden ? myBooksWithCover().find((b) => b.id === featuredBookId) : null;
    const publicBook = bookPublic && chosenBook ? chosenBook : null;
    // 先處理精簡版再寫名片：取消公開時先刪精簡版，名片上的「翻閱」按鈕才不會指到不存在的資料
    await syncMyPublicBook(publicBook, prev.featuredBookPublic === true);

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
      // 今年收集枚數：連同年份一起存，跨年後還沒重新同步的名片顯示 0（見 renderCommunityShowcase）
      yearCount: summary.thisYearCount,
      yearCountYear: summary.thisYear,
      featuredRecordId: recHidden ? HIDDEN_PHOTO : featuredRec ? featuredRec.id : "",
      featuredRecordName: featuredRec ? featuredRec.shrineName : "",
      featuredRecordDate: featuredRec ? featuredRec.visitDate || "" : "",
      featuredRecordPhotoUrl: featuredRec ? featuredRec.photoUrl : "",
      featuredBookId: bookHidden ? HIDDEN_PHOTO : featuredBook ? featuredBook.id : "",
      featuredBookName: featuredBook ? featuredBook.name : "",
      featuredBookCoverUrl: featuredBook ? featuredBook.coverUrl : "",
      featuredBookPublic: Boolean(publicBook),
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

  // 名片上的一格精選照片（精選御朱印／精選御朱印帳共用）：照片點了可放大，沒照片時顯示提示文字
  function showcaseMediaBoxHtml({ label, photoUrl, itemName, altFallback, emptyText, previewTitle, previewSub, subcaption, actionHtml = "" }) {
    const photoHtml = photoUrl
      ? `<img src="${escapeHtml(photoUrl)}" class="showcase-photo" alt="${escapeHtml(itemName || altFallback)}" onclick="openPublicPhotoPreview('${escapeJs(previewTitle)}', '${escapeJs(previewSub)}', '${escapeJs(photoUrl)}')" />`
      : `<div class="showcase-photo-empty">${escapeHtml(emptyText)}</div>`;
    return `
            <div class="showcase-media-box">
              <div class="showcase-media-label">${escapeHtml(label)}</div>
              ${photoHtml}
              <div class="showcase-caption">${escapeHtml(itemName || "—")}</div>
              <div class="showcase-subcaption">${escapeHtml(subcaption)}</div>
              ${actionHtml}
            </div>`;
  }

  // 渲染社群成員公開巡禮展示卡片
  function renderCommunityShowcase() {
    const { currentAuthUser } = state;
    // 測試帳號的名片只有管理員與本人看得到
    const publicProfiles = state.publicProfiles.filter((p) => !isHiddenFromMe(p.uid));
    const grid = document.getElementById("communityProfilesGrid");
    if (!grid) return;

    if (!publicProfiles.length) {
      grid.innerHTML = `<div class="ach-section-card community-empty">目前尚無公開巡禮成員資料，登入並收集御朱印後將自動出現在此。</div>`;
      return;
    }

    grid.innerHTML = publicProfiles.map((p) => {
      const isMe = p.uid === currentAuthUser?.uid;
      const name = p.displayName || "旅人";
      const initial = name.slice(0, 1).toUpperCase();
      const roleText = roleLabel(p.role);
      const badgeCount = Number(p.badgeCount || 0);
      const totalBadges = Number(p.totalBadgeCount || 0);
      const routesDone = Number(p.completedRoutesCount || 0);
      const goshuinCount = Number(p.goshuinCount || 0);
      const thisYear = getTodayLocal().slice(0, 4);
      const yearCount = p.yearCountYear === thisYear ? Number(p.yearCount || 0) : 0;

      // 選了「不顯示照片」的那一格整個不顯示
      const mediaBoxes = [];
      if (p.featuredRecordId !== HIDDEN_PHOTO) {
        mediaBoxes.push(showcaseMediaBoxHtml({
          label: "精選御朱印",
          photoUrl: p.featuredRecordPhotoUrl,
          itemName: p.featuredRecordName,
          altFallback: "御朱印",
          emptyText: "尚未分享御朱印照片",
          previewTitle: `${name} 的御朱印：${p.featuredRecordName || ""}`,
          previewSub: p.featuredRecordDate || "",
          subcaption: p.featuredRecordDate || ""
        }));
      }
      if (p.featuredBookId !== HIDDEN_PHOTO) {
        mediaBoxes.push(showcaseMediaBoxHtml({
          label: "精選御朱印帳",
          photoUrl: p.featuredBookCoverUrl,
          itemName: p.featuredBookName,
          altFallback: "御朱印帳",
          emptyText: "尚未分享御朱印帳封面",
          previewTitle: `${name} 的御朱印帳：${p.featuredBookName || ""}`,
          previewSub: "御朱印帳封面分享",
          subcaption: p.featuredBookCoverUrl ? "點圖放大檢視" : "",
          // 本人選了公開這本帳本，大家就能翻閱（內容讀 public_books）
          actionHtml: p.featuredBookPublic === true
            ? `<button type="button" class="btn-secondary btn-xxs showcase-flip-btn" onclick="openPublicBookFlip('${escapeJs(p.uid)}')">翻閱這本帳本</button>`
            : ""
        }));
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
            <div class="showcase-identity">
              <div class="showcase-avatar">${escapeHtml(initial)}</div>
              <div class="showcase-identity-text">
                <div class="showcase-name-row">
                  <strong class="showcase-name">${escapeHtml(name)}</strong>
                  <span class="role-badge ${p.role === "admin" ? "admin" : ""}">${roleText}</span>
                  ${isMe ? `<span class="tag">我自己</span>` : ""}
                  ${isTestAccount(p.uid) ? `<span class="tag tag-test" title="只有管理員與本人看得到這張名片">測試帳號</span>` : ""}
                </div>
                <div class="showcase-bio">${escapeHtml(p.bio || "正在日本各地收集御朱印與巡禮徽章。")}</div>
              </div>
            </div>
            ${isMe ? `<button type="button" class="btn-secondary btn-xxs showcase-edit-btn" onclick="openShowcaseEditModal()">編輯</button>` : ""}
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
            <div>
              <div class="showcase-stat-num">${yearCount} 枚</div>
              <div class="showcase-stat-lbl">${thisYear} 年收集</div>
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
      <p class="photo-preview-caption">${escapeHtml(subtitle || "")}</p>
    `;
    document.getElementById("detailFooterActions").style.display = "none";
    openModal("detailModal");
  };

  // 開啟「編輯我的精選分享」視窗：帶入目前簡介、展示徽章，並列出可選的精選御朱印與帳本封面
  window.openShowcaseEditModal = async function () {
    const { currentAuthUser } = state;
    if (!currentAuthUser) return;

    const recsWithPhoto = myRecordsWithPhoto();
    const booksWithCover = myBooksWithCover();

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
    recsWithPhoto.forEach((r) => {
      recSel.add(new Option(`${r.shrineName}（${r.visitDate || ""}）`, r.id));
    });
    recSel.value = prof.featuredRecordId || (recsWithPhoto[0]?.id || "");
    // 原本選的那筆已刪除或沒照片時，退回「不指定」
    if (recSel.selectedIndex < 0) recSel.value = "";

    const bookSel = document.getElementById("showcaseBookSelect");
    bookSel.innerHTML = `<option value="">（不指定／自動選第一本）</option><option value="${HIDDEN_PHOTO}">（不顯示照片）</option>`;
    booksWithCover.forEach((b) => {
      bookSel.add(new Option(b.name, b.id));
    });
    bookSel.value = prof.featuredBookId || (booksWithCover[0]?.id || "");
    if (bookSel.selectedIndex < 0) bookSel.value = "";

    document.getElementById("showcaseBookPublic").checked = prof.featuredBookPublic === true;
    window.updateShowcasePreview();
    openModal("showcaseEditModal");
  };

  // 目前登入者已解鎖的徽章
  function getMyUnlockedBadges() {
    return listUnlockedBadges(computeMySummary());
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
    const previewHtml = (selectedId, list, emptyText, photoOf, nameOf) => {
      if (selectedId === HIDDEN_PHOTO) return `<div class="showcase-photo-empty">不在巡禮廣場顯示</div>`;
      const chosen = pickFeatured(list, selectedId);
      return chosen
        ? `<img src="${escapeHtml(photoOf(chosen))}" class="showcase-photo" alt="${escapeHtml(nameOf(chosen))}" /><div class="showcase-caption">${escapeHtml(nameOf(chosen))}</div>`
        : `<div class="showcase-photo-empty">${emptyText}</div>`;
    };
    document.getElementById("showcaseRecPreviewWrap").innerHTML = previewHtml(
      document.getElementById("showcaseRecordSelect").value, myRecordsWithPhoto(), "尚無含照片的御朱印紀錄", (r) => r.photoUrl, (r) => r.shrineName
    );
    const bookSelectedId = document.getElementById("showcaseBookSelect").value;
    document.getElementById("showcaseBookPreviewWrap").innerHTML = previewHtml(
      bookSelectedId, myBooksWithCover(), "尚無含封面的御朱印帳", (b) => b.coverUrl, (b) => b.name
    );
    // 要明確選一本帳本才能公開；選「不指定」「不顯示照片」時不能勾
    const publicBox = document.getElementById("showcaseBookPublic");
    const canPublish = Boolean(bookSelectedId) && bookSelectedId !== HIDDEN_PHOTO;
    publicBox.disabled = !canPublish;
    if (!canPublish) publicBox.checked = false;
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

      const featuredBookPublic = document.getElementById("showcaseBookPublic").checked;

      await syncMyPublicProfileNow({ bio, featuredRecordId, featuredBookId, showcaseBadgeIds, featuredBookPublic });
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
    renderCommunityShowcase
  };
}
