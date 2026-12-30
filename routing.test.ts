declare global {
  interface Window {
    finishDecode: () => void;
  }
}
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
const url = process.argv[2] ?? "http://localhost:4173/";
try {
  for (const width of [320, 375, 486, 768, 1024, 1366]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 486 ? 925 : 812 },
      reducedMotion: "reduce",
    });
    const p = await context.newPage();
    p.setDefaultTimeout(4000);
    const errors: Error[] = [];
    p.on("pageerror", (e) => errors.push(e));
    await p.goto(url);
    await p.getByRole("button", { name: "Open example" }).click();
    await p.waitForSelector("#hex");
    const layout = () =>
      p.evaluate(() =>
        ["nav", "#stage", "aside", "#rows", ".library", ".history"].map((s) => {
          const r = document.querySelector(s)?.getBoundingClientRect();
          return r ? [r.x, r.y, r.width, r.height] : null;
        }),
      );
    const initial = await layout();
    const header = (await p.locator("header").boundingBox())!;
    assert.equal(
      initial[1]![1],
      header.y + header.height,
      "Workspace must start directly below the header at " + width + "px",
    );
    const stage = await p.locator("#stage").elementHandle();
    assert(stage);
    const library = await p.$(".library");
    await p.getByText("3D preview", { exact: true }).click();
    await p.waitForSelector(".preview canvas");
    assert.deepEqual(await layout(), initial, String(width));
    assert(await stage.evaluate((el) => el.isConnected));
    if (library) assert(await library.evaluate((el) => el.isConnected));
    assert.equal(await p.locator("nav a[aria-current=page]").innerText(), "3D preview");
    const previewUrl = p.url();
    await p.getByRole("link", { name: "Design" }).click();
    await p.click('[aria-label="Edit photo"]');
    await p.locator("#zoom").fill("183");
    await p.goBack();
    await p.waitForSelector(".preview canvas");
    assert.equal(await p.locator("#zoom").inputValue(), "183");
    await p.goForward();
    await p.waitForSelector("#hex");
    await p.getByText("Done", { exact: true }).click();
    await p.click('[aria-label="Undo"]');
    await p.goto(previewUrl + "?ref=test");
    await p.reload();
    await p.waitForSelector(".preview canvas");
    await p.getByRole("link", { name: "Print", exact: true }).click();
    await p.waitForSelector("#layout canvas");
    await p.goBack();
    await p.waitForSelector(".preview canvas");
    assert.equal(await p.locator("nav a[aria-current=page]").innerText(), "3D preview");
    if (width === 1366) {
      await p.locator('[aria-label="Place Forest.jpg"]').dragTo(p.locator(".preview canvas"));
      await p.waitForSelector("#hex");
      assert.equal(
        await p.evaluate(
          () => JSON.parse(localStorage["fotoflex.workspace"])[0].faces[0].tiles[0].name,
        ),
        "Forest.jpg",
      );
      await p.evaluate(async () => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([await (await fetch("Coast.jpg")).blob()], "async.jpg", { type: "image/jpeg" }),
        );
        const decode = Image.prototype.decode;
        Image.prototype.decode = async function () {
          Image.prototype.decode = decode;
          await new Promise<void>((resolve) => (window.finishDecode = resolve));
          return decode.call(this);
        };
        document
          .querySelector("main")!
          .dispatchEvent(
            new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }),
          );
      });
      await p.waitForFunction(() => window.finishDecode);
      await p.getByRole("link", { name: "Print", exact: true }).click();
      await p.waitForSelector("#layout canvas");
      await p.evaluate(() => window.finishDecode());
      await p.waitForFunction(
        () =>
          JSON.parse(localStorage["fotoflex.workspace"])[0].faces[0].tiles[0].name === "async.jpg",
      );
      assert(await p.locator("#layout canvas").isVisible());
      const tab = await p.context().newPage();
      await tab.goto(p.url());
      await tab.waitForSelector("#layout canvas");
      await p.locator("#layout-diameter").fill("42");
      await p.waitForFunction(
        () => JSON.parse(localStorage["fotoflex.workspace"])[0].diameter === 42,
      );
      await tab.locator("#layout-diameter").fill("45");
      await tab.getByText(/Another tab changed/).waitFor({ timeout: 4000 });
      assert.equal(
        await tab.evaluate(() => JSON.parse(localStorage["fotoflex.workspace"])[0].diameter),
        42,
      );
      await tab.locator("#layout-diameter").fill("42");
      await tab.getByText(/Another tab changed/).waitFor({ state: "hidden", timeout: 4000 });
      await tab.getByRole("link", { name: "Design" }).click();
      await tab.waitForSelector("#hex");
      await p.locator("#layout-diameter").fill("41");
      await p.waitForFunction(
        () => JSON.parse(localStorage["fotoflex.workspace"])[0].diameter === 41,
      );
      const storedFiles = () =>
        tab.evaluate(() =>
          navigator.locks.request(
            "fotoflex.workspace",
            () =>
              new Promise((resolve) => {
                const req = indexedDB.open("fotoflex");
                req.onsuccess = () => {
                  const keys = req.result.transaction("photos").objectStore("photos").getAllKeys();
                  keys.onsuccess = () => {
                    req.result.close();
                    resolve(keys.result);
                  };
                };
              }),
          ),
        );
      const before = await storedFiles();
      await tab.setInputFiles("#files", "public/Peak.jpg");
      await tab.getByText(/Another tab changed/).waitFor({ timeout: 4000 });
      assert.deepEqual(await storedFiles(), before);
      await tab.evaluate(async () => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([await (await fetch("Coast.jpg")).blob()], "reject.jpg", { type: "image/jpeg" }),
        );
        document
          .querySelector("main")!
          .dispatchEvent(
            new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }),
          );
      });
      await tab.locator(".row.selected small").getByText("reject.jpg").waitFor({ timeout: 4000 });
      assert.deepEqual(await storedFiles(), before);
      await tab.close();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser.close();
}
