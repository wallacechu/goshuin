// 管理員工具（成員管理視窗底部）：社寺 placeId 與座標「查詢並儲存」、清理 Storage 裡沒用到的照片

import { db, storage, doc, setDoc, updateDoc, serverTimestamp, ref, listAll, deleteObject, getMetadata } from "./firebase.js";
import { state } from "./state.js";
import { escapeHtml, escapeJs } from "./utils.js";
import { PRESET_SHRINES } from "./data.js";
import { calculateDistanceKm, isAdmin } from "./shared.js";
import { getStoragePathFromUrl } from "./photo-storage.js";
import { readGooglePlace } from "./place-search.js";

// 建立「管理員工具」模組。deps 需傳入載入 Google 地圖的函式（查詢 placeId 要用 Google Places）
export function createAdminToolsModule(deps) {
  const { loadGoogleMapsOnce } = deps;

  // ===== 社寺 placeId 與座標查詢工具 =====
  // 為還沒有 placeId 的社寺，用 Google 搜尋「名稱＋附近位置」，一次取得 placeId 與正確座標：
  //   - 社群社寺：placeId 直接寫回 shared_shrines
  //   - 內建社寺：placeId 與座標寫進 Firestore 的 app_config/preset_places，
  //     所有人開網頁時由 listeners.js 自動套用（不需要再修改 data.js）
  //   - 搜尋結果離原座標 0.5～1.5 km 的「請確認」項目不會自動存，管理員看過 Google 名稱後按「採用」才存
  const PLACE_MATCH_MAX_KM = 1.5; // 搜尋結果離原座標超過這個距離就不採用
  const PLACE_MATCH_WARN_KM = 0.5; // 超過這個距離要管理員確認
  const COORD_FIX_MIN_KM = 0.2; // Google 座標與目前座標相差超過這個距離才記下新座標
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const pendingPresetResults = new Map(); // 社寺名稱 → 等待「採用」的查詢結果

  // 等待 Google Places 函式庫載入（最多約 10 秒）
  async function waitForPlacesApi() {
    if (!window.google?.maps?.places?.Place?.searchByText) loadGoogleMapsOnce();
    for (let i = 0; i < 40; i++) {
      if (window.google?.maps?.places?.Place?.searchByText) return true;
      await sleep(250);
    }
    return false;
  }

  // 查一間社寺：依 Google 的排序，取第一筆在原座標 1.5 km 內的結果（含 Google 的座標）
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
        const g = readGooglePlace(p);
        if (!g?.placeId) continue;
        const km = calculateDistanceKm(shrine.lat, shrine.lng, g.lat, g.lng);
        if (km > PLACE_MATCH_MAX_KM) continue;
        return {
          status: km > PLACE_MATCH_WARN_KM ? "far" : "ok",
          placeId: g.placeId,
          googleName: g.name,
          km,
          lat: Number(g.lat.toFixed(6)),
          lng: Number(g.lng.toFixed(6))
        };
      }
      return { status: "notfound" };
    } catch (err) {
      return { status: "error", message: err?.message || String(err) };
    }
  }

  // 把內建社寺的查詢結果寫進 app_config/preset_places（merge：只更新這幾間，其他保留）。
  // 座標與目前相差超過 200 公尺才記下新座標。
  async function savePresetPlaceResults(results) {
    const placeIds = {};
    const coords = {};
    results.forEach(({ shrine, placeId, lat, lng }) => {
      placeIds[shrine.name] = placeId;
      if (Number.isFinite(lat) && Number.isFinite(lng) &&
          calculateDistanceKm(shrine.lat, shrine.lng, lat, lng) > COORD_FIX_MIN_KM) {
        coords[shrine.name] = { lat, lng };
      }
    });
    const payload = {
      placeIds,
      updatedAt: serverTimestamp(),
      updatedBy: state.currentAuthUser?.uid || ""
    };
    if (Object.keys(coords).length) payload.coords = coords;
    await setDoc(doc(db, "app_config", "preset_places"), payload, { merge: true });
  }

  // 結果列表的一列；「請確認」的內建社寺多一個「採用」按鈕
  function placeIdResultRowHtml(row) {
    const label = {
      ok: "✓",
      saved: "✓ 已採用",
      far: "⚠ 請確認",
      notfound: "✗ 找不到",
      error: "✗ 查詢失敗",
      saveFailed: "✗ 寫入失敗"
    }[row.status] || row.status;
    const detail = row.placeId
      ? `Google：${escapeHtml(row.googleName || "")}（${row.km.toFixed(2)} km）`
      : escapeHtml(row.message || "沿用名稱＋位置比對");
    const tone = ["ok", "saved"].includes(row.status) ? "ok" : (row.status === "far" ? "warn" : "error");
    const adoptBtn = row.status === "far" && row.source === "preset"
      ? `<button type="button" class="btn-secondary btn-sm adopt-btn" onclick="adoptPresetPlaceResult('${escapeJs(row.name)}', this)">採用</button>`
      : "";
    return `
      <div class="member-row member-row-sm">
        <div>
          <div><strong>${escapeHtml(row.name)}</strong> <span class="tag">${row.source === "preset" ? "內建" : "社群"}</span></div>
          <div class="text-muted-xs">${detail}</div>
        </div>
        <span class="status-label text-${tone}" data-status-label>${label}${adoptBtn}</span>
      </div>
    `;
  }

  window.runPlaceIdLookup = async function () {
    if (!isAdmin()) return;
    const btn = document.getElementById("placeIdToolBtn");
    const statusEl = document.getElementById("placeIdToolStatus");
    const resultsEl = document.getElementById("placeIdToolResults");

    const hasCoords = (s) => typeof s.lat === "number" && typeof s.lng === "number";
    const presetTargets = PRESET_SHRINES.filter((s) => !s.placeId && hasCoords(s));
    const sharedTargets = state.sharedShrines.filter((s) => !s.placeId && s.name && hasCoords(s));
    const total = presetTargets.length + sharedTargets.length;

    if (!total) {
      statusEl.textContent = "所有內建社寺與社群社寺都已經有 placeId，不需要再查詢。";
      return;
    }
    if (!confirm(`將為 ${presetTargets.length} 間內建社寺、${sharedTargets.length} 間社群社寺查詢 Google placeId 與座標（共 ${total} 次 Google 搜尋），結果會直接存進資料庫。要開始嗎？`)) return;

    btn.disabled = true;
    resultsEl.innerHTML = "";
    pendingPresetResults.clear();
    statusEl.textContent = "正在載入 Google 地圖...";

    if (!(await waitForPlacesApi())) {
      statusEl.textContent = "Google 地圖載入失敗，請先切到地圖分頁確認地圖能正常顯示，再試一次。";
      btn.disabled = false;
      return;
    }

    const rows = [];
    const presetToSave = [];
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
      if (source === "preset" && row.status === "ok") presetToSave.push({ shrine, ...result });
      if (source === "preset" && row.status === "far") pendingPresetResults.set(shrine.name, { shrine, ...result });

      rows.push(row);
      resultsEl.insertAdjacentHTML("beforeend", placeIdResultRowHtml(row));
      await sleep(150); // 放慢一點，避免短時間打太多次 Google
    }

    // 內建社寺一次寫入（寫入後 listeners.js 會自動套用到地圖與成就）
    let presetSaveError = "";
    if (presetToSave.length) {
      statusEl.textContent = "正在儲存內建社寺的 placeId 與座標...";
      try {
        await savePresetPlaceResults(presetToSave);
      } catch (err) {
        presetSaveError = err?.message || String(err);
      }
    }

    const count = (st) => rows.filter((r) => r.status === st).length;
    const sharedSaveFailed = count("saveFailed");
    statusEl.innerHTML = `
      完成：✓ ${count("ok")}、⚠ 請確認 ${count("far")}、✗ 找不到 ${count("notfound") + count("error")}
      ${presetToSave.length && !presetSaveError ? `<br>已儲存 ${presetToSave.length} 間內建社寺的 placeId 與座標，所有人的地圖與成就會自動更新。` : ""}
      ${presetSaveError ? `<br><span class="text-error">內建社寺儲存失敗：${escapeHtml(presetSaveError)}。請確認 Firestore 規則已加上 app_config（管理員可寫）。</span>` : ""}
      ${count("far") ? "<br>⚠ 請確認的項目：看過 Google 名稱確實是同一間後，按「採用」才會儲存。" : ""}
      ${sharedSaveFailed ? `<br><span class="text-error">有 ${sharedSaveFailed} 間社群社寺寫入失敗，可能是 Firestore 規則不允許管理員修改 shared_shrines。</span>` : ""}
      <br>找不到的社寺會沿用「名稱＋位置」比對，不影響使用。
    `;
    btn.disabled = false;
  };

  // 採用一筆「請確認」的內建社寺結果
  window.adoptPresetPlaceResult = async function (name, buttonEl) {
    if (!isAdmin()) return;
    const result = pendingPresetResults.get(name);
    if (!result) return;
    if (buttonEl) buttonEl.disabled = true;
    try {
      await savePresetPlaceResults([result]);
      pendingPresetResults.delete(name);
      const label = buttonEl?.closest("[data-status-label]");
      if (label) {
        label.textContent = "✓ 已採用";
        label.className = "status-label text-ok";
      }
    } catch (err) {
      if (buttonEl) buttonEl.disabled = false;
      alert(`儲存失敗：${err?.message || err}\n請確認 Firestore 規則已加上 app_config（管理員可寫）。`);
    }
  };

  // ===== 清理沒用到的照片 =====
  // 找出 Storage 裡沒有任何紀錄、帳本、廣場資料在使用的照片，確認後刪除。
  // 用來清掉以前刪除紀錄時留下的檔案（現在刪除紀錄／帳本、更換或移除照片時會自動刪，平常不需要執行）。
  // 為了避免刪到「別人正在存檔、檔案已上傳但紀錄還沒寫入」的照片，30 分鐘內上傳的檔案一律不刪。
  window.runStorageCleanup = async function () {
    if (!isAdmin()) return;
    const btn = document.getElementById("storageCleanupBtn");
    const statusEl = document.getElementById("storageCleanupStatus");
    const resultsEl = document.getElementById("storageCleanupResults");
    const setStatus = (text) => { statusEl.textContent = text; };
    resultsEl.innerHTML = "";

    if (!state.recordsLoaded) {
      setStatus("御朱印紀錄還在載入中，請稍後再試。");
      return;
    }

    btn.disabled = true;
    try {
      // 1. 目前有在使用的檔案路徑
      const used = new Set();
      const addUsed = (url) => {
        const path = getStoragePathFromUrl(url);
        if (path) used.add(path);
      };
      state.records.forEach((r) => { addUsed(r.photoUrl); addUsed(r.photoOriginalUrl); });
      state.books.forEach((b) => { addUsed(b.coverUrl); addUsed(b.coverOriginalUrl); });
      state.publicProfiles.forEach((p) => { addUsed(p.featuredRecordPhotoUrl); addUsed(p.featuredBookCoverUrl); });

      // 2. 要檢查哪些成員的資料夾（成員名單＋紀錄、帳本、廣場資料上出現過的 uid）
      const uids = new Set([
        ...state.allUsersMap.keys(),
        ...state.records.map((r) => r.ownerUid),
        ...state.books.map((b) => b.ownerUid),
        ...state.publicProfiles.map((p) => p.uid)
      ].filter(Boolean));

      // 3. 列出每個資料夾的檔案，挑出沒在用的
      const candidates = [];
      const listFailures = [];
      for (const uid of uids) {
        for (const root of ["goshuin_photos", "book_covers"]) {
          setStatus(`檢查 ${root}/${uid} ...`);
          try {
            const listed = await listAll(ref(storage, `${root}/${uid}`));
            listed.items.forEach((item) => {
              if (!used.has(item.fullPath)) candidates.push(item);
            });
          } catch (err) {
            listFailures.push(`${root}/${uid}：${err.message}`);
          }
        }
      }

      // 4. 排除 30 分鐘內上傳的檔案，並取得檔案大小
      const recentLimit = Date.now() - 30 * 60 * 1000;
      const toDelete = [];
      for (let i = 0; i < candidates.length; i++) {
        setStatus(`確認檔案 ${i + 1} / ${candidates.length} ...`);
        try {
          const meta = await getMetadata(candidates[i]);
          if (Date.parse(meta.updated) > recentLimit) continue;
          toDelete.push({ item: candidates[i], size: Number(meta.size) || 0 });
        } catch (err) {
          if (err?.code !== "storage/object-not-found") listFailures.push(`${candidates[i].fullPath}：${err.message}`);
        }
      }

      const failNote = listFailures.length ? `（有 ${listFailures.length} 項無法檢查，詳見下方）` : "";
      const renderFailures = () => listFailures.length
        ? `<div class="text-error tool-failures">${listFailures.map((f) => `<div>${escapeHtml(f)}</div>`).join("")}</div>`
        : "";

      if (!toDelete.length) {
        setStatus(`沒有找到沒用到的照片。${failNote}`);
        resultsEl.innerHTML = renderFailures();
        return;
      }

      const totalMb = (toDelete.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(2);
      resultsEl.innerHTML = toDelete
        .map((f) => `<div>${escapeHtml(f.item.fullPath)}（${(f.size / 1024).toFixed(1)} KB）</div>`)
        .join("") + renderFailures();
      setStatus(`找到 ${toDelete.length} 個沒用到的檔案，共 ${totalMb} MB。${failNote}`);

      if (!confirm(`找到 ${toDelete.length} 個沒有任何紀錄或帳本在使用的檔案（共 ${totalMb} MB）。\n刪除後無法復原，確定要刪除嗎？`)) {
        setStatus(`已取消。找到 ${toDelete.length} 個沒用到的檔案，共 ${totalMb} MB（清單如下，未刪除）。`);
        return;
      }

      // 5. 刪除
      let deleted = 0;
      const deleteFailures = [];
      for (let i = 0; i < toDelete.length; i++) {
        setStatus(`刪除中 ${i + 1} / ${toDelete.length} ...`);
        try {
          await deleteObject(toDelete[i].item);
          deleted += 1;
        } catch (err) {
          if (err?.code === "storage/object-not-found") deleted += 1;
          else deleteFailures.push(`${toDelete[i].item.fullPath}：${err.message}`);
        }
      }
      setStatus(`已刪除 ${deleted} 個檔案（共 ${totalMb} MB）。${deleteFailures.length ? `有 ${deleteFailures.length} 個刪除失敗：` : ""}`);
      resultsEl.innerHTML = deleteFailures.map((f) => `<div class="text-error">${escapeHtml(f)}</div>`).join("");
    } catch (err) {
      setStatus(`清理失敗：${err.message}`);
    } finally {
      btn.disabled = false;
    }
  };
}
