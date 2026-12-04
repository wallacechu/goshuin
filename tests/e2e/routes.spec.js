// 巡禮路線：路線面板、地圖連線、自訂路線建立／編輯／刪除、完成進度（routes.js、map.js、ui.js）
import { test, expect, MEMBER, MEMBER2, makeRecord } from "../helpers.js";

const routeCard = (page, title) => page.locator("#routesPanel .route-card", { hasText: title });

async function openRoutesPanel(page) {
  await page.click("#modeRoutesBtn");
  await expect(page.locator("#routesPanel")).toBeVisible();
}

test.describe("路線面板與地圖連線", () => {
  test("列出內建路線；點卡片在地圖畫出連線與站間距離，再點一次取消", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await openRoutesPanel(page);
    await expect(page.locator("#routesPanel .route-card")).toHaveCount(11);

    const card = routeCard(page, "伊勢神宮兩宮參拜路線");
    await card.click();
    await expect(card).toHaveClass(/selected-route/);
    await expect(card).toContainText("地圖顯示中");
    await expect(page.locator("#japanMap .fake-polyline")).toHaveAttribute("data-points", "2");
    await expect(page.locator("#japanMap .fake-marker-label")).toHaveCount(1);
    await expect(page.locator("#activeRouteBanner")).toHaveClass(/open/);
    await expect(page.locator("#activeRouteTitle")).toContainText("伊勢神宮兩宮參拜路線（共 2 站）");
    await expect(page.locator("#activeRouteSummary")).toContainText("站間直線總長約");
    // 路線站點的標記用路線顏色
    await expect(page.locator('#japanMap .fake-marker[title^="伊勢神宮（內宮） ("]')).toHaveAttribute("data-fill", "#9e2a2b");

    await routeCard(page, "伊勢神宮兩宮參拜路線").click();
    await expect(page.locator("#japanMap .fake-polyline")).toHaveCount(0);
    await expect(page.locator("#activeRouteBanner")).not.toHaveClass(/open/);
  });

  test("橫幅的「取消路線顯示」按鈕可以取消連線", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await openRoutesPanel(page);
    await routeCard(page, "熊野三山巡禮").click();
    await expect(page.locator("#japanMap .fake-polyline")).toHaveCount(1);
    await page.getByRole("button", { name: "取消路線顯示" }).click();
    await expect(page.locator("#japanMap .fake-polyline")).toHaveCount(0);
    await expect(routeCard(page, "熊野三山巡禮")).not.toHaveClass(/selected-route/);
  });

  test("收集過的站點打勾、顯示完成進度；全部收集後顯示巡禮完成", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      records: [makeRecord(MEMBER, { shrineName: "伊勢神宮（外宮）", prefecture: "三重県", lat: null, lng: null, visitDate: "2026-04-01" })]
    });
    await openRoutesPanel(page);
    const card = routeCard(page, "伊勢神宮兩宮參拜路線");
    await expect(card.locator(".route-badge").last()).toHaveText("1 / 2 站");
    await expect(card.locator(".route-stop-btn.done")).toHaveCount(1);
    await expect(card.locator(".route-stop-btn.done")).toContainText("伊勢神宮（外宮）");

    // 模擬另一台裝置新增了內宮的紀錄（即時監聽會更新進度）
    const { id, ...naiku } = makeRecord(MEMBER, { shrineName: "伊勢神宮（內宮）", prefecture: "三重県", lat: null, lng: null });
    await app.db.set(`goshuin_records/${id}`, naiku);
    await expect(card.locator(".route-badge").last()).toHaveText("巡禮完成");
    await expect(card).toHaveClass(/completed/);
  });

  test("篩選文字也會篩選路線", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await openRoutesPanel(page);
    await page.fill("#mapShrineSearch", "七福神");
    await page.locator("#mapShrineSearch").dispatchEvent("input");
    await expect(page.locator("#routesPanel .route-card")).toHaveCount(1);
    await expect(page.locator("#routesPanel .route-card")).toContainText("都七福神巡禮");
  });
});

