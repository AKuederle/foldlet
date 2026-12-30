import { design } from "./src/model.ts";
import { flatStrip } from "./src/strip.ts";
function expectedTiles(n: 3 | 4 | 6, tape: boolean) {
  const model = design(n);
  return flatStrip(n, model.initial).flatMap(({ id, sign }, i) =>
    [sign, -sign].map((side, j) => {
      const pic = model.pictures[id * side];
      return {
        number: tape && i === 0 && j === 1 ? String(3 * n + 1) : String(i + 1) + (j ? "′" : ""),
        face: "ABCDEF"[pic.face] + (((pic.sector + 2) % 6) + 1),
        top: pic.uv[0],
      };
    }),
  );
}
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
    const transform = proto.transform;
    proto.transform = function (a, b, c, d, e, f) {
      this.canvas.dataset.mapping = [a, b, c, d, e, f].join(",");
      transform.call(this, a, b, c, d, e, f);
    };
    const arc = proto.arc;
    proto.arc = function (x, y, r, start, end, ccw) {
      if (Math.abs(end - start - Math.PI / 3) < 1e-6) this.canvas.dataset.arc = "yes";
      if (end - start === Math.PI * 2 && x === 0.5 && y < 0.2) this.canvas.dataset.dot = "yes";
      arc.call(this, x, y, r, start, end, ccw);
    };
    proto.fillText = function (text, x, y, ...rest) {
      if (/^\d+′?$/.test(text)) {
        const { e, f } = this.getTransform();
        this.canvas.dataset.centers = (this.canvas.dataset.centers ?? "") + e + "," + f + " ";
      }
      this.canvas.dataset.codes = (this.canvas.dataset.codes ?? "") + text + " ";
      draw.call(this, text, x, y, ...rest);
    };
  });
  async function checkSides(n: 3 | 4 | 6, tape: boolean) {
    const list = page.locator(".assemblyTiles");
    assert.equal(await list.locator("canvas[data-dot][data-arc]").count(), 6 * n);
    const tiles = expectedTiles(n, tape);
    assert.deepEqual(
      await list.locator("strong").allTextContents(),
      tiles.map((t) => t.number),
    );
    assert.deepEqual(
      await list.locator("small").allTextContents(),
      tiles.map((t) => t.face),
    );
    const mappings = await list
      .locator("canvas")
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-mapping")!.split(",").map(Number)),
      );
    for (const [i, [a, b, c, d, e, f]] of mappings.entries()) {
      const [x, y] = tiles[i].top;
      assert(a * d - b * c > 0, "tile must not be reflected");
      assert(
        Math.abs(a * x + c * y + e - 0.5) < 1e-6 && Math.abs(b * x + d * y + f) < 1e-6,
        "alignment corner must point up",
      );
    }
    assert.equal(await list.locator("canvas[data-codes]").count(), 0);
    assert(await list.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (tape) {
      const guide = (await page.locator(".guideSteps").allInnerTexts()).join(" ");
      assert(guide.includes(`1 and ${3 * n + 1} have no matching backs`));
      assert(guide.includes(`Glue 1 to ${3 * n + 1}`));
      assert(!/\b1′/.test(guide));
    }
    const legend = page.locator(".assemblyLegend");
    assert.equal(await legend.locator("canvas").count(), tape ? 6 : 8);
    assert((await legend.innerText()).includes("centre of the face"));
    const canvases = page.locator(".chainSides canvas");
    await canvases.first().waitFor();
    assert.equal(
      await page.locator(".chainSides").evaluate((el) => el.previousElementSibling?.textContent),
      n === 3 && tape
        ? "Both 1 and 10 start photo side up. Folding brings their blank backs together."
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
        assert.equal(labels.at(-2), String(3 * n + 1));
        assert.equal(labels[1] === "blank", side === 1);
        assert.equal(labels.at(-1) === "blank", n === 3 ? side === 1 : side === 0);
      }
    }
  }
  async function checkDiagram(tape: boolean) {
    const canvas = page.locator(".joinDiagram canvas");
    const codes = (await canvas.getAttribute("data-codes"))!.trim().split(" ");
    const positions = (await canvas.getAttribute("data-centers"))!.trim().split(" ");
    const ids = codes.filter((code) => /^[AB]\d$/.test(code));
    assert.equal(new Set(ids).size, 12);
    for (const [i, id] of ids.entries()) {
      const [x, y] = positions[i].split(",").map(Number);
      const angle = ((Number(id[1]) - 2.5) * Math.PI) / 3;
      const radius = 350 / Math.sqrt(3);
      assert(Math.abs(x - (id[0] === "A" ? 400 : 1200) - radius * Math.cos(angle)) < 1);
      assert(Math.abs(y - 365 - radius * Math.sin(angle)) < 1);
    }
    const seams = await canvas.evaluate((node) => {
      const c = (node as HTMLCanvasElement).getContext("2d")!;
      return [400, 1200].map(
        (cx) => Array.from(c.getImageData(cx + 160, 365, 1, 1).data).join(",") === "0,103,153,255",
      );
    });
    assert.deepEqual(seams, [!tape, false]);
    assert(!(await page.locator(".guideSteps").allInnerTexts()).join(" ").includes("Open Face C"));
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
    assert.equal(pdf.getPageCount(), 4 + Math.ceil(prints / 6));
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
                ? 8
                : 10
              : 1
          : Math.min(6, prints - index + 1);
      if (i === pdf.getPageCount() - 1) {
        assert.equal(images.keys().length, 18);
      } else assert.equal(images.keys().length, count);

      const streams = p.node.Contents();
      assert(streams instanceof PDFArray);
      const content = inflateSync(streams.lookup(0, PDFRawStream).contents).toString();
      const text = Array.from(content.matchAll(/<([A-F0-9]+)> Tj/g), (m) =>
        new TextDecoder("windows-1252").decode(Buffer.from(m[1], "hex")),
      );
      if (i === pdf.getPageCount() - 1) {
        assert.deepEqual(
          text.slice(-36),
          expectedTiles(3, name === "Taping").flatMap(({ number, face }) => [
            number.replace("′", "'"),
            face,
          ]),
        );
        continue;
      }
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
          assert.equal(copy.includes("Both 1 and 10 start photo side up"), name === "Taping");
        }
        if (i === 0 && name === "Taping") assert(copy.includes("Keep 1 and 10 separate"));
        assert(
          copy.includes(
            i === 0
              ? name === "Taping"
                ? "Cut the triangles"
                : "Cut around the outside"
              : "Close the loop",
          ),
        );
        assert(
          copy.includes(
            i === 0
              ? prints === 9
                ? "7.5 cm"
                : "10 cm"
              : name === "Taping"
                ? "Glue 1 to 10"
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
    await checkDiagram(name === "Taping");
    await checkSides(3, name === "Taping");
    assert.equal(await page.locator(".faceKey").count(), 0);
    const guide = (await page.locator(".guideSteps").allInnerTexts()).join(" ");
    assert(guide.includes("Fold 2 onto 1"));
    if (name === "Folding") {
      assert(guide.includes("flap attached to 1"));
      assert(guide.includes("flap between the two photos at 9′"));
      assert(guide.includes("Check both sides before gluing"));
    } else assert(guide.includes("Glue 1 to 10"));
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

    await page.keyboard.press("Escape");
    for (const name of ["Taping", "Folding"]) {
      await page.getByRole("radio", { name }).click();
      await page.click("#help");
      await checkDiagram(name === "Taping");
      await checkSides(n, name === "Taping");
      await page.keyboard.press("Escape");
      const event = page.waitForEvent("download");
      await page.getByRole("button", { name: "Assembly guide (A4 PDF)", exact: true }).click();
      const file = await event;
      const pdf = await PDFDocument.load(await readFile(await file.path()));
      assert.equal(
        pdf.getPages().at(-1)!.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).keys()
          .length,
        6 * n,
      );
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
