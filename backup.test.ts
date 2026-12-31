import type { Page } from "playwright";
import type { SavedProject } from "./src/domain.ts";
import {
  savedProjects as projects,
  updateWorkspace,
  uploadFixture,
  waitForWorkspace,
} from "./test-workspace.ts";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function open(page: Page, buffer: Buffer) {
  await page
    .locator('input[accept=".fotoflex"]')
    .setInputFiles({ name: "trip.fotoflex", mimeType: "application/zip", buffer });
}
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(url);
  await button(page, "Open example").click();
  await page.locator("#files").setInputFiles(uploadFixture("Coast.jpg"));
  await waitForWorkspace(page, (list) => list[0]?.library?.length === 7);
  await page
    .locator('[data-tile="0"]')
    .first()
    .evaluate(async (el) => {
      const dt = new DataTransfer();
      dt.items.add(
        new File([await (await fetch("Peak.jpg")).arrayBuffer(), "fixture"], "extensionless"),
      );
      el.dispatchEvent(
        new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
    });
  await waitForWorkspace(page, (list) => list[0]?.library?.length === 8);
  await page.getByRole("link", { name: "Print", exact: true }).click();
  await page.getByText("Custom", { exact: true }).click();
  await page.locator("#layout-diameter").fill("-2");
  await page.click(".project");
  await button(page, "Save a copy").click();
  await button(page, "Device").click();
  await page.getByText(/valid print diameter/).waitFor();
  await page.locator('dialog [title="Close"]').click();
  await page.getByRole("link", { name: "Design", exact: true }).click();
  await updateWorkspace(page, ([project]) => {
    project.index = 1;
    project.diameter = 81.5;
    project.printStyle = "folding";
    project.format = 3;
    Object.assign(project.faces[1].placements[1].transform, {
      x: 4.5,
      y: -3,
      rotation: -22.5,
      mirrored: true,
      scale: 1.33,
    });
    return [project];
  });
  await page.reload();
  await page.waitForSelector("#hex");
  const [before] = await projects(page);
  await page.click(".project");
  await button(page, "Save a copy").click();
  await page.route("**/Coast.jpg", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html>Missing</html>" }),
  );
  await button(page, "Device").click();
  await page.getByText(/Missing original for Coast/).waitFor();
  await page.unroute("**/Coast.jpg");
  const download = page.waitForEvent("download");
  await button(page, "Device").click();
  const bytes = readFileSync(await (await download).path());
  const files = unzipSync(bytes);
  assert.equal(Object.keys(files).filter((name) => name.startsWith("photos/")).length, 8);
  assert(files["preview.png"].length > 100);
  const freshContext = await browser.newContext({ viewport: { width: 320, height: 640 } });
  const fresh = await freshContext.newPage();
  fresh.setDefaultTimeout(6000);
  await fresh.goto(url);
  await button(fresh, "Open project").click();
  await open(fresh, Buffer.from("not a zip"));
  await fresh.getByRole("alert").waitFor();
  assert.deepEqual(await projects(fresh), []);
  // Test blocked v1 -> v3 upgrade in a separate fresh context where an older tab holds v1 open.
  const blockedContext = await browser.newContext({ viewport: { width: 320, height: 640 } });
  const blocker = await blockedContext.newPage();
  await blocker.route("**/*", (route) => {
    if (route.request().url() === url) {
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><body>old tab</body>",
      });
    }
    return route.continue();
  });
  await blocker.goto(url);
  await blocker.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("fotoflex", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("photos");
        req.onsuccess = () => {
          window.hold = req.result;
          resolve();
        };
        req.onerror = () => reject(req.error);
      }),
  );
  const blockedPage = await blockedContext.newPage();
  blockedPage.setDefaultTimeout(6000);
  const loading = blockedPage.goto(url);
  await blockedPage.getByText(/Close other fotoflex tabs/).waitFor();
  await blocker.close();
  await loading;
  await button(blockedPage, "Open project").waitFor();
  await blockedContext.close();

  await open(fresh, bytes);
  await fresh.waitForSelector("#hex");
  await waitForWorkspace(fresh, (list) => list.length === 1);
  const [after] = await projects(fresh);
  assert.notEqual(after.id, before.id);
  for (const key of ["name", "n", "format", "diameter", "printStyle", "index"] as const)
    assert.equal(after[key], before[key]);
  assert.equal(after.library.length, 8);
  assert(after.library.every((t) => t.id && !before.library.some((old) => old.id === t.id)));
  assert.equal(after.faces.length, 4);
  assert.equal(JSON.parse(strFromU8(files["project.json"])).schemaVersion, 2);
  const normalize = (project: SavedProject) =>
    project.faces.map((face) =>
      face.tiles.map(({ id, group, ...rest }) => ({
        ...rest,
        group: face.tiles.findIndex((t) => t.group === group),
      })),
    );
  assert.deepEqual(normalize(after), normalize(before));
  await fresh.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await fresh.context().setOffline(true);
  await fresh.reload();
  await fresh.waitForSelector("#hex");
  await button(fresh, "Project photos").click();
  await fresh.waitForFunction(() => document.querySelectorAll(".projectGrid img").length === 8);
  await fresh.locator('dialog [title="Close"]').click();
  await fresh.click(".project");
  await button(fresh, "Save a copy").click();
  const second = fresh.waitForEvent("download");
  await button(fresh, "Device").click();
  const offline = unzipSync(readFileSync(await (await second).path()));
  for (let i = 0; i < 8; i++) assert.deepEqual(offline["photos/" + i], files["photos/" + i]);
  await button(fresh, "Open project").click();
  const corrupt = { ...files };
  delete corrupt["photos/0"];
  await open(fresh, Buffer.from(zipSync(corrupt, { level: 0 })));
  await fresh.getByRole("alert").waitFor();
  assert.deepEqual(await projects(fresh), [after]);
  const invalid = JSON.parse(strFromU8(files["project.json"]));
  for (const field of ["photo", "scale", "duplicate wedge", "oversized faces"]) {
    const bad = structuredClone(invalid);
    const placement = bad.faces[0].placements[0];
    if (field === "photo") placement.photo = -1;
    else if (field === "scale") placement.transform.scale = 1e307;
    else if (field === "duplicate wedge") placement.triangles = [0, 0];
    else bad.faces = Array(1001).fill({ selected: 0, placements: [] });
    const json = strToU8(JSON.stringify(bad));
    const tampered = {
      ...files,
      "project.json": json,
      "project.sha256": strToU8(createHash("sha256").update(json).digest("hex")),
    };
    await open(fresh, Buffer.from(zipSync(tampered, { level: 0 })));
    await fresh.getByRole("alert").waitFor();
    assert.deepEqual(await projects(fresh), [after]);
  }
  await fresh.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "workspace") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await open(fresh, bytes);
  await fresh.getByText(/Browser storage is full/).waitFor();
  assert.deepEqual(await projects(fresh), [after]);
  const keys = await fresh.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("fotoflex");
      req.onsuccess = () => resolve(req.result);
    });
    const keys = await Promise.all(
      ["photos", "thumbnails"].map(
        (name) =>
          new Promise((resolve) => {
            const req = db.transaction(name).objectStore(name).getAllKeys();
            req.onsuccess = () => resolve(req.result);
          }),
      ),
    );
    db.close();
    return keys;
  });
  for (const store of keys) assert.deepEqual(store, after.library.map((t) => t.id).sort());
  await open(fresh, bytes);
  await waitForWorkspace(fresh, (list) => list.length === 2);
  assert.deepEqual((await projects(fresh))[1], after);
} finally {
  await browser.close();
}
