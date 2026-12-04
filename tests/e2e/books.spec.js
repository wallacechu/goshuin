// 御朱印帳：新增／編輯／刪除、封面、書架篩選、紀錄表單的帳本選單（books.js）
import { test, expect, MEMBER, MEMBER2, makeRecord, makeBook, storageUrl } from "../helpers.js";

test.describe("御朱印帳", () => {
  test("新增帳本（含封面）：管理清單、書架、紀錄表單的下拉選單都會出現", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "御朱印帳", exact: true }).click();
    await expect(page.locator("#booksModal")).toHaveClass(/open/);
    await expect(page.locator("#booksManageList")).toContainText("尚未建立任何御朱印帳");

    await page.fill("#bookNameInput", "京都旅行帳");
    await page.fill("#bookDescInput", "2026 春");
    await app.choosePhoto("#bookCoverInput", "#bookCanvasWrap", [30, 90, 160]);
    await page.click("#saveBookBtn");

    await expect(page.locator("#booksManageList .book-manage-card")).toHaveCount(1);
    await expect(page.locator("#booksManageList")).toContainText("京都旅行帳");
    await expect(page.locator("#booksManageList")).toContainText("2026 春");
    await expect(page.locator("#bookNameInput")).toHaveValue(""); // 存檔後表單清空

    const [book] = await app.db.list("goshuin_books");
    expect(book).toMatchObject({ name: "京都旅行帳", description: "2026 春", ownerUid: MEMBER.uid });
    expect(book.coverUrl).toContain("firebasestorage");
    expect(await app.db.storagePaths()).toEqual([
      `book_covers/${MEMBER.uid}/${book.id}.jpg`,
      `book_covers/${MEMBER.uid}/${book.id}_original.jpg`
    ]);

    await page.click("#booksModal .modal-header button");
    await app.switchTab("table");
    await expect(page.locator("#booksShelfList")).toContainText("京都旅行帳");
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await expect(page.locator("#bookSelect option")).toHaveText(["（未指定御朱印帳）", "京都旅行帳"]);
  });

  test("從紀錄表單按「管理」新增帳本，存檔後回到表單並自動選好新帳本", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await page.locator("#formModal").getByRole("button", { name: "管理" }).click();
    await page.fill("#bookNameInput", "四國遍路帳");
    await page.click("#saveBookBtn");

    await expect(page.locator("#booksModal")).not.toHaveClass(/open/);
    await expect(page.locator("#formModal")).toHaveClass(/open/);
    await expect(page.locator("#bookSelect option:checked")).toHaveText("四國遍路帳");

    await app.fillRecordForm({ name: "明治神宮", pref: "東京都" });
    await app.saveRecordForm();
    const [book] = await app.db.list("goshuin_books");
    const [rec] = await app.db.list("goshuin_records");
    expect(rec.bookId).toBe(book.id);
  });

  test("書架點帳本：總表只列這本帳的紀錄；未指定帳本的另外一格", async ({ app }) => {
    const { page } = app;
    const bookA = makeBook(MEMBER, { id: "book_a", name: "A 帳" });
    const bookB = makeBook(MEMBER, { id: "book_b", name: "B 帳" });
    await app.open({
      as: "member",
      books: [bookA, bookB],
      records: [
        makeRecord(MEMBER, { shrineName: "明治神宮", bookId: "book_a" }),
        makeRecord(MEMBER, { shrineName: "淺草寺", bookId: "book_a", lat: 35.7148, lng: 139.7967 }),
        makeRecord(MEMBER, { shrineName: "神田明神", bookId: "book_b", lat: 35.702, lng: 139.7679 }),
        makeRecord(MEMBER, { shrineName: "沒有帳本的紀錄", bookId: "" })
      ]
    });
    await app.switchTab("table");
    const shelf = page.locator("#booksShelfList");
    await expect(shelf.locator(".book-filter-card")).toHaveCount(4); // 全部、A、B、未指定
    await expect(shelf.locator(".book-filter-card", { hasText: "全部御朱印" })).toContainText("共 4 枚");
    await expect(shelf.locator(".book-filter-card", { hasText: "A 帳" })).toContainText("2 枚");

    await shelf.locator(".book-filter-card", { hasText: "A 帳" }).click();
    await expect(app.tableRows()).toHaveCount(2);
    await expect(page.locator("#statCount")).toHaveText("2 枚");

    // 篩選某本帳時按新增，帳本預設選這一本
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await expect(page.locator("#bookSelect")).toHaveValue("book_a");
    await page.click("#formModal .modal-header button");

    await shelf.locator(".book-filter-card", { hasText: "未指定帳本" }).click();
    await expect(app.tableRows()).toHaveCount(1);
    await expect(app.tableRows().first()).toContainText("沒有帳本的紀錄");
  });

  test("編輯帳本名稱；刪除帳本時封面一起刪，紀錄保留並顯示「已刪除帳本」", async ({ app }) => {
    const { page } = app;
    const coverPath = `book_covers/${MEMBER.uid}/book_a.jpg`;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { id: "book_a", name: "舊名字", coverUrl: storageUrl(coverPath) })],
      records: [makeRecord(MEMBER, { shrineName: "明治神宮", bookId: "book_a" })],
      storage: { [coverPath]: {} }
    });
    await page.getByRole("button", { name: "御朱印帳", exact: true }).click();
    await page.locator("#booksManageList").getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#bookFormHeading")).toHaveText("編輯御朱印帳");
    await expect(page.locator("#bookNameInput")).toHaveValue("舊名字");
    await page.fill("#bookNameInput", "新名字");
    await page.click("#saveBookBtn");
    await expect(page.locator("#booksManageList")).toContainText("新名字");
    expect((await app.db.get("goshuin_books/book_a")).name).toBe("新名字");
    expect((await app.db.get("goshuin_books/book_a")).coverUrl).toBe(storageUrl(coverPath)); // 封面沒動不重傳

    await page.locator("#booksManageList").getByRole("button", { name: "刪除" }).click();
    await expect(page.locator("#booksManageList")).toContainText("尚未建立任何御朱印帳");
    await expect.poll(() => app.db.storagePaths()).toEqual([]);
    expect(await app.db.list("goshuin_records")).toHaveLength(1);

    await page.click("#booksModal .modal-header button");
    await app.switchTab("table");
    await expect(app.tableRows().first()).toContainText("已刪除帳本");
  });

  test("紀錄表單只列紀錄擁有者自己的帳本", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { name: "我的帳" }), makeBook(MEMBER2, { name: "別人的帳" })]
    });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await expect(page.locator("#bookSelect option")).toHaveText(["（未指定御朱印帳）", "我的帳"]);
  });
});
