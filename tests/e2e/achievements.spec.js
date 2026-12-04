// 參拜成就：徽章計算、解鎖日期、隱藏成就、蓋章動畫開關（achievements.js、achievements-page.js）
import { test, expect, MEMBER, makeRecord } from "../helpers.js";

const badgeCard = (page, name) => page.locator("#achSections .ach-badge-card", { hasText: name });

test.describe("參拜成就", () => {
  test("沒有紀錄時全部未解鎖；有紀錄後解鎖對應徽章並顯示達成日期", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("achievements");
    await expect(page.locator("#achUnlockedCount")).toHaveText(/^0 \/ \d+$/);
    const total = Number((await page.locator("#achUnlockedCount").textContent()).split("/")[1]);
    expect(total).toBeGreaterThanOrEqual(71);
    await expect(page.locator("#achSections .ach-badge-card.unlocked")).toHaveCount(0);
    await expect(page.locator("#achSections .ach-section-card")).toHaveCount(10);

    // 另一台裝置新增了兩筆明治神宮的紀錄
    for (const date of ["2026-01-01", "2026-06-01"]) {
      const { id, ...rec } = makeRecord(MEMBER, { shrineName: "明治神宮", visitDate: date });
      await app.db.set(`goshuin_records/${id}`, rec);
    }
    await expect(badgeCard(page, "初踏聖域")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "初踏聖域")).toContainText("2026-01-01 達成");
    await expect(badgeCard(page, "再訪之緣")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "再訪之緣")).toContainText("2026-06-01 達成");
    await expect(badgeCard(page, "東京神木之心")).toHaveClass(/unlocked/); // 經典代表社寺：明治神宮
    await expect(badgeCard(page, "參拜旅人")).toContainText("2/5"); // 還沒達成的顯示進度
    await expect(page.locator("#achMaxRepeat")).toHaveText("2 次");
  });

  test("日本縱斷：八個地方都參拜過才解鎖，北海道與東北、中國與四國分開計算", async ({ app }) => {
    const { page } = app;
    // 七個地方：缺四國（廣島屬於中國，不算四國）
    const sevenRegions = [
      ["北海道", "2026-01-10"], ["岩手県", "2026-02-10"], ["東京都", "2026-03-10"], ["愛知県", "2026-04-10"],
      ["京都府", "2026-05-10"], ["広島県", "2026-06-10"], ["沖縄県", "2026-07-10"]
    ].map(([prefecture, visitDate], i) => makeRecord(MEMBER, { shrineName: `測試社寺${i}`, prefecture, visitDate, lat: null, lng: null }));
    await app.open({ as: "member", records: sevenRegions });
    await app.switchTab("achievements");
    const card = badgeCard(page, "日本縱斷");
    await expect(card).not.toHaveClass(/unlocked/);
    await expect(card).toContainText("8 個地方");
    await expect(card).toContainText("7/8");

    const { id, ...rec } = makeRecord(MEMBER, { shrineName: "測試四國寺", prefecture: "高知県", visitDate: "2026-08-10", lat: null, lng: null });
    await app.db.set(`goshuin_records/${id}`, rec);
    await expect(card).toHaveClass(/unlocked/);
    await expect(card).toContainText("2026-08-10 達成");
  });

  test("隱藏成就：一般成員看到「？？？」，達成後才揭曉", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: [makeRecord(MEMBER, { visitDate: "2026-05-01" })] });
    await app.switchTab("achievements");
    const hiddenSection = page.locator("#achSections .ach-section-card", { hasText: "隱藏成就" });
    await expect(hiddenSection.locator(".ach-badge-name")).toHaveText(["？？？", "？？？", "？？？", "？？？"]);
    await expect(hiddenSection).not.toContainText("除夜參拜");

    const { id, ...rec } = makeRecord(MEMBER, { visitDate: "2025-12-31" });
    await app.db.set(`goshuin_records/${id}`, rec);
    await expect(badgeCard(page, "除夜參拜")).toHaveClass(/unlocked/);
  });

  test("隱藏成就：管理員看得到條件", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin" });
    await app.switchTab("achievements");
    await expect(page.locator("#achSections")).toContainText("（管理員可見）除夜參拜");
  });

  test("蓋章動畫開關記在這台裝置；開著時新解鎖的徽章會播動畫", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("achievements");
    await expect(page.locator("#achAnimToggle")).toBeChecked();

    const { id, ...rec } = makeRecord(MEMBER, {});
    await app.db.set(`goshuin_records/${id}`, rec);
    await expect(badgeCard(page, "初踏聖域").locator(".emblem")).toHaveClass(/just-unlocked/);

    await page.locator("#achAnimToggle").uncheck();
    expect(await page.evaluate(() => localStorage.getItem("goshuin_stamp_animation"))).toBe("off");
    await page.reload();
    await app.waitReady();
    await app.switchTab("achievements");
    await expect(page.locator("#achAnimToggle")).not.toBeChecked();
  });
});
