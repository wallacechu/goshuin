// 巡禮廣場：公開巡禮資料自動同步、精選分享設定、名片顯示（social.js）
import { test, expect, MEMBER, MEMBER2, makeRecord, makeBook, storageUrl } from "../helpers.js";

// 登入後 0.5 秒會自動同步一次公開資料；等它寫完再開設定視窗，避免兩次寫入互相覆蓋
async function waitInitialSync(app) {
  await expect.poll(() => app.db.get(`public_profiles/${MEMBER.uid}`)).not.toBeNull();
  await app.settle(300);
}

const myCard = (page) => page.locator("#communityProfilesGrid .member-showcase-card.is-me");

test.describe("巡禮廣場", () => {
  test("登入後自動建立／更新自己的公開巡禮資料，名片排在最前面", async ({ app }) => {
    const { page } = app;
    await app.open({
      as: "member",
      records: [makeRecord(MEMBER, { shrineName: "明治神宮" }), makeRecord(MEMBER, { shrineName: "伏見稻荷大社", prefecture: "京都府", lat: 34.9671, lng: 135.7727 })],
      publicProfiles: [{ uid: MEMBER2.uid, displayName: MEMBER2.displayName, role: "member", badgeCount: 30, totalBadgeCount: 71, goshuinCount: 40, completedRoutesCount: 2, bio: "京都派" }]
    });
    await expect.poll(() => app.db.get(`public_profiles/${MEMBER.uid}`)).toMatchObject({
      displayName: MEMBER.displayName, goshuinCount: 2, prefectureCount: 2
    });

    await app.switchTab("community");
    const cards = page.locator("#communityProfilesGrid .member-showcase-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toHaveClass(/is-me/);
    await expect(cards.first()).toContainText("2 枚");
    await expect(cards.nth(1)).toContainText(MEMBER2.displayName);
    await expect(cards.nth(1)).toContainText("京都派");
    await expect(cards.nth(1)).toContainText("30/71");
    await expect(cards.nth(1).getByRole("button", { name: "編輯" })).toHaveCount(0);
  });

  test("名片顯示今年收集枚數；跨年後還沒重新同步的名片顯示 0", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(new Date("2026-12-04T10:00:00+09:00"));
    await app.open({
      as: "member",
      records: [makeRecord(MEMBER, { visitDate: "2025-06-01" }), makeRecord(MEMBER, { visitDate: "2026-02-01" }), makeRecord(MEMBER, { visitDate: "2026-03-01" })],
      publicProfiles: [{ uid: MEMBER2.uid, displayName: MEMBER2.displayName, role: "member", goshuinCount: 40, yearCount: 9, yearCountYear: "2025" }]
    });
    await expect.poll(() => app.db.get(`public_profiles/${MEMBER.uid}`)).toMatchObject({ yearCount: 2, yearCountYear: "2026" });
    await app.switchTab("community");
    const yearStat = (card) => card.locator(".showcase-stats > div").nth(3);
    await expect(yearStat(myCard(page))).toHaveText(/2 枚\s*2026 年收集/);
    const other = page.locator("#communityProfilesGrid .member-showcase-card", { hasText: MEMBER2.displayName });
    await expect(yearStat(other)).toHaveText(/0 枚\s*2026 年收集/);
  });

  test("設定精選分享：簡介、展示徽章（最多 3 個）、精選照片，名片上顯示", async ({ app }) => {
    const { page } = app;
    const photoPath = `goshuin_photos/${MEMBER.uid}/rec_p.jpg`;
    const coverPath = `book_covers/${MEMBER.uid}/book_c.jpg`;
    // 6 筆不同日期、同一間：解鎖數量與同地多次的徽章，夠選 3 個以上
    const records = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"].map((d) => makeRecord(MEMBER, { visitDate: d }));
    records.push(makeRecord(MEMBER, { id: "rec_p", shrineName: "淺草寺", lat: 35.7148, lng: 139.7967, visitDate: "2026-02-01", photoUrl: storageUrl(photoPath) }));
    await app.open({
      as: "member",
      records,
      books: [makeBook(MEMBER, { id: "book_c", name: "封面帳", coverUrl: storageUrl(coverPath) })],
      storage: { [photoPath]: {}, [coverPath]: {} }
    });
    await app.switchTab("community");
    await waitInitialSync(app);
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    await expect(page.locator("#showcaseEditModal")).toHaveClass(/open/);

    await page.fill("#showcaseBioInput", "東京巡禮中");
    const picks = page.locator("#showcaseBadgePicker .badge-pick");
    expect(await picks.count()).toBeGreaterThan(3);
    for (let i = 0; i < 3; i++) await picks.nth(i).click();
    await expect(page.locator("#showcaseBadgePicker .badge-pick.picked")).toHaveCount(3);
    await expect(picks.nth(3)).toBeDisabled(); // 已選 3 個，其他不能再選
    const pickedNames = await page.locator("#showcaseBadgePicker .badge-pick.picked .badge-pick-name").allTextContents();

    await page.selectOption("#showcaseRecordSelect", "rec_p");
    await expect(page.locator("#showcaseRecPreviewWrap img")).toBeVisible();
    await page.click("#saveShowcaseBtn");
    await expect(page.locator("#showcaseEditModal")).not.toHaveClass(/open/);

    const prof = await app.db.get(`public_profiles/${MEMBER.uid}`);
    expect(prof).toMatchObject({ bio: "東京巡禮中", featuredRecordId: "rec_p", featuredRecordName: "淺草寺", featuredBookName: "封面帳" });
    expect(prof.showcaseBadgeIds).toHaveLength(3);

    const card = myCard(page);
    await expect(card).toContainText("東京巡禮中");
    await expect(card.locator(".showcase-badge-name")).toHaveText(pickedNames);
    await expect(card.locator(".showcase-photo")).toHaveCount(2);
  });

  test("展示徽章：年度紀念的名稱加上年份；巡禮路線參拜 1 站就能展示", async ({ app }) => {
    const { page } = app;
    await page.clock.setFixedTime(new Date("2026-12-04T10:00:00+09:00"));
    // 明治神宮 3 次＋淺草寺：東京經典路線走了 2 / 5 站（還沒解鎖，但可以展示）
    const records = ["2026-01-01", "2026-01-02", "2026-01-03"].map((d) => makeRecord(MEMBER, { visitDate: d }));
    records.push(makeRecord(MEMBER, { shrineName: "淺草寺", lat: 35.7148, lng: 139.7967, visitDate: "2026-02-01" }));
    await app.open({ as: "member", records });
    await app.switchTab("community");
    await waitInitialSync(app);
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    const picks = page.locator("#showcaseBadgePicker .badge-pick");
    await picks.filter({ hasText: "2026 年度收集枚數" }).click();
    await picks.filter({ hasText: "東京經典神社・寺院散策路線" }).click();
    await page.click("#saveShowcaseBtn");
    await expect(page.locator("#showcaseEditModal")).not.toHaveClass(/open/);

    const prof = await app.db.get(`public_profiles/${MEMBER.uid}`);
    expect(prof.showcaseBadgeIds).toEqual(["yr-2026-count", "rt-tokyo-classic-route"]);
    expect(prof.showcaseBadges[0]).toMatchObject({ name: "2026 年度收集枚數", kind: "koban", glyph: "2026", year: "2026" });
    expect(prof.showcaseBadges[1]).toMatchObject({ kind: "", level: 1 });
    expect(prof.completedRoutesCount).toBe(0);
    const card = myCard(page);
    await expect(card.locator(".showcase-badge-name")).toHaveText(["2026 年度收集枚數", "東京經典神社・寺院散策路線"]);
    await expect(card.locator(".showcase-badge-chip .emblem")).toHaveCount(2);
  });

  test("精選照片選「不顯示照片」：名片上那一格不出現", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: [makeRecord(MEMBER, {})] });
    await app.switchTab("community");
    await waitInitialSync(app);
    await page.getByRole("button", { name: "✨ 設定我的精選分享" }).click();
    const hiddenOption = page.locator("#showcaseRecordSelect option", { hasText: "不顯示" });
    await expect(hiddenOption).toHaveCount(1);
    await page.selectOption("#showcaseRecordSelect", await hiddenOption.getAttribute("value"));
    await page.click("#saveShowcaseBtn");
    await expect(myCard(page).locator(".showcase-media-label")).toHaveText(["精選御朱印帳"]);
  });
});
