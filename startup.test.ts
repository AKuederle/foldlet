declare global {
  interface Window {
    hold: IDBDatabase;
  }
}
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { rawWorkspace } from "./test-workspace.ts";
const browser = await chromium.launch();
const url = process.argv[2] ?? "http://localhost:4173/";
try {
  for (const placed of [true, false]) {
    const context = await browser.newContext({
      viewport: { width: placed ? 390 : 1280, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.goto(url);
    await page.getByText("Open example").click();
    await page.waitForSelector("#hex");
    await page.route("**/*.jpg", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 450));
      await route.continue();
    });
    await page.reload();
    await page.waitForSelector("#hex");
    console.log("slow startup passed");
    const sampleWorkspace = await rawWorkspace(page);
    await context.close();

    // Simulate upgrading from a v1 IDB + localStorage tab while another tab holds v1 open.
    const upgradeContext = await browser.newContext({
      viewport: { width: placed ? 390 : 1280, height: 844 },
    });
    const tab = await upgradeContext.newPage();
    await tab.route("**/*", (route) => {
      if (route.request().url() === url) {
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><body>old tab</body>",
        });
      }
      return route.continue();
    });
    await tab.goto(url);
    await tab.evaluate(
      async ({ placed, projects }) => {
        const image = await (await fetch("Coast.jpg")).blob();
        window.hold = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open("fotoflex", 1);
          req.onupgradeneeded = () =>
            req.result.createObjectStore("photos").put(image, "test-photo");
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        if (placed)
          projects[0].faces[0].placements[0].photo = { id: "test-photo", name: "saved.jpg" };
        else projects[0].library = [{ id: "test-photo", name: "saved.jpg" }];
        localStorage["fotoflex.workspace"] = JSON.stringify(projects);
      },
      { placed, projects: sampleWorkspace },
    );

    const upgraded = await upgradeContext.newPage();
    upgraded.setDefaultTimeout(5000);
    upgraded.on("pageerror", (error) => errors.push(error));
    await upgraded.goto(url);
    await upgraded.getByText(/Close other fotoflex tabs/).waitFor();
    await tab.close();
    await upgraded.waitForSelector("#hex");
    await upgraded.getByText(/Close other fotoflex tabs/).waitFor({ state: "hidden" });
    if (!placed) await upgraded.locator('[aria-label="Place saved.jpg"] img').waitFor();
    assert.equal(await upgraded.locator('[data-tile="0"] canvas').count(), 1);
    // This version must release its own connection for the next update.
    await upgraded.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open("fotoflex", 4);
          req.onblocked = () => reject(new Error("The current tab blocked an update"));
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            req.result.close();
            resolve();
          };
        }),
    );
    assert.deepEqual(errors, []);
    console.log("Blocked photo storage resumed after the other tab closed");
    await upgradeContext.close();
  }
} finally {
  await browser.close();
}
