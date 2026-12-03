// 匯出匯入模組：CSV／JSON 匯出、JSON 備份匯入至雲端

import { db, doc, setDoc, serverTimestamp } from "./firebase.js";
import { PREFECTURES } from "./data.js";
import { state } from "./state.js";
import { getTodayLocal, getRecordCreatedDate, formatLocalDateTime, makeId, downloadTextFile } from "./utils.js";

// 建立「匯出匯入」模組。deps 需傳入 getFilteredRecords（取得目前篩選後的紀錄）
export function createExportModule(deps) {
  const { getFilteredRecords } = deps;

  // 匯出目前篩選後的御朱印紀錄為 CSV（加 BOM，Excel 開啟中文才不會亂碼）
  window.exportCSV = function () {
    const rows = getFilteredRecords();
    const headers = ["神社/寺廟", "所屬御朱印帳", "記錄成員", "都道府縣", "參拜日期", "新增時間", "御朱印種類", "初穗料", "參拜筆記"];
    const lines = [
      headers.join(","),
      ...rows.map((r) => [
        r.shrineName, r.bookName, r.ownerDisplay, r.prefecture, r.visitDate, formatLocalDateTime(getRecordCreatedDate(r), true), r.goshuinType, r.fee ?? 0, r.notes || ""
      ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","))
    ];
    downloadTextFile(`goshuin_${getTodayLocal()}.csv`, "﻿" + lines.join("\n"), "text/csv;charset=utf-8;");
  };

  // 匯出目前篩選後的御朱印紀錄為 JSON
  window.exportJSON = function () {
    downloadTextFile(`goshuin_${getTodayLocal()}.json`, JSON.stringify(getFilteredRecords(), null, 2), "application/json");
  };

  // 匯入 JSON 備份檔至目前登入者的 Firestore 紀錄
  window.importJSONToCloud = async function (event) {
    const file = event.target.files?.[0];
    if (!file || !state.currentAuthUser) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data)) throw new Error("格式不正確");

      let importedCount = 0;
      for (const item of data) {
        if (!item.shrineName) continue;
        await setDoc(doc(db, "goshuin_records", makeId("rec")), {
          shrineName: String(item.shrineName),
          prefecture: PREFECTURES.includes(item.prefecture) ? item.prefecture : "東京都",
          bookId: "",
          visitDate: item.visitDate || getTodayLocal(),
          goshuinType: item.goshuinType || "手寫直書",
          fee: Number(item.fee || 0),
          notes: item.notes || "",
          photoUrl: item.photoUrl || "",
          // 保留地點資訊，匯入後才對得上地圖上的社寺
          placeId: item.placeId || "",
          lat: typeof item.lat === "number" ? item.lat : null,
          lng: typeof item.lng === "number" ? item.lng : null,
          address: item.address || "",
          info: item.info || "",
          ownerUid: state.currentAuthUser.uid,
          ownerName: state.currentUserProfile.displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        importedCount += 1;
      }
      alert(`已匯入 ${importedCount} 筆資料至雲端！`);
    } catch (err) {
      alert(`匯入失敗：${err.message}`);
    } finally {
      event.target.value = "";
    }
  };
}
