import { chromium, type Page } from "playwright";

// Every trial, including shrink attempts, starts with empty browser storage.
export async function openPage(setup: (page: Page) => Promise<void>): Promise<Page> {
  const url = process.env.FOTOFLEX_URL ?? "http://localhost:4173/";
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(6000);
    await page.goto(url);
    await setup(page);
    return page;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function closePage(page: Page) {
  await page.context().browser()!.close();
}
