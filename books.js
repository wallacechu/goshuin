// 御朱印帳模組：負責御朱印帳書架篩選、帳本下拉選單與帳本新增/編輯/刪除/列表渲染


import {
  db,
  storage,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  ref,
  uploadString,
  getDownloadURL
} from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
import { deleteStorageFilesByUrl, getPhotoUrlsInUse, getVisibleMemberBooks } from "./shared.js";

// 建立「御朱印帳」模組：書架、帳本管理視窗、新增／編輯／刪除帳本與封面。
export function createBooksModule(deps) {
  // 只有「定義在 app.js / 其他模組裡的函式」還是要由外面傳進來：
  //   getVisibleMemberRecords：取得目前可看到的御朱印紀錄
  //   initPhotoEditor / exportEditedPhoto：照片編輯器的函式
  // （deps.renderTable 也是同樣來源，用到時才呼叫）
  const {
    getVisibleMemberRecords,
    initPhotoEditor,
    exportEditedPhoto
  } = deps;

  // 渲染總表上方的御朱印帳書架篩選卡片（全部御朱印、各帳本、未指定帳本）
  function renderBooksShelf() {
    const shelf = document.getElementById("booksShelfList");
    if (!shelf) return;

    const { selectedBookFilter, allUsersMap } = state;
    const books = getVisibleMemberBooks();
    const visibleRecs = getVisibleMemberRecords();
    // 管理員看全部成員時，帳本名稱下加上擁有者，分得出是誰的帳本
    const showOwner = state.currentUserProfile.role === "admin" && state.selectedMemberFilter === "ALL_MEMBERS";
    const countByBook = new Map();
    let unassignedCount = 0;

    // 統計目前檢視範圍內每本御朱印帳包含幾枚御朱印
    visibleRecs.forEach((r) => {
      if (r.bookId) {
        countByBook.set(r.bookId, (countByBook.get(r.bookId) || 0) + 1);
      } else {
        unassignedCount += 1;
      }
    });

    let html = `
      <button type="button" class="book-filter-card ${selectedBookFilter === "ALL_BOOKS" ? "active" : ""}" onclick="selectBookFilter('ALL_BOOKS')">
        <div class="book-filter-cover">全帳</div>
        <div class="book-filter-info">
          <div class="book-filter-name">全部御朱印</div>
          <div class="book-filter-meta">共 ${visibleRecs.length} 枚</div>
        </div>
      </button>
    `;

    books.forEach((b) => {
      const cnt = countByBook.get(b.id) || 0;
      const coverHtml = b.coverUrl
        ? `<img src="${escapeHtml(b.coverUrl)}" class="book-filter-cover" alt="${escapeHtml(b.name)}" />`
        : `<div class="book-filter-cover">帳本</div>`;
      html += `
        <button type="button" class="book-filter-card ${selectedBookFilter === b.id ? "active" : ""}" onclick="selectBookFilter('${escapeJs(b.id)}')">
          ${coverHtml}
          <div class="book-filter-info">
            <div class="book-filter-name">${escapeHtml(b.name)}</div>
            <div class="book-filter-meta">${cnt} 枚${showOwner ? `・${escapeHtml(allUsersMap.get(b.ownerUid)?.displayName || "未知成員")}` : ""}</div>
          </div>
        </button>
      `;
    });

    if (unassignedCount > 0) {
      html += `
        <button type="button" class="book-filter-card ${selectedBookFilter === "UNASSIGNED" ? "active" : ""}" onclick="selectBookFilter('UNASSIGNED')">
          <div class="book-filter-cover">未歸</div>
          <div class="book-filter-info">
            <div class="book-filter-name">未指定帳本</div>
            <div class="book-filter-meta">${unassignedCount} 枚</div>
          </div>
        </button>
      `;
    }

    shelf.innerHTML = html;
  }

  // 更新新增/編輯御朱印表單中的御朱印帳下拉選單，並盡量保留原本或指定的選項。
  // 只列「紀錄擁有者」的帳本（新增時是自己，管理員編輯別人的紀錄時是對方），避免管理員誤選別人的帳本。
  function populateBookSelectOptions(preferredId = "") {
    const select = document.getElementById("bookSelect");
    if (!select) return;

    const ownerUid = document.getElementById("editOwnerUid")?.value || state.currentAuthUser?.uid || "";
    const currentVal = preferredId || select.value;
    select.innerHTML = `<option value="">（未指定御朱印帳）</option>`;
    state.books.forEach((b) => {
      if (b.ownerUid === ownerUid) {
        select.add(new Option(b.name, b.id));
      } else if (b.id === currentVal) {
        // 舊資料若已經選了別人的帳本，仍列出來並標示，方便改回正確的帳本
        select.add(new Option(`${b.name}（其他成員的帳本）`, b.id));
      }
    });
    if (currentVal && Array.from(select.options).some((o) => o.value === currentVal)) {
      select.value = currentVal;
    }
  }

  // 重設新增/編輯御朱印帳的表單欄位與封面編輯器
  function resetBookForm() {
    document.getElementById("editBookId").value = "";
    document.getElementById("editBookOwnerUid").value = "";
    document.getElementById("editBookCoverUrl").value = "";
    document.getElementById("bookNameInput").value = "";
    document.getElementById("bookDescInput").value = "";
    document.getElementById("bookCoverInput").value = "";
    document.getElementById("bookFormHeading").textContent = "新增御朱印帳";
    document.getElementById("cancelEditBookBtn").style.display = "none";
    initPhotoEditor("book", "");
  }

  // 渲染御朱印帳管理視窗內的帳本清單卡片
  function renderBooksManageList() {
    const wrap = document.getElementById("booksManageList");
    if (!wrap) return;

    const { books, records } = state;
    if (!books.length) {
      wrap.innerHTML = `<div style="font-size:12px; color:var(--muted);">尚未建立任何御朱印帳，可在上方新增。</div>`;
      return;
    }

    wrap.innerHTML = books.map((b) => {
      const cnt = records.filter((r) => r.bookId === b.id).length;
      const coverHtml = b.coverUrl
        ? `<img src="${escapeHtml(b.coverUrl)}" class="book-manage-cover" alt="${escapeHtml(b.name)}" />`
        : `<div class="book-manage-cover">無封面</div>`;

      return `
        <div class="book-manage-card">
          <div class="book-manage-left">
            ${coverHtml}
            <div style="overflow:hidden;">
              <div style="font-size:13px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(b.name)}</div>
              <div class="text-muted-xs">${cnt} 枚御朱印${b.description ? `・${escapeHtml(b.description)}` : ""}</div>
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="btn-secondary" style="padding:5px 9px; font-size:12px;" onclick="editBookItem('${escapeJs(b.id)}')">編輯</button>
            <button type="button" class="btn-danger" style="padding:5px 9px; font-size:12px;" onclick="deleteBookItem('${escapeJs(b.id)}')">刪除</button>
          </div>
        </div>
      `;
    }).join("");
  }

  // 掛載 HTML inline 事件會呼叫的御朱印帳相關 window 函式
  // 【修改 #3】把 resetBookForm 掛到 window，讓 index.html 的「取消編輯」按鈕
  // （onclick="resetBookForm()"）找得到這個函式。原本漏掛，所以按了沒反應、還會報錯。
  window.resetBookForm = resetBookForm;

  // 點選書架上的帳本：把收集總表篩選成該帳本（也可選「全部」或「未指定」）
  window.selectBookFilter = function (bookId) {
    state.selectedBookFilter = bookId;
    renderBooksShelf();
    deps.renderTable();
  };

  // 開啟「帳本管理」視窗；若是從新增御朱印表單進來（fromRecordForm），儲存帳本後會回到原表單
  window.openBooksModal = function (fromRecordForm = false) {
    state.returnToRecordModalAfterBookSave = Boolean(fromRecordForm);
    resetBookForm();
    renderBooksManageList();
    document.getElementById("booksModal").classList.add("open");
  };

  // 編輯既有帳本：把帳本資料與封面帶入表單，並顯示「取消編輯」按鈕
  window.editBookItem = function (bookId) {
    const { books, currentAuthUser } = state;
    const b = books.find((item) => item.id === bookId);
    if (!b) return;

    document.getElementById("editBookId").value = b.id;
    document.getElementById("editBookOwnerUid").value = b.ownerUid || currentAuthUser?.uid || "";
    document.getElementById("editBookCoverUrl").value = b.coverUrl || "";
    document.getElementById("bookNameInput").value = b.name || "";
    document.getElementById("bookDescInput").value = b.description || "";
    document.getElementById("bookCoverInput").value = "";
    document.getElementById("bookFormHeading").textContent = "編輯御朱印帳";
    document.getElementById("cancelEditBookBtn").style.display = "inline-block";
    // 有原圖時載入原圖並套回上次的編輯參數；舊封面沒有原圖就直接編輯目前的封面
    initPhotoEditor("book", b.coverOriginalUrl || b.coverUrl || "", {
      hasOriginal: Boolean(b.coverOriginalUrl),
      edit: b.coverOriginalUrl ? b.coverEdit : null
    });
  };

  // 選擇帳本封面圖片後，載入到照片編輯器預覽
  window.handleBookCoverChange = function (event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      // 新選的圖片會被當成新的原圖，存檔時一定會上傳
      initPhotoEditor("book", reader.result, { isNewFile: true });
    };
    reader.readAsDataURL(file);
  };

  // 儲存帳本（新增或編輯）：有選新封面時先上傳到 Storage，再把資料寫入 Firestore
  window.saveBook = async function (event) {
    event.preventDefault();
    const { currentAuthUser, photoEditStates, returnToRecordModalAfterBookSave } = state;
    if (!currentAuthUser) return;

    const btn = document.getElementById("saveBookBtn");
    btn.disabled = true;
    btn.textContent = "儲存中...";

    // 這次上傳到 Storage 的照片網址；資料寫入失敗時要刪掉，避免雲端留下沒用到的照片
    const uploadedUrls = [];
    let dataWritten = false;
    let prevUrls = [];

    try {
      const existingId = document.getElementById("editBookId").value;
      // 編輯前的封面網址：存檔成功後，用來刪掉不再使用的舊檔案
      const prevBook = existingId ? state.books.find((b) => b.id === existingId) : null;
      prevUrls = prevBook ? [prevBook.coverUrl, prevBook.coverOriginalUrl] : [];
      const bookId = existingId || `book_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const name = document.getElementById("bookNameInput").value.trim();
      const description = document.getElementById("bookDescInput").value.trim();

      let coverUrl = document.getElementById("editBookCoverUrl").value || "";
      const st = photoEditStates.book;

      // 依照片編輯器狀態決定：移除封面、上傳調整後封面（需要時連原圖一起），或保留原封面
      const coverFields = {};
      if (st.removed) {
        coverUrl = "";
        coverFields.coverOriginalUrl = "";
        coverFields.coverEdit = null;
      } else if (st.src && (st.dirty || !coverUrl)) {
        const exported = await exportEditedPhoto("book", { maxSide: 900, quality: 0.78 });
        if (exported) {
          // 封面放在 book_covers/{使用者ID}/ 底下（Firebase Storage rules 只允許寫這裡）
          const basePath = `book_covers/${currentAuthUser.uid}/${bookId}`;
          if (exported.originalDataUrl) {
            const originalRef = ref(storage, `${basePath}_original.jpg`);
            await uploadString(originalRef, exported.originalDataUrl, "data_url");
            coverFields.coverOriginalUrl = await getDownloadURL(originalRef);
            uploadedUrls.push(coverFields.coverOriginalUrl);
          }
          const storageRef = ref(storage, `${basePath}.jpg`);
          await uploadString(storageRef, exported.editedDataUrl, "data_url");
          coverUrl = await getDownloadURL(storageRef);
          uploadedUrls.push(coverUrl);
          coverFields.coverEdit = exported.edit;
        }
      }

      const ownerUid = existingId
        ? (document.getElementById("editBookOwnerUid").value || currentAuthUser.uid)
        : currentAuthUser.uid;

      const payload = {
        name,
        description,
        coverUrl,
        ownerUid,
        ...coverFields,
        updatedAt: serverTimestamp()
      };

      if (existingId) {
        await updateDoc(doc(db, "goshuin_books", bookId), payload);
      } else {
        await setDoc(doc(db, "goshuin_books", bookId), {
          ...payload,
          createdAt: serverTimestamp()
        });
      }
      dataWritten = true;

      // 封面有變動時，刪掉不再使用的舊檔案
      if (prevBook && (st.removed || coverFields.coverEdit !== undefined)) {
        await deleteStorageFilesByUrl(
          [prevBook.coverUrl, prevBook.coverOriginalUrl],
          [coverUrl, coverFields.coverOriginalUrl ?? prevBook.coverOriginalUrl, ...getPhotoUrlsInUse({ exceptBookId: bookId })]
        );
      }

      populateBookSelectOptions(bookId);
      resetBookForm();

      // 若是從新增/編輯御朱印表單跳過來建帳本，存檔後自動回到御朱印表單
      if (returnToRecordModalAfterBookSave) {
        state.returnToRecordModalAfterBookSave = false;
        window.closeModal("booksModal");
      }
    } catch (err) {
      // 照片已上傳但資料沒寫進去：刪掉剛上傳的檔案（與原本同路徑、或別筆還在用的不刪）
      if (!dataWritten && uploadedUrls.length) {
        await deleteStorageFilesByUrl(uploadedUrls, [...prevUrls, ...getPhotoUrlsInUse()]);
      }
      alert(`儲存御朱印帳失敗：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "儲存御朱印帳";
    }
  };

  // 刪除帳本（封面照片一起刪）；該帳本內的御朱印紀錄不會被刪除，只是在總表的「所屬御朱印帳」欄會顯示「已刪除帳本」
  window.deleteBookItem = async function (bookId) {
    if (!confirm("確定要刪除這本御朱印帳嗎？（封面會一起刪除，既有御朱印紀錄不會被刪除）")) return;
    const book = state.books.find((b) => b.id === bookId);
    try {
      await deleteDoc(doc(db, "goshuin_books", bookId));
      if (book) await deleteStorageFilesByUrl([book.coverUrl, book.coverOriginalUrl], getPhotoUrlsInUse({ exceptBookId: bookId }));
      const { selectedBookFilter } = state;
      if (selectedBookFilter === bookId) {
        state.selectedBookFilter = "ALL_BOOKS";
      }
    } catch (err) {
      alert(`刪除御朱印帳失敗：${err.message}`);
    }
  };

  return {
    renderBooksShelf,
    populateBookSelectOptions,
    resetBookForm,
    renderBooksManageList
  };
}
