import { chromium } from "playwright";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";

const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
  page.setDefaultTimeout(6000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await page.addInitScript(() => {
    let attempts = 0;
    let checked: File | undefined;
    Object.assign(navigator, {
      canShare({ files }: ShareData) {
        checked ??= files?.[0];
        return files?.length === 1 && checked?.name.endsWith(".fotoflex") && checked.size > 0;
      },
      async share({ files }: ShareData) {
        if (!checked || checked !== files?.[0] || !navigator.userActivation.isActive)
          throw Error("Expected a checked file and user gesture");
        if (++attempts === 1) throw new DOMException("Cancelled", "AbortError");
        if (attempts === 2) throw Error("Share failed");
        const reader = new FileReader();
        reader.onload = () => (document.body.dataset.shared = String(reader.result));
        reader.readAsDataURL(checked);
      },
    });
  });
  await page.goto(url);
  await click("Open example");
  await page.click(".project");
  await click("Save a copy");
  await click("Prepare to share");
  await click("Share file");
  assert.equal(await page.getByRole("alert").count(), 0);
  await click("Share file");
  await page.getByText(/Share failed/).waitFor();
  await click("Share file");
  await page.waitForFunction(() => document.body.dataset.shared);
  const data = await page.evaluate(() => document.body.dataset.shared!);
  assert.match(data, /^data:application\/zip;base64,/);
  const archive = unzipSync(Buffer.from(data.split(",")[1], "base64"));
  assert(archive["preview.png"]);
  assert(archive["photos/0"]);
  assert(archive["project.json"]);

  await page.evaluate(() => {
    navigator.canShare = ({ files } = {}) => {
      document.body.dataset.rejected ??= files?.[0]?.name;
      return false;
    };
  });
  await click("Save a copy");
  await click("Prepare to share");
  await page.getByText(/share it from your files/i).waitFor();
  const download = page.waitForEvent("download");
  await click("Device");
  assert.equal(
    (await download).suggestedFilename(),
    await page.evaluate(() => document.body.dataset.rejected),
  );
} finally {
  await browser.close();
}
