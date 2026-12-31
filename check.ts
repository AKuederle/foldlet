import "./history.test.ts";
import { moveFace } from "./src/placements.ts";
import { snapshotOf } from "./src/projects.ts";
import { flatStrip, openChain } from "./src/strip.ts";
import { six } from "./src/domain.ts";
import type { State } from "./src/model.ts";
import type { Tile, Point } from "./src/domain.ts";
import { reset } from "./src/projects.ts";
function stub(key: keyof typeof globalThis, value: unknown) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
stub("Image", class {});
function image(width: number, height: number) {
  return Object.assign(new Image(), { width, height });
}
function placed(tile: Tile) {
  assert(!tile.empty);
  return tile;
}
import { stripStages } from "./src/strip.ts";
import { unroll, pinch, choices, flip, design, signature } from "./src/model.ts";
import assert from "node:assert/strict";
function edges(s: State) {
  const seq = s.flatMap((x, i) =>
    unroll(x).map(({ id, order, v }) => ({
      id,
      vs: order.map((j) => v[j]),
      pts: order.map((j) => [0, i + 1, ((i + 1) % 6) + 1][j]),
    })),
  );
  return seq
    .flatMap(({ id, vs, pts }, i) => {
      const b = seq[(i + 1) % seq.length];
      return [0, 2].map((j) =>
        [id * 10 + vs[j], b.id * 10 + b.vs[b.pts.indexOf(pts[j])]].sort().join("-"),
      );
    })
    .sort();
}
for (let n of [3, 4, 6] as const) {
  let { ids, pictures, initial } = design(n);
  assert.equal(Object.keys(pictures).length, 6 * n);
  // Follow the physical hinges independently of the preview. At closure every
  // physical corner must land on its exact model vertex, even in buried layers.
  const stages = stripStages(n, initial);
  const flat = stages[0],
    closed = stages[3];
  assert.equal(flat.length, 3 * n);
  const end = openChain(flat).at(-1)!;
  assert.equal(end.sign, n === 3 ? -1 : 1);
  assert(flat.every((t) => separate(t.pts, end.pts)));
  const overlap = openChain(closed).at(-1)!;
  for (const [i, [x, y]] of overlap.pts.entries()) {
    const [u, v] = closed[0].pts[i];
    assert(Math.hypot(x - u, y - v) < 1e-7);
  }
  for (const [i, t] of flat.entries()) {
    assert.equal(t.back, n === 3 && i >= n && i < 2 * n);
    for (const other of flat.slice(i + 1)) assert(separate(t.pts, other.pts));
  }
  for (const [i, t] of closed.entries()) {
    const wedge = initial.findIndex((p) => unroll(p).some((l) => l.id === t.id));
    const [center, start, end] = t.pts;
    const corner = (k: number) => [
      0.5 + Math.cos(((k - 2) * Math.PI) / 3),
      Math.sqrt(3) / 2 + Math.sin(((k - 2) * Math.PI) / 3),
    ];
    for (const [j, pt] of [center, start, end].entries()) {
      const target = j === 0 ? [0.5, Math.sqrt(3) / 2] : corner(wedge + j - 1);
      assert(Math.hypot(pt[0] - target[0], pt[1] - target[1]) < 1e-7);
    }
    assert.equal(t.sign, 1);
    assert.equal(t.id, flat[i].id);
  }
  function stack(p: State[number]): number[] {
    return Array.isArray(p) ? p.flatMap(stack) : [p.id];
  }
  for (const pat of initial) {
    const ids = stack(pat);
    assert.deepEqual(
      closed
        .filter((t) => ids.includes(t.id))
        .sort((a, b) => b.layer - a.layer)
        .map((t) => t.id),
      ids,
    );
  }
  let q = [initial],
    vis = new Set();
  while (q.length) {
    let s = q.shift()!,
      id = JSON.stringify(s);
    if (vis.has(id)) continue;
    vis.add(id);
    assert.deepEqual(edges(s), edges(initial));
    assert(ids.has(signature(s)) && ids.has(signature(flip(s))));
    for (let k of choices(s)) {
      let x = pinch(s, k);
      assert.deepEqual(pinch(x, 1 - k, true), s);
      q.push(x, pinch(s, k, true));
    }
  }
  console.log(n, vis.size);
}

import { sheet, geometry, packing, finishedSize, formats, formatGroups } from "./src/print.ts";
import {
  autosave,
  create,
  adoptImports,
  discardImports,
  example,
  flushPendingSave,
  importPhoto,
  initial,
  retrySave,
  save,
  decode,
  restoreFaces,
  StorageError,
  WorkspaceConflict,
} from "./src/projects.ts";
import { resetStorageForTesting, stagePhoto, saveState } from "./src/storage.ts";
import { centerOf, wedgeAt, crop, outline } from "./src/render.ts";
import {
  orientCrop,
  centerUpTile,
  allTiles,
  assign,
  members,
  reframe,
  regroup,
  blankFace,
} from "./src/triangles.ts";

// Every printed corner must sample the same photo point in either editor orientation.
for (const tile of allTiles)
  for (const flip of [1, -1] as const) {
    const photo = {
      ...reset,
      name: "Test",
      id: "test",
      img: image(1200, 850),
      flip,
      r: 0.31,
      zoom: 175,
      x: 0.14,
      y: -0.07,
    };
    const placed = orientCrop(photo, centerUpTile, tile);
    function pixels(f: typeof photo | typeof placed, i: number) {
      const { x, y, w, h } = crop(f, i);
      const c = Math.cos((f.r * Math.PI) / 2),
        s = Math.sin((f.r * Math.PI) / 2);
      return outline(i).flatMap(([u, v]) => [
        ((u - x) * f.flip * c + (v - y) * s) / w,
        ((v - y) * c - (u - x) * f.flip * s) / h,
      ]);
    }
    const expected = pixels(photo, centerUpTile);
    for (const actual of [
      pixels(placed, tile),
      pixels(orientCrop(placed, tile, centerUpTile), centerUpTile),
    ]) {
      actual.forEach((v, i) => assert(Math.abs(v - expected[i]) < 1e-8));
    }
  }
