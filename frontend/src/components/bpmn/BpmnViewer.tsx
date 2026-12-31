// The BPMN viewer of the workshop and of the full process view: it reads a process of a process graph through the
// MCP, builds its BPMN 2.0 XML in the browser (@kanopai/bpmn) and draws it with the bpmn-js navigated viewer (pinned
// at the version producers/process loads from its CDN), with the minimap of diagram-js-minimap. Tasks, gateways and
// events are painted by status and level through bpmn-js markers (CSS classes of bpmn-viewer.css), a contradiction
// carries a badge overlay. A click gives the KanopAI element id; the evidence is the panel's business, not the
// viewer's. The viewer opens either on the whole process (« fit », the small embeds) or on its start event at a zoom
// where a task reads (« start », the process page: viewbox.ts); « Ajuster » always shows the whole process.
import { centreOf } from "@kanopai/bpmn";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import minimapModule from "diagram-js-minimap/dist/index.esm.js";
import { useEffect, useRef, useState } from "react";
import { statusLabel } from "../../labels.ts";
import { Button } from "../Button.tsx";
import { UNVERIFIED_LINE } from "../realisation.ts";
import type { DisplayStatus } from "../StatusChip.tsx";
import { useToast } from "../Toast.tsx";
import {
  buildDiagram,
  DIAGRAM_STATUSES,
  type Diagram,
  dataObjectIds,
  downloadBpmn,
  markerClass,
  markersOf,
  openingOf,
  type RealisationMarker,
  readProcessGraph,
  realisationsOf,
} from "./diagram.ts";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "diagram-js-minimap/assets/diagram-js-minimap.css";
import "./bpmn-viewer.css";

// The few diagram-js services the viewer uses, typed here: diagram-js is a dependency of bpmn-js, not of the frontend.
interface DiagramElement {
  id: string;
  type?: string;
  width?: number;
  height?: number;
  labelTarget?: DiagramElement;
  businessObject?: { id?: string };
}
interface Viewbox {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  outer: { width: number; height: number };
}
export interface CanvasService {
  addMarker(id: string, marker: string): void;
  removeMarker(id: string, marker: string): void;
  zoom(level?: number | "fit-viewport", center?: "auto"): number;
  viewbox(box?: { x: number; y: number; width: number; height: number }): Viewbox;
  resized(): void;
}
interface OverlaysService {
  add(
    id: string,
    type: string,
    overlay: { position: { top?: number; right?: number; left?: number }; html: HTMLElement },
  ): string;
  remove(filter: { type?: string; element?: string }): void;
}
interface EventBusService {
  on(event: string, callback: (event: { element: DiagramElement }) => void): void;
}
interface ElementRegistryService {
  get(id: string): DiagramElement | undefined;
  filter(fn: (e: DiagramElement) => boolean): DiagramElement[];
}

export const FOCUS_MARKER = "kp-focus";
export const PICKED_MARKER = "kp-picked";
export const DATA_MARKER = "kp-data";
export const BADGE_OVERLAY = "kp-badge";
/** The line under a task that says what realises it. */
export const REALISED_OVERLAY = "kp-realised";
const REALISED_WIDTH = 170;
const TASK_SIZE = { width: 100, height: 80 };
const DATA_ASSOCIATIONS = new Set(["bpmn:DataInputAssociation", "bpmn:DataOutputAssociation"]);
const ZOOM_STEP = 1.25;

// The minimap's toggle shows its title; diagram-js translates its texts through the translate service.
const FRENCH: Record<string, string> = { "Open minimap": "Carte", "Close minimap": "Masquer la carte" };
const frenchModule = {
  translate: [
    "value",
    (template: string, replacements: Record<string, string> = {}) =>
      (FRENCH[template] ?? template).replace(/{([^}]+)}/g, (_, key: string) => replacements[key] ?? `{${key}}`),
  ],
};

export const ALL_STATUSES: ReadonlySet<DisplayStatus> = new Set(DIAGRAM_STATUSES);
const NONE: readonly string[] = [];

export interface BpmnViewerProps {
  /** The process graph ("process/<application>"). */
  graphId: string;
  /** The process: its id (process attribute), the natural key or the element id of its process node. */
  processId: string;
  /** A KanopAI element id to centre on at zoom 1, with the focus marker. */
  centreOn?: string | null;
  /** KanopAI element ids to mark as picked (the elements the consultant clicked). */
  highlighted?: readonly string[];
  /** The statuses whose markers are painted; the others are drawn plain. All by default. */
  statuses?: ReadonlySet<DisplayStatus>;
  hideDataObjects?: boolean;
  /** « fit » shows the whole process (default); « start » opens on its start event at a zoom where a task reads. */
  opening?: "fit" | "start";
  onElementClick?: (elementId: string) => void;
  /** The diagram once built, for the counts of a header. */
  onLoad?: (diagram: Diagram) => void;
  className?: string;
}

type State = "loading" | "ready" | "missing" | "error";

/** Fits the diagram, or leaves it to the next resize when the container has no size yet. */
function fit(canvas: CanvasService, later: { current: boolean }): void {
  const { outer } = canvas.viewbox();
  later.current = outer.width === 0 || outer.height === 0;
  if (!later.current) canvas.zoom("fit-viewport", "auto");
}

