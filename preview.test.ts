declare global {
  interface Window {
    sourceDraws: number;
  }
}
import { seedSixFaces } from "./test-workspace.ts";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { design, choices, pinch, flip } from "./src/model.ts";
import { projectPanels, previewCanvasSize } from "./src/render.ts";

// Pure sizing and 3D projection invariants.
assert.equal(previewCanvasSize(0, 0, 2), 1200);
assert.equal(previewCanvasSize(908, 490, 1), 490);
assert.equal(previewCanvasSize(908, 490, 2), 980);
assert.equal(previewCanvasSize(356, 349, 2), 698);
assert.equal(previewCanvasSize(356, 349, 3), 698);
assert.equal(previewCanvasSize(800, 800, 2), 1200);
assert.equal(previewCanvasSize(100, 100, 1), 256);

for (const n of [3, 4, 6] as const) {
  const model = design(n);
  const state = model.views[0];
  const underside = flip(state);
  for (const amount of [0, 0.25, 0.5, 0.75, 1]) {
    for (const back of [false, true]) {
      for (const k of [0, 1]) {
        const { spokes, panels } = projectPanels(
          model,
          state,
          [-0.24, 0.12],
          { amount, k, back, spin: 0.3 },
          underside,
        );
        assert.equal(spokes.length, 6);
        assert.equal(panels.length, 6);
        for (let i = 1; i < panels.length; i++) assert(panels[i - 1].z <= panels[i].z + 1e-12);
        for (const panel of panels) {
          assert(panel.pic && panel.pts.length === 3);
          assert(panel.shade >= -1e-12 && panel.shade <= 1 + 1e-12);
        }
      }
    }
  }
  // Flat rest state keeps unit spoke radius and exact equilateral panel sides in 3D (tilt = [0, 0]).
  const flat = projectPanels(model, state, [0, 0], { amount: 0 }, underside);
  for (const [x, y, z] of flat.spokes) {
    assert(Math.abs(Math.hypot(x, y, z) - 1) < 1e-12);
  }
  for (const { pts } of flat.panels) {
    for (let i = 0; i < 3; i++) {
      const a = pts[i],
        b = pts[(i + 1) % 3];
      assert(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - 1) < 1e-12);
    }
  }
  assert(choices(state).length > 0);
  const folded = pinch(state, choices(state)[0], false);
  assert.equal(projectPanels(model, folded, [-0.24, 0.12], {}).panels.length, 6);
}

