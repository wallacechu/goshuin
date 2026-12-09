// 帳號與管理員模組：個人資料（顯示名稱）、管理員的成員角色管理與刪除成員資料
// （社寺 placeId 查詢工具與清理沒用到的照片在 admin-tools.js）

import {
  db, storage, doc, setDoc, updateDoc, deleteDoc, serverTimestamp, updateProfile, ref, listAll, deleteObject,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword
} from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
import { isAdmin, isTestAccount, ROLE_LABELS } from "./shared.js";
import { renderUserIdentity, openModal, closeModal } from "./ui.js";

// 建立「帳號與管理員」模組。deps 需傳入同步公開資料、刷新角色畫面的函式
export function createAdminModule(deps) {
  const { syncMyPublicProfileNow, applyRoleUI } = deps;

  // 開啟個人資料設定視窗
  window.openProfileModal = function () {
    document.getElementById("profileEmailInput").value = state.currentUserProfile.email || "";
    document.getElementById("profileNameInput").value = state.currentUserProfile.displayName || "";
    document.getElementById("changePasswordForm").reset();
    openModal("profileModal");
  };

  // 儲存更新後的顯示名稱（同步 Auth、users 文件與公開巡禮資料）
  window.saveProfileName = async function () {
    if (!state.currentAuthUser) return;
    const newName = document.getElementById("profileNameInput").value.trim();
    if (!newName) {
      alert("請輸入顯示名稱");
      return;
    }

    try {
      await updateProfile(state.currentAuthUser, { displayName: newName });
      await updateDoc(doc(db, "users", state.currentAuthUser.uid), { displayName: newName });
      state.currentUserProfile.displayName = newName;
      renderUserIdentity();
      await syncMyPublicProfileNow();
      closeModal("profileModal");
    } catch (err) {
      alert(`更新名稱失敗：${err.message}`);
    }
  };

  // 修改自己的登入密碼：Firebase 規定改密碼前要再驗證一次目前的密碼
  window.changeMyPassword = async function (event) {
    event.preventDefault();
    const user = state.currentAuthUser;
    if (!user) return;
    const current = document.getElementById("currentPasswordInput").value;
    const next = document.getElementById("newPasswordInput").value;
    const confirmNext = document.getElementById("confirmPasswordInput").value;
    if (next !== confirmNext) {
      alert("兩次輸入的新密碼不一樣，請再確認一次。");
      return;
    }
    if (next === current) {
      alert("新密碼和目前的密碼一樣，請換一個新密碼。");
      return;
    }

    const btn = document.getElementById("changePasswordBtn");
    btn.disabled = true;
    btn.textContent = "修改中...";
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
      await updatePassword(user, next);
      document.getElementById("changePasswordForm").reset();
      alert("密碼已修改，下次登入請使用新密碼。");
    } catch (err) {
      const messages = {
        "auth/invalid-credential": "目前的密碼不正確。",
        "auth/wrong-password": "目前的密碼不正確。",
        "auth/weak-password": "新密碼太簡單了，至少要 6 碼。",
        "auth/too-many-requests": "嘗試太多次了，請稍等幾分鐘再試。"
      };
      alert(`修改密碼失敗：${messages[err.code] || err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "修改密碼";
    }
  };

  // 開啟管理員成員角色管理視窗
  window.openAdminUsersModal = function () {
    if (!isAdmin()) return;
    renderAdminUsersList();
    openModal("adminUsersModal");
  };

  // 收集所有成員：users 裡的成員，加上「users 已刪除、但還留有廣場資料／紀錄／帳本」的殘留帳號
  function collectMemberEntries() {
    const map = new Map();
    state.allUsersMap.forEach((u, uid) => map.set(uid, { uid, displayName: u.displayName, email: u.email, role: u.role, hasUserDoc: true }));
    const addOrphan = (uid, name) => {
      if (uid && !map.has(uid)) map.set(uid, { uid, displayName: name || "", email: "", role: "member", hasUserDoc: false });
    };
    state.publicProfiles.forEach((p) => addOrphan(p.uid, p.displayName));
    state.records.forEach((r) => addOrphan(r.ownerUid, r.ownerName));
    state.books.forEach((b) => addOrphan(b.ownerUid, ""));
    return Array.from(map.values());
  }

  // 渲染成員角色清單（含「刪除資料」按鈕；自己不能刪自己）
  function renderAdminUsersList() {
    const wrap = document.getElementById("adminUsersList");
    if (!wrap) return;
    wrap.innerHTML = collectMemberEntries().map((u) => {
      const isSelf = u.uid === state.currentAuthUser?.uid;
      const roleSelect = u.hasUserDoc
        ? `<select class="role-select" onchange="changeUserRole('${escapeJs(u.uid)}', this.value)">
            <option value="member" ${u.role !== "admin" ? "selected" : ""}>${ROLE_LABELS.member}</option>
            <option value="admin" ${u.role === "admin" ? "selected" : ""}>${ROLE_LABELS.admin}</option>
          </select>`
        : `<span class="tag">成員資料已刪除</span>`;
      // 測試帳號：名片、自訂路線、社群地點只有管理員與本人看得到（自己不能設）
      const testToggle = isSelf
        ? ""
        : `<label class="test-account-toggle" title="打勾後，這個帳號的名片、自訂路線與新增的地點只有管理員與本人看得到">
            <input type="checkbox" ${isTestAccount(u.uid) ? "checked" : ""} onchange="toggleTestAccount('${escapeJs(u.uid)}', this.checked)" />
            測試帳號
          </label>`;
      const deleteBtn = isSelf
        ? ""
        : `<button type="button" class="btn-danger btn-row" onclick="deleteMemberData('${escapeJs(u.uid)}')">刪除資料</button>`;
      return `
        <div class="member-row">
          <div class="member-row-main">
            <div><strong>${escapeHtml(u.displayName || "未命名")}</strong> ${isSelf ? `<span class="tag">你</span>` : ""}</div>
            <div class="text-muted-xs break-all">${escapeHtml(u.email || u.uid)}</div>
          </div>
          <div class="row-actions">
            ${testToggle}
            ${roleSelect}
            ${deleteBtn}
          </div>
        </div>
      `;
    }).join("");
  }

  // 設定／取消測試帳號（名單存在 app_config/test_accounts，所有成員都讀得到，才能在畫面上隱藏）
  window.toggleTestAccount = async function (uid, isTest) {
    if (!isAdmin() || !uid) return;
    const next = new Set(state.testAccountUids);
    if (isTest) next.add(uid);
    else next.delete(uid);
    try {
      await setDoc(doc(db, "app_config", "test_accounts"), {
        uids: Array.from(next),
        updatedAt: serverTimestamp(),
        updatedBy: state.currentAuthUser?.uid || ""
      });
    } catch (err) {
      alert(`設定測試帳號失敗：${err.message}`);
      renderAdminUsersList(); // 勾選框改回原本的狀態
    }
  };

  // ===== 刪除成員資料（管理員用）=====
  // 會刪除：御朱印紀錄、御朱印帳、照片與封面（Storage）、巡禮廣場資料（public_profiles）、成員資料（users）
  // 會保留：社群共享社寺（shared_shrines）、自訂路線（custom_routes），因為其他成員也看得到、可能也在用
  // 無法刪除：登入帳號（Firebase Authentication），網頁沒有權限，需到 Firebase 主控台手動刪除
  window.deleteMemberData = async function (targetUid) {
    if (!isAdmin() || !targetUid) return;
    if (targetUid === state.currentAuthUser?.uid) {
      alert("不能刪除自己的資料。");
      return;
    }

    const entry = collectMemberEntries().find((u) => u.uid === targetUid);
    const name = entry?.displayName || targetUid;
    const records = state.records.filter((r) => r.ownerUid === targetUid);
    const books = state.books.filter((b) => b.ownerUid === targetUid);

    const typed = prompt(
      `即將刪除「${name}」的資料，刪除後無法復原：\n` +
      `・御朱印紀錄 ${records.length} 筆（含照片）\n` +
      `・御朱印帳 ${books.length} 本（含封面）\n` +
      `・巡禮廣場資料、成員資料\n\n` +
      `社群共享社寺與自訂路線會保留。\n` +
      `確定要刪除的話，請輸入「刪除」兩個字：`
    );
    if (typed === null) return;
    if (typed.trim() !== "刪除") {
      alert("輸入不正確，已取消。");
      return;
    }

    const statusEl = document.getElementById("adminDeleteStatus");
    const setStatus = (text) => { if (statusEl) statusEl.textContent = text; };
    const failures = [];

    // 1. 御朱印紀錄
    for (let i = 0; i < records.length; i++) {
      setStatus(`刪除御朱印紀錄 ${i + 1} / ${records.length}...`);
      try {
        await deleteDoc(doc(db, "goshuin_records", records[i].id));
      } catch (err) {
        failures.push(`紀錄「${records[i].shrineName}」：${err.message}`);
      }
    }

    // 2. 御朱印帳
    for (let i = 0; i < books.length; i++) {
      setStatus(`刪除御朱印帳 ${i + 1} / ${books.length}...`);
      try {
        await deleteDoc(doc(db, "goshuin_books", books[i].id));
      } catch (err) {
        failures.push(`帳本「${books[i].name}」：${err.message}`);
      }
    }

    // 3. 照片與封面：先列出整個資料夾刪除；無法列出時，改刪紀錄與帳本上記錄的照片網址
    setStatus("刪除照片與封面...");
    let photoCount = 0;
    const photoRefs = [];
    for (const folder of [`goshuin_photos/${targetUid}`, `book_covers/${targetUid}`]) {
      try {
        const listed = await listAll(ref(storage, folder));
        photoRefs.push(...listed.items);
      } catch {
        const urls = folder.startsWith("goshuin_photos")
          ? records.flatMap((r) => [r.photoUrl, r.photoOriginalUrl])
          : books.flatMap((b) => [b.coverUrl, b.coverOriginalUrl]);
        urls.filter(Boolean).forEach((url) => {
          try { photoRefs.push(ref(storage, url)); } catch { /* 不是 Storage 網址就略過 */ }
        });
      }
    }
    for (const fileRef of photoRefs) {
      try {
        await deleteObject(fileRef);
        photoCount += 1;
      } catch (err) {
        if (err?.code !== "storage/object-not-found") failures.push(`照片 ${fileRef.name}：${err.message}`);
      }
    }

    // 4. 巡禮廣場資料、成員資料（放最後，前面失敗時至少還看得到這位成員，可以再按一次）
    setStatus("刪除巡禮廣場資料與成員資料...");
    for (const col of ["public_books", "public_profiles", "users"]) {
      try {
        await deleteDoc(doc(db, col, targetUid));
      } catch (err) {
        failures.push(`${col}：${err.message}`);
      }
    }

    renderAdminUsersList();
    if (failures.length) {
      setStatus(`「${name}」的資料部分刪除失敗（${failures.length} 項），可以再按一次「刪除資料」重試。`);
      alert(
        `有 ${failures.length} 項刪除失敗，可能是 Firestore 或 Storage 的規則不允許管理員刪除其他成員的資料：\n\n` +
        failures.slice(0, 8).join("\n") + (failures.length > 8 ? `\n…還有 ${failures.length - 8} 項` : "")
      );
    } else {
      setStatus(`已刪除「${name}」的資料（紀錄 ${records.length} 筆、帳本 ${books.length} 本、照片 ${photoCount} 張）。請記得到 Firebase 主控台的 Authentication 刪除這個登入帳號。`);
    }
  };

  // 變更成員角色（member / admin）
  //   取消「自己」的管理員權限要先確認，且至少要留一位管理員；
  //   自己的角色改變後重新整理頁面，讓資料監聽範圍（全部／只有自己）一起切換
  window.changeUserRole = async function (targetUid, newRole) {
    if (!isAdmin()) return;
    const isSelf = targetUid === state.currentAuthUser.uid;
    if (isSelf && newRole !== "admin") {
      const adminCount = Array.from(state.allUsersMap.values()).filter((u) => u.role === "admin").length;
      if (adminCount <= 1) {
        alert("你是目前唯一的管理員，請先把另一位成員設為 admin，再取消自己的管理員權限。");
        renderAdminUsersList();
        return;
      }
      if (!confirm("確定要取消自己的管理員權限嗎？取消後頁面會重新整理，之後就無法再開啟成員管理。")) {
        renderAdminUsersList();
        return;
      }
    }
    try {
      await updateDoc(doc(db, "users", targetUid), { role: newRole });
      if (isSelf) {
        state.currentUserProfile.role = newRole;
        applyRoleUI();
        window.location.reload();
      }
    } catch (err) {
      alert(`更新角色失敗：${err.message}`);
      renderAdminUsersList();
    }
  };

  return { renderAdminUsersList };
}
