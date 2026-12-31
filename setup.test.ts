import { rawWorkspaceRecord, savedProjects, waitForWorkspace } from "./test-workspace.ts";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const browser = await chromium.launch();
const url = process.argv[2] ?? "http://localhost:4173/";
try {
  for (const width of [320, 375, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 320 ? 568 : 800 },
      hasTouch: width < 600,
    });
    page.setDefaultTimeout(4000);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const projects = () => savedProjects(page);
    const fits = async () =>
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto(url);
    await page.waitForSelector(".sampleFan");
    assert.equal(await rawWorkspaceRecord(page), null);
    await fits();
    if (width === 375) {
      await click("Open example");
      await page.waitForSelector("#hex");
      assert.equal(await page.locator(".row.inactive").count(), 1);
      assert.equal((await projects())[0].faces.length, 4);
      await page.reload();
      await page.click(".project");
      await click("New project");
      await click("Cancel setup");
      await click("New project");
    }
    await click("Start blank");
    await page
      .getByLabel("Project name", { exact: true })
      .filter({ visible: true })
      .fill("Lake trip");
    await page.getByText("Tetra-hexaflexagon", { exact: true }).click();
    await fits();
    await click("Continue");
    const note = page.getByText(/add more photos later/);
    await note.waitFor();
    assert(await note.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.equal(await page.getByText("Connect folder").isVisible(), true);
    if (width === 320) {
      await page.evaluate(() => {
        let cancelled = true;
        window.showDirectoryPicker = async () => {
          if (cancelled) {
            cancelled = false;
            throw new DOMException("The user aborted a request.", "AbortError");
          }
          throw new DOMException("Picker unavailable", "SecurityError");
        };
      });
      await click("Connect folder");
      await page.getByRole("button", { name: "Choose folder another way" }).waitFor();
      assert.equal(await page.getByRole("alert").count(), 0);
      assert(await page.getByRole("button", { name: "Create project" }).isEnabled());
      await click("Connect folder");
      await page
        .getByRole("alert")
        .filter({ hasText: /blocked/ })
        .waitFor();
      const chooser = page.waitForEvent("filechooser");
      await click("Connect folder");
      await (await chooser).setFiles(resolve("public"));
      await page.getByRole("button", { name: "Disconnect folder" }).waitFor();
      await fits();
    }
    if (width === 375) {
      await page.evaluate(() => {
        Reflect.deleteProperty(window, "showDirectoryPicker");
        Reflect.deleteProperty(HTMLInputElement.prototype, "webkitdirectory");
      });
      const chooser = page.waitForEvent("filechooser");
      await click("Connect folder");
      await (await chooser).setFiles(["public/Peak.jpg", "public/Forest.jpg"]);
      await page.getByText("Selected photos · 2", { exact: true }).waitFor();
      await click("Disconnect folder");
    }
    if (width !== 320) {
      await page
        .locator(".setup input[accept]")
        .setInputFiles(["public/Coast.jpg", "public/Peak.jpg"]);
      const peak = page.getByRole("button", { name: "Remove Peak.jpg" }).locator("img");
      await peak.waitFor();
      const original = await peak.getAttribute("src");
      assert(original);
      await click("Remove Coast.jpg");
      assert.equal(await peak.getAttribute("src"), original);
    }
    if (width === 1280) {
      await page.evaluate(() => {
        Object.defineProperty(navigator, "userAgent", {
          value:
            "Mozilla/5.0 (Linux; Android 15; Pixel Build/AP3A; wv) Version/4.0 Chrome/132.0 Mobile Safari/537.36",
        });
        window.showDirectoryPicker = async () => {
          throw new DOMException("Unsupported", "AbortError");
        };
      });
      const chooser = page.waitForEvent("filechooser");
      await click("Connect folder");
      await (await chooser).setFiles(resolve("public"));
      await page.getByRole("button", { name: "Disconnect folder" }).waitFor();
    }
    await click("Back");
    assert.equal(await page.locator(".setupName input").inputValue(), "Lake trip");
    await click("Continue");
    await fits();
    await click("Create project");
    await page.waitForSelector("#hex");
    if (width === 1280) await page.getByText("Device folder", { exact: true }).waitFor();
    if (width !== 320)
      await waitForWorkspace(page, (list) => list[0]?.library?.[0]?.name === "Peak.jpg");
    const data = await projects();
    assert.equal(data.length, width === 375 ? 2 : 1);
    assert.equal(data[0].name, "Lake trip");
    assert.equal(data[0].n, 4);
    assert.equal(data[0].faces.length, 4);
    assert(data[0].faces.every((f) => f.tiles.every((t) => t.empty)));
    assert.equal(data[0].library.length, width === 320 ? 0 : 1);
    await page.reload();
    await page.waitForSelector("#hex");
    assert.deepEqual(await projects(), data);
    if (width === 320) {
      // Only the preferred method survives a reload. No handle or path is needed.
      await click("Project photos");
      await page.getByRole("tab", { name: "Linked folders" }).click();
      const chooser = page.waitForEvent("filechooser");
      await click("Link folder");
      await (await chooser).setFiles(resolve("public"));
      await page.getByRole("button", { name: "Options for public" }).waitFor();
      assert.equal((await projects())[0].library.length, 0);
    }
    if (width === 1280) {
      assert.equal(await page.getByText("Device folder", { exact: true }).count(), 0);
      const keys = await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open("fotoflex");
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const keys = req.result.transaction("photos").objectStore("photos").getAllKeys();
              keys.onsuccess = () => resolve(keys.result);
              keys.onerror = () => reject(keys.error);
              req.result.close();
            };
          }),
      );
      assert.deepEqual(keys, [data[0].library[0].id]);
    }
    await fits();
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
