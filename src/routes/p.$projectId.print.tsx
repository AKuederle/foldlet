import { createFileRoute, stripSearchParams } from "@tanstack/react-router";

import { Page, AssemblyDownload, useWorkspace } from "../App";
import { PrintSize } from "../PrintSize";
import { formats } from "../print";
import { Printer, Download } from "lucide-react";

export const Route = createFileRoute("/p/$projectId/print")({
  validateSearch: (input): { page?: number } => ({
    page:
      typeof input.page === "number" && Number.isSafeInteger(input.page) && input.page > 0
        ? input.page
        : 1,
  }),
  search: {
    middlewares: [stripSearchParams<{ guide?: boolean; page?: number }>({ page: 1 })],
  },
  component: PrintView,
});

function PrintView() {
  const { p, model, size, change, download } = useWorkspace();
  const page = Route.useSearch({ select: (search) => search.page ?? 1 });
  const navigate = Route.useNavigate();
  const { format } = p;
  function showSheet(sheet: number, replace = false) {
    return navigate({ search: (prev) => ({ ...prev, page: sheet }), resetScroll: false, replace });
  }
  return (
    <>
      <div className="space">
        {size.fits ? (
          <Page p={p} model={model} page={page - 1} onPageChange={(next) => showSheet(next + 1)} />
        ) : (
          <div className="invalidSize">
            {size.value > size.max
              ? p.printStyle === "taping"
                ? "This paper is too small for a triangle and its ruler marks."
                : "This paper is too small for a full strip."
              : "Enter a positive diameter."}
          </div>
        )}
      </div>
      <div id="footer">
        <PrintSize
          key={p.id}
          project={p}
          change={(patch) => {
            change(patch);
            if (patch.printStyle && patch.printStyle !== p.printStyle && page !== 1)
              void showSheet(1, true);
          }}
        />
        <div className="printActions">
          <button id="go" className="primary" disabled={!size.fits} onClick={() => window.print()}>
            <Printer /> Print / Save PDF
          </button>
          <button id="download" disabled={!size.fits} onClick={download}>
            <Download />
            {size.pages.length > 1 ? "JPEGs (ZIP)" : "JPEG"}
          </button>
        </div>
        {size.fits && <AssemblyDownload p={p} model={model} />}
        <small>
          {formats[format][4]
            ? "At dm, order the matching JPEG size without cropping."
            : "Print one-sided at 100%. Turn off cropping, headers and footers."}
        </small>
      </div>
    </>
  );
}
