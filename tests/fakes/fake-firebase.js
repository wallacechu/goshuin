// 假的 Firebase（只在自動化測試時使用，正式網站不會載入）
//
// 測試時 Playwright 會把 firebase.js 要載入的 4 個 gstatic 網址（firebase-app / auth / firestore / storage）
// 都換成這個檔案，所以網站裡的程式完全不用改。資料只存在瀏覽器記憶體，重新整理頁面就消失，
// 不會碰到真正的 Firebase。
//
// 初始資料：測試在載入頁面前設定 window.__FAKE_SEED__（格式見 tests/helpers.js 的 makeSeed）。
// 測試檢查用：window.__fake（讀資料庫、列出 Storage 檔案、模擬別人寫入、讓下一次寫入失敗等）。
//
// 盡量模仿真正 Firebase 的行為：
//   - 寫入的欄位有 undefined、或陣列裡又放陣列時，會像真的 Firestore 一樣丟出錯誤
//   - updateDoc 文件不存在時丟出 not-found
//   - onSnapshot 第一次與之後每次變動都非同步通知；寫入時監聽會比 setDoc 等函式先收到變動（和真的一樣）
//   - setDoc 的 merge: true 會逐層合併巢狀物件
//   - serverTimestamp() 存成有 toDate()／toMillis()／seconds 的時間物件
//   - Storage 下載網址格式和真的一樣（同一路徑重新上傳會換 token），ref(storage, 網址) 可以反查路徑
// 安全規則只模仿一條最重要的「讀取範圍」：一般成員監聽 goshuin_records／goshuin_books 時，
// 查詢一定要帶 where("ownerUid", "==", 自己的 uid)，否則和真的一樣回傳 permission-denied。
// 其他規則（寫入權限等）不模仿，要在 Firebase 主控台確認。

const seed = window.__FAKE_SEED__ || {};
const BUCKET = "goshuinmap-516113.firebasestorage.app";
const STORAGE_HOST = "https://firebasestorage.googleapis.com";

// ===== 共用 =====

export class FirebaseError extends Error {
  constructor(code, message) {
    super(message || `Firebase: Error (${code}).`);
    this.code = code;
    this.name = "FirebaseError";
  }
}

const later = (fn) => new Promise((resolve, reject) => {
  setTimeout(() => {
    try { resolve(fn()); } catch (err) { reject(err); }
  }, 0);
});

// 寫入時：資料先改好並通知即時監聽（和真的 Firestore 一樣，本機的變動會先出現在監聽裡），
// 再等一下才讓 setDoc 等函式完成（模擬等伺服器確認）
const SERVER_ACK_MS = 10;
async function write(fn) {
  await later(fn);
  await new Promise((resolve) => setTimeout(resolve, SERVER_ACK_MS));
}

// 測試可以指定「下一次某種操作失敗」：window.__fake.failNext({ op: "setDoc", path: "shared_shrines/" })
const failures = (seed.failures || []).map((f) => ({ times: 1, ...f })); // 也可以在初始資料裡先指定
function checkInjectedFailure(op, path) {
  const idx = failures.findIndex((f) => (f.op === op || f.op === "*") && String(path).startsWith(f.path || ""));
  if (idx < 0) return;
  const f = failures[idx];
  f.times -= 1;
  if (f.times <= 0) failures.splice(idx, 1);
  throw new FirebaseError(f.code || "unavailable", f.message || `測試模擬的 ${op} 失敗（${path}）`);
}

// ===== App =====

export function initializeApp(config) {
  return { name: "[DEFAULT]", options: { ...config } };
}

// ===== Auth =====

const authUsers = new Map(); // email -> { uid, email, password, displayName }
(seed.authUsers || []).forEach((u) => authUsers.set(u.email.toLowerCase(), { ...u }));

function makeUser(record) {
  return { uid: record.uid, email: record.email, displayName: record.displayName || null };
}

const authObj = { currentUser: null, _listeners: new Set() };
if (seed.signedInUid) {
  const rec = [...authUsers.values()].find((u) => u.uid === seed.signedInUid);
  if (rec) authObj.currentUser = makeUser(rec);
}

function notifyAuth() {
  const user = authObj.currentUser;
  authObj._listeners.forEach((cb) => setTimeout(() => cb(user), 0));
}

export function getAuth() {
  return authObj;
}

