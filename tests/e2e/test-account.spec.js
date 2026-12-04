// 測試帳號：管理員在成員管理勾選後，該帳號的名片、自訂路線、社群地點只有管理員與本人看得到（admin.js、shared.js、social.js）
import { test, expect, ADMIN, MEMBER, MEMBER2 } from "../helpers.js";

// MEMBER2 當作測試帳號
const testShrine = { id: "shrine_t", name: "測試小神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.71, lng: 139.71, address: "", info: "", ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName, placeId: "" };
const testRoute = { id: "route_t", title: "測試用路線", category: "自訂巡禮", desc: "", stops: ["明治神宮"], stopDetails: [], ownerUid: MEMBER2.uid, ownerName: MEMBER2.displayName };
const testProfile = { uid: MEMBER2.uid, displayName: MEMBER2.displayName, role: "member", badgeCount: 3, totalBadgeCount: 71, goshuinCount: 5, bio: "我是測試帳號" };
const seed = { sharedShrines: [testShrine], routes: [testRoute], publicProfiles: [testProfile] };
const asTest = { "app_config/test_accounts": { uids: [MEMBER2.uid] } };

const marker = (page, name) => page.locator(`#japanMap .fake-marker[title^="${name} ("]`);
const card = (page, name) => page.locator("#communityProfilesGrid .member-showcase-card", { hasText: name });
const routeCard = (page, title) => page.locator("#routesPanel .route-card", { hasText: title });

test.describe("測試帳號", () => {
  test("管理員在成員管理勾選「測試帳號」：存進名單，自己那一列沒有勾選框，取消後從名單移除", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin" });
    await page.click("#webAdminUsersBtn");
    const rows = page.locator("#adminUsersList .member-row");
    await expect(rows.filter({ hasText: ADMIN.displayName }).locator(".test-account-toggle")).toHaveCount(0);

    const toggle = rows.filter({ hasText: MEMBER2.displayName }).locator(".test-account-toggle input");
    await toggle.check();
    await expect.poll(async () => (await app.db.get("app_config/test_accounts"))?.uids).toEqual([MEMBER2.uid]);
    await expect(toggle).toBeChecked();

    await toggle.uncheck();
    await expect.poll(async () => (await app.db.get("app_config/test_accounts"))?.uids).toEqual([]);
  });

  test("一般成員看不到測試帳號的名片、自訂路線與新增的地點；取消測試帳號後立即出現", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", ...seed, extraDocs: asTest });
    await expect(marker(page, "明治神宮")).toHaveCount(1);
    await expect(marker(page, "測試小神社")).toHaveCount(0);
    await page.click("#modeRoutesBtn");
    await expect(routeCard(page, "熊野三山巡禮")).toBeVisible();
    await expect(routeCard(page, "測試用路線")).toHaveCount(0);
    await app.switchTab("community");
    await expect(card(page, MEMBER.displayName)).toBeVisible();
    await expect(card(page, MEMBER2.displayName)).toHaveCount(0);

    // 管理員取消測試帳號（另一台裝置改了名單）
    await app.db.set("app_config/test_accounts", { uids: [] });
    await expect(card(page, MEMBER2.displayName)).toBeVisible();
    await expect(card(page, MEMBER2.displayName).locator(".tag-test")).toHaveCount(0);
    await app.switchTab("map");
    await expect(marker(page, "測試小神社")).toHaveCount(1);
    await expect(routeCard(page, "測試用路線")).toBeVisible();
  });

  test("管理員看得到測試帳號的所有資料，名片上標示「測試帳號」", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin", ...seed, extraDocs: asTest });
    await expect(marker(page, "測試小神社")).toHaveCount(1);
    await page.click("#modeRoutesBtn");
    await expect(routeCard(page, "測試用路線")).toBeVisible();
    await app.switchTab("community");
    await expect(card(page, MEMBER2.displayName).locator(".tag-test")).toHaveText("測試帳號");
  });

  test("測試帳號本人看得到自己的名片、路線與地點", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member2", ...seed, extraDocs: asTest });
    await expect(marker(page, "測試小神社")).toHaveCount(1);
    await page.click("#modeRoutesBtn");
    await expect(routeCard(page, "測試用路線")).toBeVisible();
    await app.switchTab("community");
    await expect(card(page, MEMBER2.displayName).locator(".tag-test")).toHaveText("測試帳號");
  });
});
