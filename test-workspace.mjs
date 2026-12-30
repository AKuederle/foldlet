import { create, samples, reset } from "./src/projects.js";
import { sampleFace } from "./src/triangles.js";

// Exercise the active/inactive boundary with six fully grouped faces.
export async function seedSixFaces(page) {
  const project = {
    ...create("Six landscapes", 3),
    library: samples,
    faces: samples.map((photo) => sampleFace([{ ...reset, ...photo }, 6])),
  };
  await page.addInitScript((project) => {
    localStorage["fotoflex.workspace"] ??= JSON.stringify([project]);
  }, project);
}
