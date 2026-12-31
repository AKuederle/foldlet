import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { z } from "zod";
import { Page, AssemblyDownload, useWorkspace } from "../App";
import { PrintSize } from "../PrintSize";
import { formats } from "../print";
import { Printer, Download } from "lucide-react";

const printSearchSchema = z.object({
  page: z.int().min(1).default(1).catch(1),
});

export const Route = createFileRoute("/print")({
  validateSearch: printSearchSchema,
  search: {
    middlewares: [stripSearchParams({ page: 1 })],
  },
  component: PrintView,
});

function PrintView() {
  const { p, model, size, change, download } = useWorkspace();
  const page = Route.useSearch({ select: (search) => search.page });
  const navigate = Route.useNavigate();
  const { format } = p;
  return (
    <>
      <div className="space">
        {size.fits ? (
          <Page
            p={p}
            model={model}
            page={page - 1}
            onPageChange={(next) =>
              navigate({
                search: (prev) => ({ ...prev, page: next + 1 }),
                resetScroll: false,
              })
            }
          />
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
        <PrintSize key={p.id} project={p} change={change} />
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
