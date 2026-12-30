import type { Project } from "./domain";
import { type Model, point } from "./model";
import { finishedSize, formats, geometry, panelColor } from "./print";
import { path, projectPanels, triangle } from "./render";

type Step = [string, string];
export function instructions(project: Project) {
  const { n, printStyle, format } = project;
  const { pages, value, fits } = finishedSize(project);
  const tape = printStyle === "taping";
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
  else
    prep.push(
      [
        "Cut the strips",
        `Cut around the outside of each photo strip. Keep all ${n} triangles in each strip connected. The thin solid lines are creases. Mark the six strip IDs in pencil on their blank sides.`,
      ],
      [
        "Match fronts to backs",
        "Bend each crease gently both ways. Turn A′ photo side down under A, with A1 over A′1 and the dotted corners together. Check that the other numbers and crease lines align. Repeat with B and C.",
      ],
      [
        "Glue three strips",
        "Apply a thin layer of adhesive to each blank side, keeping the creases clear. Press each matched pair together from one end to the other. Let the strips dry flat. Work every crease in both directions. Leave the blue ends free.",
      ],
    );
  const folds: Step[] = [
    [
      "Start with strip A",
      "Put the white-label side up as in the strip map. Hold triangle 1 still. At each fold, move the entire remaining tail with the triangle you turn. Over means toward you, under means behind. Do not glue the layers together.",
    ],
  ];
  if (n === 6)
    folds.push(
      [
        "Build the first two pairs",
        "Fold 2 under 1, carrying 3 through 6 with it. Fold 4 over 3, carrying 5 and 6. Keep the two pairs next to each other.",
      ],
      [
        "Stack four, then two",
        "Turn the 3–4 pair over the 1–2 pair along the 2–3 hinge. Carry 5 and 6 along. Fold 6 over 5. From top to bottom the stacks should be 3, 4, 1, 2 and 6, 5.",
      ],
    );
  else
    folds.push([
      "Fold the section",
      n === 3
        ? "Fold 2 over 1 along their shared edge, bringing 3 with it. Leave 3 open beside the pair. You should see A′2 and A′3."
        : "Fold 2 over 1, bringing 3 and 4 with it. Fold 4 over 3. Leave the two pairs side by side. You should see A′2 and A4.",
    ]);
  folds.push(
    [
      "Complete the hexagon",
      `Repeat the same folds on B and C. Each section fills two wedges. Arrange A, B and C clockwise as shown, with the orange dots at the center. Check that Face 1 is visible and the six outer edges are even.`,
    ],
    [
      "Close the three hinges",
      `Join the blue edges of A${n} to B1, B${n} to C1 and C${n} to A1. Lift other layers out of the way. Tape only those two leaves at each join. Leave a tiny gap and keep tape clear of the center. Turn it over to check Face 2.`,
    ],
    [
      "Make the first flex",
      "With Face 1 up, pinch along the lines from the center to corners 2, 4 and 6. Bring these corners together underneath. Ease the three pockets open at the center and flatten the new hexagon to reveal Face 3.",
    ],
    [
      "If it sticks",
      "Do not force it. Check for tape catching a second layer or glue across a hinge. Loosen stiff folds and try again. On later faces, try the other three alternating corners or flip the hexagon over.",
    ],
  );
  return { prep, folds };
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
