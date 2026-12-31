import { create, example, snapshotOf } from "./src/projects.ts";
import { resolve } from "node:path";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  rawWorkspace,
  rawWorkspaceRecord,
  uploadFixture,
  waitForWorkspace,
} from "./test-workspace.ts";

declare global {
  interface Window {
    __fotoflexDb?: IDBDatabase;
    __appDbOpens?: number;
    __failQuota?: boolean;
    __quotaFails?: number;
    resumeFolderRead?: () => void;
  }
}

const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
try {
  // 1. Legacy localStorage workspace migrates once into IDB v4 and clears localStorage.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const [legacy] = JSON.parse(readFileSync("fixtures/workspace-v1.json", "utf8"));
    await page.addInitScript((data) => {
      if (!sessionStorage.getItem("seeded")) {
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("fotoflex.workspace", JSON.stringify([data]));
      }
    }, legacy);
    await page.goto(url);
    await page.getByText("Migrates on open").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("fotoflex.workspace")), null);
    const record = await rawWorkspaceRecord(page);
    assert.equal(record?.rev, 1);
    assert.equal(record?.projects.length, 1);
    await context.close();
  }

  // 2. Mobile Chrome unexpected IDB close mid-session reopens cleanly with zero errors.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.addInitScript(() => {
      window.__appDbOpens = 0;
      const origOpen = indexedDB.open.bind(indexedDB);
      indexedDB.open = function (name: string, version?: number) {
        const req = version !== undefined ? origOpen(name, version) : origOpen(name);
        // Track only the app's versioned open, not unversioned test inspection opens.
        if (name === "fotoflex" && version !== undefined) {
          req.addEventListener("success", () => {
            window.__appDbOpens = (window.__appDbOpens ?? 0) + 1;
            window.__fotoflexDb = req.result;
          });
        }
        return req;
      };
    });
    await page.goto(url);
    await page.getByRole("button", { name: "Open example", exact: true }).click();
    await page.waitForSelector("#hex");
    await waitForWorkspace(page, (list) => list.length === 1);
    const opensBeforeClose = await page.evaluate(() => window.__appDbOpens ?? 0);
    assert.equal(opensBeforeClose, 1);

    // Force-close the app's live IDB connection like mobile Chrome after returning from photo picker.
    await page.evaluate(() => {
      const db = window.__fotoflexDb;
      if (!db) throw new Error("Expected live app IDB connection");
      db.close();
      db.dispatchEvent(new Event("close"));
    });

    await page.locator("#files").setInputFiles(uploadFixture("Peak.jpg"));
    await waitForWorkspace(page, (list) => list[0]?.library?.length === 7);
    assert.equal(await page.evaluate(() => window.__appDbOpens ?? 0), opensBeforeClose + 1);
    assert.equal(await page.getByText(/Could not save/).count(), 0);
    await page.reload();
    await page.waitForSelector("#hex");
    assert.equal((await rawWorkspace(page))[0].library.length, 7);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. QuotaExceededError shows one deduplicated classified toast, survives failed retries, and recovers.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.addInitScript(() => {
      window.__quotaFails = 0;
      const origPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (window.__failQuota && this.name === "workspace") {
          window.__quotaFails = (window.__quotaFails ?? 0) + 1;
          throw new DOMException("Storage full", "QuotaExceededError");
        }
        return origPut.call(this, value, key);
      };
    });
    await page.goto(url);
    await page.getByRole("button", { name: "Open example", exact: true }).click();
    await page.waitForSelector("#hex");
    await waitForWorkspace(page, (list) => list.length === 1);

    await page.evaluate(() => (window.__failQuota = true));
    await page.locator('[aria-label="Add face"]').click();
    await page.getByText(/Browser storage is full/).waitFor();
    await page.locator('[aria-label="Add face"]').click();
    await page.waitForFunction(() => (window.__quotaFails ?? 0) >= 2);
    // Deduplicated toast: never spam multiple error toasts.
    assert.equal(await page.getByText(/Browser storage is full/).count(), 1);

    // Two consecutive failed retries must keep the warning + Retry action visible without errors.
    const retryButton = page.getByRole("button", { name: "Retry", exact: true });
    await retryButton.click();
    await page.waitForFunction(() => (window.__quotaFails ?? 0) >= 3);
    await retryButton.click();
    await page.waitForFunction(() => (window.__quotaFails ?? 0) >= 4);
    assert.equal(await page.getByText(/Browser storage is full/).count(), 1);
    assert.equal(await retryButton.isVisible(), true);

    await page.evaluate(() => (window.__failQuota = false));
    await retryButton.click();
    await page.getByText(/Browser storage is full/).waitFor({ state: "hidden" });
    await waitForWorkspace(page, (list) => list[0]?.faces?.length === 6);
    await page.reload();
    await page.waitForSelector("#hex");
    assert.equal((await rawWorkspace(page))[0].faces.length, 6);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. Multi-tab BroadcastChannel notifies another open tab immediately upon save.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    tabA.setDefaultTimeout(5000);
    tabB.setDefaultTimeout(5000);
    await tabA.goto(url);
    await tabA.getByRole("button", { name: "Open example", exact: true }).click();
    await tabA.waitForSelector("#hex");
    await waitForWorkspace(tabA, (list) => list.length === 1);
    await tabB.goto(url);
    await tabB.waitForSelector("#hex");

    // Edit in Tab A without touching Tab B; Tab B should immediately detect the conflict.
    await tabA.getByRole("button", { name: /^Face B/ }).click();
    await waitForWorkspace(tabA, (list) => list[0]?.index === 1);
    await tabB.getByText(/Another tab changed/).waitFor({ timeout: 4000 });
    await context.close();
  }

  // 5. Batch uploads crossing the 5-item publish chunk preserve selection order ahead of existing photos.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(url);
    await page.getByRole("button", { name: "Open example", exact: true }).click();
    await page.waitForSelector("#hex");
    const baseBytes = readFileSync("public/Peak.jpg");
    const names = [
      "batch-1.jpg",
      "batch-2.jpg",
      "batch-3.jpg",
      "batch-4.jpg",
      "batch-5.jpg",
      "batch-6.jpg",
    ];
    await page.locator("#files").setInputFiles(
      names.map((name, i) => ({
        name,
        mimeType: "image/jpeg",
        buffer: Buffer.concat([baseBytes, Buffer.from(`batch-${i}`)]),
      })),
    );
    await waitForWorkspace(page, (list) => list[0]?.library?.length === 12);
    const savedNames = (await rawWorkspace(page))[0].library
      .slice(0, 6)
      .map((item: { name: string }) => item.name);
    assert.deepEqual(savedNames, names);
    await context.close();
  }

  // Writes and conflict notifications are isolated by project even with a shared catalog.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const first = snapshotOf(create("First", 3));
    const second = snapshotOf(create("Second", 3));
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    await tabA.addInitScript(
      (projects) => {
        localStorage.setItem("fotoflex.workspace", JSON.stringify(projects));
      },
      [first, second],
    );
    await tabA.goto(new URL("/p/" + first.id, url).href);
    await tabA.waitForSelector("#hex");
    await tabB.goto(new URL("/p/" + second.id, url).href);
    await tabB.waitForSelector("#hex");
    await tabA.getByRole("button", { name: /^Face B/ }).click();
    await waitForWorkspace(tabA, (list) => list.find((p) => p.id === first.id)?.index === 1);
    await tabB.getByRole("button", { name: /^Face C/ }).click();
    await waitForWorkspace(tabB, (list) => list.find((p) => p.id === second.id)?.index === 2);
    assert.equal((await rawWorkspace(tabB)).find((p) => p.id === first.id)?.index, 1);
    for (const tab of [tabA, tabB]) {
      assert.equal(await tab.getByText(/Another tab changed/).count(), 0);
    }
    // Activation must read the second tab's committed revision, even though its
    // old catalog entry already existed when the first tab opened.
    await tabA.click(".project");
    await tabA.locator(".projectChoice").filter({ hasText: "Second" }).click();
    await tabA.waitForURL(new URL("/p/" + second.id, url).href);
    await tabA
      .locator(".row.selected")
      .getByRole("button", { name: /^Face C/ })
      .waitFor({ timeout: 4000 });
    await tabA.getByRole("button", { name: /^Face B/ }).click();
    await waitForWorkspace(tabA, (list) => list.find((p) => p.id === second.id)?.index === 1);
    await tabA.goBack();
    await tabA.waitForSelector("#hex");
    assert.equal(new URL(tabA.url()).pathname, "/p/" + first.id);
    // Opening without editing should survive a fresh visit to the root.
    await tabA.goto(url);
    await tabA.waitForSelector("#hex");
    assert.equal(new URL(tabA.url()).pathname, "/p/" + first.id);

    // A newer revision notification must survive activation with an older read.
    await tabB.evaluate((id) => {
      const channel = new BroadcastChannel("fotoflex.workspace");
      channel.postMessage({ type: "saved", id, rev: 99, tabId: "other" });
      channel.close();
    }, second.id);
    await tabA.click(".project");
    await tabA.locator(".projectChoice").filter({ hasText: "Second" }).click();
    await tabA.getByText(/Another tab changed/).waitFor({ timeout: 4000 });
    await context.close();
  }

  // Cross-project navigation must close the outgoing drop target even if
  // loading the lazy Design route takes longer than the save guard.
  {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const first = snapshotOf(create("Outgoing", 3));
    const second = snapshotOf(create("Destination", 3));
    await page.addInitScript(
      (projects) => {
        localStorage.setItem("fotoflex.workspace", JSON.stringify(projects));
      },
      [first, second, snapshotOf(example())],
    );
    const chunk = /p\._projectId\.index-.*\.js$/;
    const release = Promise.withResolvers<void>();
    await page.route(chunk, async (route) => {
      await release.promise;
      await route.continue();
    });
    await page.goto(new URL("/p/" + first.id + "/preview", url).href);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Connect folder").click();
    await page.locator(".folderChoice input[webkitdirectory]").setInputFiles(resolve("public"));
    await page.locator(".folderBrowser").waitFor();
    await button("Project photos").click();
    await page.getByRole("tab", { name: "Linked folders" }).click();
    await button("Select Peak.jpg").click();
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if (this.name === "Peak.jpg") {
          File.prototype.arrayBuffer = read;
          await new Promise<void>((resume) => (window.resumeFolderRead = resume));
        }
        return read.call(this);
      };
    });
    await button("Add to project (1)").click();
    await page.waitForFunction(() => window.resumeFolderRead);
    const canLeave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    assert.equal(await page.evaluate(canLeave), false);
    await page.locator('dialog [title="Close"]').click();
    const switchProject = async () => {
      await page.click(".project");
      await page.locator(".projectChoice").filter({ hasText: "Destination" }).click();
    };
    await switchProject();
    await page.getByText(/Wait for photo imports/).waitFor();
    assert.equal(new URL(page.url()).pathname, "/p/" + first.id + "/preview");
    await page.evaluate(() => window.resumeFolderRead!());
    await waitForWorkspace(
      page,
      (rows) => rows.find((p) => p.id === first.id)?.library.length === 1,
    );
    await page.waitForFunction(canLeave);
    const requested = page.waitForRequest(chunk);
    await switchProject();
    try {
      await requested;
      await page.locator("main[inert] .library").waitFor({ timeout: 1500 });
    } finally {
      release.resolve();
    }
    await page.waitForSelector("#hex");
    assert.equal(await page.locator(".project").innerText(), "Destination");
    assert.equal(await page.locator(".folderBrowser").count(), 0);
    const stored = await rawWorkspace(page);
    assert.deepEqual(stored.find((p) => p.id === second.id)?.library, []);
    assert.doesNotMatch(JSON.stringify(stored), /public\//);

    // Cancel after the route has committed but before the new project activates.
    await button("Face options").click();
    await page.getByText("Add face", { exact: true }).click();
    await page.locator('dialog [title="Close"]').click();
    assert.equal(await page.locator("#rows .row").count(), 4);
    await page.click(".project");
    await page.evaluate(() => {
      const decode = Image.prototype.decode;
      Image.prototype.decode = async function () {
        Image.prototype.decode = decode;
        await new Promise<void>((resume) => (window.finishDecode = resume));
        return decode.call(this);
      };
    });
    await page.locator(".projectChoice").filter({ hasText: "Mountain escape" }).click();
    await page.waitForFunction(() => window.finishDecode);
    await page.goBack();
    await page.waitForSelector("#hex");
    await page.evaluate(() => window.finishDecode());
    await button("Undo").click();
    assert.equal(await page.locator("#rows .row").count(), 3);
    await context.close();
  }

  console.log("storage tests passed");
} finally {
  await browser.close();
}