export function onAuthStateChanged(auth, callback) {
  auth._listeners.add(callback);
  setTimeout(() => callback(auth.currentUser), 0);
  return () => auth._listeners.delete(callback);
}

export async function signInWithEmailAndPassword(auth, email, password) {
  await later(() => {});
  const rec = authUsers.get(String(email).toLowerCase());
  if (!rec || rec.password !== password) throw new FirebaseError("auth/invalid-credential");
  auth.currentUser = makeUser(rec);
  notifyAuth();
  return { user: auth.currentUser };
}

export async function createUserWithEmailAndPassword(auth, email, password) {
  await later(() => {});
  const key = String(email).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key)) throw new FirebaseError("auth/invalid-email");
  if (authUsers.has(key)) throw new FirebaseError("auth/email-already-in-use");
  if (String(password).length < 6) {
    throw new FirebaseError("auth/weak-password", "Firebase: Password should be at least 6 characters (auth/weak-password).");
  }
  const rec = { uid: `uid_${Math.random().toString(36).slice(2, 12)}`, email, password, displayName: null };
  authUsers.set(key, rec);
  auth.currentUser = makeUser(rec);
  notifyAuth();
  return { user: auth.currentUser };
}

export async function signOut(auth) {
  await later(() => {});
  auth.currentUser = null;
  notifyAuth();
}

export async function updateProfile(user, { displayName } = {}) {
  await later(() => {});
  if (displayName !== undefined) {
    user.displayName = displayName;
    const rec = [...authUsers.values()].find((u) => u.uid === user.uid);
    if (rec) rec.displayName = displayName;
  }
}

// 忘記密碼：記下寄出的信（真的 Firebase 對沒註冊的信箱也不會報錯，避免被拿來試探誰有註冊）
const sentResetEmails = [];
export async function sendPasswordResetEmail(auth, email) {
  await later(() => {});
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email))) throw new FirebaseError("auth/invalid-email");
  sentResetEmails.push({ email: String(email), lang: auth.languageCode || "" });
}

export const EmailAuthProvider = {
  credential(email, password) {
    return { providerId: "password", email, password };
  }
};

export async function reauthenticateWithCredential(user, credential) {
  await later(() => {});
  const rec = authUsers.get(String(credential.email).toLowerCase());
  if (!rec || rec.uid !== user.uid || rec.password !== credential.password) throw new FirebaseError("auth/invalid-credential");
  return { user };
}

export async function updatePassword(user, newPassword) {
  await later(() => {});
  if (String(newPassword).length < 6) {
    throw new FirebaseError("auth/weak-password", "Firebase: Password should be at least 6 characters (auth/weak-password).");
  }
  const rec = [...authUsers.values()].find((u) => u.uid === user.uid);
  if (rec) rec.password = newPassword;
}

// ===== Firestore =====

export class Timestamp {
  constructor(seconds, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }
  static fromMillis(ms) {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }
  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }
  toDate() {
    return new Date(this.toMillis());
  }
}

const SERVER_TS = { __serverTimestamp: true };
export function serverTimestamp() {
  return SERVER_TS;
}

// 深拷貝；時間物件保留原樣。toStore 為 true 時把 serverTimestamp() 換成現在時間
function cloneValue(value, toStore = false) {
  if (value === SERVER_TS) return toStore ? Timestamp.fromMillis(Date.now()) : value;
  if (value instanceof Timestamp) return value;
  if (Array.isArray(value)) return value.map((v) => cloneValue(v, toStore));
  if (value && typeof value === "object") {
    const out = {};
    Object.keys(value).forEach((k) => { out[k] = cloneValue(value[k], toStore); });
    return out;
  }
  return value;
}

// 真的 Firestore 不接受 undefined 欄位與「陣列裡的陣列」，這裡一樣擋下來，才抓得到這類錯誤
function validateData(value, fieldPath, opName, inArray = false) {
  if (value === undefined) {
    throw new FirebaseError(
      "invalid-argument",
      `Function ${opName}() called with invalid data. Unsupported field value: undefined (found in field ${fieldPath || "(root)"})`
    );
  }
  if (Array.isArray(value)) {
    if (inArray) throw new FirebaseError("invalid-argument", `Function ${opName}() called with invalid data. Nested arrays are not supported`);
    value.forEach((v) => validateData(v, fieldPath, opName, true));
  } else if (value && typeof value === "object" && value !== SERVER_TS && !(value instanceof Timestamp)) {
    Object.keys(value).forEach((k) => validateData(value[k], fieldPath ? `${fieldPath}.${k}` : k, opName, false));
  }
}