function separate(a: Point[], b: Point[]) {
  return [a, b].some((points) =>
    points.some(([x, y], i) => {
      const [u, v] = points[(i + 1) % points.length];
      const projection = ([px, py]: Point) => (u - x) * py - (v - y) * px;
      const l = a.map(projection),
        r = b.map(projection);
      return Math.max(...l) <= Math.min(...r) + 1e-8 || Math.max(...r) <= Math.min(...l) + 1e-8;
    }),
  );
}
for (const n of [3, 4, 6] as const) {
  const m = design(n);
  const pieces = geometry(m, n).flat();
  const whole = finishedSize({ printStyle: "folding", n, format: 0, diameter: 40 });
  const runs = whole.pages.flatMap((page) => geometry(m, n, page));
  assert.deepEqual(
    runs.map((run) => run.length),
    n === 3 ? [10, 8] : [3 * n, 3 * n],
  );
  const chain = openChain(flatStrip(n, m.initial));
  for (const [side, run] of runs.entries()) {
    for (const [i, t] of run.entries()) {
      const leaf = chain[i + side];
      assert.equal(t.pic, m.pictures[leaf.id * leaf.sign * (side ? -1 : 1)]);
      if (i) {
        const prev = run[i - 1];
        for (const v of [0, 1]) {
          const [x, y] = t.pts[t.order[v]];
          assert(prev.pts.some(([a, b]) => Math.hypot(x - a, y - b) < 1e-8));
        }
      }
    }
  }
  const { width, height } = packing(n);
  for (const format of formats.keys()) {
    const { max, value } = finishedSize({ printStyle: "folding", n, format });
    const [, w, h] = formats[format];
    assert.equal(value, 200);
    let previous = 0;
    let lastPlan;
    for (let i = 1; i <= Math.round(max * 10); i++) {
      const diameter = i / 10;
      const { pages, scale } = finishedSize({ printStyle: "folding", n, format, diameter });
      assert(pages.length >= previous);
      for (const page of pages) {
        const bounds = page;
        assert(
          bounds.width * scale <= w * 0.975 + 1e-8 && bounds.height * scale <= h * 0.975 + 1e-8,
        );
      }
      if (lastPlan === pages) continue;
      lastPlan = pages;

      previous = pages.length;
      const printed = new Set();
      for (const page of pages) {
        const triangles = geometry(m, n, page).flat();
        for (const [index, { pts, pic }] of triangles.entries()) {
          printed.add(pic);
          assert(
            pts.every(
              ([x, y]) =>
                x >= -1e-8 && x <= page.width + 1e-8 && y >= -1e-8 && y <= page.height + 1e-8,
            ),
          );
          for (const other of triangles.slice(0, index))
            assert(separate(pts, other.pts), JSON.stringify({ n, format, diameter, page }));
        }
      }
      assert.equal(printed.size, 6 * n);
    }
    assert([1, 2, 3, 6].includes(previous));
    assert.equal(finishedSize({ printStyle: "folding", n, format, diameter: 1 }).pages.length, 1);
    assert(!finishedSize({ printStyle: "folding", n, format, diameter: max + 0.1 }).fits);
    assert(!finishedSize({ printStyle: "folding", n, format, diameter: 0 }).fits);
    for (const diameter of [max, 35.5]) {
      const size = finishedSize({ printStyle: "folding", n, format, diameter });
      assert(size.fits);
      for (const {
        pts: [[x, y], [a, b]],
      } of pieces) {
        assert(Math.abs(2 * Math.hypot(x - a, y - b) * size.scale - diameter) < 1e-8);
      }
    }
  }
  assert.equal(new Set(pieces.map((p) => p.pic)).size, n * 6);
  for (let i = 0; i < pieces.length; i++) {
    const { pts, pic } = pieces[i];
    assert(pts.every(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height));
    for (let j = 0; j < i; j++)
      assert(separate(pts, pieces[j].pts), "overlap " + n + " " + i + " " + j);
    const center = pic.uv.reduce(([x, y], [a, b]) => [x + a / 3, y + b / 3], [0, 0]);
    assert.equal(wedgeAt({ x: center[0], y: center[1] }), (pic.sector + 2) % 6);
  }
}
for (const n of [3, 4, 6] as const) {
  const blank = create("Blank", n);
  assert.equal(blank.diameter, 200);
  assert.equal(formats[blank.format][0], "20 × 30 cm");
  assert.equal(blank.printStyle, "taping");
  assert.equal(finishedSize(blank).pages.length, n === 6 ? 5 : 3);
  assert.equal(blank.faces.length, n);
  assert.equal(blank.n, n);
  assert.deepEqual(blank.library, []);
  assert(blank.faces.every((f) => f.tiles.every((t) => t.empty)));
}
const project = example();
assert.equal(project.n, 3);
assert.equal(project.faces.length, 4);
assert.equal(new Set(project.faces[1].tiles.map((t) => t.name)).size, 6);
assert.deepEqual(
  project.faces.map((f) => allTiles.map((i) => members(f, i).length)),
  [
    [6, 6, 6, 6, 6, 6],
    [1, 1, 1, 1, 1, 1],
    [3, 3, 3, 2, 2, 1],
    [2, 2, 2, 2, 2, 2],
  ],
);
{
  const face = project.faces[0];
  assert.deepEqual(Object.keys(face).sort(), ["selected", "tiles"]);
  assert.deepEqual(members(face, 0), allTiles);
  face.tiles.forEach((t, i) => {
    const c = centerOf(i);
    assert.equal(wedgeAt(c), i);
    assert.equal(t.zoom, 200);
    assert(Math.abs(t.x + c.x) < 1e-10);
    assert(Math.abs(t.y + c.y) < 1e-10);
  });
}
const face = {
  ...project.faces[0],
  tiles: six(project.faces[0].tiles.map((tile) => ({ ...tile, img: image(100, 100) }))),
};
const original = {
  name: "Peak.jpg",
  img: image(800, 1350),
  x: 0.24,
  y: -0.39,
  zoom: 261,
  r: 1,
  flip: -1,
} as const;
const empty = assign(face, allTiles, { empty: true });
assert(empty.tiles.every((t) => t.empty));
assert.deepEqual(members(empty, 2), [2]);
const pair = assign(blankFace(), [5, 0], original);
const adjacent = assign(pair, [1], { ...original, name: "Coast.jpg", id: "a" });
const moved = moveFace({ ...adjacent, selected: 5 }, 1)!;
assert.deepEqual(members(moved, 0), [0, 1]);
assert.equal(moved.selected, 0);
assert.equal(placed(moved.tiles[5]).name, "Coast.jpg");
assert(Math.abs(placed(moved.tiles[5]).r - original.r - 4 / 3) < 1e-8);
const back = moveFace(moved, -1)!;
for (const i of [5, 0, 1]) {
  const before = crop(placed(adjacent.tiles[i]), i),
    after = crop(placed(back.tiles[i]), i);
  assert(Math.hypot(before.x - after.x, before.y - after.y, before.w - after.w) < 1e-8);
}
const disconnected = assign(blankFace(), [0, 2], original);
const blocked = assign(disconnected, [1, 3, 4, 5], original);
assert.equal(moveFace({ ...blocked, selected: 0 }, 1), null);
const skipped = assign(disconnected, [1, 5], original);
assert.deepEqual(members(moveFace({ ...skipped, selected: 0 }, 1)!, 2), [2, 4]);

