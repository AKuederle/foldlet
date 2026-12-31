import { rawWorkspace, uploadFixture, waitForWorkspace } from "./test-workspace.ts";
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
    const designUrl = p.url();
    assert.match(new URL(designUrl).pathname, /^\/p\/[^/]+$/);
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
    assert.equal(previewUrl, designUrl + "/preview");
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
    assert.equal(p.url(), designUrl + "/print");
    const diameter = (label: string) => p.getByRole("radio", { name: label, exact: true });
    const paper = p.locator("#layout-format");
    assert(await diameter("20 cm").isChecked());
    assert.equal(await paper.locator("option:checked").innerText(), "20 × 30 cm");
    const style = (name: string) => p.getByRole("radio", { name, exact: true });
    assert(await style("Taping").isChecked());
    await style("Folding").click();
    await paper.selectOption("2");
    assert.equal(await p.getByRole("button", { name: /Fit on one/ }).count(), 0);
    await diameter("15 cm").click();
    assert(await p.locator("#go").isDisabled());
    await paper.selectOption("0");
    assert(await diameter("15 cm").isChecked());
    assert.equal(await p.locator("#size-details strong").innerText(), "2 prints");
    await diameter("20 cm").click();
    assert.equal(await p.locator("#size-details strong").innerText(), "3 prints");
    await diameter("Custom").click();
    await p.locator("#layout-diameter").fill("11.67");
    await paper.selectOption("2");
    assert.equal(await p.locator("#layout-diameter").inputValue(), "11.67");
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.reload();
    await p.waitForSelector("#layout-diameter");
    assert.equal(await p.locator("#layout-diameter").inputValue(), "11.67");
    assert(await style("Folding").isChecked());
    const input = p.locator("#layout-diameter");
    for (const value of ["15.5", "0.01"]) {
      await input.selectText();
      await input.pressSequentially(value);
      assert.equal(await input.inputValue(), value);
      assert(await diameter("Custom").isChecked());
    }
    await diameter("8 cm").click();
    await p.goBack();
    await p.waitForSelector(".preview canvas");
    assert.equal(await p.locator("nav a[aria-current=page]").innerText(), "3D preview");
    if (width === 1366) {
      await p.locator('[aria-label="Place Forest.jpg"]').dragTo(p.locator(".preview canvas"));
      await p.waitForSelector("#hex");
      await waitForWorkspace(
        p,
        (list) => list[0]?.faces?.[0]?.placements?.[0]?.photo?.name === "Forest.jpg",
      );
      await p.evaluate(async () => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([await (await fetch("Coast.jpg")).blob(), "fixture"], "async.jpg", {
            type: "image/jpeg",
          }),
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
      await waitForWorkspace(
        p,
        (list) => list[0]?.faces?.[0]?.placements?.[0]?.photo?.name === "async.jpg",
      );
      assert(await p.locator("#layout canvas").isVisible());
      const tab = await p.context().newPage();
      await tab.goto(p.url());
      await tab.waitForSelector("#layout canvas");
      await p.getByText("Custom", { exact: true }).click();
      await tab.getByText("Custom", { exact: true }).click();
      await p.locator("#layout-diameter").fill("4.2");
      await waitForWorkspace(p, (list) => list[0]?.diameter === 42);
      await tab.locator("#layout-diameter").fill("4.5");
      await tab.getByText(/Another tab changed/).waitFor({ timeout: 4000 });
      assert.equal((await rawWorkspace(tab))[0].diameter, 42);
      await tab.locator("#layout-diameter").fill("4.2");
      await tab.getByText(/Another tab changed/).waitFor({ state: "hidden", timeout: 4000 });
      await tab.getByRole("link", { name: "Design" }).click();
      await tab.waitForSelector("#hex");
      await p.locator("#layout-diameter").fill("4.1");
      await waitForWorkspace(p, (list) => list[0]?.diameter === 41);
      const storedFiles = () =>
        tab.evaluate(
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
        );
      const before = await storedFiles();
      await tab.setInputFiles("#files", uploadFixture("Peak.jpg"));
      await tab.getByText(/Another tab changed/).waitFor({ timeout: 4000 });
      assert.deepEqual(await storedFiles(), before);
      await tab.evaluate(async () => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([await (await fetch("Coast.jpg")).blob(), "fixture2"], "reject.jpg", {
            type: "image/jpeg",
          }),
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
  // Emulate Pages without Vite's SPA fallback or a previously installed service worker.
  const direct = await browser.newPage({ serviceWorkers: "block" });
  direct.setDefaultTimeout(5000);
  await direct.goto(url);
  await direct.getByRole("button", { name: "Open example" }).click();
  await direct.waitForSelector("#hex");
  const base = direct.url();
  await direct.route(/\/(preview|print)(\?|$)/, (route) =>
    route.fulfill({ status: 404, path: "dist/404.html", contentType: "text/html" }),
  );
  for (const [path, selector] of [
    ["preview", ".preview canvas"],
    ["print", "#layout canvas"],
  ]) {
    const target = base + "/" + path + "?ref=a%26b&mode=test#section";
    await direct.goto(target, { waitUntil: "commit" });
    await direct.waitForSelector(selector);
    assert.equal(direct.url(), target);
    await direct.reload({ waitUntil: "commit" });
    await direct.waitForSelector(selector);
    assert.equal(direct.url(), target);
  }
  await direct.goBack();
  await direct.waitForSelector(".preview canvas");
  await direct.close();

  // Validated search params, unknown-path redirects, and root loader error recovery.
  const searchContext = await browser.newContext({ viewport: { width: 1024, height: 812 } });
  const searchPage = await searchContext.newPage();
  searchPage.setDefaultTimeout(5000);
  const searchErrors: Error[] = [];
  searchPage.on("pageerror", (error) => searchErrors.push(error));
  await searchPage.goto(new URL("/unknown/deep", url).href);
  await searchPage.getByRole("button", { name: "Open example" }).waitFor();
  assert.equal(new URL(searchPage.url()).pathname, "/");
  await searchPage.getByRole("button", { name: "Open example" }).click();
  await searchPage.waitForSelector("#hex");
  const searchBase = searchPage.url();
  await searchPage.goto(new URL("/does/not/exist", url).href);
  await searchPage.waitForSelector("#hex");
  assert.equal(searchPage.url(), searchBase);

  await searchPage.getByRole("link", { name: "Print", exact: true }).click();
  await searchPage.waitForSelector("#layout canvas");
  assert.equal(new URL(searchPage.url()).search, "");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 1 of 3");
  await searchPage.locator(".space").getByRole("button", { name: "Next print" }).click();
  assert.equal(new URL(searchPage.url()).search, "?page=2");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 2 of 3");
  await searchPage.reload();
  await searchPage.waitForSelector("#layout canvas");
  assert.equal(new URL(searchPage.url()).search, "?page=2");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 2 of 3");

  // Assembly guide search param composes with /print?page=2 across refresh and Back/Forward.
  await searchPage.click("#help");
  await searchPage.waitForSelector("#diagram canvas");
  assert.equal(new URL(searchPage.url()).search, "?page=2&guide=true");
  await searchPage.reload();
  await searchPage.waitForSelector("#diagram canvas");
  assert.equal(new URL(searchPage.url()).search, "?page=2&guide=true");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 2 of 3");
  await searchPage.goBack();
  await searchPage.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.equal(new URL(searchPage.url()).search, "?page=2");
  await searchPage.goForward();
  await searchPage.waitForSelector("#diagram canvas");
  assert.equal(new URL(searchPage.url()).search, "?page=2&guide=true");
  await searchPage.click('[title="Close"]');
  await searchPage.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.equal(new URL(searchPage.url()).search, "?page=2");

  // Returning to page 1 strips default search params and keeps Back/Forward working.
  await searchPage.locator(".space").getByRole("button", { name: "Previous print" }).click();
  assert.equal(new URL(searchPage.url()).search, "");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 1 of 3");
  await searchPage.goBack();
  assert.equal(new URL(searchPage.url()).search, "?page=2");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 2 of 3");
  await searchPage.goForward();
  assert.equal(new URL(searchPage.url()).search, "");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 1 of 3");

  // Malformed and out-of-range search params degrade safely.
  await searchPage.goto(searchBase + "/print?page=nope&guide=invalid");
  await searchPage.waitForSelector("#layout canvas");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 1 of 3");
  assert.equal(await searchPage.locator("dialog[open]").count(), 0);
  await searchPage.goto(searchBase + "/print?page=99");
  await searchPage.waitForSelector("#layout canvas");
  assert.equal(await searchPage.locator(".space .pagePicker span").innerText(), "Print 3 of 3");

  await searchPage.getByRole("radio", { name: "Folding" }).click();
  await searchPage.waitForURL(searchBase + "/print");
  assert.match(await searchPage.locator(".space .pagePicker span").innerText(), /^Print 1 of /);

  // Root loader errors surface errorComponent and recover via router.invalidate().
  await searchPage.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put({ rev: 99, projects: [{ broken: true }] }, "current");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await searchPage.goto(url);
  await searchPage.getByRole("alert").waitFor();
  await searchPage.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await searchPage.getByRole("button", { name: "Retry" }).click();
  await searchPage.getByRole("button", { name: "Open example" }).waitFor();
  assert.deepEqual(searchErrors, []);
  await searchContext.close();

  const six = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await six.goto(url);
  await six.getByRole("button", { name: "Start blank" }).click();
  await six.getByText("Hexa-hexaflexagon", { exact: true }).click();
  await six.getByRole("button", { name: "Continue" }).click();
  await six.getByRole("button", { name: "Create project" }).click();
  await six.waitForSelector("#hex");
  await six.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const sixBase = six.url();
  const stage = await six.locator("#stage").elementHandle();
  assert(stage);
  await six.context().setOffline(true);
  await six.getByRole("link", { name: "Print", exact: true }).click();
  await six.waitForSelector("#layout canvas");
  assert(await stage.evaluate((el) => el.isConnected));
  assert.equal(await six.locator("#size-details strong").innerText(), "5 prints");
  await six.getByRole("radio", { name: "Folding" }).click();
  assert(await six.locator("#go").isDisabled());
  await six.locator(".sizeWarning button").click();
  await six.waitForSelector("#layout canvas");
  assert(await six.getByRole("radio", { name: "20 cm" }).isChecked());
  assert(await six.locator("#go").isEnabled());
  const format = await six.locator("#layout-format").inputValue();
  await waitForWorkspace(six, (list) => list[0]?.format === Number(format));

  for (const [path, selector] of [
    ["/print", "#layout canvas"],
    ["/preview", ".preview canvas"],
  ]) {
    await six.goto(sixBase + path);
    await six.waitForSelector(selector);
    await six.reload();
    await six.waitForSelector(selector);
    assert.equal(six.url(), sixBase + path);
  }
} finally {
  await browser.close();
}
