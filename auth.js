// 登入驗證與角色畫面模組：Email 登入／註冊／登出、登入狀態監聽、管理員/成員畫面切換、成員篩選

import {
  auth, db, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updateProfile, sendPasswordResetEmail, doc, getDoc, setDoc, serverTimestamp
} from "./firebase.js";
import { state } from "./state.js";
import { applyPlatformHeaderMode, renderUserIdentity, hidePasswords } from "./ui.js";
import { getVisibleMemberBooks, isAdmin, isSingleBookFilter } from "./shared.js";

// 建立「登入驗證」模組：登入／註冊／登出、登入狀態監聽、角色畫面與成員篩選。回傳 startAuthWatcher 等函式
export function createAuthModule(deps) {
  const { mapController, renderTable, renderBooksShelf, cleanupListeners, startListeners } = deps;

  let authMode = "login"; // 登入表單模式（"login" 或 "register"）
  let pendingRegisterName = ""; // 註冊時輸入的顯示名稱，給 ensureUserDoc 建立 users 文件時使用

  // 監聽 Firebase 登入狀態變化：未登入顯示 authGate，已登入載入資料與地圖
  function startAuthWatcher() {
    onAuthStateChanged(auth, async (user) => {
      cleanupListeners();
      hidePasswords(); // 登入或登出後，密碼欄一律改回隱藏

      if (!user) {
        state.currentAuthUser = null;
        state.currentUserProfile = { uid: "", displayName: "", email: "", role: "member" };
        state.allUsersMap = new Map();
        state.publicProfiles = [];
        state.records = [];
        state.sharedShrines = [];
        state.books = [];
        state.customRoutes = [];
        state.testAccountUids = new Set();
        state.selectedRouteId = null;
        state.selectedMemberFilter = "ALL_MEMBERS";

        // 未登入時加上 not-logged-in 樣式，隱藏上方工具列，僅顯示登入畫面
        document.body.classList.add("not-logged-in");
        document.getElementById("authGate").style.display = "block";
        document.getElementById("appMain").style.display = "none";
        document.getElementById("bottomNav").style.display = "none";
        document.getElementById("syncStatusText").textContent = "請先登入以同步雲端資料";
        applyPlatformHeaderMode();
        return;
      }

      state.currentAuthUser = user;
      // 已登入時移除 not-logged-in 樣式，讓上方工具列依網頁版／PWA 模式正常顯示
      document.body.classList.remove("not-logged-in");
      document.getElementById("authGate").style.display = "none";
      document.getElementById("appMain").style.display = "block";
      document.getElementById("bottomNav").style.display = "grid";
      applyPlatformHeaderMode();

      // 讀不到成員資料（例如網路斷線、規則設定錯誤）時，不啟動後續功能，並顯示原因
      try {
        await ensureUserDoc(user);
      } catch (err) {
        console.error("讀取成員資料失敗：", err);
        document.getElementById("syncStatusText").textContent = `讀取成員資料失敗：${err.message}（請重新整理頁面）`;
        alert(`讀取成員資料失敗，請確認網路後重新整理頁面。\n\n${err.message}`);
        return;
      }
      if (state.currentAuthUser !== user) return; // 讀取期間已登出或換帳號
      applyRoleUI();

      startListeners();

      mapController.loadGoogleMapsOnce();
    });
  }

  // 確保登入者在 Firestore users 集合中有對應文件並更新頂部/選單顯示名稱與角色徽章
  async function ensureUserDoc(user) {
    const userRef = doc(db, "users", user.uid);
    const snap = await getDoc(userRef);
    // 註冊時登入狀態會比 updateProfile 先觸發，所以優先用註冊表單輸入的名稱
    const fallbackName = pendingRegisterName || user.displayName || (user.email ? user.email.split("@")[0] : "旅人");
    pendingRegisterName = "";

    if (!snap.exists()) {
      const newProfile = {
        uid: user.uid,
        email: user.email || "",
        displayName: fallbackName,
        role: "member",
        createdAt: serverTimestamp()
      };
      await setDoc(userRef, newProfile);
      state.currentUserProfile = newProfile;
    } else {
      const data = snap.data();
      state.currentUserProfile = {
        uid: user.uid,
        email: user.email || data.email || "",
        displayName: data.displayName || fallbackName,
        role: data.role === "admin" ? "admin" : "member"
      };
    }

    renderUserIdentity();
  }

  // 依據使用者角色（admin / member）顯示或隱藏管理功能與成員篩選器
  function applyRoleUI() {
    const admin = isAdmin();
    document.getElementById("webAdminUsersBtn").style.display = admin ? "inline-block" : "none";
    document.getElementById("moreAdminUsersBtn").style.display = admin ? "flex" : "none";
    document.getElementById("memberFilter").style.display = admin ? "inline-block" : "none";
    // 成員篩選只對管理員有作用（一般成員固定只看自己的，見 shared.js getVisibleMemberRecords）
    rebuildMemberFilterOptions();
    updateScopeHint();
  }

  // 重新建立管理員專用的成員篩選下拉選單選項
  function rebuildMemberFilterOptions() {
    const memberFilter = document.getElementById("memberFilter");
    if (!isAdmin()) return;

    const prev = memberFilter.value || state.selectedMemberFilter || "ALL_MEMBERS";
    memberFilter.innerHTML = `<option value="ALL_MEMBERS">全部成員紀錄</option>`;

    const optionsMap = new Map();
    state.allUsersMap.forEach((u, uid) => optionsMap.set(uid, u.displayName || u.email || uid));
    state.records.forEach((r) => {
      if (r.ownerUid && !optionsMap.has(r.ownerUid)) {
        optionsMap.set(r.ownerUid, r.ownerName || r.ownerUid);
      }
    });

    optionsMap.forEach((name, uid) => {
      memberFilter.add(new Option(`${name} 的紀錄`, uid));
    });

    memberFilter.value = Array.from(optionsMap.keys()).includes(prev) || prev === "ALL_MEMBERS" ? prev : "ALL_MEMBERS";
    state.selectedMemberFilter = memberFilter.value;
  }

  // 更新地圖上方目前檢視範圍的提示文字
  function updateScopeHint() {
    if (!isAdmin()) {
      document.getElementById("mapScopeHint").textContent = "目前顯示：我的收集＋社群共享";
      return;
    }
    if (state.selectedMemberFilter === "ALL_MEMBERS") {
      document.getElementById("mapScopeHint").textContent = "管理員檢視：全部成員紀錄＋社群共享";
    } else {
      const targetName = state.allUsersMap.get(state.selectedMemberFilter)?.displayName || state.selectedMemberFilter;
      document.getElementById("mapScopeHint").textContent = `管理員檢視：${targetName} 的紀錄＋社群共享`;
    }
  }

  // 管理員切換成員篩選時更新地圖、社寺清單與總表
  window.onMemberFilterChange = function () {
    state.selectedMemberFilter = document.getElementById("memberFilter").value;
    // 書架只列該成員的帳本；原本選的帳本若不屬於該成員，改回「全部御朱印」
    const bookFilter = state.selectedBookFilter;
    if (isSingleBookFilter(bookFilter) && !getVisibleMemberBooks().some((b) => b.id === bookFilter)) {
      state.selectedBookFilter = "ALL_BOOKS";
    }
    updateScopeHint();
    mapController.renderMapMarkers();
    window.renderShrineList();
    renderBooksShelf();
    renderTable();
  };

  // 切換登入與註冊表單模式
  window.switchAuthMode = function (mode) {
    authMode = mode;
    document.getElementById("tabAuthLogin").classList.toggle("active", mode === "login");
    document.getElementById("tabAuthRegister").classList.toggle("active", mode === "register");
    document.getElementById("registerNameGroup").style.display = mode === "register" ? "block" : "none";
    document.getElementById("authSubmitBtn").textContent = mode === "login" ? "登入" : "註冊並登入";
    document.getElementById("authErrorMsg").textContent = "";
    document.getElementById("authInfoMsg").textContent = "";
    // 「忘記密碼」只在登入模式顯示
    document.getElementById("forgotPasswordRow").style.display = mode === "login" ? "" : "none";
  };

  // 忘記密碼：寄一封重設密碼的信到上方填的信箱（Firebase 寄送，信件內容用繁體中文）。
  // 沒註冊的信箱 Firebase 也不會報錯（避免被拿來試探誰有註冊），所以訊息寫「如果有註冊」
  window.handleForgotPassword = async function () {
    const email = document.getElementById("authEmail").value.trim();
    const errEl = document.getElementById("authErrorMsg");
    const infoEl = document.getElementById("authInfoMsg");
    errEl.textContent = "";
    infoEl.textContent = "";
    if (!email) {
      errEl.textContent = "請先在上方「電子信箱」欄填入註冊時用的信箱，再按「忘記密碼」。";
      document.getElementById("authEmail").focus();
      return;
    }
    const btn = document.getElementById("forgotPasswordBtn");
    btn.disabled = true;
    try {
      auth.languageCode = "zh-TW";
      await sendPasswordResetEmail(auth, email);
      infoEl.textContent = `如果 ${email} 有註冊，幾分鐘內會收到「重設密碼」的信，點信裡的連結設定新密碼後再回來登入。沒看到信的話，請檢查垃圾郵件。`;
    } catch (err) {
      errEl.textContent = err.code === "auth/invalid-email"
        ? "信箱格式不正確，請檢查一下。"
        : `寄送失敗：${err.message}`;
    } finally {
      btn.disabled = false;
    }
  };

  // 處理 Email + 密碼登入或註冊
  window.handleEmailAuth = async function (event) {
    event.preventDefault();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;
    const displayName = document.getElementById("authDisplayName").value.trim();
    const errEl = document.getElementById("authErrorMsg");
    errEl.textContent = "";
    document.getElementById("authInfoMsg").textContent = "";

    try {
      if (authMode === "login") {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        // users 文件統一由 ensureUserDoc 建立（登入狀態一變就會執行），
        // 這裡不再另外寫入，避免兩邊同時寫入時，名稱被「信箱前綴」蓋掉
        const finalName = displayName || email.split("@")[0];
        pendingRegisterName = finalName;
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(cred.user, { displayName: finalName });
      }
    } catch (err) {
      pendingRegisterName = "";
      errEl.textContent = `驗證失敗：${err.message}`;
    }
  };

  // 登出目前帳號
  window.handleLogout = async function () {
    await signOut(auth);
  };

  return { startAuthWatcher, applyRoleUI, rebuildMemberFilterOptions };
}
