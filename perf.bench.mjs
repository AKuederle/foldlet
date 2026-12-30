import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] ?? "http://localhost:4173/";
const PHOTO_DIR = process.env.BENCH_PHOTO_DIR || path.join(os.tmpdir(), "fotoflex-bench-photos");
const PHOTO_COUNT = 12;
const PHOTO_W = 4000;
const PHOTO_H = 3000;
const FACE_COUNT = 10;

async function ensurePhotos(browser) {
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const files = Array.from({ length: PHOTO_COUNT }, (_, i) =>
    path.join(PHOTO_DIR, `large-${String(i + 1).padStart(2, "0")}.jpg`),
  );
  if (files.every((f) => fs.existsSync(f) && fs.statSync(f).size > 500_000)) return files;
  const page = await browser.newPage();
  for (let i = 0; i < PHOTO_COUNT; i++) {
    const b64 = await page.evaluate(
      async ({ w, h, seed }) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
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
        const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
        const bytes = new Uint8Array(await blob.arrayBuffer());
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

function stats(values) {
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
async function measureInPage(page, label, actionFn, verifyFn) {
  return page.evaluate(
    async ({ label, actionSrc, verifySrc }) => {
      const action = new Function("return (" + actionSrc + ")")();
      const verify = new Function("return (" + verifySrc + ")")();
      const t0 = performance.now();
      action();
      let readyAt = 0;
      let paintedAt = 0;
      await new Promise((resolve, reject) => {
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
                  dlg?.querySelectorAll(".reuse img").length +
                  " pending=" +
                  dlg?.querySelectorAll(".reuse .thumbPending").length +
                  " canvases=" +
                  dlg?.querySelectorAll(".reuse canvas").length,
              ),
            );
            return;
          }
          if (!readyAt && verify()) {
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
    { label, actionSrc: actionFn.toString(), verifySrc: verifyFn.toString() },
  );
}

// Seed two realistic projects with 12 large 4000x3000 photos in IndexedDB (photos + thumbnails).
async function seedProjects(page, photoFiles) {
  await page.goto(url);
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByLabel("Project name", { exact: true }).fill("Large Alpha");
  await page.getByText("Hexa-hexaflexagon", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForSelector("#hex");

  // Upload all 12 real-size 4000x3000 photos through the real app flow (generates IDB photos + thumbnails).
  await page.setInputFiles("#files", photoFiles);
  await page.waitForFunction(
    (count) =>
      JSON.parse(localStorage.getItem("fotoflex.workspace") || "[]")[0]?.library?.length === count,
    PHOTO_COUNT,
  );
  await page.evaluate(() => navigator.locks.request("fotoflex.workspace", () => true));

  // Build 10 faces on Project A (mix of grouped whole-face and multi-photo ungrouped faces)
  // and 6 faces on Project B, referencing those exact persisted large photos.
  await page.evaluate(
    async ({ faceCount }) => {
      const ws = JSON.parse(localStorage.getItem("fotoflex.workspace"));
      const lib = ws[0].library;
      const reset = { zoom: 100, x: 0, y: 0, r: 0, flip: 1 };
      const H = Math.sqrt(3) / 2;
      const center = (i) => {
        const s = (i + 4) % 6;
        const a = [Math.cos((s * Math.PI) / 3), Math.sin((s * Math.PI) / 3)];
        const b = [Math.cos(((s + 1) * Math.PI) / 3), Math.sin(((s + 1) * Math.PI) / 3)];
        return { x: Math.round((a[0] + b[0]) / 1.5) / 2, y: (Math.sign(a[1] + b[1]) * H) / 2 };
      };
      const wholeFace = (item) => {
        const group = crypto.randomUUID();
        return {
          selected: 0,
          tiles: Array.from({ length: 6 }, (_, i) => {
            const c = center(i);
            return { ...reset, ...item, zoom: 200, x: -c.x, y: -c.y, group };
          }),
        };
      };
      const splitFace = (offset) => ({
        selected: 0,
        tiles: Array.from({ length: 6 }, (_, i) => ({
          ...reset,
          ...lib[(offset + i) % lib.length],
        })),
      });

      const facesA = Array.from({ length: faceCount }, (_, i) =>
        i % 3 === 1 ? splitFace(i) : wholeFace(lib[i % lib.length]),
      );
      const facesB = Array.from({ length: 6 }, (_, i) =>
        i % 2 === 0 ? wholeFace(lib[(i + 5) % lib.length]) : splitFace(i + 3),
      );
      ws[0].n = 6;
      ws[0].faces = facesA;
      const projectB = {
        ...structuredClone(ws[0]),
        id: crypto.randomUUID(),
        name: "Large Beta",
        n: 6,
        index: 0,
        faces: facesB,
      };
      localStorage.setItem("fotoflex.workspace", JSON.stringify([ws[0], projectB]));
    },
    { faceCount: FACE_COUNT },
  );

  // Reload so all faces decode cleanly through the normal app startup path.
  await page.reload();
  await page.waitForSelector("#hex");
  await page.waitForTimeout(150);
  const seededInfo = await page.evaluate(() => {
    const ws = JSON.parse(localStorage.getItem("fotoflex.workspace") || "[]");
    return ws[0]?.faces?.map((f) => f.tiles.filter((t) => !t.empty).length);
  });
  if (!seededInfo || seededInfo.some((c) => c !== 6)) {
    throw new Error("Unexpected seeded face counts: " + JSON.stringify(seededInfo));
  }
}

async function runProfile(browser, photoFiles, profile) {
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
      const imgs = [...document.querySelectorAll(".libraryGrid img")];
      return imgs.length === count && imgs.every((i) => i.complete && i.naturalWidth > 0);
    }, PHOTO_COUNT);
  }

  const cdp = await context.newCDPSession(page);
  if (cpuThrottle > 1) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  }

  const results = {};

  // 1. Open Edit faces (Faces -> ...) — separate first painted frame vs intentional CSS animation
  const editFacesFirst = [];
  const editFacesAnim = [];
  for (let i = 0; i < 5; i++) {
    const m = await page.evaluate(async () => {
      const btn = document.querySelector('[aria-label="Face options"]');
      const t0 = performance.now();
      btn.click();
      let readyAt = 0;
      let paintedAt = 0;
      let animMs = 0;
      await new Promise((resolve) => {
        function check() {
          const dlg = document.querySelector(".faceSheet[open]");
          const canvases = dlg ? dlg.querySelectorAll(".faceEdit canvas") : [];
          if (!readyAt && dlg && canvases.length >= 10) {
            readyAt = performance.now();
            const anims = dlg.getAnimations ? dlg.getAnimations() : [];
            animMs = Math.max(0, ...anims.map((a) => a.effect?.getTiming?.().duration || 0));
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
      return { firstFrameMs: paintedAt - t0, animMs };
    });
    editFacesFirst.push(m.firstFrameMs);
    editFacesAnim.push(m.animMs);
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
    const m = await page.evaluate(async (targetIdx) => {
      const rows = document.querySelectorAll("#rows .row button");
      const t0 = performance.now();
      rows[targetIdx].click();
      let readyAt = 0;
      let paintedAt = 0;
      await new Promise((resolve) => {
        function check() {
          const sel = document.querySelectorAll("#rows .row")[targetIdx];
          if (!readyAt && sel?.classList.contains("selected")) {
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
      return paintedAt - t0;
    }, idx);
    switchTimes.push(m);
  }
  results.faceSwitch = stats(switchTimes);

  // 3. Face reorder (Alt+ArrowDown / Alt+ArrowUp on face rows)
  const reorderTimes = [];
  for (let i = 0; i < 5; i++) {
    const dir = i % 2 === 0 ? "ArrowDown" : "ArrowUp";
    const rowIdx = i % 2 === 0 ? 0 : 1;
    const m = await page.evaluate(
      async ({ dir, rowIdx }) => {
        const btn = document.querySelectorAll("#rows .row button")[rowIdx];
        const beforeText = btn.textContent;
        btn.focus();
        const t0 = performance.now();
        btn.dispatchEvent(
          new KeyboardEvent("keydown", { key: dir, altKey: true, bubbles: true, cancelable: true }),
        );
        let paintedAt = 0;
        await new Promise((resolve) => {
          function check() {
            const afterText = document.querySelectorAll("#rows .row button")[rowIdx]?.textContent;
            if (afterText !== beforeText) {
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
        return paintedAt - t0;
      },
      { dir, rowIdx },
    );
    reorderTimes.push(m);
  }
  results.faceReorder = stats(reorderTimes);

  // 4. Triangle selection & multi-selection
  const selectTimes = [];
  for (let i = 0; i < 5; i++) {
    const m = await page.evaluate(async () => {
      const tile0 = document.querySelector('[data-tile="0"]');
      const t0 = performance.now();
      tile0.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }),
      );
      let paintedAt = 0;
      await new Promise((resolve) => {
        function check() {
          if (document.querySelector(".multiBar")) {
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
      return paintedAt - t0;
    });
    selectTimes.push(m);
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
      () => document.querySelector('[aria-label="Edit photo"]').click(),
      () => {
        const c = document.querySelector("#detailPhoto");
        return c && c.width > 0 && c.height > 0;
      },
    );
    cropOpenTimes.push(m.firstFrameMs);

    if (i === 0) {
      // Measure 12 sequential drag frames inside PhotoEditor
      const dragFrames = await page.evaluate(async () => {
        const c = document.querySelector("#detailPhoto");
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
        const deltas = [];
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
        const btns = [...document.querySelectorAll(".floating button")];
        const replaceBtn = btns.find((b) => /Replace|Select photo/.test(b.textContent));
        replaceBtn.click();
      },
      () => {
        const dlg = document.querySelector(".sourcePicker[open]");
        if (!dlg) return false;
        const dlgRect = dlg.getBoundingClientRect();
        const imgs = [...dlg.querySelectorAll(".reuse img")];
        const visibleImgs = imgs.filter((img) => {
          const r = img.getBoundingClientRect();
          return r.bottom >= dlgRect.top && r.top <= dlgRect.bottom;
        });
        const canvases = [...dlg.querySelectorAll(".reuse canvas")];
        return (
          imgs.length >= 12 &&
          visibleImgs.every((img) => img.complete && img.naturalWidth > 0) &&
          canvases.length >= 54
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
        [...document.querySelectorAll("nav a")]
          .find((a) => a.textContent.includes("3D preview"))
          .click(),
      () => {
        const c = document.querySelector(".preview canvas");
        return c && c.width > 0;
      },
    );
    previewOpenTimes.push(m.firstFrameMs);

    if (i === 0) {
      // Wait briefly then trigger a fold and sample rAF deltas during animation
      await page.waitForTimeout(100);
      const foldMetrics = await page.evaluate(async () => {
        const btn = [...document.querySelectorAll(".foldrow button")].find((b) =>
          b.textContent.includes("Fold forward"),
        );
        const deltas = [];
        let last = performance.now();
        const t0 = last;
        let firstFrame = 0;
        let running = true;
        function track(now) {
          if (!firstFrame) firstFrame = performance.now() - t0;
          else deltas.push(now - last);
          last = now;
          if (running) requestAnimationFrame(track);
        }
        btn.click();
        requestAnimationFrame(track);
        await new Promise((resolve) => {
          const check = () => {
            const anyDisabled = [...document.querySelectorAll(".foldrow button")].some(
              (b) => b.disabled,
            );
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
        [...document.querySelectorAll("nav a")]
          .find((a) => a.textContent.includes("Print"))
          .click(),
      () => !!document.querySelector("#layout canvas"),
    );
    printOpenTimes.push(m.firstFrameMs);

    if (i === 0) {
      for (const d of ["40", "45", "50", "55", "48"]) {
        const t0 = performance.now();
        const beforeCanvas = await page.locator("#layout canvas").elementHandle();
        await page.locator("#layout-diameter").fill(d);
        await page.waitForFunction((prev) => {
          const cur = document.querySelector("#layout canvas");
          return cur && cur !== prev;
        }, beforeCanvas);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
        printUpdateTimes.push(performance.now() - t0);
        await beforeCanvas.dispose();
      }
    }

    await page.getByRole("link", { name: "Design" }).click();
    await page.waitForSelector("#hex");
  }
  results.printOpen = stats(printOpenTimes);
  results.printDiameterUpdate = stats(printUpdateTimes);

  // 9. Project switching (Project A <-> Project B, both with large 4000x3000 photos)
  const switchProjectTimes = [];
  for (let i = 0; i < 3; i++) {
    const targetName = i % 2 === 0 ? "Large Beta" : "Large Alpha";
    await page.click(".project");
    await page.waitForSelector(".projectChoice");
    const m = await page.evaluate(async (target) => {
      const btn = [...document.querySelectorAll(".projectChoice")].find((b) =>
        b.textContent.includes(target),
      );
      const t0 = performance.now();
      btn.click();
      let paintedAt = 0;
      await new Promise((resolve) => {
        function check() {
          const hex = document.querySelector("#hex");
          const label = document.querySelector(".project span")?.textContent;
          if (hex && label === target) {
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
      return paintedAt - t0;
    }, targetName);
    switchProjectTimes.push(m);
  }
  results.projectSwitch = stats(switchProjectTimes);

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
  await browser.close();
}
