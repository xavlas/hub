// The Apache CXF endpoints declared in Spring XML: <jaxws:endpoint> (SOAP) and <jaxrs:server> (REST), the beans they
// name, the imports and the web.xml context parameters that lead from a webapp to its Spring files. A small reader of
// the XML subset Spring uses (elements, attributes, namespaces, comments); nothing is executed or resolved at run
// time, a property placeholder stays a placeholder.
import { lineOf } from "./java.ts";

export interface XmlElement {
  /** The name as written, with its prefix. */
  name: string;
  local: string;
  /** The namespace the element is in, "" when none is declared. */
  uri: string;
  attrs: Record<string, string>;
  line: number;
  children: XmlElement[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeEntities = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e] as string);

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The elements of an XML text as a forest under a synthetic root; a stray closing tag is ignored. */
export function parseXml(text: string): XmlElement {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const root: XmlElement = { name: "", local: "", uri: "", attrs: {}, line: 1, children: [] };
  const stack: { el: XmlElement; ns: Map<string, string> }[] = [{ el: root, ns: new Map() }];
  for (const m of text.matchAll(TOKEN)) {
    const top = stack[stack.length - 1] as (typeof stack)[number];
    if (m[1] !== undefined) {
      for (let k = stack.length - 1; k > 0; k--) {
        if ((stack[k] as (typeof stack)[number]).el.name === m[1]) {
          stack.length = k;
          break;
        }
      }
    } else if (m[2] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const a of (m[3] ?? "").matchAll(ATTRIBUTE))
        attrs[a[1] as string] = decodeEntities((a[2] ?? a[3]) as string);
      const ns = new Map(top.ns);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "xmlns") ns.set("", v);
        else if (k.startsWith("xmlns:")) ns.set(k.slice(6), v);
      }
      const colon = m[2].indexOf(":");
      const prefix = colon < 0 ? "" : m[2].slice(0, colon);
      const el: XmlElement = {
        name: m[2],
        local: colon < 0 ? m[2] : m[2].slice(colon + 1),
        uri: ns.get(prefix) ?? "",
        attrs,
        line: lineOf(starts, m.index ?? 0),
        children: [],
      };
      top.el.children.push(el);
      if (m[4] !== "/") stack.push({ el, ns });
    }
  }
  return root;
}

export function* descendants(el: XmlElement): Generator<XmlElement> {
  for (const c of el.children) {
    yield c;
    yield* descendants(c);
  }
}

const JAXWS = /cxf\.apache\.org\/jaxws$/;
const JAXRS = /cxf\.apache\.org\/jaxrs$/;
const is = (el: XmlElement, uri: RegExp, local: string) => el.local === local && uri.test(el.uri);

export interface BeanDef {
  /** Every id and name (aliases) the bean answers to. */
  ids: string[];
  className: string | null;
  parent: string | null;
  line: number;
}

/** A bean named by a reference or by its class: either a bean id to look up, or a class name. */
export interface BeanRef {
  ref: string | null;
  className: string | null;
}

export interface SoapEndpointDecl {
  address: string | null;
  implementor: BeanRef | null;
  /** `serviceClass`: the interface that says the operations, when the endpoint names it. */
  serviceClass: string | null;
  line: number;
}

export interface RestServerDecl {
  address: string | null;
  beans: BeanRef[];
  line: number;
}

export interface CxfXml {
  beans: BeanDef[];
  endpoints: SoapEndpointDecl[];
  servers: RestServerDecl[];
  /** `resource` of the <import> elements: other Spring files. */
  imports: string[];
}

const idsOf = (el: XmlElement) =>
  [el.attrs.id, ...(el.attrs.name ?? "").split(/[\s,;]+/)].filter((x): x is string => x !== undefined && x !== "");

/** `#bean` is a reference; anything else is a class name (`$` of a nested class read as `.`). */
function refOf(written: string): BeanRef {
  const v = written.trim();
  return v.startsWith("#") ? { ref: v.slice(1), className: null } : { ref: null, className: v.replace(/\$/g, ".") };
}

/** The bean a child element stands for: <ref bean="x"/>, <bean class="x"/>, or null. */
function childRef(el: XmlElement): BeanRef | null {
  if (el.local === "ref") {
    const v = el.attrs.bean ?? el.attrs.local ?? el.attrs.parent;
    return v ? { ref: v, className: null } : null;
  }
  if (el.local === "bean" && el.attrs.class) return { ref: null, className: el.attrs.class.replace(/\$/g, ".") };
  return null;
}

