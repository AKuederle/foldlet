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
    __failQuota?: boolean;
    __quotaFails?: number;
  }
}

const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
try {
  // 1. Legacy localStorage workspace migrates once into IDB v3 and clears localStorage.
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
      const origOpen = indexedDB.open.bind(indexedDB);
      indexedDB.open = function (name: string, version?: number) {
        const req = version !== undefined ? origOpen(name, version) : origOpen(name);
        if (name === "fotoflex") {
          req.addEventListener("success", () => {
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

    // Force-close the live IDB connection like mobile Chrome after returning from photo picker.
    await page.evaluate(() => {
      const db = window.__fotoflexDb;
      if (!db) throw new Error("Expected live IDB connection");
      db.close();
      db.dispatchEvent(new Event("close"));
    });

    await page.locator("#files").setInputFiles(uploadFixture("Peak.jpg"));
    await waitForWorkspace(page, (list) => list[0]?.library?.length === 7);
    assert.equal(await page.getByText(/Could not save/).count(), 0);
    await page.reload();
    await page.waitForSelector("#hex");
    assert.equal((await rawWorkspace(page))[0].library.length, 7);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. QuotaExceededError shows one deduplicated classified toast with Retry and recovers.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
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

    await page.evaluate(() => (window.__failQuota = false));
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await page.getByText(/Browser storage is full/).waitFor({ state: "hidden" });
    await waitForWorkspace(page, (list) => list[0]?.faces?.length === 6);
    await page.reload();
    await page.waitForSelector("#hex");
    assert.equal((await rawWorkspace(page))[0].faces.length, 6);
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

  console.log("storage tests passed");
} finally {
  await browser.close();
}
