// 御朱印紀錄：新增／編輯／刪除、照片、詳情、收集總表篩選排序、重新選擇地點（records.js、photo-storage.js、photo-editor.js）
import { test, expect, MEMBER, MEMBER2, makeRecord, storageUrl } from "../helpers.js";

test.describe("新增紀錄", () => {
  test("填寫內建社寺名稱存檔：總表出現、統計更新，並自動帶入地圖座標", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await expect(page.locator("#visitDate")).not.toHaveValue("");
    await expect(page.locator("#fee")).toHaveValue("500");

    await app.fillRecordForm({ name: "淺草寺", pref: "東京都", date: "2026-03-15", type: "期間限定", fee: 800, notes: "櫻花季限定" });
    await app.saveRecordForm();

    await app.switchTab("table");
    await expect(app.tableRows()).toHaveCount(1);
    const row = app.tableRows().first();
    await expect(row).toContainText("淺草寺");
    await expect(row).toContainText("2026-03-15");
    await expect(row).toContainText("期間限定");
    await expect(row).toContainText("¥800");
    await expect(page.locator("#statCount")).toHaveText("1 枚");
    await expect(page.locator("#statFee")).toHaveText("¥800");
    await expect(page.locator("#statPref")).toHaveText("1 / 47");

    const [rec] = await app.db.list("goshuin_records");
    expect(rec).toMatchObject({
      shrineName: "淺草寺", prefecture: "東京都", visitDate: "2026-03-15", goshuinType: "期間限定",
      fee: 800, notes: "櫻花季限定", ownerUid: MEMBER.uid, ownerName: MEMBER.displayName, bookId: "", photoUrl: ""
    });
    // 內建社寺的座標、地址會自動補上；內建社寺不會重複存進共享社寺
    expect(rec.lat).toBeCloseTo(35.7148, 3);
    expect(rec.lng).toBeCloseTo(139.7967, 3);
    expect(rec.address).toContain("淺草");
    expect(typeof rec.createdAt).toBe("number");
    expect(await app.db.list("shared_shrines")).toHaveLength(0);
  });

  test("必填欄位沒填時不能存檔", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await page.click("#saveRecordBtn");
    await expect(page.locator("#formModal")).toHaveClass(/open/);
    expect(await app.db.list("goshuin_records")).toHaveLength(0);
  });

  test("附照片存檔：上傳編輯後的照片與原圖，旋轉參數會保存", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await app.fillRecordForm({ name: "明治神宮", pref: "東京都", photo: true });
    await page.getByRole("button", { name: "↻ 右轉 90°" }).click();
    await app.saveRecordForm();

    const [rec] = await app.db.list("goshuin_records");
    expect(rec.photoUrl).toContain("firebasestorage.googleapis.com");
    expect(rec.photoOriginalUrl).toContain("firebasestorage.googleapis.com");
    expect(rec.photoEdit).toMatchObject({ angle: 90 });
    expect(await app.db.storagePaths()).toEqual([
      `goshuin_photos/${MEMBER.uid}/${rec.id}.jpg`,
      `goshuin_photos/${MEMBER.uid}/${rec.id}_original.jpg`
    ]);

    await app.switchTab("table");
    await expect(app.tableRows().first().locator("img.table-thumb")).toBeVisible();
  });

  test("照片上傳後資料寫入失敗：顯示錯誤，剛上傳的照片會被刪掉", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await app.fillRecordForm({ name: "明治神宮", pref: "東京都", photo: true });
    await app.db.failNext({ op: "setDoc", path: "goshuin_records/", message: "模擬寫入失敗" });
    await page.click("#saveRecordBtn");

    await expect.poll(() => app.alerts.join("\n")).toContain("儲存失敗");
    await expect(page.locator("#formModal")).toHaveClass(/open/);
    await expect(page.locator("#saveRecordBtn")).toHaveText("儲存至雲端");
    expect(await app.db.list("goshuin_records")).toHaveLength(0);
    await expect.poll(() => app.db.storagePaths()).toEqual([]);
  });
});

