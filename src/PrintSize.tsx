import type { Project } from "./domain";
import { formats, formatGroups, finishedSize } from "./print";
import { H } from "./render";
import { useState } from "react";

const presets = [80, 150, 200];

export function PrintSize({
  project,
  change,
}: {
  project: Project;
  change: (patch: Partial<Project>) => void;
}) {
  const { format, diameter, n, printStyle } = project;
  const { max, value, fits, pages } = finishedSize(project);
  const cm = Math.round(value * 10) / 100;
  const [draft, setDraft] = useState<string | null>(null);
  const custom = draft !== null || !presets.includes(value);
  const larger =
    value > max &&
    formats
      .map(([name], i) => ({ name, i, ...finishedSize({ format: i, n, diameter, printStyle }) }))
      .filter((entry) => entry.fits)
      .sort((a, b) => a.max - b.max)[0];
  const note = formats[format][4];
  return (
    <div className="printSize">
      <fieldset className="printChoices">
        <legend>Finished diameter</legend>
        {[...presets, null].map((mm) => (
          <label key={mm ?? "custom"}>
            <input
              type="radio"
              name="diameter"
              checked={mm === null ? custom : !custom && value === mm}
              onChange={() => {
                setDraft(mm === null ? String(cm) : null);
                if (mm !== null) change({ diameter: mm });
              }}
            />
            {mm === null ? "Custom" : mm / 10 + " cm"}
          </label>
        ))}
      </fieldset>
      {custom && (
        <label className="dimension">
          <input
            id="layout-diameter"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            aria-label="Custom diameter in centimeters"
            aria-invalid={value < 0.1}
            aria-describedby="size-details"
            autoFocus={draft !== null}
            value={draft ?? String(cm)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setDraft(e.target.value);
              change({ diameter: Math.round(+e.target.value * 100) / 10 });
            }}
            onBlur={() => setDraft(String(cm))}
          />
          cm
        </label>
      )}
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
      <fieldset className="printChoices printStyle">
        <legend>Assembly</legend>
        {(["taping", "folding"] as const).map((style) => (
          <label key={style}>
            <input
              type="radio"
              name="print-style"
              checked={printStyle === style}
              onChange={() => change({ printStyle: style })}
            />
            {style === "taping" ? "Taping" : "Folding"}
          </label>
        ))}
      </fieldset>
      {fits ? (
        <div id="size-details" className="sizeNote">
          <strong>
            {pages.length} {pages.length === 1 ? "print" : "prints"}
          </strong>
          <span>
            {cm} × {((value * H) / 10).toFixed(2)} cm
          </span>
          <span>
            {(value / 25.4).toFixed(2)} × {((value * H) / 25.4).toFixed(2)} in
          </span>
        </div>
      ) : (
        <div role="alert" id="size-details" className="sizeWarning">
          {value > max
            ? `${formats[format][0]} supports up to ${Math.round(max * 10) / 100} cm.`
            : "Enter a diameter of at least 0.01 cm."}
          {larger && (
            <button onClick={() => change({ format: larger.i })}>Use {larger.name}</button>
          )}
        </div>
      )}
      {note && <div className="sizeNote dmNote">dm · {note}</div>}
    </div>
  );
}