// setDoc(..., { merge: true })：和真的一樣，巢狀的物件（map）逐層合併，只覆蓋有給的欄位
function isPlainObject(v) {
  return v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Timestamp);
}
function deepMerge(base, patch) {
  const out = cloneValue(base);
  Object.entries(patch).forEach(([k, v]) => {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : v;
  });
  return out;
}

// 初始資料裡的時間可以寫成 { __ts: 毫秒數 }
function reviveSeedValue(value) {
  if (Array.isArray(value)) return value.map(reviveSeedValue);
  if (value && typeof value === "object") {
    if (typeof value.__ts === "number") return Timestamp.fromMillis(value.__ts);
    const out = {};
    Object.keys(value).forEach((k) => { out[k] = reviveSeedValue(value[k]); });
    return out;
  }
  return value;
}

const docsStore = new Map(); // "collection/id" -> data
Object.entries(seed.firestore || {}).forEach(([path, data]) => docsStore.set(path, reviveSeedValue(data)));

const dbObj = { type: "firestore", databaseId: "(default)" };
export function getFirestore(app, databaseId = "(default)") {
  dbObj.databaseId = databaseId;
  return dbObj;
}

export function collection(db, path) {
  return { type: "collection", path, id: path };
}

export function doc(db, collectionPath, id) {
  return { type: "document", path: `${collectionPath}/${id}`, id, parentPath: collectionPath };
}

export function where(field, op, value) {
  return { type: "where", field, op, value };
}

export function query(col, ...constraints) {
  return { type: "query", path: col.path, constraints };
}

function getField(data, fieldPath) {
  return String(fieldPath).split(".").reduce((obj, key) => (obj == null ? undefined : obj[key]), data);
}

function matchesConstraints(data, constraints = []) {
  return constraints.every((c) => {
    if (c.type !== "where") return true;
    const v = getField(data, c.field);
    switch (c.op) {
      case "==": return v === c.value;
      case "!=": return v !== c.value;
      case "<": return v < c.value;
      case "<=": return v <= c.value;
      case ">": return v > c.value;
      case ">=": return v >= c.value;
      case "in": return c.value.includes(v);
      case "array-contains": return Array.isArray(v) && v.includes(c.value);
      default: throw new Error(`假 Firestore 不支援 where 運算子 ${c.op}`);
    }
  });
}

function makeDocSnapshot(path, data) {
  const id = path.split("/").pop();
  const parentPath = path.slice(0, path.length - id.length - 1);
  return {
    id,
    ref: { type: "document", path, id, parentPath },
    exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : cloneValue(data))
  };
}

function makeQuerySnapshot(target) {
  const prefix = `${target.path}/`;
  const docs = [];
  docsStore.forEach((data, path) => {
    if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) return;
    if (target.type === "query" && !matchesConstraints(data, target.constraints)) return;
    docs.push(makeDocSnapshot(path, data));
  });
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
    forEach: (cb) => docs.forEach(cb)
  };
}

// 只能讀自己資料的集合（對應 firestore.rules 的 read 規則）
const OWNER_ONLY_COLLECTIONS = ["goshuin_records", "goshuin_books"];
function checkReadScope(target) {
  if (target.type === "document" || !OWNER_ONLY_COLLECTIONS.includes(target.path)) return;
  const uid = authObj.currentUser?.uid;
  if (uid && docsStore.get(`users/${uid}`)?.role === "admin") return;
  const scoped = target.type === "query" && (target.constraints || []).some(
    (c) => c.type === "where" && c.field === "ownerUid" && c.op === "==" && c.value === uid
  );
  if (!scoped) throw new FirebaseError("permission-denied", "Missing or insufficient permissions.");
}

const snapshotListeners = new Set();

function notifySnapshots(changedPath) {
  snapshotListeners.forEach((l) => {
    const relevant = l.target.type === "document"
      ? l.target.path === changedPath
      : changedPath.startsWith(`${l.target.path}/`);
    if (relevant) l.fire();
  });
}