test.describe("編輯、詳情、刪除", () => {
  const photoPath = `goshuin_photos/${MEMBER.uid}/rec_photo.jpg`;
  const originalPath = `goshuin_photos/${MEMBER.uid}/rec_photo_original.jpg`;
  const seeded = () => ({
    as: "member",
    records: [
      makeRecord(MEMBER, {
        id: "rec_photo", shrineName: "神田明神", visitDate: "2026-02-01", notes: "初詣",
        photoUrl: storageUrl(photoPath), photoOriginalUrl: storageUrl(originalPath), photoEdit: { angle: 0 }
      })
    ],
    storage: { [photoPath]: {}, [originalPath]: {} }
  });

  test("詳情視窗顯示各欄位，可從詳情進入編輯並存檔", async ({ app }) => {
    const { page } = app;
    await app.open(seeded());
    await app.switchTab("table");
    await app.tableRows().first().getByRole("button", { name: "詳情" }).click();

    const detail = page.locator("#detailModal");
    await expect(detail).toHaveClass(/open/);
    await expect(page.locator("#detailTitle")).toHaveText("神田明神");
    await expect(detail).toContainText("參拜日期：2026-02-01");
    await expect(detail).toContainText("記錄成員：成員小宇");
    await expect(detail).toContainText("初詣");
    await expect(page.locator("#detailFooterActions")).toBeVisible();

    await page.click("#detailEditBtn");
    await expect(page.locator("#formModalTitle")).toHaveText("編輯御朱印紀錄");
    await expect(page.locator("#shrineName")).toHaveValue("神田明神");
    await expect(page.locator("#notes")).toHaveValue("初詣");
    await app.fillRecordForm({ notes: "初詣，人很多", fee: 1000 });
    await app.saveRecordForm();

    await expect(app.tableRows().first()).toContainText("初詣，人很多");
    const rec = await app.db.get("goshuin_records/rec_photo");
    expect(rec).toMatchObject({ notes: "初詣，人很多", fee: 1000, ownerUid: MEMBER.uid });
    // 照片沒動就不重新上傳
    expect(rec.photoUrl).toBe(storageUrl(photoPath));
  });

  test("編輯時移除照片：紀錄的照片欄位清空，雲端照片與原圖一起刪除", async ({ app }) => {
    const { page } = app;
    await app.open(seeded());
    await app.switchTab("table");
    await app.tableRows().first().getByRole("button", { name: "編輯" }).click();
    await expect(page.locator("#recordCanvasWrap")).toBeVisible();
    await page.getByRole("button", { name: "移除照片" }).click();
    await app.saveRecordForm();

    const rec = await app.db.get("goshuin_records/rec_photo");
    expect(rec.photoUrl).toBe("");
    expect(rec.photoOriginalUrl).toBe("");
    await expect.poll(() => app.db.storagePaths()).toEqual([]);
  });

  test("刪除紀錄：按取消不會刪；按確定後紀錄與照片都刪除", async ({ app }) => {
    const { page } = app;
    await app.open(seeded());
    await app.switchTab("table");
    await app.tableRows().first().getByRole("button", { name: "詳情" }).click();

    app.answerNext(false);
    await page.click("#detailDeleteBtn");
    await expect(page.locator("#detailModal")).toHaveClass(/open/);
    expect(await app.db.get("goshuin_records/rec_photo")).not.toBeNull();

    app.answerNext(true);
    await page.click("#detailDeleteBtn");
    await expect(page.locator("#detailModal")).not.toHaveClass(/open/);
    await expect(app.tableRows()).toHaveCount(0);
    await expect(page.locator("#recordsTableBody")).toContainText("目前分類尚無御朱印紀錄");
    expect(await app.db.get("goshuin_records/rec_photo")).toBeNull();
    await expect.poll(() => app.db.storagePaths()).toEqual([]);
  });

  test("刪除紀錄時，其他紀錄還在用的同一張照片不會被刪", async ({ app }) => {
    const { page } = app;
    const opts = seeded();
    // JSON 匯入的副本和原紀錄共用同一張照片
    opts.records.push(makeRecord(MEMBER, { id: "rec_copy", shrineName: "神田明神（副本）", photoUrl: storageUrl(photoPath) }));
    await app.open(opts);
    await app.switchTab("table");
    await app.tableRows().filter({ hasText: "神田明神（副本）" }).getByRole("button", { name: "詳情" }).click();
    await page.click("#detailDeleteBtn");
    await expect(app.tableRows()).toHaveCount(1);
    await app.settle();
    expect(await app.db.storagePaths()).toEqual([photoPath, originalPath].sort());
  });

  test("成員只看得到自己的紀錄", async ({ app }) => {
    const opts = seeded();
    opts.records.push(makeRecord(MEMBER2, { shrineName: "別人的紀錄" }));
    await app.open(opts);
    await app.switchTab("table");
    await expect(app.tableRows()).toHaveCount(1);
    await expect(app.page.locator("#recordsTableBody")).not.toContainText("別人的紀錄");
  });
});

