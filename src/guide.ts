import { horizontal, stripStages, tapeChain } from "./strip";
import type { Point, Variant, Project } from "./domain";
import { type Picture, type Model } from "./model";
import {
  winding,
  triangleName,
  alignmentDot,
  faceArc,
  cornerMarks,
  finishedSize,
  formats,
  geometry,
  pieceNumbers,
  tapeEnd,
  sideBadge,
  runCount,
} from "./print";
import { H, path, triangle } from "./render";

export function guideLegend(style: Project["printStyle"]) {
  const tape = style === "taping";
  return [
    ["2 / 2′", "2 and 2′ are two sides of the same piece"],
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
    c.scale(0.01, 0.01);
    c.fillStyle = "#222";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "bold 60px sans-serif";
    c.fillText(mark, 0, 0, 192);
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
  const numbers = pieceNumbers(model, project);
  const last = 3 * n + (n === 3 ? "′" : "");
  const pocket = flapId?.startsWith("C") ? "1" : last;
  const end = tapeEnd(n);
  const pairCaption = tape
    ? `Overlap 1 and ${end}. Check both faces before you glue.`
    : "Match both sides before gluing the flap. The blue line shows the final seam.";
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
        `Keep 1 and ${end} separate`,
        `1 and ${end} have no matching backs. Glue them to each other only after folding. Put 2′ face down and lay 2 face up on top. Line up their ringed dots and glue the blank backs together. Repeat through ${3 * n} and ${3 * n}′.`,
      ],
      [
        "Lay out the chain",
        `Start with 1 photo side up. Lay out 2 through ${3 * n} in order, numbers without primes facing up. At the far right, place ${end} ${n === 3 ? "photo side up" : "blank side up, with the photo against the table"}. Match the dots to the diagram.`,
      ],
      [
        "Tape neighbouring edges",
        `Tape 1 to 2, then work along the chain to the joint between ${3 * n} and ${end}. Leave a tiny gap at each joint. Tape one side only and stop short of the tips. Leave both ends unglued.`,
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
          `Hold the hexagon as shown. ${n === 6 ? `In the lower right stack, slide ${end} between 1 and 2.` : `Slide ${end} underneath 1 in the lower right stack.`} The blank backs of 1 and ${end} should touch. Line up all three corners.`,
        ],
        [
          "Check both faces",
          "Hold the two ends together. Compare the top with Face A and the underside with Face B. If a photo is out of place, check the folds before you glue.",
        ],
        [
          `Glue 1 to ${end}`,
          "Separate just the two blank backs. Spread a thin layer of glue on one, clear of the hinges. Press them together and let the hexagon dry flat. Peel off the labels as they come into view.",
        ],
      ]
    : [
        [
          "Find the last two edges",
          `Turn the hexagon so the gap points right, along the blue line. At the bottom right, ${n === 6 ? "lift the top two layers together" : "lift 2′"} to uncover 1. Bring ${last} to 1 so their tips meet at the centre.`,
        ],
        [
          "Try the flap without glue",
          `Slide the flap between the two photos at ${pocket}. Hold it there and put the layers you lifted back in place.`,
        ],
        [
          "Check both sides before gluing",
          "Compare the top with Face A and the underside with Face B. If a picture is out of place, check the folds. When both sides match, pull the flap out, glue both sides of it and slip it back in. Let it dry flat and peel off the labels as they come into view.",
        ],
      ];
  const orientation =
    tape && n === 3
      ? `Both 1 and ${end} start photo side up. Folding brings their blank backs together.`
      : "Flip the chain top to bottom to check the other side.";
  return { prep, chain, folds, pairCaption, orientation };
}

// Compare both visible faces before sealing the loop.
export function joinDiagram(project: Project, model: Model) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 780;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "white";
  c.fillRect(0, 0, canvas.width, canvas.height);
  const numbers = pieceNumbers(model, project);
  for (const face of [0, 1]) {
    c.save();
    c.translate(400 + 800 * face, 365);
    c.scale(350, 350);
    for (const pic of Object.values(model.pictures)) {
      if (pic.face !== face) continue;
      const pts = pic.uv;
      triangle(c, pts, pic, project.faces, 350);
      path(c, pts);
      c.strokeStyle = "white";
      c.lineWidth = 0.012;
      c.stroke();
      cornerMarks(c, pts, pic, false);
      const [o, a, b] = pts;
      sideBadge(c, (o[0] + a[0] + b[0]) / 3, (o[1] + a[1] + b[1]) / 3, numbers.get(pic)!, pic);
    }
    if (!face && project.printStyle === "folding") {
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(1, 0);
      c.strokeStyle = "#006799";
      c.lineWidth = 0.032;
      c.stroke();
    }
    c.restore();
    c.font = "bold 44px sans-serif";
    c.fillStyle = "#262626";
    c.textAlign = "center";
    c.fillText(face === 0 ? "Face A" : "Face B", 400 + 800 * face, 740);
  }
  canvas.setAttribute("aria-label", "Check Face A on top and Face B underneath before gluing");
  return canvas;
}

export function references(n: Variant) {
  const name = { 3: "trihexaflexagon", 4: "tetrahexaflexagon", 6: "hexahexaflexagon-a" }[n];
  return [
    ["Robin Moseley · " + n + "-face template", "https://flexagon.net/flexagons/" + name + ".pdf"],
    [
      "Think Maths · Folding the chain",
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
  const numbers = pieceNumbers(model, project);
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
      cornerMarks(c, t.pts, blank ? null : pic, index <= 1 && tape);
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
      cornerMarks(c, t.pts, null, true);
    }
    canvas.setAttribute("aria-label", chainCaptions[index]);
    return canvas;
  });
}
export const chainCaptions = ["Before folding", "Flip over", "After step 3", "After step 4"];

export function tileListHint({ n, printStyle }: Project) {
  const hint =
    printStyle === "taping"
      ? `Glue 1 and ${tapeEnd(n)} together last.`
      : "Each pair shows both sides of one piece.";
  return hint + " Turn the ringed dot up to match your photo.";
}

export function tileList(model: Model, project: Project) {
  return Array.from(pieceNumbers(model, project), ([pic, number]) => ({
    pic,
    number,
    face: triangleName(pic),
  }));
}

export function tilePhoto(project: Project, pic: Picture) {
  // Keep the winding of the editor crop when rotating physical vertex 0 to the top.
  const direction = winding(pic.uv);
  const pts: Point[] = [
    [0.5, 0],
    [0.5 + direction * 0.5, H],
    [0.5 - direction * 0.5, H],
  ];
  const canvas = document.createElement("canvas");
  const scale = 320;
  canvas.width = scale + 4;
  canvas.height = Math.ceil(H * scale) + 4;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "white";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.translate(2, 2);
  c.scale(scale, scale);
  triangle(c, pts, pic, project.faces, scale);
  path(c, pts);
  c.strokeStyle = "#0004";
  c.lineWidth = 1.5 / scale;
  c.stroke();
  cornerMarks(c, pts, pic, true);
  return canvas;
}