test.describe("自訂路線", () => {
  test("建立自訂路線：勾選內建社寺＋搜尋 Google 新地點、調整順序後儲存", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await openRoutesPanel(page);
    await page.getByRole("button", { name: "＋ 建立自訂路線" }).click();
    await expect(page.locator("#customRouteModal")).toHaveClass(/open/);
    await expect(page.locator("#customOrderedStopsList")).toContainText("尚未加入任何站點");

    await page.fill("#customRouteTitle", "京都散步路線");
    await page.fill("#customRouteDesc", "週末散步");
    await page.locator("#customStopsPicker label", { hasText: "伏見稻荷大社" }).locator("input").check();
    await page.locator("#customStopSearchInput").pressSequentially("今宮神社");
    await page.locator("#customStopSearchDropdown .search-result-item", { hasText: "今宮神社" }).click();

    const rows = page.locator("#customOrderedStopsList .ordered-stop-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("地圖新地點");
    // 今宮神社移到第一站
    await rows.nth(1).getByRole("button", { name: "↑" }).click();
    await expect(rows.nth(0)).toContainText("1. 今宮神社");
    await expect(rows.nth(1)).toContainText("2. 伏見稻荷大社");

    await page.click("#saveCustomRouteBtn");
    await expect(page.locator("#customRouteModal")).not.toHaveClass(/open/);

    const [route] = await app.db.list("custom_routes");
    expect(route).toMatchObject({ title: "京都散步路線", desc: "週末散步", category: "自訂巡禮", stops: ["今宮神社", "伏見稻荷大社"], ownerUid: MEMBER.uid });
    expect(route.stopDetails[0]).toMatchObject({ name: "今宮神社", placeId: "ChIJ_imamiya", pref: "京都府" });
    // 新地點存進共享社寺，內建社寺不重複存
    const shared = await app.db.list("shared_shrines");
    expect(shared.map((s) => s.name)).toEqual(["今宮神社"]);

    const card = routeCard(page, "京都散步路線");
    await expect(card).toContainText("建立者：成員小宇");
    await expect(page.locator("#routesPanel .route-card")).toHaveCount(12);
  });

  test("沒有選任何站點時不能儲存", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await openRoutesPanel(page);
    await page.getByRole("button", { name: "＋ 建立自訂路線" }).click();
    await page.fill("#customRouteTitle", "空路線");
    await page.click("#saveCustomRouteBtn");
    await expect.poll(() => app.alerts.join("\n")).toContain("請至少選擇或搜尋加入 1 個");
    expect(await app.db.list("custom_routes")).toHaveLength(0);
  });

  const myRoute = {
    id: "route_mine", title: "我的路線", category: "自訂巡禮", desc: "測試", stops: ["明治神宮", "淺草寺"],
    stopDetails: [], ownerUid: MEMBER.uid, ownerName: MEMBER.displayName
  };
  const otherRoute = {
    id: "route_other", title: "別人的路線", category: "自訂巡禮", desc: "測試", stops: ["神田明神"],
    stopDetails: [], ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName
  };

  test("編輯自己的路線：帶入原本的站點，移除一站後儲存", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", routes: [myRoute, otherRoute] });
    await openRoutesPanel(page);
    await routeCard(page, "我的路線").getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#customRouteModalTitle")).toHaveText("編輯自訂巡禮路線");
    await expect(page.locator("#customRouteTitle")).toHaveValue("我的路線");
    const rows = page.locator("#customOrderedStopsList .ordered-stop-row");
    await expect(rows).toHaveCount(2);
    await rows.nth(1).getByRole("button", { name: "移除" }).click();
    await page.fill("#customRouteTitle", "我的路線（改）");
    await page.click("#saveCustomRouteBtn");
    await expect(routeCard(page, "我的路線（改）")).toBeVisible();
    expect((await app.db.get("custom_routes/route_mine")).stops).toEqual(["明治神宮"]);
  });

  test("別人的路線沒有編輯／刪除按鈕；刪除自己的路線", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", routes: [myRoute, otherRoute] });
    await openRoutesPanel(page);
    await expect(routeCard(page, "別人的路線").getByRole("button", { name: "編輯" })).toHaveCount(0);
    await expect(routeCard(page, "別人的路線").getByRole("button", { name: "刪除" })).toHaveCount(0);

    // 先在地圖上顯示，刪除後連線也要消失
    await routeCard(page, "我的路線").click();
    await expect(page.locator("#japanMap .fake-polyline")).toHaveCount(1);
    await routeCard(page, "我的路線").getByRole("button", { name: "刪除" }).click();
    await expect(routeCard(page, "我的路線")).toHaveCount(0);
    expect(await app.db.get("custom_routes/route_mine")).toBeNull();
    await expect(page.locator("#japanMap .fake-polyline")).toHaveCount(0);
  });

  test("成就路線：內建路線有標記；管理員可以把自訂路線列入成就徽章", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin", routes: [myRoute] });
    await openRoutesPanel(page);
    await expect(routeCard(page, "熊野三山巡禮")).toContainText("🏅 成就路線");
    await expect(routeCard(page, "我的路線")).not.toContainText("🏅 成就路線");

    // 管理員編輯別人的路線：看得到開關，打勾後儲存
    await routeCard(page, "我的路線").getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#customRouteIsBadge")).toBeVisible();
    await expect(page.locator("#customRouteIsBadge")).not.toBeChecked();
    await page.locator("#customRouteIsBadge").check();
    await page.click("#saveCustomRouteBtn");
    await expect(page.locator("#customRouteModal")).not.toHaveClass(/open/);
    await expect(routeCard(page, "我的路線")).toContainText("🏅 成就路線");
    expect((await app.db.get("custom_routes/route_mine")).isBadgeRoute).toBe(true);

    // 再打開時開關是打勾的；新建路線時預設不打勾
    await routeCard(page, "我的路線").getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#customRouteIsBadge")).toBeChecked();
    await page.locator("#customRouteModal").getByRole("button", { name: "關閉" }).click();
    await page.getByRole("button", { name: "＋ 建立自訂路線" }).click();
    await expect(page.locator("#customRouteIsBadge")).not.toBeChecked();
  });

  test("成員看不到「列入成就徽章」開關；編輯已列入的路線後仍然是成就路線", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", routes: [{ ...myRoute, isBadgeRoute: true }] });
    await openRoutesPanel(page);
    await expect(routeCard(page, "我的路線")).toContainText("🏅 成就路線");
    await routeCard(page, "我的路線").getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#customRouteIsBadge")).toBeHidden();
    await page.fill("#customRouteTitle", "我的路線（改）");
    await page.click("#saveCustomRouteBtn");
    await expect(routeCard(page, "我的路線（改）")).toContainText("🏅 成就路線");
    expect((await app.db.get("custom_routes/route_mine")).isBadgeRoute).toBe(true);

    // 成員新建的路線不會是成就路線
    await page.getByRole("button", { name: "＋ 建立自訂路線" }).click();
    await page.fill("#customRouteTitle", "新路線");
    await page.locator("#customStopsPicker label", { hasText: "伏見稻荷大社" }).locator("input").check();
    await page.click("#saveCustomRouteBtn");
    await expect(routeCard(page, "新路線")).not.toContainText("🏅 成就路線");
    const created = (await app.db.list("custom_routes")).find((r) => r.title === "新路線");
    expect(created.isBadgeRoute).toBeUndefined();
  });

  test("成員改了已列入路線的站點：先提醒，按確定後取消列入；按取消不儲存", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", routes: [{ ...myRoute, isBadgeRoute: true }] });
    await openRoutesPanel(page);
    await routeCard(page, "我的路線").getByRole("button", { name: "編輯" }).click();
    const rows = page.locator("#customOrderedStopsList .ordered-stop-row");
    await rows.nth(1).getByRole("button", { name: "移除" }).click();

    // 第一次按取消：不儲存，視窗還開著
    app.answerNext(false);
    await page.click("#saveCustomRouteBtn");
    await expect.poll(() => app.dialogLog.map((d) => d.message).join("\n")).toContain("修改站點後會取消列入");
    await expect(page.locator("#customRouteModal")).toHaveClass(/open/);
    expect((await app.db.get("custom_routes/route_mine")).stops).toEqual(["明治神宮", "淺草寺"]);

    // 再按一次、選確定：儲存並取消列入
    await page.click("#saveCustomRouteBtn");
    await expect(page.locator("#customRouteModal")).not.toHaveClass(/open/);
    const saved = await app.db.get("custom_routes/route_mine");
    expect(saved.stops).toEqual(["明治神宮"]);
    expect(saved.isBadgeRoute).toBe(false);
    await expect(routeCard(page, "我的路線")).not.toContainText("🏅 成就路線");
  });

  test("管理員改了已列入路線的站點：不提醒，照勾選框維持列入", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin", routes: [{ ...myRoute, isBadgeRoute: true }] });
    await openRoutesPanel(page);
    await routeCard(page, "我的路線").getByRole("button", { name: "編輯" }).click();
    await page.locator("#customOrderedStopsList .ordered-stop-row").nth(1).getByRole("button", { name: "移除" }).click();
    await page.click("#saveCustomRouteBtn");
    await expect(page.locator("#customRouteModal")).not.toHaveClass(/open/);
    expect(app.dialogLog).toHaveLength(0);
    expect((await app.db.get("custom_routes/route_mine")).isBadgeRoute).toBe(true);
  });
});
