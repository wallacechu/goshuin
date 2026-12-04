// 參拜地圖：標記顏色、資訊視窗、地區切換、地圖搜尋、點地圖新增地點、社群地點、社寺清單（map.js、place-search.js、ui.js）
import { test, expect, MEMBER, MEMBER2, makeRecord } from "../helpers.js";

const marker = (page, name) => page.locator(`#japanMap .fake-marker[title^="${name} ("]`);
const infoWindow = (page) => page.locator("#japanMap .fake-infowindow");

test.describe("地圖標記與資訊視窗", () => {
  test("已收集的社寺是黃色標記、未收集是紅色；點標記開資訊視窗", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: [makeRecord(MEMBER, { shrineName: "明治神宮" })] });

    await expect(marker(page, "明治神宮")).toHaveAttribute("data-fill", "#f4b400");
    await expect(marker(page, "淺草寺")).toHaveAttribute("data-fill", "#d93025");

    await marker(page, "明治神宮").click();
    await expect(infoWindow(page)).toBeVisible();
    await expect(infoWindow(page)).toContainText("明治神宮");
    await expect(infoWindow(page)).toContainText("已收集（1 筆紀錄）");

    await marker(page, "淺草寺").click();
    await expect(infoWindow(page)).toContainText("尚未收集");
  });

  test("資訊視窗按「加入御朱印紀錄」：表單帶入名稱、縣名與地圖位置", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await marker(page, "淺草寺").click();
    await infoWindow(page).getByRole("button", { name: "＋ 加入御朱印紀錄" }).click();

    await expect(page.locator("#formModal")).toHaveClass(/open/);
    await expect(page.locator("#shrineName")).toHaveValue("淺草寺");
    await expect(page.locator("#prefecture")).toHaveValue("東京都");
    await expect(page.locator("#recordLocationText")).toContainText("35.7148, 139.7967");
    await app.saveRecordForm();
    await expect(marker(page, "淺草寺")).toHaveAttribute("data-fill", "#f4b400");
  });

  test("切換地區：只顯示該地區的標記，地圖移到該地區", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    const allCount = await page.locator("#japanMap .fake-marker").count();
    const centerBefore = await page.locator("#japanMap").getAttribute("data-center");

    await page.locator("#regionPills").getByRole("button", { name: "關西" }).click();
    await expect(page.locator("#regionPills .pill.active")).toHaveText("關西");
    await expect.poll(() => page.locator("#japanMap .fake-marker").count()).toBeLessThan(allCount);
    await expect(marker(page, "伏見稻荷大社")).toBeAttached();
    await expect(marker(page, "明治神宮")).toHaveCount(0);
    await expect(page.locator("#japanMap")).not.toHaveAttribute("data-center", centerBefore);
    // 下方社寺清單也跟著篩選
    await expect(page.locator("#quickShrineGrid")).toContainText("伏見稻荷大社");
    await expect(page.locator("#quickShrineGrid")).not.toContainText("明治神宮");
  });
});

test.describe("八地方區分", () => {
  test("地區按鈕依八地方排列；中國、四國分開篩選", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await expect(page.locator("#regionPills .pill")).toHaveText(
      ["日本全國", "北海道", "東北", "關東", "中部", "關西", "中國", "四國", "九州・沖繩"]);

    await page.locator("#regionPills").getByRole("button", { name: "四國", exact: true }).click();
    await expect(marker(page, "金刀比羅宮")).toBeAttached();
    await expect(marker(page, "嚴島神社")).toHaveCount(0); // 廣島縣屬於中國地方

    await page.locator("#regionPills").getByRole("button", { name: "中國", exact: true }).click();
    await expect(marker(page, "嚴島神社")).toBeAttached();
    await expect(marker(page, "金刀比羅宮")).toHaveCount(0);

    await page.locator("#regionPills").getByRole("button", { name: "北海道", exact: true }).click();
    await expect(marker(page, "北海道神宮")).toBeAttached();
    await expect(marker(page, "中尊寺")).toHaveCount(0); // 岩手縣屬於東北
    await expect(page.locator("#quickShrineGrid")).not.toContainText("中尊寺");
  });

  test("社群地點雲端存的是舊地區名稱時，依縣名歸到新的地方", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      sharedShrines: [
        { id: "shrine_old1", name: "舊資料愛媛神社", kind: "神社", pref: "愛媛県", region: "中國・四國", lat: 33.84, lng: 132.77, address: "愛媛", info: "", ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName, placeId: "" },
        { id: "shrine_old2", name: "舊資料青森神社", kind: "神社", pref: "青森県", region: "北海道・東北", lat: 40.82, lng: 140.74, address: "青森", info: "", ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName, placeId: "" }
      ]
    });
    await page.locator("#regionPills").getByRole("button", { name: "四國", exact: true }).click();
    await expect(marker(page, "舊資料愛媛神社")).toBeAttached();
    await expect(marker(page, "舊資料青森神社")).toHaveCount(0);
    await page.locator("#regionPills").getByRole("button", { name: "東北", exact: true }).click();
    await expect(marker(page, "舊資料青森神社")).toBeAttached();
    await expect(page.locator("#quickShrineGrid")).toContainText("舊資料青森神社");
  });
});

