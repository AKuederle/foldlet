import type { Page, Route } from "playwright";
import assert from "node:assert/strict";
// Playwright serves each function as the corresponding third-party script.
function accounts() {
  const oauth2 = {
    initTokenClient(opts: { scope: string; callback: (token: { access_token: string }) => void }) {
      if (opts.scope !== "https://www.googleapis.com/auth/drive.file") throw Error("scope");
      return {
        requestAccessToken() {
          opts.callback({ access_token: "mock-token" });
        },
      };
    },
  };
  Object.assign(window, { google: Object.assign(window.google ?? {}, { accounts: { oauth2 } }) });
}
function picker() {
  class Builder {
    project: boolean;
    child = false;
    callback!: (result: {
      action: string;
      docs: { id: string; name: string; mimeType?: string }[];
    }) => void;
    constructor(kind: string) {
      this.project = kind === "files";
    }
    setAppId() {
      return this;
    }
    setDeveloperKey() {
      return this;
    }
    setOAuthToken() {
      return this;
    }
    enableFeature() {
      return this;
    }
    setIncludeFolders() {
      return this;
    }
    setSelectFolderEnabled() {
      return this;
    }
    setParent() {
      this.child = true;
      return this;
    }
    setMimeTypes() {
      return this;
    }
    addView(view: Builder) {
      this.project = view.project;
      this.child = view.child;
      return this;
    }
    setCallback(callback: Builder["callback"]) {
      this.callback = callback;
      return this;
    }
    build() {
      return this;
    }
    dispose() {}
    setVisible() {
      this.callback({
        action: "picked",
        docs: [
          this.project
            ? { id: "backup", name: "test.fotoflex" }
            : this.child
              ? { id: "mock-file", name: "Selected.jpg", mimeType: "image/jpeg" }
              : {
                  id: "mock-folder",
                  name: "Trips",
                  mimeType: "application/vnd.google-apps.folder",
                },
        ],
      });
    }
  }
  Object.assign(window, {
    gapi: {
      load(_name: string, opts: { callback: () => void }) {
        const picker = {
          PickerBuilder: Builder,
          DocsView: Builder,
          ViewId: { DOCS: "files" },
          Feature: {},
          Action: { PICKED: "picked" },
        };
        Object.assign(window, { google: Object.assign(window.google ?? {}, { picker }) });
        opts.callback();
      },
    },
  });
}
export async function mockGoogle(page: Page, handler: (route: Route, url: URL) => Promise<void>) {
  for (const [url, script] of [
    ["https://accounts.google.com/gsi/client", accounts],
    ["https://apis.google.com/js/api.js", picker],
  ] as const) {
    await page.route(url, (route) =>
      route.fulfill({ contentType: "text/javascript", body: "(" + script.toString() + ")()" }),
    );
  }
  await page.route("https://www.googleapis.com/**", (route) => {
    assert.equal(route.request().headers().authorization, "Bearer mock-token");
    return handler(route, new URL(route.request().url()));
  });
}
