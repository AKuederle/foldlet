import { design } from "./src/model.ts";
import { geometry, triangleName } from "./src/print.ts";
import { chromium } from "playwright";
import { PDFDocument, PageSizes, PDFArray, PDFRawStream, PDFName, PDFDict } from "pdf-lib";
import { inflateSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype,
      draw = proto.fillText;
    proto.fillText = function (text, x, y, ...rest) {
      if (this.canvas.width === 1600 && this.canvas.height === 780) {
        const { x: u, y: v } = this.getTransform().transformPoint({ x, y });
        const data = this.canvas.dataset;
        data.labels = (data.labels ?? "") + text + " ";
        const color = (x: number, y: number) =>
          Array.from(this.getImageData(x, y, 1, 1).data)
            .slice(0, 3)
            .join(",");
        if (u < 800) {
          if (color(u, v) === "255,229,207") data.backs = (data.backs ?? "") + text + " ";
          if (color(u, v) === "179,53,18") data.pinch = (data.pinch ?? "") + text + " ";
        }
      }
      draw.call(this, text, x, y, ...rest);
    };
  });
  async function checkPairs(n: 3 | 4 | 6) {
    const map = geometry(design(n), n).flat();
    const pairs = map
      .filter((t) => !t.back)
      .map((t) =>
        [
          triangleName(t.pic),
          triangleName(map.find((b) => b.name === t.name[0] + "′" + t.name[1])!.pic),
        ]
          .sort()
          .join("/"),
      )
      .sort();
    for (const [i, row] of (await page.locator(".faceKey tbody tr").all()).entries()) {
      const start = Math.floor(i / 2) * 6;
      assert.deepEqual(
        await row.locator("strong").allTextContents(),
        Array.from(
          { length: Math.min(6, 3 * n - start) },
          (_, j) => String(start + j + 1) + (i % 2 ? "′" : ""),
        ),
      );
    }
    const rows = await page
      .locator(".faceKey tbody tr")
      .evaluateAll((rs) =>
        rs.map((r) => Array.from(r.querySelectorAll("small"), (cell) => cell.textContent)),
      );
    assert.deepEqual(
      rows
        .flatMap((row, i) =>
          i % 2 ? [] : row.map((id, j) => [id, rows[i + 1][j]].sort().join("/")),
        )
        .sort(),
      pairs,
    );
  }
  async function checkDiagram(n: number) {
    const canvas = page.locator(".joinDiagram canvas");
    await canvas.waitFor();
    const ids = ["A3", "A4", "A5", "A6", "A1", "A2"];
    const data = await canvas.evaluate((canvas) => {
      const c = (canvas as HTMLCanvasElement).getContext("2d")!;
      const joins = Array.from({ length: 6 }, (_, i) => {
        const angle = (i * Math.PI) / 3;
        return (
          Array.from(
            c.getImageData(400 + 145 * Math.cos(angle), 390 + 145 * Math.sin(angle), 1, 1).data,
          ).join(",") === "0,103,153,255"
        );
      });
      const { labels, backs, pinch } = (canvas as HTMLCanvasElement).dataset;
      return { labels, backs, pinch, joins };
    });
    assert.deepEqual(
      data.labels
        ?.trim()
        .split(" ")
        .filter((t) => /^A/.test(t)),
      ids,
    );
    assert.deepEqual(
      data.backs
        ?.trim()
        .split(" ")
        .filter((t) => t.startsWith("A")) ?? [],
      n === 3 ? ["A3", "A4", "A1", "A2"] : n === 4 ? ["A3", "A5", "A1"] : [],
    );
    assert.equal(data.pinch?.trim(), "2 4 6");
    assert.deepEqual(data.joins, [true, false, true, false, true, false]);
  }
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
    assert.equal(pdf.getPageCount(), 3 + Math.ceil(prints / 6));
    assert.equal(pdf.getPage(2).node.Annots()?.size(), 2);
    let index = 1;
    for (const [i, p] of pdf.getPages().entries()) {
      const images = p.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
      const count = i < 3 ? (i === 1 ? 3 : 1) : Math.min(6, prints - index + 1);
      assert.equal(images.keys().length, count);

      const streams = p.node.Contents();
      assert(streams instanceof PDFArray);
      const content = inflateSync(streams.lookup(0, PDFRawStream).contents).toString();
      const text = Array.from(content.matchAll(/<([A-F0-9]+)> Tj/g), (m) =>
        new TextDecoder("windows-1252").decode(Buffer.from(m[1], "hex")),
      );
      if (i === 1) {
        const copy = text.join(" ");
        assert(!copy.includes("section A"));
        assert(copy.includes("2 onto 1"));
        assert(copy.includes("5' onto 4'"));
        assert(copy.includes("8 onto 7"));
        continue;
      }
      if (i < 3) {
        const copy = text.join(" ");
        if (i === 0) assert(copy.includes("Front 1 C2 2 C3 3 B1 4 B6 5 A5 6 A6"));
        assert(
          copy.includes(
            i === 0
              ? name === "Taping"
                ? "Cut the triangles"
                : "Cut around the outside"
              : "Open Face C",
          ),
        );
        assert(copy.includes(i === 0 ? (prints === 9 ? "7.5 cm" : "10 cm") : "9' to 1"));
        continue;
      }
      const labels = text.filter((t) => t.startsWith("Print "));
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

    assert.equal(await page.locator(".chainDiagram canvas").count(), 3);
    assert.deepEqual(
      await page
        .locator(".guideSource")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
      [
        "https://flexagon.net/flexagons/trihexaflexagon.pdf",
        "https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf",
      ],
    );
    const rows = page.locator(".faceKey tbody tr");
    assert.equal(await rows.count(), 4);
    assert.deepEqual(await rows.first().locator("th,small").allTextContents(), [
      "Front",
      "C2",
      "C3",
      "B1",
      "B6",
      "A5",
      "A6",
    ]);
    await checkDiagram(3);
    await checkPairs(3);
    const guide = (await page.locator(".guideSteps").allInnerTexts()).join(" ");
    assert(guide.includes("Fold 2 onto 1"));
    if (name === "Folding") {
      assert(guide.includes("flap attached to 1"));
      assert(guide.includes("flap between the two photos at 9′"));
      assert(guide.includes("Check both sides before gluing"));
    } else assert(guide.includes("Tape only 9′ and 1"));
    await page.keyboard.press("Escape");
  }
  for (const n of [4, 6] as const) {
    await page.evaluate((n) => {
      const key = "fotoflex.workspace";
      const [project] = JSON.parse(localStorage[key]);
      while (project.faces.length < n) project.faces.push(project.faces[0]);
      localStorage[key] = JSON.stringify([{ ...project, n, format: 0, diameter: 80 }]);
    }, n);
    await page.reload();
    await page.click("#help");
    await checkDiagram(n);
    await checkPairs(n);
    await page.keyboard.press("Escape");
    for (const name of ["Taping", "Folding"]) {
      await page.getByRole("radio", { name }).click();
      const event = page.waitForEvent("download");
      await page.getByRole("button", { name: "Assembly guide (A4 PDF)", exact: true }).click();
      const file = await event;
      const pdf = await PDFDocument.load(await readFile(await file.path()));
      const streams = pdf.getPage(1).node.Contents();
      assert(streams instanceof PDFArray);
      const content = inflateSync(streams.lookup(0, PDFRawStream).contents).toString();
      const text = Array.from(content.matchAll(/<([A-F0-9]+)> Tj/g), (m) =>
        new TextDecoder("windows-1252").decode(Buffer.from(m[1], "hex")),
      ).join(" ");
      assert(text.includes(n === 4 ? "4' onto 3'" : "2 under 1"));
      assert(text.includes("Start at 1"));
      if (name === "Folding") {
        assert(text.includes(n === 6 ? "Tape 12 to 13" : "Check the chain"));
        assert(!text.includes("Tape 6 to 7"));
      }
      if (process.env.GUIDE_DIR)
        await file.saveAs(process.env.GUIDE_DIR + "/" + name + "-" + n + "faces.pdf");
    }
  }
} finally {
  await browser.close();
}
