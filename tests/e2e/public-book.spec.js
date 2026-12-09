// 公開御朱印帳（F-14 第二步）：精選分享裡勾選公開 → public_books 精簡版 → 巡禮廣場名片上翻閱別人的帳本
import { test, expect, MEMBER, MEMBER2, makeRecord, makeBook, storageUrl } from "../helpers.js";

const photo = (name) => storageUrl(`goshuin_photos/${MEMBER.uid}/${name}.jpg`);
const cover = storageUrl(`book_covers/${MEMBER.uid}/book_a.jpg`);

async function waitInitialSync(app) {
  await expect.poll(() => app.db.get(`public_profiles/${MEMBER.uid}`)).not.toBeNull();
  await app.settle(300);
}

const seedMine = () => ({
  as: "member",
  books: [makeBook(MEMBER, { id: "book_a", name: "伊勢帳", coverUrl: cover })],
  records: [
    makeRecord(MEMBER, { id: "rec_2", shrineName: "第二間", bookId: "book_a", visitDate: "2026-05-01", photoUrl: photo("r2"), notes: "祕密心情", fee: 777 }),
    makeRecord(MEMBER, { id: "rec_1", shrineName: "第一間", bookId: "book_a", visitDate: "2026-04-01", photoUrl: photo("r1") }),
    makeRecord(MEMBER, { id: "rec_x", shrineName: "沒照片", bookId: "book_a", visitDate: "2026-04-15", photoUrl: "" })
  ]
});

