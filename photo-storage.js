// 照片上傳與 Storage 檔案刪除（御朱印照片與帳本封面共用）。
// 刪除 Storage 檔案一律用 deleteStorageFilesByUrl，並帶入 getPhotoUrlsInUse()，避免刪到別筆還在用的照片。

import { storage, ref, deleteObject, uploadString, getDownloadURL } from "./firebase.js";
import { state } from "./state.js";

// 取得 Storage 下載網址對應的檔案路徑（例如 goshuin_photos/uid/rec_xxx.jpg）；不是 Storage 網址時回傳空字串
export function getStoragePathFromUrl(url) {
  if (!url) return "";
  try {
    return ref(storage, url).fullPath;
  } catch {
    return "";
  }
}

// 目前還有其他紀錄或帳本在用的照片網址（排除指定的紀錄／帳本本身）。
// 刪照片前要先排除這些：例如用 JSON 匯入的紀錄，會和原本那筆共用同一張雲端照片，
// 刪掉其中一筆時，不能把另一筆還在用的照片一起刪掉。
export function getPhotoUrlsInUse({ exceptRecordId = "", exceptBookId = "" } = {}) {
  const urls = [];
  state.records.forEach((r) => {
    if (r.id !== exceptRecordId) urls.push(r.photoUrl, r.photoOriginalUrl);
  });
  state.books.forEach((b) => {
    if (b.id !== exceptBookId) urls.push(b.coverUrl, b.coverOriginalUrl);
  });
  return urls.filter(Boolean);
}

// 刪除 Storage 上的檔案（傳入下載網址）。
//   keepUrls：這些網址指到的檔案不要刪（例如同一路徑剛上傳的新照片）
//   找不到檔案、網址不是 Storage 的都直接略過；回傳刪除失敗的原因清單
export async function deleteStorageFilesByUrl(urls, keepUrls = []) {
  const keep = new Set(keepUrls.map(getStoragePathFromUrl).filter(Boolean));
  const paths = new Set(urls.map(getStoragePathFromUrl).filter((p) => p && !keep.has(p)));
  const failures = [];
  for (const path of paths) {
    try {
      await deleteObject(ref(storage, path));
    } catch (err) {
      if (err?.code !== "storage/object-not-found") failures.push(`${path}：${err.message}`);
    }
  }
  if (failures.length) console.warn("Storage 檔案刪除失敗：", failures);
  return failures;
}

// ===== 照片上傳 =====

// 把 data URL 上傳到 Storage 的指定路徑，回傳下載網址
async function uploadDataUrl(path, dataUrl) {
  const fileRef = ref(storage, path);
  await uploadString(fileRef, dataUrl, "data_url");
  return getDownloadURL(fileRef);
}

// 存檔時依照片編輯器的狀態處理照片：
//   移除照片 → url 為空字串，原圖網址清空、編輯參數為 null
//   有變動（或還沒有照片）→ 上傳編輯後的圖（需要時先上傳原圖）：basePath.jpg、basePath_original.jpg
//   沒變動 → 保留 currentUrl
// 回傳 { url, originalUrl, edit, changed }：originalUrl / edit 只有照片有變動時才有值（沒上傳原圖時 originalUrl 為 undefined，代表沿用雲端上的原圖）。
// 每上傳成功一個檔案就把網址加進 uploadedUrls：之後資料寫入失敗時，呼叫端用它刪掉剛上傳的檔案
export async function savePhotoFromEditor({ editorState, currentUrl, exportPhoto, basePath, uploadedUrls }) {
  const st = editorState || {};
  if (st.removed) return { url: "", originalUrl: "", edit: null, changed: true };
  if (!st.src || (!st.dirty && currentUrl)) return { url: currentUrl, changed: false };

  const exported = await exportPhoto();
  if (!exported) return { url: currentUrl, changed: false };

  let originalUrl;
  if (exported.originalDataUrl) {
    originalUrl = await uploadDataUrl(`${basePath}_original.jpg`, exported.originalDataUrl);
    uploadedUrls.push(originalUrl);
  }
  const url = await uploadDataUrl(`${basePath}.jpg`, exported.editedDataUrl);
  uploadedUrls.push(url);
  return { url, originalUrl, edit: exported.edit, changed: true };
}

// 資料寫入失敗時，刪掉這次剛上傳的照片（與編輯前同路徑的檔案、別筆還在用的照片不刪）
export async function deleteUploadedPhotos(uploadedUrls, prevUrls) {
  if (!uploadedUrls.length) return;
  await deleteStorageFilesByUrl(uploadedUrls, [...prevUrls, ...getPhotoUrlsInUse()]);
}