// The browser serializes local framing and group membership into IndexedDB v4,
// migrates legacy localStorage once, and recovers from closed connections.
function createFakeIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();
  let openCount = 0;
  let photoWrites = 0;
  let afterPut: (() => void) | undefined;
  let forceNextPutError: Error | null = null;
  let activeConnection: { closed: boolean; onclose: (() => void) | null } | null = null;

  const idb = {
    open(_name: string, _version?: number) {
      openCount++;
      const req: {
        result: unknown;
        error: unknown;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      const conn = {
        closed: false,
        onversionchange: null as (() => void) | null,
        onclose: null as (() => void) | null,
        objectStoreNames: {
          contains: (name: string) => stores.has(name),
        },
        createObjectStore(name: string) {
          if (!stores.has(name)) stores.set(name, new Map());
        },
        close() {
          conn.closed = true;
        },
        transaction(names: string | string[], _mode?: string) {
          if (conn.closed) {
            throw new DOMException("The database connection is closing.", "InvalidStateError");
          }
          const list = Array.isArray(names) ? names : [names];
          const backups = new Map(list.map((name) => [name, new Map(stores.get(name) ?? [])]));
          let aborted = false;
          let finished = false;
          let pendingOps = 0;
          const finish = () => {
            if (finished || aborted || pendingOps > 0) return;
            finished = true;
            queueMicrotask(() => {
              if (!aborted) tx.oncomplete?.();
            });
          };
          const tx = {
            error: null as unknown,
            oncomplete: null as (() => void) | null,
            onabort: null as (() => void) | null,
            onerror: null as ((event: { target: { error: unknown } }) => void) | null,
            abort() {
              if (aborted) return;
              aborted = true;
              for (const [name, snap] of backups) stores.set(name, snap);
              queueMicrotask(() => tx.onabort?.());
            },
            objectStore(name: string) {
              const map = stores.get(name)!;
              return {
                transaction: tx,
                getAll() {
                  const request = this.get("unused");
                  const result = { ...request, result: [...map.values()] };
                  request.onsuccess = () => result.onsuccess?.();
                  return result;
                },
                get(key: string) {
                  pendingOps++;
                  const r = {
                    result: map.get(key),
                    error: null as unknown,
                    onsuccess: null as (() => void) | null,
                    onerror: null as ((e: Event) => void) | null,
                  };
                  queueMicrotask(() => {
                    pendingOps--;
                    if (!aborted) {
                      r.result = map.get(key);
                      r.onsuccess?.();
                      finish();
                    }
                  });
                  return r;
                },
                put(value: unknown, key: string) {
                  pendingOps++;
                  const r = {
                    result: key,
                    error: null as unknown,
                    onsuccess: null as (() => void) | null,
                    onerror: null as ((e: Event) => void) | null,
                  };
                  queueMicrotask(() => {
                    pendingOps--;
                    if (aborted) return;
                    if (forceNextPutError) {
                      const err = forceNextPutError;
                      forceNextPutError = null;
                      r.error = err;
                      tx.error = err;
                      tx.onerror?.({ target: { error: err } });
                      tx.abort();
                      return;
                    }
                    if (name === "photos") photoWrites++;
                    map.set(key, value);
                    const callback = afterPut;
                    afterPut = undefined;
                    callback?.();
                    r.onsuccess?.();
                    finish();
                  });
                  return r;
                },
                delete(key: string) {
                  pendingOps++;
                  const r = {
                    result: undefined,
                    error: null as unknown,
                    onsuccess: null as (() => void) | null,
                    onerror: null as ((e: Event) => void) | null,
                  };
                  queueMicrotask(() => {
                    pendingOps--;
                    if (!aborted) {
                      map.delete(key);
                      r.onsuccess?.();
                      finish();
                    }
                  });
                  return r;
                },
              };
            },
          };
          return tx;
        },
      };
      activeConnection = conn;
      req.result = conn;
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {
    idb,
    stores,
    get photoWrites() {
      return photoWrites;
    },
    get openCount() {
      return openCount;
    },
    onNextPut(callback: () => void) {
      afterPut = callback;
    },
    setNextPutError(err: Error | null) {
      forceNextPutError = err;
    },
    simulateMobileClose() {
      if (activeConnection) {
        activeConnection.closed = true;
        activeConnection.onclose?.();
      }
    },
  };
}

{
  const fake = createFakeIndexedDB();
  const storage = new Map([["fotoflex.projects", '[{"name":"old"}]']]);
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: fake.idb });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    },
  });
  resetStorageForTesting();

  assert.deepEqual(await initial(), []);
  const editableProject = {
    ...project,
    faces: project.faces.map((f) => ({
      ...f,
      tiles: six(f.tiles.map((t) => ({ ...t, img: image(1, 1) }))),
    })),
  };
  await save(editableProject);
  const expected = JSON.parse(JSON.stringify([snapshotOf(project)]));
  const workspaceKey = "fotoflex.workspace";
  const catalog = () => fake.stores.get("workspace")!;
  const key = "project:" + project.id;
  const stored = () => catalog().get(key) as { rev: number; project: (typeof expected)[0] };
  assert.equal(stored().rev, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(stored().project)), expected[0]);
  assert.deepEqual((await initial()).map(snapshotOf), expected);

  // Mobile Chrome unexpected IDB close must reopen and save without failing.
  const opensBeforeClose = fake.openCount;
  fake.simulateMobileClose();
  await save({ ...editableProject, name: "Recovered after close" });
  assert.equal(fake.openCount, opensBeforeClose + 1);
  assert.equal((await initial())[0].name, "Recovered after close");

  // WorkspaceConflict aborts atomically: staged photos must not leak into IDB.
  catalog().set(key, {
    ...stored(),
    rev: stored().rev + 1,
    project: { ...expected[0], name: "Other tab edit" },
  });
  // Independent project revisions let another project commit despite stale catalog data.
  await save({ ...editableProject, id: "another", name: "Independent" });
  assert.equal(catalog().has("project:another"), true);
  assert.equal(stored().project.name, "Other tab edit");
  catalog().delete("project:another");
  stagePhoto("conflict-photo", new Blob(["abc"]), new Blob(["t"]));
  await assert.rejects(
    save({
      ...editableProject,
      name: "Local stale edit",
      library: [{ id: "conflict-photo", name: "a.jpg" }],
    }),
    WorkspaceConflict,
  );
  assert.equal(fake.stores.get("photos")!.has("conflict-photo"), false);
  assert.equal(stored().project.name, "Other tab edit");

  // Reload to adopt latest rev, then verify QuotaExceededError rolls back atomically.
  await initial();
  stagePhoto("quota-photo", new Blob(["big"]), new Blob(["t"]));
  fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
  await assert.rejects(
    save({
      ...editableProject,
      name: "Quota edit",
      library: [{ id: "quota-photo", name: "big.jpg" }],
    }),
    (err: unknown) => err instanceof StorageError && err.kind === "quota",
  );
  assert.equal(fake.stores.get("photos")!.has("quota-photo"), false);

  // Coalescing autosave writes the latest scheduled state cleanly.
  autosave({ ...editableProject, name: "Draft 1" });
  autosave({ ...editableProject, name: "Draft 2" });
  autosave({ ...editableProject, name: "Draft 3" });
  await flushPendingSave();
  assert.equal((await initial())[0].name, "Draft 3");

  const beforeWrites = fake.photoWrites;
  stagePhoto("queued", new Blob(["bytes"]), new Blob(["thumb"]));
  const queued = { ...editableProject, library: [{ id: "queued", name: "queued.jpg" }] };
  fake.onNextPut(() => autosave({ ...queued, name: "During import" }));
  autosave(queued);
  await flushPendingSave();
  assert.equal(fake.photoWrites - beforeWrites, 1, "queued edits must not rewrite originals");
  assert.equal(stored().project.name, "During import");

  // Switching away must observe failures from edits accepted during the flush.
  fake.onNextPut(() => {
    fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
    autosave({ ...editableProject, name: "Latest during flush" });
  });
  autosave({ ...editableProject, name: "First during flush" });
  await assert.rejects(flushPendingSave(), StorageError);
  await retrySave();
  assert.equal((await initial())[0].name, "Latest during flush");

  fake.setNextPutError(new DOMException("Transaction aborted", "AbortError"));
  autosave({ ...editableProject, name: "Unexpected abort" });
  await assert.rejects(flushPendingSave(), StorageError);
  assert.equal(saveState.get().status, "error");
  await retrySave();
  assert.equal((await initial())[0].name, "Unexpected abort");

  // A pending autosave scheduled before an explicit save must not overwrite it afterward.
  autosave({ ...editableProject, name: "Older autosave" });
  await save({ ...editableProject, name: "Newer explicit save" });
  await flushPendingSave();
  assert.equal((await initial())[0].name, "Newer explicit save");

  // A failed explicit save (e.g. failed delete/restore) must not replace the retry target.
  fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
  autosave({ ...editableProject, name: "Unsaved edit" });
  await assert.rejects(flushPendingSave(), StorageError);
  fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
  await assert.rejects(
    save({ ...editableProject, name: "Rejected explicit save" }),
    (err: unknown) => err instanceof StorageError && err.kind === "quota",
  );
  await retrySave();
  assert.equal((await initial())[0].name, "Unsaved edit");

  // A retry queued behind an in-flight explicit save must not overwrite the explicit save
  // if that explicit save succeeds; a later autosave C after retry + save(B) must still win.
  fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
  autosave({ ...editableProject, name: "Failed autosave A" });
  await assert.rejects(flushPendingSave(), StorageError);
  const explicit = save({ ...editableProject, name: "Explicit save B" });
  const queuedRetry = retrySave();
  await Promise.all([explicit, queuedRetry]);
  assert.equal(saveState.get().status, "saved");
  assert.equal((await initial())[0].name, "Explicit save B");

  fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
  autosave({ ...editableProject, name: "Failed autosave A2" });
  await assert.rejects(flushPendingSave(), StorageError);
  const retryFirst = retrySave();
  const explicitSecond = save({ ...editableProject, name: "Explicit save B2" });
  autosave({ ...editableProject, name: "Latest autosave C2" });
  await Promise.all([retryFirst, explicitSecond]);
  await flushPendingSave();
  assert.equal((await initial())[0].name, "Latest autosave C2");

  // If a newer edit arrives while a failing autosave + queued retry are running,
  // the retry completing must automatically drain the newer edit without a manual flush.
  fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
  autosave({ ...editableProject, name: "Failing A3" });
  await Promise.resolve();
  const retryA3 = retrySave();
  autosave({ ...editableProject, name: "Pending B3" });
  await retryA3;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await initial())[0].name, "Pending B3");

  // Malformed workspace records must reject instead of opening as empty.
  const validSnapshot = stored();
  catalog().set(key, { project: expected[0] });
  await assert.rejects(initial, /corrupted/);
  assert.deepEqual(catalog().get(key), { project: expected[0] });
  catalog().clear();
  catalog().set("current", { rev: 42, projects: [validSnapshot.project] });
  assert.equal((await initial())[0].name, "Pending B3");
  assert.equal(stored().rev, 42);
  assert.equal(catalog().has("current"), false);

  // Legacy localStorage migration: invalid or newer snapshots are rejected untouched;
  // valid legacy snapshots migrate once into IDB and remove the localStorage key.
  fake.stores.get("workspace")!.clear();
  storage.set(workspaceKey, JSON.stringify([{ ...expected[0], schemaVersion: 999 }]));
  await assert.rejects(initial, /newer version/);
  assert.ok(storage.has(workspaceKey));
  const overlapping = structuredClone(expected[0]);
  overlapping.faces[0].placements[0].triangles = [0, 0];
  const storedFace = project.faces[0];
  for (const invalid of [
    overlapping,
    { ...project, library: [{ name: "../unknown.jpg" }] },
    {
      ...project,
      faces: [{ ...storedFace, tiles: storedFace.tiles.slice(1) }, ...project.faces.slice(1)],
    },
    { ...project, faces: [{ ...storedFace, selected: 6 }, ...project.faces.slice(1)] },
  ]) {
    const snapshot = JSON.stringify([invalid]);
    storage.set(workspaceKey, snapshot);
    await assert.rejects(initial, { name: "ParseError" });
    assert.equal(storage.get(workspaceKey), snapshot);
  }
  const localPhoto = { id: "local", name: "Family album 2026.jpg" };
  storage.set(workspaceKey, JSON.stringify([{ ...project, library: [localPhoto] }]));
  assert.deepEqual((await initial())[0].library, [localPhoto]);
  assert.equal(storage.has(workspaceKey), false);
  assert.equal(storage.get("fotoflex.projects"), '[{"name":"old"}]');

  // Overlapping imports of identical bytes for the same project consolidate onto one ID.
  const origImage = globalThis.Image;
  const origCreateURL = URL.createObjectURL;
  const origRevokeURL = URL.revokeObjectURL;
  Object.defineProperty(globalThis, "Image", {
    configurable: true,
    value: class {
      src = "";
      naturalWidth = 10;
      naturalHeight = 10;
      decode() {
        return new Promise<void>((resolve) => setTimeout(resolve, 10));
      }
    },
  });
  URL.createObjectURL = () => "blob:fake";
  URL.revokeObjectURL = () => {};
  try {
    const fileA = new Blob(["same-bytes-for-concurrent-import"], { type: "image/jpeg" });
    const fileB = new Blob(["same-bytes-for-concurrent-import"], { type: "image/jpeg" });
    const [first, second] = await Promise.all([
      importPhoto([], "a.jpg", fileA, "proj-concurrent"),
      importPhoto([], "b.jpg", fileB, "proj-concurrent"),
    ]);
    assert.equal(first.photo.id, second.photo.id);
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    // If the creator cancels after another placement adopted/committed the shared import,
    // discardImports must keep the committed original intact; only a committed deletion removes it.
    await save({
      ...editableProject,
      library: [{ id: first.photo.id!, name: first.photo.name, hash: first.photo.hash }],
    });
    assert.equal(fake.stores.get("photos")!.has(first.photo.id!), true);
    await discardImports([{ id: first.photo.id!, name: first.photo.name }]);
    assert.equal(fake.stores.get("photos")!.has(first.photo.id!), true);
    fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
    await assert.rejects(save(editableProject), StorageError);
    assert.equal(fake.stores.get("photos")!.has(first.photo.id!), true);
    await save(editableProject);
    assert.equal(fake.stores.get("photos")!.has(first.photo.id!), false);

    // If the creator cancels BEFORE commit while another overlapping import holds a claim,
    // the shared staged blob must remain staged for the surviving import to commit.
    const fileC = new Blob(["shared-before-commit"], { type: "image/jpeg" });
    const [drop1, drop2] = await Promise.all([
      importPhoto([], "c1.jpg", fileC, "proj-concurrent"),
      importPhoto([], "c2.jpg", fileC, "proj-concurrent"),
    ]);
    assert.equal(drop1.photo.id, drop2.photo.id);
    await discardImports([drop1.photo]);
    await save({
      ...editableProject,
      library: [{ id: drop2.photo.id!, name: drop2.photo.name, hash: drop2.photo.hash }],
    });
    assert.equal(fake.stores.get("photos")!.has(drop2.photo.id!), true);
    await save(editableProject);
    assert.equal(fake.stores.get("photos")!.has(drop2.photo.id!), false);

    // Cancelling a batch containing two identical staged photos releases both claims so
    // a subsequent upload of the same bytes creates a fresh library entry.
    const fileD = new Blob(["duplicate-in-cancelled-batch"], { type: "image/jpeg" });
    const dup1 = await importPhoto([], "d1.jpg", fileD, "proj-concurrent");
    const dup2 = await importPhoto([], "d2.jpg", fileD, "proj-concurrent");
    assert.equal(dup1.created, true);
    assert.equal(dup1.claimed, true);
    assert.equal(dup2.created, false);
    assert.equal(dup2.claimed, true);
    await discardImports([dup1.photo, dup2.photo]);
    const readded = await importPhoto([], "d3.jpg", fileD, "proj-concurrent");
    assert.equal(readded.created, true);
    assert.notEqual(readded.photo.id, dup1.photo.id);
    const duplicate = await importPhoto([], "repeat.jpg", fileD, "proj-concurrent");
    adoptImports([readded.photo, duplicate.photo]);
    fake.setNextPutError(new DOMException("Full", "QuotaExceededError"));
    await assert.rejects(save({ ...editableProject, library: [readded.photo] }), StorageError);
    await save(editableProject);
    await discardImports([readded.photo]);
    const renamed = await importPhoto([], "renamed.jpg", fileD, "proj-concurrent");
    assert.equal(renamed.created, true);
    assert.equal(renamed.photo.name, "renamed.jpg");
    await discardImports([renamed.photo]);

    // A staged import needs a finalizer if cancellation races the non-abortable
    // browser decoder. A later retry should acquire a fresh import.
    const cancelledImport = new AbortController();
    const cancelling = new Blob(["cancelled-import"], { type: "image/jpeg" });
    const decodeImage = Image.prototype.decode;
    Image.prototype.decode = async function () {
      cancelledImport.abort();
    };
    try {
      await assert.rejects(
        importPhoto([], "stop.jpg", cancelling, "proj-concurrent", cancelledImport.signal),
      );
    } finally {
      Image.prototype.decode = decodeImage;
    }
    const retry = await importPhoto([], "retry.jpg", cancelling, "proj-concurrent");
    assert.equal(retry.created, true);
    await discardImports([retry.photo]);

    // Cancelling a repair must not leave bytes that hide a missing original.
    const missing = { id: "missing-repair", name: "lost.jpg", hash: retry.photo.hash };
    const stopRepair = new AbortController();
    Image.prototype.decode = async () => {
      stopRepair.abort();
    };
    try {
      await assert.rejects(
        importPhoto([missing], "lost.jpg", cancelling, "proj-concurrent", stopRepair.signal),
      );
    } finally {
      Image.prototype.decode = decodeImage;
    }
    const repaired = await importPhoto([missing], "lost.jpg", cancelling, "proj-concurrent");
    assert.equal(repaired.repaired, true);
    assert.equal(repaired.photo.id, missing.id);
    await importPhoto([missing], "lost.jpg", cancelling, "proj-concurrent");
    await discardImports([repaired.photo]);
    const fresh = await importPhoto([], "lost.jpg", cancelling, "proj-concurrent");
    assert.equal(fresh.created, true);
    assert.notEqual(fresh.photo.id, missing.id);
    await discardImports([fresh.photo]);
  } finally {
    if (origImage)
      Object.defineProperty(globalThis, "Image", { configurable: true, value: origImage });
    else Reflect.deleteProperty(globalThis, "Image");
    URL.createObjectURL = origCreateURL;
    URL.revokeObjectURL = origRevokeURL;
  }

  resetStorageForTesting();
  Reflect.deleteProperty(globalThis, "localStorage");
  Reflect.deleteProperty(globalThis, "indexedDB");
}

