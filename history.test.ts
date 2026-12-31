import assert from "node:assert/strict";
import { createHistory } from "./src/history.ts";
import { create, reset } from "./src/projects.ts";

{
  const history = createHistory();
  const project = create("Undo", 3);
  const ref = { ...reset, id: "image", name: "photo", zoom: 150 };
  project.faces[0].tiles[0] = { empty: true, unavailable: ref };
  const blank = create("Blank", 3);
  history.record(project, "deleted");
  assert.equal(history.undoToast, "deleted");
  const img = {} as HTMLImageElement;
  history.recover(new Map([[ref.id, { img, hash: "new" }]]));
  const recovered = history.undo(blank)!;
  assert.deepEqual(recovered.faces[0].tiles[0], { ...ref, img, hash: "new" });
  history.redo({ ...project, ...recovered });
  const again = history.undo(blank)!;
  assert.deepEqual(again.faces[0].tiles[0], { ...ref, img, hash: "new" });
  history.redo({ ...project, ...again });
  history.forget(new Set([ref.id]));
  assert.deepEqual(history.undo(blank)!.faces[0].tiles[0], { empty: true });
}

{
  const history = createHistory();
  const project = create("Undo", 3);
  const first = project.faces[0];
  for (let i = 0; i < 26; i++) history.record(project);
  const reordered = { ...project, faces: project.faces.toReversed() };
  for (let i = 0; i < 25; i++) assert.equal(history.undo(reordered)!.faces[0].tiles, first.tiles);
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, true);
  history.record(project);
  assert.equal(history.canRedo, false);
}
