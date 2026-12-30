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
      if (/^\d+′?$/.test(text)) {
        const { e, f } = this.getTransform();
        this.canvas.dataset.centers = (this.canvas.dataset.centers ?? "") + e + "," + f + " ";
      }
      this.canvas.dataset.codes = (this.canvas.dataset.codes ?? "") + text + " ";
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
  async function checkSides(n: number, tape: boolean) {
    const legend = page.locator(".assemblyLegend");
    assert.equal(await legend.locator("canvas").count(), tape ? 8 : 10);
    assert((await legend.innerText()).includes("centre of the face"));
    const canvases = page.locator(".chainSides canvas");
    await canvases.first().waitFor();
    assert.equal(
      await page.locator(".chainSides").evaluate((el) => el.previousElementSibling?.textContent),
      n === 3 && tape
        ? "Both 1 and 1′ start photo side up. Folding brings their blank backs together."
        : "Flip the chain top to bottom to check the other side.",
    );
    assert.deepEqual(await page.locator(".chainSides figcaption").allTextContents(), [
      "Before folding",
      "Flip over",
    ]);
    const codes = await canvases.evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-codes")!.trim().split(" ")),
    );
    assert.equal(codes.length, 2);
    const [front, back] = await canvases.evaluateAll((items) =>
      items.map((item) => ({
        height: (item as HTMLCanvasElement).height,
        points: item
          .getAttribute("data-centers")!
          .trim()
          .split(" ")
          .map((p) => p.split(",").map(Number)),
      })),
    );
    assert.equal(front.points.length, 3 * n + Number(tape));
    for (const [i, [x, y]] of front.points.entries()) {
      const [u, v] = back.points[i];
      assert(Math.abs(x - u) < 1 && Math.abs(y + v - front.height) < 1);
    }
    for (const [side, labels] of codes.entries()) {
      assert.equal(labels.length, 2 * (3 * n + Number(tape)));
      for (let i = 0; i < 3 * n; i++)
        assert.equal(labels[2 * i], String(i + 1) + (side && (!tape || i !== 0) ? "′" : ""));
      if (tape) {
        assert.equal(labels.at(-2), "1′");
        assert.equal(labels[1] === "blank", side === 1);
        assert.equal(labels.at(-1) === "blank", n === 3 ? side === 1 : side === 0);
      }
    }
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
      const count =
        i < 3
          ? i === 1
            ? 3
            : i === 0
              ? name === "Taping"
                ? 10
                : 12
              : 1
          : Math.min(6, prints - index + 1);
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
        if (i === 0) {
          assert(copy.includes("Guide to the markings"));
          assert(copy.includes("Match ringed dots"));
          assert(copy.includes("The arc marks"));
          assert(copy.includes("Before folding Flip over"));
          assert.equal(copy.includes("Both 1 and 1' start photo side up"), name === "Taping");
        }
        if (i === 0 && name === "Taping") assert(copy.includes("Keep 1 and 1' separate"));
        assert(
          copy.includes(
            i === 0
              ? name === "Taping"
                ? "Cut the triangles"
                : "Cut around the outside"
              : "Open Face C",
          ),
        );
        assert(
          copy.includes(
            i === 0
              ? prints === 9
                ? "7.5 cm"
                : "10 cm"
              : name === "Taping"
                ? "Glue 1 to 1'"
                : "9' to 1",
          ),
        );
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

    assert.equal(await page.locator(".chainDiagram canvas").count(), 4);
    assert.deepEqual(
      await page
        .locator(".guideSource")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
      [
        "https://flexagon.net/flexagons/trihexaflexagon.pdf",
        "https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf",
      ],
    );
    await checkDiagram(3);
    await checkSides(3, name === "Taping");
    assert.equal(await page.locator(".faceKey").count(), 0);
    const guide = (await page.locator(".guideSteps").allInnerTexts()).join(" ");
    assert(guide.includes("Fold 2 onto 1"));
    if (name === "Folding") {
      assert(guide.includes("flap attached to 1"));
      assert(guide.includes("flap between the two photos at 9′"));
      assert(guide.includes("Check both sides before gluing"));
    } else assert(guide.includes("Glue 1 to 1′"));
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

    await page.keyboard.press("Escape");
    for (const name of ["Taping", "Folding"]) {
      await page.getByRole("radio", { name }).click();
      await page.click("#help");
      await checkSides(n, name === "Taping");
      await page.keyboard.press("Escape");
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
