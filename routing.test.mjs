import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
const url = process.argv[2] ?? "http://localhost:4173/";
try {
  for (const width of [320, 375, 768, 1024, 1366]) {
    const p = await browser.newPage({ viewport: { width, height: 812 }, reducedMotion: "reduce" });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e));
    await p.goto(url);
    await p.waitForSelector("#hex");
    const layout = () =>
      p.evaluate(() =>
        ["nav", "#stage", "aside", "#rows", ".library", ".history"].map((s) => {
          const r = document.querySelector(s)?.getBoundingClientRect();
          return r ? [r.x, r.y, r.width, r.height] : null;
        }),
      );
    const initial = await layout();
    const stage = await p.locator("#stage").elementHandle();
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
    await p.goto(previewUrl);
    await p.reload();
    await p.waitForSelector(".preview canvas");
    await p.getByRole("link", { name: "Print", exact: true }).click();
    await p.waitForSelector("#layout canvas");
    await p.goBack();
    await p.waitForSelector(".preview canvas");
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await browser.close();
}
