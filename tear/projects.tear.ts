import { choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";
import { buffer } from "node:stream/consumers";
import type { Page } from "playwright";
import { closePage, openPage, reloadAfterSave } from "./browser.ts";

type Project = { name: string; faces: number };
type State = { projects: Project[]; active: number };
type Action =
  | { op: "create"; project: Project }
  | { op: "rename" | "copy"; name: string }
  | { op: "switch"; index: number; name: string }
  | { op: "reload" };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function design(page: Page) {
  await page.locator("#hex").waitFor();
  return {
    faces: await page.locator("#rows small").allTextContents(),
    photos: (
      await page
        .locator(".libraryGrid button")
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("title")))
    ).sort(),
  };
}

async function restoreCopy(page: Page) {
  const original = page.url();
  const content = await design(page);
  await page.locator(".project").click();
  await button(page, "Save a copy").click();
  const download = page.waitForEvent("download");
  await button(page, "Device").click();
  const file = await download;
  await button(page, "Open project").click();
  await page.locator('input[accept=".fotoflex"]').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: "application/zip",
    buffer: await buffer(await file.createReadStream()),
  });
  await page.waitForURL((url) => url.href !== original);
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  expect(await design(page), "restored-design").toEqual(content);
}

async function observe(page: Page) {
  await page.locator("#hex").waitFor();
  const active = await page.locator(".project").innerText();
  const faces = await page.locator("#rows .row:not(.inactive)").count();
  await page.locator(".project").click();
  await page.locator(".projectChoice").first().waitFor();
  const catalog = await page.locator(".projectChoice").allTextContents();
  await page.locator('dialog [title="Close"]').click();
  return { active, faces, catalog: catalog.sort() };
}

const browser = host<Page, Action, void, Awaited<ReturnType<typeof observe>>>({
  open: () =>
    openPage(async (page) => {
      await button(page, "Open example").click();
    }),
  close: closePage,
  observe,
  async act(page, action) {
    if (action.op === "reload") {
      await reloadAfterSave(page);
      return;
    }
    if (action.op === "copy") await restoreCopy(page);
    await page.locator(".project").click();
    if (action.op === "switch") {
      await page.locator(".projectChoice").filter({ hasText: action.name }).click();
      await page.locator(".project").getByText(action.name, { exact: true }).waitFor();
    } else if (action.op === "create") {
      await button(page, "New project").click();
      await button(page, "Start blank").click();
      await page.locator(".setupName input").fill(action.project.name);
      await page.locator(`input[name=variant][value="${action.project.faces}"]`).check();
      await button(page, "Continue").click();
      await button(page, "Create project").click();
      await page.locator(".project").getByText(action.project.name, { exact: true }).waitFor();
    } else {
      await page.getByRole("textbox", { name: "Project name" }).fill(action.name);
      await button(page, "Rename").click();
    }
  },
});

export default test<Action, State, { browser: typeof browser }>({
  id: "local-projects",
  hosts: { browser },
  maxSteps: 7,
  state: () => ({ projects: [{ name: "Mountain escape", faces: 3 }], active: 0 }),
  choices({ state, step }): Choice<Action>[] {
    const name = `Trip (${step})`;
    const actions: Choice<Action>[] = [
      choice({ op: "rename", name }),
      choice({ op: "reload" }),
      choice({ op: "copy", name }, 2),
    ];
    for (const faces of [3, 4, 6]) actions.push(choice({ op: "create", project: { name, faces } }));
    state.projects.forEach((project, index) => {
      if (index !== state.active)
        actions.push(choice({ op: "switch", index, name: project.name }, 2));
    });
    return actions;
  },
  act({ hosts, state }, action) {
    const current = state.projects[state.active];
    if (action.op === "switch") state.active = action.index;
    if (action.op === "rename") state.projects[state.active] = { ...current, name: action.name };
    if (action.op === "create" || action.op === "copy") {
      state.active = state.projects.length;
      state.projects.push(
        action.op === "create" ? action.project : { ...current, name: action.name },
      );
    }
    hosts.browser.send(action);
  },
  check({ state, snapshots: { browser } }) {
    const active = state.projects[state.active];
    expect(browser.active, "active-project").toEqual(active.name);
    expect(browser.faces, "active-variant").toEqual(active.faces);
    expect(browser.catalog, "all-projects").toEqual(
      state.projects.map(({ name, faces }) => `${name}${faces} faces`).sort(),
    );
  },
});