test.describe("公開御朱印帳", () => {
  test("預設不公開：沒有精簡版，勾選框沒勾", async ({ app }) => {
    const { page } = app;
    await app.open(seedMine());
    await app.switchTab("community");
    await waitInitialSync(app);
    expect(await app.db.get(`public_books/${MEMBER.uid}`)).toBeNull();
    expect(await app.db.get(`public_profiles/${MEMBER.uid}`)).toMatchObject({ featuredBookPublic: false });
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    await expect(page.locator("#showcaseBookPublic")).not.toBeChecked();
    await expect(page.locator("#showcaseBookPublic")).toBeEnabled();
    // 沒有勾選時，名片上沒有翻閱按鈕
    await page.click("#saveShowcaseBtn");
    await expect(page.locator("#showcaseEditModal")).not.toHaveClass(/open/);
    await expect(page.locator(".showcase-flip-btn")).toHaveCount(0);
  });

  test("選「不指定」或「不顯示照片」時不能勾選公開", async ({ app }) => {
    const { page } = app;
    await app.open(seedMine());
    await app.switchTab("community");
    await waitInitialSync(app);
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    await page.check("#showcaseBookPublic");
    await page.selectOption("#showcaseBookSelect", "");
    await expect(page.locator("#showcaseBookPublic")).toBeDisabled();
    await expect(page.locator("#showcaseBookPublic")).not.toBeChecked();
    await page.selectOption("#showcaseBookSelect", "__hidden__");
    await expect(page.locator("#showcaseBookPublic")).toBeDisabled();
    await page.selectOption("#showcaseBookSelect", "book_a");
    await expect(page.locator("#showcaseBookPublic")).toBeEnabled();
  });

  test("勾選公開：寫入精簡版（只有照片、社寺名、日期，依日期排序、沒照片的跳過），取消就刪掉", async ({ app }) => {
    const { page } = app;
    await app.open(seedMine());
    await app.switchTab("community");
    await waitInitialSync(app);
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    await page.selectOption("#showcaseBookSelect", "book_a");
    await page.check("#showcaseBookPublic");
    await page.click("#saveShowcaseBtn");
    await expect(page.locator("#showcaseEditModal")).not.toHaveClass(/open/);

    const pub = await app.db.get(`public_books/${MEMBER.uid}`);
    expect(pub).toMatchObject({ uid: MEMBER.uid, bookId: "book_a", bookName: "伊勢帳", coverUrl: cover });
    expect(pub.pages).toEqual([
      { photoUrl: photo("r1"), shrineName: "第一間", visitDate: "2026-04-01" },
      { photoUrl: photo("r2"), shrineName: "第二間", visitDate: "2026-05-01" }
    ]);
    expect(JSON.stringify(pub)).not.toContain("祕密心情");
    expect(JSON.stringify(pub)).not.toContain("777");
    expect(await app.db.get(`public_profiles/${MEMBER.uid}`)).toMatchObject({ featuredBookPublic: true });

    // 取消公開：精簡版刪除、名片旗標關閉
    await page.getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#showcaseBookPublic")).toBeChecked();
    await page.uncheck("#showcaseBookPublic");
    await page.click("#saveShowcaseBtn");
    await expect(page.locator("#showcaseEditModal")).not.toHaveClass(/open/);
    expect(await app.db.get(`public_books/${MEMBER.uid}`)).toBeNull();
    expect(await app.db.get(`public_profiles/${MEMBER.uid}`)).toMatchObject({ featuredBookPublic: false });
  });

  test("公開後新增紀錄，精簡版自動更新；改選別本或刪除帳本時精簡版收回", async ({ app }) => {
    const { page } = app;
    await app.open(seedMine());
    await app.switchTab("community");
    await waitInitialSync(app);
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    await page.selectOption("#showcaseBookSelect", "book_a");
    await page.check("#showcaseBookPublic");
    await page.click("#saveShowcaseBtn");
    await expect.poll(async () => (await app.db.get(`public_books/${MEMBER.uid}`))?.pages.length).toBe(2);

    const { id, ...rec } = makeRecord(MEMBER, { id: "rec_3", shrineName: "第三間", bookId: "book_a", visitDate: "2026-06-01", photoUrl: photo("r3") });
    await app.db.set("goshuin_records/rec_3", rec);
    await expect.poll(async () => (await app.db.get(`public_books/${MEMBER.uid}`))?.pages.map((p) => p.shrineName)).toEqual(["第一間", "第二間", "第三間"]);

    // 帳本被刪除：精選帳本失效，精簡版收回
    await app.db.remove("goshuin_books/book_a");
    await expect.poll(() => app.db.get(`public_books/${MEMBER.uid}`)).toBeNull();
    expect(await app.db.get(`public_profiles/${MEMBER.uid}`)).toMatchObject({ featuredBookPublic: false });
  });

  test("別人在名片上點「翻閱這本帳本」可翻頁；沒公開的名片沒有按鈕", async ({ app }) => {
    const { page } = app;
    const other = {
      uid: MEMBER.uid, displayName: MEMBER.displayName, role: "member", featuredBookId: "book_a", featuredBookName: "伊勢帳",
      featuredBookCoverUrl: cover, featuredBookPublic: true
    };
    await app.open({
      as: "member2",
      publicProfiles: [other, { uid: "u_third", displayName: "成員小三", role: "member", featuredBookId: "b", featuredBookName: "不公開帳", featuredBookCoverUrl: cover, featuredBookPublic: false }],
      extraDocs: {
        [`public_books/${MEMBER.uid}`]: {
          uid: MEMBER.uid, bookId: "book_a", bookName: "伊勢帳", coverUrl: cover,
          pages: [
            { photoUrl: photo("r1"), shrineName: "第一間", visitDate: "2026-04-01" },
            { photoUrl: photo("r2"), shrineName: "第二間", visitDate: "2026-05-01" }
          ]
        }
      }
    });
    await app.switchTab("community");
    await expect(page.locator(".showcase-flip-btn")).toHaveCount(1);
    await page.locator(".showcase-flip-btn").click();
    await expect(page.locator("#bookFlipModal")).toHaveClass(/open/);
    await expect(page.locator("#bookFlipTitle")).toHaveText("伊勢帳");
    await expect(page.locator("#bookFlipStage .flip-caption b")).toHaveText(["第二間", "第一間"]);
    await expect(page.locator("#bookFlipHint")).toContainText("共 2 頁");
    const last = await page.locator("#bookFlipStage .flip-strip > *").last().getAttribute("class");
    expect(last).toContain("flip-cover");
  });

  test("對方剛取消公開（精簡版已不存在）：提示訊息、不開視窗", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member2",
      publicProfiles: [{ uid: MEMBER.uid, displayName: MEMBER.displayName, role: "member", featuredBookId: "book_a", featuredBookName: "伊勢帳", featuredBookCoverUrl: cover, featuredBookPublic: true }]
    });
    await app.switchTab("community");
    await page.locator(".showcase-flip-btn").click();
    await expect.poll(() => app.dialogLog.map((d) => d.message).join("\n")).toContain("沒有公開");
    await expect(page.locator("#bookFlipModal")).not.toHaveClass(/open/);
  });
});
