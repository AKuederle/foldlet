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
  const last = n === 3 ? "C′3" : "C" + n;
  const b = n === 3 ? "B′" : "B";
  const prep: Step[] = [
    [
      "What you’ll need",
      `Thin paper, scissors, a ruler, a pencil and a glue stick${count > 1 ? " plus narrow, flexible tape" : ""}. Thick photo paper can be hard to fold.`,
    ],
    [
      "Print the photos at actual size",
      fits
        ? `Print ${pages.length} ${pages.length === 1 ? "sheet" : "sheets"} on ${formats[format][0]} paper, single-sided at 100%. Turn off cropping. Before you cut, measure one side of a triangle. It should be ${Number((value / 20).toFixed(3))} cm long.`
        : "Choose a larger paper size or a smaller diameter in Print first.",
    ],
    [
      "Find your first print on the maps",
      "Turn the print to match its map. “Face” matches the editor. A1 and A′1 mark the two sides of one piece. The orange dots show which corners go together. These labels appear only in the guide.",
    ],
  ];
  if (tape)
    prep.push(
      [
        "Cut the triangles",
        `Line up your ruler with two opposite marks. Cut straight across the sheet. Keep the pieces and margins in place for the next cut. You’ll have ${6 * n} triangles in all.`,
      ],
      [
        "Glue the photos back to back",
        `Copy each label and orange dot onto the blank side in pencil. Put A′1 face down and lay A1 face up on top. Line up the marked corners, then glue the blank sides together. Repeat for all ${3 * n} pairs.`,
      ],
      [
        "Make three strips",
        `Once dry, arrange A1 through A${n} as shown above. Leave a tiny gap between neighbours so they can bend. Tape each shared edge on one side only. Leave the blue edges free. Do the same for B and C.`,
      ],
    );
  else
    prep.push(
      [
        "Cut the strips",
        `Cut round the outside of each of the ${2 * count} strips. Keep the flap on ${flap ?? "the end triangle"}. The thin lines between photos are folds. Pencil the labels and dots from the map on the blank backs.`,
      ],
      [
        "Match the two sides",
        "Find the strip with A′1 and lay it photo side down. Place the strip with A1 face up on top. Line up the marked corners and creases. The flap should stick out." +
          (count > 1 ? " Pair up the other strips the same way." : ""),
      ],
      [
        "Leave room for the flap",
        `Leave the end at ${pocket} open like an envelope. The flap needs to slide all the way in. Glue the blank sides together, keeping glue off the flap, the opening and the creases. Let dry flat.`,
      ],
    );
  const chain: Step[] = [
    [
      count === 1 ? "Lay the strip flat" : "Join the strips",
      (n === 3
        ? (count === 3 ? "Turn B over. " : "") + "You should see A1, B′1 and C1. "
        : "Start with A1, B1 and C1 facing up. ") +
        (count === 1
          ? "A, B and C are already connected."
          : `Tape ${count === 3 ? "A" + n + " to " + b + "1 and " : ""}${b}${n} to C1. Line up the orange dots and leave a tiny gap at each join.`) +
        ` Leave the ends at A1 and C${n} open.`,
    ],
    [
      "Start at A1",
      "Bend each crease both ways. Hold A1 still on the table. Each fold takes the rest of the strip with it, including B and C. Always fold from the side now facing you.",
    ],
    [
      "Fold section A",
      n === 3
        ? "Fold A2 on top of A1. Leave the next triangle flat. Look for A′2 and A′3 side by side, with B1 facing up."
        : n === 4
          ? "Fold A2 on top of A1. The strip has flipped over. Fold A′4 on top of A′3. You should see A′2 and A4 side by side."
          : "Fold A2 underneath A1. Fold A′4 on top of A′3. Now fold the A3–A4 pair over the A1–A2 pair along the crease between A2 and A3. Fold A′6 on top of A′5. You should see A3 beside A6.",
    ],
    [
      "Fold section B",
      n === 3
        ? "Hold B1 and fold B2 on top of B1. Let C swing round with B3. Check the picture marked “After folding A and B”."
        : "Hold B1 and repeat the folds you made in A, using the B numbers. Let C swing round with B. Check the picture marked “After folding A and B”.",
    ],
    [
      "Fold section C",
      (n === 3
        ? "Fold C2 on top of C1."
        : "Hold C1 and repeat the same folds with the C numbers.") +
        ` The free edges of ${last} and A1 should now meet to form a hexagon.`,
    ],
  ];
  const folds: Step[] = [
    [
      "Find the last two edges",
      `Turn the hexagon so the gap points right, towards corner 1. At the bottom right, ${n === 6 ? "lift the top two layers together" : "lift A′2"} to uncover A1. Bring ${last} to A1 so their tips meet at the centre.`,
    ],
    tape
      ? [
          "Tape the last join",
          `Tape only ${last} and A1 together along the blue line. Stop just short of the centre. Fold the layers you lifted back into place.`,
        ]
      : [
          "Try the flap without glue",
          `Slide the flap between the two photos at ${pocket === "A1" ? pocket : last}. Hold it there and put the layers you lifted back in place.`,
        ],
    [
      tape ? "Check both sides" : "Check both sides before gluing",
      "Compare the top with Face 1 in the app. Turn it over and compare with Face 2. If a picture is out of place, open the join and check the folds." +
        (tape
          ? ""
          : " When both sides match, pull the flap out, glue both sides of it and slip it back in. Let it dry flat."),
    ],
    [
      "Open Face 3",
      "With Face 1 up, pinch the blue folds at 1, 3 and 5 into ridges. Let the red corners (2, 4 and 6) meet underneath. Pull the three folds apart gently at the centre. Flatten the hexagon to see Face 3.",
    ],
    [
      "If the centre won’t open",
      "Lay the hexagon flat again. Check that no tape or glue is holding two layers together where they should separate. Bend any stiff folds back and forth, then try again.",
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
  "These templates overlap the ends. Your photo strip closes with a flap or tape.",
  "Use the numbers in this guide for your photos.",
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
