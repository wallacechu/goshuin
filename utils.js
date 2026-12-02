// 共用小工具：放在這裡的函式，各個檔案都可以用 import 引入使用
// （【新增檔案】原本 escapeHtml / escapeJs 寫在 app.js 裡，現在集中搬到這裡）

// ------------------------------------------------------------
// escapeHtml：把文字裡的特殊符號轉成安全的寫法，再放進網頁裡顯示
// 作用：避免有人把 <script> 之類的惡意程式碼塞進神社名稱、筆記等欄位
// ------------------------------------------------------------
export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// ------------------------------------------------------------
// 【修改 #1】escapeJs：把文字處理成可以安全放進 onclick="函式('這裡')" 的內容
//
// 原本的問題：只處理了反斜線和單引號，沒有處理雙引號。
//   但 onclick="..." 本身就是用雙引號包起來的，
//   如果神社名稱裡剛好有一個 " ，就能提早結束 onclick，並插入別的程式碼。
//   因為「共享神社」是所有成員都看得到的資料，所以這會影響到別人。
//
// 現在的做法分兩步：
//   第 1 步：先處理 JavaScript 字串會出問題的字元（反斜線、單引號、換行）
//   第 2 步：再整個做 HTML 跳脫（把 " < > & 都轉掉）
//   瀏覽器讀取時會先還原 HTML 跳脫，再執行 JavaScript，所以最後結果是正確的。
// ------------------------------------------------------------
export function escapeJs(str) {
  const jsSafe = String(str ?? "")
    .replaceAll("\\", "\\\\")   // 反斜線 \ → \\
    .replaceAll("'", "\\'")     // 單引號 ' → \'
    .replace(/\r?\n/g, " ");    // 換行會讓 JS 字串壞掉，改成空白
  return escapeHtml(jsSafe);    // 第 2 步：HTML 層級的跳脫
}

// ------------------------------------------------------------
// 【修改 #2】getTodayLocal：取得「你手機／電腦目前所在時區」的今天日期，格式 YYYY-MM-DD
//
// 原本的問題：用 new Date().toISOString() 取的是「世界標準時間（UTC）」的日期。
//   在日本（UTC+9）早上 9 點以前，UTC 還是前一天，
//   所以預設的參拜日期會變成「昨天」。
// 現在的做法：直接讀取本地時間的年、月、日自己組合，不經過 UTC。
// ------------------------------------------------------------
export function getTodayLocal() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0"); // 月份從 0 開始，所以要 +1
  const dd = String(now.getDate()).padStart(2, "0");      // 補零，例如 5 → 05
  return `${yyyy}-${mm}-${dd}`;
}

// 【2-4 修改 #2】判斷「邊打字邊查 Google 地點搜尋」的字數是否足夠，用來節省 Places API 用量。
// 規則：含中文／日文（漢字、平假名、片假名）→ 至少 2 字；純英文／數字 → 至少 3 字。
// 例如「淺草」「伏見」2 字就會查；「tokyo」要 3 字以上才查。
// （內建清單的本地搜尋不受影響；按下搜尋按鈕時也不受此限制。）
export function isSearchTextLongEnough(text) {
  const t = String(text || "").trim();
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(t);
  return t.length >= (hasCjk ? 2 : 3);
}

// 取得紀錄的「新增時間」（Date 物件；查不到時回傳 null）
// 依序使用：
//   1. createdAt：存檔時寫入的 Firebase 伺服器時間
//   2. 紀錄 ID 裡的時間：ID 長得像 rec_1733112345678_xxxxx，中間 13 位數字就是建立當下的時間。
//      剛按下儲存、伺服器時間還沒回來的那一瞬間，或是很早期沒有 createdAt 的紀錄，會用到這個。
export function getRecordCreatedDate(record) {
  const c = record?.createdAt;
  if (c && typeof c.toDate === "function") return c.toDate();
  if (c && Number.isFinite(c.seconds)) return new Date(c.seconds * 1000);
  const m = /^rec_(\d{13})_/.exec(String(record?.id || ""));
  if (m) return new Date(Number(m[1]));
  return null;
}

// 把 Date 轉成本地時間的文字：YYYY-MM-DD，withTime 為 true 時加上 HH:mm
export function formatLocalDateTime(date, withTime = false) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${ymd} ${pad(date.getHours())}:${pad(date.getMinutes())}` : ymd;
}
