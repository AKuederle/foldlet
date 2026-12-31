import type { Page } from "playwright";
import type { PhotoRef, TileCrop } from "./src/domain.ts";
import { savedProjects } from "./test-workspace.ts";
import type { Browser } from "playwright";
import { sampleFace } from "./src/triangles.ts";
import { reset, snapshotOf } from "./src/projects.ts";
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] ?? "http://localhost:4173/";
const PHOTO_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "fotoflex-bench-"));
const PHOTO_COUNT = 12;
const PHOTO_W = 4000;
const PHOTO_H = 3000;
const FACE_COUNT = 10;

async function ensurePhotos(browser: Browser) {
  const files = Array.from({ length: PHOTO_COUNT }, (_, i) =>
    path.join(PHOTO_DIR, `large-${String(i + 1).padStart(2, "0")}.jpg`),
  );
  const page = await browser.newPage();
  for (let i = 0; i < PHOTO_COUNT; i++) {
    const b64 = await page.evaluate(
      async ({ w, h, seed }) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, `hsl(${(seed * 41) % 360}, 65%, 45%)`);
        grad.addColorStop(1, `hsl(${(seed * 41 + 130) % 360}, 70%, 30%)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        let s = (seed + 1) * 2654435761;
        const rand = () => {
          s = (s ^ (s << 13)) >>> 0;
          s = (s ^ (s >>> 17)) >>> 0;
          s = (s ^ (s << 5)) >>> 0;
          return s / 4294967296;
        };
        for (let k = 0; k < 2200; k++) {
          ctx.fillStyle = `hsla(${Math.floor(rand() * 360)}, 75%, ${25 + Math.floor(rand() * 55)}%, 0.45)`;
          ctx.beginPath();
          ctx.arc(rand() * w, rand() * h, 8 + rand() * 80, 0, Math.PI * 2);
          ctx.fill();
        }
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.92));
        const bytes = new Uint8Array(await blob!.arrayBuffer());
        let bin = "";
        for (let j = 0; j < bytes.length; j += 0x8000) {
          bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
        }
        return btoa(bin);
      },
      { w: PHOTO_W, h: PHOTO_H, seed: i },
    );
    fs.writeFileSync(files[i], Buffer.from(b64, "base64"));
  }
  await page.close();
  return files;
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    median: +median.toFixed(1),
    max: +sorted[sorted.length - 1].toFixed(1),
    min: +sorted[0].toFixed(1),
    n: sorted.length,
  };
}

// Measures input -> first painted frame after a DOM action completes inside the page.
async function measureInPage<Input = undefined, Before = void>(
  page: Page,
  label: string,
  actionFn: (input: Input) => Before,
  verifyFn: (input: Input, before: Before) => unknown,
  input?: Input,
) {
  return page.evaluate(
    async ({ label, actionSrc, verifySrc, input }) => {
      const action: (value: unknown) => unknown = new Function("return (" + actionSrc + ")")();
      const verify: (value: unknown, before: unknown) => unknown = new Function(
        "return (" + verifySrc + ")",
      )();
      const t0 = performance.now();
      const before = action(input);
      let readyAt = 0;
      let paintedAt = 0;
      await new Promise<void>((resolve, reject) => {
        function check() {
          if (performance.now() - t0 > 8000) {
            const dlg = document.querySelector("dialog[open]");
            reject(
              new Error(
                "Timed out waiting for " +
                  label +
                  " | openClass=" +
                  dlg?.className +
                  " imgs=" +
                  dlg?.querySelectorAll<HTMLImageElement>(".projectGrid img").length +
                  " pending=" +
                  dlg?.querySelectorAll(".projectGrid .thumbPending").length +
                  " canvases=" +
                  document.querySelectorAll("canvas").length +
                  " project=" +
                  document.querySelector(".project span")?.textContent +
                  " selected=" +
                  document.querySelector("#rows .selected")?.textContent,
              ),
            );
            return;
          }
          if (!readyAt && verify(input, before)) {
            readyAt = performance.now();
            requestAnimationFrame(() => {
              paintedAt = performance.now();
              resolve();
            });
            return;
          }
          requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
      return {
        firstFrameMs: paintedAt - t0,
        domReadyMs: readyAt - t0,
      };
    },
    { label, input, actionSrc: actionFn.toString(), verifySrc: verifyFn.toString() },
  );
}

// Seed two realistic projects with 12 large 4000x3000 photos in IndexedDB (photos + thumbnails).
async function seedProjects(page: Page, photoFiles: string[]) {
  await page.goto(url);
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByLabel("Project name", { exact: true }).fill("Large Alpha");
  await page.getByText("Hexa-hexaflexagon", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForSelector("#hex");

  // Give the second batch independent content hashes.
  for (const count of [PHOTO_COUNT, 2 * PHOTO_COUNT]) {
    const batch =
      count === PHOTO_COUNT
        ? photoFiles
        : photoFiles.map((file) => {
            const copy = path.join(PHOTO_DIR, "second-" + path.basename(file));
            fs.copyFileSync(file, copy);
            fs.appendFileSync(copy, "second");
            return copy;
          });
    await page.setInputFiles("#files", batch);
    await page.waitForFunction(
      (count) => JSON.parse(localStorage["fotoflex.workspace"])[0].library.length === count,
      count,
    );
  }
  const [base] = await savedProjects(page);
  function fixture(name: string, library: PhotoRef[], count: number, splitEvery: number) {
    const photos = library.map((item) => ({ ...reset, ...item }));
    const faces = Array.from({ length: count }, (_, i) =>
      i % splitEvery === 1
        ? sampleFace(
            ...Array.from({ length: 6 }, (_, j): [TileCrop, number] => [
              photos[(i + j) % photos.length],
              1,
            ]),
          )
        : sampleFace([photos[i], 6]),
    );
    return snapshotOf({ ...base, diameter: 80, id: crypto.randomUUID(), name, library, faces });
  }
  await page.evaluate(
    (projects) => localStorage.setItem("fotoflex.workspace", JSON.stringify(projects)),
    [
      fixture("Large Alpha", base.library.slice(0, PHOTO_COUNT), FACE_COUNT, 3),
      fixture("Large Beta", base.library.slice(PHOTO_COUNT), 6, 2),
    ],
  );

  // Reload so all faces decode cleanly through the normal app startup path.
  await page.reload();
  await page.waitForSelector("#hex");
  await page.waitForTimeout(150);
  await verifyFaces(page, FACE_COUNT);
}

async function verifyFaces(page: Page, count: number) {
  const labels = await page.locator("#rows .row small").allTextContents();
  if (
    labels.length !== count ||
    labels.some((label) => !label || /^[0-5] of 6 filled$/.test(label))
  )
    throw new Error("Incomplete project " + JSON.stringify(labels));
}

async function runProfile(
  browser: Browser,
  photoFiles: string[],
  profile: {
    name: string;
    viewport: { width: number; height: number };
    hasTouch: boolean;
    cpuThrottle: number;
  },
) {
  const { name, viewport, hasTouch, cpuThrottle } = profile;
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    hasTouch,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);

  await seedProjects(page, photoFiles);

  // Wait for any desktop library thumbnails to finish warming so steady-state interactions are measured cleanly
  if (viewport.width > 960) {
    await page.waitForFunction((count) => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>(".libraryGrid img")];
      return imgs.length === count && imgs.every((i) => i.complete && i.naturalWidth > 0);
    }, PHOTO_COUNT);
  }

  const cdp = await context.newCDPSession(page);
  if (cpuThrottle > 1) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  }

  const results: Record<string, ReturnType<typeof stats> & { intentionalCssAnimMs?: number }> = {};

  // 1. Open Edit faces (Faces -> ...) — separate first painted frame vs intentional CSS animation
  const editFacesFirst = [];
  const editFacesAnim = [];
  for (let i = 0; i < 5; i++) {
    const m = await measureInPage(
      page,
      "Edit faces",
      () => document.querySelector<HTMLButtonElement>('[aria-label="Face options"]')!.click(),
      () => document.querySelectorAll(".faceSheet[open] .faceEdit canvas").length >= 10,
    );
    editFacesFirst.push(m.firstFrameMs);
    editFacesAnim.push(
      await page
        .locator(".faceSheet[open]")
        .evaluate((dialog) =>
          Math.max(
            0,
            ...dialog.getAnimations().map((a) => Number(a.effect?.getTiming().duration) || 0),
          ),
        ),
    );
    await page.click('[title="Close"]');
    await page.waitForFunction(() => !document.querySelector(".faceSheet[open]"));
    await page.waitForTimeout(40);
  }
  results.editFacesOpen = {
    ...stats(editFacesFirst),
    intentionalCssAnimMs: Math.max(...editFacesAnim),
  };

  // 2. Face switching (5 switches across faces 1..6)
  const switchTimes = [];
  for (const idx of [1, 2, 3, 4, 0]) {
    const m = await measureInPage(
      page,
      "Switch face " + idx,
      (i) => document.querySelectorAll<HTMLButtonElement>("#rows .row button")[i].click(),
      (i) => document.querySelectorAll("#rows .row")[i]?.classList.contains("selected"),
      idx,
    );
    switchTimes.push(m.firstFrameMs);
  }
  results.faceSwitch = stats(switchTimes);

  // 3. Face reorder (Alt+ArrowDown / Alt+ArrowUp on face rows)
  const reorderTimes = [];
  for (let i = 0; i < 5; i++) {
    const dir = i % 2 === 0 ? "ArrowDown" : "ArrowUp";
    const rowIdx = i % 2 === 0 ? 0 : 1;
    const m = await measureInPage(
      page,
      "Reorder face " + rowIdx,
      ({ dir, rowIdx }) => {
        const btn = document.querySelectorAll<HTMLButtonElement>("#rows .row button")[rowIdx];
        const before = btn.textContent;
        btn.focus();
        btn.dispatchEvent(
          new KeyboardEvent("keydown", { key: dir, altKey: true, bubbles: true, cancelable: true }),
        );
        return before;
      },
      ({ rowIdx }, before) =>
        document.querySelectorAll<HTMLButtonElement>("#rows .row button")[rowIdx]?.textContent !==
        before,
      { dir, rowIdx },
    );
    reorderTimes.push(m.firstFrameMs);
  }
  results.faceReorder = stats(reorderTimes);

  // 4. Triangle selection & multi-selection
  const selectTimes = [];
  for (let i = 0; i < 5; i++) {
    const m = await measureInPage(
      page,
      "Multi-select",
      () =>
        document
          .querySelector<HTMLButtonElement>('[data-tile="0"]')!
          .dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }),
          ),
      () => document.querySelector(".multiBar"),
    );
    selectTimes.push(m.firstFrameMs);
    await page.click('[aria-label="Cancel selection"]');
    await page.waitForSelector(".multiBar", { state: "detached" });
  }
  results.multiSelectEnter = stats(selectTimes);

  // 5. Crop editor (PhotoEditor) open & drag
  const cropOpenTimes = [];
  const cropDragFrameTimes = [];
  for (let i = 0; i < 5; i++) {
    const m = await measureInPage(
      page,
      "cropOpen",
      () => document.querySelector<HTMLButtonElement>('[aria-label="Edit photo"]')!.click(),
      () => {
        const c = document.querySelector<HTMLCanvasElement>("#detailPhoto")!;
        return c && c.width > 0 && c.height > 0;
      },
    );
    cropOpenTimes.push(m.firstFrameMs);

    if (i === 0) {
      // Measure 12 sequential drag frames inside PhotoEditor
      const dragFrames = await page.evaluate(async () => {
        const c = document.querySelector<HTMLCanvasElement>("#detailPhoto")!;
        const r = c.getBoundingClientRect();
        const cx = r.left + r.width / 2,
          cy = r.top + r.height / 2;
        const origCapture = c.setPointerCapture;
        c.setPointerCapture = () => {};
        c.dispatchEvent(
          new PointerEvent("pointerdown", {
            clientX: cx,
            clientY: cy,
            pointerId: 1,
            button: 0,
            bubbles: true,
          }),
        );
        const deltas: number[] = [];
        for (let step = 1; step <= 12; step++) {
          const t0 = performance.now();
          c.dispatchEvent(
            new PointerEvent("pointermove", {
              clientX: cx + step * 10,
              clientY: cy + step * 6,
              pointerId: 1,
              bubbles: true,
            }),
          );
          await new Promise((res) => requestAnimationFrame(res));
          deltas.push(performance.now() - t0);
        }
        c.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
        c.setPointerCapture = origCapture;
        return deltas;
      });
      cropDragFrameTimes.push(...dragFrames);
    }

    await page.getByText("Cancel", { exact: true }).click();
    await page.waitForSelector("#detailPhoto", { state: "detached" });
  }
  results.cropOpen = stats(cropOpenTimes);
  results.cropDragFrame = stats(cropDragFrameTimes);

  // 6. Photo picker (Select photo) open
  const pickerTimes = [];
  for (let i = 0; i < 5; i++) {
    const m = await measureInPage(
      page,
      "photoPickerOpen",
      () => {
        const btns = [...document.querySelectorAll<HTMLButtonElement>(".floating button")];
        const replaceBtn = btns.find((b) => /Replace|Select photo/.test(b.textContent));
        replaceBtn!.click();
      },
      () => {
        const dlg = document.querySelector(".sourcePicker[open]");
        if (!dlg) return false;
        const dlgRect = dlg.getBoundingClientRect();
        const imgs = [...dlg.querySelectorAll<HTMLImageElement>(".projectGrid img")];
        const visibleImgs = imgs.filter((img) => {
          const r = img.getBoundingClientRect();
          return r.bottom >= dlgRect.top && r.top <= dlgRect.bottom;
        });
        return (
          imgs.length >= 12 && visibleImgs.every((img) => img.complete && img.naturalWidth > 0)
        );
      },
    );
    pickerTimes.push(m.firstFrameMs);
    await page.click('[title="Close"]');
    await page.waitForFunction(() => !document.querySelector(".sourcePicker[open]"));
  }
  results.photoPickerOpen = stats(pickerTimes);

  // 7. 3D preview entry & fold
  const previewOpenTimes = [];
  const foldStartTimes = [];
  const foldFrameDeltas = [];
  for (let i = 0; i < 3; i++) {
    const m = await measureInPage(
      page,
      "preview3dOpen",
      () =>
        [...document.querySelectorAll<HTMLAnchorElement>("nav a")]
          .find((a) => a.textContent.includes("3D preview"))!
          .click(),
      () => {
        const c = document.querySelector<HTMLCanvasElement>(".preview canvas");
        return c && c.width > 0;
      },
    );
    previewOpenTimes.push(m.firstFrameMs);

    if (i === 0) {
      // Wait briefly then trigger a fold and sample rAF deltas during animation
      await page.waitForTimeout(100);
      const foldMetrics = await page.evaluate(async () => {
        const btn = [...document.querySelectorAll<HTMLButtonElement>(".foldrow button")].find((b) =>
          b.textContent.includes("Fold forward"),
        );
        const deltas: number[] = [];
        let last = performance.now();
        const t0 = last;
        let firstFrame = 0;
        let running = true;
        function track(now: number) {
          if (!firstFrame) firstFrame = performance.now() - t0;
          else deltas.push(now - last);
          last = now;
          if (running) requestAnimationFrame(track);
        }
        btn!.click();
        requestAnimationFrame(track);
        await new Promise<void>((resolve) => {
          const check = () => {
            const anyDisabled = [
              ...document.querySelectorAll<HTMLButtonElement>(".foldrow button"),
            ].some((b) => b.disabled);
            if ((!anyDisabled && performance.now() - t0 > 200) || performance.now() - t0 > 10000) {
              running = false;
              resolve();
            } else {
              setTimeout(check, 25);
            }
          };
          setTimeout(check, 100);
        });
        return { firstFrame, deltas };
      });
      foldStartTimes.push(foldMetrics.firstFrame);
      foldFrameDeltas.push(...foldMetrics.deltas);
    }

    await page.getByRole("link", { name: "Design" }).click();
    await page.waitForSelector("#hex");
  }
  results.preview3dOpen = stats(previewOpenTimes);
  results.preview3dFoldFirstFrame = stats(foldStartTimes);
  results.preview3dFoldFrameDelta = stats(foldFrameDeltas);

  // 8. Print preview entry & diameter change
  const printOpenTimes = [];
  const printUpdateTimes = [];
  for (let i = 0; i < 3; i++) {
    const m = await measureInPage(
      page,
      "printOpen",
      () =>
        [...document.querySelectorAll<HTMLAnchorElement>("nav a")]
          .find((a) => a.textContent.includes("Print"))!
          .click(),
      () => !!document.querySelector("#layout canvas"),
    );
    printOpenTimes.push(m.firstFrameMs);

    if (i === 0) {
      await page.getByText("Custom", { exact: true }).click();
      for (const d of ["4", "4.5", "5", "5.5", "4.8"]) {
        const t0 = performance.now();
        const beforeCanvas = await page.locator("#layout canvas").elementHandle();
        await page.locator("#layout-diameter").fill(d);
        await page.waitForFunction((prev) => {
          const cur = document.querySelector("#layout canvas");
          return cur && cur !== prev;
        }, beforeCanvas);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
        printUpdateTimes.push(performance.now() - t0);
        await beforeCanvas!.dispose();
      }
    }

    await page.getByRole("link", { name: "Design" }).click();
    await page.waitForSelector("#hex");
  }
  results.printOpen = stats(printOpenTimes);
  results.printDiameterUpdate = stats(printUpdateTimes);

  // 9. Project switching (Project A <-> Project B, both with large 4000x3000 photos)
  const switchProjectTimes = [];
  for (let i = 0; i < 6; i++) {
    const targetName = i % 2 === 0 ? "Large Beta" : "Large Alpha";
    await page.click(".project");
    await page.waitForSelector(".projectChoice");
    const m = await measureInPage(
      page,
      "Switch project to " + targetName,
      (target) =>
        [...document.querySelectorAll<HTMLButtonElement>(".projectChoice")]
          .find((btn) => btn.textContent.includes(target))!
          .click(),
      (target) =>
        document.querySelector("#hex") &&
        document.querySelector(".project span")?.textContent === target,
      targetName,
    );
    await verifyFaces(page, targetName === "Large Beta" ? 6 : FACE_COUNT);
    switchProjectTimes.push(m.firstFrameMs);
  }
  results.projectSwitchCold = stats(switchProjectTimes.slice(0, 1));
  results.projectSwitchWarm = stats(switchProjectTimes.slice(1));

  await context.close();
  return { profile: name, viewport, cpuThrottle, results };
}

const browser = await chromium.launch();

try {
  const photoFiles = await ensurePhotos(browser);
  const profiles = [
    { name: "desktop", viewport: { width: 1280, height: 800 }, hasTouch: false, cpuThrottle: 1 },
    {
      name: "mobile-4x-cpu",
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      cpuThrottle: 4,
    },
  ];
  for (const profile of profiles) {
    const report = await runProfile(browser, photoFiles, profile);
    console.log(
      `\n=== ${report.profile.toUpperCase()} (${report.viewport.width}x${report.viewport.height}, CPU ${report.cpuThrottle}x) ===`,
    );
    for (const [key, val] of Object.entries(report.results)) {
      console.log(`  ${key.padEnd(26)} ${JSON.stringify(val)}`);
    }
  }
} finally {
  fs.rmSync(PHOTO_DIR, { recursive: true, force: true });
  await browser.close();
}