test.describe("收集總表篩選與排序", () => {
  const records = () => [
    makeRecord(MEMBER, { shrineName: "明治神宮", prefecture: "東京都", visitDate: "2026-01-10", fee: 500, goshuinType: "手寫直書" }),
    makeRecord(MEMBER, { shrineName: "伏見稻荷大社", prefecture: "京都府", visitDate: "2026-04-02", fee: 300, goshuinType: "書置單張", lat: 34.9671, lng: 135.7727, notes: "千本鳥居" }),
    makeRecord(MEMBER, { shrineName: "清水寺", prefecture: "京都府", visitDate: "2025-12-25", fee: 1000, goshuinType: "期間限定", lat: 34.9949, lng: 135.785 })
  ];

  test("關鍵字搜尋（名稱、筆記、種類）與都道府縣篩選", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: records() });
    await app.switchTab("table");
    await expect(app.tableRows()).toHaveCount(3);
    await expect(page.locator("#statFee")).toHaveText("¥1,800");
    await expect(page.locator("#statPref")).toHaveText("2 / 47");

    await page.fill("#searchInput", "鳥居");
    await expect(app.tableRows()).toHaveCount(1);
    await expect(app.tableRows().first()).toContainText("伏見稻荷大社");

    await page.fill("#searchInput", "期間限定");
    await expect(app.tableRows()).toHaveCount(1);
    await expect(app.tableRows().first()).toContainText("清水寺");

    await page.fill("#searchInput", "");
    await page.selectOption("#prefFilter", "京都府");
    await expect(app.tableRows()).toHaveCount(2);
    await expect(page.locator("#statCount")).toHaveText("2 枚");
  });

  test("點欄位標題排序：預設參拜日期新到舊，再點切換方向；初穗料依數字排序", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member", records: records() });
    await app.switchTab("table");
    const names = () => app.tableRows().locator("td:nth-child(2)").allTextContents();
    await expect.poll(names).toEqual(["伏見稻荷大社", "明治神宮", "清水寺"]);

    await page.locator("th", { hasText: "參拜日期" }).click();
    await expect.poll(names).toEqual(["清水寺", "明治神宮", "伏見稻荷大社"]);

    await page.locator("th", { hasText: "初穗料" }).click();
    await expect.poll(names).toEqual(["伏見稻荷大社", "明治神宮", "清水寺"]);
    await page.locator("th", { hasText: "初穗料" }).click();
    await expect.poll(names).toEqual(["清水寺", "明治神宮", "伏見稻荷大社"]);
  });

  test("舊資料欄位不完整時，總表與搜尋不會出錯", async ({ app }) => {
    const { page } = app;
    const broken = makeRecord(MEMBER, { shrineName: "舊資料神社" });
    delete broken.goshuinType;
    delete broken.notes;
    delete broken.createdAt;
    delete broken.lat;
    delete broken.lng;
    await app.open({ as: "member", records: [broken] });
    await app.switchTab("table");
    await expect(app.tableRows()).toHaveCount(1);
    await page.fill("#searchInput", "舊資料");
    await expect(app.tableRows()).toHaveCount(1);
    await page.fill("#searchInput", "不存在的字");
    await expect(app.tableRows()).toHaveCount(0);
  });
});

test.describe("地圖位置", () => {
  test("重新選擇地點：搜尋 Google 地點後名稱、縣名、座標、placeId 一起換掉，新地點存進共享社寺", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await expect(page.locator("#recordLocationText")).toContainText("尚未設定地圖位置");

    await page.click("#recordLocationToggleBtn");
    await page.fill("#recordLocationSearchInput", "今宮神社");
    await page.locator("#recordLocationSearchInput").dispatchEvent("input");
    const item = page.locator("#recordLocationDropdown .search-result-item", { hasText: "今宮神社" });
    await expect(item).toContainText("Google 地圖");
    await item.click();

    await expect(page.locator("#shrineName")).toHaveValue("今宮神社");
    await expect(page.locator("#prefecture")).toHaveValue("京都府");
    await expect(page.locator("#recordLocationText")).toContainText("35.0446, 135.7432");
    await expect(page.locator("#recordLocationPicker")).toBeHidden();

    // 名稱改掉但沒重新選地點：顯示提醒
    await page.fill("#shrineName", "今宮神社（別名）");
    await expect(page.locator("#recordLocationWarning")).toContainText("地圖位置仍是「今宮神社」");
    await page.fill("#shrineName", "今宮神社");
    await expect(page.locator("#recordLocationWarning")).toBeHidden();

    await app.saveRecordForm();
    const [rec] = await app.db.list("goshuin_records");
    expect(rec).toMatchObject({ shrineName: "今宮神社", prefecture: "京都府", placeId: "ChIJ_imamiya" });
    const shared = await app.db.list("shared_shrines");
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ name: "今宮神社", pref: "京都府", placeId: "ChIJ_imamiya", ownerUid: MEMBER.uid });
  });

  test("存入共享社寺失敗時，紀錄仍然會儲存", async ({ app }) => {
    const { page } = app;
    await app.open({ as: "member" });
    await page.getByRole("button", { name: "＋ 新增御朱印" }).click();
    await page.click("#recordLocationToggleBtn");
    await page.fill("#recordLocationSearchInput", "御金神社");
    await page.locator("#recordLocationSearchInput").dispatchEvent("input");
    await page.locator("#recordLocationDropdown .search-result-item", { hasText: "御金神社" }).click();

    await app.db.failNext({ op: "setDoc", path: "shared_shrines/", message: "模擬共享社寺寫入失敗" });
    await app.saveRecordForm();
    expect(await app.db.list("goshuin_records")).toHaveLength(1);
    expect(await app.db.list("shared_shrines")).toHaveLength(0);
    expect(app.alerts).toEqual([]);
  });
});
