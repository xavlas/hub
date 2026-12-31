// A small XML reader, enough for the OFBiz descriptors (component, controller, widget, service and web.xml files):
// elements with their attributes, text and lines, comments, CDATA, processing instructions and the doctype skipped.
// Names keep their prefix; `local` drops it. Not a validating parser: an unclosed element is closed at the end of its
// parent. Copied from producers/data-access/src/xml.ts (a reader is copied, as the MCP client is), with the line of
// the closing tag added: a widget is hashed and sized by its lines.

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
  /** Line of the opening tag (1-based). */
  line: number;
  /** Line where the element ends: its closing tag, or the end of its own tag when it is self-closed. */
  endLine: number;
}

export const local = (name: string) => name.slice(name.indexOf(":") + 1);

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_m, e: string) =>
    e.startsWith("#x")
      ? String.fromCodePoint(Number.parseInt(e.slice(2), 16))
      : e.startsWith("#")
        ? String.fromCodePoint(Number(e.slice(1)))
        : (ENTITIES[e] as string),
  );
}

const blank = (s: string) => s.replace(/[^\n]/g, " ");

export function parseXml(source: string): XmlElement | null {
  // Comments, processing instructions and the doctype hold no element; CDATA is text.
  const cdata: string[] = [];
  const text = source
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<\?[\s\S]*?\?>/g, blank)
    .replace(/<!DOCTYPE[^[>]*(\[[\s\S]*?\])?\s*>/gi, blank)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, inner: string) => {
      cdata.push(inner);
      // The newlines of the section are kept, so that the lines after it stay right.
      return `${cdata.length - 1}${m.replace(/[^\n]/g, "")}`;
    });
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineAt = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const lastLine = lineAt(text.length);
  const restore = (s: string) => decodeEntities(s.replace(/(\d+)/g, (_m, n: string) => cdata[Number(n)] ?? ""));
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const root: XmlElement = { name: "#document", attrs: {}, children: [], text: "", line: 1, endLine: lastLine };
  const stack: XmlElement[] = [root];
  let last = 0;
  for (const m of text.matchAll(tag)) {
    const top = stack[stack.length - 1] as XmlElement;
    top.text += restore(text.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const name = m[2] as string;
    if (m[1] === "/") {
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at > 0) {
        const closed = stack[at] as XmlElement;
        closed.endLine = lineAt(m.index ?? 0);
        // Elements left open between the closed one and the top end where it ends.
        for (let k = at + 1; k < stack.length; k++) (stack[k] as XmlElement).endLine = closed.endLine;
        stack.length = at;
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? "").matchAll(/([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g))
      attrs[a[1] as string] = decodeEntities((a[3] ?? a[4] ?? "") as string);
    const line = lineAt(m.index ?? 0);
    const el: XmlElement = { name, attrs, children: [], text: "", line, endLine: lineAt(last - 1) };
    top.children.push(el);
    if (m[4] !== "/") {
      el.endLine = lastLine;
      stack.push(el);
    }
  }
  return root.children[0] ?? null;
}

/** The child elements of a given local name. */
export function childrenNamed(el: XmlElement, name: string): XmlElement[] {
  return el.children.filter((c) => local(c.name) === name);
}

/** The element and every element below it, in document order. */
export function* descendants(el: XmlElement): Generator<XmlElement> {
  yield el;
  for (const c of el.children) yield* descendants(c);
}
