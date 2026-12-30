import { chromium } from "playwright";
import { PDFDocument, PageSizes } from "pdf-lib";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(5000);
  await page.goto(process.argv[2] ?? "http://localhost:4173/");
  await page.getByRole("button", { name: "Open example" }).click();
  await page.getByRole("link", { name: "Print", exact: true }).click();
  for (const name of ["Taping", "Folding"]) {
    await page.getByRole("radio", { name }).click();
    const event = page.waitForEvent("download");
    await page.getByRole("button", { name: "Assembly guide (A4 PDF)", exact: true }).click();
    const file = await event;
    assert(file.suggestedFilename().endsWith(name.toLowerCase() + "-assembly.pdf"));
    const pdf = await PDFDocument.load(await readFile(await file.path()));
    assert.equal(pdf.getPageCount(), 2);
    for (const p of pdf.getPages()) assert.deepEqual([p.getWidth(), p.getHeight()], PageSizes.A4);
    if (process.env.GUIDE_DIR) await file.saveAs(process.env.GUIDE_DIR + "/" + name + ".pdf");
    await page.click("#help");
    await page.waitForSelector("#diagram canvas");
    assert.equal(await page.locator("#stripMap canvas").count(), name === "Taping" ? 1 : 0);
    await page.keyboard.press("Escape");
  }
} finally {
  await browser.close();
}