// A six-triangle group uses the same framing as any smaller selection.
for (const flip of [-1, 1] as const)
  for (const r of [-2, 0, 0.13, 0.5, 1.75, 3.8]) {
    const photo = {
      name: "Peak.jpg" as const,
      img: image(1600, 940),
      flip,
      r,
      x: 3,
      y: -2,
      zoom: 132,
    };
    const whole = crop(photo, allTiles);
    const tiles = assign(face, allTiles, photo).tiles;
    for (const tile of [allTiles, ...allTiles]) {
      const bounds = crop(photo, tile);
      for (const [x, y] of outline(tile)) {
        const dx = flip * (x - bounds.x),
          dy = y - bounds.y,
          angle = (r * Math.PI) / 2;
        assert(Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) <= bounds.w / 2 + 1e-8);
        assert(Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)) <= bounds.h / 2 + 1e-8);
      }
      if (Array.isArray(tile)) continue;
      const piece = crop(placed(tiles[tile]), tile),
        c = centerOf(tile);
      assert(Math.abs(piece.w - whole.w) < 1e-8);
      assert(Math.hypot(piece.x + c.x - whole.x, piece.y + c.y - whole.y) < 1e-8);
    }
  }

// Any subset of wedges can share a crop, including disconnected selections.
for (let mask = 1; mask < 64; mask++) {
  const ids = allTiles.filter((i) => mask & (1 << i));
  if (ids.length === 1) continue;
  const photo = { ...original, r: 0.43 };
  const grouped = assign(face, ids, photo);
  const restoredGroup = regroup(grouped, ids).face;
  assert(restoredGroup);
  assert.deepEqual(
    restoredGroup.tiles.map(({ group, ...t }) => t),
    grouped.tiles.map(({ group, ...t }) => t),
  );
  const changed = structuredClone(grouped);
  placed(changed.tiles[ids[0]]).r += 4;
  assert(regroup(changed, ids).face);
  placed(changed.tiles[ids[0]]).zoom += 20;
  const { preview } = regroup(changed, ids);
  assert(preview);
  const clamped = crop(preview, ids);
  assert(Math.hypot(preview.x - clamped.x, preview.y - clamped.y) < 1e-8);
  const frame = crop(photo, ids);
  for (const i of ids) {
    assert.deepEqual(members(grouped, i), ids);
    const restored = crop(reframe(placed(grouped.tiles[i]), i, ids), ids);
    assert(Math.hypot(restored.x - frame.x, restored.y - frame.y, restored.w - frame.w) < 1e-8);
  }
}
const ids = formatGroups.flatMap((g) => g.ids);
assert.deepEqual(
  ids.sort((a, b) => a - b),
  Array.from(formats.keys()),
);
assert.deepEqual(
  formatGroups[0].ids.map((i) => formats[i].slice(1, 3)),
  [
    [150, 50],
    [130, 90],
    [100, 100],
    [150, 100],
    [170, 110],
    [180, 130],
    [150, 150],
    [200, 150],
    [200, 200],
    [300, 200],
  ],
);

