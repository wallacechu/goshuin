// 帳號與管理員模組：個人資料（顯示名稱）、管理員的成員角色管理
// 【2-3 新增】從原本的 app.js 搬出。

import { db, doc, updateDoc, updateProfile } from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";

// 建立「帳號與管理員」模組：個人資料、成員角色管理。deps 需傳入同步公開資料與刷新角色畫面的函式
export function createAdminModule(deps) {
  const { syncMyPublicProfileNow, applyRoleUI } = deps;
  const closeModal = (...args) => window.closeModal(...args);

  // 開啟個人資料設定視窗
  window.openProfileModal = function () {
    document.getElementById("profileEmailInput").value = state.currentUserProfile.email || "";
    document.getElementById("profileNameInput").value = state.currentUserProfile.displayName || "";
    document.getElementById("profileModal").classList.add("open");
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
      document.getElementById("webUserName").textContent = newName;
      document.getElementById("moreUserName").textContent = newName;
      await syncMyPublicProfileNow();
      closeModal("profileModal");
    } catch (err) {
      alert(`更新名稱失敗：${err.message}`);
    }
  };

  // 開啟管理員成員角色管理視窗
  window.openAdminUsersModal = function () {
    if (state.currentUserProfile.role !== "admin") return;
    renderAdminUsersList();
    document.getElementById("adminUsersModal").classList.add("open");
  };

  // 渲染成員角色清單
  function renderAdminUsersList() {
    const wrap = document.getElementById("adminUsersList");
    if (!wrap) return;
    const usersArr = Array.from(state.allUsersMap.values());
    wrap.innerHTML = usersArr.map((u) => {
      const isSelf = u.uid === state.currentAuthUser?.uid;
      return `
        <div class="member-row">
          <div>
            <div><strong>${escapeHtml(u.displayName || "未命名")}</strong> ${isSelf ? `<span class="tag">你</span>` : ""}</div>
            <div class="text-muted-xs">${escapeHtml(u.email || u.uid)}</div>
          </div>
          <select onchange="changeUserRole('${escapeJs(u.uid)}', this.value)" style="width:auto; padding:6px 8px; font-size:12px;">
            <option value="member" ${u.role !== "admin" ? "selected" : ""}>member</option>
            <option value="admin" ${u.role === "admin" ? "selected" : ""}>admin</option>
          </select>
        </div>
      `;
    }).join("");
  }

  // 變更成員角色（member / admin）
  window.changeUserRole = async function (targetUid, newRole) {
    if (state.currentUserProfile.role !== "admin") return;
    try {
      await updateDoc(doc(db, "users", targetUid), { role: newRole });
      if (targetUid === state.currentAuthUser.uid) {
        state.currentUserProfile.role = newRole;
        applyRoleUI();
      }
    } catch (err) {
      alert(`更新角色失敗：${err.message}`);
    }
  };

  return { renderAdminUsersList };
}
