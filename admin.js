// 帳號與管理員模組：個人資料（顯示名稱）、管理員的成員角色管理
// 【2-3 新增】從原本的 app.js 搬出。

import { db, doc, updateDoc, updateProfile } from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
import { PRESET_SHRINES, PRESET_PLACE_IDS, PRESET_COORD_FIXES } from "./data.js";
import { calculateDistanceKm } from "./shared.js";

// 建立「帳號與管理員」模組：個人資料、成員角色管理、社寺 placeId 查詢工具。
// deps 需傳入同步公開資料、刷新角色畫面、載入 Google 地圖的函式
export function createAdminModule(deps) {
  const { syncMyPublicProfileNow, applyRoleUI, loadGoogleMapsOnce } = deps;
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

  // ===== 【placeId】社寺 placeId 查詢工具（管理員用，通常只需執行一次）=====
  // 為還沒有 placeId 的內建社寺與社群社寺，用 Google 搜尋「名稱＋附近位置」找出 placeId：
  //   - 社群社寺：直接寫回 shared_shrines
  //   - 內建社寺：產生 PRESET_PLACE_IDS 對照表，複製後貼到 data.js
  const PLACE_MATCH_MAX_KM = 1.5; // 搜尋結果離原座標超過這個距離就不採用
  const PLACE_MATCH_WARN_KM = 0.5; // 超過這個距離會標示「請確認」
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let placeIdToolOutputText = "";
  let placeIdToolOutputTarget = "export const PRESET_PLACE_IDS = {};"; // 複製後要取代 data.js 的哪一行
  const COORD_FIX_MIN_KM = 0.2; // Google 座標與目前座標相差超過這個距離才修正

  // 顯示要貼回 data.js 的文字
  function showToolOutput(text, target, hint) {
    placeIdToolOutputText = text;
    placeIdToolOutputTarget = target;
    document.getElementById("placeIdToolOutputHint").textContent = hint;
    document.getElementById("placeIdToolOutput").value = text;
    document.getElementById("placeIdToolOutputWrap").style.display = "block";
  }

  // 等待 Google Places 函式庫載入（最多約 10 秒）
  async function waitForPlacesApi() {
    if (!window.google?.maps?.places?.Place?.searchByText && typeof loadGoogleMapsOnce === "function") {
      loadGoogleMapsOnce();
    }
    for (let i = 0; i < 40; i++) {
      if (window.google?.maps?.places?.Place?.searchByText) return true;
      await sleep(250);
    }
    return false;
  }

  // 查一間社寺：依 Google 的排序，取第一筆在原座標 1.5 km 內的結果
  async function lookupPlaceId(shrine) {
    try {
      const { places } = await window.google.maps.places.Place.searchByText({
        textQuery: shrine.name,
        fields: ["id", "displayName", "location"],
        locationBias: { center: { lat: shrine.lat, lng: shrine.lng }, radius: 3000 },
        language: "zh-TW",
        region: "JP",
        maxResultCount: 5
      });
      for (const p of places || []) {
        if (!p?.id || !p.location) continue;
        const lat = typeof p.location.lat === "function" ? p.location.lat() : p.location.lat;
        const lng = typeof p.location.lng === "function" ? p.location.lng() : p.location.lng;
        const km = calculateDistanceKm(shrine.lat, shrine.lng, lat, lng);
        if (km > PLACE_MATCH_MAX_KM) continue;
        const rawName = p.displayName;
        const googleName = typeof rawName === "string" ? rawName : (rawName?.text || "");
        return { status: km > PLACE_MATCH_WARN_KM ? "far" : "ok", placeId: p.id, googleName, km };
      }
      return { status: "notfound" };
    } catch (err) {
      return { status: "error", message: err?.message || String(err) };
    }
  }

  // 結果列表的一列
  function placeIdResultRowHtml(row) {
    const label = {
      ok: "✓",
      far: "⚠ 請確認",
      notfound: "✗ 找不到",
      error: "✗ 查詢失敗",
      saveFailed: "✗ 寫入失敗"
    }[row.status] || row.status;
    const detail = row.placeId
      ? `Google：${escapeHtml(row.googleName || "")}（${row.km.toFixed(2)} km）`
      : escapeHtml(row.message || "沿用名稱＋位置比對");
    return `
      <div class="member-row" style="font-size:12px;">
        <div>
          <div><strong>${escapeHtml(row.name)}</strong> <span class="tag">${row.source === "preset" ? "內建" : "社群"}</span></div>
          <div class="text-muted-xs">${detail}</div>
        </div>
        <span style="white-space:nowrap; font-weight:700; color:${row.status === "ok" ? "#15803d" : (row.status === "far" ? "#b45309" : "#b91c1c")};">${label}</span>
      </div>
    `;
  }

  // 產生要貼回 data.js 的 PRESET_PLACE_IDS（保留原本已有的，加上這次查到的）
  function buildPresetPlaceIdsText(presetRows) {
    const lines = [];
    PRESET_SHRINES.forEach((s) => {
      const row = presetRows.find((r) => r.name === s.name);
      const placeId = row?.placeId || PRESET_PLACE_IDS[s.name];
      if (!placeId) return;
      const note = row?.status === "far"
        ? ` // ⚠ 請確認：Google 名稱「${String(row.googleName || "").replace(/[\r\n]/g, " ")}」，距離 ${row.km.toFixed(2)} km`
        : "";
      lines.push(`  ${JSON.stringify(s.name)}: ${JSON.stringify(placeId)},${note}`);
    });
    return `export const PRESET_PLACE_IDS = {\n${lines.join("\n")}\n};`;
  }

  window.runPlaceIdLookup = async function () {
    if (state.currentUserProfile.role !== "admin") return;
    const btn = document.getElementById("placeIdToolBtn");
    const statusEl = document.getElementById("placeIdToolStatus");
    const resultsEl = document.getElementById("placeIdToolResults");
    const outputWrap = document.getElementById("placeIdToolOutputWrap");

    const hasCoords = (s) => typeof s.lat === "number" && typeof s.lng === "number";
    const presetTargets = PRESET_SHRINES.filter((s) => !s.placeId && hasCoords(s));
    const sharedTargets = state.sharedShrines.filter((s) => !s.placeId && s.name && hasCoords(s));
    const total = presetTargets.length + sharedTargets.length;

    if (!total) {
      statusEl.textContent = "所有內建社寺與社群社寺都已經有 placeId，不需要再查詢。";
      return;
    }
    if (!confirm(`將為 ${presetTargets.length} 間內建社寺、${sharedTargets.length} 間社群社寺查詢 Google placeId（共 ${total} 次 Google 搜尋）。要開始嗎？`)) return;

    btn.disabled = true;
    resultsEl.innerHTML = "";
    outputWrap.style.display = "none";
    statusEl.textContent = "正在載入 Google 地圖...";

    if (!(await waitForPlacesApi())) {
      statusEl.textContent = "Google 地圖載入失敗，請先切到地圖分頁確認地圖能正常顯示，再試一次。";
      btn.disabled = false;
      return;
    }

    const rows = [];
    const queue = [
      ...presetTargets.map((s) => ({ source: "preset", shrine: s })),
      ...sharedTargets.map((s) => ({ source: "shared", shrine: s }))
    ];

    for (let i = 0; i < queue.length; i++) {
      const { source, shrine } = queue[i];
      statusEl.textContent = `查詢中 ${i + 1} / ${queue.length}：${shrine.name}`;
      const result = await lookupPlaceId(shrine);
      const row = { source, name: shrine.name, ...result };

      if (source === "shared" && row.placeId) {
        try {
          await updateDoc(doc(db, "shared_shrines", shrine.id), { placeId: row.placeId });
        } catch (err) {
          row.status = "saveFailed";
          row.message = `寫入資料庫失敗：${err?.message || err}`;
          row.placeId = "";
        }
      }

      rows.push(row);
      resultsEl.insertAdjacentHTML("beforeend", placeIdResultRowHtml(row));
      await sleep(150); // 放慢一點，避免短時間打太多次 Google
    }

    const count = (st) => rows.filter((r) => r.status === st).length;
    const saveFailed = count("saveFailed");
    statusEl.innerHTML = `
      完成：✓ ${count("ok")}、⚠ 請確認 ${count("far")}、✗ 找不到 ${count("notfound") + count("error")}
      ${saveFailed ? `<br><span style="color:#b91c1c;">有 ${saveFailed} 間社群社寺寫入失敗，可能是 Firestore 規則不允許管理員修改 shared_shrines。</span>` : ""}
      <br>找不到的社寺會沿用「名稱＋位置」比對，不影響使用。
    `;

    const presetRows = rows.filter((r) => r.source === "preset");
    if (presetRows.some((r) => r.placeId)) {
      showToolOutput(
        buildPresetPlaceIdsText(presetRows),
        "export const PRESET_PLACE_IDS = {};",
        "內建社寺的對照表（標示 ⚠ 的請確認 Google 名稱是否正確，不對的那一行可以刪掉）："
      );
    }
    btn.disabled = false;
  };

  // 【座標修正】用 placeId 向 Google 取回內建社寺的正確座標，產生 PRESET_COORD_FIXES
  window.runPresetCoordFix = async function () {
    if (state.currentUserProfile.role !== "admin") return;
    const btn = document.getElementById("coordFixToolBtn");
    const statusEl = document.getElementById("placeIdToolStatus");
    const resultsEl = document.getElementById("placeIdToolResults");
    const targets = PRESET_SHRINES.filter((s) => s.placeId);

    if (!targets.length) {
      statusEl.textContent = "內建社寺還沒有 placeId，請先執行「開始查詢」並更新 data.js。";
      return;
    }
    if (!confirm(`將向 Google 取回 ${targets.length} 間內建社寺的座標，找出位置偏差超過 ${COORD_FIX_MIN_KM * 1000} 公尺的社寺。要開始嗎？`)) return;

    btn.disabled = true;
    resultsEl.innerHTML = "";
    document.getElementById("placeIdToolOutputWrap").style.display = "none";
    statusEl.textContent = "正在載入 Google 地圖...";
    if (!(await waitForPlacesApi())) {
      statusEl.textContent = "Google 地圖載入失敗，請先切到地圖分頁確認地圖能正常顯示，再試一次。";
      btn.disabled = false;
      return;
    }

    const fixes = { ...PRESET_COORD_FIXES };
    let fixCount = 0;
    let failCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const s = targets[i];
      statusEl.textContent = `取得座標 ${i + 1} / ${targets.length}：${s.name}`;
      try {
        const place = new window.google.maps.places.Place({ id: s.placeId });
        await place.fetchFields({ fields: ["location"] });
        const lat = typeof place.location.lat === "function" ? place.location.lat() : place.location.lat;
        const lng = typeof place.location.lng === "function" ? place.location.lng() : place.location.lng;
        const km = calculateDistanceKm(s.lat, s.lng, lat, lng);
        if (km > COORD_FIX_MIN_KM) {
          fixes[s.name] = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), km };
          fixCount += 1;
          resultsEl.insertAdjacentHTML("beforeend", `
            <div class="member-row" style="font-size:12px;">
              <div><strong>${escapeHtml(s.name)}</strong><div class="text-muted-xs">移動 ${km.toFixed(2)} km → ${lat.toFixed(5)}, ${lng.toFixed(5)}</div></div>
              <span style="font-weight:700; color:#b45309;">將修正</span>
            </div>
          `);
        }
      } catch (err) {
        failCount += 1;
        resultsEl.insertAdjacentHTML("beforeend", `
          <div class="member-row" style="font-size:12px;">
            <div><strong>${escapeHtml(s.name)}</strong><div class="text-muted-xs">${escapeHtml(err?.message || String(err))}</div></div>
            <span style="font-weight:700; color:#b91c1c;">✗ 失敗</span>
          </div>
        `);
      }
      await sleep(100);
    }

    statusEl.textContent = `完成：需要修正 ${fixCount} 間${failCount ? `、取得失敗 ${failCount} 間` : ""}，其餘位置偏差都在 ${COORD_FIX_MIN_KM * 1000} 公尺內。`;
    const names = PRESET_SHRINES.map((s) => s.name).filter((n) => fixes[n]);
    if (names.length) {
      const lines = names.map((n) => {
        const f = fixes[n];
        const note = typeof f.km === "number" ? ` // 移動 ${f.km.toFixed(2)} km` : "";
        return `  ${JSON.stringify(n)}: { lat: ${f.lat}, lng: ${f.lng} },${note}`;
      });
      showToolOutput(
        `export const PRESET_COORD_FIXES = {\n${lines.join("\n")}\n};`,
        "export const PRESET_COORD_FIXES = {};",
        "內建社寺的座標修正表："
      );
    }
    btn.disabled = false;
  };

  // 複製內建社寺的 PRESET_PLACE_IDS
  window.copyPlaceIdOutput = async function () {
    const outputEl = document.getElementById("placeIdToolOutput");
    try {
      await navigator.clipboard.writeText(placeIdToolOutputText);
      alert(`已複製！請貼到 data.js，取代原本的 ${placeIdToolOutputTarget} 那一行。`);
    } catch {
      outputEl.focus();
      outputEl.select();
      alert("無法自動複製，已幫你選取文字，請按 Ctrl+C（手機請長按）複製。");
    }
  };

  return { renderAdminUsersList };
}
