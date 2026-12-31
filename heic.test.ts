import { chromium } from "playwright";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { seedSixFaces, savedProjects } from "./test-workspace.ts";

const tmp = mkdtempSync(join(tmpdir(), "fotoflex-heic-"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  page.setDefaultTimeout(15000);
  await seedSixFaces(page);
  await page.goto(process.argv[2] ?? "http://localhost:4173/");

  const project = async () => (await savedProjects(page))[0];
  const library = async () => (await project()).library;
  const readStoredPhoto = (id: string) =>
    page.evaluate(async (photoId) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("fotoflex", 2);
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

  // 1. Upload opaque and transparent HEIC files directly via the library file input.
  await page
    .locator("input#files")
    .setInputFiles(["fixtures/sample-opaque.heic", "fixtures/sample-alpha.heic"]);
  await page.getByText("2 photos added to project").waitFor();

  const afterUpload = await library();
  assert.equal(afterUpload.length, 8);
  const opaqueRef = afterUpload.find((item) => item.name === "sample-opaque.heic");
  const alphaRef = afterUpload.find((item) => item.name === "sample-alpha.heic");
  assert.ok(opaqueRef?.id, "opaque HEIC should be stored in project library");
  assert.ok(alphaRef?.id, "transparent HEIC should be stored in project library");

  const opaqueStored = await readStoredPhoto(opaqueRef.id);
  assert.ok(opaqueStored);
  assert.equal(opaqueStored.type, "image/jpeg");
  assert.equal(opaqueStored.width, 64);
  assert.equal(opaqueStored.height, 48);
  // Left half is red, right half is blue.
  assert.ok(opaqueStored.left[0] > 170 && opaqueStored.left[2] < 90, `left=${opaqueStored.left}`);
  assert.ok(opaqueStored.right[2] > 170 && opaqueStored.right[0] < 90, `right=${opaqueStored.right}`);

  const alphaStored = await readStoredPhoto(alphaRef.id);
  assert.ok(alphaStored);
  assert.equal(alphaStored.type, "image/png");
  assert.equal(alphaStored.width, 64);
  assert.equal(alphaStored.height, 48);
  // Left half is opaque green, right half is transparent.
  assert.ok(alphaStored.left[1] > 150 && alphaStored.left[3] === 255, `left=${alphaStored.left}`);
  assert.equal(alphaStored.right[3], 0, `right=${alphaStored.right}`);

  // 2. Re-uploading the same HEIC deduplicates via converted hash.
  await page.locator("input#files").setInputFiles(["fixtures/sample-opaque.heic"]);
  await page.getByText("Already in this project").waitFor();
  assert.equal((await library()).length, 8);

  // 3. Linking a device folder with HEIC renders real thumbnails before import.
  const folder = join(tmp, "PhonePhotos");
  mkdirSync(folder, { recursive: true });
  copyFileSync("fixtures/sample-opaque.heic", join(folder, "linked.heic"));
  await page.getByRole("button", { name: "Project photos", exact: true }).click();
  await page.getByRole("tab", { name: "Linked folders" }).click();
  await page.getByRole("button", { name: "Link folder", exact: true }).click();
  await page.locator(".folderChoice input[webkitdirectory]").setInputFiles(folder);
  const linkedThumb = page.getByRole("button", { name: "Select linked.heic" }).locator("img");
  await linkedThumb.waitFor();
  const thumbWidth = await linkedThumb.evaluate((img: HTMLImageElement) => img.naturalWidth);
  assert.ok(thumbWidth > 0, `expected decoded HEIC thumbnail, got naturalWidth=${thumbWidth}`);

  // 4. Converted HEIC photos round-trip cleanly in .fotoflex backups.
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
  await fresh.goto(process.argv[2] ?? "http://localhost:4173/");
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
  const readFreshType = (id: string) =>
    fresh.evaluate(async (photoId) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("fotoflex", 2);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const blob = await new Promise<Blob | undefined>((resolve, reject) => {
        const req = db.transaction("photos").objectStore("photos").get(photoId);
        req.onsuccess = () => resolve(req.result as Blob | undefined);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return blob?.type;
    }, id);
  assert.equal(await readFreshType(restoredOpaque.id), "image/jpeg");
  assert.equal(await readFreshType(restoredAlpha.id), "image/png");
  await freshContext.close();

  assert.deepEqual(errors, []);
  console.log("heic.test.ts passed");
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