const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
try {
  // 1. Desktop interaction, drag coalescing, fold/flip/reset, and live active-face updates.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  const errors: Error[] = [];
  p.on("pageerror", (error) => errors.push(error));
  await seedSixFaces(p);
  await p.goto(url);
  await p.waitForSelector("#hex");

  // Ungroup Face A and place a different photo on wedge 0 so both per-wedge and whole-face sprite paths run.
  await p.getByText("Ungroup", { exact: true }).first().click();
  await p.click('[data-tile="0"]');
  await p.click('[aria-label="Place Coast.jpg"]');

  await p.getByText("3D preview", { exact: true }).click();
  await p.waitForSelector(".preview canvas");
  await p.waitForTimeout(100);

  const canvasSnapshot = () =>
    p.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>(".preview canvas")!;
      const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let nonZero = 0,
        hash = 0;
      for (let i = 0; i < data.length; i += 64) {
        if (data[i + 3]) nonZero++;
        hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7 + data[i + 3]) >>> 0;
      }
      return { width: c.width, height: c.height, nonZero, hash };
    });

  const statusText = () => p.locator(".status3").textContent();
  assert.equal(await statusText(), "Face A up · Face B underneath");

  const initialSnap = await canvasSnapshot();
  assert(
    initialSnap.width === initialSnap.height &&
      initialSnap.width <= 1200 &&
      initialSnap.width >= 256,
  );
  assert(initialSnap.nonZero > 100);

  // Drag coalescing: 4 pointermove events in one frame should trigger at most 1 canvas redraw.
  const dragStats = await p.evaluate(async () => {
    const c = document.querySelector<HTMLCanvasElement>(".preview canvas")!;
    const ctx = c.getContext("2d")!;
    const origClear = ctx.clearRect.bind(ctx);
    let clears = 0;
    ctx.clearRect = (...args) => {
      clears++;
      return origClear(...args);
    };
    const origCapture = c.setPointerCapture;
    c.setPointerCapture = () => {};
    const r = c.getBoundingClientRect();
    const cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    c.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: cx, clientY: cy, pointerId: 1, bubbles: true }),
    );
    for (let i = 1; i <= 4; i++) {
      c.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: cx + i * 25,
          clientY: cy + i * 18,
          pointerId: 1,
          bubbles: true,
        }),
      );
    }
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    c.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1, bubbles: true }));
    c.setPointerCapture = origCapture;
    ctx.clearRect = origClear;
    return clears;
  });
  assert.equal(dragStats, 1, `Expected 1 coalesced drag draw, got ${dragStats}`);
  const tiltedSnap = await canvasSnapshot();
  assert.notEqual(tiltedSnap.hash, initialSnap.hash);

  // Reset while only tilt changed must still restore the initial view.
  await p.getByRole("button", { name: "Reset" }).click();
  assert.equal((await canvasSnapshot()).hash, initialSnap.hash);

  await p.evaluate(() => {
    window.sourceDraws = 0;
    const proto = CanvasRenderingContext2D.prototype,
      draw = proto.drawImage;
    proto.drawImage = function (
      this: CanvasRenderingContext2D,
      img: CanvasImageSource,
      ...args: number[]
    ) {
      if (img instanceof HTMLImageElement && !this.canvas.isConnected) window.sourceDraws++;
      return Reflect.apply(draw, this, [img, ...args]);
    };
  });
  // Tilt again and verify Recenter restores the view.
  const box = (await p.locator(".preview canvas").boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 50, { steps: 4 });
  await p.mouse.up();
  await p.waitForTimeout(50);
  assert.notEqual((await canvasSnapshot()).hash, initialSnap.hash);
  await p.click('[title="Recenter view"]');
  await p.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal((await canvasSnapshot()).hash, initialSnap.hash);
  assert.equal(await p.evaluate(() => window.sourceDraws), 0);

  // Fold forward updates active face and disables fold controls while animating.
  const foldForward = p.locator(".foldrow button", { hasText: "Fold forward" }).first();
  await foldForward.click();
  assert.equal(await p.getByRole("button", { name: "Flip over" }).isDisabled(), true);
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>(".foldrow button")?.disabled,
  );
  const afterFoldStatus = await statusText();
  assert.notEqual(afterFoldStatus, "Face A up · Face B underneath");
  const afterFoldSnap = await canvasSnapshot();
  assert.notEqual(afterFoldSnap.hash, initialSnap.hash);

  // Flip over swaps up and underneath face numbers.
  const [, upBefore, underBefore] = afterFoldStatus!.match(
    /Face ([A-F]) up · Face ([A-F]) underneath/,
  )!;
  await p.getByRole("button", { name: "Flip over" }).click();
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>(".foldrow button")?.disabled,
  );
  assert.equal(await statusText(), `Face ${underBefore} up · Face ${upBefore} underneath`);

  // Fold back works and updates status.
  const foldBack = p.locator(".foldrow button", { hasText: "Fold back" }).first();
  await foldBack.click();
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>(".foldrow button")?.disabled,
  );
  assert.notEqual(await statusText(), `Face ${underBefore} up · Face ${upBefore} underneath`);

  // Reset restores starting face and tilt.
  await p.getByRole("button", { name: "Reset" }).click();
  assert.equal(await statusText(), "Face A up · Face B underneath");
  assert.equal((await canvasSnapshot()).hash, initialSnap.hash);

  // Keep the selected face fixed and change the photo on the visible reverse.
  await p.getByRole("button", { name: "Flip over" }).click();
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>(".foldrow button")?.disabled,
  );
  const reverse = await canvasSnapshot();
  const originalCanvas = await p.locator(".preview canvas").elementHandle();
  await p.evaluate(() => (window.sourceDraws = 0));
  await p.locator(".row button:first-of-type").nth(2).focus();
  await p.keyboard.press("Alt+ArrowUp");
  await p.waitForFunction(() => window.sourceDraws > 0);
  assert(
    await originalCanvas!.evaluate(
      (c) => c === document.querySelector<HTMLCanvasElement>(".preview canvas")!,
    ),
  );
  assert.notEqual((await canvasSnapshot()).hash, reverse.hash);
  assert.deepEqual(errors, []);
  await context.close();

  // 2. Reduced-motion mode completes fold and flip cleanly.
  const rmContext = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
  });
  const rmPage = await rmContext.newPage();
  rmPage.setDefaultTimeout(5000);
  const rmErrors: Error[] = [];
  rmPage.on("pageerror", (error) => rmErrors.push(error));
  await rmPage.goto(url);
  await rmPage.getByRole("button", { name: "Open example" }).click();
  await rmPage.waitForSelector("#hex");
  await rmPage.getByText("3D preview", { exact: true }).click();
  await rmPage.waitForSelector(".preview canvas");
  await rmPage.locator(".foldrow button", { hasText: "Fold forward" }).first().click();
  await rmPage.waitForFunction(
    () => document.querySelector(".status3")?.textContent !== "Face A up · Face B underneath",
  );
  await rmPage.getByRole("button", { name: "Flip over" }).click();
  await rmPage.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>(".foldrow button")?.disabled,
  );
  assert.deepEqual(rmErrors, []);
  await rmContext.close();

  console.log("preview.test.ts passed");
} finally {
  await browser.close();
}
