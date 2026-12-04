// 忘記密碼（登入畫面寄重設密碼信）與修改登入密碼（個人帳號設定）（auth.js、admin.js）
import { test, expect, MEMBER } from "../helpers.js";

test.describe("忘記密碼", () => {
  test("沒填信箱時提示先填；填了之後寄出繁體中文的重設密碼信並顯示說明", async ({ app }) => {
    const { page } = app;
    await app.open({ as: null });
    await page.getByRole("button", { name: "忘記密碼？" }).click();
    await expect(page.locator("#authErrorMsg")).toContainText("請先在上方「電子信箱」欄填入");
    expect(await app.db.sentResetEmails()).toHaveLength(0);

    await page.fill("#authEmail", MEMBER.email);
    await page.getByRole("button", { name: "忘記密碼？" }).click();
    await expect(page.locator("#authInfoMsg")).toContainText(`如果 ${MEMBER.email} 有註冊`);
    await expect(page.locator("#authErrorMsg")).toHaveText("");
    expect(await app.db.sentResetEmails()).toEqual([{ email: MEMBER.email, lang: "zh-TW" }]);
  });

  test("信箱格式錯誤時顯示提醒；註冊模式不顯示「忘記密碼？」", async ({ app }) => {
    const { page } = app;
    await app.open({ as: null });
    await page.locator("#authEmail").evaluate((el) => { el.value = "abc"; }); // 跳過瀏覽器的格式檢查
    await page.getByRole("button", { name: "忘記密碼？" }).click();
    await expect(page.locator("#authErrorMsg")).toHaveText("信箱格式不正確，請檢查一下。");

    await page.click("#tabAuthRegister");
    await expect(page.getByRole("button", { name: "忘記密碼？" })).toBeHidden();
    await page.click("#tabAuthLogin");
    await expect(page.getByRole("button", { name: "忘記密碼？" })).toBeVisible();
  });
});

test.describe("修改登入密碼", () => {
  async function openPasswordForm(app) {
    await app.open({ as: "member" });
    await app.page.evaluate(() => window.openProfileModal());
    await expect(app.page.locator("#profileModal")).toHaveClass(/open/);
  }

  test("目前密碼正確、兩次新密碼相同時修改成功，可以用新密碼登入", async ({ app }) => {
    const { page } = app;
    await openPasswordForm(app);
    await page.fill("#currentPasswordInput", MEMBER.password);
    await page.fill("#newPasswordInput", "newpass123");
    await page.fill("#confirmPasswordInput", "newpass123");
    await page.click("#changePasswordBtn");
    await expect.poll(() => app.alerts.join("\n")).toContain("密碼已修改");
    expect(await app.db.authPassword(MEMBER.email)).toBe("newpass123");
    await expect(page.locator("#currentPasswordInput")).toHaveValue("");

    // 登出後用新密碼登入
    await page.locator("#profileModal").getByRole("button", { name: "關閉" }).click();
    await page.evaluate(() => window.handleLogout());
    await page.fill("#authEmail", MEMBER.email);
    await page.fill("#authPassword", "newpass123");
    await page.click("#authSubmitBtn");
    await expect(page.locator("#appMain")).toBeVisible();
  });

  test("目前密碼錯誤、兩次新密碼不同時不會修改", async ({ app }) => {
    const { page } = app;
    await openPasswordForm(app);
    await page.fill("#currentPasswordInput", MEMBER.password);
    await page.fill("#newPasswordInput", "newpass123");
    await page.fill("#confirmPasswordInput", "newpass999");
    await page.click("#changePasswordBtn");
    await expect.poll(() => app.alerts.join("\n")).toContain("兩次輸入的新密碼不一樣");

    await page.fill("#currentPasswordInput", "wrong-pass");
    await page.fill("#confirmPasswordInput", "newpass123");
    await page.click("#changePasswordBtn");
    await expect.poll(() => app.alerts.join("\n")).toContain("目前的密碼不正確");
    expect(await app.db.authPassword(MEMBER.email)).toBe(MEMBER.password);
  });
});