export function onSnapshot(target, onNext, onError) {
  const listener = {
    target,
    active: true,
    fire() {
      setTimeout(() => {
        if (!listener.active) return;
        try {
          checkInjectedFailure("onSnapshot", target.path);
          checkReadScope(target);
          const snap = target.type === "document"
            ? makeDocSnapshot(target.path, docsStore.get(target.path))
            : makeQuerySnapshot(target);
          onNext(snap);
        } catch (err) {
          listener.active = false;
          snapshotListeners.delete(listener);
          if (onError) onError(err);
          else console.error(err);
        }
      }, 0);
    }
  };
  snapshotListeners.add(listener);
  listener.fire();
  return () => {
    listener.active = false;
    snapshotListeners.delete(listener);
  };
}

export async function getDoc(ref) {
  return later(() => {
    checkInjectedFailure("getDoc", ref.path);
    return makeDocSnapshot(ref.path, docsStore.get(ref.path));
  });
}

export async function setDoc(ref, data, options = {}) {
  return write(() => {
    validateData(data, "", "setDoc");
    checkInjectedFailure("setDoc", ref.path);
    const next = cloneValue(data, true);
    const prev = docsStore.get(ref.path);
    docsStore.set(ref.path, options.merge && prev ? deepMerge(prev, next) : next);
    notifySnapshots(ref.path);
  });
}

export async function updateDoc(ref, data) {
  return write(() => {
    validateData(data, "", "updateDoc");
    checkInjectedFailure("updateDoc", ref.path);
    const prev = docsStore.get(ref.path);
    if (prev === undefined) {
      throw new FirebaseError("not-found", `No document to update: projects/fake/databases/${dbObj.databaseId}/documents/${ref.path}`);
    }
    const next = cloneValue(prev);
    Object.entries(data).forEach(([fieldPath, value]) => {
      const keys = fieldPath.split(".");
      let obj = next;
      keys.slice(0, -1).forEach((k) => {
        if (!obj[k] || typeof obj[k] !== "object") obj[k] = {};
        obj = obj[k];
      });
      obj[keys[keys.length - 1]] = cloneValue(value, true);
    });
    docsStore.set(ref.path, next);
    notifySnapshots(ref.path);
  });
}

export async function deleteDoc(ref) {
  return write(() => {
    checkInjectedFailure("deleteDoc", ref.path);
    docsStore.delete(ref.path);
    notifySnapshots(ref.path);
  });
}

// ===== Storage =====

const files = new Map(); // fullPath -> { size, contentType, updated(ISO), token }
Object.entries(seed.storage || {}).forEach(([path, f]) => {
  files.set(path, {
    size: f.size ?? 1234,
    contentType: f.contentType || "image/jpeg",
    updated: f.updated || new Date().toISOString(),
    token: f.token || "seedtoken"
  });
});

const storageObj = { type: "storage", bucket: BUCKET };
export function getStorage() {
  return storageObj;
}

function makeStorageRef(fullPath) {
  const clean = String(fullPath).replace(/^\/+|\/+$/g, "");
  return {
    type: "storageRef",
    bucket: BUCKET,
    fullPath: clean,
    name: clean.split("/").pop(),
    toString: () => `gs://${BUCKET}/${clean}`
  };
}

// 下載網址 → 路徑（和真的一樣：https://firebasestorage.googleapis.com/v0/b/<bucket>/o/<編碼後的路徑>?alt=media&token=...）
function pathFromUrl(url) {
  const m = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?]+)/.exec(url);
  if (m) return decodeURIComponent(m[1]);
  const gs = /^gs:\/\/[^/]+\/(.+)$/.exec(url);
  if (gs) return gs[1];
  return null;
}

