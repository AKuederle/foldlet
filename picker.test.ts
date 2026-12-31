import { chromium } from "playwright";
import { copyFileSync, appendFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { chooseFolder, seedSixFaces, savedProjects } from "./test-workspace.ts";

const tmp = mkdtempSync(join(tmpdir(), "fotoflex-picker-"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  page.setDefaultTimeout(5000);
  await seedSixFaces(page);
  await page.goto(process.argv[2] ?? "http://localhost:4173/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tab = (name: string) => page.getByRole("tab", { name });
  const menu = (name: string) => page.getByRole("menuitem", { name });
  const close = () => page.locator('dialog [title="Close"]').click();
  const project = async () => (await savedProjects(page))[0];
  const library = async () => (await project()).library;
  await button("Project photos").click();
  await tab("Linked folders").click();
  for (const name of ["Mountains", "Coast"]) {
    const folder = join(tmp, name);
    mkdirSync(join(folder, "summer"), { recursive: true });
    copyFileSync("public/Peak.jpg", join(folder, "summer", "same.jpg"));
    copyFileSync("public/Desert.jpg", join(folder, name + ".jpg"));
    appendFileSync(join(folder, "summer", "same.jpg"), name);
    appendFileSync(join(folder, name + ".jpg"), name);
    await chooseFolder(page, folder, "Link folder");
    await button("Options for " + name).waitFor();
  }
  assert.equal((await library()).length, 6);
  await button("Select Coast.jpg").click();
  const first = page.locator(".pickerSection").first();
  await first.click();
  assert.equal(await first.getAttribute("aria-expanded"), "false");
  await first.click({ delay: 600 });
  await menu("Select all 2 remaining").click();
  await button("Add to project (3)").waitFor();
  await button("Options for Mountains").click();
  await menu("Deselect all").click();
  await button("Add to project (1)").waitFor();
  await first.click();
  await button("Select same.jpg").first().click();
  await button("Add to project (2)").click();
  const added = button("Added same.jpg");
  await added.waitFor();
  assert.equal(await added.getAttribute("aria-description"), "In project · Not placed");
  assert.equal(await button("Select same.jpg").count(), 1);
  assert.equal((await library()).length, 8);
  await button("Options for Mountains").click();
  const fileChooser = page.waitForEvent("filechooser");
  await menu("Refresh folder").click();
  await (await fileChooser).setFiles(join(tmp, "Mountains"));
  await added.waitFor();
  await close();
  await button("Replace").click();
  await button("Use same.jpg").first().waitFor();
  assert.equal(await tab("Linked folders").getAttribute("aria-selected"), "true");
  assert.equal(await button("Link folder").count(), 0);
  await button("Use same.jpg").first().click();
  await page.waitForSelector("#detailPhoto");
  await button("Done").click();
  await page.waitForSelector("#detailPhoto", { state: "detached" });
  assert.equal((await library()).length, 8);
  await button("Project photos").click();
  assert.equal(await added.getAttribute("aria-description"), "Used on active faces");
  await tab("Project photos").click();
  await button("Select").click();
  await button("Select all").click();
  await page.getByText("8 selected", { exact: true }).waitFor();
  await button("Select all unused").click();
  assert.equal(await button("Select Forest.jpg").getAttribute("aria-pressed"), "false");
  assert.equal(await button("Select Coast.jpg").first().getAttribute("aria-pressed"), "true");
  assert.equal(await button("Select same.jpg").getAttribute("aria-pressed"), "false");
  await button("Cancel").click();
  await tab("Linked folders").click();
  await button("Options for Mountains").click();
  await page.keyboard.press("Escape");
  await button("Select Mountains.jpg").click();
  appendFileSync(join(tmp, "Mountains", "summer", "same.jpg"), "changed");
  appendFileSync(join(tmp, "Mountains", "Mountains.jpg"), "changed");
  await button("Options for Mountains").click();
  const replacement = page.waitForEvent("filechooser");
  await menu("Refresh folder").click();
  // Hold a refresh between listing and hashing. An import from the old
  // selection would be cancelled when the refreshed source replaces it.
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    const paused = new Promise<void>((resume) =>
      window.addEventListener("resume-refresh", () => resume(), { once: true }),
    );
    File.prototype.arrayBuffer = async function () {
      if (this.name === "Mountains.jpg") {
        File.prototype.arrayBuffer = read;
        await paused;
        throw new Error("Read failed");
      }
      return read.call(this);
    };
  });
  await (await replacement).setFiles(join(tmp, "Mountains"));
  await page.getByText("Refreshing…").waitFor();
  assert(await button("Add to project (1)").isDisabled());
  await tab("Project photos").click();
  await page.evaluate(() => window.dispatchEvent(new Event("resume-refresh")));
  await page.waitForFunction(() => !document.querySelector(".pickerFooter .primary:disabled"));
  await tab("Linked folders").click();
  await page.getByText(/previous listing is still available/).waitFor();
  assert(await button("Add to project (1)").isEnabled());
  await button("Options for Mountains").click();
  const retry = page.waitForEvent("filechooser");
  await menu("Refresh folder").click();
  await (await retry).setFiles(join(tmp, "Mountains"));
  await button("Add to project (0)").waitFor();
  assert.equal(await added.count(), 0);
  assert.equal(await button("Select same.jpg").count(), 2);
  await button("Options for Mountains").click();
  await menu("Unlink folder").click();
  assert.equal(await page.locator(".pickerSection").count(), 1);
  assert.equal((await library()).length, 8);
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify(localStorage)),
    /Mountains|summer\//,
  );
  await page.reload();
  await button("Project photos").click();
  assert.equal(await tab("Linked folders").getAttribute("aria-selected"), "true");
  assert.equal(await page.locator(".pickerSection").count(), 0);
  assert.equal((await library()).length, 8);
  // A mobile host may support only individual files. Reselecting them must
  // replace the temporary list without touching saved copies.
  await page.evaluate(() => {
    Reflect.deleteProperty(window, "showDirectoryPicker");
  });
  const before = await library();
  const files = page.waitForEvent("filechooser");
  await button("Link folder").click();
  // Simulate a host that reports directory support but supplies flat files.
  const input = (await files).element();
  assert(await input.evaluate((node: HTMLInputElement) => node.webkitdirectory));
  await input.evaluate((node: HTMLInputElement) => {
    node.webkitdirectory = false;
  });
  await input.setInputFiles([
    join(tmp, "Mountains", "Mountains.jpg"),
    join(tmp, "Coast", "Coast.jpg"),
  ]);
  await button("Select Mountains.jpg").click();
  await button("Options for Selected photos").click();
  const cancel = page.waitForEvent("filechooser");
  await menu("Reselect photos").click();
  await (await cancel).element().dispatchEvent("cancel", { bubbles: true });
  await button("Add to project (1)").waitFor();
  await button("Options for Selected photos").click();
  const reselect = page.waitForEvent("filechooser");
  await menu("Reselect photos").click();
  await (await reselect).setFiles([join(tmp, "Coast", "Coast.jpg")]);
  await button("Add to project (0)").waitFor();
  assert.equal(await button("Select Mountains.jpg").count(), 0);
  assert.deepEqual(await library(), before);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
