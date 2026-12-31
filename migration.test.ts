import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { uploadFixture, savedProjects } from "./test-workspace.ts";
const browser = await chromium.launch();
const url = process.argv[2] ?? "http://localhost:4173/";
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 740 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  const [legacy] = JSON.parse(readFileSync("fixtures/workspace-v1.json", "utf8"));
  const other = { ...legacy, id: "other", name: "Second trip" };
  const initial = [legacy, other];
  await page.addInitScript(
    (data) => (localStorage["fotoflex.workspace"] ??= JSON.stringify(data)),
    initial,
  );
  await page.goto(url);
  const raw = () =>
    page.evaluate(() =>
      navigator.locks.request("fotoflex.workspace", () =>
        JSON.parse(localStorage["fotoflex.workspace"]),
      ),
    );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByText("Migrates on open").first().waitFor();
  assert.deepEqual(await raw(), initial);
  await page.locator(".projectChoice").first().click();
  await page.waitForSelector("#hex");
  const [project, unopened] = await raw();
  assert.deepEqual(unopened, other);
  assert.equal(project.schemaVersion, 2);
  assert.deepEqual(
    project.faces.map((f: { placements: unknown[] }) => f.placements.length),
    [1, 6, 3, 3],
  );
  await button("Move").tap();
  await button("Clockwise").tap();
  assert.equal((await raw())[0].faces[0].placements[0].transform.rotation, 60);
  await button("Done").tap();
  await button("Undo").tap();
  assert.deepEqual((await raw())[0], project);
  await page.click(".project");
  await page.locator(".projectChoice").filter({ hasText: "Migrates on open" }).click();
  await page.waitForSelector("#hex");
  assert((await raw()).every((p: { schemaVersion: number }) => p.schemaVersion === 2));
  const file = uploadFixture("Peak.jpg");
  await page.setInputFiles("#files", [file, { ...file, name: "copy.jpg" }]);
  await page.waitForFunction(
    () => JSON.parse(localStorage["fotoflex.workspace"])[0].library.length === 7,
  );
  await page.setInputFiles("#files", { ...file, name: "again.jpg" });
  await page.getByText("Already in this project").waitFor();
  await button("Replace").click();
  await page.setInputFiles(".localPhoto input", file);
  await page.waitForSelector("#detailPhoto");
  await button("Cancel").click();
  await page.click('[title="Close"]');
  const [after] = await raw();
  assert.equal(after.library.length, 7);
  assert.match(after.library[0].hash, /^[a-f0-9]{64}$/);
  await page.evaluate(async () => {
    const [project] = JSON.parse(localStorage["fotoflex.workspace"]);
    const original = project.library[0];
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("fotoflex");
      r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction("photos", "readwrite"),
      store = tx.objectStore("photos");
    const r = store.get(original.id);
    r.onsuccess = () => store.put(r.result, "duplicate");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const copy = { name: "duplicate.jpg", id: "duplicate" };
    project.library.push(copy);
    project.faces[3].placements[0].photo = copy;
    localStorage["fotoflex.workspace"] = JSON.stringify([project]);
  });
  await page.reload();
  await page.waitForSelector("#hex");
  const [dedup] = await raw();
  assert.equal(dedup.library.length, 7);
  assert.equal(dedup.faces[3].placements[0].photo.id, after.library[0].id);
  assert.deepEqual(dedup.faces[3].placements[0].transform, after.faces[3].placements[0].transform);
  assert.equal(
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open("fotoflex");
        req.onsuccess = () => resolve(req.result);
      });
      const req = db.transaction("photos").objectStore("photos").count();
      return new Promise<number>((resolve) => {
        req.onsuccess = () => resolve(req.result);
      });
    }),
    1,
  );
  await page.evaluate(async () => {
    const [p] = JSON.parse(localStorage["fotoflex.workspace"]);
    p.library.unshift({ ...p.library[0], id: "missing" });
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("fotoflex");
      r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").put(new Blob(["unreadable"]), "missing");
    await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
    localStorage["fotoflex.workspace"] = JSON.stringify([p]);
  });
  await page.reload();
  await page.waitForSelector("#hex");
  assert.deepEqual((await raw())[0].library, dedup.library);
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("fotoflex");
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").delete(id);
    await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
  }, after.library[0].id);
  await page.reload();
  await page.waitForSelector("#hex");
  await button("Move").tap();
  await button("Clockwise").tap();
  await button("Done").tap();
  await page.setInputFiles("#files", file);
  await page.getByText("Restored missing photos").waitFor();
  await button("Undo").tap();
  assert.deepEqual((await raw())[0], dedup);
  await page.reload();
  await page.waitForSelector("#hex");
  assert.equal(await page.getByText(/Could not load Peak/).count(), 0);
  const manifest = readFileSync("fixtures/backup-v1.json");
  const files: Record<string, Uint8Array> = {
    "project.json": manifest,
    "project.sha256": strToU8(createHash("sha256").update(manifest).digest("hex")),
    "preview.png": readFileSync("fixtures/preview-v1.png"),
  };
  JSON.parse(manifest.toString()).library.forEach(
    ({ name }: { name: string }, i: number) =>
      (files["photos/" + i] = readFileSync("public/" + name)),
  );
  await page.click(".project");
  await button("Open project").click();
  await page.locator('input[accept=".fotoflex"]').setInputFiles({
    name: "old.fotoflex",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync(files, { level: 0 })),
  });
  await page.waitForFunction(() => JSON.parse(localStorage["fotoflex.workspace"]).length === 2);
  const [restored] = await savedProjects(page);
  assert.equal(restored.faces.length, 4);
  assert.equal(restored.library.length, 6);
  assert.equal((await raw())[0].schemaVersion, 2);
  for (const [j, face] of restored.faces.entries())
    for (const [i, t] of face.tiles.entries()) {
      assert(!t.empty);
      const v1 = legacy.faces[j].tiles[i];
      assert.equal(t.name, v1.name);
      assert(Math.hypot(t.x - v1.x, t.y - v1.y, t.r - v1.r, t.zoom - v1.zoom) < 1e-8);
    }
  const duplicate = JSON.parse(manifest.toString());
  duplicate.library.push({ ...duplicate.library[0], name: "renamed.jpg" });
  duplicate.faces[1].tiles[0].photo = 6;
  duplicate.faces[1].tiles[0].r = 120000;
  files["photos/6"] = files["photos/0"];
  files["project.json"] = strToU8(JSON.stringify(duplicate));
  files["project.sha256"] = strToU8(
    createHash("sha256").update(files["project.json"]).digest("hex"),
  );
  await page.click(".project");
  await button("Open project").click();
  await page.locator('input[accept=".fotoflex"]').setInputFiles({
    name: "duplicates.fotoflex",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync(files, { level: 0 })),
  });
  await page.waitForFunction(() => JSON.parse(localStorage["fotoflex.workspace"]).length === 3);
  await page.reload();
  await page.waitForSelector("#hex");
  const [collapsed] = await savedProjects(page);
  assert.equal(collapsed.library.length, 6);
  assert.equal(collapsed.faces[1].tiles[0].id, collapsed.faces[0].tiles[0].id);
  assert.equal(collapsed.faces[1].tiles[1].name, legacy.faces[1].tiles[1].name);
  await page.evaluate(() => {
    const [p] = JSON.parse(localStorage["fotoflex.workspace"]);
    const placements = p.faces[0].placements;
    placements[0].triangles = [0, 2];
    placements.push({ ...placements[0], triangles: [1, 3, 4, 5] });
    localStorage["fotoflex.workspace"] = JSON.stringify([p]);
  });
  await page.reload();
  await button("Move").tap();
  const arrow = button("Clockwise");
  assert.equal(await arrow.getAttribute("aria-disabled"), "true");
  assert(await arrow.locator("svg").isVisible());
  await arrow.tap({ force: true });
  await page.getByText("No other space is available for this tile group.").waitFor();
  assert.equal((await raw())[0].faces[0].selected, 0);
} finally {
  await browser.close();
}