assert.equal(
  finishedSize({ printStyle: "folding", n: 6, format: 2, diameter: 53.7 }).pages.length,
  1,
);
assert.equal(
  finishedSize({ printStyle: "folding", n: 6, format: 2, diameter: 53.8 }).pages.length,
  2,
);

{
  const pair = finishedSize({ ...create("Pair", 3), format: 7, diameter: 150 });
  assert.equal(pair.pages.length, 9);
  assert(pair.pages.every((p) => "cuts" in p && p.cuts.length === 4));
  const square = {
    ...create("Square", 3),
    format: formats.findIndex(([label]) => label === "6 × 6 in"),
  };
  assert(finishedSize({ ...square, diameter: 284.8 }).fits);
  assert(!finishedSize({ ...square, diameter: 284.9 }).fits);
}
for (const [n, diameter, count] of [
  [4, 200, 3],
  [6, 200, 5],
  [4, 80, 1],
  [6, 70, 1],
] as const) {
  const project = { ...create("Taped", n), printStyle: "taping" as const, diameter };
  const plan = finishedSize(project);
  assert.equal(plan.pages.length, count);
  assert.equal(plan.scale, diameter / 2);
  const model = design(n);
  const source = geometry(model, n).flat();
  const seen = new Set<string>();
  const orientation = ([[x, y], [a, b], [u, v]]: Point[]) =>
    Math.sign((a - x) * (v - y) - (b - y) * (u - x));
  for (const page of plan.pages) {
    const pieces = geometry(model, n, page).flat();
    assert("cuts" in page && page.cuts.length);
    if (n === 4 && diameter === 200) assert.equal(page.cuts.length, 9);
    if (diameter === 80) assert(page.cuts.length <= 15);
    if (diameter === 70) assert(page.cuts.length <= 18);
    for (const [i, t] of pieces.entries()) {
      seen.add(t.name);
      const original = source.find((s) => s.name === t.name)!;
      assert.equal(t.pic, original.pic);
      assert.equal(orientation(t.pts), orientation(original.pts));
      for (const other of pieces.slice(0, i)) assert(separate(t.pts, other.pts));
      for (const [k, [x, y]] of t.pts.entries()) {
        const [a, b] = t.pts[(k + 1) % 3];
        assert(Math.abs(Math.hypot(a - x, b - y) - 1) < 1e-8);
        assert(
          page.cuts.some(
            ([[u, v], [p, q]]) =>
              Math.abs((x - u) * (q - v) - (y - v) * (p - u)) < 1e-8 &&
              Math.abs((a - u) * (q - v) - (b - v) * (p - u)) < 1e-8,
          ),
        );
      }
    }
  }
  assert.equal(seen.size, n * 6);
}
for (const [diameter, lengths] of [
  [40, [18, 18]],
  [80, [12, 6, 11, 7]],
  [100, [6, 1, 5, 6, 6, 6, 6]],
] as const) {
  const { pages } = finishedSize({ n: 6, format: 0, diameter, printStyle: "folding" });
  assert.equal(pages.length, 1);
  const runs = geometry(design(6), 6, pages[0]);
  assert.deepEqual(
    runs.map((r) => r.length),
    lengths,
  );
  if (diameter === 80)
    for (const [i, t] of runs.flat().slice(1, 18).entries()) {
      const reverse = runs.flat()[i + 18];
      assert.equal(reverse.name.replace("′", ""), t.name);
    }
}
const labels: string[] = [];
const strokes: Point[][] = [];
let blue = 0;
let path: Point[] = [];

