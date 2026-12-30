import { formats, finishedSize } from "./print";
import { H } from "./render";
import { Maximize } from "lucide-react";

export function PrintSize({ project, change, dialog = false }) {
  const { format, diameter, n } = project;
  const { max, value, fits } = finishedSize(project);
  const id = dialog ? "diameter" : "layout-diameter";
  const larger = formats
    .map(([name], i) => ({ name, i, ...finishedSize({ format: i, n, diameter }) }))
    .filter((entry) => entry.fits)
    .sort((a, b) => a.max - b.max)[0];
  return (
    <div className="printSize">
      <label className="stock">
        Paper size
        <select
          id={dialog ? "format" : "layout-format"}
          value={format}
          onChange={(e) => change({ format: +e.target.value })}
        >
          {formats.map(([name], i) => (
            <option key={i} value={i}>
              {name}
            </option>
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
            value={value || ""}
            onFocus={(e) => e.target.select()}
            onChange={(e) => change({ diameter: +e.target.value })}
          />
          <span>mm</span>
        </div>
        <button
          type="button"
          className="fit"
          title="Fit the largest possible hexagon"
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
          value={Math.min(max, value)}
          aria-label="Diameter in millimeters"
          onChange={(e) => change({ diameter: +e.target.value })}
          style={{ "--fill": Math.min(100, (value / max) * 100) + "%" }}
        />
      </div>
      {fits ? (
        <div className="sizeNote">
          Corner to corner · {(value / 25.4).toFixed(2)} in &nbsp; / &nbsp; Flat to flat ·{" "}
          {(value * H).toFixed(1)} mm
        </div>
      ) : (
        <div role="alert" className="sizeWarning">
          {value > max
            ? "Maximum on " + formats[format][0] + " is " + max + " mm."
            : "Enter a diameter of at least 0.1 mm."}
          {larger && (
            <button onClick={() => change({ format: larger.i })}>Use {larger.name}</button>
          )}
        </div>
      )}
    </div>
  );
}