/** The first view of a diagram: its start event at a readable zoom, or the whole of it; later when the container has no size. */
function open(
  canvas: CanvasService,
  diagram: Diagram | null,
  opening: "fit" | "start",
  later: { current: boolean },
): void {
  if (opening === "fit" || diagram === null) {
    fit(canvas, later);
    return;
  }
  const { outer } = canvas.viewbox();
  later.current = outer.width === 0 || outer.height === 0;
  if (!later.current) canvas.viewbox(openingOf(diagram, outer));
}

function badge(): HTMLElement {
  const b = document.createElement("div");
  b.className = "kp-badge";
  b.title = statusLabel("contradiction");
  b.textContent = "!";
  return b;
}

function realisedLine(m: RealisationMarker, onPick: () => void): HTMLElement {
  const b = document.createElement("div");
  b.className = m.unverified ? "kp-realised unverified" : "kp-realised";
  b.title = m.unverified ? `${m.summary} (${UNVERIFIED_LINE})` : m.summary;
  b.textContent = m.summary;
  b.addEventListener("click", onPick);
  return b;
}

export function BpmnViewer({
  graphId,
  processId,
  centreOn = null,
  highlighted = NONE,
  statuses = ALL_STATUSES,
  hideDataObjects = false,
  opening = "fit",
  onElementClick,
  onLoad,
  className,
}: BpmnViewerProps) {
  const toast = useToast();
  const container = useRef<HTMLDivElement>(null);
  const viewer = useRef<NavigatedViewer | null>(null);
  const drawn = useRef<Diagram | null>(null);
  const onClick = useRef(onElementClick);
  onClick.current = onElementClick;
  const onBuilt = useRef(onLoad);
  onBuilt.current = onLoad;
  const openingRef = useRef(opening);
  openingRef.current = opening;
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [imported, setImported] = useState<Diagram | null>(null);
  const [state, setState] = useState<State>("loading");
  const [broken, setBroken] = useState(false);
  // A container without a size yet (a hidden panel, a layout not done) cannot be fitted: the next resize fits it.
  const fitLater = useRef(false);

  useEffect(() => {
    const el = container.current;
    if (el === null) return;
    let v: NavigatedViewer;
    try {
      v = new NavigatedViewer({
        container: el,
        additionalModules: [minimapModule as never, frenchModule as never],
        minimap: { open: true },
      });
    } catch (e) {
      // a browser without SVG geometry (jsdom does not have it either): the page stays, without its diagram
      setBroken(true);
      toast.error(e);
      return;
    }
    v.get<EventBusService>("eventBus").on("element.click", (event) => {
      const d = drawn.current;
      if (d === null) return;
      const target = event.element.labelTarget ?? event.element;
      const id = d.elementOf.get(target.businessObject?.id ?? target.id);
      if (id !== undefined) onClick.current?.(id);
    });
    viewer.current = v;
    // diagram-js measures its container only when told: the inspector opening beside it, or full screen, resizes it.
    const resized =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const canvas = v.get<CanvasService>("canvas");
            canvas.resized();
            if (fitLater.current) open(canvas, drawn.current, openingRef.current, fitLater);
          });
    resized?.observe(el);
    return () => {
      resized?.disconnect();
      viewer.current = null;
      drawn.current = null;
      v.destroy();
    };
  }, [toast]);

  useEffect(() => {
    const abort = new AbortController();
    setState("loading");
    setDiagram(null);
    setImported(null);
    readProcessGraph(graphId, abort.signal).then(
      (graph) => {
        if (abort.signal.aborted) return;
        const d = buildDiagram(graph, graphId, processId);
        setDiagram(d);
        if (d === null) return setState("missing");
        onBuilt.current?.(d);
      },
      (e: unknown) => {
        if (abort.signal.aborted) return;
        setState("error");
        toast.error(e);
      },
    );
    return () => abort.abort();
  }, [graphId, processId, toast]);

  useEffect(() => {
    const v = viewer.current;
    if (v === null || diagram === null) return;
    let live = true;
    v.importXML(diagram.bpmn.xml).then(
      () => {
        if (!live) return;
        drawn.current = diagram;
        const canvas = v.get<CanvasService>("canvas");
        const registry = v.get<ElementRegistryService>("elementRegistry");
        const data = [
          ...dataObjectIds(diagram).flatMap((id) => [id, `${id}_label`]),
          ...registry.filter((e) => DATA_ASSOCIATIONS.has(e.type ?? "")).map((e) => e.id),
        ];
        for (const id of data) if (registry.get(id) !== undefined) canvas.addMarker(id, DATA_MARKER);
        open(canvas, diagram, openingRef.current, fitLater);
        setImported(diagram);
        setState("ready");
      },
      (e: unknown) => {
        if (!live) return;
        setState("error");
        toast.error(e);
      },
    );
    return () => {
      live = false;
    };
  }, [diagram, toast]);

  const statusKey = DIAGRAM_STATUSES.filter((s) => statuses.has(s)).join(",");
  useEffect(() => {
    const v = viewer.current;
    if (v === null || imported === null) return;
    const shown = new Set(statusKey.split(","));
    const canvas = v.get<CanvasService>("canvas");
    const overlays = v.get<OverlaysService>("overlays");
    const registry = v.get<ElementRegistryService>("elementRegistry");
    overlays.remove({ type: BADGE_OVERLAY });
    for (const m of markersOf(imported)) {
      if (registry.get(m.bpmnId) === undefined) continue;
      if (!shown.has(m.status)) {
        canvas.removeMarker(m.bpmnId, markerClass(m.status));
        continue;
      }
      canvas.addMarker(m.bpmnId, markerClass(m.status));
      if (m.badge) overlays.add(m.bpmnId, BADGE_OVERLAY, { position: { top: -10, right: 10 }, html: badge() });
    }
  }, [imported, statusKey]);

  useEffect(() => {
    const v = viewer.current;
    if (v === null || imported === null) return;
    const overlays = v.get<OverlaysService>("overlays");
    const registry = v.get<ElementRegistryService>("elementRegistry");
    overlays.remove({ type: REALISED_OVERLAY });
    for (const m of realisationsOf(imported)) {
      const shape = registry.get(m.bpmnId);
      if (shape === undefined) continue;
      const width = shape.width ?? TASK_SIZE.width;
      const height = shape.height ?? TASK_SIZE.height;
      overlays.add(m.bpmnId, REALISED_OVERLAY, {
        position: { top: height + 6, left: (width - REALISED_WIDTH) / 2 },
        html: realisedLine(m, () => onClick.current?.(m.elementId)),
      });
    }
  }, [imported]);

  const pickedKey = highlighted.join("\n");
  useEffect(() => {
    const v = viewer.current;
    if (v === null || imported === null) return;
    const picked = new Set(pickedKey === "" ? [] : pickedKey.split("\n"));
    const canvas = v.get<CanvasService>("canvas");
    const registry = v.get<ElementRegistryService>("elementRegistry");
    for (const [bpmnId, elementId] of imported.elementOf) {
      if (registry.get(bpmnId) === undefined) continue;
      if (picked.has(elementId)) canvas.addMarker(bpmnId, PICKED_MARKER);
      else canvas.removeMarker(bpmnId, PICKED_MARKER);
    }
  }, [imported, pickedKey]);

  useEffect(() => {
    const v = viewer.current;
    if (v === null || imported === null || centreOn === null) return;
    const bpmnId = imported.bpmn.bpmnIds.get(centreOn);
    const centre = centreOf(imported.bpmn.layout, centreOn, imported.model.node.id);
    if (bpmnId === undefined || centre === null) return;
    const canvas = v.get<CanvasService>("canvas");
    if (v.get<ElementRegistryService>("elementRegistry").get(bpmnId) === undefined) return;
    canvas.addMarker(bpmnId, FOCUS_MARKER);
    const { outer } = canvas.viewbox();
    if (outer.width > 0 && outer.height > 0) {
      canvas.viewbox({ x: centre.x - outer.width / 2, y: centre.y - outer.height / 2, ...outer });
    }
    return () => {
      if (viewer.current === v) canvas.removeMarker(bpmnId, FOCUS_MARKER);
    };
  }, [imported, centreOn]);

  const canvas = () => (imported === null ? null : (viewer.current?.get<CanvasService>("canvas") ?? null));
  const zoomBy = (factor: number) => {
    const c = canvas();
    if (c !== null) c.zoom(c.zoom() * factor, "auto");
  };

  return (
    <div className={`bpmn-viewer${hideDataObjects ? " kp-hide-data" : ""}${className ? ` ${className}` : ""}`}>
      <div className="bpmn-toolbar" role="toolbar" aria-label="Diagramme">
        <Button variant="secondary" aria-label="Zoom arrière" onClick={() => zoomBy(1 / ZOOM_STEP)}>
          −
        </Button>
        <Button variant="secondary" aria-label="Zoom avant" onClick={() => zoomBy(ZOOM_STEP)}>
          +
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            const c = canvas();
            if (c !== null) fit(c, fitLater);
          }}
        >
          Ajuster
        </Button>
        <Button
          variant="secondary"
          disabled={diagram === null}
          onClick={() => diagram !== null && downloadBpmn(diagram.bpmn.xml, diagram.model.id)}
        >
          Exporter BPMN
        </Button>
      </div>
      <div ref={container} className="bpmn-canvas" data-testid="bpmn-canvas" />
      {broken && <p className="bpmn-state muted">Ce navigateur ne peut pas dessiner le diagramme.</p>}
      {!broken && state === "loading" && <p className="bpmn-state muted">Chargement du processus…</p>}
      {state === "missing" && (
        <p className="bpmn-state muted">
          Le processus <span className="mono">{processId}</span> n'est pas dans le graphe{" "}
          <span className="mono">{graphId}</span>.
        </p>
      )}
      {!broken && state === "error" && <p className="bpmn-state muted">Le diagramme n'a pas pu être construit.</p>}
    </div>
  );
}
