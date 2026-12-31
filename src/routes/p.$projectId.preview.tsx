import { createFileRoute } from "@tanstack/react-router";
import { Preview } from "../Preview";
import { useWorkspace } from "../App";
export const Route = createFileRoute("/p/$projectId/preview")({ component: PreviewView });
function PreviewView() {
  const { p, model } = useWorkspace();
  const { faces, n, index } = p;
  return (
    <Preview
      key={p.id + n + ":" + index}
      model={model}
      faces={faces}
      index={index < n ? index : 0}
    />
  );
}
