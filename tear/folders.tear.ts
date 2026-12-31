import { choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";
import type { Page } from "playwright";
import { closePage, openPage } from "./browser.ts";

type Version = "Peak" | "Forest";
type Photo = Version | "Coast";
type State = {
  linked: boolean;
  coast: boolean;
  version: Version;
  selected: Photo[];
  saved: Photo[];
};
type Action =
  | { op: "link" | "unlink" | "refresh" | "import" | "remove" | "restore" }
  | { op: "replace"; version: Version }
  | { op: "toggle"; photo: Photo };

const filename = (photo: Photo) => (photo === "Coast" ? "Coast.jpg" : "Trip.jpg");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

// Chromium supplies the real handles and files. Only the native chooser is replaced.
async function writePhoto(page: Page, photo: Photo) {
  await page.evaluate(
    async ({ photo, name }) => {
      const root = await navigator.storage.getDirectory();
      const album = await root.getDirectoryHandle("Holiday", { create: true });
      const folder =
        photo === "Coast" ? album : await album.getDirectoryHandle("Day one", { create: true });
      const response = await fetch("/" + photo + ".jpg");
      if (!response.ok) throw Error("Missing photo " + photo);
      const file = await folder.getFileHandle(name, { create: true });
      const stream = await file.createWritable();
      await stream.write(await response.blob());
      await stream.close();
    },
    { photo, name: filename(photo) },
  );
}

async function link(page: Page) {
  await button(page, "Link folder").click();
  await button(page, "Device folder").click();
  await button(page, "Options for Holiday").waitFor();
}

async function observe(page: Page) {
  const photos = page.locator(".linkedGroup .projectGrid button");
  const project = page.locator(".libraryScroll > .libraryGrid button");
  return {
    errors: await page.locator(".linkedGroup [role=alert]").allTextContents(),
    entries: await photos.evaluateAll((items) => items.map((item) => item.ariaLabel).sort()),
    selected: await photos.evaluateAll((items) =>
      items
        .filter((item) => item.ariaPressed === "true")
        .map((item) => item.ariaLabel)
        .sort(),
    ),
    library: await project.evaluateAll((items) =>
      items.map((item) => item.getAttribute("title")).sort(),
    ),
    add: await page.locator(".pickerFooter .primary").allTextContents(),
  };
}

const browser = host<Page, Action, void, Awaited<ReturnType<typeof observe>>>({
  open: () =>
    openPage(async (page) => {
      await writePhoto(page, "Coast");
      await writePhoto(page, "Peak");
      await page.evaluate(() => {
        window.showDirectoryPicker = async () =>
          (await navigator.storage.getDirectory()).getDirectoryHandle("Holiday");
      });
      await button(page, "Start blank").click();
      await button(page, "Continue").click();
      await button(page, "Create project").click();
      await button(page, "Project photos").click();
      await page.getByRole("tab", { name: "Linked folders" }).click();
      await link(page);
    }),
  close: closePage,
  observe,
  async act(page, action) {
    if (action.op === "link") return link(page);
    if (action.op === "toggle") return button(page, "Select " + filename(action.photo)).click();
    if (action.op === "import") {
      await page.getByRole("button", { name: /^Add to project/ }).click();
      await button(page, "Add to project (0)").waitFor();
      return;
    }
    if (action.op === "remove") {
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const folder = await root.getDirectoryHandle("Holiday");
        await folder.removeEntry("Coast.jpg");
      });
    }
    if (action.op === "restore") await writePhoto(page, "Coast");
    if (action.op === "replace") await writePhoto(page, action.version);
    await button(page, "Options for Holiday").click();
    const name = action.op === "unlink" ? "Unlink folder" : "Refresh folder";
    await page.getByRole("menuitem", { name }).click();
    await page.locator(".linkedGroup [role=status]").waitFor({ state: "hidden" });
  },
});

export default test<Action, State, { browser: typeof browser }>({
  id: "linked-folders",
  hosts: { browser },
  maxSteps: 10,
  state: () => ({ linked: true, coast: true, version: "Peak", selected: [], saved: [] }),
  choices({ state }): Choice<Action>[] {
    if (!state.linked) return [choice({ op: "link" })];
    const actions: Choice<Action>[] = [
      choice({ op: "unlink" }),
      choice({ op: state.coast ? "remove" : "restore" }),
      choice({ op: "refresh" }),
      choice({ op: "replace", version: state.version === "Peak" ? "Forest" : "Peak" }, 2),
    ];
    for (const photo of [state.version, "Coast"] as const) {
      if (photo === "Coast" && !state.coast) continue;
      if (!state.saved.includes(photo)) actions.push(choice({ op: "toggle", photo }, 3));
    }
    if (state.selected.length) actions.push(choice({ op: "import" }, 5));
    return actions;
  },
  act({ hosts, state }, action) {
    if (action.op === "remove") {
      state.coast = false;
      state.selected = state.selected.filter((photo) => photo !== "Coast");
    }
    if (action.op === "restore") state.coast = true;
    if (action.op === "toggle") {
      const index = state.selected.indexOf(action.photo);
      if (index < 0) state.selected.push(action.photo);
      else state.selected.splice(index, 1);
    }
    if (action.op === "replace") {
      state.selected = state.selected.filter((photo) => photo !== state.version);
      state.version = action.version;
    }
    if (action.op === "import") {
      state.saved.push(...state.selected);
      state.selected = [];
    }
    if (action.op === "unlink") {
      state.selected = [];
      state.linked = false;
    }
    if (action.op === "link") state.linked = true;
    hosts.browser.send(action);
  },
  check({ state, snapshots: { browser } }) {
    const photos: Photo[] = state.linked ? [state.version] : [];
    if (state.linked && state.coast) photos.push("Coast");
    const label = (photo: Photo) =>
      (state.saved.includes(photo) ? "Added " : "Select ") + filename(photo);
    expect(browser.errors, "folder-read-errors").toEqual([]);
    expect(browser.entries, "linked-photos").toEqual(photos.map(label).sort());
    expect(browser.selected, "selected-photos").toEqual(state.selected.map(label).sort());
    expect(browser.add, "import-count").toEqual(
      state.linked ? [`Add to project (${state.selected.length})`] : [],
    );
    expect(browser.library, "imported-copies").toEqual(state.saved.map(filename).sort());
  },
});