/** The Spring beans and the CXF endpoints of one XML file. */
export function readCxfXml(text: string): CxfXml {
  const out: CxfXml = { beans: [], endpoints: [], servers: [], imports: [] };
  const root = parseXml(text);
  for (const el of descendants(root)) {
    if (el.local === "bean") {
      const ids = idsOf(el);
      if (ids.length > 0)
        out.beans.push({
          ids,
          className: el.attrs.class ? el.attrs.class.replace(/\$/g, ".") : null,
          parent: el.attrs.parent ?? null,
          line: el.line,
        });
    } else if (el.local === "alias" && el.attrs.name && el.attrs.alias) {
      out.beans.push({ ids: [el.attrs.alias], className: null, parent: el.attrs.name, line: el.line });
    } else if (el.local === "import" && el.attrs.resource) out.imports.push(el.attrs.resource);
    else if (is(el, JAXWS, "endpoint")) {
      let implementor = el.attrs.implementor ? refOf(el.attrs.implementor) : null;
      const nested = el.children.find((c) => is(c, JAXWS, "implementor"));
      if (!implementor && nested) implementor = nested.children.map(childRef).find((x) => x !== null) ?? null;
      out.endpoints.push({
        address: el.attrs.address ?? null,
        implementor,
        serviceClass: el.attrs.serviceClass ? el.attrs.serviceClass.replace(/\$/g, ".") : null,
        line: el.line,
      });
    } else if (is(el, JAXRS, "server")) {
      const beans: BeanRef[] = [];
      for (const c of el.children) {
        if (!is(c, JAXRS, "serviceBeans")) continue;
        for (const b of c.children) {
          const r = childRef(b);
          if (r) beans.push(r);
        }
      }
      if (el.attrs.serviceClass) beans.push({ ref: null, className: el.attrs.serviceClass.replace(/\$/g, ".") });
      out.servers.push({ address: el.attrs.address ?? null, beans, line: el.line });
    }
  }
  return out;
}

/** The Spring files a web.xml names: `contextConfigLocation` (and the `config-location` of a CXF servlet), as written. */
export function contextLocations(webXml: string): string[] {
  const clean = webXml.replace(/<!--[\s\S]*?-->/g, "");
  const out: string[] = [];
  for (const m of clean.matchAll(
    /<param-name>\s*(?:contextConfigLocation|config-location)\s*<\/param-name>\s*<param-value>([\s\S]*?)<\/param-value>/g,
  ))
    out.push(...(m[1] as string).split(/[\s,;]+/).filter((x) => x !== ""));
  return out;
}

/** A glob (`*`, `**`, `?`) as a regular expression over a whole path. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/**
 * The files of the repository a Spring resource location names. `classpath:a/b.xml` is any file whose path ends with
 * `a/b.xml`; `/WEB-INF/x.xml` is relative to the webapp root; a plain path is relative to the importing file (to the
 * root for a web.xml). A pattern with `*` matches several files. A `file:` or `http:` location names none.
 */
export function resolveLocation(
  location: string,
  files: readonly string[],
  root: string | null,
  from: string | null,
): string[] {
  const loc = location.trim();
  if (/^(?:file|https?|jar):/.test(loc) || loc.includes("${")) return [];
  const cp = /^classpath\*?:/.exec(loc);
  let pattern: RegExp;
  if (cp) {
    const rest = loc.slice(cp[0].length).replace(/^\/+/, "");
    pattern = globToRegExp(rest);
    const tail = new RegExp(`(?:^|/)${pattern.source.slice(1, -1)}$`);
    return files.filter((f) => tail.test(f));
  }
  let base: string;
  if (loc.startsWith("/")) base = `${root ? `${root}/` : ""}${loc.slice(1)}`;
  else if (from) base = `${from.includes("/") ? `${from.slice(0, from.lastIndexOf("/"))}/` : ""}${loc}`;
  else base = `${root ? `${root}/` : ""}${loc}`;
  const parts: string[] = [];
  for (const p of base.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== "." && p !== "") parts.push(p);
  }
  pattern = globToRegExp(parts.join("/"));
  return files.filter((f) => pattern.test(f));
}
