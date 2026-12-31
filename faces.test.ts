declare global {
  interface Window {
    release: () => void;
  }
}
import { savedProjects } from "./test-workspace.ts";
import { seedSixFaces } from "./test-workspace.ts";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(3000);
  const errors: Error[] = [];
  p.on("pageerror", (error) => errors.push(error));
  await seedSixFaces(p);
  await p.goto(process.argv[2] ?? "http://localhost:4173/");
  const state = async () => (await savedProjects(p))[0];
  const open = () => p.click('[aria-label="Face options"]');
  await p.waitForSelector("#hex");
  async function checkHexagons(selector: string) {
    const bounds = await p.locator(selector).evaluateAll((nodes) =>
      nodes.map((c) => {
        if (!(c instanceof HTMLCanvasElement)) throw Error("Expected canvas");
        const { width: w, height: h } = c;
        const ctx = c.getContext("2d")!;
        const alpha = ctx.getImageData(0, 0, w, h).data;
        const painted = (x: number, y: number) => alpha[4 * (y * w + x) + 3] > 0;
        const leftEdge = Array.from({ length: h }, (_, y) => painted(0, y)).filter(Boolean).length;
        return {
          leftEdge,
          flatTop: painted(w / 2, Math.round(h * 0.09)),
          middle: painted(3, h / 2),
          topClear: !painted(w / 2, 0),
        };
      }),
    );
    assert(bounds.length >= 6);
    for (const shape of bounds)
      assert(
        shape.leftEdge <= 4 && shape.middle && shape.flatTop && shape.topClear,
        JSON.stringify(shape),
      );
  }
  await checkHexagons("#rows canvas");
  for (const width of [350, 375]) {
    await p.setViewportSize({ width, height: 812 });
    for (const direction of [1, 0]) {
      const visible = await p.locator("#rows").evaluate(async (list, direction) => {
        list.scrollLeft = direction * list.scrollWidth;
        await new Promise(requestAnimationFrame);
        const box = list.getBoundingClientRect();
        return Array.from(list.querySelectorAll("canvas"))
          .filter((c) => {
            const rect = c.getBoundingClientRect();
            return rect.left < box.right && rect.right > box.left;
          })
          .map((c) => {
            const rect = c.getBoundingClientRect();
            const label = c.parentElement!.querySelector("span")!.getBoundingClientRect();
            return (
              rect.left >= box.left - 1 &&
              rect.right <= box.right + 1 &&
              label.top >= rect.bottom - 1 &&
              label.bottom <= box.bottom + 1
            );
          });
      }, direction);
      assert.deepEqual(visible, Array(width < 360 ? 4 : 5).fill(true));
    }
  }
  const hex = (await p.locator("#hex").boundingBox())!;
  assert(hex.y + hex.height <= (await p.locator(".floating").boundingBox())!.y);
  assert.equal(await p.locator('aside select[aria-label="Flexagon variant"]').count(), 0);
  await open();
  const variant = p.locator('.faceSheet select[aria-label="Flexagon variant"]');
  const beforeSwitch = await state();
  for (const n of [4, 6, 3]) {
    await variant.selectOption(String(n));
    assert.equal(await p.locator(".sortFace.saved").count(), 6 - n);
    assert.deepEqual((await state()).faces, beforeSwitch.faces);
  }
  await checkHexagons(".faceEdit canvas");
  assert.equal(await p.getByText("Select triangles", { exact: true }).count(), 0);
  assert.equal(await p.locator('[aria-label="Clear face"]').count(), 0);
  const session = await p.context().newCDPSession(p);
  const row = (await p.locator(".faceEdit").first().boundingBox())!;
  async function swipe(start: number, end: number) {
    for (let i = 0; i <= 8; i++)
      await session.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: row.x + start + ((end - start) * i) / 8, y: row.y + 20 }],
      });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await swipe(150, 45);
  await p.waitForSelector('[aria-label="Delete face A"]:enabled');
  assert.equal(await p.locator(".grip").first().getAttribute("tabindex"), "-1");
  const trashBox = (await p.locator(".removeFace").first().boundingBox())!;
  for (const [type, dx] of [
    ["touchStart", 0],
    ["touchMove", -65],
    ["touchMove", 0],
    ["touchEnd", 0],
  ] as const) {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: trashBox.x + 30 + dx, y: trashBox.y + 24 }],
    });
  }
  assert.equal((await state()).faces.length, 6);
  await swipe(35, 130);
  await p.waitForSelector('[aria-label="Delete face A"]:disabled', { state: "attached" });
  const original = await state();
  const remove = async (i: number) => {
    await p.click('[aria-label="Actions for face ' + String.fromCharCode(64 + i) + '"]');
    const trash = p.locator('[aria-label="Delete face ' + String.fromCharCode(64 + i) + '"]');
    const box = (await trash.boundingBox())!;
    await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await p
      .locator(".faceSheet [data-sonner-toast]")
      .filter({ hasText: "Face " + String.fromCharCode(64 + i) + " deleted" })
      .first()
      .getByText("Undo", { exact: true })
      .waitFor();
  };
  await remove(1);
  assert.deepEqual((await state()).faces, original.faces.slice(1));
  await p.locator(".faceSheet").getByText("Undo", { exact: true }).click();
  assert.deepEqual((await state()).faces, original.faces);
  await remove(1);
  await remove(5);
  await remove(4);
  await remove(2);
  const minimum = await state();
  assert.equal(minimum.faces.length, 3);
  assert(minimum.faces[2].tiles.every((t) => t.empty));
  await variant.selectOption("6");
  await p.click('[title="Close"]');
  assert.equal((await state()).faces.length, 6);
  assert((await state()).faces.slice(3).every((f) => f.tiles.every((t) => t.empty)));
  for (let i = 0; i < 4; i++) {
    await p.click('[aria-label="Undo"]');
    assert.equal((await state()).faces.length, 6);
  }
  await p.click('[aria-label="Redo"]');
  assert((await state()).faces[5].tiles.every((t) => t.empty));
  await p.click('[aria-label="Undo"]');
  assert.deepEqual((await state()).faces, original.faces);
  await open();
  await remove(1);
  await p.click('[title="Close"]');
  await p.emulateMedia({ media: "print" });
  assert.equal(await p.locator("[data-sonner-toast]").first().isVisible(), false);
  await p.emulateMedia({ media: "screen" });
  await p.getByText("Replace", { exact: true }).click();
  await p.locator("[data-sonner-toast]").first().getByText("Undo", { exact: true }).click();
  await p.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.deepEqual((await state()).faces, original.faces);
  await open();
  await remove(1);
  await p.click('[title="Close"]');
  await p.click('[aria-label="Edit photo"]');
  await p
    .locator(".photoEditor [data-sonner-toast]")
    .first()
    .getByText("Undo", { exact: true })
    .click();
  await p.locator("#detailPhoto").waitFor({ state: "hidden" });
  assert.deepEqual((await state()).faces, original.faces);
  await open();
  await variant.selectOption("3");
  await p.getByText("Add face", { exact: true }).click();
  const added = await state();
  assert.equal(added.faces.length, 7);
  assert(added.faces[3].tiles.every((t) => t.empty));
  assert.equal(added.n, 3);
  await p.click('[aria-label="Edit face D"]');
  await p.click('[data-tile="0"]');
  await p.click('[aria-label="Use Coast.jpg"]');
  await p.getByText("Done", { exact: true }).click();
  await p.getByText("3D preview", { exact: true }).click();
  await p.waitForSelector(".recenter");
  await open();
  const bounds = (i: number) =>
    p.locator('[aria-label="Reorder face ' + String.fromCharCode(64 + i) + '"]').boundingBox();
  const from = await bounds(4),
    to = await bounds(2);
  assert(from && to);

  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y ? [{ x: from.x + 20, y }] : [],
    });
  await touch("touchStart", from.y + 18);
  for (let i = 1; i <= 12; i++) await touch("touchMove", from.y + 18 + ((to.y - from.y) * i) / 12);
  await touch("touchEnd");
  await p.waitForFunction(
    () =>
      JSON.parse(localStorage["fotoflex.workspace"])[0].faces[1].placements.length === 1 &&
      JSON.parse(localStorage["fotoflex.workspace"])[0].faces[1].placements[0].triangles.length ===
        1,
  );
  const moved = await state();
  assert.equal(moved.faces[1].tiles[0].name, "Coast.jpg");
  assert.deepEqual(moved.faces[3], added.faces[2]);
  await p.waitForTimeout(100); // dnd-kit suppresses the click following a touch drag
  await p.click('[title="Close"]');
  await p.waitForSelector(".preview canvas");
  await p.getByRole("link", { name: "Design" }).click();
  await p.click('[aria-label="Undo"]');
  assert.equal((await state()).faces[3].tiles[0].name, "Coast.jpg");
  await p.click('[aria-label="Redo"]');
  await state();
  await p.reload();
  await p.waitForSelector("#hex");
  assert.deepEqual((await state()).faces, moved.faces);
  const plus = p.locator(".quickAdd");
  const x = (await plus.boundingBox())!.x;
  await p.locator("#rows").evaluate((el) => (el.scrollLeft = el.scrollWidth));
  assert.equal((await plus.boundingBox())!.x, x);
  await plus.tap();
  assert.equal((await state()).faces.length, 8);
  await p.locator(".row.inactive button:first-child").last().tap();
  assert.equal((await state()).index, 7);
  await p.click('[aria-label="Edit photo"]');
  await p.waitForSelector("#detailPhoto");
  await p.getByText("Cancel", { exact: true }).click();
  await p.setViewportSize({ width: 360, height: 580 });
  await open();
  const current = (await p.locator(".sortFace[data-current=true]").boundingBox())!;
  const list = (await p.locator(".faceScroll").boundingBox())!;
  assert(current.y >= list.y - 1 && current.y + current.height <= list.y + list.height + 1);
  await p.click('[title="Close"]');
  const before = await state();
  await p.locator(".row button:first-child").nth(3).focus();
  await p.keyboard.press("Alt+ArrowUp");
  await p.keyboard.press("Alt+ArrowUp");
  assert.deepEqual((await state()).faces[1], before.faces[3]);
  async function drop(wait = false) {
    await p.evaluate(async (wait) => {
      const dt = new DataTransfer();
      dt.items.add(
        new File([await (await fetch("Forest.jpg")).blob(), wait ? "two" : "one"], "test.jpg", {
          type: "image/jpeg",
        }),
      );
      if (wait) {
        const decode = Image.prototype.decode;
        Image.prototype.decode = async function () {
          await new Promise<void>((resolve) => (window.release = resolve));
          return decode.call(this);
        };
      }
      document
        .querySelectorAll(".row")[3]
        .dispatchEvent(
          new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }),
        );
    }, wait);
  }
  await drop();
  await p.waitForFunction(() =>
    JSON.parse(localStorage["fotoflex.workspace"])[0].faces[3].placements.some(
      (t: { photo: { name: string } }) => t.photo.name === "test.jpg",
    ),
  );
  const prior = await state();
  await plus.tap();
  await drop(true);
  await p.waitForFunction(() => window.release);
  await p.click('[aria-label="Undo"]');
  await p.evaluate(() => window.release());
  await p.getByText(/destination changed/).waitFor();
  assert.deepEqual((await state()).faces, prior.faces);
  await p.waitForFunction(
    () =>
      new Promise((resolve) => {
        const db = indexedDB.open("fotoflex");
        db.onsuccess = () => {
          const req = db.result.transaction("photos").objectStore("photos").count();
          req.onsuccess = () => {
            db.result.close();
            resolve(req.result === 1);
          };
        };
      }),
  );
  await open();
  await remove(4);
  await state();
  await p.reload();
  await p.waitForSelector("#hex");
  await p.click(".quickAdd");
  await p.click('[data-tile="0"]');
  await p.click('[aria-label="Use test.jpg"]');
  await p.waitForSelector("#detailPhoto");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
