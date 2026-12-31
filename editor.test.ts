import {
  savedProjects,
  seedSixFaces,
  updateWorkspace,
  uploadFixture,
  waitForWorkspace,
} from "./test-workspace.ts";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
  p.setDefaultTimeout(5000);
  const errors: Error[] = [];
  p.on("pageerror", (error) => errors.push(error));
  await seedSixFaces(p);
  await p.goto(process.argv[2] ?? "http://localhost:4173/");
  await p.waitForSelector("#hex");
  const workspace = async () => (await savedProjects(p))[0];
  const tiles = async () => (await workspace()).faces[0].tiles;
  const click = (text: string) => p.getByText(text, { exact: true }).first().click();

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
  await workspace();
  await p.reload();
  await p.waitForSelector(".tileGroup");
  assert.deepEqual(await tiles(), grouped);
  const original = await tiles();
  await click("Replace");
  await p.setInputFiles(".localPhoto input", uploadFixture("Peak.jpg"));
  await p.waitForSelector("#detailPhoto");
  await click("Cancel");
  await p.click('[title="Close"]');
  const count = await p.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const db = indexedDB.open("fotoflex");
        db.onsuccess = () => {
          const request = db.result.transaction("photos").objectStore("photos").count();
          request.onsuccess = () => resolve(request.result);
        };
      }),
  );
  assert.equal(count, 0);
  assert.deepEqual(await tiles(), original);
  async function drag(selector: string) {
    const { x, y, width, height } = (await p.locator(selector).boundingBox())!;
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
  const { x, y } = (await p.locator('[data-tile="0"]').boundingBox())!;
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: x + 14, y: y + 14 }],
  });
  await p.waitForSelector(".multiBar");
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.tap('[data-tile="1"]');
  assert.equal(await p.locator(".tiles [aria-pressed=true]").count(), 2);
  const chooser = p.waitForEvent("filechooser");
  await click("Add photos");
  await (await chooser).setFiles([uploadFixture("Forest.jpg"), uploadFixture("Alpine.jpg")]);
  await waitForWorkspace(
    p,
    (list) => list[0]?.library?.filter((t: { id?: string }) => t.id).length === 2,
  );
  assert.deepEqual(await tiles(), original);
  assert.equal(await p.locator(".tiles [aria-pressed=true]").count(), 2);
  await workspace();
  await p.reload();
  await p.waitForSelector("#hex");
  await p.click('[data-tile="0"]', { modifiers: ["Shift"] });
  await p.click('[data-tile="1"]');
  await click("Select photo");
  await p.click('[aria-label="Use Forest.jpg"]');
  await p.waitForSelector("#detailPhoto");
  await click("Done");
  await p.waitForSelector(".multiBar", { state: "detached" });
  const imported = await tiles();
  assert(imported[0].id && imported[0].id === imported[1].id);
  const framing = ({ group, ...crop }: (typeof imported)[number]) => crop;
  assert.deepEqual(imported.slice(2).map(framing), original.slice(2).map(framing));
  assert(imported.slice(2).every((t) => t.group === imported[2].group));
  // A temporary photo-storage outage must not change the persisted assignment.
  await p.addInitScript(() => {
    if (sessionStorage.getItem("outage")) {
      sessionStorage.removeItem("outage");
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (
        storeNames: string | Iterable<string>,
        mode?: IDBTransactionMode,
        options?: IDBTransactionOptions,
      ) {
        const names = typeof storeNames === "string" ? [storeNames] : Array.from(storeNames);
        if (names.length === 1 && names[0] === "photos" && (!mode || mode === "readonly")) {
          throw new DOMException("Offline photo storage", "AbortError");
        }
        return origTx.call(this, storeNames, mode, options);
      };
    }
  });
  await p.evaluate(() => sessionStorage.setItem("outage", "1"));
  for (const missing of [true, false]) {
    await workspace();
    await p.reload();
    await p.waitForSelector("#hex");
    assert.equal(await p.locator('[data-tile="0"] canvas').count(), missing ? 0 : 1);
    if (missing) {
      await p.getByText("Could not load Forest.jpg", { exact: true }).first().waitFor();
      await p.click('[data-tile="2"]', { modifiers: ["Shift"] });
      await click("Select photo");
      await p.click('[aria-label="Use Forest.jpg"]');
      await p.getByText("Could not open Forest.jpg", { exact: true }).waitFor({ timeout: 3000 });
    }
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
  await p.evaluate(async () => {
    const dt = new DataTransfer();
    for (const name of ["Peak.jpg", "Coast.jpg"]) {
      dt.items.add(
        new File([await (await fetch(name)).blob(), "fixture"], name, { type: "image/jpeg" }),
      );
    }
    document
      .querySelector("main")!
      .dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await p.waitForSelector(".multiBar", { state: "detached" });
  const batch = await tiles();
  assert.equal(batch[2].name, "Peak.jpg");
  assert.equal(batch[4].name, "Coast.jpg");
  for (const i of [0, 1, 3, 5]) assert.deepEqual(framing(batch[i]), framing(imported[i]));
  await p.setViewportSize({ width: 320, height: 680 });
  await p.click('[data-tile="4"]', { modifiers: ["Shift"] });
  await p.click('[data-tile="2"]');
  await click("Select all");
  const bar = (await p.locator(".multiBar").boundingBox())!;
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
  const variant = async (n: number) => {
    await p.click('[aria-label="Face options"]');
    await p.selectOption('.faceSheet [aria-label="Flexagon variant"]', String(n));
    await p.click('[title="Close"]');
  };
  await variant(6);
  await p.locator(".row button:first-of-type").nth(5).click();
  await click("Replace");
  await p.click('[aria-label="Use Forest.jpg"]');
  await click("Done");
  await p.waitForSelector("#detailPhoto", { state: "detached" });
  await variant(3);
  await p.locator(".row button:first-of-type").first().click();
  await p.click('[aria-label="Project photos"]');
  await p.click('[aria-label="Preview Alpine.jpg"]');
  await p.waitForFunction(
    () => (document.querySelector<HTMLImageElement>(".photoView img")?.naturalWidth ?? 0) > 0,
  );
  await click("Not placed on any face");
  await click("Delete photo");
  await click("Delete from project");
  assert.deepEqual(await tiles(), batch);
  await p.click('[aria-label="Preview Forest.jpg"]');
  await click("Active · A");
  await click("Inactive · F");
  await click("Delete photo");
  await p.locator(".photoView").getByText("Cancel").click();
  assert.deepEqual(await tiles(), batch);
  await click("Delete photo");
  await click("Delete from project");
  await p.click('[title="Close"]');
  await variant(6);
  assert((await workspace()).faces[5].tiles.every((t) => t.empty));
  const keys = await p.evaluate(
    () =>
      new Promise<IDBValidKey[]>((resolve) => {
        const db = indexedDB.open("fotoflex");
        db.onsuccess = () => {
          const req = db.result.transaction("photos").objectStore("photos").getAllKeys();
          req.onsuccess = () => resolve(req.result);
        };
      }),
  );
  assert(batch[2].id);
  assert(!keys.includes(imported[0].id) && keys.includes(batch[2].id));
  const deleted = await tiles();
  assert(deleted[0].empty && deleted[1].empty);
  assert.deepEqual(deleted.slice(2), batch.slice(2));
  await p.click('[aria-label="Undo"]');
  assert((await tiles()).every((t) => t.id !== imported[0].id));
  await workspace();
  await p.reload();
  await p.waitForSelector("#hex");
  assert(
    (await workspace()).library.every(
      (t) => t.id !== imported[0].id && !(t.id && t.name === "Alpine.jpg"),
    ),
  );
  assert((await tiles()).every((t) => t.id !== imported[0].id));
  const gallery = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true });
  gallery.setDefaultTimeout(5000);
  gallery.on("pageerror", (error) => errors.push(error));
  await gallery.goto(process.argv[2] ?? "http://localhost:4173/");
  const button = (name: string) => gallery.getByRole("button", { name, exact: true });
  await button("Open example").click();
  await gallery.waitForSelector("#hex");
  await savedProjects(gallery);
  await updateWorkspace(gallery, ([project]) => {
    project.faces[1].placements.splice(3, 1);
    return [project];
  });
  await gallery.reload();
  await button("Project photos").click();
  const alpine = button("Preview Alpine.jpg");
  assert.equal(await alpine.getAttribute("aria-description"), "Used on inactive faces");
  assert.equal(
    await button("Preview Desert.jpg").getAttribute("aria-description"),
    "Used on active faces",
  );
  assert.equal(await button("Preview Dolomites.jpg").locator(".usageBadge svg").count(), 2);
  const rect = (await alpine.boundingBox())!;
  const touch = await gallery.context().newCDPSession(gallery);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
  });
  await gallery.getByText("1 selected", { exact: true }).waitFor();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await button("Select Desert.jpg").tap();
  await gallery.getByText("2 selected", { exact: true }).waitFor();
  await button("Delete selected photos").click();
  await gallery.getByText(/clears tiles on faces B, C, D/).waitFor();
  await button("Cancel").click();
  await button("Delete selected photos").click();
  await button("Delete from project").click();
  await gallery.getByText("4 photos", { exact: true }).waitFor();
  await gallery.reload();
  await gallery.waitForSelector("#hex");
  const [remaining] = await savedProjects(gallery);
  assert.equal(remaining.library.length, 4);
  assert(remaining.faces[3].tiles[0].empty && remaining.faces[2].tiles[3].empty);
  assert(!remaining.faces[0].tiles[0].empty);
  await gallery.setInputFiles("#files", [
    uploadFixture("Peak.jpg"),
    uploadFixture("Desert.jpg"),
    uploadFixture("Alpine.jpg"),
  ]);
  await waitForWorkspace(gallery, (list) => list[0]?.library?.length === 7);
  const control = (await savedProjects(gallery))[0].library.find(
    (t) => t.id && t.name === "Peak.jpg",
  )!;
  await button("Project photos").click();
  await button("Select").click();
  await button("Select Desert.jpg").click();
  await button("Select Alpine.jpg").click();
  await button("Delete selected photos").click();
  await button("Delete from project").click();
  await gallery.getByText("5 photos", { exact: true }).waitFor();
  await gallery.waitForFunction(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("fotoflex");
      req.onsuccess = () => resolve(req.result);
    });
    const stores = await Promise.all(
      ["photos", "thumbnails"].map(
        (name) =>
          new Promise<IDBValidKey[]>((resolve) => {
            const req = db.transaction(name).objectStore(name).getAllKeys();
            req.onsuccess = () => resolve(req.result);
          }),
      ),
    );
    db.close();
    return stores.every((keys) => keys.length === 1 && keys[0] === id);
  }, control.id);
  // The guide turns independently of the photo and is remembered across reloads.
  await gallery.locator('dialog [title="Close"]').click();
  await gallery.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const arc = proto.arc;
    proto.arc = function (...args) {
      if (this.canvas.id === "detailPhoto") this.canvas.dataset.corner = String(args[1]);
      return arc.apply(this, args);
    };
    const draw = proto.drawImage;
    proto.drawImage = new Proxy(draw, {
      apply(fn, ctx, args) {
        if (ctx.canvas.id === "detailPhoto")
          ctx.canvas.dataset.transform = ctx.getTransform().toFloat32Array().toString();
        return Reflect.apply(fn, ctx, args);
      },
    });
  });
  await gallery.reload();
  await gallery.locator(".row button:first-of-type").nth(1).click();
  await button("Edit photo").click();
  const detail = gallery.locator("#detailPhoto");
  const matrix = await detail.getAttribute("data-transform");
  assert(matrix && Number(await detail.getAttribute("data-corner")) > 0);
  await button("Center up").tap();
  assert(Number(await detail.getAttribute("data-corner")) < 0);
  assert.equal(await detail.getAttribute("data-transform"), matrix);
  await button("Done").click();
  await gallery.waitForSelector("#detailPhoto", { state: "detached" });
  await savedProjects(gallery);
  await gallery.reload();
  await button("Edit photo").click();
  assert.equal(await button("Center up").getAttribute("aria-pressed"), "true");
  assert.equal(await detail.getAttribute("data-transform"), matrix);
  await button("Cancel").click();
  await gallery.locator(".row button:first-of-type").nth(3).click();
  await gallery.click('[data-tile="0"]');
  await gallery.locator(".cropGroup summary").filter({ hasText: "Face B" }).click();
  await button("Copy face B triangle 1").click();
  assert.equal(await detail.getAttribute("data-transform"), matrix);
  await button("Done").click();
  await gallery.waitForSelector("#detailPhoto", { state: "detached" });
  const [copied] = await savedProjects(gallery);
  const source = copied.faces[1].tiles[0],
    dest = copied.faces[3].tiles[0];
  assert(!source.empty && !dest.empty);
  assert.equal(dest.r, source.r);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
