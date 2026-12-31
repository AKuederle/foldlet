import * as S from "effect/Schema";
import { openStored } from "./src/placements.ts";
import { snapshotOf, create, samples, reset } from "./src/projects.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { workspaceSchema, type SavedProject, type StoredProject } from "./src/domain.ts";
import { sampleFace } from "./src/triangles.ts";
import { readFileSync } from "node:fs";

// Exercise the real chooser and directory entries in a browser without native handles.
export async function chooseFolder(page: Page, folder: string, label = "Connect folder") {
  await page.evaluate(() => {
    Reflect.deleteProperty(window, "showDirectoryPicker");
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: label, exact: true }).click();
  await (await chooser).setFiles(folder);
}

export type WorkspaceRecord = {
  rev: number;
  projects: StoredProject[];
};

export async function rawWorkspaceRecord(page: Page): Promise<WorkspaceRecord | null> {
  return page.evaluate(
    () =>
      new Promise<WorkspaceRecord | null>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("workspace")) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction("workspace", "readonly");
          const get = tx.objectStore("workspace").getAll();
          get.onsuccess = () => {
            db.close();
            const records = get.result.sort((a, b) => b.modified - a.modified);
            resolve(
              records.length
                ? {
                    rev: records[0].rev,
                    projects: records.map((row) => row.project),
                  }
                : null,
            );
          };
          get.onerror = () => {
            db.close();
            reject(get.error);
          };
        };
      }),
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rawWorkspace(page: Page): Promise<any[]> {
  return (await rawWorkspaceRecord(page))?.projects ?? [];
}

export async function savedProjects(page: Page): Promise<SavedProject[]> {
  const raw: unknown = await rawWorkspace(page);
  const projects = S.decodeUnknownSync(workspaceSchema)(raw);
  assert.deepEqual(raw, projects, "Workspace contains fields outside the saved project schema");
  return projects.map(openStored);
}

export async function waitForWorkspace(
  page: Page,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  predicate: (projects: any[]) => boolean,
  timeout = 5000,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  const deadline = Date.now() + timeout;
  while (true) {
    const projects = await rawWorkspace(page);
    if (predicate(projects)) return projects;
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for workspace condition");
    }
    await page.waitForTimeout(25);
  }
}

export async function updateWorkspace(
  page: Page,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mutator: (projects: any[]) => any[],
): Promise<void> {
  const record = await rawWorkspaceRecord(page);
  const nextProjects = mutator(structuredClone(record?.projects ?? []));
  const nextRecord = { rev: (record?.rev ?? 0) + 1, projects: nextProjects };
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("fotoflex");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("workspace", "readwrite");
          const store = tx.objectStore("workspace");
          store.clear();
          const now = Date.now();
          value.projects.forEach((project, i) => {
            store.put({ rev: value.rev, modified: now - i, project }, "project:" + project.id);
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
    nextRecord,
  );
}

// Exercise the active/inactive boundary with six fully grouped faces.
export async function seedSixFaces(page: Page) {
  const project = {
    ...create("Six landscapes", 3),
    library: samples,
    faces: samples.map((photo) => sampleFace([{ ...reset, ...photo }, 6])),
  };
  await page.addInitScript((project) => {
    localStorage["fotoflex.workspace"] ??= JSON.stringify([project]);
  }, snapshotOf(project));
}

// Keep test imports distinct from bundled sample originals, even with the same filename.
export function uploadFixture(name: string) {
  return {
    name,
    mimeType: "image/jpeg",
    buffer: Buffer.concat([readFileSync("public/" + name), Buffer.from("fixture")]),
  };
}
