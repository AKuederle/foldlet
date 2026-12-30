import { horizontal, stripStages, tapeChain } from "./strip";
import type { Variant, Project } from "./domain";
import { type Model, point } from "./model";
import {
  alignmentDot,
  faceArc,
  cornerMarks,
  finishedSize,
  formats,
  geometry,
  pieceNumbers,
  sideBadge,
  runCount,
} from "./print";
import { path, projectPanels, triangle } from "./render";

export function guideLegend(style: Project["printStyle"]) {
  const tape = style === "taping";
  return [
    ["1 / 1′", "1 and 1′ are two sides of the same piece"],
    ["A3", "A3 means Face A, triangle 3 in the editor"],
    ["dot", "Match ringed dots when gluing both sides"],
    ["arc", "The arc marks the tip at the centre of the face"],
    ...(tape
      ? [
          ["blank", "Unprinted side of an end piece"],
          ["ticks", "Cut between matching ruler marks"],
        ]
      : [
          ["fold", "Fold along thin lines. Keep triangles attached."],
          ["end", "Thick line at the end of a piece to join"],
          ["flap", "Keep the glue flap attached"],
          ["cut", "Cut around the outside of each piece"],
        ]),
    ["ridge", "Pinch up towards corners 1, 3 and 5"],
    ["valley", "Bring corners 2, 4 and 6 together underneath"],
  ] as const;
}

