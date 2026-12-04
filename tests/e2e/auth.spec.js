// 登入、註冊、登出、管理員／成員畫面切換（auth.js）
import { test, expect, ADMIN, MEMBER } from "../helpers.js";

test.describe("登入與註冊", () => {
  test("未登入時只顯示登入畫面，密碼錯誤會顯示錯誤訊息", async ({ app }) => {
    const { page } = app;
    await app.open({ as: null });
    await expect(page.locator("#appMain")).toBeHidden();
    await expect(page.locator("#bottomNav")).toBeHidden();

    await page.fill("#authEmail", MEMBER.email);
    await page.fill("#authPassword", "wrong-password");
    await page.click("#authSubmitBtn");
    await expect(page.locator("#authErrorMsg")).toContainText("驗證失敗");
    await expect(page.locator("#appMain")).toBeHidden();
  });

  test("用帳號密碼登入後顯示主畫面與名稱，登出後回到登入畫面", async ({ app }) => {
    const { page } = app;
    await app.open({ as: null });
    await page.fill("#authEmail", MEMBER.email);
    await page.fill("#authPassword", MEMBER.password);
    await page.click("#authSubmitBtn");
    await app.waitReady();

    await expect(page.locator("#webUserName")).toHaveText(MEMBER.displayName);
    await expect(page.locator("#webUserRoleBadge")).toHaveText("巡禮成員");
    await expect(page.locator("#syncStatusText")).not.toHaveText("請先登入以同步雲端資料");

    await page.getByRole("button", { name: "登出" }).click();
    await expect(page.locator("#authGate")).toBeVisible();
    await expect(page.locator("#appMain")).toBeHidden();
    await expect(page.locator("#syncStatusText")).toHaveText("請先登入以同步雲端資料");
  });

  test("註冊新帳號：建立成員資料，名稱用註冊時填的顯示名稱", async ({ app }) => {
    const { page } = app;
    await app.open({ as: null });
    await page.click("#tabAuthRegister");
    await expect(page.locator("#registerNameGroup")).toBeVisible();
    await expect(page.locator("#authSubmitBtn")).toHaveText("註冊並登入");

    await page.fill("#authDisplayName", "新朋友阿傑");
    await page.fill("#authEmail", "newbie@test.local");
    await page.fill("#authPassword", "newbie123");
    await page.click("#authSubmitBtn");
    await app.waitReady();

    await expect(page.locator("#webUserName")).toHaveText("新朋友阿傑");
    const users = await app.db.list("users");
    const created = users.find((u) => u.email === "newbie@test.local");
    expect(created).toMatchObject({ displayName: "新朋友阿傑", role: "member" });
    expect(typeof created.createdAt).toBe("number");
  });

  test("註冊時已被使用的信箱會顯示錯誤", async ({ app }) => {
    const { page } = app;
    await app.open({ as: null });
    await page.click("#tabAuthRegister");
    await page.fill("#authEmail", MEMBER.email);
    await page.fill("#authPassword", "whatever123");
    await page.click("#authSubmitBtn");
    await expect(page.locator("#authErrorMsg")).toContainText("email-already-in-use");
  });
});

test.describe("角色畫面", () => {
  test("一般成員看不到成員管理與成員篩選", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await expect(page.locator("#webAdminUsersBtn")).toBeHidden();
    await expect(page.locator("#memberFilter")).toBeHidden();
    await expect(page.locator("#mapScopeHint")).toHaveText("目前顯示：我的收集＋社群共享");
  });

  test("管理員看得到成員管理與成員篩選", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin" });
    await expect(page.locator("#webUserRoleBadge")).toHaveText(/管理員/);
    await expect(page.locator("#webAdminUsersBtn")).toBeVisible();
    await app.switchTab("table");
    await expect(page.locator("#memberFilter")).toBeVisible();
    await expect(page.locator("#memberFilter option")).toContainText([`${ADMIN.displayName} 的紀錄`]);
    await expect(page.locator("#mapScopeHint")).toHaveText("管理員檢視：全部成員紀錄＋社群共享");
  });

  test("讀取成員資料失敗時顯示原因，不會載入其他功能", async ({ app }) => {
    const { page } = app;
    app.allowConsoleError(/讀取成員資料失敗/);
    await app.open({ as: "member", failures: [{ op: "getDoc", path: "users/", message: "模擬網路斷線" }], waitReady: false });
    await expect(page.locator("#syncStatusText")).toContainText("讀取成員資料失敗");
    expect(app.alerts.join("\n")).toContain("模擬網路斷線");
  });
});
