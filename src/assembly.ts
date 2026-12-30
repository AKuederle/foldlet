import {
  type PDFImage,
  PDFName,
  PDFString,
  PDFDocument,
  PageSizes,
  StandardFonts,
  rgb,
} from "pdf-lib";
import type { Project } from "./domain";
import type { Model } from "./model";
import {
  instructions,
  joinDiagram,
  chainDiagrams,
  tileList,
  tileListHint,
  tilePhoto,
  guideLegend,
  legendIcon,
  chainCaptions,
  references,
  adaptation,
} from "./guide";
import { finishedSize, formats, sheet } from "./print";

export async function assemblyPdf(project: Project, model: Model) {
  const pdf = await PDFDocument.create();
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = PageSizes.A4;
  const margin = 36,
    inner = width - margin * 2;
  const { n, printStyle, format } = project;
  const { pages, value } = finishedSize(project);
  const style = printStyle === "taping" ? "Taping" : "Folding";
  const title =
    style +
    " · " +
    n +
    " faces · " +
    Number((value / 10).toFixed(2)) +
    " cm · " +
    formats[format][0];
  pdf.setTitle(project.name + " — " + style + " assembly guide");
  const ink = rgb(0.13, 0.13, 0.12),
    muted = rgb(0.35, 0.35, 0.33),
    accent = rgb(0.69, 0.2, 0.04);
  async function embed(canvas: HTMLCanvasElement) {
    const image = await pdf.embedJpg(canvas.toDataURL("image/jpeg", 0.92));
    canvas.width = 0;
    return image;
  }
  function addPage(heading: string) {
    const page = pdf.addPage(PageSizes.A4);
    function text(s: string, x: number, top: number, size: number, font = body, color = ink) {
      page.drawText(s.replaceAll("′", "'"), { x, y: height - top, size, font, color });
    }
    text("fotoflex", margin, 45, 14, bold, accent);
    text(title, width - margin - body.widthOfTextAtSize(title, 10), 45, 10, body, muted);
    text(heading, margin, 82, 23, bold);
    text(
      "Assembly reference only   /   Print photos separately at actual size",
      margin,
      height - 34,
      9,
      body,
      muted,
    );
    text(String(pdf.getPageCount()), width - margin - 10, height - 34, 10, bold);
    async function map(
      index: number | "join" | PDFImage,
      x: number,
      top: number,
      w: number,
      h: number,
    ) {
      const image =
        typeof index === "number"
          ? await embed(sheet(project, model, 120, true, index))
          : index === "join"
            ? await embed(joinDiagram(project, model))
            : index;
      const fit = image.scaleToFit(w, h);
      page.drawImage(image, {
        ...fit,
        x: x + (w - fit.width) / 2,
        y: height - top - (h + fit.height) / 2,
      });
    }
    return { text, map, page };
  }
  const { prep, chain, folds, pairCaption, orientation } = instructions(project, model);
  const views = await Promise.all(chainDiagrams(project, model).map(embed));
  for (const [heading, caption, diagram, steps] of [
    ["Guide to the markings", "Print maps start on page 4. " + orientation, "pairs", prep],
    [
      "Fold the chain",
      "Start on the left. Carry the entire free end with each fold.",
      "chain",
      chain,
    ],
    ["Close the loop", pairCaption, "join", folds],
  ] as const) {
    const { text, map, page } = addPage(heading);
    const legend = diagram === "pairs" ? guideLegend(printStyle) : [];
    const shift = (legend.length / 2) * 22 + (legend.length ? 8 : 0);
    for (const [i, [mark, description]] of legend.entries()) {
      const x = margin + (i % 2) * (inner / 2 + 4),
        top = 94 + Math.floor(i / 2) * 22;
      await map(await embed(legendIcon(mark)), x, top, 36, 18);
      text(description, x + 41, top + 12, 9.5);
    }
    text(caption, margin, 106 + shift, 10, body, muted);
    if (diagram === "pairs") {
      for (const i of [0, 1]) {
        const top = 117 + shift + i * 100;
        chainCaptions[i]
          .split(" ")
          .forEach((word, line) => text(word, margin, top + 45 + line * 13, 11, bold));
        await map(views[i], margin + 45, top, inner - 45, 98);
      }
    } else if (diagram === "chain") {
      for (const i of [0, 2, 3]) {
        const x = margin + (i === 3 ? inner / 2 : 0),
          top = i === 0 ? 135 : 318;
        text(chainCaptions[i], x, top, 11, bold);
        await map(views[i], x, top + 7, i ? inner / 2 - 8 : inner, 148);
      }
    } else await map(diagram, margin, 116, inner, 248);
    let y = diagram === "join" ? 393 : diagram === "chain" ? 510 : 337 + shift;
    const size = 10.5;
    for (const [i, [step, copy]] of steps.entries()) {
      text(String(i + 1).padStart(2, "0"), margin, y, 12, bold, accent);
      text(step, margin + 27, y, 12, bold);
      y += 16;
      let line = "";
      for (const word of copy.split(" ")) {
        const next = line ? line + " " + word : word;
        if (body.widthOfTextAtSize(next.replaceAll("′", "'"), size) > inner - 27) {
          text(line, margin + 27, y, size);
          y += 14;
          line = word;
        } else line = next;
      }
      text(line, margin + 27, y, size);
      y += diagram === "pairs" ? 20 : 23;
    }
    if (diagram === "join") {
      text("Folding references", margin, 686, 12, bold);
      text(adaptation[0], margin, 703, 9, body, muted);
      text(adaptation[1], margin, 716, 9, body, muted);
      const links = references(n).map(([label, url], i) => {
        const top = 738 + i * 33;
        text(label, margin, top, 10, bold);
        text(url, margin, top + 12, 9, body, rgb(0, 0.34, 0.54));
        return pdf.context.register(
          pdf.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Rect: [
              margin,
              height - top - 15,
              margin + body.widthOfTextAtSize(url, 9),
              height - top + 10,
            ],
            Border: [0, 0, 0],
            A: { S: "URI", URI: PDFString.of(url) },
          }),
        );
      });
      page.node.set(PDFName.of("Annots"), pdf.context.obj(links));
    }
  }
  for (let start = 0; start < pages.length; start += 6) {
    const { text, map } = addPage("Photo print maps");
    text(
      "Copy the numbers and prime marks before cutting. Keep the pieces in place as you cut.",
      margin,
      106,
      10,
      body,
      muted,
    );
    const count = Math.min(6, pages.length - start);
    const cols = count <= 3 ? 1 : 2;
    const cellWidth = inner / cols,
      cellHeight = 645 / Math.ceil(count / cols);
    for (let j = 0; j < count; j++) {
      const x = margin + (j % cols) * cellWidth,
        top = 140 + Math.floor(j / cols) * cellHeight;
      text("Print " + (start + j + 1) + " of " + pages.length, x, top, 11, bold);
      await map(start + j, x, top + 6, cellWidth - 6, cellHeight - 30);
    }
  }
  const { text, map } = addPage("Tile list");
  text(tileListHint(project), margin, 106, 10, body, muted);
  const tiles = tileList(model, project);
  const rowHeight = 665 / Math.ceil(tiles.length / 4);
  const photoWidth = Math.min(88, (rowHeight - 9) / 0.87);
  for (const [i, { pic, number, face }] of tiles.entries()) {
    const x = margin + (i % 4) * (inner / 4) + (i % 4 >= 2 ? 8 : 0);
    const top = 121 + Math.floor(i / 4) * rowHeight;
    await map(await embed(tilePhoto(project, pic)), x, top, photoWidth, rowHeight);
    text(number, x + photoWidth + 6, top + rowHeight / 2, 14, bold);
    text(face, x + photoWidth + 6, top + rowHeight / 2 + 15, 10, body, muted);
  }
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}
