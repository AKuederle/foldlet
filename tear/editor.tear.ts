import { choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";
import { readFile } from "node:fs/promises";
import type { Page } from "playwright";
import { closePage, openPage, reloadAfterSave } from "./browser.ts";

const photos = ["Coast.jpg", "Peak.jpg"];
type Action = { op: "place"; tile: number; photo: string } | { op: "Undo" | "Redo" | "reload" };
type Face = (string | null)[];
type State = { past: Face[]; face: Face; future: Face[] };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function observe(page: Page) {
  await page.locator("#hex").waitFor();
  const library = page.locator(".libraryGrid button");
  const tiles = await page
    .locator("[data-tile]")
    .evaluateAll((buttons) => buttons.map((button) => Boolean(button.querySelector("canvas"))));
  return {
    photos: (
      await library.evaluateAll((items) => items.map((item) => item.getAttribute("title")))
    ).sort(),
    selected: Number(
      await page.locator("[data-tile][aria-pressed=true]").getAttribute("data-tile"),
    ),
    active: await page
      .locator(".libraryGrid button[aria-pressed=true]")
      .evaluateAll((items) => items.map((item) => item.getAttribute("title"))),
    tiles,
    undo: await button(page, "Undo").isEnabled(),
    redo: await button(page, "Redo").isEnabled(),
  };
}

const browser = host<Page, Action, void, Awaited<ReturnType<typeof observe>>>({
  open: () =>
    openPage(async (page) => {
      await button(page, "Start blank").click();
      await button(page, "Continue").click();
      await button(page, "Create project").click();
      const files = await Promise.all(
        photos.map(async (name) => ({
          name,
          mimeType: "image/jpeg",
          buffer: await readFile(new URL("../public/" + name, import.meta.url)),
        })),
      );
      // A renamed duplicate must share the original library entry.
      await page.locator("#files").setInputFiles([...files, { ...files[0], name: "Again.jpg" }]);
      await button(page, "Place Peak.jpg").waitFor();
    }),
  close: closePage,
  observe,
  async act(page, action) {
    if (action.op === "reload") {
      await reloadAfterSave(page);
    } else if (action.op === "place") {
      await button(page, "Triangle " + (action.tile + 1)).click();
      const photo = button(page, "Place " + action.photo);
      await photo.click();
      await page.locator(".libraryGrid [aria-pressed=true]").and(photo).waitFor();
    } else {
      await button(page, action.op).click();
    }
  },
});

export default test<Action, State, { browser: typeof browser }>({
  id: "edit-photos",
  hosts: { browser },
  maxSteps: 10,
  state: () => ({ past: [], face: Array(6).fill(null), future: [] }),
  choices({ state }): Choice<Action>[] {
    const actions: Choice<Action>[] = [];
    // Revisit the same wedges to exercise replacement as well as insertion.
    for (const tile of [0, 3, 5]) {
      for (const photo of photos) {
        if (state.face[tile] !== photo) actions.push(choice({ op: "place", tile, photo }));
      }
    }
    if (state.past.length) actions.push(choice({ op: "Undo" }, 4));
    if (state.future.length) actions.push(choice({ op: "Redo" }, 4));
    if (state.past.length || state.future.length) actions.push(choice({ op: "reload" }, 2));
    return actions;
  },
  act({ state, hosts }, action) {
    if (action.op === "place") {
      state.past.push(state.face);
      state.face = state.face.with(action.tile, action.photo);
      state.future = [];
    } else if (action.op === "reload") {
      state.past = [];
      state.future = [];
    } else {
      const undo = action.op === "Undo";
      (undo ? state.future : state.past).push(state.face);
      state.face = (undo ? state.past : state.future).pop()!;
    }
    hosts.browser.send(action);
  },
  check({ state, snapshots: { browser } }) {
    expect(browser.photos, "unique-imports").toEqual(photos);
    expect(browser.tiles, "filled-triangles").toEqual(state.face.map(Boolean));
    const photo = state.face[browser.selected];
    expect(browser.active, "selected-photo").toEqual(photo ? [photo] : []);
    expect(browser.undo, "can-undo").toEqual(state.past.length > 0);
    expect(browser.redo, "can-redo").toEqual(state.future.length > 0);
  },
});