const draws: { source: { width: number }; bounds: number[] }[] = [];
const centreArcs: Point[] = [],
  dots: Point[] = [];
const ctx = new Proxy(
  {
    arc(x: number, y: number, radius: number, start: number, end: number) {
      if (radius < 1 && end - start === 2 * Math.PI) dots.push([x, y]);
      if (Math.abs(end - start - Math.PI / 3) < 1e-8) centreArcs.push([x, y]);
    },
    beginPath() {
      path = [];
    },
    moveTo(x: number, y: number) {
      path.push([x, y]);
    },
    lineTo(x: number, y: number) {
      path.push([x, y]);
    },
    strokeStyle: "",
    stroke() {
      if (this.strokeStyle === "#006799") blue++;
      strokes.push(path);
    },
    drawImage(source: { width: number }, ...bounds: number[]) {
      draws.push({ source, bounds });
    },
    fillText(text: string) {
      labels.push(text);
    },
  },
  { get: (target, key) => Reflect.get(target, key) ?? (() => {}) },
);
stub("document", { createElement: () => ({ getContext: () => ctx }) });
for (const [diameter, expected] of [
  [40, 0],
  [80, 4],
  [100, 11],
] as const) {
  const settings = { ...create("Joins", 6), format: 0, printStyle: "folding" as const, diameter };
  blue = 0;
  sheet(settings, design(6), 140, true);
  assert.equal(blue, expected);
  dots.length = centreArcs.length = labels.length = 0;
}
for (const n of [3, 4, 6] as const) {
  const model = design(n);
  const project = create("Marks", n);
  const expected = Array.from(
    { length: 6 * n },
    (_, i) => "ABCDEF"[Math.floor(i / 6)] + ((i % 6) + 1),
  ).sort();

  for (const printStyle of ["folding", "taping"] as const) {
    const settings = { ...project, printStyle, diameter: 150 };
    const plan = finishedSize(settings);
    for (const [i, page] of plan.pages.entries()) {
      strokes.length = 0;
      sheet(settings, model, 300, false, i);
      assert.deepEqual(labels, []);
      assert.deepEqual(centreArcs, []);
      assert.deepEqual(dots, []);
      assert.equal(strokes.length, 1);
      const points = strokes[0];
      if ("cuts" in page) {
        assert.equal(points.length, page.cuts.length * 4);
        for (const [k, [[x, y], [u, v]]] of page.cuts.entries()) {
          const dx = u - x,
            dy = v - y,
            len = Math.hypot(dx, dy);
          const ends = points.slice(k * 4, k * 4 + 4);
          for (const [j, [a, b]] of ends.entries()) {
            assert(Math.abs((a - x) * dy - (b - y) * dx) < 1e-8);
            const along = ((a - x) * dx + (b - y) * dy) / len;
            assert(j < 2 ? along < 0 : along > len);
            assert(
              Math.abs(a - page.width / 2) * plan.scale < 150 &&
                Math.abs(b - page.height / 2) * plan.scale < 100,
            );
          }
        }
      } else
        assert.equal(
          points.length,
          2 * geometry(model, n, page).reduce((sum, run) => sum + run.length - 1, 0),
        );
    }
    const mappedPieces: string[] = [];
    const chain = flatStrip(n, model.initial);
    const sides = chain.flatMap(({ id, sign }) => [
      model.pictures[id * sign],
      model.pictures[-id * sign],
    ]);

    for (const [i, page] of plan.pages.entries()) {
      sheet(settings, model, 140, true, i);
      assert.deepEqual(
        centreArcs.splice(0),
        geometry(model, n, page)
          .flat()
          .map(({ pic, pts }) => pts[pic.uv.findIndex(([u, v]) => u === 0 && v === 0)]),
      );
      const marked = geometry(model, n, page).flat();
      assert.equal(dots.length, marked.length);
      for (const [j, [x, y]] of dots.splice(0).entries()) {
        const [u, v] = marked[j].pts[0];
        assert(Math.hypot(x - u, y - v) < 0.2);
      }
      mappedPieces.push(...labels.filter((_, idx) => idx % 2 === 1));
      assert.deepEqual(
        labels.splice(0),
        geometry(model, n, page).flatMap((strip) =>
          strip.flatMap(({ pic }) => {
            const index = sides.indexOf(pic);
            return [
              index === 1
                ? String(3 * n + 1)
                : String(Math.floor(index / 2) + 1) + (index % 2 ? "′" : ""),
              "ABCDEF"[pic.face] + (((pic.sector + 2) % 6) + 1),
            ];
          }),
        ),
      );
    }
    assert.deepEqual(mappedPieces.sort(), [...expected].sort());
  }
}
{
  const original = image(4000, 3000);
  const printProject = create("Print source", 3);
  printProject.diameter = 50;
  printProject.faces[0].tiles[0] = { ...example().faces[1].tiles[0], img: original, zoom: 120 };

  sheet(printProject, design(3), 140, false);
  const preview = draws.at(-1)!;
  assert.equal(preview.source.width, 768);
  sheet(printProject, design(3), 300, false);
  assert.equal(draws.at(-1)!.source, original);
  assert.deepEqual(draws.at(-1)!.bounds, preview.bounds);
}
Reflect.deleteProperty(globalThis, "document");

