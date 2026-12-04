// 測試共用工具：假資料（seed）、攔截網路改用假的 Firebase／Google Maps、對話框處理、console 錯誤檢查、產生測試用照片。
//
// 每個測試用 `app` 這個 fixture：
//   await app.open({ as: "member" })        以成員身分登入並打開網站（as: "admin" / "member" / null＝未登入）
//   await app.open({ as: "admin", records: [...], books: [...] })   帶入初始資料
//   app.page                                 Playwright 的 page
//   app.answerNext(true / false / "文字")    下一個 confirm／prompt 要怎麼回答（沒指定時 confirm 一律按「確定」）
//   app.alerts                               出現過的 alert 文字
//   await app.db.list("goshuin_records")     讀假資料庫，確認真的有寫進去
//   app.allowConsoleError(/文字/)            這個測試預期會出現的 console.error（其他 console 錯誤都會讓測試失敗）
//
// 測試結束時會自動檢查：沒有任何 console 錯誤（例如 ReferenceError），也沒有連到外部網站。

import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const FAKE_FIREBASE = readFileSync(new URL("./fakes/fake-firebase.js", import.meta.url), "utf8");
const FAKE_MAPS = readFileSync(new URL("./fakes/fake-google-maps.js", import.meta.url), "utf8");

// ===== 測試用帳號與資料 =====

export const ADMIN = { uid: "u_admin", email: "admin@test.local", password: "admin123", displayName: "管理員阿明", role: "admin" };
export const MEMBER = { uid: "u_member", email: "member@test.local", password: "member123", displayName: "成員小宇", role: "member" };
export const MEMBER2 = { uid: "u_member2", email: "member2@test.local", password: "member456", displayName: "成員小花", role: "member" };

// 假的 Google 地點（Place.searchByText／fetchFields 會從這裡找）
export const FAKE_PLACES = [
  { id: "ChIJ_imamiya", name: "今宮神社", address: "日本京都府京都市北區紫野今宮町21", lat: 35.0446, lng: 135.7432 },
  { id: "ChIJ_mikane", name: "御金神社", address: "日本京都府京都市中京區西洞院通御池上ル押西洞院町618", lat: 35.0115, lng: 135.7533 },
  { id: "ChIJ_sarutahiko", name: "猿田彦神社", address: "日本三重縣伊勢市宇治浦田2丁目1-10", lat: 34.4870, lng: 136.7130 },
  { id: "ChIJ_meiji", name: "明治神宮", address: "日本東京都澀谷區代代木神園町1-1", lat: 35.6764, lng: 139.6993 }
];

let idCounter = 0;
const nextId = (prefix) => `${prefix}_seed${String(++idCounter).padStart(3, "0")}`;

// 一筆御朱印紀錄（沒給的欄位用預設值）
export function makeRecord(owner, fields = {}) {
  return {
    id: fields.id || nextId("rec"),
    shrineName: "明治神宮",
    prefecture: "東京都",
    bookId: "",
    visitDate: "2026-05-01",
    goshuinType: "手寫直書",
    fee: 500,
    notes: "",
    photoUrl: "",
    lat: 35.6764,
    lng: 139.6993,
    address: "東京都澀谷區代代木神園町1-1",
    info: "",
    placeId: "",
    ownerUid: owner.uid,
    ownerName: owner.displayName,
    createdAt: { __ts: Date.parse("2026-05-01T10:00:00+08:00") },
    ...fields
  };
}

export function makeBook(owner, fields = {}) {
  return { id: fields.id || nextId("book"), name: "測試帳本", description: "", ownerUid: owner.uid, coverUrl: "", ...fields };
}

