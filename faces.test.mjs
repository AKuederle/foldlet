import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
  p.setDefaultTimeout(3000);
  const errors = [];
  p.on("pageerror", (error) => errors.push(error));
  await p.goto(process.argv[2] ?? "http://localhost:4173/");
  const state = () => p.evaluate(() => JSON.parse(localStorage["foldlet.workspace"])[0]);
  const open = () => p.click('[aria-label="Face options"]');
  await open();
  await p.getByText("Add face", { exact: true }).click();
  const added = await state();
  assert.equal(added.faces.length, 7);
  assert(added.faces[3].tiles.every((t) => t.empty));
  assert.equal(added.n, 3);
  await p.click('[aria-label="Edit face 4"]');
  await p.click('[data-tile="0"]');
  await p.click('[aria-label="Use Coast.jpg"]');
  await p.getByText("Done", { exact: true }).click();
  await p.getByText("3D preview", { exact: true }).click();
  await p.waitForSelector(".recenter");
  await open();
  const bounds = (i) => p.locator('[aria-label="Reorder face ' + i + '"]').boundingBox();
  const from = await bounds(4),
    to = await bounds(2);
  const session = await p.context().newCDPSession(p);
  const touch = (type, y) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y ? [{ x: from.x + 20, y }] : [],
    });
  await touch("touchStart", from.y + 18);
  for (let i = 1; i <= 12; i++) await touch("touchMove", from.y + 18 + ((to.y - from.y) * i) / 12);
  await touch("touchEnd");
  await p.waitForFunction(
    () => JSON.parse(localStorage["foldlet.workspace"])[0].faces[1].tiles[1].empty,
  );
  const moved = await state();
  assert.equal(moved.faces[1].tiles[0].name, "Coast.jpg");
  assert.deepEqual(moved.faces[3], added.faces[2]);
  await p.waitForTimeout(100); // dnd-kit suppresses the click following a touch drag
  await p.click('[title="Close"]');
  await p.click('[aria-label="Undo"]');
  assert.equal((await state()).faces[3].tiles[0].name, "Coast.jpg");
  await p.click('[aria-label="Redo"]');
  await p.reload();
  await p.waitForSelector("#hex");
  assert.deepEqual((await state()).faces, moved.faces);
  const plus = p.locator(".quickAdd");
  const x = (await plus.boundingBox()).x;
  await p.locator("#rows").evaluate((el) => (el.scrollLeft = el.scrollWidth));
  assert.equal((await plus.boundingBox()).x, x);
  await plus.tap();
  assert.equal((await state()).faces.length, 8);
  await p.locator(".row.inactive button:first-child").last().tap();
  assert.equal((await state()).index, 7);
  await p.click('[aria-label="Edit photo"]');
  await p.waitForSelector("#detailPhoto");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