export function downloadUrlFor(path, token) {
  return `${STORAGE_HOST}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

export function ref(storage, pathOrUrl = "") {
  const s = String(pathOrUrl);
  if (/^(https?:|gs:)/.test(s)) {
    const path = pathFromUrl(s);
    if (path === null) {
      throw new FirebaseError("storage/invalid-url", `Firebase Storage: Invalid URL '${s}' cannot be parsed. (storage/invalid-url)`);
    }
    return makeStorageRef(path);
  }
  return makeStorageRef(s);
}

function dataUrlByteLength(dataUrl) {
  const comma = dataUrl.indexOf(",");
  const b64 = dataUrl.slice(comma + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

export async function uploadString(fileRef, value, format) {
  return later(() => {
    checkInjectedFailure("uploadString", fileRef.fullPath);
    if (format !== "data_url") throw new Error(`假 Storage 只支援 data_url 格式（收到 ${format}）`);
    const m = /^data:([^;,]+)[;,]/.exec(value);
    files.set(fileRef.fullPath, {
      size: dataUrlByteLength(value),
      contentType: m ? m[1] : "application/octet-stream",
      updated: new Date().toISOString(),
      token: Math.random().toString(36).slice(2, 12)
    });
    return { ref: fileRef };
  });
}

function notFound(fileRef) {
  return new FirebaseError(
    "storage/object-not-found",
    `Firebase Storage: Object '${fileRef.fullPath}' does not exist. (storage/object-not-found)`
  );
}

export async function getDownloadURL(fileRef) {
  return later(() => {
    const f = files.get(fileRef.fullPath);
    if (!f) throw notFound(fileRef);
    return downloadUrlFor(fileRef.fullPath, f.token);
  });
}

export async function getMetadata(fileRef) {
  return later(() => {
    const f = files.get(fileRef.fullPath);
    if (!f) throw notFound(fileRef);
    return {
      fullPath: fileRef.fullPath,
      name: fileRef.name,
      size: f.size,
      contentType: f.contentType,
      updated: f.updated,
      timeCreated: f.updated
    };
  });
}

export async function deleteObject(fileRef) {
  return later(() => {
    checkInjectedFailure("deleteObject", fileRef.fullPath);
    if (!files.has(fileRef.fullPath)) throw notFound(fileRef);
    files.delete(fileRef.fullPath);
  });
}

export async function listAll(folderRef) {
  return later(() => {
    checkInjectedFailure("listAll", folderRef.fullPath);
    const prefix = folderRef.fullPath ? `${folderRef.fullPath}/` : "";
    const items = [];
    const prefixes = new Set();
    files.forEach((_, path) => {
      if (!path.startsWith(prefix)) return;
      const rest = path.slice(prefix.length);
      if (rest.includes("/")) prefixes.add(prefix + rest.split("/")[0]);
      else items.push(makeStorageRef(path));
    });
    return { items, prefixes: [...prefixes].map(makeStorageRef) };
  });
}

// ===== 給測試用的檢查工具 =====

window.__fake = {
  // 讀一份文件（路徑如 "goshuin_records/rec_1"），不存在時回傳 null；時間欄位轉成毫秒數
  getDoc(path) {
    const data = docsStore.get(path);
    return data === undefined ? null : JSON.parse(JSON.stringify(data, tsReplacer));
  },
  // 列出某個集合的全部文件：[{ id, ...data }]
  list(collectionPath) {
    const out = [];
    docsStore.forEach((data, path) => {
      if (path.startsWith(`${collectionPath}/`) && !path.slice(collectionPath.length + 1).includes("/")) {
        out.push({ id: path.slice(collectionPath.length + 1), ...JSON.parse(JSON.stringify(data, tsReplacer)) });
      }
    });
    return out;
  },
  // 模擬「別人」直接寫入資料庫（畫面上的即時監聽會收到）
  setDoc(path, data) {
    docsStore.set(path, reviveSeedValue(data));
    notifySnapshots(path);
  },
  deleteDoc(path) {
    docsStore.delete(path);
    notifySnapshots(path);
  },
  // Storage 裡所有檔案的路徑
  storagePaths() {
    return [...files.keys()].sort();
  },
  storageFile(path) {
    return files.get(path) || null;
  },
  // 讓之後的操作失敗：{ op: "setDoc"|"updateDoc"|"deleteDoc"|"getDoc"|"onSnapshot"|"uploadString"|"deleteObject"|"listAll"|"*",
  //                    path: 路徑開頭, times: 次數(預設 1), code, message }
  failNext(rule) {
    failures.push({ times: 1, ...rule });
  },
  currentUid() {
    return authObj.currentUser?.uid || null;
  },
  // 忘記密碼寄出的信 [{ email, lang }]、某個帳號目前的密碼（測試修改密碼用）
  sentResetEmails() {
    return sentResetEmails.slice();
  },
  authPassword(email) {
    return authUsers.get(String(email).toLowerCase())?.password ?? null;
  },
  authUser(email) {
    const rec = authUsers.get(String(email).toLowerCase());
    return rec ? { uid: rec.uid, email: rec.email, displayName: rec.displayName } : null;
  }
};

function tsReplacer(key, value) {
  return value instanceof Timestamp ? value.toMillis() : value;
}