// Storage 下載網址（和真的格式一樣；假 Firebase 會從網址反查路徑）
export function storageUrl(path, token = "seedtoken") {
  return `https://firebasestorage.googleapis.com/v0/b/goshuinmap-516113.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

// 組出給假 Firebase 的初始資料
function buildSeed({ as = "member", users = [ADMIN, MEMBER, MEMBER2], records = [], books = [], routes = [],
  sharedShrines = [], publicProfiles = [], storage = {}, extraDocs = {}, places = FAKE_PLACES, failures = [] } = {}) {
  const firestore = {};
  users.forEach((u) => {
    firestore[`users/${u.uid}`] = { uid: u.uid, email: u.email, displayName: u.displayName, role: u.role || "member" };
  });
  records.forEach(({ id, ...r }) => { firestore[`goshuin_records/${id}`] = r; });
  books.forEach(({ id, ...b }) => { firestore[`goshuin_books/${id}`] = b; });
  routes.forEach(({ id, ...r }) => { firestore[`custom_routes/${id}`] = r; });
  sharedShrines.forEach(({ id, ...s }) => { firestore[`shared_shrines/${id}`] = s; });
  publicProfiles.forEach((p) => { firestore[`public_profiles/${p.uid}`] = p; });
  Object.assign(firestore, extraDocs);

  const signedIn = as === "admin" ? ADMIN : as === "member" ? MEMBER : as === "member2" ? MEMBER2 : (as && typeof as === "object" ? as : null);
  return {
    authUsers: users.map((u) => ({ uid: u.uid, email: u.email, password: u.password, displayName: u.displayName })),
    signedInUid: signedIn ? signedIn.uid : null,
    firestore,
    storage,
    places,
    failures
  };
}

// ===== 測試用照片：產生一張單色 PNG（不需要放圖檔在 repo 裡）=====

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function makePng(width = 120, height = 160, [r, g, b] = [200, 40, 40]) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
const STORAGE_IMAGE = makePng(60, 80, [120, 120, 200]);

// ===== 網路攔截：Firebase、Google Maps 改用假的，其他外部網站一律擋下 =====

async function installFakeNetwork(page, unexpected) {
  const cors = { "Access-Control-Allow-Origin": "*" };
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    const { hostname, pathname } = new URL(url);

    if (hostname === "127.0.0.1" || hostname === "localhost") return route.continue();

    if (hostname === "www.gstatic.com" && pathname.startsWith("/firebasejs/")) {
      if (pathname.endsWith("/__fake_core.js")) {
        return route.fulfill({ status: 200, contentType: "text/javascript", headers: cors, body: FAKE_FIREBASE });
      }
      if (/\/firebase-(app|auth|firestore|storage)\.js$/.test(pathname)) {
        return route.fulfill({ status: 200, contentType: "text/javascript", headers: cors, body: 'export * from "./__fake_core.js";' });
      }
    }

    if (hostname === "maps.googleapis.com" && pathname.startsWith("/maps/api/js")) {
      return route.fulfill({ status: 200, contentType: "text/javascript", body: FAKE_MAPS });
    }

    // 照片下載：一律回傳同一張小圖（檔案存不存在由假 Firebase 記錄，測試直接檢查 __fake.storagePaths()）
    if (hostname === "firebasestorage.googleapis.com") {
      return route.fulfill({ status: 200, contentType: "image/png", headers: cors, body: STORAGE_IMAGE });
    }

    unexpected.push(url);
    return route.abort();
  });
}

// ===== fixture =====

class App {
  constructor(page) {
    this.page = page;
    this.alerts = [];
    this.dialogLog = [];
    this.consoleErrors = [];
    this.allowedErrors = [];
    this.answers = [];

    page.on("dialog", async (dialog) => {
      const type = dialog.type();
      const message = dialog.message();
      this.dialogLog.push({ type, message });
      if (type === "alert") {
        this.alerts.push(message);
        return dialog.accept();
      }
      const answer = this.answers.length ? this.answers.shift() : true;
      if (answer === false || answer === null) return dialog.dismiss();
      if (type === "prompt") return dialog.accept(typeof answer === "string" ? answer : "");
      return dialog.accept();
    });

    page.on("console", (msg) => {
      if (msg.type() === "error") this.consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => this.consoleErrors.push(`頁面錯誤：${err.message}`));

    this.db = {
      list: (col) => page.evaluate((c) => window.__fake.list(c), col),
      get: (path) => page.evaluate((p) => window.__fake.getDoc(p), path),
      set: (path, data) => page.evaluate(([p, d]) => window.__fake.setDoc(p, d), [path, data]),
      remove: (path) => page.evaluate((p) => window.__fake.deleteDoc(p), path),
      storagePaths: () => page.evaluate(() => window.__fake.storagePaths()),
      failNext: (rule) => page.evaluate((r) => window.__fake.failNext(r), rule),
      sentResetEmails: () => page.evaluate(() => window.__fake.sentResetEmails()),
      authPassword: (email) => page.evaluate((e) => window.__fake.authPassword(e), email)
    };
  }

  // 下一個 confirm／prompt 的回答：true 按確定、false 按取消、字串＝prompt 輸入的文字
  answerNext(...answers) {
    this.answers.push(...answers);
  }

  allowConsoleError(pattern) {
    this.allowedErrors.push(pattern);
  }

  // 打開網站。as：admin / member / member2 / null（未登入）；其他參數見 buildSeed。
  // failures：一開始就要失敗的操作（格式同 db.failNext）；waitReady: false 時不等畫面載入完成
  async open(options = {}) {
    const seed = buildSeed(options);
    await this.page.addInitScript((s) => { window.__FAKE_SEED__ = s; }, seed);
    await this.page.goto("/");
    if (options.waitReady === false) return;
    if (seed.signedInUid) await this.waitReady();
    else await expect(this.page.locator("#authGate")).toBeVisible();
  }

  // 等登入後的畫面、資料與地圖都載入完成
  async waitReady() {
    await expect(this.page.locator("#appMain")).toBeVisible();
    await expect(this.page.locator("#japanMap .fake-marker").first()).toBeAttached();
    await expect(this.page.locator("#booksShelfList .book-filter-card").first()).toBeAttached();
  }

  async switchTab(name) {
    const labels = { map: "參拜地圖", table: "收集總表", achievements: "參拜成就", community: "巡禮廣場" };
    await this.page.locator("#bottomNav").getByText(labels[name]).click();
  }

  // 收集總表的資料列（不含「尚無紀錄」那一列）
  tableRows() {
    return this.page.locator("#recordsTableBody tr:not(:has(.table-empty))");
  }

  // 在「新增／編輯御朱印」表單填入欄位（只填有給的欄位），photo: true 時上傳一張測試照片
  async fillRecordForm({ name, pref, date, type, fee, notes, book, photo } = {}) {
    const { page } = this;
    await expect(page.locator("#formModal")).toHaveClass(/open/);
    if (name !== undefined) await page.fill("#shrineName", name);
    if (pref !== undefined) await page.selectOption("#prefecture", pref);
    if (date !== undefined) await page.fill("#visitDate", date);
    if (type !== undefined) await page.selectOption("#goshuinType", type);
    if (fee !== undefined) await page.fill("#fee", String(fee));
    if (notes !== undefined) await page.fill("#notes", notes);
    if (book !== undefined) await page.selectOption("#bookSelect", { label: book });
    if (photo) await this.choosePhoto("#photoInput", "#recordCanvasWrap");
  }

  // 選一張測試照片，等照片編輯器顯示預覽
  async choosePhoto(inputSelector, canvasWrapSelector, color = [200, 40, 40]) {
    await this.page.setInputFiles(inputSelector, { name: "goshuin.png", mimeType: "image/png", buffer: makePng(120, 160, color) });
    await expect(this.page.locator(canvasWrapSelector)).toBeVisible();
  }

  // 按「儲存至雲端」並等表單關閉
  async saveRecordForm() {
    await this.page.click("#saveRecordBtn");
    await expect(this.page.locator("#formModal")).not.toHaveClass(/open/);
  }

  // 等即時監聽與 0.5 秒延遲的公開資料同步都跑完
  async settle(ms = 700) {
    await this.page.waitForTimeout(ms);
  }
}

export const test = base.extend({
  app: async ({ page }, use) => {
    const unexpected = [];
    await installFakeNetwork(page, unexpected);
    const app = new App(page);
    await use(app);
    const errors = app.consoleErrors.filter((e) => !app.allowedErrors.some((re) => re.test(e)));
    expect(errors, "頁面不應該出現 console 錯誤").toEqual([]);
    expect(unexpected, "測試時不應該連到外部網站").toEqual([]);
  }
});

export { expect };