export function legendIcon(mark: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 96;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "white";
  c.fillRect(0, 0, 192, 96);
  c.translate(96, 48);
  c.scale(96, 96);
  const line = (x: number, y: number, u: number, v: number, color: string, w: number) => {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  };
  if (mark === "dot") {
    c.scale(5.7, 5.7);
    alignmentDot(c, 0, 0);
  } else if (mark === "arc") {
    line(0, -0.46, -0.53, 0.46, "#666", 0.04);
    line(0, -0.46, 0.53, 0.46, "#666", 0.04);
    c.scale(2.5, 2.5);
    faceArc(c, 0, -0.184, Math.PI / 2);
  } else if (mark === "ticks") {
    for (const x of [-0.85, 0.35]) line(x, 0, x + 0.5, 0, "#333", 0.06);
  } else if (mark === "fold" || mark === "end") {
    line(-0.75, 0, 0.75, 0, mark === "fold" ? "#191919" : "#006799", mark === "fold" ? 0.05 : 0.17);
  } else if (mark === "flap") {
    path(c, [
      [-0.85, 0.28],
      [-0.54, -0.28],
      [0.54, -0.28],
      [0.85, 0.28],
    ]);
    c.fillStyle = "#ffe5cf";
    c.fill();
    c.strokeStyle = "#b33512";
    c.lineWidth = 0.05;
    c.stroke();
  } else if (mark === "cut") {
    path(c, [
      [0, -0.45],
      [-0.5, 0.4],
      [0.5, 0.4],
    ]);
    c.fillStyle = "#666";
    c.fill();
  } else {
    const corner = mark === "valley" || mark === "ridge";
    if (corner) {
      if (mark === "ridge") line(-0.95, 0, 0, 0, "#006799", 0.12);
      c.fillStyle = mark === "ridge" ? "#454545" : "#b33512";
      c.beginPath();
      c.arc(0, 0, 0.43, 0, Math.PI * 2);
      c.fill();
    }
    c.scale(0.01, 0.01);
    c.fillStyle = corner ? "white" : "#222";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "bold 60px sans-serif";
    c.fillText(corner ? (mark === "ridge" ? "1" : "2") : mark, 0, 0, 192);
  }
  return canvas;
}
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
  const last = 3 * n + (n === 3 ? "′" : "");
  const pocket = flapId?.startsWith("C") ? "1" : last;
  const pairCaption = tape
    ? "Overlap the two single sheets, 1 and 1′. Check both faces before you glue."
    : "Close the blue seam at corner 1. Bring the red corners together as shown on the right.";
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
      "Label the photos before cutting",
      "Match each print to its map. Copy the large numbers and prime marks onto removable labels. Stick them clear of folds and edges. Copy the ringed dots too.",
    ],
  ];
  if (tape)
    prep.push(
      [
        "Cut the triangles",
        `Line up your ruler with two opposite marks. Cut straight across the sheet. Keep the pieces and margins in place for the next cut. You’ll have ${6 * n} triangles in all.`,
      ],
      [
        "Keep 1 and 1′ separate",
        `Set 1 and 1′ aside. Put 2′ face down and lay 2 face up on top. Line up their ringed dots and glue the blank backs together. Repeat through ${3 * n} and ${3 * n}′.`,
      ],
      [
        "Lay out the chain",
        `Start with 1 photo side up. Lay out 2 through ${3 * n} in order, numbers without primes facing up. At the far right, place 1′ ${n === 3 ? "photo side up" : "blank side up, with the photo against the table"}. Match the dots to the diagram.`,
      ],
      [
        "Tape neighbouring edges",
        `Tape 1 to 2, then work along the chain to the joint between ${3 * n} and 1′. Leave a tiny gap at each joint. Tape one side only and stop short of the tips. Leave both ends unglued.`,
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
        `Lay the piece with 1′ photo side down. Place the piece with 1 face up on top. Line up the dots and creases. Match each number to its primed partner along the whole piece.`,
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
      `Start as shown under “Before folding”, with 1 on the left. ` +
        (!tape && joins.length ? `Tape ${joins.join(" and ")} edge to edge. ` : "") +
        "Leave both ends free.",
    ],
    [
      `Start at 1`,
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
  const folds: Step[] = tape
    ? [
        [
          "Overlap the ends without glue",
          `Hold the hexagon as shown. ${n === 6 ? "In the lower right stack, slide 1′ between 1 and 2." : "Slide 1′ underneath 1 in the lower right stack."} The blank backs of 1 and 1′ should touch. Line up all three corners.`,
        ],
        [
          "Check both faces",
          "Hold the two ends together. Compare the top with Face A and the underside with Face B. If a photo is out of place, check the folds before you glue.",
        ],
        [
          "Glue 1 to 1′",
          "Separate just the two blank backs. Spread a thin layer of glue on one, clear of the hinges. Press them together and let the hexagon dry flat. Peel off the visible labels.",
        ],
      ]
    : [
        [
          "Find the last two edges",
          `Turn the hexagon so the gap points right, towards corner 1. At the bottom right, ${n === 6 ? "lift the top two layers together" : "lift 2′"} to uncover 1. Bring ${last} to 1 so their tips meet at the centre.`,
        ],
        [
          "Try the flap without glue",
          `Slide the flap between the two photos at ${pocket}. Hold it there and put the layers you lifted back in place.`,
        ],
        [
          "Check both sides before gluing",
          "Compare the top with Face A and the underside with Face B. If a picture is out of place, check the folds. When both sides match, pull the flap out, glue both sides of it and slip it back in. Let it dry flat and peel off the visible labels.",
        ],
      ];
  folds.push(
    [
      "Open Face C",
      "With Face A up, pinch the blue folds at corners 1, 3 and 5 into ridges. Let the red corners (2, 4 and 6) meet underneath. Pull the three folds apart gently at the centre. Flatten to see Face C. Remove any remaining labels as you flex.",
    ],
    [
      "If the centre won’t open",
      "Lay the hexagon flat again. Check that no tape or glue is holding two layers together where they should separate. Bend any stiff folds back and forth, then try again.",
    ],
  );
  const orientation =
    tape && n === 3
      ? "Both 1 and 1′ start photo side up. Folding brings their blank backs together."
      : "Flip the chain top to bottom to check the other side.";
  return { prep, chain, folds, pairCaption, orientation };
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
      if (!folded) cornerMarks(c, pts, pic, false);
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
  "For taping, glue the two end photos together. For folding, use the flap.",
  "Large numbers identify pieces. Small codes identify the photos in the editor.",
];
export function chainDiagrams(project: Project, model: Model) {
  const n = project.n;
  const numbers = pieceNumbers(model, n);
  const [flat, step3, step4] = stripStages(n, model.initial);
  return [flat, flat, step3, step4].map((stage, index) => {
    const tape = project.printStyle === "taping";
    const { items, width, height } = horizontal(tape ? tapeChain(stage) : stage);
    if (index === 1)
      for (const t of items) {
        t.pts = t.pts.map(([x, y]) => [x, height - y]);
        t.sign = -t.sign;
      }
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
      const closing = tape && t === items.at(-1);
      const starting = tape && t === items[0];
      const pic = model.pictures[closing ? -t.id : starting ? t.id : t.id * t.sign];
      const blank = (closing && t.sign === 1) || (starting && t.sign === -1);
      if (!blank) triangle(c, t.pts, pic, project.faces, scale);
      path(c, t.pts);
      c.strokeStyle = "#444";
      c.lineWidth = 0.012;
      c.stroke();
      const x = t.pts.reduce((a, p) => a + p[0] / 3, 0),
        y = t.pts.reduce((a, p) => a + p[1] / 3, 0);
      cornerMarks(
        c,
        t.pts,
        blank ? null : pic,
        index <= 1 && (tape || t === items[0] || t === items.at(-1)),
      );
      sideBadge(c, x, y, numbers.get(pic)!, pic, blank);
    }
    for (const [i, t] of items.entries()) {
      if (tape || (i !== 0 && i !== items.length - 1)) continue;
      const a = t.pts[0],
        b = t.pts[i === 0 ? 1 : 2];
      c.beginPath();
      c.moveTo(...a);
      c.lineTo(...b);
      c.strokeStyle = "#006799";
      c.lineWidth = 0.04;
      c.stroke();
    }
    canvas.setAttribute("aria-label", chainCaptions[index]);
    return canvas;
  });
}
export const chainCaptions = ["Before folding", "Flip over", "After step 3", "After step 4"];
