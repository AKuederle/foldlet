import { choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";
import type { Page } from "playwright";
import { closePage, openPage } from "./browser.ts";

type View = "3D preview" | "Print";
type Style = "Folding" | "Taping";
type Action =
  | View
  | Style
  | "Next print"
  | "Previous print"
  | "Fold forward"
  | "Fold back"
  | "Flip over"
  | "Reset";
type State = { view: View; style: Style; sheet: number; faces: string };

async function observe(page: Page) {
  const view = await page.locator("nav a[aria-current=page]").innerText();
  if (view === "Print") {
    await page.locator("#layout canvas").waitFor();
    return {
      view,
      sheet: await page.locator(".pagePicker span").innerText(),
      style: await page.locator(".printStyle label:has(:checked)").innerText(),
    };
  }
  await page.locator(".preview canvas").waitFor();
  return { view, status: await page.locator(".status3").innerText() };
}

const browser = host<Page, Action, void, Awaited<ReturnType<typeof observe>>>({
  open: () =>
    openPage(async (page) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.getByRole("button", { name: "Open example" }).click();
      await page.getByRole("link", { name: "3D preview" }).click();
      await page.locator(".preview").waitFor();
    }),
  close: closePage,
  observe,
  async act(page, action) {
    if (action === "Print" || action === "3D preview") {
      await page.getByRole("link", { name: action, exact: true }).click();
      await page.locator(action === "Print" ? "#layout" : ".preview").waitFor();
    } else if (action === "Taping" || action === "Folding") {
      await page.getByRole("radio", { name: action }).click();
      await page.locator(".pagePicker span", { hasText: "Print 1 of" }).waitFor();
    } else if (action === "Next print" || action === "Previous print") {
      const current = page.url();
      await page.getByRole("button", { name: action }).click();
      await page.waitForURL((url) => url.href !== current);
    } else {
      await page.getByRole("button", { name: action }).click();
      await page.locator(".foldrow button:enabled").first().waitFor();
    }
  },
});

export default test<Action, State, { browser: typeof browser }>({
  id: "preview-and-print",
  hosts: { browser },
  maxSteps: 10,
  state: () => ({ view: "3D preview", style: "Taping", sheet: 1, faces: "ABC" }),
  choices({ state }): Choice<Action>[] {
    if (state.view === "3D preview") {
      return [
        choice("Fold forward"),
        choice("Fold back"),
        choice("Flip over"),
        choice("Reset"),
        choice("Print", 2),
      ];
    }
    const actions: Choice<Action>[] = [
      choice("3D preview"),
      choice(state.style === "Folding" ? "Taping" : "Folding"),
    ];
    if (state.sheet < 3) actions.push(choice("Next print"));
    if (state.sheet > 1) actions.push(choice("Previous print"));
    return actions;
  },
  act({ state, hosts }, action) {
    // In a trihexaflexagon, a pinch exposes the hidden face on one side.
    const [up, under, hidden] = state.faces;
    switch (action) {
      case "Fold forward":
        state.faces = hidden + up + under;
        break;
      case "Fold back":
        state.faces = under + hidden + up;
        break;
      case "Flip over":
        state.faces = under + up + hidden;
        break;
      case "Reset":
        state.faces = "ABC";
        break;
      case "3D preview":
      case "Print":
        state.view = action;
        state.faces = "ABC";
        state.sheet = 1;
        break;
      case "Folding":
      case "Taping":
        state.style = action;
        state.sheet = 1;
        break;
      case "Next print":
        state.sheet++;
        break;
      case "Previous print":
        state.sheet--;
        break;
    }
    hosts.browser.send(action);
  },
  check({ state, snapshots: { browser } }) {
    expect(browser.view, "workspace-view").toEqual(state.view);
    if (state.view === "Print") {
      expect(browser.sheet, "print-position").toEqual(`Print ${state.sheet} of 3`);
      expect(browser.style, "assembly-style").toEqual(state.style);
    } else {
      const [up, under] = state.faces;
      expect(browser.status, "visible-faces").toEqual(`Face ${up} up · Face ${under} underneath`);
    }
  },
});
