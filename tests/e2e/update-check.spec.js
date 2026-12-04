// 新版本提示：網站上的版本號（version.js）和目前打開的不同時，畫面上方顯示「網站有新版本」（update-check.js）
import { test, expect } from "../helpers.js";

// 讓「不快取讀取版本號」拿到比較新的版本（程式本身載入的 version.js 不受影響）
async function serveNewerVersion(page, version = "2099.01.01-1") {
  await page.route((url) => url.pathname.endsWith("/version.js") && url.searchParams.has("t"), (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: `export const APP_VERSION = "${version}";` }));
}
const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test.describe("新版本提示", () => {
  test("版本相同時不顯示提示", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await comeBack(page);
    await app.settle(300);
    await expect(page.locator("#updateBanner")).not.toHaveClass(/open/);
  });

  test("網站有新版本：顯示提示；按「稍後」收起，切回來也不再出現", async ({ app }) => {
    const { page } = app;
    await serveNewerVersion(page);
    await app.open({ as: "member" });
    const banner = page.locator("#updateBanner");
    await expect(banner).toHaveClass(/open/);
    await expect(banner).toContainText("網站有新版本");

    await banner.getByRole("button", { name: "稍後" }).click();
    await expect(banner).not.toHaveClass(/open/);
    await comeBack(page);
    await app.settle(300);
    await expect(banner).not.toHaveClass(/open/);
  });

  test("開著網站時才更新：切回來時出現提示，按「更新」重新載入網站", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await expect(page.locator("#updateBanner")).not.toHaveClass(/open/);

    await serveNewerVersion(page);
    await comeBack(page);
    const banner = page.locator("#updateBanner");
    await expect(banner).toHaveClass(/open/);

    await page.evaluate(() => { window.__beforeReload = true; });
    await Promise.all([page.waitForEvent("load"), banner.getByRole("button", { name: "更新" }).click()]);
    expect(await page.evaluate(() => window.__beforeReload === true)).toBe(false);
    await expect(page.locator("#appMain")).toBeVisible();
  });

  test("檢查失敗（例如離線）時不顯示提示，也不影響使用", async ({ app }) => {
    const { page } = app;
    app.allowConsoleError(/Failed to load resource/); // 瀏覽器自己記下的「讀取失敗」
    await page.route((url) => url.pathname.endsWith("/version.js") && url.searchParams.has("t"), (route) => route.abort());
    await app.open({ as: "member" });
    await app.settle(300);
    await expect(page.locator("#updateBanner")).not.toHaveClass(/open/);
    await expect(page.locator("#appMain")).toBeVisible();
  });
});
