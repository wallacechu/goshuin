// 匯出 CSV／JSON、匯入 JSON（export.js）
import { test, expect, MEMBER, makeRecord, makeBook } from "../helpers.js";

async function downloadText(page, buttonName) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: buttonName }).click()
  ]);
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { name: download.suggestedFilename(), text: Buffer.concat(chunks).toString("utf8") };
}

test.describe("匯出匯入", () => {
  const data = () => ({
    as: "member",
    books: [makeBook(MEMBER, { id: "book_1", name: "東京帳" })],
    records: [
      makeRecord(MEMBER, { shrineName: "明治神宮", bookId: "book_1", notes: '寫了"引號"與,逗號', fee: 500 }),
      makeRecord(MEMBER, { shrineName: "伏見稻荷大社", prefecture: "京都府", lat: 34.9671, lng: 135.7727, fee: 300 })
    ]
  });

  test("匯出 CSV：有 BOM、表頭、帳本名稱，引號與逗號正確跳脫；只匯出目前篩選的紀錄", async ({ app }) => {
    const { page } = app;
    await app.open(data());
    await app.switchTab("table");
    await page.selectOption("#prefFilter", "東京都");
    await expect(app.tableRows()).toHaveCount(1);

    const { name, text } = await downloadText(page, "匯出 CSV");
    expect(name).toMatch(/^goshuin_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split("\n");
    expect(lines[0]).toBe("神社/寺廟,所屬御朱印帳,記錄成員,都道府縣,參拜日期,新增時間,御朱印種類,初穗料,參拜筆記");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"明治神宮","東京帳","成員小宇","東京都","2026-05-01"');
    expect(lines[1]).toContain('"寫了""引號""與,逗號"');
  });

  test("匯出 JSON 後再匯入：建立屬於自己的新紀錄，地點資訊保留", async ({ app }) => {
    const { page } = app;
    await app.open(data());
    await app.switchTab("table");
    const { text } = await downloadText(page, "匯出 JSON");
    const exported = JSON.parse(text);
    expect(exported).toHaveLength(2);
    expect(exported.map((r) => r.shrineName).sort()).toEqual(["伏見稻荷大社", "明治神宮"]);

    await page.setInputFiles("#importInput", { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await expect.poll(() => app.alerts.join("\n")).toContain("已匯入 2 筆資料至雲端");
    await expect(app.tableRows()).toHaveCount(4);
    const all = await app.db.list("goshuin_records");
    const imported = all.filter((r) => r.bookId === "" && r.shrineName === "伏見稻荷大社" && typeof r.updatedAt === "number");
    expect(imported).toHaveLength(1);
    expect(imported[0]).toMatchObject({ ownerUid: MEMBER.uid, prefecture: "京都府", lat: 34.9671, lng: 135.7727 });
    // 匯入的紀錄不帶帳本
    expect(all.filter((r) => r.shrineName === "明治神宮").map((r) => r.bookId).sort()).toEqual(["", "book_1"]);
  });

  test("匯入格式不正確的檔案會顯示錯誤", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await app.switchTab("table");
    await page.setInputFiles("#importInput", { name: "bad.json", mimeType: "application/json", buffer: Buffer.from('{"not":"array"}') });
    await expect.poll(() => app.alerts.join("\n")).toContain("匯入失敗");
    expect(await app.db.list("goshuin_records")).toHaveLength(0);
  });
});
