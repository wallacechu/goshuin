// 御朱印帳翻頁瀏覽（F-14）：像真正的蛇腹御朱印帳，封面在最右邊（日本書的右綴じ），
// 第 1 頁緊貼封面，越往左越後面。只放「照片＋社寺名＋參拜日期」，心情、費用、備註不顯示。
// 排序：參拜日期早的靠近封面；沒有照片的紀錄跳過。

import { state } from "./state.js";
import { escapeHtml } from "./utils.js";
import { openModal } from "./ui.js";
import { db, doc, getDoc } from "./firebase.js";

// 挑出要翻的頁：這本帳本、有照片的紀錄，參拜日期由早到晚（同一天再依社寺名）
export function getFlipPages(records, bookId) {
  return records
    .filter((r) => r.bookId === bookId && r.photoUrl)
    .sort((a, b) => String(a.visitDate || "").localeCompare(String(b.visitDate || "")) || String(a.shrineName || "").localeCompare(String(b.shrineName || "")));
}

// 建立翻頁模組：把 openBookFlip 掛在 window，書架封面的 onclick 會呼叫它
export function createBookFlipModule() {
  function pageHtml(r) {
    return `
      <div class="flip-fold">
        <img src="${escapeHtml(r.photoUrl)}" class="flip-photo" loading="lazy" alt="${escapeHtml(r.shrineName)}" />
        <div class="flip-caption"><b>${escapeHtml(r.shrineName)}</b><span>${escapeHtml(r.visitDate || "")}</span></div>
      </div>`;
  }

  function coverHtml(book) {
    const inner = book.coverUrl
      ? `<img src="${escapeHtml(book.coverUrl)}" alt="" />`
      : `<span>${escapeHtml(book.name)}</span>`;
    return `<div class="flip-cover">${inner}</div>`;
  }

  // 一次捲動一頁（正數往右、負數往左）
  function scrollByFold(direction) {
    const stage = document.getElementById("bookFlipStage");
    const fold = stage.querySelector(".flip-fold");
    const step = (fold ? fold.getBoundingClientRect().width : 150) * direction;
    stage.scrollBy({ left: step, behavior: "smooth" });
  }

  // 畫出翻頁視窗：book 要有 name、coverUrl；pages 已排好（最早的在前），每頁要有 photoUrl、shrineName、visitDate
  function showFlip(book, pages, emptyText) {
    document.getElementById("bookFlipTitle").textContent = book.name;
    const stage = document.getElementById("bookFlipStage");
    const hint = document.getElementById("bookFlipHint");
    const empty = pages.length === 0;
    document.getElementById("bookFlipControls").style.display = empty ? "none" : "flex";
    if (empty) {
      stage.innerHTML = coverHtml(book);
      hint.textContent = emptyText;
    } else {
      // 右綴じ：最後一頁放最左邊、封面放最右邊，第 1 頁緊貼封面
      stage.innerHTML = `<div class="flip-strip">${[...pages].reverse().map(pageHtml).join("")}${coverHtml(book)}</div>`;
      hint.textContent = `共 ${pages.length} 頁。往右拖曳（或按下面的按鈕）翻到後面的頁。`;
    }
    openModal("bookFlipModal");
    // 一開始停在最右邊（封面）
    requestAnimationFrame(() => { stage.scrollLeft = stage.scrollWidth; });
  }

  // 開啟翻頁視窗；從書架的封面點進來（事件要擋掉，不然會同時觸發「篩選這本帳本」）
  window.openBookFlip = function (bookId, event) {
    if (event) event.stopPropagation();
    const book = state.books.find((b) => b.id === bookId);
    if (!book) return;
    showFlip(book, getFlipPages(state.records, bookId), "這本帳本還沒有附照片的御朱印，新增紀錄時放上照片就會出現在這裡。");
  };

  // 巡禮廣場：翻某位成員公開的帳本（精簡版存在 public_books/{uid}，只有照片、社寺名、參拜日期）
  window.openPublicBookFlip = async function (uid) {
    try {
      const snap = await getDoc(doc(db, "public_books", uid));
      if (!snap.exists()) {
        alert("這本帳本目前沒有公開，或對方剛取消公開。");
        return;
      }
      const data = snap.data();
      const pages = (Array.isArray(data.pages) ? data.pages : []).filter((p) => p && p.photoUrl);
      showFlip({ name: data.bookName || "御朱印帳", coverUrl: data.coverUrl || "" }, pages, "這本帳本目前還沒有附照片的御朱印。");
    } catch (err) {
      alert(`讀取公開帳本失敗：${err.message}`);
    }
  };

  window.flipBookNext = () => scrollByFold(-1); // 往後翻（內容往右移，看到左邊較後面的頁）
  window.flipBookBack = () => scrollByFold(1);
}
