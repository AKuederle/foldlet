import { createFileRoute } from "@tanstack/react-router";
import { Photo, useWorkspace } from "../App";
import { six, faceName } from "../domain";
import { members, allTiles } from "../triangles";
import { Pencil, ImagePlus, ImageUp, ArrowLeftRight, Plus, X } from "lucide-react";
export const Route = createFileRoute("/")({ component: DesignView });
function DesignView() {
  const {
    p,
    desktop,
    face,
    hover,
    selection,
    active,
    tileControls,
    swapFrom,
    setPending,
    f,
    openEditor,
    updateFace,
    tile,
    choose,
    setSelection,
    canGroup,
    groupSelection,
  } = useWorkspace();
  const { index, n } = p;
  return (
    <div className="space">
      <div className="editor">
        <div className="cropArea">
          <div id="object">
            <Photo
              id="hex"
              {...tileControls()}
              face={face}
              width={desktop ? 1600 : 960}
              height={desktop ? 1386 : 832}
              highlight={
                hover == null || selection?.includes(hover)
                  ? (selection ?? active)
                  : members(face, hover)
              }
              selecting={!!selection}
              aria-label="Select a triangle. Hold or Shift-click for multiple selection."
            />
          </div>
          {!selection && (
            <div className="floating glass">
              {swapFrom ? (
                <>
                  <strong role="status">Tap a destination triangle</strong>
                  <button onClick={() => setPending(null)}>
                    <X />
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <strong>{faceName(index)}</strong>
                  {!f.empty && (
                    <button onClick={openEditor} title="Edit photo" aria-label="Edit photo">
                      <Pencil /> Edit
                    </button>
                  )}
                  {active.length > 1 ? (
                    <button
                      onClick={() =>
                        updateFace({
                          ...face,
                          tiles: six(
                            face.tiles.map((t, i) =>
                              active.includes(i) ? { ...t, group: undefined } : t,
                            ),
                          ),
                        })
                      }
                    >
                      Ungroup
                    </button>
                  ) : (
                    !f.empty && (
                      <button
                        onClick={() =>
                          setPending({ index, tile, id: p.id, photo: face.tiles[tile] })
                        }
                      >
                        <ArrowLeftRight />
                        Swap
                      </button>
                    )
                  )}
                  <button onClick={() => choose(active)}>
                    {f.empty ? <ImagePlus /> : <ImageUp />}
                    {f.empty ? "Select photo" : "Replace"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {selection && (
          <div className="multiBar">
            <button aria-label="Cancel selection" onClick={() => setSelection(null)}>
              <X />
            </button>
            <strong aria-live="polite">{selection.length}/6</strong>
            <button
              onClick={() =>
                setSelection(
                  selection.length === 6
                    ? []
                    : [...selection, ...allTiles.filter((i) => !selection.includes(i))],
                )
              }
            >
              {selection.length === 6 ? "Deselect all" : "Select all"}
            </button>
            {canGroup && <button onClick={groupSelection}>Group</button>}
            <button
              className="primary"
              disabled={!selection.length}
              onClick={() => choose(selection)}
            >
              <ImagePlus />
              Select photo
            </button>
          </div>
        )}
        <div className="tiles" aria-label="Triangles" role="group">
          {face.tiles.map((_, i) => {
            const ids = members(face, i);
            if (i !== ids[0]) return null;
            return (
              <div key={i} className={ids.length > 1 ? "tileGroup" : "tileSingle"}>
                {ids.map((j) => (
                  <button
                    key={j}
                    title={"Triangle " + (j + 1)}
                    aria-label={"Triangle " + (j + 1)}
                    aria-pressed={(selection ?? active).includes(j)}
                    data-tile={j}
                    {...tileControls(j)}
                  >
                    {face.tiles[j].empty ? (
                      <Plus />
                    ) : (
                      <Photo face={face.tiles[j]} thumb wedge={j} />
                    )}
                    <span>{j + 1}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        {!selection && (
          <span id="hint">
            {index >= n
              ? "Inactive face · Excluded from preview and print"
              : desktop
                ? "Shift-click to select multiple · Double-click to edit"
                : "Hold a triangle to select multiple"}
          </span>
        )}
      </div>
    </div>
  );
}
