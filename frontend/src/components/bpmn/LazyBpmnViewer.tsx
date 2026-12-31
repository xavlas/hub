// The BPMN viewer loaded on demand: bpmn-js, its minimap and their CSS are a chunk of their own, fetched the first time
// a screen draws a diagram (the full process view, the workshop, a view of presentation bpmn). Screens other than the
// two routes App.tsx loads lazily import this, never BpmnViewer.tsx (test/lazy-bpmn.test.ts walks the static imports).
import { lazy, Suspense } from "react";
import type { BpmnViewerProps } from "./BpmnViewer.tsx";

const Viewer = lazy(() => import("./BpmnViewer.tsx").then((m) => ({ default: m.BpmnViewer })));

export function LazyBpmnViewer(props: BpmnViewerProps) {
  return (
    <Suspense fallback={<p className="bpmn-state muted">Chargement du visualiseur BPMN…</p>}>
      <Viewer {...props} />
    </Suspense>
  );
}
