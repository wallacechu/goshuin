// 參拜成就：徽章計算、解鎖日期、隱藏成就、蓋章動畫開關、年度紀念、繪馬升級、系列只露下一個
// （achievements.js、achievements-annual.js、achievements-emblem.js、achievements-page.js）
import { test, expect, MEMBER, makeRecord, makeBook } from "../helpers.js";

const badgeCard = (page, name) => page.locator("#achSections .ach-badge-card", { hasText: name });

test.describe("參拜成就", () => {
  test("沒有紀錄時全部未解鎖；有紀錄後解鎖對應徽章並顯示達成日期", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("achievements");
    await expect(page.locator("#achUnlockedCount")).toHaveText(/^0 \/ \d+$/);
    const total = Number((await page.locator("#achUnlockedCount").textContent()).split("/")[1]);
    expect(total).toBeGreaterThanOrEqual(85);
    await expect(page.locator("#achSections .ach-badge-card.unlocked")).toHaveCount(0);
    await expect(page.locator("#achSections .ach-section-card")).toHaveCount(11);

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
    await expect(badgeCard(page, "參拜旅人")).toContainText("再 3 枚解鎖");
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
    await expect(hiddenSection.locator(".ach-badge-name")).toHaveText(["？？？", "？？？", "？？？", "？？？", "？？？"]);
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

  // 年度紀念看「今年」：固定今天的日期，測試結果不會因為跨年而改變
  const TODAY = new Date("2026-12-04T10:00:00+09:00");
  // 某一年的 n 筆紀錄：每筆不同的社寺（都在 1 月，只算冬季；名稱看不出是神社或寺院）
  const yearRecords = (year, n, prefix = "年社") => Array.from({ length: n }, (_, i) =>
    makeRecord(MEMBER, { shrineName: `${prefix}${year}-${i}`, visitDate: `${year}-01-${String(i + 1).padStart(2, "0")}`, lat: null, lng: null }));
  const addRecords = async (app, list) => {
    for (const { id, ...rec } of list) await app.db.set(`goshuin_records/${id}`, rec);
  };
  const annualSection = (page) => page.locator("#achSections .ach-section-card", { hasText: "年度紀念" });
  const annualCard = (page, name) => annualSection(page).locator(".ach-badge-card", { hasText: name });

  test("年度紀念：每年 6 個徽章，用年份按鈕切換；不算進已解鎖總數", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    await app.open({ as: "member", records: [...yearRecords(2024, 12), ...yearRecords(2026, 3)] });
    await app.switchTab("achievements");

    const section = annualSection(page);
    await expect(section.locator(".ach-year-btn")).toHaveText(["2026", "2024"]);
    await expect(section.locator(".ach-year-btn.active")).toHaveText("2026");
    await expect(section.locator(".ach-badge-card")).toHaveCount(6);
    // 2026：參拜過（達磨）、3 枚（小判）、1 季（櫻花）
    await expect(section.locator(".ach-section-count")).toHaveText("2026・3 / 6");
    const koban = annualCard(page, "年度收集枚數");
    await expect(koban).toHaveClass(/unlocked/);
    await expect(koban.locator(".ach-status-pill")).toHaveText("3 枚");
    await expect(koban.locator(".emblem")).toHaveClass(/kind-koban/);
    await expect(koban.locator(".emblem")).toHaveClass(/lv-1/);
    await expect(koban).toContainText("再 7 枚升下一級");
    await expect(koban).not.toContainText("銀"); // 不透露下一級的名稱
    await expect(annualCard(page, "年度足跡")).toContainText("再 2 縣解鎖");
    // 每張卡片的名稱與印面都有年份
    await expect(annualSection(page).locator(".ach-badge-name")).toHaveText(["2026 年度挑戰", "2026 年度收集枚數", "2026 年度足跡", "2026 年度四季", "2026 年度神社巡禮者", "2026 年度古剎巡禮者"]);
    await expect(annualCard(page, "年度足跡").locator(".emblem")).toContainText("2026");

    // 已解鎖總數不含年度紀念：累積 1／5／15 枚＋初詣＋一縣深耕（都在東京都）= 5
    await expect(page.locator("#achUnlockedCount")).toHaveText(/^5 \/ \d+$/);

    await section.getByRole("button", { name: "2024" }).click();
    await expect(section.locator(".ach-year-btn.active")).toHaveText("2024");
    await expect(section.locator(".ach-section-count")).toHaveText("2024・3 / 6");
    await expect(annualCard(page, "年度收集枚數").locator(".emblem")).toHaveClass(/lv-2/);
    await expect(annualCard(page, "年度收集枚數")).toContainText("再 8 枚升下一級");
    await expect(annualCard(page, "年度收集枚數")).toContainText("2024-01-03 達成");
  });

  test("年度挑戰（達磨）：4 項打勾清單，完成 2 項畫左眼、4 項畫雙眼並播蓋章動畫", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    // 1/1～1/5 參拜 5 間沒去過的社寺 → 年度新緣、年度初詣
    await app.open({ as: "member", records: yearRecords(2026, 5) });
    await app.switchTab("achievements");
    const daruma = annualCard(page, "2026 年度挑戰");
    await expect(daruma).toHaveClass(/unlocked/);
    await expect(daruma.locator(".emblem")).toHaveClass(/kind-daruma/);
    await expect(daruma.locator(".emblem")).toHaveClass(/lv-2/);
    await expect(daruma.locator(".ach-status-pill")).toHaveText("2/4 項");
    await expect(daruma.locator(".ach-task-list li.done")).toHaveText([/年度新緣/, /年度初詣/]);
    await expect(daruma).toContainText("再完成 2 項升下一級");

    // 12 月參拜（年頭年尾）＋走完伊勢兩宮（年度巡禮）→ 4 項全部完成
    await addRecords(app, [
      makeRecord(MEMBER, { shrineName: "伊勢神宮（外宮）", prefecture: "三重県", visitDate: "2026-11-20", lat: null, lng: null }),
      makeRecord(MEMBER, { shrineName: "伊勢神宮（內宮）", prefecture: "三重県", visitDate: "2026-11-20", lat: null, lng: null }),
      makeRecord(MEMBER, { shrineName: "年尾社", visitDate: "2026-12-01", lat: null, lng: null })
    ]);
    await expect(daruma.locator(".ach-status-pill")).toHaveText("4/4 項");
    await expect(daruma.locator(".emblem")).toHaveClass(/lv-3/);
    await expect(daruma.locator(".emblem")).toHaveClass(/just-unlocked/);
    await expect(daruma).toContainText("這一年的挑戰全部完成！");
  });

  test("年度足跡只算縣數；年度四季 4 個等級；年度神社／古剎巡禮者分開計算", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    const recs = [["足跡神社0", "北海道", "2026-01-05"], ["足跡神社1", "岩手県", "2026-04-05"], ["足跡寺", "東京都", "2026-07-05"]]
      .map(([shrineName, prefecture, visitDate]) => makeRecord(MEMBER, { shrineName, prefecture, visitDate, lat: null, lng: null }));
    await app.open({ as: "member", records: recs });
    await app.switchTab("achievements");

    const foot = annualCard(page, "年度足跡");
    await expect(foot).toHaveClass(/unlocked/);
    await expect(foot.locator(".ach-status-pill")).toHaveText("3 縣");
    await expect(foot.locator(".emblem")).toHaveClass(/kind-kasa/);
    await expect(foot).toContainText("再 2 縣升下一級");
    const season = annualCard(page, "年度四季");
    await expect(season.locator(".emblem")).toHaveClass(/lv-3/);
    await expect(season).toContainText("再 1 季升下一級");
    const shrine = annualCard(page, "年度神社巡禮者");
    await expect(shrine).not.toHaveClass(/unlocked/);
    await expect(shrine.locator(".ach-status-pill")).toHaveText("2 枚");
    await expect(shrine).toContainText("再 3 枚解鎖");
    await expect(annualCard(page, "年度古剎巡禮者").locator(".ach-status-pill")).toHaveText("1 枚");
  });

  test("年度收集枚數：35 枚七寶燒、50 枚千兩箱", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    const many = (year, n) => Array.from({ length: n }, (_, i) =>
      makeRecord(MEMBER, { shrineName: `多社${year}-${i}`, visitDate: `${year}-03-${String((i % 28) + 1).padStart(2, "0")}`, lat: null, lng: null }));
    await app.open({ as: "member", records: [...many(2025, 35), ...many(2026, 50)] });
    await app.switchTab("achievements");
    const koban = annualCard(page, "年度收集枚數");
    await expect(koban.locator(".emblem")).toHaveClass(/lv-5/);
    await expect(koban).toContainText("已達最高等級");
    await annualSection(page).getByRole("button", { name: "2025" }).click();
    await expect(annualCard(page, "年度收集枚數").locator(".emblem")).toHaveClass(/lv-4/);
    await expect(annualCard(page, "年度收集枚數")).toContainText("再 15 枚升下一級");
  });

  test("繪馬（4 站以內）：參拜 1 站就有白木繪馬但還沒解鎖，走完才解鎖，二巡、三巡再升級", async ({ app }) => {
    const { page } = app;
    const outer = (d) => makeRecord(MEMBER, { shrineName: "伊勢神宮（外宮）", prefecture: "三重県", visitDate: d, lat: null, lng: null });
    const inner = (d) => makeRecord(MEMBER, { shrineName: "伊勢神宮（內宮）", prefecture: "三重県", visitDate: d, lat: null, lng: null });
    await app.open({ as: "member", records: [outer("2025-04-01")] });
    await app.switchTab("achievements");

    const card = badgeCard(page, "伊勢神宮兩宮參拜路線");
    await expect(card).not.toHaveClass(/unlocked/);
    await expect(card).toHaveClass(/partial/);
    await expect(card.locator(".emblem")).not.toHaveClass(/locked/);
    await expect(card.locator(".emblem")).toHaveClass(/lv-1/);
    await expect(card.locator(".ach-status-pill")).toHaveText("1/2 站");
    await expect(card).toContainText("再 1 站升下一級");
    await expect(page.locator("#achCompletedRoutes")).toHaveText("0 條");
    // 沒去過的路線：灰色
    await expect(badgeCard(page, "熊野三山巡禮").locator(".emblem")).toHaveClass(/locked/);
    await expect(badgeCard(page, "熊野三山巡禮")).toContainText("參拜任 1 站就能拿到");

    await addRecords(app, [inner("2025-04-02")]);
    await expect(card).toHaveClass(/unlocked/);
    await expect(card.locator(".emblem")).toHaveClass(/lv-2/);
    await expect(card).toContainText("2025-04-02 達成");
    await expect(card).toContainText("再 2 站升下一級");
    await expect(page.locator("#achCompletedRoutes")).toHaveText("1 條");

    await addRecords(app, [outer("2026-04-01"), inner("2026-04-01")]);
    await expect(card.locator(".emblem")).toHaveClass(/lv-3/);
    await expect(card).toContainText("2025-04-02 達成"); // 升級時達成日期不變
    await addRecords(app, [outer("2026-05-01"), inner("2026-05-01")]);
    await expect(card.locator(".emblem")).toHaveClass(/lv-4/);
    await expect(card).toContainText("已達最高等級");
  });

  test("繪馬（5 站以上）：走到一半升第 2 級，走完第 3 級", async ({ app }) => {
    const { page } = app;
    const tokyo = ["明治神宮", "淺草寺", "神田明神"].map((shrineName, i) =>
      makeRecord(MEMBER, { shrineName, visitDate: `2026-02-0${i + 1}`, lat: null, lng: null }));
    await app.open({ as: "member", records: tokyo });
    await app.switchTab("achievements");
    const card = badgeCard(page, "東京經典神社・寺院散策路線");
    await expect(card.locator(".ach-status-pill")).toHaveText("3/5 站");
    await expect(card.locator(".emblem")).toHaveClass(/lv-2/);
    await expect(card).toContainText("再 2 站升下一級");

    await addRecords(app, ["東京大神宮", "日枝神社"].map((shrineName) => makeRecord(MEMBER, { shrineName, visitDate: "2026-02-10", lat: null, lng: null })));
    await expect(card).toHaveClass(/unlocked/);
    await expect(card.locator(".emblem")).toHaveClass(/lv-3/);
    await expect(card).toContainText("再 5 站升下一級");
  });

  test("隱藏成就「韋馱天」：3 站以上的路線所有站點都在連續 3 天內參拜", async ({ app }) => {
    const { page } = app;
    const kumano = (shrineName, visitDate) => makeRecord(MEMBER, { shrineName, prefecture: "和歌山県", visitDate, lat: null, lng: null });
    await app.open({ as: "member", records: [kumano("熊野本宮大社", "2026-03-01"), kumano("熊野速玉大社", "2026-03-02"), kumano("熊野那智大社", "2026-03-04")] });
    await app.switchTab("achievements");
    await expect(badgeCard(page, "熊野三山巡禮")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "韋馱天")).toHaveCount(0); // 隔了 4 天，還沒解鎖（顯示「？？？」）

    await addRecords(app, [kumano("熊野本宮大社", "2026-03-03")]);
    await expect(badgeCard(page, "韋馱天")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "韋馱天")).toContainText("2026-03-04 達成");
  });

  test("同一系列只露出下一個目標，更後面的顯示「？？？」", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("achievements");
    const countSection = page.locator("#achSections .ach-section-card", { hasText: "累積收集數量" });
    const hidden8 = Array(8).fill("？？？");
    await expect(countSection.locator(".ach-badge-name")).toHaveText(["初踏聖域", ...hidden8]);
    await expect(countSection).toContainText("解鎖上一個後揭曉");
    await expect(countSection).not.toContainText("參拜旅人");

    await addRecords(app, [makeRecord(MEMBER, {})]);
    await expect(countSection.locator(".ach-badge-name")).toHaveText(["初踏聖域", "參拜旅人", ...hidden8.slice(1)]);
    // 獨立的徽章照常顯示（年年參拜不屬於 2→3→5→10 次系列）
    await expect(page.locator("#achSections .ach-section-card", { hasText: "同地多次參拜" }).locator(".ach-badge-name"))
      .toHaveText(["再訪之緣", "？？？", "？？？", "？？？", "年年參拜"]);
  });

  test("參拜時節的節日：節分詣；彼岸參り只算寺院", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: [
      makeRecord(MEMBER, { visitDate: "2026-02-03" }),
      makeRecord(MEMBER, { visitDate: "2026-03-20" }) // 明治神宮（神社）在春彼岸參拜：不算
    ] });
    await app.switchTab("achievements");
    await expect(badgeCard(page, "節分詣")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "節分詣")).toContainText("2026-02-03 達成");
    await expect(badgeCard(page, "彼岸參り")).not.toHaveClass(/unlocked/);
    await expect(badgeCard(page, "七夕詣")).not.toHaveClass(/unlocked/);

    await addRecords(app, [makeRecord(MEMBER, { shrineName: "測試寺", visitDate: "2026-09-20", lat: null, lng: null })]);
    await expect(badgeCard(page, "彼岸參り")).toHaveClass(/unlocked/);
  });

  test("神佛兩道加上 30、50 枚；御朱印帳收滿 24 枚才算一冊圓滿", async ({ app }) => {
    const { page } = app;
    const shrines = Array.from({ length: 24 }, (_, i) => makeRecord(MEMBER, {
      shrineName: `巡禮${i}神社`, bookId: "book_full", visitDate: `2026-04-${String(i + 1).padStart(2, "0")}`, lat: null, lng: null }));
    await app.open({ as: "member", records: shrines, books: [makeBook(MEMBER, { id: "book_full", name: "第一冊" })] });
    await app.switchTab("achievements");
    const shinbutsu = page.locator("#achSections .ach-section-card", { hasText: "神佛兩道" });
    await expect(shinbutsu.locator(".ach-badge-card", { hasText: "神社巡禮者" })).toHaveClass(/unlocked/);
    await expect(shinbutsu.locator(".ach-badge-card", { hasText: "社參行者" })).toContainText("再 6 枚解鎖");
    await expect(shinbutsu).not.toContainText("神道大巡禮");

    const book = page.locator("#achSections .ach-section-card", { hasText: "御朱印帳" });
    await expect(book.locator(".ach-badge-card", { hasText: "一冊圓滿" })).toHaveClass(/unlocked/);
    await expect(book.locator(".ach-badge-card", { hasText: "一冊圓滿" })).toContainText("2026-04-24 達成");
    await expect(book.locator(".ach-badge-card", { hasText: "三冊圓滿" }).locator(".ach-status-pill")).toHaveText("1/3");
    await expect(book).not.toContainText("五冊圓滿");
  });

  test("徽章說明：只講規則，不放等級的樣子", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("achievements");
    await page.getByRole("button", { name: "徽章說明" }).click();
    const modal = page.locator("#badgeInfoModal");
    await expect(modal).toHaveClass(/open/);
    await expect(modal).toContainText("同一系列的徽章，只會先告訴你下一個目標");
    await expect(modal).toContainText("巡禮路線參拜第 1 站就能拿到繪馬");
    await expect(modal.locator(".emblem")).toHaveCount(0);
    await modal.getByRole("button", { name: "關閉" }).click();
    await expect(modal).not.toHaveClass(/open/);
  });

  test("自訂路線：管理員列入成就徽章後才出現徽章，也才算進「年度巡禮」與已完成路線數", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(TODAY);
    const route = {
      id: "route_walk", title: "散步小路線", category: "自訂巡禮", desc: "", stops: ["明治神宮"],
      stopDetails: [], ownerUid: MEMBER.uid, ownerName: MEMBER.displayName
    };
    await app.open({ as: "member", routes: [route], records: [makeRecord(MEMBER, { shrineName: "明治神宮", visitDate: "2026-05-01" })] });
    await app.switchTab("achievements");
    const routeTask = annualCard(page, "2026 年度挑戰").locator(".ach-task-list li", { hasText: "年度巡禮" });

    // 還沒列入：沒有這個徽章，走完也不算年度巡禮與已完成路線
    await expect(badgeCard(page, "初踏聖域")).toHaveClass(/unlocked/);
    await expect(badgeCard(page, "散步小路線")).toHaveCount(0);
    await expect(routeTask).not.toHaveClass(/done/);
    await expect(page.locator("#achCompletedRoutes")).toHaveText("0 條");

    // 管理員列入成就徽章（另一台裝置改了資料）
    const { id, ...data } = route;
    await app.db.set(`custom_routes/${id}`, { ...data, isBadgeRoute: true });
    await expect(badgeCard(page, "散步小路線")).toHaveClass(/unlocked/);
    await expect(routeTask).toHaveClass(/done/);
    await expect(page.locator("#achCompletedRoutes")).toHaveText("1 條");
  });
});
