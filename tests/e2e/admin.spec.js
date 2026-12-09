// 管理員功能與個人資料：成員篩選、編輯別人的紀錄、角色管理、刪除成員資料、清理沒用到的照片、
// 社寺 placeId 查詢工具、修改顯示名稱（admin.js、admin-tools.js、auth.js）
import { test, expect, ADMIN, MEMBER, MEMBER2, makeRecord, makeBook, storageUrl } from "../helpers.js";

test.describe("管理員檢視", () => {
  const data = () => ({
    as: "admin",
    records: [
      makeRecord(MEMBER, { id: "rec_m1", shrineName: "明治神宮" }),
      makeRecord(MEMBER2, { id: "rec_m2", shrineName: "淺草寺", lat: 35.7148, lng: 139.7967 })
    ],
    books: [makeBook(MEMBER, { id: "book_m1", name: "小宇的帳" }), makeBook(MEMBER2, { id: "book_m2", name: "小花的帳" })]
  });

  test("看得到全部成員的紀錄；成員篩選只顯示該成員的紀錄與帳本", async ({ app }) => {
    const { page } = app;
    await app.open(data());
    await app.switchTab("table");
    await expect(app.tableRows()).toHaveCount(2);
    await expect(page.locator("#booksShelfList .book-filter-card")).toHaveCount(4); // 全部、兩本帳、未指定

    await page.selectOption("#memberFilter", MEMBER2.uid);
    await expect(app.tableRows()).toHaveCount(1);
    await expect(app.tableRows().first()).toContainText("淺草寺");
    await expect(page.locator("#booksShelfList")).not.toContainText("小宇的帳");
    await expect(page.locator("#booksShelfList")).toContainText("小花的帳");
    await expect(page.locator("#mapScopeHint")).toHaveText(`管理員檢視：${MEMBER2.displayName} 的紀錄＋社群共享`);
  });

  test("全部成員時，書架上的帳本標示擁有者名稱", async ({ app }) => {
    const { page } = app;
    await app.open(data());
    await app.switchTab("table");
    await expect(page.locator("#booksShelfList .book-filter-card", { hasText: "小宇的帳" })).toContainText(MEMBER.displayName);
  });

  test("編輯別人的紀錄：擁有者不變，帳本選單列的是擁有者的帳本", async ({ app }) => {
    const { page } = app;
    await app.open(data());
    await app.switchTab("table");
    await app.tableRows().filter({ hasText: "明治神宮" }).getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#bookSelect option")).toHaveText(["（未指定御朱印帳）", "小宇的帳"]);
    await app.fillRecordForm({ notes: "管理員幫忙補筆記", book: "小宇的帳" });
    await app.saveRecordForm();
    expect(await app.db.get("goshuin_records/rec_m1")).toMatchObject({
      notes: "管理員幫忙補筆記", bookId: "book_m1", ownerUid: MEMBER.uid, ownerName: MEMBER.displayName
    });
  });

  test("帳本管理視窗列出所有成員的帳本", async ({ app }) => {
    const { page } = app;
    await app.open(data());
    await page.getByRole("button", { name: "御朱印帳", exact: true }).click();
    await expect(page.locator("#booksManageList .book-manage-card")).toHaveCount(2);
  });
});

