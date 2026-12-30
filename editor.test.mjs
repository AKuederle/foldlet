import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (error) => errors.push(error));
  await p.goto(process.argv[2] ?? "http://localhost:4173/");
  await p.waitForSelector("#hex");
  const workspace = () => p.evaluate(() => JSON.parse(localStorage["foldlet.workspace"])[0]);
  const tiles = async () => (await workspace()).faces[0].tiles;
  const click = (text) => p.getByText(text, { exact: true }).first().click();

  await click("Ungroup");
  const ungrouped = await tiles();
  await p.click('[data-tile="0"]', { modifiers: ["Shift"] });
  await click("Select all");
  await click("Group");
  await p.waitForSelector(".tileGroup");
  const grouped = await tiles();
  assert(grouped[0].group && grouped.every((t) => t.group === grouped[0].group));
  assert.deepEqual(
    grouped.map(({ group, ...crop }) => crop),
    ungrouped,
  );
  await p.click('[aria-label="Undo"]');
  assert.deepEqual(await tiles(), ungrouped);
  await p.click('[aria-label="Redo"]');
  await p.reload();
  await p.waitForSelector(".tileGroup");
  assert.deepEqual(await tiles(), grouped);
  const original = await tiles();
  await click("Replace");
  await p.setInputFiles(".localPhoto input", "public/Peak.jpg");
  await p.waitForSelector("#detailPhoto");
  await click("Cancel");
  await p.click('[title="Close"]');
  const count = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const db = indexedDB.open("foldlet");
        db.onsuccess = () => {
          const request = db.result.transaction("photos").objectStore("photos").count();
          request.onsuccess = () => resolve(request.result);
        };
      }),
  );
  assert.equal(count, 0);
  assert.deepEqual(await tiles(), original);
  async function drag(selector) {
    const { x, y, width, height } = await p.locator(selector).boundingBox();
    await p.mouse.move(x + width / 2, y + height / 3);
    await p.mouse.down();
    await p.mouse.move(x + width / 2 + 40, y + height / 3 + 35, { steps: 6 });
    await p.mouse.up();
  }
  await drag("#hex");
  await p.mouse.wheel(0, -120);
  assert.deepEqual(await tiles(), original);
  for (const action of ["Cancel", "Done"]) {
    await p.click('[aria-label="Edit photo"]');
    await p.fill("#zoom", "150");
    await drag("#detailPhoto");
    await click(action);
    await p.waitForSelector("#detailPhoto", { state: "detached" });
    if (action === "Cancel") assert.deepEqual(await tiles(), original);
  }
  assert.notDeepEqual(await tiles(), original);
  await p.click('[aria-label="Undo"]');
  assert.deepEqual(await tiles(), original);
  const session = await p.context().newCDPSession(p);
  const { x, y } = await p.locator('[data-tile="0"]').boundingBox();
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: x + 14, y: y + 14 }],
  });
  await p.waitForSelector(".multiBar");
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.tap('[data-tile="1"]');
  assert.equal(await p.locator(".tiles [aria-pressed=true]").count(), 2);
  await p.setInputFiles("#files", "public/Forest.jpg");
  await p.waitForSelector(".multiBar", { state: "detached" });
  const imported = await tiles();
  assert(imported[0].id && imported[0].id === imported[1].id);
  assert.deepEqual(imported.slice(2), original.slice(2));
  // A temporary storage outage must not change the persisted assignment.
  await p.addInitScript(() => {
    if (sessionStorage.getItem("outage")) {
      sessionStorage.removeItem("outage");
      indexedDB.open = () => {
        throw new Error("Offline storage");
      };
    }
  });
  await p.evaluate(() => sessionStorage.setItem("outage", "1"));
  for (const missing of [true, false]) {
    await p.reload();
    await p.waitForSelector("#hex");
    assert.equal(await p.locator('[data-tile="0"] canvas').count(), missing ? 0 : 1);
    assert.deepEqual(await tiles(), imported);
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.click('[data-tile="1"]', { modifiers: ["Shift"] });
  await click("Select all");
  await click("Deselect all");
  await p.click('[aria-label="Place Coast.jpg"]');
  assert.deepEqual(await tiles(), imported);
  await p.click('[aria-label="Cancel selection"]');
  await p.setViewportSize({ width: 375, height: 812 });
  await p.click('[data-tile="2"]', { modifiers: ["Shift"] });
  await p.click('[data-tile="4"]');
  await p.evaluate(() => (document.querySelector("#files").multiple = true));
  await p.setInputFiles("#files", ["public/Peak.jpg", "public/Coast.jpg"]);
  await p.waitForSelector(".multiBar", { state: "detached" });
  const batch = await tiles();
  assert.equal(batch[2].name, "Peak.jpg");
  assert.equal(batch[4].name, "Coast.jpg");
  for (const i of [0, 1, 3, 5]) assert.deepEqual(batch[i], imported[i]);
  await p.setViewportSize({ width: 320, height: 680 });
  await p.click('[data-tile="4"]', { modifiers: ["Shift"] });
  await p.click('[data-tile="2"]');
  await click("Select all");
  const bar = await p.locator(".multiBar").boundingBox();
  assert(bar.x >= 0 && bar.x + bar.width <= 320);
  await click("Group");
  await p.waitForSelector("#detailPhoto");
  await click("Cancel");
  assert.deepEqual(await tiles(), batch);
  await p.click(".multiBar button:text-is('Group')");
  await p.click(".photoEditor button:text-is('Group')");
  await p.waitForSelector(".multiBar", { state: "detached" });
  const merged = await tiles();
  assert(merged.every((t) => t.id === batch[4].id && t.group === merged[0].group));
  await p.click('[aria-label="Undo"]');
  assert.deepEqual(await tiles(), batch);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
