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
    await expect(page.locator("#achSections .ach-section-card")).toHaveCount(12);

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

  // 年度型成就看「今年」：固定今天的日期，測試結果不會因為跨年而改變
  const TODAY = new Date("2026-12-04T10:00:00+09:00");
  // 某一年的 n 筆紀錄：每筆不同的社寺（都在 1 月，只算冬季）
  const yearRecords = (year, n, prefix = "年社") => Array.from({ length: n }, (_, i) =>
    makeRecord(MEMBER, { shrineName: `${prefix}${year}-${i}`, visitDate: `${year}-01-${String(i + 1).padStart(2, "0")}`, lat: null, lng: null }));

  test("年度挑戰：卡片顯示今年進度與達成年份，達成年數越多等級越高，升級時播蓋章動畫", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    await app.open({ as: "member", records: [...yearRecords(2024, 12), ...yearRecords(2025, 12), ...yearRecords(2026, 3)] });
    await app.switchTab("achievements");

    const card = badgeCard(page, "年度收集 12 枚");
    await expect(card).toHaveClass(/unlocked/);
    await expect(card.locator(".ach-status-pill")).toHaveText("今年 3/12");
    await expect(card).toContainText("達成年份：2024、2025（共 2 年，再 1 年升雙線框）");
    await expect(card.locator(".emblem")).toHaveClass(/lv-1/);
    await expect(badgeCard(page, "年度收集 24 枚")).not.toHaveClass(/unlocked/);
    await expect(badgeCard(page, "年度收集 24 枚")).toContainText("還沒有達成過");

    // 今年再收集 9 枚 → 第 3 年達成，升為雙線框並播蓋章動畫
    for (const r of yearRecords(2026, 9, "追加社")) {
      const { id, ...rec } = r;
      await app.db.set(`goshuin_records/${id}`, rec);
    }
    await expect(card.locator(".ach-status-pill")).toHaveText("今年 ✓");
    await expect(card).toContainText("達成年份：2024、2025、2026（共 3 年，再 2 年升金框）");
    await expect(card.locator(".emblem")).toHaveClass(/lv-2/);
    await expect(card.locator(".emblem")).toHaveClass(/just-unlocked/);
  });

  test("年度新緣：只算以前沒去過的社寺", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    const old = yearRecords(2025, 5, "老社");
    const revisit = old.map((r, i) => makeRecord(MEMBER, { shrineName: r.shrineName, visitDate: `2026-03-0${i + 1}`, lat: null, lng: null }));
    await app.open({ as: "member", records: [...old, ...revisit, ...yearRecords(2026, 2, "新社")] });
    await app.switchTab("achievements");
    const card = badgeCard(page, "年度新緣");
    await expect(card.locator(".ach-status-pill")).toHaveText("今年 2/5");
    await expect(card).toContainText("達成年份：2025（共 1 年");
  });

  test("年度足跡：分別依八地方與都道府縣計算當年走訪的數量", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    const prefs = ["北海道", "岩手県", "東京都"];
    await app.open({ as: "member", records: prefs.map((prefecture, i) =>
      makeRecord(MEMBER, { shrineName: `足跡社${i}`, prefecture, visitDate: `2026-05-0${i + 1}`, lat: null, lng: null })) });
    await app.switchTab("achievements");
    await expect(badgeCard(page, "年度足跡・3 地方")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "年度足跡・3 地方")).toContainText("達成年份：2026（共 1 年");
    await expect(badgeCard(page, "年度足跡・5 地方").locator(".ach-status-pill")).toHaveText("今年 3/5");
    // 縣：北海道、岩手、東京 → 3 縣達成，5 縣還差 2
    await expect(badgeCard(page, "年度足跡・3 縣")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "年度足跡・5 縣").locator(".ach-status-pill")).toHaveText("今年 3/5");
    await expect(badgeCard(page, "年度足跡・10 縣").locator(".ach-status-pill")).toHaveText("今年 3/10");
  });

  test("年度紀念：每年一個徽章，單色～金框依當年收集枚數；今年還沒參拜時列出未解鎖", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    // 2023：一次京都旅行 10 枚（同一縣、同一地方）→ 收集 10 枚升雙線框
    const kyoto = Array.from({ length: 10 }, (_, i) =>
      makeRecord(MEMBER, { shrineName: `京都社${i}`, prefecture: "京都府", visitDate: `2023-04-${String(i + 1).padStart(2, "0")}`, lat: null, lng: null }));
    await app.open({ as: "member", records: [...kyoto, ...yearRecords(2024, 12), makeRecord(MEMBER, { shrineName: "單筆社", visitDate: "2025-08-01", lat: null, lng: null })] });
    await app.switchTab("achievements");
    const section = page.locator("#achSections .ach-section-card", { hasText: "年度紀念" });
    await expect(section.locator(".ach-badge-name")).toHaveText(["2026 巡禮之年", "2025 巡禮之年", "2024 巡禮之年", "2023 巡禮之年"]);

    const y2026 = badgeCard(page, "2026 巡禮之年");
    await expect(y2026).not.toHaveClass(/unlocked/);
    await expect(y2026.locator(".ach-status-pill")).toHaveText("尚未參拜");

    // 2024：12 枚（完成年度收集 12、年度新緣、足跡 1 地方 3 項）→ 雙線框
    const y2024 = badgeCard(page, "2024 巡禮之年");
    await expect(y2024).toHaveClass(/unlocked/);
    await expect(y2024.locator(".ach-status-pill")).toHaveText("12 枚・3/12 項");
    await expect(y2024.locator(".emblem")).toHaveClass(/lv-2/);
    await expect(y2024.locator(".emblem")).toContainText("2024");
    await expect(y2024).toContainText("2024-01-01 首次參拜");
    await expect(y2024).toContainText("再收集 18 枚升金框");
    const y2023 = badgeCard(page, "2023 巡禮之年");
    await expect(y2023.locator(".ach-status-pill")).toHaveText("10 枚・2/12 項");
    await expect(y2023.locator(".emblem")).toHaveClass(/lv-2/);
    // 2025：只有 1 枚 → 單色
    await expect(badgeCard(page, "2025 巡禮之年").locator(".emblem")).toHaveClass(/lv-1/);
    await expect(badgeCard(page, "2025 巡禮之年")).toContainText("再收集 9 枚升雙線框");
  });

  test("年度紀念：完成 8 項年度挑戰升錦框（枚數不夠金框也可以），全部完成升極彩", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    // 2025：12 枚，5 個地方、5 個縣、四季都有 → 年度收集 12、新緣、足跡 1/3/5 地方、3/5 縣、四季 = 8 項
    const prefs5 = ["北海道", "岩手県", "東京都", "京都府", "福岡県"];
    const y2025 = Array.from({ length: 12 }, (_, i) => makeRecord(MEMBER, {
      shrineName: `錦社${i}`, prefecture: prefs5[i % 5], visitDate: `2025-${String(i + 1).padStart(2, "0")}-10`, lat: null, lng: null }));
    // 2026：36 枚，10 個縣（8 個地方）、四季，外加走完「伊勢神宮兩宮」路線 → 12 項全部完成
    const prefs10 = ["北海道", "岩手県", "東京都", "神奈川県", "愛知県", "京都府", "大阪府", "広島県", "愛媛県", "福岡県"];
    const y2026 = Array.from({ length: 34 }, (_, i) => makeRecord(MEMBER, {
      shrineName: `極社${i}`, prefecture: prefs10[i % 10], visitDate: `2026-${String((i % 11) + 1).padStart(2, "0")}-10`, lat: null, lng: null }));
    y2026.push(makeRecord(MEMBER, { shrineName: "伊勢神宮（外宮）", prefecture: "三重県", visitDate: "2026-11-20", lat: null, lng: null }));
    y2026.push(makeRecord(MEMBER, { shrineName: "伊勢神宮（內宮）", prefecture: "三重県", visitDate: "2026-11-20", lat: null, lng: null }));
    await app.open({ as: "member", records: [...y2025, ...y2026] });
    await app.switchTab("achievements");

    const nishiki = badgeCard(page, "2025 巡禮之年");
    await expect(nishiki.locator(".ach-status-pill")).toHaveText("12 枚・8/12 項");
    await expect(nishiki.locator(".emblem")).toHaveClass(/lv-4/);
    await expect(nishiki.locator(".emblem-wrap")).toHaveClass(/wrap-lv-4/);
    await expect(nishiki).toContainText("再完成 4 項年度挑戰升極彩");

    const kiwami = badgeCard(page, "2026 巡禮之年");
    await expect(kiwami.locator(".ach-status-pill")).toHaveText("36 枚・12/12 項");
    await expect(kiwami.locator(".emblem")).toHaveClass(/lv-5/);
    await expect(kiwami.locator(".emblem-wrap")).toHaveClass(/wrap-lv-5/);
    await expect(kiwami).toContainText("當年的年度挑戰全部完成！");
  });

  test("徽章等級說明：按鈕打開視窗，列出三種等級與每一類的等級規則", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("achievements");
    await page.getByRole("button", { name: "🏅 徽章等級說明" }).click();
    const modal = page.locator("#badgeLevelModal");
    await expect(modal).toHaveClass(/open/);
    await expect(modal.locator(".level-sample-label")).toHaveText(["單色", "雙線框", "金框", "未解鎖", "錦框", "極彩"]);
    // 年度挑戰、年度紀念、其他累積型徽章（7 類合併成一列）、巡禮路線、只有一種樣式的兩類合併成一列
    await expect(modal.locator(".level-cat-title")).toHaveText(["年度挑戰", "年度紀念", "其他累積型徽章", "朝聖之旅與主題路線", "經典代表社寺・隱藏成就"]);
    const singleRow = modal.locator(".level-cat-row", { hasText: "經典代表社寺・隱藏成就" });
    await expect(singleRow).toContainText("經典代表社寺為雙線框，隱藏成就為金框");
    await expect(singleRow.locator(".emblem")).toHaveCount(2);
    await expect(modal.locator(".level-cat-row", { hasText: "其他累積型徽章" })).toContainText("累積收集數量、同地多次參拜");
    const row = (title) => modal.locator(".level-cat-row").filter({ has: page.locator(".level-cat-title", { hasText: new RegExp(`^${title}$`) }) });
    await expect(row("年度挑戰")).toContainText("累計 3 年升雙線框，5 年升金框");
    await expect(row("年度紀念")).toContainText("收集 10 枚雙線框、30 枚金框；完成 8 項年度挑戰升錦框，全部完成升極彩");
    await modal.getByRole("button", { name: "關閉" }).click();
    await expect(modal).not.toHaveClass(/open/);
  });

  test("自訂路線：管理員列入成就徽章後才出現徽章，也才算進「年度巡禮」與已完成路線數", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(new Date("2026-12-04T10:00:00+09:00"));
    const route = {
      id: "route_walk", title: "散步小路線", category: "自訂巡禮", desc: "", stops: ["明治神宮"],
      stopDetails: [], ownerUid: MEMBER.uid, ownerName: MEMBER.displayName
    };
    await app.open({ as: "member", routes: [route], records: [makeRecord(MEMBER, { shrineName: "明治神宮", visitDate: "2026-05-01" })] });
    await app.switchTab("achievements");

    // 還沒列入：沒有這個徽章，走完也不算年度巡禮與已完成路線
    await expect(badgeCard(page, "初踏聖域")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "散步小路線")).toHaveCount(0);
    await expect(badgeCard(page, "年度巡禮")).not.toHaveClass(/unlocked/);
    await expect(page.locator("#achCompletedRoutes")).toHaveText("0 條");

    // 管理員列入成就徽章（另一台裝置改了資料）
    const { id, ...data } = route;
    await app.db.set(`custom_routes/${id}`, { ...data, isBadgeRoute: true });
    await expect(badgeCard(page, "散步小路線")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "年度巡禮")).toHaveClass(/unlocked/);
    await expect(page.locator("#achCompletedRoutes")).toHaveText("1 條");
  });
});