// Local files with identical metadata still need independent previews.
import { refreshFolder, scanFolder, source } from "./src/sources.ts";
import { photoQueries, previewOptions, evictFiles } from "./src/thumbnails.ts";
{
  const a = new File(["a"], "same.jpg"),
    b = new File(["b"], "same.jpg");
  const original = globalThis.createImageBitmap;
  const revoked: string[] = [];
  const revoke = URL.revokeObjectURL;
  let loads = 0;
  stub("createImageBitmap", async () => {
    loads++;
    return { width: 12, height: 10, close() {} };
  });
  URL.revokeObjectURL = (url) => {
    revoked.push(url);
    revoke(url);
  };
  try {
    const load = (file: File) => photoQueries.fetchQuery(previewOptions({ file }));
    const [first, second] = await Promise.all([load(a), load(a)]);
    assert.equal(first, second);
    assert.equal(await load(a), first);
    assert.equal(loads, 1);
    const other = await load(b);
    assert.notEqual(first, other);
    evictFiles(new Set([a]));
    assert.deepEqual(revoked, [first]);
    assert.equal(await load(b), other);
    assert.equal(loads, 2);
    photoQueries.clear();
    assert.deepEqual(revoked, [first, other]);
    const expired = await photoQueries.fetchQuery({ ...previewOptions({ file: a }), gcTime: 0 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(revoked, [first, other, expired]);
    // Cancelling during the last hash must release the prefetched preview.
    const interrupted = new AbortController();
    const cancellingFile = new File(["photo"], "stop.jpg", { type: "image/jpeg" });
    cancellingFile.arrayBuffer = async () => {
      interrupted.abort();
      return new ArrayBuffer(0);
    };
    const cancelled = source("Test", { key: "", name: "Photos" }, () => [
      { key: "stop", name: cancellingFile.name, file: cancellingFile },
    ]);
    await assert.rejects(scanFolder(cancelled, interrupted.signal), { name: "AbortError" });
    assert(cancelled.signal.aborted);
    assert.equal(photoQueries.getQueryCache().getAll().length, 0);

    // A native handle can return a File that becomes unreadable between
    // listing and hashing. Do not lose the old folder or its selections.
    const originalFolder = await scanFolder(
      source("Device", { key: "", name: "Album" }, () => [{ key: a.name, name: a.name, file: a }]),
      new AbortController().signal,
    );
    b.arrayBuffer = async () => {
      throw new DOMException("File moved", "NotReadableError");
    };
    const replacement = source("Device", originalFolder.root, () => [
      { key: b.name, name: b.name, file: b },
    ]);
    await assert.rejects(refreshFolder(originalFolder, replacement), /previous listing/);
    assert(replacement.signal.aborted);
    assert(!originalFolder.signal.aborted);
    originalFolder.disconnect();
    Reflect.deleteProperty(b, "arrayBuffer");

    // Reject oversized trees before decoding previews.
    const beforeScan = loads;
    const tree = (count: number) =>
      source("Test", { key: "", name: "Photos" }, ({ key }) => {
        if (key === "private") throw Error("Access denied");
        const entries = Array.from({ length: key ? count - 50 : 50 }, (_, i) => ({
          key: key + "/" + i,
          name: i + ".jpg",
          file: new File(["photo"], i + ".jpg", { type: "image/jpeg" }),
        }));
        return key
          ? entries
          : [
              ...entries,
              { folder: true, key: "private", name: "Private" },
              { folder: true, key: "child", name: "Trip" },
            ];
      });
    const signal = new AbortController().signal;
    await assert.rejects(scanFolder(tree(101), signal), /dedicated folder/);
    assert.equal(loads, beforeScan);
    const folder = await scanFolder(tree(100), signal);
    assert.equal(folder.photos.length, 100);
    assert(folder.unreadable);
    assert.equal(folder.photos[50].label, "Trip/0.jpg");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert(loads > beforeScan);
    folder.disconnect();
    const pending = load(b);
    evictFiles([b]);
    await assert.rejects(pending, /CancelledError/);
    assert.equal(photoQueries.getQueryCache().getAll().length, 0);
  } finally {
    globalThis.createImageBitmap = original;
    URL.revokeObjectURL = revoke;
  }
}

// Hold browser image loads open to check rolling concurrency and failure isolation.
{
  const started: DeferredImage[] = [];
  const failures: string[] = [];
  class DeferredImage {
    onload?: () => void;
    onerror?: () => void;
    async decode() {}
    set src(_url: string) {
      if (this.onload) started.push(this);
    }
  }
  stub("Image", DeferredImage);
  try {
    const tiles = Array.from({ length: 6 }, (_, i) => ({
      ...reset,
      id: crypto.randomUUID(),
      name: `photo-${i}`,
    }));
    for (const tile of tiles) await decode(tile, new Blob(["test"]));
    const restored = restoreFaces([{ selected: 0, tiles: six(tiles) }], ({ name }) =>
      failures.push(name),
    );
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    await flush();
    assert.equal(started.length, 3);
    started[0].onload!();
    started[1].onerror!();
    await flush();
    assert.equal(started.length, 5); // both free slots refill while the third is still loading
    started[2].onload!();
    await flush();
    assert.equal(started.length, 6);
    for (const image of started.slice(3)) image.onload!();
    const [face] = await restored;
    assert.deepEqual(failures, ["photo-1"]);
    assert.equal(face.tiles[1].unavailable, tiles[1]);
    for (const i of [0, 2, 3, 4, 5]) assert.equal(face.tiles[i].img, started[i]);
  } finally {
    Reflect.deleteProperty(globalThis, "Image");
  }
}

// A failed IndexedDB request must leave successful reads in the same batch intact.
{
  resetStorageForTesting();
  const tx = {
    oncomplete() {},
    onabort() {},
    objectStore: () => ({
      transaction: tx,
      get(id: string) {
        const req = { result: new Blob([id]), onsuccess() {}, onerror(_event: Event) {} };
        queueMicrotask(() => {
          if (id === "good") req.onsuccess();
          else {
            const error = new Event("error", { cancelable: true });
            req.onerror?.(error);
            if (error.defaultPrevented) tx.oncomplete();
            else tx.onabort();
          }
        });
        return req;
      },
    }),
  };
  stub("indexedDB", {
    open() {
      const req = { result: { transaction: () => tx, close() {} }, onsuccess() {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  });
  stub(
    "Image",
    class {
      onload!: () => void;
      set src(_value: string) {
        queueMicrotask(this.onload);
      }
    },
  );
  const failures: string[] = [];
  const tiles = ["good", "bad", "good", "bad", "good", "bad"].map((id) => ({
    ...reset,
    id,
    name: id,
  }));
  const [face] = await restoreFaces([{ selected: 0, tiles: six(tiles) }], ({ name }) =>
    failures.push(name),
  );
  assert.deepEqual(failures, ["bad"]);
  assert.ok(face.tiles[0].img);
  assert.equal(face.tiles[1].unavailable, tiles[1]);
  resetStorageForTesting();
  Reflect.deleteProperty(globalThis, "Image");
  Reflect.deleteProperty(globalThis, "indexedDB");
}

// HEIC detection identifies real HEIC containers and accepts extension-only files without hijacking AVIF.
{
  const { readFileSync } = await import("node:fs");
  const { isHeicBytes, isSupportedImage } = await import("./src/heic.ts");
  const { imageFiles } = await import("./src/projects.ts");

  assert.equal(isHeicBytes(new Uint8Array(readFileSync("fixtures/sample-opaque.heic"))), true);
  assert.equal(isHeicBytes(new Uint8Array(readFileSync("fixtures/sample-alpha.heic"))), true);
  assert.equal(isHeicBytes(new Uint8Array(readFileSync("fixtures/preview-v1.png"))), false);
  assert.equal(isHeicBytes(new Uint8Array(readFileSync("public/Peak.jpg"))), false);

  const ftyp = (major: string, ...compat: string[]) => {
    const size = 16 + compat.length * 4;
    const buf = new Uint8Array(size);
    new DataView(buf.buffer).setUint32(0, size, false);
    const write = (offset: number, text: string) => {
      for (let i = 0; i < 4; i++) buf[offset + i] = text.charCodeAt(i);
    };
    write(4, "ftyp");
    write(8, major);
    compat.forEach((brand, i) => write(16 + i * 4, brand));
    return buf;
  };
  assert.equal(isHeicBytes(ftyp("mif1", "heic")), true);
  assert.equal(isHeicBytes(ftyp("mif1", "msf1")), true);
  assert.equal(isHeicBytes(ftyp("mif1", "avif")), false);
  assert.equal(isHeicBytes(ftyp("avif", "mif1")), false);
  assert.equal(isHeicBytes(ftyp("isom", "mp41")), false);

  assert.equal(isSupportedImage({ name: "IMG_0001.HEIC", type: "" }), true);
  assert.equal(isSupportedImage({ name: "photo.heif", type: "application/octet-stream" }), true);
  assert.equal(isSupportedImage({ name: "photo.jpg", type: "image/jpeg" }), true);
  assert.equal(isSupportedImage({ name: "notes.txt", type: "text/plain" }), false);

  const selected = imageFiles([
    new File([""], "IMG_0001.HEIC", { type: "" }),
    new File([""], "notes.txt", { type: "text/plain" }),
    new File([""], "photo.jpg", { type: "image/jpeg" }),
  ]);
  assert.deepEqual(
    selected.map((f) => f.name),
    ["IMG_0001.HEIC", "photo.jpg"],
  );
}