test.describe("地圖搜尋", () => {
  test("輸入時先列出地圖上已有的社寺，再補上 Google 結果；點選後地圖移過去並開資訊視窗", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    const input = page.locator("#shrineJumpInput");
    await input.pressSequentially("今宮");
    const dropdown = page.locator("#mapSearchResults");
    const googleItem = dropdown.locator(".search-result-item", { hasText: "今宮神社" });
    await expect(googleItem).toContainText("Google 地圖");
    await googleItem.click();

    await expect(dropdown).not.toHaveClass(/open/);
    await expect(page.locator("#japanMap")).toHaveAttribute("data-zoom", "15");
    await expect(page.locator("#japanMap")).toHaveAttribute("data-center", "35.0446,135.7432");
    await expect(infoWindow(page)).toContainText("今宮神社");
    await expect(infoWindow(page)).toContainText("京都府");
  });

  test("只打 1 個中文字時不查 Google（省 API 用量），按搜尋按鈕才查", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.locator("#shrineJumpInput").pressSequentially("宮");
    await expect(page.locator("#mapSearchResults .search-result-item").first()).toBeVisible(); // 內建社寺先列出
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.__fakeMaps.searchLog)).toEqual([]);

    await page.locator("#mapSearchContainer").getByRole("button", { name: "搜尋" }).click();
    await expect.poll(() => page.evaluate(() => window.__fakeMaps.searchLog.length)).toBe(1);
  });

  test("按 Enter 跳到第一筆；找不到時跳出提示；清除按鈕清空搜尋框", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    const input = page.locator("#shrineJumpInput");
    await input.fill("淺草寺");
    await input.press("Enter");
    await expect(infoWindow(page)).toContainText("淺草寺");

    await input.fill("完全不存在的神社名稱");
    await input.press("Enter");
    await expect.poll(() => app.alerts.join("\n")).toContain("找不到「完全不存在的神社名稱」");

    await page.locator("#mapSearchContainer").getByRole("button", { name: "清除" }).click();
    await expect(input).toHaveValue("");
    await expect(page.locator("#mapSearchResults")).not.toHaveClass(/open/);
  });
});

test.describe("點地圖新增地點與社群地點", () => {
  test("點地圖上的 Google 地標：資訊視窗顯示 Google 名稱，新增紀錄後變成社群地點並可移除", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.evaluate(() => window.__fakeMaps.clickMap({ lat: 34.487, lng: 136.713, placeId: "ChIJ_sarutahiko" }));
    await expect(infoWindow(page)).toContainText("猿田彦神社");
    await expect(infoWindow(page)).toContainText("三重県");
    await expect(infoWindow(page)).toContainText("尚未收集");

    await infoWindow(page).getByRole("button", { name: "＋ 加入御朱印紀錄" }).click();
    await expect(page.locator("#shrineName")).toHaveValue("猿田彦神社");
    await expect(page.locator("#shrinePlaceId")).toHaveValue("ChIJ_sarutahiko");
    await app.saveRecordForm();

    await expect(marker(page, "猿田彦神社")).toHaveAttribute("data-fill", "#f4b400");
    const [shared] = await app.db.list("shared_shrines");
    expect(shared).toMatchObject({ name: "猿田彦神社", placeId: "ChIJ_sarutahiko", pref: "三重県", region: "關西", ownerUid: MEMBER.uid });

    // 自己新增的社群地點可以從清單移除
    const chip = page.locator("#quickShrineGrid .shrine-chip", { hasText: "猿田彦神社" });
    await chip.locator(".shrine-chip-del").click();
    await expect(chip).toHaveCount(0);
    expect(await app.db.list("shared_shrines")).toHaveLength(0);
  });

  test("點地圖空白處：用座標推算縣名", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.evaluate(() => window.__fakeMaps.clickMap({ lat: 43.06, lng: 141.35 }));
    await expect(infoWindow(page)).toContainText("地圖選取地點");
    await expect(infoWindow(page)).toContainText("北海道");
    await expect(infoWindow(page)).toContainText("座標：43.0600, 141.3500");
  });

  test("別人新增的社群地點顯示在地圖上，但不能移除", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      sharedShrines: [{ id: "shrine_x", name: "別人的小神社", kind: "神社", pref: "京都府", region: "關西", lat: 35.03, lng: 135.76, address: "京都", info: "", ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName, placeId: "" }]
    });
    await expect(marker(page, "別人的小神社")).toBeAttached();
    const chip = page.locator("#quickShrineGrid .shrine-chip", { hasText: "別人的小神社" });
    await expect(chip).toBeVisible();
    await expect(chip.locator(".shrine-chip-del")).toHaveCount(0);
  });

  test("其他成員新增的地點會即時出現在地圖上", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.db.set("shared_shrines/shrine_live", {
      name: "即時新增神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.7, lng: 139.7,
      address: "東京", info: "", ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName, placeId: ""
    });
    await expect(marker(page, "即時新增神社")).toBeAttached();
  });
});

test.describe("社寺清單", () => {
  test("篩選文字只列出符合的社寺；點社寺開資訊視窗", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.fill("#mapShrineSearch", "稻荷");
    await page.locator("#mapShrineSearch").dispatchEvent("input");
    const chips = page.locator("#quickShrineGrid .shrine-chip");
    await expect(chips.first()).toBeVisible();
    for (const text of await chips.locator(".shrine-chip-name").allTextContents()) expect(text).toContain("稻荷");

    await chips.filter({ hasText: "伏見稻荷大社" }).click();
    await expect(infoWindow(page)).toContainText("伏見稻荷大社");
  });
});
