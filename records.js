// 御朱印紀錄模組：負責御朱印紀錄新增/編輯/刪除、詳情檢視與總表篩選/排序/渲染


// 【修改 #2】引入「取得本地今天日期」的小工具
import { getTodayLocal, escapeHtml, escapeJs, isSearchTextLongEnough, getRecordCreatedDate, formatLocalDateTime } from "./utils.js";
import { db, storage, doc, setDoc, updateDoc, deleteDoc, serverTimestamp, ref, uploadString, getDownloadURL } from "./firebase.js";
import { PREFECTURES } from "./data.js";
import { state } from "./state.js";
import { findShrine, guessKindByName, isDuplicateCandidate, deleteStorageFilesByUrl, getPhotoUrlsInUse } from "./shared.js";

// 建立「御朱印紀錄」模組：新增／編輯／刪除、詳情、收集總表的篩選排序與渲染。
export function createRecordsModule(deps) {
  // 只剩「定義在 app.js / 其他模組」的函式需要傳入（共 7 項）
  const {
    mapController,
    getVisibleMemberRecords,
    ensureSharedShrineSaved,
    populateBookSelectOptions,
    initPhotoEditor,
    exportEditedPhoto,
    closeModal
  } = deps;

  // ===== 地圖位置（重新選擇地點）=====
  let recordLocationCandidates = [];
  let recordLocationTimer = null;
  // 目前地圖位置（座標、placeId）對應的社寺名稱；名稱被手動改掉時用來提醒「地點還是舊的」
  let locationPlaceName = "";

  // 讀取表單裡目前存的座標
  function getFormCoords() {
    const lat = parseFloat(document.getElementById("shrineLat").value);
    const lng = parseFloat(document.getElementById("shrineLng").value);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }

  // 更新「地圖位置」欄的文字；若座標所在的社寺縣名與表單選的縣名不同，顯示紅字提醒
  window.updateRecordLocationText = function () {
    const textEl = document.getElementById("recordLocationText");
    const warnEl = document.getElementById("recordLocationWarning");
    if (!textEl || !warnEl) return;

    const coords = getFormCoords();
    const name = document.getElementById("shrineName").value.trim();
    const pref = document.getElementById("prefecture").value;
    const address = document.getElementById("shrineAddress").value;
    const placeId = document.getElementById("shrinePlaceId").value;

    if (!coords) {
      textEl.innerHTML = "尚未設定地圖位置（存檔時若找得到同名、同縣的社寺會自動帶入；否則不會顯示在地圖上）";
      warnEl.style.display = "none";
      return;
    }

    textEl.innerHTML = `${address ? `<strong>${escapeHtml(address)}</strong><br>` : ""}座標：${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;

    // 用 placeId（沒有時用「名稱＋座標」）找出地圖上對應的社寺，比對縣名
    const shrineAtCoords = (name || placeId) ? findShrine({ name, lat: coords.lat, lng: coords.lng, placeId }) : null;
    const warnings = [];
    // 名稱改過、但沒有重新選擇地點：座標與 placeId 仍是原本那間社寺
    if (locationPlaceName && name && name !== locationPlaceName) {
      warnings.push(`⚠ 名稱已改為「${name}」，但地圖位置仍是「${locationPlaceName}」。若是不同的社寺，請按「重新選擇地點」；只是改寫法可忽略。`);
    }
    if (shrineAtCoords && shrineAtCoords.pref && pref && shrineAtCoords.pref !== pref) {
      warnings.push(`⚠ 目前位置是「${shrineAtCoords.pref}」的${shrineAtCoords.name}，但上方選的是「${pref}」。若位置不對，請按「重新選擇地點」。`);
    }
    warnEl.innerHTML = warnings.map(escapeHtml).join("<br>");
    warnEl.style.display = warnings.length ? "block" : "none";
  };

  // 開關地點搜尋框
  function setRecordLocationPickerOpen(isOpen) {
    const picker = document.getElementById("recordLocationPicker");
    const btn = document.getElementById("recordLocationToggleBtn");
    const input = document.getElementById("recordLocationSearchInput");
    const dropdown = document.getElementById("recordLocationDropdown");
    if (!picker) return;
    picker.style.display = isOpen ? "block" : "none";
    if (btn) btn.textContent = isOpen ? "取消" : "重新選擇地點";
    clearTimeout(recordLocationTimer);
    recordLocationCandidates = [];
    if (dropdown) { dropdown.innerHTML = ""; dropdown.classList.remove("open"); }
    if (input) {
      input.value = isOpen ? document.getElementById("shrineName").value.trim() : "";
      if (isOpen) {
        input.focus();
        if (input.value) window.handleRecordLocationSearchInput();
      }
    }
  }

  window.toggleRecordLocationPicker = function () {
    const picker = document.getElementById("recordLocationPicker");
    const willOpen = picker && picker.style.display === "none";
    // Google 搜尋需要地圖腳本，還沒載入時先載入
    if (willOpen && !window.google?.maps) mapController.loadGoogleMapsOnce();
    setRecordLocationPickerOpen(willOpen);
  };

  // 渲染地點搜尋結果
  function renderRecordLocationDropdown(candidates) {
    recordLocationCandidates = candidates;
    const dropdown = document.getElementById("recordLocationDropdown");
    if (!dropdown) return;
    if (!candidates.length) {
      dropdown.innerHTML = "";
      dropdown.classList.remove("open");
      return;
    }
    dropdown.innerHTML = candidates.map((c, idx) => `
      <button type="button" class="search-result-item" onclick="selectRecordLocationCandidate(${idx})">
        <div>
          <div class="search-result-title">${escapeHtml(c.name)}</div>
          <div class="search-result-sub">${escapeHtml(c.pref || "")}・${escapeHtml(c.address || "")}</div>
        </div>
        <span class="search-result-badge">${c.source === "google" ? "Google 地圖" : "地圖既有地點"}</span>
      </button>
    `).join("");
    dropdown.classList.add("open");
  }

  // 輸入時：先顯示地圖既有地點，停止打字 0.32 秒後（且字數足夠）才補查 Google
  window.handleRecordLocationSearchInput = function () {
    const q = document.getElementById("recordLocationSearchInput").value.trim();
    clearTimeout(recordLocationTimer);
    if (!q) {
      renderRecordLocationDropdown([]);
      return;
    }

    const localMatches = mapController.searchLocalShrines(q);
    renderRecordLocationDropdown(localMatches);

    recordLocationTimer = setTimeout(async () => {
      const latest = document.getElementById("recordLocationSearchInput").value.trim();
      if (latest !== q || !isSearchTextLongEnough(q)) return;
      const googleMatches = await mapController.searchPlacesTextNew(q);
      const merged = [...localMatches];
      googleMatches.forEach((gm) => {
        if (!merged.some((m) => isDuplicateCandidate(m, gm))) {
          merged.push(gm);
        }
      });
      renderRecordLocationDropdown(merged.slice(0, 10));
    }, 320);
  };

  // 選定地點：名稱、縣名、座標、地址一起換成新地點（名稱一致才能對上地圖標記）
  window.selectRecordLocationCandidate = function (index) {
    const item = recordLocationCandidates[index];
    if (!item) return;
    document.getElementById("shrineName").value = item.name;
    if (item.pref && PREFECTURES.includes(item.pref)) document.getElementById("prefecture").value = item.pref;
    document.getElementById("shrineLat").value = String(item.lat);
    document.getElementById("shrineLng").value = String(item.lng);
    document.getElementById("shrineAddress").value = item.address || "";
    document.getElementById("shrineInfo").value = item.info || "";
    document.getElementById("shrinePlaceId").value = item.placeId || ""; // 【placeId】
    locationPlaceName = item.name;
    setRecordLocationPickerOpen(false);
    window.updateRecordLocationText();
  };

  // 刪除指定御朱印紀錄，並一起刪掉 Storage 上的照片與原圖
  async function deleteRecord(id) {
    if (!confirm("確定要刪除這筆御朱印紀錄嗎？（照片也會一起刪除）")) return;
    const item = state.records.find((r) => r.id === id);
    try {
      await deleteDoc(doc(db, "goshuin_records", id));
      closeModal("detailModal");
    } catch (err) {
      alert(`刪除失敗：${err.message}`);
      return;
    }
    // 紀錄刪掉後才刪照片：照片刪失敗時紀錄已不在，殘留檔案可用管理員的「清理沒用到的照片」清掉
    // 其他紀錄還在用的同一張照片（例如 JSON 匯入的副本）不刪
    if (item) {
      await deleteStorageFilesByUrl([item.photoUrl, item.photoOriginalUrl], getPhotoUrlsInUse({ exceptRecordId: id }));
    }
  }

  // 依帳本、都道府縣、關鍵字篩選並排序紀錄
  function getFilteredRecords() {
    const { books, allUsersMap, selectedBookFilter, sortKey, sortAsc } = state;
    const kw = (document.getElementById("searchInput").value || "").trim().toLowerCase();
    const pref = document.getElementById("prefFilter").value;
    const bookMap = new Map(books.map((b) => [b.id, b.name]));

    return getVisibleMemberRecords()
      .map((r) => ({
        ...r,
        bookName: r.bookId ? (bookMap.get(r.bookId) || "已刪除帳本") : "未指定帳本",
        ownerDisplay: r.ownerName || allUsersMap.get(r.ownerUid)?.displayName || "成員",
        // 新增時間（毫秒數，用來排序；查不到時當作 0 排在最舊）
        createdAtMs: getRecordCreatedDate(r)?.getTime() || 0
      }))
      .filter((r) => {
        if (selectedBookFilter === "UNASSIGNED" && r.bookId) return false;
        if (selectedBookFilter !== "ALL_BOOKS" && selectedBookFilter !== "UNASSIGNED" && r.bookId !== selectedBookFilter) {
          return false;
        }
        const matchPref = !pref || r.prefecture === pref;
        const matchKw =
          !kw ||
          // 欄位可能是空的（例如很舊或匯入的資料），先轉成字串再比對，避免整張表出錯
          String(r.shrineName || "").toLowerCase().includes(kw) ||
          r.bookName.toLowerCase().includes(kw) ||
          String(r.goshuinType || "").toLowerCase().includes(kw) ||
          String(r.ownerDisplay || "").toLowerCase().includes(kw) ||
          (r.notes || "").toLowerCase().includes(kw);
        return matchPref && matchKw;
      })
      .sort((a, b) => {
        let va = a[sortKey] ?? "";
        let vb = b[sortKey] ?? "";
        if (sortKey === "fee") {
          va = Number(va);
          vb = Number(vb);
        }
        if (va < vb) return sortAsc ? -1 : 1;
        if (va > vb) return sortAsc ? 1 : -1;
        return 0;
      });
  }

  // 渲染總表統計數據列與表格資料列
  function renderTable() {
    const { currentUserProfile, currentAuthUser } = state;
    const list = getFilteredRecords();
    const tbody = document.getElementById("recordsTableBody");

    const totalFee = list.reduce((sum, r) => sum + Number(r.fee || 0), 0);
    const uniquePrefs = new Set(list.map((r) => r.prefecture));
    document.getElementById("statCount").textContent = `${list.length} 枚`;
    document.getElementById("statFee").textContent = `¥${totalFee.toLocaleString()}`;
    document.getElementById("statPref").textContent = `${uniquePrefs.size} / 47`;

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; color:var(--muted); padding:24px;">目前分類尚無御朱印紀錄。</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map((r) => {
      const canModify = currentUserProfile.role === "admin" || r.ownerUid === currentAuthUser.uid;
      return `
        <tr>
          <td>
            ${r.photoUrl
              ? `<img src="${escapeHtml(r.photoUrl)}" class="table-thumb" alt="${escapeHtml(r.shrineName)}" onclick="openDetailModal('${escapeJs(r.id)}')" style="cursor:pointer;" />`
              : `<div class="table-no-img">無圖</div>`}
          </td>
          <td><strong>${escapeHtml(r.shrineName)}</strong></td>
          <td><span class="tag tag-book">${escapeHtml(r.bookName)}</span></td>
          <td>${escapeHtml(r.ownerDisplay)}</td>
          <td>${escapeHtml(r.prefecture)}</td>
          <td>${escapeHtml(r.visitDate)}</td>
          <td>${escapeHtml(formatLocalDateTime(getRecordCreatedDate(r)) || "—")}</td>
          <td><span class="tag">${escapeHtml(r.goshuinType)}</span></td>
          <td>¥${Number(r.fee || 0).toLocaleString()}</td>
          <td class="notes-cell" title="${escapeHtml(r.notes || "")}">${escapeHtml(r.notes || "")}</td>
          <td style="white-space:nowrap;">
            <button class="btn-secondary" style="padding:5px 8px; font-size:12px;" onclick="openDetailModal('${escapeJs(r.id)}')">詳情</button>
            ${canModify ? `<button class="btn-secondary" style="padding:5px 8px; font-size:12px;" onclick="openEditModal('${escapeJs(r.id)}')">編輯</button>` : ""}
          </td>
        </tr>
      `;
    }).join("");
  }

  // 掛載 HTML inline 事件會呼叫的御朱印紀錄相關 window 函式
  window.openAddModal = function () {
    const { selectedBookFilter } = state;
    document.getElementById("formModalTitle").textContent = "新增御朱印紀錄";
    document.getElementById("recordForm").reset();
    document.getElementById("editId").value = "";
    document.getElementById("editOwnerUid").value = "";
    document.getElementById("editOwnerName").value = "";
    document.getElementById("editPhotoUrl").value = "";
    document.getElementById("shrineLat").value = "";
    document.getElementById("shrineLng").value = "";
    document.getElementById("shrineAddress").value = "";
    document.getElementById("shrineInfo").value = "";
    document.getElementById("shrinePlaceId").value = ""; // 【placeId】
    // 【修改 #2】新增紀錄時，預設參拜日期改用本地時間
    document.getElementById("visitDate").value = getTodayLocal();
    document.getElementById("fee").value = 500;
    locationPlaceName = "";
    setRecordLocationPickerOpen(false);
    window.updateRecordLocationText();
    populateBookSelectOptions(selectedBookFilter !== "ALL_BOOKS" && selectedBookFilter !== "UNASSIGNED" ? selectedBookFilter : "");
    initPhotoEditor("record", "");
    document.getElementById("formModal").classList.add("open");
  };

  // 從地圖資訊視窗按「加入御朱印紀錄」：開啟新增表單，並帶入神社名稱、地區、座標、地址
  window.openAddFromMap = function (name, pref, lat, lng, address = "", info = "", placeId = "") {
    window.openAddModal();
    if (name) document.getElementById("shrineName").value = name;
    if (pref && PREFECTURES.includes(pref)) document.getElementById("prefecture").value = pref;
    if (typeof lat === "number" && !Number.isNaN(lat)) document.getElementById("shrineLat").value = String(lat);
    if (typeof lng === "number" && !Number.isNaN(lng)) document.getElementById("shrineLng").value = String(lng);
    if (address) document.getElementById("shrineAddress").value = address;
    if (info) document.getElementById("shrineInfo").value = info;
    if (placeId) document.getElementById("shrinePlaceId").value = placeId; // 【placeId】
    locationPlaceName = name || "";
    window.updateRecordLocationText();
  };

  // 開啟編輯視窗：把指定紀錄的資料與照片帶入表單（「編輯」按鈕只會顯示給本人或管理員）
  window.openEditModal = function (id) {
    const { records, currentAuthUser, currentUserProfile } = state;
    const item = records.find((r) => r.id === id);
    if (!item) return;

    document.getElementById("formModalTitle").textContent = "編輯御朱印紀錄";
    document.getElementById("editId").value = item.id;
    document.getElementById("editOwnerUid").value = item.ownerUid || currentAuthUser.uid;
    document.getElementById("editOwnerName").value = item.ownerName || currentUserProfile.displayName;
    document.getElementById("editPhotoUrl").value = item.photoUrl || "";
    document.getElementById("shrineLat").value = item.lat ?? "";
    document.getElementById("shrineLng").value = item.lng ?? "";
    document.getElementById("shrineAddress").value = item.address ?? "";
    document.getElementById("shrineInfo").value = item.info ?? "";
    document.getElementById("shrinePlaceId").value = item.placeId || ""; // 【placeId】
    document.getElementById("shrineName").value = item.shrineName;
    document.getElementById("prefecture").value = item.prefecture;
    locationPlaceName = (item.lat != null || item.placeId) ? (item.shrineName || "") : "";
    setRecordLocationPickerOpen(false);
    window.updateRecordLocationText();
    populateBookSelectOptions(item.bookId || "");
    document.getElementById("visitDate").value = item.visitDate;
    document.getElementById("goshuinType").value = item.goshuinType;
    document.getElementById("fee").value = item.fee ?? 500;
    document.getElementById("notes").value = item.notes || "";
    document.getElementById("photoInput").value = "";
    // 有原圖時載入原圖並套回上次的編輯參數（裁掉的部分可以再拉回來）；舊照片沒有原圖就直接編輯目前的照片
    initPhotoEditor("record", item.photoOriginalUrl || item.photoUrl || "", {
      hasOriginal: Boolean(item.photoOriginalUrl),
      edit: item.photoOriginalUrl ? item.photoEdit : null
    });

    closeModal("detailModal");
    document.getElementById("formModal").classList.add("open");
  };

  // 處理御朱印照片檔案選取：選檔後即視為可上傳狀態，不必先裁切
  window.handlePhotoChange = function (event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      // 新選的照片會被當成新的原圖，存檔時一定會上傳
      initPhotoEditor("record", reader.result, { isNewFile: true });
    };
    reader.readAsDataURL(file);
  };

  // 儲存御朱印紀錄（照片有變動時上傳編輯後的圖，需要時也上傳原圖；沒變動就保留原網址）
  window.saveRecord = async function (event) {
    event.preventDefault();
    const { currentAuthUser, currentUserProfile, photoEditStates } = state;
    if (!currentAuthUser) return;

    const btn = document.getElementById("saveRecordBtn");
    btn.disabled = true;
    btn.textContent = "上傳同步中...";

    // 這次上傳到 Storage 的照片網址；資料寫入失敗時要刪掉，避免雲端留下沒用到的照片
    const uploadedUrls = [];
    let dataWritten = false;
    let prevUrls = [];

    try {
      const existingId = document.getElementById("editId").value;
      const recordId = existingId || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      // 編輯前的照片網址：存檔成功後，用來刪掉不再使用的舊檔案
      const prevItem = existingId ? state.records.find((r) => r.id === existingId) : null;
      prevUrls = prevItem ? [prevItem.photoUrl, prevItem.photoOriginalUrl] : [];

      const shrineName = document.getElementById("shrineName").value.trim();
      const prefecture = document.getElementById("prefecture").value;
      const bookId = document.getElementById("bookSelect").value || "";
      const visitDate = document.getElementById("visitDate").value;
      const goshuinType = document.getElementById("goshuinType").value;
      const fee = Number(document.getElementById("fee").value || 0);
      const notes = document.getElementById("notes").value.trim();

      let lat = document.getElementById("shrineLat").value ? Number(document.getElementById("shrineLat").value) : null;
      let lng = document.getElementById("shrineLng").value ? Number(document.getElementById("shrineLng").value) : null;
      let address = document.getElementById("shrineAddress").value || "";
      let info = document.getElementById("shrineInfo").value || "";
      let placeId = document.getElementById("shrinePlaceId").value || "";

      // 【同名社寺修正】用「名稱＋座標（沒座標時用縣名）」找社寺，避免同名不同縣的神社被套用到別間的座標
      // 【placeId】有 placeId 時優先用 placeId 找；紀錄本身沒有 placeId 時，沿用找到的那間社寺的 placeId
      const preset = findShrine({ name: shrineName, lat, lng, pref: prefecture, placeId });
      if (preset) {
        if (!placeId && preset.placeId) placeId = preset.placeId;
        if (lat === null || Number.isNaN(lat)) lat = preset.lat;
        if (lng === null || Number.isNaN(lng)) lng = preset.lng;
        if (!address) address = preset.address || "";
        if (!info) info = preset.info || "";
      }

      // 新地點順便存進社群共享社寺；這一步失敗（例如網路不穩）不影響紀錄本身的儲存
      if (typeof lat === "number" && !Number.isNaN(lat) && typeof lng === "number" && !Number.isNaN(lng)) {
        try {
          await ensureSharedShrineSaved({
            name: shrineName,
            pref: prefecture,
            kind: guessKindByName(shrineName),
            lat,
            lng,
            address,
            info,
            placeId
          });
        } catch (err) {
          console.warn("存入共享社寺失敗（紀錄仍會儲存）：", err);
        }
      }

      let photoUrl = document.getElementById("editPhotoUrl").value || "";
      const st = photoEditStates?.record || {};
      // 原圖網址與編輯參數只在照片有變動時才寫入，沒動照片就維持雲端上的值
      const photoFields = {};

      if (st.removed) {
        photoUrl = "";
        photoFields.photoOriginalUrl = "";
        photoFields.photoEdit = null;
      } else if (st.src && (st.dirty || !photoUrl)) {
        const exported = await exportEditedPhoto("record", { maxSide: 950, quality: 0.78 });
        if (exported) {
          const basePath = `goshuin_photos/${currentAuthUser.uid}/${recordId}`;
          if (exported.originalDataUrl) {
            const originalRef = ref(storage, `${basePath}_original.jpg`);
            await uploadString(originalRef, exported.originalDataUrl, "data_url");
            photoFields.photoOriginalUrl = await getDownloadURL(originalRef);
            uploadedUrls.push(photoFields.photoOriginalUrl);
          }
          const storageRef = ref(storage, `${basePath}.jpg`);
          await uploadString(storageRef, exported.editedDataUrl, "data_url");
          photoUrl = await getDownloadURL(storageRef);
          uploadedUrls.push(photoUrl);
          photoFields.photoEdit = exported.edit;
        }
      }

      const ownerUid = existingId
        ? (document.getElementById("editOwnerUid").value || currentAuthUser.uid)
        : currentAuthUser.uid;
      const ownerName = existingId
        ? (document.getElementById("editOwnerName").value || currentUserProfile.displayName)
        : currentUserProfile.displayName;

      const payload = {
        shrineName,
        prefecture,
        bookId,
        visitDate,
        goshuinType,
        fee,
        notes,
        photoUrl,
        lat,
        lng,
        address,
        info,
        placeId,
        ownerUid,
        ownerName,
        ...photoFields,
        updatedAt: serverTimestamp()
      };

      if (existingId) {
        await updateDoc(doc(db, "goshuin_records", recordId), payload);
      } else {
        await setDoc(doc(db, "goshuin_records", recordId), {
          ...payload,
          createdAt: serverTimestamp()
        });
      }
      dataWritten = true;

      // 照片有變動時，刪掉不再使用的舊檔案（例如移除照片、或舊命名方式的照片改存成新檔名）
      if (prevItem && (st.removed || photoFields.photoEdit !== undefined)) {
        await deleteStorageFilesByUrl(
          [prevItem.photoUrl, prevItem.photoOriginalUrl],
          [photoUrl, photoFields.photoOriginalUrl ?? prevItem.photoOriginalUrl, ...getPhotoUrlsInUse({ exceptRecordId: recordId })]
        );
      }

      closeModal("formModal");
    } catch (err) {
      // 照片已上傳但資料沒寫進去：刪掉剛上傳的檔案（與原本同路徑、或別筆還在用的不刪）
      if (!dataWritten && uploadedUrls.length) {
        await deleteStorageFilesByUrl(uploadedUrls, [...prevUrls, ...getPhotoUrlsInUse()]);
      }
      alert(`儲存失敗：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "儲存至雲端";
    }
  };

  // 開啟御朱印詳情視窗：顯示照片與各欄位；本人或管理員才會看到底部的編輯／刪除按鈕
  window.openDetailModal = function (id) {
    const { records, books, allUsersMap, currentUserProfile, currentAuthUser } = state;
    const item = records.find((r) => r.id === id);
    if (!item) return;

    const bookObj = books.find((b) => b.id === item.bookId);
    const bookLabel = bookObj ? bookObj.name : "未指定御朱印帳";
    const ownerLabel = item.ownerName || allUsersMap.get(item.ownerUid)?.displayName || "成員";

    document.getElementById("detailTitle").textContent = item.shrineName;
    document.getElementById("detailContent").innerHTML = `
      ${item.photoUrl ? `<img src="${escapeHtml(item.photoUrl)}" class="detail-img" alt="${escapeHtml(item.shrineName)}" />` : ""}
      <p class="detail-line"><strong>都道府縣：</strong>${escapeHtml(item.prefecture)}</p>
      <p class="detail-line"><strong>所屬御朱印帳：</strong>${escapeHtml(bookLabel)}</p>
      <p class="detail-line"><strong>記錄成員：</strong>${escapeHtml(ownerLabel)}</p>
      <p class="detail-line"><strong>參拜日期：</strong>${escapeHtml(item.visitDate)}</p>
      <p class="detail-line"><strong>新增時間：</strong>${escapeHtml(formatLocalDateTime(getRecordCreatedDate(item), true) || "（無紀錄）")}</p>
      <p class="detail-line"><strong>御朱印種類：</strong>${escapeHtml(item.goshuinType)}</p>
      <p class="detail-line"><strong>初穗料：</strong>¥${Number(item.fee || 0).toLocaleString()}</p>
      ${item.address ? `<p class="detail-line"><strong>地址：</strong>${escapeHtml(item.address)}</p>` : ""}
      <div style="margin-top:10px;">
        <strong>參拜筆記：</strong>
        <div class="detail-notes" style="margin-top:6px;">${escapeHtml(item.notes || "（無筆記）")}</div>
      </div>
    `;

    const canModify = currentUserProfile.role === "admin" || item.ownerUid === currentAuthUser.uid;
    const footer = document.getElementById("detailFooterActions");
    footer.style.display = canModify ? "flex" : "none";

    document.getElementById("detailEditBtn").onclick = () => window.openEditModal(item.id);
    document.getElementById("detailDeleteBtn").onclick = () => deleteRecord(item.id);

    document.getElementById("detailModal").classList.add("open");
  };

  return {
    getFilteredRecords,
    renderTable
  };
}
