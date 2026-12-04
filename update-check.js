// 新版本提示：打開網站、從背景切回來、以及每 30 分鐘檢查一次網站有沒有更新。
// 有更新時在畫面上方顯示「網站有新版本」，點「更新」會先把網站檔案重新下載再重新載入。
// （iOS「加到主畫面」的網站切回來時不會自動重新載入，GitHub Pages 的檔案也會被快取約 10 分鐘，所以需要這個提示。）

import { APP_VERSION } from "./version.js";

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
let dismissedVersion = ""; // 按「稍後」的版本，同一個版本不再一直跳出來
let checking = false;

// 不經過快取，讀取網站上目前的版本號
async function fetchLatestVersion() {
  const res = await fetch(`./version.js?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const match = (await res.text()).match(/APP_VERSION\s*=\s*["']([^"']+)["']/);
  return match ? match[1] : "";
}

async function checkForUpdate() {
  if (checking || document.visibilityState !== "visible") return;
  checking = true;
  try {
    const latest = await fetchLatestVersion();
    if (latest && latest !== APP_VERSION && latest !== dismissedVersion) showBanner(latest);
  } catch (err) {
    console.warn("檢查新版本失敗（不影響使用）：", err); // 離線或網路不穩時略過，下次再檢查
  } finally {
    checking = false;
  }
}

function showBanner(latest) {
  const banner = document.getElementById("updateBanner");
  if (!banner) return;
  banner.dataset.version = latest;
  banner.classList.add("open");
}

// 先用「重新下載」的方式把這個網站的檔案（網頁、樣式、程式）抓一遍，更新瀏覽器的快取，再重新載入
async function refreshAndReload() {
  const btn = document.getElementById("updateBannerBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "更新中...";
  }
  const urls = new Set([new URL("./", location.href).href, new URL("./index.html", location.href).href]);
  performance.getEntriesByType("resource").forEach((entry) => {
    const url = new URL(entry.name);
    if (url.origin === location.origin && /\.(js|css)$/.test(url.pathname)) urls.add(url.origin + url.pathname);
  });
  await Promise.allSettled([...urls].map((url) => fetch(url, { cache: "reload" })));
  location.reload();
}

export function startUpdateCheck() {
  window.applySiteUpdate = refreshAndReload;
  window.dismissSiteUpdate = function () {
    const banner = document.getElementById("updateBanner");
    dismissedVersion = banner?.dataset.version || "";
    banner?.classList.remove("open");
  };
  checkForUpdate();
  document.addEventListener("visibilitychange", checkForUpdate);
  setInterval(checkForUpdate, CHECK_INTERVAL_MS);
}
