// 御朱印帳翻頁瀏覽（book-flip.js）：書架封面點進去、蛇腹排列（封面在右）、沒照片的跳過、不顯示備註與費用
import { test, expect, MEMBER, makeRecord, makeBook, storageUrl } from "../helpers.js";

const photo = (name) => storageUrl(`goshuin_photos/${MEMBER.uid}/${name}.jpg`);

test.describe("御朱印帳翻頁瀏覽", () => {
  test("點書架上帳本的封面會開翻頁視窗，點其他地方仍是篩選", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { id: "book_a", name: "伊勢帳" })],
      records: [makeRecord(MEMBER, { shrineName: "伊勢神宮", bookId: "book_a", visitDate: "2026-03-14", photoUrl: photo("r1"), notes: "祕密心情", fee: 777 })]
    });
    await app.switchTab("table");

    await page.locator("#booksShelfList .book-cover-flip").click();
    await expect(page.locator("#bookFlipModal")).toHaveClass(/open/);
    await expect(page.locator("#bookFlipTitle")).toHaveText("伊勢帳");
    await expect(page.locator("#bookFlipStage .flip-fold")).toHaveCount(1);
    await expect(page.locator("#bookFlipStage")).toContainText("伊勢神宮");
    await expect(page.locator("#bookFlipStage")).toContainText("2026-03-14");
    // 只放照片、社寺名、日期：心情與費用不出現
    await expect(page.locator("#bookFlipModal")).not.toContainText("祕密心情");
    await expect(page.locator("#bookFlipModal")).not.toContainText("777");
    // 點封面不會同時觸發篩選
    await expect(page.locator("#booksShelfList .book-filter-card.active")).toContainText("全部御朱印");

    await page.locator("#bookFlipModal .modal-header button").click();
    await expect(page.locator("#bookFlipModal")).not.toHaveClass(/open/);
    await page.locator("#booksShelfList .book-filter-info", { hasText: "伊勢帳" }).click();
    await expect(page.locator("#booksShelfList .book-filter-card.active")).toContainText("伊勢帳");
  });

  test("右綴じ：封面在最右、最早的頁緊貼封面；沒照片和別本帳本的紀錄不出現", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { id: "book_a", name: "A 帳" }), makeBook(MEMBER, { id: "book_b", name: "B 帳" })],
      records: [
        makeRecord(MEMBER, { shrineName: "第三間", bookId: "book_a", visitDate: "2026-06-01", photoUrl: photo("r3") }),
        makeRecord(MEMBER, { shrineName: "第一間", bookId: "book_a", visitDate: "2026-04-01", photoUrl: photo("r1") }),
        makeRecord(MEMBER, { shrineName: "第二間", bookId: "book_a", visitDate: "2026-05-01", photoUrl: photo("r2") }),
        makeRecord(MEMBER, { shrineName: "沒照片的", bookId: "book_a", visitDate: "2026-04-15", photoUrl: "" }),
        makeRecord(MEMBER, { shrineName: "別本帳的", bookId: "book_b", visitDate: "2026-04-20", photoUrl: photo("r9") })
      ]
    });
    await app.switchTab("table");
    await page.locator("#booksShelfList .book-cover-flip").first().click();

    // 畫面由左到右：第三間、第二間、第一間、封面
    await expect(page.locator("#bookFlipStage .flip-caption b")).toHaveText(["第三間", "第二間", "第一間"]);
    const last = await page.locator("#bookFlipStage .flip-strip > *").last().getAttribute("class");
    expect(last).toContain("flip-cover");
    await expect(page.locator("#bookFlipHint")).toContainText("共 3 頁");
    // 一開始停在最右邊（看得到封面）
    const atRight = await page.locator("#bookFlipStage").evaluate((el) => Math.abs(el.scrollWidth - el.clientWidth - el.scrollLeft) < 2);
    expect(atRight).toBe(true);
  });

  test("沒有任何附照片的紀錄：顯示說明、不顯示翻頁按鈕", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { id: "book_a", name: "空帳本" })],
      records: [makeRecord(MEMBER, { shrineName: "沒照片", bookId: "book_a", photoUrl: "" })]
    });
    await app.switchTab("table");
    await page.locator("#booksShelfList .book-cover-flip").click();
    await expect(page.locator("#bookFlipHint")).toContainText("還沒有附照片");
    await expect(page.locator("#bookFlipControls")).toBeHidden();
  });

  test("照片完整顯示、不裁切（object-fit: contain）", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { id: "book_a", name: "A 帳" })],
      records: [makeRecord(MEMBER, { bookId: "book_a", photoUrl: photo("r1") })]
    });
    await app.switchTab("table");
    await page.locator("#booksShelfList .book-cover-flip").click();
    await expect(page.locator("#bookFlipStage .flip-photo")).toHaveCSS("object-fit", "contain");
  });

  test("封面照片也完整顯示、不裁切", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      books: [makeBook(MEMBER, { id: "book_a", name: "A 帳", coverUrl: storageUrl(`book_covers/${MEMBER.uid}/book_a.jpg`) })],
      records: [makeRecord(MEMBER, { bookId: "book_a", photoUrl: photo("r1") })]
    });
    await app.switchTab("table");
    await page.locator("#booksShelfList .book-cover-flip").click();
    await expect(page.locator("#bookFlipStage .flip-cover img")).toHaveCSS("object-fit", "contain");
  });
});
