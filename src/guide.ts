import { flatStrip, horizontal, stripStages } from "./strip";
import type { Variant, Project } from "./domain";
import { type Model, point } from "./model";
import {
  finishedSize,
  formats,
  geometry,
  pieceNumbers,
  sideBadge,
  runCount,
  triangleName,
} from "./print";
import { path, projectPanels, triangle } from "./render";

type Step = [string, string];
export function instructions(project: Project, model: Model) {
  const { n, printStyle, format } = project;
  const { pages, value, fits } = finishedSize(project);
  const tape = printStyle === "taping";
  const count = tape || !fits ? 3 : runCount(pages);
  const pieces = geometry(model, n).flat();
  const flapId = pages.flatMap((page) => ("flap" in page && page.flap ? [page.flap.name] : []))[0];
  const flap = pieces.find((t) => t.name === flapId);
  const numbers = pieceNumbers(model, n);
  const pairs = flatStrip(n, model.initial).map(({ id, sign }) => [
    model.pictures[id * sign],
    model.pictures[-id * sign],
  ]);
  const first = "1",
    reverse = "1′";
  const last = numbers.get(pairs.at(-1)![n === 3 ? 1 : 0])!;
  const pocket = flapId?.startsWith("C") ? first : last;
  const rows = [];
  for (let i = 0; i < pairs.length; i += 6) {
    const group = pairs.slice(i, i + 6);
    for (const side of [0, 1])
      rows.push(
        group.map((pair) => ({ number: numbers.get(pair[side])!, face: triangleName(pair[side]) })),
      );
  }
  const prep: Step[] = [
    [
      "What you’ll need",
      `Thin paper, scissors, a ruler, removable paper labels and a glue stick${count > 1 ? " plus narrow, flexible tape" : ""}. Thick photo paper can be hard to fold.`,
    ],
    [
      "Print the photos at actual size",
      fits
        ? `Print ${pages.length} ${pages.length === 1 ? "sheet" : "sheets"} on ${formats[format][0]} paper, single-sided at 100%. Turn off cropping. Before you cut, measure one side of a triangle. It should be ${Number((value / 20).toFixed(3))} cm long.`
        : "Choose a larger paper size or a smaller diameter in Print first.",
    ],
    [
      "1 and 1′ are the two sides of one triangle",
      "Match each print to its map. Label each photo with its large number, including the prime mark on backs. Mark corners shown in orange. The small code A3 means triangle 3 on Face A.",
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
        `Match each number with its primed partner. Put ${reverse} face down and lay ${first} face up on top. Line up the marked corners, then glue the blank sides together. Repeat for all ${3 * n} pairs.`,
      ],
      [
        "Tape one continuous chain",
        `Once dry, lay the pieces out as shown in “One continuous chain”, starting with ${first} face up. Leave a tiny gap at each joint. Tape each shared edge on one side, stopping short of the corners. Leave the two ends free.`,
      ],
    );
  else
    prep.push(
      [
        "Cut around the outside",
        `Keep the flap attached to ${flap ? numbers.get(flap.pic) : "the end triangle"}. Leave connected triangles together. Crease the thin lines between them both ways.`,
      ],
      [
        "Match the two sides",
        `Lay the piece with ${reverse} photo side down. Place the piece with ${first} face up on top. Line up the marked corners and creases. Check each pair below before gluing.`,
      ],
      [
        "Leave room for the flap",
        `Leave the end at ${pocket} open like an envelope. The flap needs to slide all the way in. Glue the blank sides together, keeping glue off the flap, the opening and the creases. Let dry flat.`,
      ],
    );
  const joins = [n, 2 * n].slice(3 - count).map((i) => i + " to " + (i + 1));
  const chain: Step[] = [
    [
      tape || !joins.length ? "Check the chain" : "Join the pieces",
      `Match the top picture, starting at ${first} on the left. ` +
        (!tape && joins.length ? `Tape ${joins.join(" and ")} edge to edge. ` : "") +
        "Leave both ends free.",
    ],
    [
      `Start at ${first}`,
      "Bend each crease both ways. Keep the left end on the table. Each fold moves everything to the right of that crease. Read the labels on the side now facing you.",
    ],
  ];
  for (const [j, stage] of stripStages(n, model.initial).slice(0, 3).entries()) {
    const labels = stage
      .slice(j * n, j * n + n)
      .map(({ id, sign }) => [
        numbers.get(model.pictures[id * sign])!,
        numbers.get(model.pictures[-id * sign])!,
      ]);
    const [[a], [b], [, c], [d, underD] = [], [, e] = [], [, f] = []] = labels;
    const move =
      n === 6
        ? `Tuck ${b} under ${a}. Fold ${underD} onto ${c}. Fold the pair showing ${d} onto ${a}. Fold ${f} onto ${e}.`
        : `Fold ${b} onto ${a}. ` +
          (n === 4 ? `Fold ${underD} onto ${c}.` : `Leave ${c} flat beside the pair.`);
    chain.push([`Fold at ${a}`, move + (j === 2 ? ` The ends should now meet.` : "")]);
  }
  const folds: Step[] = [
    [
      "Find the last two edges",
      `Turn the hexagon so the gap points right, towards corner 1. At the bottom right, ${n === 6 ? "lift the top two layers together" : `lift 2′`} to uncover ${first}. Bring ${last} to ${first} so their tips meet at the centre.`,
    ],
    tape
      ? [
          "Tape the last join",
          `Tape only ${last} and ${first} together along the blue line. Stop just short of the centre. Fold the layers you lifted back into place.`,
        ]
      : [
          "Try the flap without glue",
          `Slide the flap between the two photos at ${pocket}. Hold it there and put the layers you lifted back in place.`,
        ],
    [
      tape ? "Check both sides" : "Check both sides before gluing",
      "Peel off the labels as you check each face. Compare the top with Face A in the app. Turn it over and compare with Face B. If a picture is out of place, open the join and check the folds." +
        (tape
          ? ""
          : " When both sides match, pull the flap out, glue both sides of it and slip it back in. Let it dry flat."),
    ],
    [
      "Open Face C",
      "With Face A up, pinch the blue folds at corners 1, 3 and 5 into ridges. Let the red corners (2, 4 and 6) meet underneath. Pull the three folds apart gently at the centre. Flatten to see Face C. Remove any remaining labels as you flex.",
    ],
    [
      "If the centre won’t open",
      "Lay the hexagon flat again. Check that no tape or glue is holding two layers together where they should separate. Bend any stiff folds back and forth, then try again.",
    ],
  ];
  return { prep, chain, folds, rows };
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
  const numbers = pieceNumbers(model, project.n);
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
        const panel = pieces.find(({ pic }) => pic.face === 0 && pic.sector === i)!;
        sideBadge(c, a * 0.57, b * 0.57, numbers.get(panel.pic)!, panel.pic);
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
  "These templates overlap the ends. Your chain closes with a flap or tape.",
  "Large numbers identify pieces. Small codes identify the photos in the editor.",
];
export function chainDiagrams(project: Project, model: Model) {
  const n = project.n;
  const numbers = pieceNumbers(model, n);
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
      for (const t of [...items].sort((a, b) => a.layer - b.layer)) {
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
        const pic = model.pictures[t.id * t.sign];
        sideBadge(c, x, y, numbers.get(pic)!, pic);
      }
      for (const [i, t] of items.entries()) {
        if (index === 0 && project.printStyle === "taping" && i > 0 && i < items.length - 1) {
          const [a, b, d] = t.pts;
          c.beginPath();
          c.arc(
            a[0] * 0.9 + (b[0] + d[0]) * 0.05,
            a[1] * 0.9 + (b[1] + d[1]) * 0.05,
            0.038,
            0,
            Math.PI * 2,
          );
          c.fillStyle = "#ff5429";
          c.fill();
        }
        if (i !== 0 && i !== items.length - 1) continue;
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
export const chainCaptions = ["One continuous chain", "After step 3", "After step 4"];
