// A small reader of the XML subset the OFBiz model files use (elements, attributes, comments, a DOCTYPE): enough to
// walk an entity model with the line of every element. Nothing is validated and no entity is expanded beyond the five
// predefined ones.
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  /** Line of the start tag, from 1. */
  line: number;
  children: XmlElement[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e] as string);

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The elements of an XML text under a synthetic root; a stray closing tag is ignored. */
export function parseXml(text: string): XmlElement {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const root: XmlElement = { name: "", attrs: {}, line: 1, children: [] };
  const stack: XmlElement[] = [root];
  for (const m of text.matchAll(TOKEN)) {
    if (m[1] !== undefined) {
      for (let k = stack.length - 1; k > 0; k--) {
        if ((stack[k] as XmlElement).name === m[1]) {
          stack.length = k;
          break;
        }
      }
    } else if (m[2] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const a of (m[3] ?? "").matchAll(ATTRIBUTE)) attrs[a[1] as string] = decode((a[2] ?? a[3]) as string);
      const el: XmlElement = { name: m[2], attrs, line: lineOf(m.index ?? 0), children: [] };
      (stack[stack.length - 1] as XmlElement).children.push(el);
      if (m[4] !== "/") stack.push(el);
    }
  }
  return root;
}

export const childrenOf = (el: XmlElement, name: string): XmlElement[] => el.children.filter((c) => c.name === name);