test.describe("成員與權限管理", () => {
  test("修改成員角色", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "admin" });
    await page.click("#webAdminUsersBtn");
    await expect(page.locator("#adminUsersModal")).toHaveClass(/open/);
    const rows = page.locator("#adminUsersList .member-row");
    await expect(rows).toHaveCount(3);
    // 自己不能刪自己
    await expect(rows.filter({ hasText: ADMIN.displayName }).getByRole("button", { name: "刪除資料" })).toHaveCount(0);

    await rows.filter({ hasText: MEMBER.displayName }).locator("select.role-select").selectOption("admin");
    await expect.poll(async () => (await app.db.get(`users/${MEMBER.uid}`)).role).toBe("admin");
  });

  test("刪除成員資料：輸入錯誤會取消；輸入「刪除」後刪掉紀錄、帳本、照片、廣場與成員資料，保留路線與社群社寺", async ({ app }) => {
    const { page } = app;
    const photo = `goshuin_photos/${MEMBER.uid}/rec_x.jpg`;
    const cover = `book_covers/${MEMBER.uid}/book_x.jpg`;
    const otherPhoto = `goshuin_photos/${MEMBER2.uid}/rec_y.jpg`;
    await app.open({
      as: "admin",
      records: [
        makeRecord(MEMBER, { id: "rec_x", photoUrl: storageUrl(photo) }),
        makeRecord(MEMBER2, { id: "rec_y", photoUrl: storageUrl(otherPhoto) })
      ],
      books: [makeBook(MEMBER, { id: "book_x", coverUrl: storageUrl(cover) })],
      routes: [{ id: "route_x", title: "小宇的路線", category: "自訂巡禮", desc: "", stops: ["明治神宮"], stopDetails: [], ownerUid: MEMBER.uid, ownerName: MEMBER.displayName }],
      sharedShrines: [{ id: "shrine_x", name: "小宇的神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.7, lng: 139.7, address: "", info: "", ownerUid: MEMBER.uid, ownerName: MEMBER.displayName, placeId: "" }],
      publicProfiles: [{ uid: MEMBER.uid, displayName: MEMBER.displayName, role: "member" }],
      extraDocs: { [`public_books/${MEMBER.uid}`]: { uid: MEMBER.uid, bookId: "book_x", bookName: "測試帳本", coverUrl: "", pages: [] } },
      storage: { [photo]: {}, [cover]: {}, [otherPhoto]: {} }
    });
    await page.click("#webAdminUsersBtn");
    const row = page.locator("#adminUsersList .member-row", { hasText: MEMBER.displayName });

    app.answerNext("不對");
    await row.getByRole("button", { name: "刪除資料" }).click();
    await expect.poll(() => app.alerts.join("\n")).toContain("輸入不正確，已取消");
    expect(await app.db.get("goshuin_records/rec_x")).not.toBeNull();

    app.answerNext("刪除");
    await row.getByRole("button", { name: "刪除資料" }).click();
    await expect(page.locator("#adminUsersList .member-row", { hasText: MEMBER.displayName })).toHaveCount(0);

    expect(await app.db.get("goshuin_records/rec_x")).toBeNull();
    expect(await app.db.get("goshuin_books/book_x")).toBeNull();
    expect(await app.db.get(`users/${MEMBER.uid}`)).toBeNull();
    expect(await app.db.get(`public_profiles/${MEMBER.uid}`)).toBeNull();
    expect(await app.db.get(`public_books/${MEMBER.uid}`)).toBeNull();
    expect(await app.db.storagePaths()).toEqual([otherPhoto]);
    // 其他成員與共享資料保留
    expect(await app.db.get("goshuin_records/rec_y")).not.toBeNull();
    expect(await app.db.get("custom_routes/route_x")).not.toBeNull();
    expect(await app.db.get("shared_shrines/shrine_x")).not.toBeNull();
  });

  test("清理沒用到的照片：只刪除 30 分鐘前上傳、而且沒有紀錄或帳本在用的檔案", async ({ app }) => {
    const { page } = app;
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const used = `goshuin_photos/${MEMBER.uid}/rec_used.jpg`;
    const orphanOld = `goshuin_photos/${MEMBER.uid}/rec_gone.jpg`;
    const orphanRecent = `goshuin_photos/${MEMBER.uid}/rec_uploading.jpg`;
    const orphanCover = `book_covers/${MEMBER2.uid}/book_gone.jpg`;
    await app.open({
      as: "admin",
      records: [makeRecord(MEMBER, { id: "rec_used", photoUrl: storageUrl(used) })],
      storage: {
        [used]: { updated: old },
        [orphanOld]: { updated: old, size: 2048 },
        [orphanRecent]: { updated: new Date().toISOString() },
        [orphanCover]: { updated: old, size: 1024 }
      }
    });
    await page.click("#webAdminUsersBtn");

    app.answerNext(false); // 第一次看完清單按取消
    await page.click("#storageCleanupBtn");
    await expect(page.locator("#storageCleanupStatus")).toContainText("已取消。找到 2 個沒用到的檔案");
    await expect(page.locator("#storageCleanupResults")).toContainText(orphanOld);
    await expect(page.locator("#storageCleanupResults")).toContainText(orphanCover);
    await expect(page.locator("#storageCleanupResults")).not.toContainText(orphanRecent);
    expect(await app.db.storagePaths()).toHaveLength(4);

    app.answerNext(true);
    await page.click("#storageCleanupBtn");
    await expect(page.locator("#storageCleanupStatus")).toContainText("已刪除 2 個檔案");
    expect(await app.db.storagePaths()).toEqual([orphanRecent, used].sort());
  });

  test("社寺 placeId 查詢工具：近的直接存，0.5～1.5 km 的要按「採用」，社群社寺寫回 placeId", async ({ app }) => {
    const { page } = app;
    // 根津神社（35.7202,139.7608）、芝大神宮（35.6576,139.7534）是 data.js 裡沒有 placeId 的內建社寺
    await app.open({
      as: "admin",
      sharedShrines: [{ id: "shrine_q", name: "社群小神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.70, lng: 139.70, address: "", info: "", ownerUid: MEMBER.uid, ownerName: MEMBER.displayName, placeId: "" }],
      places: [
        { id: "ChIJ_nezu", name: "根津神社", address: "東京都文京區根津1-28-9", lat: 35.7203, lng: 139.7609 },
        { id: "ChIJ_shiba", name: "芝大神宮", address: "東京都港區芝大門1-12-7", lat: 35.6646, lng: 139.7534 },
        { id: "ChIJ_small", name: "社群小神社", address: "東京都", lat: 35.7001, lng: 139.7001 }
      ]
    });
    await page.click("#webAdminUsersBtn");
    await page.click("#placeIdToolBtn");
    await expect(page.locator("#placeIdToolStatus")).toContainText("完成", { timeout: 20_000 });
    await expect(page.locator("#placeIdToolStatus")).toContainText("請確認 1");

    const preset = await app.db.get("app_config/preset_places");
    expect(preset.placeIds["根津神社"]).toBe("ChIJ_nezu");
    expect(preset.placeIds["芝大神宮"]).toBeUndefined();
    expect((await app.db.get("shared_shrines/shrine_q")).placeId).toBe("ChIJ_small");

    const shibaRow = page.locator("#placeIdToolResults .member-row", { hasText: "芝大神宮" });
    await shibaRow.getByRole("button", { name: "採用" }).click();
    await expect(shibaRow).toContainText("✓ 已採用");
    const after = await app.db.get("app_config/preset_places");
    expect(after.placeIds["芝大神宮"]).toBe("ChIJ_shiba");
    expect(after.placeIds["根津神社"]).toBe("ChIJ_nezu"); // merge：之前存的保留
    expect(after.coords["芝大神宮"]).toEqual({ lat: 35.6646, lng: 139.7534 });
  });
});

test.describe("個人資料", () => {
  test("修改顯示名稱：上方名稱、成員資料都更新", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.locator(".user-chip").click();
    await expect(page.locator("#profileModal")).toHaveClass(/open/);
    await expect(page.locator("#profileEmailInput")).toHaveValue(MEMBER.email);
    await page.fill("#profileNameInput", "小宇改名了");
    await page.getByRole("button", { name: "儲存名稱" }).click();
    await expect(page.locator("#webUserName")).toHaveText("小宇改名了");
    await expect.poll(async () => (await app.db.get(`users/${MEMBER.uid}`)).displayName).toBe("小宇改名了");
  });
});
