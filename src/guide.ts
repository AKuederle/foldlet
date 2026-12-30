import { horizontal, stripStages } from "./strip";
import type { Variant, Project } from "./domain";
import { type Model, point } from "./model";
import { finishedSize, formats, geometry, panelColor, runCount } from "./print";
import { path, projectPanels, triangle } from "./render";

type Step = [string, string];
export function instructions(project: Project) {
  const { n, printStyle, format } = project;
  const { pages, value, fits } = finishedSize(project);
  const tape = printStyle === "taping";
  const count = tape || !fits ? 3 : runCount(pages);
  const flap = pages.flatMap((page) => ("flap" in page && page.flap ? [page.flap.name] : []))[0];
  const pocket = flap?.startsWith("C") ? "A1" : "C" + n;
  const b = n === 3 ? "B′" : "B";
  const prep: Step[] = [
    [
      "Gather your supplies",
      "Use thin, flexible paper, a glue stick or thin double-sided adhesive, narrow flexible tape, a pencil, a ruler and scissors. For straight cuts you can use a craft knife on a cutting mat. Thick card makes the stacks hard to open.",
    ],
    [
      "Check the print scale",
      fits
        ? `Print ${pages.length} photo sheet${pages.length === 1 ? "" : "s"} on ${formats[format][0]} paper, one side only, at 100% without cropping or resizing. Measure one triangle edge before cutting. It should be ${Number((value / 20).toFixed(3))} cm. Use the A4 maps for reference only.`
        : "Select a compatible paper size and diameter in Print before making the photo sheets.",
    ],
    [
      "Read the maps",
      "Match each print to its numbered map and keep the same orientation. White labels mark fronts. Shaded labels with a prime (A′1) mark backs. Orange dots identify matching corners. Keep the pieces in position as you cut.",
    ],
  ];
  if (tape)
    prep.push(
      [
        "Cut the triangles",
        `Align the ruler with opposite ticks. Cut end to end through every shared edge on that line. Keep the sheet and margins in place until you finish all three directions. You should have ${6 * n} loose triangles.`,
      ],
      [
        "Pair the two sides",
        `Lift one triangle at a time. Pencil its ID and dotted corner on the blank side. Turn A′1 face down under A1, match the marked corners and glue the blank sides together. Repeat for all ${3 * n} pairs. Let them dry flat.`,
      ],
      [
        "Tape three strips",
        `Lay out A1 through A${n} as on the strip map, fronts up. Leave a hairline gap. Tape each shared edge separately, stopping short of the tips. Leave the blue ends free. Repeat for B and C. Bend each hinge both ways.`,
      ],
    );
  else {
    prep.push(
      [
        "Cut the strips",
        `Cut around the ${2 * count} printed strips. Keep the outlined glue flap attached to ${flap ?? "the end panel"}. Crease its base and all thin lines between photos both ways. Keep connected sections together.`,
      ],
      [
        "Pair front and reverse",
        "Use the print maps to match each strip with the one carrying the opposite labels. Turn its partner photo side down. Put A1 over A′1 and align all dotted corners and creases. Repeat for any remaining strips.",
      ],
      [
        "Glue blank sides together",
        `Leave the flap dry. At the free edge of ${pocket}, leave a pocket between the photos as deep as the flap. Apply glue thinly, keeping all creases clear. Dry flat. You now have ${count === 1 ? "one double-sided strip" : count + " double-sided strips"}.`,
      ],
    );
  }
  const chain: Step[] = [
    [
      "Make one continuous strip",
      (n === 3
        ? count === 3
          ? "Turn B over so its shaded labels face up between A and C. "
          : "Lay A face up. The shaded B labels should already face up. Keep C front side up. "
        : "Keep A, B and C front side up. ") +
        (count === 1
          ? "The full strip is already connected."
          : `Match orange dots at each blue seam. Tape ${count === 3 ? "A" + n + " to " + b + "1 and " : ""}${b}${n} to C1 edge to edge. Leave a hairline gap.`) +
        ` Keep A1 and C${n} free.`,
    ],
    [
      "Work from A toward C",
      "Pre-crease every hinge both ways. Hold A1 still. Each turn moves the entire remaining tail, including B and C. Over means toward you, under means behind. Keep folded layers loose.",
    ],
    [
      "Fold A",
      n === 3
        ? "Fold 2 over 1. The two Face 3 photos touch inside. Leave 3 beside the pair. A′2 and A′3 face you, and B1 has turned face up."
        : n === 4
          ? "Fold 2 over 1. Fold 4 over 3. The two stacks show A′2 and A4. Keep them side by side."
          : "Fold 2 under 1. Fold 4 over 3. Swing the 3–4 pair over the 1–2 pair at the 2–3 hinge. Fold 6 over 5. Check the stacks from top down (3, 4, 1, 2) and (6, 5).",
    ],
    [
      "Wrap B, then C",
      "Hold B1 and repeat the same numbered folds on B, carrying C. Compare with the second checkpoint. Hold C1 and repeat on C. The strip now wraps around a single center. Its two free edges should meet without twisting.",
    ],
  ];
  const folds: Step[] = [
    [
      "Check the open seam",
      `Rotate the hexagon until the gap points right, toward corner 1. Compare all six visible panels with the diagram. Each pair of wedges should contain ${n === 3 ? "two layers and one layer" : n === 4 ? "two layers each" : "four layers and two layers"}. Count each double-sided triangle as one layer.`,
    ],
    [
      tape ? "Close the loop" : "Test the fit without glue",
      `Join C${n} to A1 along their free blue edges. ${n === 6 ? "Lift A3 and A4 together" : "Lift A2"} to reach A1. Match the orange corners at the center. ${tape ? "Tape across these two edges only, stopping short of both tips." : `Slide the dry flap into the pocket at ${pocket}. Hold the seam closed.`} Lower the layers.`,
    ],
    [
      tape ? "Check both sides" : "Check both sides before gluing",
      "Check Face 1, then turn the hexagon over to check Face 2. If either is wrong, reopen the seam and check the strip diagrams. " +
        (tape
          ? "Every other photo is folded inside."
          : "Once both match, withdraw the flap, glue both sides and tuck it back in. Keep the crease clear. Let dry flat."),
    ],
    [
      "Make the first flex",
      "With Face 1 up, pinch along the lines from the center to corners 2, 4 and 6. Bring these corners together underneath. Ease the three pockets open at the center and flatten the new hexagon to reveal Face 3.",
    ],
    [
      "If it sticks",
      "Do not force it. Check for tape catching a second layer or glue across a hinge. Loosen stiff folds and try again. On later faces, try the other three alternating corners or flip the hexagon over.",
    ],
  ];
  return { prep, chain, folds };
}

