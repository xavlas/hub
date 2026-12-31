// A stand-in for bpmn-js/lib/NavigatedViewer at the module boundary (jsdom has no SVG geometry for the real one):
// importXML registers one element per BPMN element id of the XML, the canvas keeps the markers, the zoom and the
// viewboxes asked, the overlays are listed, and click() fires element.click as bpmn-js does.
// Use: vi.mock("bpmn-js/lib/NavigatedViewer", () => import("./fake-bpmn.ts"));
export interface FakeElement {
  id: string;
  type: string;
  businessObject: { id: string };
  labelTarget?: FakeElement;
}

type Handler = (event: { element: FakeElement }) => void;

const OUTER = { width: 800, height: 600 };

export default class FakeViewer {
  static instances: FakeViewer[] = [];
  static last(): FakeViewer {
    const v = FakeViewer.instances.at(-1);
    if (v === undefined) throw new Error("no viewer was created");
    return v;
  }

  readonly options: Record<string, unknown>;
  xml: string | null = null;
  readonly elements = new Map<string, FakeElement>();
  readonly markers = new Map<string, Set<string>>();
  overlays: { element: string; type: string; html: HTMLElement }[] = [];
  readonly zooms: unknown[][] = [];
  readonly viewboxes: { x: number; y: number; width: number; height: number }[] = [];
  readonly handlers = new Map<string, Handler[]>();
  destroyed = false;
  private scale = 1;

  constructor(options: Record<string, unknown>) {
    this.options = options;
    FakeViewer.instances.push(this);
  }

  async importXML(xml: string): Promise<{ warnings: string[] }> {
    this.xml = xml;
    this.elements.clear();
    for (const m of xml.matchAll(/<bpmn:(\w+) id="([^"]+)"/g)) {
      const [, tag, id] = m as unknown as [string, string, string];
      const type = `bpmn:${tag.charAt(0).toUpperCase()}${tag.slice(1)}`;
      this.elements.set(id, { id, type, businessObject: { id } });
      if (type !== "bpmn:SequenceFlow") {
        const owner = this.elements.get(id) as FakeElement;
        this.elements.set(`${id}_label`, {
          id: `${id}_label`,
          type: "label",
          businessObject: { id },
          labelTarget: owner,
        });
      }
    }
    return { warnings: [] };
  }

  hasMarker(id: string, marker: string): boolean {
    return this.markers.get(id)?.has(marker) ?? false;
  }

  /** Fires element.click on the element of a BPMN id, as a click on the diagram does. */
  click(id: string): void {
    const element = this.elements.get(id) ?? { id, type: "bpmn:Participant", businessObject: { id } };
    for (const h of this.handlers.get("element.click") ?? []) h({ element });
  }

  get(name: string): unknown {
    const known = (id: string) => {
      if (!this.elements.has(id)) throw new Error(`no element ${id} in the diagram`);
    };
    switch (name) {
      case "canvas":
        return {
          addMarker: (id: string, marker: string) => {
            known(id);
            this.markers.set(id, new Set([...(this.markers.get(id) ?? []), marker]));
          },
          removeMarker: (id: string, marker: string) => {
            known(id);
            this.markers.get(id)?.delete(marker);
          },
          zoom: (level?: number | string, center?: string) => {
            if (level === undefined) return this.scale;
            this.zooms.push([level, center]);
            if (typeof level === "number") this.scale = level;
            return this.scale;
          },
          resized: () => {},
          viewbox: (box?: { x: number; y: number; width: number; height: number }) => {
            if (box !== undefined) this.viewboxes.push(box);
            return { x: 0, y: 0, ...OUTER, scale: this.scale, outer: OUTER };
          },
        };
      case "overlays":
        return {
          add: (element: string, type: string, overlay: { html: HTMLElement }) => {
            known(element);
            this.overlays.push({ element, type, html: overlay.html });
            return String(this.overlays.length);
          },
          remove: (filter: { type?: string }) => {
            this.overlays = this.overlays.filter((o) => filter.type !== undefined && o.type !== filter.type);
          },
        };
      case "eventBus":
        return {
          on: (event: string, handler: Handler) =>
            this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]),
        };
      case "elementRegistry":
        return {
          get: (id: string) => this.elements.get(id),
          filter: (fn: (e: FakeElement) => boolean) => [...this.elements.values()].filter(fn),
        };
      default:
        throw new Error(`the fake viewer has no service ${name}`);
    }
  }

  destroy(): void {
    this.destroyed = true;
  }
}
