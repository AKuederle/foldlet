import { six, type Face, type Project, type SavedTile, type Six, type Tile } from "./domain.ts";
import { photoKey, type RepairedPhoto } from "./projects.ts";
import { fillFaces } from "./triangles.ts";

type Snapshot = {
  index: number;
  faces: Face<SavedTile>[];
  toastId?: string | number;
};

// Keep exact wedge coordinates and groups. Converting to canonical placements
// and back on every undo would introduce rounding and change group identity.
export function createHistory() {
  const past: Snapshot[] = [];
  const future: Snapshot[] = [];
  const images = new Map<string, RepairedPhoto>();
  const captured = new WeakMap<Six<Tile>, Six<SavedTile>>();

  function capture({ index, faces }: Project, toastId?: string | number): Snapshot {
    return {
      index,
      toastId,
      faces: faces.map(({ selected, tiles }) => {
        let saved = captured.get(tiles);
        if (!saved) {
          saved = six(
            tiles.map((tile): SavedTile => {
              if (tile.empty) return tile.unavailable ?? { empty: true };
              const { img, ...crop } = tile;
              return crop;
            }),
          );
          captured.set(tiles, saved);
        }
        // A live face can re-enter history after its previous snapshot expired.
        for (const tile of tiles) {
          if (!tile.empty && !images.has(photoKey(tile)))
            images.set(photoKey(tile), {
              img: tile.img,
              hash: tile.hash,
              sourceHash: tile.id ? tile.sourceHash : undefined,
            });
        }
        return { selected, tiles: saved };
      }),
    };
  }

  function prune() {
    const retained = new Set<string>();
    for (const entry of [...past, ...future])
      for (const face of entry.faces)
        for (const tile of face.tiles) if (!tile.empty) retained.add(photoKey(tile));
    for (const key of images.keys()) if (!retained.has(key)) images.delete(key);
  }

  function resolve(tile: SavedTile): Tile {
    if (tile.empty) return tile;
    const image = images.get(photoKey(tile));
    if (!image) return { empty: true, unavailable: tile };
    return {
      ...tile,
      img: image.img,
      ...(image.hash ? { hash: image.hash } : {}),
      ...(tile.id && image.sourceHash ? { sourceHash: image.sourceHash } : {}),
    };
  }

  function move(project: Project, from: Snapshot[], to: Snapshot[]) {
    const snapshot = from.pop();
    if (!snapshot) return;
    const current = capture(project);
    to.push(current);
    // Reuse live tile arrays for unchanged/reordered faces to preserve keyboard focus.
    const live = new Map(current.faces.map((face, i) => [face.tiles, project.faces[i].tiles]));
    const faces = snapshot.faces.map(({ selected, tiles }) => {
      const restored = live.get(tiles) ?? six(tiles.map(resolve));
      captured.set(restored, tiles);
      return { selected, tiles: restored };
    });
    prune();
    return { faces: fillFaces(faces, project.n), index: snapshot.index };
  }

  return {
    record(project: Project, toastId?: string | number) {
      past.push(capture(project, toastId));
      if (past.length > 25 || future.length) {
        if (past.length > 25) past.shift();
        future.length = 0;
        prune();
      }
    },
    undo: (project: Project) => move(project, past, future),
    redo: (project: Project) => move(project, future, past),
    recover(repairs: ReadonlyMap<string, RepairedPhoto>) {
      for (const [key, repair] of repairs) images.set(key, repair);
      prune();
    },
    forget(keys: ReadonlySet<string>) {
      for (const key of keys) images.delete(key);
      for (const entry of [...past, ...future])
        for (const face of entry.faces)
          if (face.tiles.some((tile) => !tile.empty && keys.has(photoKey(tile))))
            face.tiles = six(
              face.tiles.map((tile): SavedTile =>
                !tile.empty && keys.has(photoKey(tile)) ? { empty: true } : tile,
              ),
            );
    },
    get undoToast() {
      return past.at(-1)?.toastId;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
  };
}