// The same initial state and corner numbering drive the interactive preview.
export function joinDiagram(project: Project, model: Model) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 780;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "white";
  c.fillRect(0, 0, canvas.width, canvas.height);
  const pieces = geometry(model, project.n).flat();
  for (const folded of [false, true]) {
    c.save();
    c.translate(folded ? 1200 : 400, 390);
    c.scale(314, 314);
    const { panels, spokes } = projectPanels(model, model.initial, [0, 0], {
      amount: folded ? 0.62 : 0,
      k: 0,
    });
    for (const { pts, pic } of panels) {
      triangle(c, pts, pic, project.faces, 314);
      path(c, pts);
      c.strokeStyle = "white";
      c.lineWidth = 0.012;
      c.stroke();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (let i = 0; i < 6; i++) {
      const [x, y] = spokes[i];
      if (!folded && i % 2 === 0) {
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(x, y);
        c.strokeStyle = "#006799";
        c.lineWidth = 0.032;
        c.stroke();
      }
      if (!folded) {
        const [a, b] = point(i + 0.5);
        c.beginPath();
        c.arc(a * 0.57, b * 0.57, 0.17, 0, 2 * Math.PI);
        const panel = pieces.find(({ pic }) => pic.face === 0 && pic.sector === i)!;
        c.fillStyle = panelColor(panel.back);
        c.fill();
        c.fillStyle = "#262626";
        c.font = "bold .145px sans-serif";
        c.fillText(panel.name, a * 0.57, b * 0.57);
      }
      if (folded && i % 2 === 0) continue;
      c.beginPath();
      c.arc(x * 1.1, y * 1.1, 0.105, 0, 2 * Math.PI);
      c.fillStyle = i % 2 ? "#b33512" : "#454545";
      c.fill();
      c.fillStyle = "white";
      c.font = "bold .135px sans-serif";
      c.fillText(String(i + 1), x * 1.1, y * 1.1);
    }
    c.restore();
  }
  return canvas;
}

export function references(n: Variant) {
  const name = { 3: "trihexaflexagon", 4: "tetrahexaflexagon", 6: "hexahexaflexagon-a" }[n];
  return [
    ["Robin Moseley · " + n + "-face template", "https://flexagon.net/flexagons/" + name + ".pdf"],
    [
      "Think Maths · Strip folding and pinch flex",
      "https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf",
    ],
  ];
}
export const adaptation = [
  "Fotoflex replaces the overlapping end triangles with a tucked glue flap for Folding or a tape hinge for Taping.",
  "Follow the fotoflex panel IDs and fold order above.",
];
export function chainDiagrams(project: Project, model: Model) {
  const n = project.n;
  return stripStages(n, model.initial)
    .slice(0, 3)
    .map((stage, index) => {
      const { items, width, height } = horizontal(stage);
      const canvas = document.createElement("canvas");
      const scale = 220;
      canvas.width = Math.ceil((width + 0.14) * scale);
      canvas.height = Math.ceil((height + 0.14) * scale);
      const c = canvas.getContext("2d")!;
      c.fillStyle = "white";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.scale(scale, scale);
      c.translate(0.07, 0.07);
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (const [i, t] of [...items.entries()].sort((a, b) => a[1].layer - b[1].layer)) {
        path(c, t.pts);
        c.fillStyle = "white";
        c.fill();
        triangle(c, t.pts, model.pictures[t.id * t.sign], project.faces, scale);
        path(c, t.pts);
        c.strokeStyle = "#444";
        c.lineWidth = 0.012;
        c.stroke();
        const x = t.pts.reduce((a, p) => a + p[0] / 3, 0),
          y = t.pts.reduce((a, p) => a + p[1] / 3, 0);
        c.beginPath();
        c.arc(x, y, 0.21, 0, 2 * Math.PI);
        c.fillStyle = panelColor(t.back);
        c.fill();
        c.fillStyle = "#151515";
        c.font = "bold .185px sans-serif";
        c.fillText("ABC"[Math.floor(i / n)] + (t.back ? "′" : "") + ((i % n) + 1), x, y);
      }
      for (const [i, t] of items.entries()) {
        if (i % n !== 0 && i !== items.length - 1) continue;
        const a = t.pts[0],
          b = t.pts[i % n === 0 ? 1 : 2];
        c.beginPath();
        c.moveTo(...a);
        c.lineTo(...b);
        c.strokeStyle = "#006799";
        c.lineWidth = 0.04;
        c.stroke();
        c.beginPath();
        c.arc(...a, 0.05, 0, 2 * Math.PI);
        c.fillStyle = "#ff5429";
        c.fill();
      }
      canvas.setAttribute("aria-label", chainCaptions[index]);
      return canvas;
    });
}
export const chainCaptions = ["One continuous strip", "After folding A", "After folding A and B"];
