import type { Project } from "./domain";
import { formats, formatGroups, finishedSize } from "./print";
import { H } from "./render";
import { Maximize } from "lucide-react";

export function PrintSize({
  project,
  change,
}: {
  project: Project;
  change: (patch: Partial<Project>) => void;
}) {
  const { format, diameter, n } = project;
  const { max, value, fits, pages, single } = finishedSize(project);
  const id = "layout-diameter";
  const larger =
    value > max &&
    formats
      .map(([name], i) => ({ name, i, ...finishedSize({ format: i, n, diameter }) }))
      .filter((entry) => entry.fits)
      .sort((a, b) => a.max - b.max)[0];
  const note = formats[format][4];
  return (
    <div className="printSize">
      <label className="stock">
        Paper size
        <select
          id="layout-format"
          value={format}
          onChange={(e) => change({ format: +e.target.value })}
        >
          {formatGroups.map(({ label, ids }) => (
            <optgroup key={label} label={label}>
              {ids.map((i) => (
                <option key={i} value={i}>
                  {formats[i][0]}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="diameter">
        <label htmlFor={id}>Finished diameter</label>
        <div className="dimension">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min="0.1"
            max={max}
            step="0.1"
            aria-invalid={!fits}
            aria-describedby="size-details"
            value={value || ""}
            onFocus={(e) => e.target.select()}
            onChange={(e) => change({ diameter: +e.target.value })}
          />
          <span>mm</span>
        </div>
        <button
          type="button"
          className="fit"
          title={`Fit on one print (${single} mm)`}
          aria-label={`Fit on one print at ${single} millimeters`}
          aria-pressed={diameter == null}
          onClick={() => change({ diameter: null })}
        >
          <Maximize />
          Fit
        </button>
        <input
          type="range"
          min="0.1"
          max={max}
          step="0.1"
          value={Math.max(0.1, Math.min(max, value))}
          aria-label="Diameter in millimeters"
          onChange={(e) => change({ diameter: +e.target.value })}
          style={{ "--fill": Math.max(0, Math.min(100, (value / max) * 100)) + "%" }}
        />
      </div>
      {fits ? (
        <div id="size-details" className="sizeNote">
          <strong>
            {pages.length} {pages.length === 1 ? "print" : "prints"}
          </strong>
          <span>
            {value} × {(value * H).toFixed(1)} mm
          </span>
          <span>
            {(value / 25.4).toFixed(2)} × {((value * H) / 25.4).toFixed(2)} in
          </span>
        </div>
      ) : (
        <div role="alert" id="size-details" className="sizeWarning">
          {value > max
            ? `Choose up to ${max} mm for ${formats[format][0]}.`
            : "Enter a diameter of at least 0.1 mm."}
          {larger && (
            <button onClick={() => change({ format: larger.i })}>Use {larger.name}</button>
          )}
        </div>
      )}
      {note && <div className="sizeNote dmNote">dm · {note}</div>}
    </div>
  );
}
