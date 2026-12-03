// 共用小工具：跳脫字元、本地日期、搜尋字數判斷、紀錄新增時間（不依賴其他模組，任何檔案都可以 import）

// 把文字轉成可以安全放進 HTML 顯示的寫法，避免神社名稱、筆記等欄位被塞進 <script> 之類的程式碼
export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// 把文字處理成可以安全放進 onclick="函式('這裡')" 的內容：
//   先處理 JavaScript 字串會出問題的字元（反斜線、單引號、換行），再整個做 HTML 跳脫。
//   onclick 本身用雙引號包住，只做 JS 跳脫的話，名稱裡的 " 就能提早結束 onclick 插入別的程式碼；
//   瀏覽器會先還原 HTML 跳脫再執行 JavaScript，所以兩層跳脫後結果是正確的。
export function escapeJs(str) {
  const jsSafe = String(str ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "\\'")
    .replace(/\r?\n/g, " ");
  return escapeHtml(jsSafe);
}

// 把 Date 轉成本地時間的文字：YYYY-MM-DD，withTime 為 true 時加上 HH:mm
export function formatLocalDateTime(date, withTime = false) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${ymd} ${pad(date.getHours())}:${pad(date.getMinutes())}` : ymd;
}

// 本地時區的今天（YYYY-MM-DD）。不要用 toISOString()：那是 UTC 日期，在日本早上 9 點前會變成昨天
export function getTodayLocal() {
  return formatLocalDateTime(new Date());
}

// 產生文件 ID：前綴_毫秒時間_5 碼亂數（例如 rec_1733112345678_ab3k9）。
// 紀錄的新增時間在 createdAt 還沒回來時，會從 ID 裡的時間推算（getRecordCreatedDate）
export function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// 邊打字邊查 Google 地點前，字數是否足夠（省 Places API 用量）：
// 含中文／日文 → 至少 2 字；純英文／數字 → 至少 3 字。按搜尋按鈕時不受此限制
export function isSearchTextLongEnough(text) {
  const t = String(text || "").trim();
  const hasCjk = /[぀-ヿ㐀-鿿]/.test(t);
  return t.length >= (hasCjk ? 2 : 3);
}

// 紀錄的「新增時間」（Date；查不到時回傳 null）：
//   1. createdAt（存檔時寫入的 Firebase 伺服器時間）
//   2. 紀錄 ID 裡的時間（rec_<13 位毫秒>_xxxxx）：剛按儲存、伺服器時間還沒回來，或很早期沒有 createdAt 的紀錄
export function getRecordCreatedDate(record) {
  const c = record?.createdAt;
  if (c && typeof c.toDate === "function") return c.toDate();
  if (c && Number.isFinite(c.seconds)) return new Date(c.seconds * 1000);
  const m = /^rec_(\d{13})_/.exec(String(record?.id || ""));
  if (m) return new Date(Number(m[1]));
  return null;
}

// 下載文字內容成檔案（CSV、JSON 匯出用）
export function downloadTextFile(filename, content, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // 等瀏覽器開始下載後再釋放暫存網址
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
