// 手機版畫面（Pixel 7 尺寸）：各分頁沒有左右溢出、底部導覽列與「更多」選單可用。
// 只做基本檢查，排版好不好看仍要用手機實際看過。
import { test, expect, MEMBER, makeRecord } from "../helpers.js";

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "頁面不應該可以左右捲動").toBeLessThanOrEqual(1);
}

test.describe("手機版", () => {
  test("四個分頁都能切換，畫面不會左右溢出", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: [makeRecord(MEMBER, { notes: "很長的筆記".repeat(20) })] });
    await expect(page.locator("#bottomNav")).toBeVisible();
    await expectNoHorizontalOverflow(page);

    for (const [tab, section] of [["table", "#pageTable"], ["achievements", "#pageAchievements"], ["community", "#pageCommunity"], ["map", "#pageMap"]]) {
      await app.switchTab(tab);
      await expect(page.locator(section)).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });

  test("新增紀錄視窗在手機上可以填寫與存檔", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.locator("header button:visible", { hasText: "新增" }).first().click();
    await app.fillRecordForm({ name: "淺草寺", pref: "東京都" });
    await expectNoHorizontalOverflow(page);
    await app.saveRecordForm();
    expect(await app.db.list("goshuin_records")).toHaveLength(1);
  });
});
