import { chromium } from "playwright";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  seedSixFaces,
  savedProjects,
  updateWorkspace,
  waitForWorkspace,
} from "./test-workspace.ts";

const url = process.argv[2] ?? "http://localhost:4173/";
const tmp = mkdtempSync(join(tmpdir(), "fotoflex-heic-"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  page.setDefaultTimeout(15000);
  await seedSixFaces(page);
  await page.goto(url);

  const project = async () => (await savedProjects(page))[0];
  const library = async () => (await project()).library;
  const readStoredPhoto = (target: typeof page, id: string) =>
    target.evaluate(async (photoId) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const blob = await new Promise<Blob | undefined>((resolve, reject) => {
        const req = db.transaction("photos").objectStore("photos").get(photoId);
        req.onsuccess = () => resolve(req.result as Blob | undefined);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (!blob) return null;
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const left = Array.from(ctx.getImageData(8, 24, 1, 1).data);
      const right = Array.from(ctx.getImageData(56, 24, 1, 1).data);
      return { type: blob.type, width: canvas.width, height: canvas.height, left, right };
    }, id);

  // 1. Worker path: upload opaque and transparent HEIC files via the library file input.
  await page
    .locator("input#files")
    .setInputFiles(["fixtures/sample-opaque.heic", "fixtures/sample-alpha.heic"]);
  await page.getByText("2 photos added to project").waitFor();

  await waitForWorkspace(page, (p) => p[0]?.library.length === 8);
  const afterUpload = await library();
  assert.equal(afterUpload.length, 8);
  const opaqueRef = afterUpload.find((item) => item.name === "sample-opaque.heic");
  const alphaRef = afterUpload.find((item) => item.name === "sample-alpha.heic");
  assert.ok(opaqueRef?.id, "opaque HEIC should be stored in project library");
  assert.ok(alphaRef?.id, "transparent HEIC should be stored in project library");

  const opaqueStored = await readStoredPhoto(page, opaqueRef.id);
  assert.ok(opaqueStored);
  assert.equal(opaqueStored.type, "image/jpeg");
  assert.equal(opaqueStored.width, 64);
  assert.equal(opaqueStored.height, 48);
  assert.ok(opaqueStored.left[0] > 170 && opaqueStored.left[2] < 90, `left=${opaqueStored.left}`);
  assert.ok(
    opaqueStored.right[2] > 170 && opaqueStored.right[0] < 90,
    `right=${opaqueStored.right}`,
  );

  const alphaStored = await readStoredPhoto(page, alphaRef.id);
  assert.ok(alphaStored);
  assert.equal(alphaStored.type, "image/png");
  assert.equal(alphaStored.width, 64);
  assert.equal(alphaStored.height, 48);
  assert.ok(alphaStored.left[1] > 150 && alphaStored.left[3] === 255, `left=${alphaStored.left}`);
  assert.equal(alphaStored.right[3], 0, `right=${alphaStored.right}`);

  // 2. Re-uploading the same HEIC deduplicates without duplicating library entries.
  await page.locator("input#files").setInputFiles(["fixtures/sample-opaque.heic"]);
  await page.getByText("Already in this project").waitFor();
  assert.equal((await library()).length, 8);

  // 3. Linked folder after reload: identical HEIC still shows as Added (via durable sourceHash) with decoded thumbnail.
  await page.reload();
  await page.waitForSelector("#hex");
  const folder = join(tmp, "PhonePhotos");
  mkdirSync(folder, { recursive: true });
  copyFileSync("fixtures/sample-opaque.heic", join(folder, "already-imported.heic"));
  await page.getByRole("button", { name: "Project photos", exact: true }).click();
  await page.getByRole("tab", { name: "Linked folders" }).click();
  await page.getByRole("button", { name: "Link folder", exact: true }).click();
  await page.locator(".folderChoice input[webkitdirectory]").setInputFiles(folder);
  const addedBtn = page.getByRole("button", { name: "Added already-imported.heic" });
  await addedBtn.waitFor();
  const linkedThumb = addedBtn.locator("img");
  await linkedThumb.waitFor();
  const thumbWidth = await linkedThumb.evaluate((img: HTMLImageElement) => img.naturalWidth);
  assert.ok(thumbWidth > 0, `expected decoded HEIC thumbnail, got naturalWidth=${thumbWidth}`);

  // 4. Backup portability: even a pre-existing raw HEIC stored in IndexedDB is normalized on export.
  const rawOpaqueBytes = readFileSync("fixtures/sample-opaque.heic");
  const rawOpaqueHash = createHash("sha256").update(rawOpaqueBytes).digest("hex");
  await page.evaluate(
    async ({ photoId, bytes }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("photos", "readwrite");
        tx.objectStore("photos").put(
          new Blob([new Uint8Array(bytes)], { type: "image/heic" }),
          photoId,
        );
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { photoId: opaqueRef.id, bytes: Array.from(rawOpaqueBytes) },
  );

  await page.locator('dialog [title="Close"]').click();
  await page.click(".project");
  await page.getByRole("button", { name: "Save a copy", exact: true }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Device", exact: true }).click();
  const download = await downloadPromise;
  const backupPath = join(tmp, "heic-backup.fotoflex");
  await download.saveAs(backupPath);

  const freshContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const fresh = await freshContext.newPage();
  fresh.on("pageerror", (error) => errors.push(error));
  fresh.setDefaultTimeout(15000);
  await fresh.goto(url);
  await fresh.getByRole("button", { name: "Open project", exact: true }).click();
  await fresh.locator('input[accept=".fotoflex"]').setInputFiles(backupPath);
  await fresh.waitForSelector("#hex");

  const restoredProjects = await savedProjects(fresh);
  assert.equal(restoredProjects.length, 1);
  const restoredOpaque = restoredProjects[0].library.find(
    (item) => item.name === "sample-opaque.heic",
  );
  const restoredAlpha = restoredProjects[0].library.find(
    (item) => item.name === "sample-alpha.heic",
  );
  assert.ok(restoredOpaque?.id && restoredAlpha?.id);
  assert.equal((await readStoredPhoto(fresh, restoredOpaque.id))?.type, "image/jpeg");
  assert.equal((await readStoredPhoto(fresh, restoredAlpha.id))?.type, "image/png");

  // 5. Re-uploading an original HEIC repairs a missing photo saved with its raw HEIC hash.
  await updateWorkspace(fresh, (projects) => {
    projects[0].library.find((item: { id?: string }) => item.id === restoredOpaque.id).hash =
      rawOpaqueHash;
    return projects;
  });
  await fresh.evaluate(async (photoId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("fotoflex");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["photos", "thumbnails"], "readwrite");
      tx.objectStore("photos").delete(photoId);
      tx.objectStore("thumbnails").delete(photoId);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, restoredOpaque.id);
  await fresh.reload();
  await fresh.waitForSelector("#hex");
  await fresh.locator("input#files").setInputFiles(["fixtures/sample-opaque.heic"]);
  await fresh.getByText("Restored missing photos").waitFor();
  const repairedInfo = await fresh.evaluate(async (photoId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("fotoflex");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const req = db.transaction("photos").objectStore("photos").get(photoId);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const digest = blob
      ? Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("")
      : null;
    return { type: blob?.type, digest };
  }, restoredOpaque.id);
  const [repaired] = await waitForWorkspace(fresh, (p) =>
    p[0]?.library.some(
      (item: { id: string; hash: string }) =>
        item.id === restoredOpaque.id && item.hash === repairedInfo.digest,
    ),
  );
  const saved = repaired.library.find((item: { id: string }) => item.id === restoredOpaque.id);
  assert.equal(repairedInfo.type, "image/jpeg");
  assert.equal(saved.hash, repairedInfo.digest);
  assert.equal(saved.sourceHash, rawOpaqueHash);
  await freshContext.close();

  // 6. Native fast path: stub createImageBitmap for HEIC to verify JPEG (opaque) / PNG (alpha).
  const nativeContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const nativePage = await nativeContext.newPage();
  nativePage.on("pageerror", (error) => errors.push(error));
  nativePage.setDefaultTimeout(15000);
  await seedSixFaces(nativePage);
  await nativePage.addInitScript(() => {
    const orig = window.createImageBitmap.bind(window);
    window.createImageBitmap = (async (source: ImageBitmapSource, ...rest: unknown[]) => {
      if (source instanceof Blob && source.size === 1015) {
        const c = document.createElement("canvas");
        c.width = 64;
        c.height = 48;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "rgb(40, 200, 80)";
        ctx.fillRect(0, 0, 32, 48);
        return orig(c);
      }
      if (source instanceof Blob && source.size === 525) {
        const c = document.createElement("canvas");
        c.width = 64;
        c.height = 48;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "rgb(220, 40, 40)";
        ctx.fillRect(0, 0, 32, 48);
        ctx.fillStyle = "rgb(40, 80, 220)";
        ctx.fillRect(32, 0, 32, 48);
        return orig(c);
      }
      return orig(source, ...(rest as []));
    }) as typeof window.createImageBitmap;
  });
  await nativePage.goto(url);
  await nativePage
    .locator("input#files")
    .setInputFiles(["fixtures/sample-opaque.heic", "fixtures/sample-alpha.heic"]);
  await nativePage.getByText("2 photos added to project").waitFor();
  const nativeLibrary = (await savedProjects(nativePage))[0].library;
  const nativeOpaque = nativeLibrary.find((item) => item.name === "sample-opaque.heic");
  const nativeAlpha = nativeLibrary.find((item) => item.name === "sample-alpha.heic");
  assert.ok(nativeOpaque?.id && nativeAlpha?.id);
  const nativeOpaqueStored = await readStoredPhoto(nativePage, nativeOpaque.id);
  const nativeAlphaStored = await readStoredPhoto(nativePage, nativeAlpha.id);
  assert.equal(nativeOpaqueStored?.type, "image/jpeg");
  assert.equal(nativeAlphaStored?.type, "image/png");
  assert.equal(nativeAlphaStored?.right[3], 0);
  await nativeContext.close();

  assert.deepEqual(errors, []);
  console.log("heic.test.ts passed");
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
