import assert from "node:assert/strict";
import type { Page } from "playwright";
import { workspaceSchema, type SavedProject } from "./src/domain.ts";
export async function savedProjects(page: Page): Promise<SavedProject[]> {
  const json = await page.evaluate(() =>
    navigator.locks.request("fotoflex.workspace", () => localStorage.getItem("fotoflex.workspace")),
  );
  const raw: unknown = JSON.parse(json ?? "[]");
  const projects = workspaceSchema.parse(raw);
  assert.deepEqual(raw, projects, "Workspace contains fields outside the saved project schema");
  return projects;
}
import { create, samples, reset } from "./src/projects.ts";
import { sampleFace } from "./src/triangles.ts";

// Exercise the active/inactive boundary with six fully grouped faces.
export async function seedSixFaces(page: Page) {
  const project = {
    ...create("Six landscapes", 3),
    library: samples,
    faces: samples.map((photo) => sampleFace([{ ...reset, ...photo }, 6])),
  };
  await page.addInitScript((project) => {
    localStorage["fotoflex.workspace"] ??= JSON.stringify([project]);
  }, project);
}
