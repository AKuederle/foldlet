import { unzipSync } from "fflate";
import { mockGoogle } from "./google-mock.ts";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const url = process.argv[2] ?? "http://localhost:4173/";
const browser = await chromium.launch();
const image = readFileSync("public/Peak.jpg");
const headers = { "Access-Control-Allow-Origin": "*" };
const jpeg = { headers, contentType: "image/jpeg", body: image };
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  page.setDefaultTimeout(5000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  let revision = 1;
  const requests: [string, string][] = [];
  await page.route("https://nc.example/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    requests.push([req.method(), path]);
    if (path.includes("blocked")) return route.abort();
    if (req.method() !== "PROPFIND") return route.fulfill(jpeg);
    assert.equal(req.headers().depth, "1");
    assert.equal(req.headers()["x-requested-with"], "XMLHttpRequest");
    const nested = path.endsWith("Trip/");
    return route.fulfill({
      headers,
      contentType: "application/xml",
      body: `<d:multistatus xmlns:d="DAV:"><d:response><d:href>${path}</d:href></d:response>
      <d:response><d:href>${path}${nested ? "Cloud%20peak.jpg" : "Trip/"}</d:href>
      <d:propstat><d:prop><d:getetag>${revision}</d:getetag>${nested ? "<d:getcontenttype>image/jpeg</d:getcontenttype>" : "<d:collection/>"}</d:prop></d:propstat>
      </d:response></d:multistatus>`,
    });
  });
  async function connect(token: string) {
    await click(token === "blocked" ? "Link folder" : "Connect folder");
    await click("Nextcloud");
    await page
      .getByLabel("Public folder link")
      .fill("https://nc.example/root/index.php/s/" + token);
    await click("Connect Nextcloud");
  }
  await page.route("https://lh3.googleusercontent.com/**", (route) => route.fulfill(jpeg));
  await mockGoogle(page, (route, url) => {
    if (url.pathname.endsWith("/mock-file"))
      return url.searchParams.has("fields")
        ? route.fulfill({
            headers,
            json: { thumbnailLink: "https://lh3.googleusercontent.com/photo" },
          })
        : route.fulfill({ ...jpeg, body: readFileSync("public/Desert.jpg") });
    if (url.searchParams.get("q")?.includes("nested"))
      return route.fulfill({ headers, json: { files: [] } });
    if (url.searchParams.get("pageToken") === "next")
      return route.fulfill({
        headers,
        json: {
          files: [
            { id: "nested", name: "Inside", mimeType: "application/vnd.google-apps.folder" },
            { id: "mock-file", name: "Allowed.jpg", mimeType: "image/jpeg" },
          ],
        },
      });
    assert.match(url.searchParams.get("q")!, /mock-folder/);
    return route.fulfill({
      headers,
      json: {
        nextPageToken: "next",
        files: [
          { name: "Hidden.jpg", mimeType: "image/jpeg", capabilities: { canDownload: false } },
        ],
      },
    });
  });
  await page.goto(url);
  await click("Start blank");
  await click("Continue");
  const preview = page.waitForResponse((r) => r.url().includes("publicpreview"));
  await connect("privateToken");
  await preview;
  assert.equal(requests.length, 3);
  assert.match(requests[2][1], /publicpreview/);
  await click("Create project");
  const openTile = () => page.click('[data-tile="0"]');
  async function exported() {
    await page.click(".project");
    await click("Save a copy");
    const download = page.waitForEvent("download");
    await click("Device");
    const files = unzipSync(readFileSync(await (await download).path()));
    await page.locator("dialog [title=Close]").click();
    return Object.keys(files).filter((k) => k.startsWith("photos/")).length;
  }
  await openTile();
  await page.locator('[aria-label="Use Cloud peak.jpg"] img').waitFor();
  assert.equal(requests.length, 3);
  await click("Use Cloud peak.jpg");
  await click("Cancel");
  await page.locator("dialog [title=Close]").click();
  assert.equal(await exported(), 0);
  await openTile();
  await click("Use Cloud peak.jpg");
  await click("Done");
  await page.waitForFunction(
    () => JSON.parse(localStorage["fotoflex.workspace"])[0].library.length === 1,
  );
  assert.equal(
    requests.at(-1)![1],
    "/root/public.php/dav/files/privateToken/Trip/Cloud%20peak.jpg",
  );
  assert.equal(await exported(), 1);
  await click("Project photos");
  const tab = (name: string) => page.getByRole("tab", { name }).click();
  await tab("Linked folders");
  await page.getByLabel("Added Cloud peak.jpg").waitFor();
  await click("Options for Public folder");
  revision++;
  await page.getByRole("menuitem", { name: "Refresh folder" }).click();
  await page.getByLabel("Select Cloud peak.jpg").waitFor();
  await click("Options for Public folder");
  await page.getByRole("menuitem", { name: "Unlink folder" }).click();
  await connect("blocked");
  await page.getByText(/allow CORS/).waitFor();
  await tab("Project photos");
  await click("Preview Cloud peak.jpg");
  await click("All photos");
  await tab("Linked folders");
  assert.match(await page.getByLabel("Public folder link").inputValue(), /\/blocked$/);
  await click("Cancel connection");
  await tab("Project photos");
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify(localStorage)),
    /privateToken|nc.example/,
  );
  assert.deepEqual(
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open("fotoflex");
        req.onsuccess = () => resolve(req.result);
      });
      const counts = await Promise.all(
        ["photos", "thumbnails"].map(
          (name) =>
            new Promise((resolve) => {
              const req = db.transaction(name).objectStore(name).count();
              req.onsuccess = () => resolve(req.result);
            }),
        ),
      );
      db.close();
      return counts;
    }),
    [1, 1],
  );
  await page.reload();
  await click("Project photos");
  await page.locator(".projectGrid img").waitFor();
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator("dialog [title=Close]").click();
  await click("Connect folder");
  await click("Google Drive");
  if (await page.getByText(/not configured/).count()) {
    assert(!process.env.REQUIRE_DRIVE, "Supply the test Google build variables");
  } else {
    await click("Continue with Google");
    await page.locator(".folderBrowser img").waitFor();
    assert.equal(await page.getByLabel("Place Hidden.jpg").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Inside" }).count(), 0);
    await click("Choose files in Drive");
    const previous = await page.evaluate(
      () => JSON.parse(localStorage["fotoflex.workspace"])[0].faces[0].placements[0].photo.id,
    );
    await click("Place Selected.jpg");
    await page.waitForFunction((id) => {
      const tile = JSON.parse(localStorage["fotoflex.workspace"])[0].faces[0].placements[0].photo;
      return tile.name === "Selected.jpg" && tile.id && tile.id !== id;
    }, previous);
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify(localStorage)),
      /mock-token|mock-file/,
    );
  }
} finally {
  await browser.close();
}
