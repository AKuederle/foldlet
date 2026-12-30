import { PDFDocument, PageSizes, StandardFonts, rgb } from "pdf-lib";
import type { Project } from "./domain";
import type { Model } from "./model";
import { finishedSize, formats, instructions, sheet } from "./print";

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
  function addPage(heading: string) {
    const page = pdf.addPage(PageSizes.A4);
    function text(s: string, x: number, top: number, size: number, font = body, color = ink) {
      page.drawText(s, { x, y: height - top, size, font, color });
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
    async function map(index: number | "strips", x: number, top: number, w: number, h: number) {
      const canvas = sheet(
        project,
        model,
        120,
        index === "strips" ? "strips" : true,
        typeof index === "number" ? index : 0,
      );
      const image = await pdf.embedJpg(canvas.toDataURL("image/jpeg", 0.92));
      canvas.width = 0;
      const fit = image.scaleToFit(w, h);
      page.drawImage(image, {
        ...fit,
        x: x + (w - fit.width) / 2,
        y: height - top - (h + fit.height) / 2,
      });
    }
    return { text, map };
  }
  const first = addPage("Assemble your flexagon");
  first.text(
    "Strip map    /    White labels show fronts. Shaded labels show backs. Match the orange corners.",
    margin,
    106,
    10,
    body,
    muted,
  );
  await first.map("strips", margin, 116, inner, 232);
  let y = 375;
  for (const [i, [heading, copy]] of instructions(n, printStyle).entries()) {
    first.text(String(i + 1).padStart(2, "0"), margin, y, 12, bold, accent);
    first.text(heading, margin + 27, y, 12, bold);
    y += 16;
    let line = "";
    for (const word of copy.replaceAll("′", "’").split(" ")) {
      const next = line ? line + " " + word : word;
      if (body.widthOfTextAtSize(next, 10.5) > inner - 27) {
        first.text(line, margin + 27, y, 10.5);
        y += 14;
        line = word;
      } else line = next;
    }
    first.text(line, margin + 27, y, 10.5);
    y += 25;
  }
  for (let start = 0; start < pages.length; start += 6) {
    const { text, map } = addPage("Photo print maps");
    text(
      "Use these IDs to pair each front with its back. Keep the pieces in place as you cut.",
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
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}
