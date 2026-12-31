declare global {
  interface Window {
    __resetCounters: () => void;
    __counters: {
      idbGets: { photos: number; thumbnails: number };
      createdUrls: string[];
      revokedUrls: string[];
      hexDraws: number;
      detailDraws: number;
      thumbImageDraws: number;
      detailMaxSourceWidth: number;
    };
  }
}
import type { Browser } from "playwright";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] ?? "http://localhost:4173/";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fotoflex-thumb-test-"));
const folderDir = path.join(tempDir, "folder");
fs.mkdirSync(folderDir, { recursive: true });

async function generateJpegs(
  browser: Browser,
  dir: string,
  prefix: string,
  count: number,
  width: number,
  height: number,
) {
  const page = await browser.newPage();
  const files = [];
  for (let i = 0; i < count; i++) {
    const b64 = await page.evaluate(
      async ({ w, h, seed }) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, `hsl(${(seed * 53) % 360}, 70%, 45%)`);
        grad.addColorStop(1, `hsl(${(seed * 53 + 140) % 360}, 65%, 30%)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#fff";
        ctx.fillRect(100 + seed * 40, 100, 400, 400);
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.9));
        const bytes = new Uint8Array(await blob!.arrayBuffer());
        let bin = "";
        for (let j = 0; j < bytes.length; j += 0x8000) {
          bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
        }
        return btoa(bin);
      },
      { w: width, h: height, seed: i },
    );
    const filePath = path.join(dir, `${prefix}-${i + 1}.jpg`);
    fs.writeFileSync(filePath, Buffer.from(b64, "base64"));
    files.push(filePath);
  }
  await page.close();
  return files;
}

const browser = await chromium.launch();
try {
  const uploadFiles = await generateJpegs(browser, tempDir, "large", 4, 3200, 2400);
  await generateJpegs(browser, folderDir, "priv", 2, 3200, 2400);

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.addInitScript(() => {
    window.__counters = {
      idbGets: { photos: 0, thumbnails: 0 },
      createdUrls: [],
      revokedUrls: [],
      hexDraws: 0,
      detailDraws: 0,
      thumbImageDraws: 0,
      detailMaxSourceWidth: 0,
    };
    window.__resetCounters = () => {
      window.__counters.idbGets = { photos: 0, thumbnails: 0 };
      window.__counters.createdUrls = [];
      window.__counters.revokedUrls = [];
      window.__counters.hexDraws = 0;
      window.__counters.detailDraws = 0;
      window.__counters.thumbImageDraws = 0;
      window.__counters.detailMaxSourceWidth = 0;
    };
    const origGet = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...args) {
      if (this.name === "photos") window.__counters.idbGets.photos++;
      if (this.name === "thumbnails") window.__counters.idbGets.thumbnails++;
      return origGet.apply(this, args);
    };
    const origCreate = URL.createObjectURL;
    URL.createObjectURL = function (...args) {
      const u = origCreate.apply(this, args);
      window.__counters.createdUrls.push(u);
      return u;
    };
    const origRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = function (u) {
      window.__counters.revokedUrls.push(u);
      return origRevoke.call(this, u);
    };
    const origDraw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      img: CanvasImageSource,
      ...args: number[]
    ) {
      if (this.canvas.id === "hex") window.__counters.hexDraws++;
      if (this.canvas.id === "detailPhoto") {
        window.__counters.detailDraws++;
        const w =
          img instanceof HTMLImageElement
            ? img.naturalWidth
            : "width" in img
              ? Number(img.width)
              : 0;
        if (w > window.__counters.detailMaxSourceWidth) window.__counters.detailMaxSourceWidth = w;
      }
      if (
        this.canvas.width === 144 &&
        this.canvas.height === 144 &&
        (img instanceof HTMLImageElement ||
          ("width" in img && (Number(img.width) > 144 || Number(img.height) > 144)))
      ) {
        window.__counters.thumbImageDraws++;
      }
      return Reflect.apply(origDraw, this, [img, ...args]);
    };
  });

  await page.goto(url);
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForSelector("#hex");

  // 1. Upload 4 large 3200x2400 photos and verify both IDB stores (photos + downsized thumbnails).
  await page.setInputFiles("#files", uploadFiles);
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("fotoflex.workspace") || "[]")[0]?.library?.length === 4,
  );
  await page.evaluate(() => navigator.locks.request("fotoflex.workspace", () => true));

  const idbState = await page.evaluate(
    () =>
      new Promise<{
        photoKeys: IDBValidKey[];
        thumbKeys: IDBValidKey[];
        photoSizes: number[];
        thumbSizes: number[];
      }>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(["photos", "thumbnails"], "readonly");
          const pKeys = tx.objectStore("photos").getAllKeys();
          const tKeys = tx.objectStore("thumbnails").getAllKeys();
          const pVals = tx.objectStore("photos").getAll();
          const tVals = tx.objectStore("thumbnails").getAll();
          tx.oncomplete = () => {
            db.close();
            resolve({
              photoKeys: pKeys.result,
              thumbKeys: tKeys.result,
              photoSizes: pVals.result.map((b: Blob) => b.size),
              thumbSizes: tVals.result.map((b: Blob) => b.size),
            });
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  assert.equal(idbState.photoKeys.length, 4);
  assert.deepEqual([...idbState.thumbKeys].sort(), [...idbState.photoKeys].sort());
  for (let i = 0; i < 4; i++) {
    assert(
      idbState.thumbSizes[i] < idbState.photoSizes[i],
      `Expected thumbnail (${idbState.thumbSizes[i]}) smaller than original (${idbState.photoSizes[i]})`,
    );
  }

  // 2. Reload for cold start; verify desktop library uses downsized 320x240 thumbnails from IDB "thumbnails".
  await page.reload();
  await page.waitForSelector("#hex");
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".libraryGrid img")];
    return imgs.length === 4 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  });
  const coldMetrics = await page.evaluate(() => ({
    sizes: [...document.querySelectorAll<HTMLImageElement>(".libraryGrid img")].map(
      (i) => `${i.naturalWidth}x${i.naturalHeight}`,
    ),
    idbGets: { ...window.__counters.idbGets },
    urls: window.__counters.createdUrls.length,
  }));
  assert.deepEqual(coldMetrics.sizes, ["320x240", "320x240", "320x240", "320x240"]);
  assert.equal(coldMetrics.idbGets.photos, 0, "Cold library thumbnails must not read full photos");
  assert.equal(coldMetrics.idbGets.thumbnails, 4);
  assert.equal(coldMetrics.urls, 4);

  // 3. Open Project photos modal -> warm cache hit (0 IDB reads, 0 new URLs, 320x240).
  await page.evaluate(() => window.__resetCounters());
  await page.click('[aria-label="Project photos"]');
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".projectGrid img")];
    return imgs.length === 4 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  });
  const modalWarm = await page.evaluate(() => ({
    sizes: [...document.querySelectorAll<HTMLImageElement>(".projectGrid img")].map(
      (i) => `${i.naturalWidth}x${i.naturalHeight}`,
    ),
    idbGets: { ...window.__counters.idbGets },
    urls: window.__counters.createdUrls.length,
  }));
  assert.deepEqual(modalWarm.sizes, ["320x240", "320x240", "320x240", "320x240"]);
  assert.equal(modalWarm.idbGets.photos, 0);
  assert.equal(modalWarm.idbGets.thumbnails, 0);
  assert.equal(modalWarm.urls, 0);

  await page.context().setOffline(true);
  // 4. Open detail view -> upgrades cleanly to full 3200x2400 original.
  await page.evaluate(() => window.__resetCounters());
  await page.locator(".projectGrid button").first().click();
  await page.waitForFunction(() => {
    const img = document.querySelector<HTMLImageElement>(".photoView img");
    return img && img.complete && img.naturalWidth === 3200 && img.naturalHeight === 2400;
  });
  const detailMetrics = await page.evaluate(() => ({
    idbGets: { ...window.__counters.idbGets },
  }));
  assert.equal(detailMetrics.idbGets.photos, 1);
  await page.context().setOffline(false);

  // 5. Return to grid ("All photos") -> 0 IDB reads, 0 new object URLs.
  await page.evaluate(() => window.__resetCounters());
  await page.getByRole("button", { name: "All photos" }).click();
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".projectGrid img")];
    return imgs.length === 4 && imgs.every((i) => i.complete && i.naturalWidth === 320);
  });
  const returnMetrics = await page.evaluate(() => ({
    idbGets: { ...window.__counters.idbGets },
    urls: window.__counters.createdUrls.length,
  }));
  assert.equal(returnMetrics.idbGets.photos, 0);
  assert.equal(returnMetrics.idbGets.thumbnails, 0);
  assert.equal(returnMetrics.urls, 0);

  // 6. Delete a photo -> removes from BOTH IDB stores AND revokes its cached object URL.
  const deletedSrc = await page.locator(".projectGrid img").first().getAttribute("src");
  await page.evaluate(() => window.__resetCounters());
  await page.locator(".projectGrid button").first().click();
  await page.getByRole("button", { name: "Delete photo" }).click();
  await page.getByRole("button", { name: "Delete from project" }).click();
  await page.waitForFunction(
    () => document.querySelectorAll<HTMLImageElement>(".projectGrid img").length === 3,
  );
  assert(deletedSrc);
  const afterDelete = await page.evaluate(
    (deletedUrl) =>
      new Promise<{ photoCount: number; thumbCount: number; revokedDeletedThumb: boolean }>(
        (resolve, reject) => {
          const req = indexedDB.open("fotoflex");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(["photos", "thumbnails"], "readonly");
            const pKeys = tx.objectStore("photos").getAllKeys();
            const tKeys = tx.objectStore("thumbnails").getAllKeys();
            tx.oncomplete = () => {
              db.close();
              resolve({
                photoCount: pKeys.result.length,
                thumbCount: tKeys.result.length,
                revokedDeletedThumb: window.__counters.revokedUrls.includes(deletedUrl),
              });
            };
          };
        },
      ),
    deletedSrc,
  );
  assert.equal(afterDelete.photoCount, 3);
  assert.equal(afterDelete.thumbCount, 3);
  assert.equal(afterDelete.revokedDeletedThumb, true);
  await page.click('[title="Close"]');

  const nested = path.join(folderDir, "one", "two");
  fs.mkdirSync(nested, { recursive: true });
  const first = fs.readdirSync(folderDir).find((name) => name.endsWith(".jpg"))!;
  fs.renameSync(path.join(folderDir, first), path.join(nested, first));
  // 7. Folder privacy: browsing a local folder renders downsized 320x240 thumbnails,
  // never writes to IDB, and revokes folder URLs when closed.
  await page.getByRole("button", { name: "Connect folder" }).click();
  await page.locator("input[webkitdirectory]").setInputFiles(folderDir);
  await page.getByText("Device folder", { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".libraryGrid img")];
    return imgs.length === 5 && imgs.every((i) => i.complete && i.naturalWidth === 320);
  });
  const folderUrls = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>(".libraryGrid img")]
      .slice(0, 2)
      .map((i) => i.getAttribute("src")!),
  );
  const idbDuringFolder = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("fotoflex");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(["photos", "thumbnails"], "readonly");
          const p = tx.objectStore("photos").count();
          const t = tx.objectStore("thumbnails").count();
          tx.oncomplete = () => {
            db.close();
            resolve({ p: p.result, t: t.result });
          };
        };
      }),
  );
  assert.deepEqual(idbDuringFolder, { p: 3, t: 3 }, "Device folder must never write to IDB");
  await page.evaluate(() => window.__resetCounters());
  await page.click('[title="Close folder"]');
  await page.waitForFunction(
    () => document.querySelectorAll<HTMLImageElement>(".libraryGrid img").length === 3,
  );
  const folderRevoked = await page.evaluate(
    (urls) => urls.every((u) => window.__counters.revokedUrls.includes(u)),
    folderUrls,
  );
  assert.equal(folderRevoked, true, "Closing device folder must revoke its thumbnail URLs");
  const small = path.join(nested, "extra");
  fs.mkdirSync(small);
  for (let i = 0; i < 99; i++) fs.copyFileSync("public/Peak.jpg", path.join(small, i + ".jpg"));
  await page.getByRole("button", { name: "Connect folder" }).click();
  await page.locator("input[webkitdirectory]").setInputFiles(folderDir);
  await page.getByText(/more than 100 images.*dedicated folder/).waitFor();
  assert.equal(await page.locator(".folderBrowser").count(), 0);
  fs.rmSync(path.join(small, "98.jpg"));
  await page.locator("input[webkitdirectory]").setInputFiles(folderDir);
  await page.getByText(/folder · 100 photos/).waitFor();
  await page.click('[title="Close folder"]');

  // 8. Place a large photo -> PhotoEditor uses full 3200x2400 original, opens with 1 detail draw & 0 #hex redraws.
  await page.locator(".libraryGrid button").first().click();
  await page.waitForSelector('[aria-label="Edit photo"]');
  await page.evaluate(() => window.__resetCounters());
  await page.click('[aria-label="Edit photo"]');
  await page.waitForSelector("#detailPhoto");
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const editorMetrics = await page.evaluate(() => ({
    hexDraws: window.__counters.hexDraws,
    detailDraws: window.__counters.detailDraws,
    detailMaxSourceWidth: window.__counters.detailMaxSourceWidth,
  }));
  assert.equal(editorMetrics.hexDraws, 0, "Opening PhotoEditor must not redraw #hex");
  assert.equal(editorMetrics.detailDraws, 1, "Opening PhotoEditor must draw #detailPhoto once");
  assert.equal(
    editorMetrics.detailMaxSourceWidth,
    3200,
    "PhotoEditor must draw full original resolution",
  );
  await page.getByText("Cancel", { exact: true }).click();
  await page.waitForSelector("#detailPhoto", { state: "detached" });

  // 9. Opening Edit faces must not redraw #hex or re-decode full-res images onto 144x144 thumbnails.
  await page.evaluate(() => window.__resetCounters());
  await page.click('[aria-label="Face options"]');
  await page.waitForSelector(".faceSheet[open]");
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const editFacesMetrics = await page.evaluate(() => ({
    hexDraws: window.__counters.hexDraws,
    thumbImageDraws: window.__counters.thumbImageDraws,
  }));
  assert.equal(editFacesMetrics.hexDraws, 0, "Opening Edit faces must not redraw #hex");
  assert.equal(
    editFacesMetrics.thumbImageDraws,
    0,
    "Opening Edit faces must reuse cached 144x144 face thumbnails",
  );
  await page.click('[title="Close"]');

  // 10. Select photo picker reuses cached 320x240 thumbnails (0 IDB reads, 0 new URLs) and does not redraw #hex.
  await page.evaluate(() => window.__resetCounters());
  await page.getByText("Replace", { exact: true }).click();
  await page.waitForSelector(".sourcePicker[open]");
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".sourcePicker .projectGrid img")];
    return imgs.length === 3 && imgs.every((i) => i.complete && i.naturalWidth === 320);
  });
  const pickerMetrics = await page.evaluate(() => ({
    hexDraws: window.__counters.hexDraws,
    idbGets: { ...window.__counters.idbGets },
    urls: window.__counters.createdUrls.length,
  }));
  assert.equal(pickerMetrics.hexDraws, 0, "Opening Select photo must not redraw #hex");
  assert.equal(pickerMetrics.idbGets.photos, 0);
  assert.equal(pickerMetrics.idbGets.thumbnails, 0);
  assert.equal(pickerMetrics.urls, 0);

  // A direct link restores the workspace once. Sibling routes reuse the loaded photos.
  await page.click('[title="Close"]');
  await page.getByRole("link", { name: "3D preview" }).click();
  await page.reload();
  await page.waitForSelector(".preview canvas");
  assert.equal(await page.evaluate(() => window.__counters.idbGets.photos), 1);
  await page.getByRole("link", { name: "Print", exact: true }).click();
  await page.waitForSelector("#layout canvas");
  await page.getByRole("link", { name: "Design" }).click();
  await page.waitForSelector("#hex");
  assert.equal(await page.evaluate(() => window.__counters.idbGets.photos), 1);
  assert.deepEqual(errors, []);
  console.log("thumbnails.test.ts passed");
} finally {
  await browser.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
