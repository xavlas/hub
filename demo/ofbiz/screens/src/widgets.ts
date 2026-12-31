// A widget XML file: the named screens, forms, grids and menus it holds, and what each one names: the widgets and
// the FreeMarker templates it includes, the services and scripts its actions run, the requests its links, forms and
// lookups lead to. Conditions, field definitions, entity actions and layout are not read.
import { descendants, local, parseXml, type XmlElement } from "./xml.ts";

export type WidgetKind = "screen" | "form" | "grid" | "menu";

export interface Widget {
  kind: WidgetKind;
  name: string;
  /** The title when it is a literal; null for an expression such as ${uiLabelMap.X}, or no title. */
  title: string | null;
  line: number;
  endLine: number;
  element: XmlElement;
}

export interface WidgetFile {
  widgets: Widget[];
}

const KINDS: Record<string, { root: string; kind: WidgetKind }> = {
  screen: { root: "screens", kind: "screen" },
  form: { root: "forms", kind: "form" },
  grid: { root: "forms", kind: "grid" },
  menu: { root: "menus", kind: "menu" },
};

const ROOTS = new Set(["screens", "forms", "menus", "grids"]);

/** The widgets of a file; null when the file is not a widget file (its root is not screens, forms, menus or grids). */
export function readWidgetFile(source: string): WidgetFile | null {
  let root: XmlElement | null = null;
  try {
    root = parseXml(source);
  } catch {
    return null;
  }
  if (root === null || !ROOTS.has(local(root.name))) return null;
  const widgets: Widget[] = [];
  for (const el of root.children) {
    const spec = KINDS[local(el.name)];
    const name = el.attrs.name;
    if (!spec || !name) continue;
    const title = el.attrs.title;
    widgets.push({
      kind: spec.kind,
      name,
      title: title !== undefined && title.trim() !== "" && !/[$#]\{/.test(title) ? title.trim().slice(0, 300) : null,
      line: el.line,
      endLine: el.endLine,
      element: el,
    });
  }
  return { widgets };
}

export type IncludeMechanism =
  | "decorator_screen"
  | "include_screen"
  | "include_form"
  | "include_grid"
  | "include_menu"
  | "html_template";

export interface IncludeRef {
  mechanism: IncludeMechanism;
  /** The widget name; null for an html-template (the file is the template). */
  name: string | null;
  /** The location as written; null when the widget is in the same file. */
  location: string | null;
  line: number;
}

export type TargetMechanism = "link" | "hyperlink" | "lookup" | "form" | "alt_target";

export interface TargetRef {
  mechanism: TargetMechanism;
  target: string;
  /** The target-type attribute as written ("intra-app" when absent). */
  targetType: string;
  line: number;
}

export interface CallRef {
  kind: "service" | "script";
  /** The service name, or the script location. */
  name: string;
  line: number;
}

export interface WidgetRefs {
  includes: IncludeRef[];
  targets: TargetRef[];
  calls: CallRef[];
  /** The names of the fields of a form or grid, sorted. */
  fields: string[];
  /** Elements the reader meets and does not follow, by element name (counted by the scan). */
  unread: Record<string, number>;
}

const INCLUDES: Record<string, IncludeMechanism> = {
  "decorator-screen": "decorator_screen",
  "include-screen": "include_screen",
  "include-form": "include_form",
  "include-grid": "include_grid",
  "include-menu": "include_menu",
};

/** What the widget names, in document order. */
export function referencesOf(w: Widget): WidgetRefs {
  const refs: WidgetRefs = { includes: [], targets: [], calls: [], fields: [], unread: {} };
  const fields = new Set<string>();
  for (const el of descendants(w.element)) {
    const name = local(el.name);
    const a = el.attrs;
    const mechanism = INCLUDES[name];
    if (mechanism !== undefined) {
      if (a.name) refs.includes.push({ mechanism, name: a.name, location: a.location ?? null, line: el.line });
    } else if (name === "html-template") {
      if (a.location)
        refs.includes.push({ mechanism: "html_template", name: null, location: a.location, line: el.line });
    } else if (name === "service") {
      if (a["service-name"]) refs.calls.push({ kind: "service", name: a["service-name"], line: el.line });
    } else if (name === "script") {
      if (a.location) refs.calls.push({ kind: "script", name: a.location, line: el.line });
    } else if (name === "link" || name === "hyperlink") {
      if (a.target !== undefined)
        refs.targets.push({
          mechanism: name,
          target: a.target,
          targetType: a["target-type"] ?? "intra-app",
          line: el.line,
        });
    } else if (name === "alt-target") {
      if (a.target !== undefined)
        refs.targets.push({
          mechanism: "alt_target",
          target: a.target,
          targetType: a["target-type"] ?? "intra-app",
          line: el.line,
        });
    } else if (name === "lookup") {
      if (a["target-form-name"] !== undefined)
        refs.targets.push({
          mechanism: "lookup",
          target: a["target-form-name"],
          targetType: "intra-app",
          line: el.line,
        });
    } else if (name === "field") {
      if (a.name) fields.add(a.name);
    } else if (name === "html-template-decorator" || name === "include-portal-page" || name === "include-tree") {
      refs.unread[name] = (refs.unread[name] ?? 0) + 1;
    }
  }
  if (w.kind === "form" || w.kind === "grid") {
    const target = w.element.attrs.target;
    if (target !== undefined)
      refs.targets.unshift({
        mechanism: "form",
        target,
        targetType: w.element.attrs["target-type"] ?? "intra-app",
        line: w.line,
      });
    refs.fields = [...fields].sort();
  }
  return refs;
}
