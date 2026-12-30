import { chromium } from "playwright";
import { PDFDocument, PageSizes, PDFArray, PDFRawStream, PDFName, PDFDict } from "pdf-lib";
import { inflateSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(5000);
  await page.goto(process.argv[2] ?? "http://localhost:4173/");
  await page.getByRole("button", { name: "Open example" }).click();
  await page.getByRole("link", { name: "Print", exact: true }).click();
  for (const [name, prints] of [
    ["Taping", 3],
    ["Folding", 3],
    ["Taping", 9],
  ] as const) {
    if (prints === 9) {
      await page.getByRole("radio", { name: "15 cm" }).click();
      await page.locator("#layout-format").selectOption("7");
    }
    await page.getByRole("radio", { name }).click();
    const event = page.waitForEvent("download");
    await page.getByRole("button", { name: "Assembly guide (A4 PDF)", exact: true }).click();
    const file = await event;
    assert(file.suggestedFilename().endsWith(name.toLowerCase() + "-assembly.pdf"));
    const pdf = await PDFDocument.load(await readFile(await file.path()));
    assert.equal(pdf.getPageCount(), 1 + Math.ceil(prints / 6));
    let index = 1;
    for (const [i, p] of pdf.getPages().entries()) {
      const images = p.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
      const count = i === 0 ? 1 : Math.min(6, prints - index + 1);
      assert.equal(images.keys().length, count);
      if (!i) continue;
      const streams = p.node.Contents();
      assert(streams instanceof PDFArray);
      const content = inflateSync(streams.lookup(0, PDFRawStream).contents).toString();
      const labels = Array.from(content.matchAll(/<([A-F0-9]+)> Tj/g), (m) =>
        Buffer.from(m[1], "hex").toString(),
      ).filter((t) => t.startsWith("Print "));
      assert.deepEqual(
        labels,
        Array.from({ length: count }, () => "Print " + index++ + " of " + prints),
      );
    }
    assert.equal(index, prints + 1);
    for (const p of pdf.getPages()) assert.deepEqual([p.getWidth(), p.getHeight()], PageSizes.A4);
    if (process.env.GUIDE_DIR)
      await file.saveAs(process.env.GUIDE_DIR + "/" + name + prints + ".pdf");
    await page.click("#help");
    await page.waitForSelector("#diagram canvas");
    assert.equal(await page.locator("#stripMap canvas").count(), name === "Taping" ? 1 : 0);
    await page.keyboard.press("Escape");
  }
} finally {
  await browser.close();
}
