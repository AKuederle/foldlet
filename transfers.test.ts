import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { mockGoogle } from "./google-mock.ts";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "Location, Range",
};
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
  page.setDefaultTimeout(8000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  let nextcloud: Buffer,
    drive: Buffer,
    chunks = 0,
    probed = false;
  await mockGoogle(page, (route, url) => {
    const req = route.request();
    if (req.method() === "POST") {
      assert.equal(url.searchParams.get("uploadType"), "resumable");
      assert.match(req.postDataJSON().name, /\.fotoflex$/);
      return route.fulfill({
        headers: { ...headers, Location: "https://www.googleapis.com/session" },
      });
    }
    if (req.method() === "PUT") {
      const range = req.headers()["content-range"];
      if (!drive) {
        drive = req.postDataBuffer()!.subarray(0, 262144);
        return route.fulfill({ headers, status: 503 });
      }
      if (range.startsWith("bytes */")) {
        probed = true;
        return route.fulfill({ status: 308, headers: { ...headers, Range: "bytes=0-262143" } });
      }
      const total = Number(range.split("/")[1]);
      assert.equal(
        range,
        "bytes " +
          drive.length +
          "-" +
          (drive.length + req.postDataBuffer()!.length - 1) +
          "/" +
          total,
      );
      chunks++;
      drive = Buffer.concat([drive, req.postDataBuffer()!]);
      if (drive.length < total)
        return route.fulfill({
          status: 308,
          headers: { ...headers, Range: "bytes=0-" + (drive.length - 1) },
        });
      return route.fulfill({ headers, status: 201, json: { id: "backup" } });
    }
    assert.equal(url.pathname, "/drive/v3/files/backup");
    return route.fulfill({ headers, body: drive, contentType: "application/zip" });
  });
  await page.route("https://nc.example/**", async (route) => {
    const req = route.request();
    if (req.method() === "PUT") {
      assert.equal(req.headers()["if-none-match"], "*");
      assert.equal(req.headers()["x-requested-with"], "XMLHttpRequest");
      if (req.url().includes("readonly")) {
        assert(await link.isDisabled());
        return route.fulfill({ headers, status: 403 });
      }
      nextcloud = req.postDataBuffer()!;
      return route.fulfill({ headers, status: 201 });
    }
    if (req.method() === "PROPFIND")
      return route.fulfill({
        headers,
        status: 207,
        body: '<multistatus xmlns="DAV:"><response><href>/public.php/dav/files/writable/Trip.fotoflex</href></response></multistatus>',
      });
    return route.fulfill({ headers, body: nextcloud, contentType: "application/zip" });
  });
  await page.goto(url);
  await click("Open example");
  await page.click(".project");
  await click("Save a copy");
  await click("Nextcloud");
  const link = page.getByLabel("Public folder link");
  await link.fill("https://nc.example/s/readonly");
  await click("Save to Nextcloud");
  await page.getByText(/403/).waitFor();
  assert(await link.isEditable());
  await link.fill("https://nc.example/s/writable");
  await click("Save to Nextcloud");
  await page.getByText(/Saved to Nextcloud/).waitFor();
  assert.doesNotMatch(
    Buffer.from(unzipSync(nextcloud!)["project.json"]).toString(),
    /nc.example|writable/,
  );
  await click("Open project");
  await click("Nextcloud");
  await link.fill("https://nc.example/s/writable");
  await click("Browse Nextcloud");
  await click("Trip.fotoflex");
  await page.waitForFunction(() => JSON.parse(localStorage["fotoflex.workspace"]).length === 2);
  const large = Buffer.concat([readFileSync("public/Peak.jpg"), Buffer.alloc(9 * 1024 * 1024)]);
  await page
    .locator("#files")
    .setInputFiles({ name: "Large.jpg", mimeType: "image/jpeg", buffer: large });
  await page.waitForFunction(
    () => JSON.parse(localStorage["fotoflex.workspace"])[0].library.length === 7,
  );
  await page.click(".project");
  await click("Save a copy");
  await click("Google Drive");
  if (await page.getByText(/not configured/).count()) {
    assert(!process.env.REQUIRE_DRIVE);
  } else {
    await click("Continue with Google");
    await page.getByText(/Saved to My Drive/).waitFor();
    assert(probed && chunks >= 2);
    assert.deepEqual(Buffer.from(unzipSync(drive!)["photos/0"]), large);
    assert(unzipSync(drive!)["preview.png"]);
    await click("Open project");
    await click("Google Drive");
    await click("Continue with Google");
    await page.waitForFunction(() => JSON.parse(localStorage["fotoflex.workspace"]).length === 3);
  }
} finally {
  await browser.close();
}
