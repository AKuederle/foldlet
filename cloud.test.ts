declare global {
  interface Window {
    releaseDecode: () => void;
  }
}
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
      <d:propstat><d:prop>${nested ? "<d:getcontenttype>image/jpeg</d:getcontenttype>" : "<d:collection/>"}</d:prop></d:propstat>
      </d:response></d:multistatus>`,
    });
  });
  async function connect(token: string) {
    await click("Connect folder");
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
        : route.fulfill(jpeg);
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
  await connect("privateToken");
  await click("Create project");
  await click("Project photos");
  await page.getByText("Trip", { exact: true }).waitFor();
  assert.deepEqual(requests, [["PROPFIND", "/root/public.php/dav/files/privateToken/"]]);
  await click("Trip");
  await page.locator(".folderBrowser img").waitFor();
  assert.equal(requests.length, 3);
  assert.match(requests[2][1], /publicpreview/);
  await click("Import Cloud peak.jpg");
  await page.getByLabel("Preview Cloud peak.jpg").waitFor();
  assert.equal(
    requests.at(-1)![1],
    "/root/public.php/dav/files/privateToken/Trip/Cloud%20peak.jpg",
  );
  await click("Disconnect folder");
  await connect("cancel");
  await click("Trip");
  const pending = Promise.withResolvers<import("playwright").Route>();
  await page.route("**/cancel/Trip/*.jpg", (route) => pending.resolve(route));
  await click("Import Cloud peak.jpg");
  const held = await pending.promise;
  await page.getByText("Adding photo…").waitFor();
  await page.locator("dialog [title=Close]").click();
  await page.click(".project");
  assert(await page.getByRole("button", { name: "Save a copy" }).isDisabled());
  await page.locator("dialog [title=Close]").click();
  await click("Project photos");
  await click("Disconnect folder");
  await held.fulfill(jpeg);
  await connect("decode");
  await click("Trip");
  await page.locator(".folderBrowser img").waitFor();
  await page.evaluate(() => {
    const decode = Image.prototype.decode;
    Image.prototype.decode = async function () {
      Image.prototype.decode = decode;
      await new Promise<void>((resolve) => (window.releaseDecode = resolve));
      await decode.call(this);
    };
  });
  await click("Import Cloud peak.jpg");
  await page.waitForFunction(() => !!window.releaseDecode);
  await click("Disconnect folder");
  await page.evaluate(() => window.releaseDecode());
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>("#add")!.disabled);
  await connect("blocked");
  await page.getByText(/allow CORS/).waitFor();
  await click("Disconnect folder");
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
    await click("Inside");
    await page.getByText(/No accessible files/).waitFor();
    await click("Choose files in Drive");
    await click("Place Selected.jpg");
    await page.waitForFunction(
      () => JSON.parse(localStorage["fotoflex.workspace"])[0].faces[0].tiles[0].id,
    );
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify(localStorage)),
      /mock-token|mock-file/,
    );
  }
} finally {
  await browser.close();
}
