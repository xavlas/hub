// What a template says: its title, what it includes, the forms it submits, the links it follows, the Ajax calls it
// makes, the Java its scriptlets call, the Vue components it uses. One reader for the four engines (JSP, FreeMarker,
// Velocity, Vue single-file components) over the same masked text: comments are blanked, JSP scriptlets and
// expressions are replaced by placeholders (\uE000<n>\uE000) that keep their newlines, so that every line number is
// the line of the source and no ">" or quote of Java code breaks an HTML tag. A reader, not a browser: what it cannot
// follow is counted, never guessed.
import type { RenderTag } from "./config.ts";
import { splitExpressions, type UrlPart, writtenOf } from "./urls.ts";

/** "mfc": a dialog or a menu of a Windows resource file (mfc.ts); never read from a template file. */
export type Engine = "jsp" | "freemarker" | "velocity" | "vue" | "mfc";

export function engineOf(path: string): Engine | null {
  const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
  if ([".jsp", ".jspf", ".jspx", ".tag", ".tagx"].includes(ext)) return "jsp";
  if (ext === ".ftl" || ext === ".ftlh") return "freemarker";
  if (ext === ".vm" || ext === ".vt") return "velocity";
  if (ext === ".vue") return "vue";
  return null;
}

export interface IncludeRef {
  written: string;
  mechanism: string;
  line: number;
  /** A FreeMarker or Velocity name: relative to the template roots as well as to the including file. */
  templateName: boolean;
  /** Appended to `written` to make the template name (the suffix of a render tag). */
  suffix?: string;
}

export interface RequestRef {
  kind: "navigate" | "submit" | "ajax";
  mechanism: string;
  url: UrlPart[];
  line: number;
  httpMethod: string | null;
  form?: string;
  fields?: string[];
  /** Hidden inputs of a form: name -> value. */
  hidden?: Record<string, string>;
  /** A server-side forward: the target may be a template under WEB-INF. */
  forward?: boolean;
}

export interface CodeRef {
  /** The class as written (simple or qualified). */
  written: string;
  member: string | null;
  mechanism: "scriptlet" | "expression" | "declaration" | "use_bean";
  line: number;
}

export interface TemplateRead {
  title: string | null;
  forms: number;
  scriptlets: number;
  imports: string[];
  includes: IncludeRef[];
  requests: RequestRef[];
  code: CodeRef[];
  /** Custom element tags (with a dash, no colon): Vue components used by the template. */
  components: { tag: string; line: number }[];
  /** ES imports of .vue files (a Vue component's children). */
  vueImports: { written: string; line: number }[];
  /** <script src> elements: the script as written (a leading context-path expression dropped), query removed. */
  scripts: { written: string; line: number }[];
  problems: string[];
}

function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

function lineAt(starts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((starts[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** Spaces for every character but newlines: a blanked span keeps its lines. */
const blankOf = (s: string) => s.replace(/[^\r\n]/g, " ");
const newlinesOf = (s: string) => s.replace(/[^\n]/g, "");

interface JspBlock {
  kind: "scriptlet" | "expression" | "declaration";
  code: string;
  line: number;
}

interface Masked {
  text: string;
  blocks: JspBlock[];
  directives: { body: string; line: number }[];
  problems: string[];
}

/** Comments blanked; JSP directives collected and blanked; scriptlets and expressions replaced by placeholders. */
function mask(source: string, engine: Engine): Masked {
  let text = source;
  const problems: string[] = [];
  const blocks: JspBlock[] = [];
  const directives: { body: string; line: number }[] = [];
  text = text.replace(/<!--[\s\S]*?-->/g, blankOf);
  if (engine === "freemarker") text = text.replace(/<#--[\s\S]*?-->/g, blankOf);
  if (engine === "velocity") text = text.replace(/#\*[\s\S]*?\*#/g, blankOf).replace(/##[^\n]*/g, blankOf);
  if (engine === "jsp") {
    text = text.replace(/<%--[\s\S]*?--%>/g, blankOf);
    const starts = lineStartsOf(text);
    let out = "";
    let i = 0;
    for (;;) {
      const open = text.indexOf("<%", i);
      if (open < 0) {
        out += text.slice(i);
        break;
      }
      const close = text.indexOf("%>", open + 2);
      if (close < 0) {
        problems.push(`unclosed JSP block at line ${lineAt(starts, open)}`);
        out += text.slice(i);
        break;
      }
      out += text.slice(i, open);
      const raw = text.slice(open, close + 2);
      const line = lineAt(starts, open);
      const c = text[open + 2];
      if (c === "@") {
        directives.push({ body: raw.slice(3, -2), line });
        out += blankOf(raw);
      } else {
        const kind = c === "=" ? "expression" : c === "!" ? "declaration" : "scriptlet";
        blocks.push({ kind, code: raw.slice(kind === "scriptlet" ? 2 : 3, -2), line });
        out += `\uE000${blocks.length - 1}\uE000${newlinesOf(raw)}`;
      }
      i = close + 2;
    }
    text = out;
    // A JSTL or Spring URL tag inside an attribute is its value: href="<c:url value='/x.do'/>" reads "/x.do".
    text = text.replace(
      /<(?:c|spring):url\s+value\s*=\s*(["'])([^"']*)\1[^<>]*?\/>/g,
      (_m, _q: string, v: string) => v,
    );
  }
  return { text, blocks, directives, problems };
}

const ATTR = /([A-Za-z_:@][\w:.@-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(ATTR)) out[(m[1] as string).toLowerCase()] = (m[3] ?? m[4] ?? "") as string;
  return out;
}

/** A placeholder of a JSP expression back to its code, for titles and gap names. */
function restore(text: string, blocks: readonly JspBlock[]): string {
  return text.replace(/\uE000(\d+)\uE000/g, (_m, n: string) => `<%=${blocks[Number(n)]?.code ?? ""}%>`);
}

// ---------------------------------------------------------------------------------------------------------------
// JavaScript and Java URL expressions: "lit" + name + 'lit', `lit${x}`, f(x) + "lit"

/** Reads one JavaScript (or Java) expression from `from`, up to a "," ")" ";" or "}" at depth 0. */
export function readExpression(text: string, from: number, velocity: boolean): { parts: UrlPart[]; end: number } {
  const parts: UrlPart[] = [];
  let i = from;
  let depth = 0;
  let expr = "";
  const flushExpr = () => {
    if (expr.trim() !== "") parts.push({ expr: expr.trim() });
    expr = "";
  };
  while (i < text.length) {
    const c = text[i] as string;
    if (depth === 0 && (c === "," || c === ")" || c === ";" || c === "}" || c === "\n")) break;
    if (c === '"' || c === "'" || c === "`") {
      if (depth > 0) {
        const end = text.indexOf(c, i + 1);
        expr += text.slice(i, end < 0 ? text.length : end + 1);
        i = end < 0 ? text.length : end + 1;
        continue;
      }
      flushExpr();
      let k = i + 1;
      let value = "";
      while (k < text.length && text[k] !== c) {
        if (text[k] === "\\") {
          value += text[k + 1] ?? "";
          k += 2;
          continue;
        }
        value += text[k];
        k++;
      }
      // A template literal's ${...} and a server-side expression inside a string are run-time parts.
      parts.push(...splitExpressions(value, velocity));
      i = k + 1;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (depth === 0 && c === "+") {
      flushExpr();
      i++;
      continue;
    }
    expr += c;
    i++;
  }
  flushExpr();
  return { parts, end: i };
}

const JS_CALLS: { re: RegExp; kind: RequestRef["kind"]; mechanism: string; method: string | null }[] = [
  { re: /\$\.(get|getJSON)\s*\(\s*/g, kind: "ajax", mechanism: "jquery", method: "GET" },
  { re: /\$\.post\s*\(\s*/g, kind: "ajax", mechanism: "jquery", method: "POST" },
  { re: /\.load\s*\(\s*(?=["'`])/g, kind: "ajax", mechanism: "jquery", method: "GET" },
  { re: /\bfetch\s*\(\s*/g, kind: "ajax", mechanism: "fetch", method: null },
  { re: /\baxios\.(get|post|put|delete|patch)\s*\(\s*/g, kind: "ajax", mechanism: "axios", method: null },
  { re: /\.open\s*\(\s*["'](GET|POST|PUT|DELETE|PATCH)["']\s*,\s*/gi, kind: "ajax", mechanism: "xhr", method: null },
  {
    re: /\b(?:window\.|document\.)?location(?:\.href)?\s*=(?!=)\s*/g,
    kind: "navigate",
    mechanism: "location",
    method: "GET",
  },
  { re: /\blocation\.(?:assign|replace)\s*\(\s*/g, kind: "navigate", mechanism: "location", method: "GET" },
  { re: /\bwindow\.open\s*\(\s*/g, kind: "navigate", mechanism: "window_open", method: "GET" },
];

/** Ajax calls and script navigations in a piece of script (a <script> element, an event attribute, a .vue script). */
function scriptRequests(
  text: string,
  offset: number,
  starts: readonly number[],
  velocity: boolean,
  out: RequestRef[],
): void {
  for (const call of JS_CALLS) {
    for (const m of text.matchAll(call.re)) {
      const at = (m.index ?? 0) + m[0].length;
      const method = call.method ?? (m[1] ? (m[1] as string).toUpperCase() : null);
      const { parts } = readExpression(text, at, velocity);
      if (parts.length === 0) continue;
      out.push({
        kind: call.kind,
        mechanism: call.mechanism,
        url: parts,
        line: lineAt(starts, offset + (m.index ?? 0)),
        httpMethod: method,
      });
    }
  }
  // $.ajax({ url: "...", type|method: "POST" })
  for (const m of text.matchAll(/\$\.ajax\s*\(\s*\{/g)) {
    const body = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 600);
    const u = /\burl\s*:\s*/.exec(body);
    if (!u) continue;
    const { parts } = readExpression(body, u.index + u[0].length, velocity);
    const method = /\b(?:type|method)\s*:\s*["'](\w+)["']/.exec(body)?.[1]?.toUpperCase() ?? "GET";
    out.push({
      kind: "ajax",
      mechanism: "jquery",
      url: parts,
      line: lineAt(starts, offset + (m.index ?? 0)),
      httpMethod: method,
    });
  }
}

/** Ajax calls and navigations written in a piece of JavaScript (a .js file with its comments blanked). */
export function readScriptRequests(text: string): RequestRef[] {
  const out: RequestRef[] = [];
  scriptRequests(text, 0, lineStartsOf(text), false, out);
  return out.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------------------------------------------------------
// Java of the scriptlets

/** Java string literals blanked (quotes kept), so that names inside strings are not read as code. */
function blankStrings(code: string): string {
  return code.replace(/"(?:[^"\\\n]|\\.)*"/g, (s) => `"${" ".repeat(s.length - 2)}"`);
}

const DECLARATION = /\b((?:[a-z_]\w*\.)*[A-Z]\w*)\s*(?:<[^;(){}]*?>)?\s*(?:\[\s*\])*\s+([a-z_]\w*)\s*(?=[=;:,)])/g;
const NEW = /\bnew\s+((?:[a-z_]\w*\.)*[A-Z]\w*)\s*[(<[]/g;
const STATIC_CALL = /(?<![\w.])((?:[a-z_]\w*\.)*[A-Z]\w*)\s*\.\s*([a-z_]\w*)\s*\(/g;
const INSTANCE_CALL = /(?<![\w.])([a-z_]\w*)\s*\.\s*([A-Za-z_]\w*)\s*\(/g;
const QUALIFIED = /(?<![\w.])([a-z_]\w*(?:\.[a-z_]\w*)*\.[A-Z]\w*)/g;
const KEYWORDS = new Set(["return", "new", "instanceof", "else", "case", "throw"]);

/**
 * Classes named by the Java of the scriptlets, in order: declarations (their type), new, static and qualified calls,
 * calls on a variable whose type is known, qualified names anywhere (a cast, a generic argument). `types` carries the
 * variables declared so far in the page, across its blocks.
 */
export function javaUses(
  code: string,
  line: number,
  mechanism: CodeRef["mechanism"],
  types: Map<string, string>,
): CodeRef[] {
  const src = blankStrings(code);
  const lineOf = (offset: number) => line + (src.slice(0, offset).match(/\n/g)?.length ?? 0);
  const found = new Map<number, CodeRef>();
  const add = (offset: number, written: string, member: string | null) => {
    if (!found.has(offset)) found.set(offset, { written, member, mechanism, line: lineOf(offset) });
  };
  for (const m of src.matchAll(DECLARATION)) {
    const before = src.slice(0, m.index).trimEnd();
    if (KEYWORDS.has(/(\w+)$/.exec(before)?.[1] ?? "")) continue;
    types.set(m[2] as string, m[1] as string);
    add(m.index ?? 0, m[1] as string, null);
  }
  for (const m of src.matchAll(NEW)) add((m.index ?? 0) + 4, m[1] as string, null);
  for (const m of src.matchAll(STATIC_CALL)) add(m.index ?? 0, m[1] as string, m[2] as string);
  for (const m of src.matchAll(INSTANCE_CALL)) {
    const type = types.get(m[1] as string);
    if (type) add(m.index ?? 0, type, m[2] as string);
  }
  for (const m of src.matchAll(QUALIFIED)) add(m.index ?? 0, m[1] as string, null);
  return [...found.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
}

// ---------------------------------------------------------------------------------------------------------------
// The reader

const INCLUDE_TAG_ATTRS = ["template", "page", "file", "src", "path"];
const TEMPLATE_NAME = /\.(ftl|ftlh|vm|vt)$/i;

/** The prefixes a page declares for each tag library URI: <%@ taglib prefix uri %> and xmlns:prefix="uri". */
function taglibPrefixes(directives: readonly { body: string }[], text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (uri: string, prefix: string) => out.set(uri, [...(out.get(uri) ?? []), prefix.toLowerCase()]);
  for (const d of directives) {
    const a = attributes(d.body);
    if (d.body.trim().split(/\s+/)[0] === "taglib" && a.uri && a.prefix) add(a.uri.trim(), a.prefix);
  }
  for (const x of text.matchAll(/\bxmlns:([A-Za-z_][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    add(((x[2] ?? x[3]) as string).trim(), x[1] as string);
  return out;
}

function renderTagOf(
  tags: readonly RenderTag[],
  name: string,
  a: Record<string, string>,
  prefixes: ReadonlyMap<string, readonly string[]>,
): RenderTag | undefined {
  return tags.find(
    (t) =>
      (a[t.attribute.toLowerCase()] ?? "") !== "" &&
      (t.uri !== undefined
        ? (prefixes.get(t.uri) ?? []).some((p) => name === `${p}:${t.tag}`.toLowerCase())
        : name === `${t.prefix}:${t.tag}`.toLowerCase()),
  );
}

/**
 * The template the loader tries when a name is missing: <dir>/<first segment before "_">_<suffix without its leading
 * underscore>.<ext>, so that "_default" turns order/list_detail.vt into order/list_default.vt. Null when the name has
 * no extension.
 */
export function fallbackName(name: string, suffix: string): string | null {
  const slash = name.lastIndexOf("/");
  const dot = name.lastIndexOf(".");
  if (suffix === "" || dot <= slash + 1) return null;
  const base = name.slice(slash + 1, dot);
  const first = base.split("_")[0] as string;
  return `${name.slice(0, slash + 1)}${first}_${suffix.replace(/^_+/, "")}${name.slice(dot)}`;
}

/** The URL of a <script src>, a leading context-path expression dropped, query and anchor removed; null if not local. */
function scriptSource(value: string, velocity: boolean): string | null {
  const parts = splitExpressions(value, velocity);
  while (parts[0] && "expr" in parts[0]) parts.shift();
  const first = parts[0];
  if (!first || !("lit" in first) || parts.some((p) => "expr" in p)) return null;
  const text = writtenOf(parts)
    .replace(/[?#].*$/, "")
    .trim();
  return text === "" || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(text) ? null : text;
}

export function readTemplate(source: string, engine: Engine, renderTags: readonly RenderTag[] = []): TemplateRead {
  const m = mask(source, engine);
  const text = m.text;
  const starts = lineStartsOf(text);
  const velocity = engine === "velocity";
  const line = (offset: number) => lineAt(starts, offset);
  const read: TemplateRead = {
    title: null,
    forms: 0,
    scriptlets: m.blocks.length,
    imports: [],
    includes: [],
    requests: [],
    code: [],
    components: [],
    vueImports: [],
    scripts: [],
    problems: m.problems,
  };
  const prefixes = renderTags.some((t) => t.uri !== undefined)
    ? taglibPrefixes(m.directives, text)
    : new Map<string, string[]>();

  // JSP directives: page imports, static includes.
  for (const d of m.directives) {
    const a = attributes(d.body);
    const kind = d.body.trim().split(/\s+/)[0];
    if (kind === "page" && a.import)
      read.imports.push(
        ...a.import
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s !== ""),
      );
    if (kind === "include" && a.file)
      read.includes.push({ written: a.file, mechanism: "jsp_directive", line: d.line, templateName: false });
  }

  // FreeMarker and Velocity includes.
  if (engine === "freemarker") {
    for (const x of text.matchAll(/<#(include|import)\s+["']([^"']+)["']/g))
      read.includes.push({
        written: x[2] as string,
        mechanism: x[1] === "include" ? "freemarker_include" : "freemarker_import",
        line: line(x.index ?? 0),
        templateName: true,
      });
  }
  if (velocity) {
    for (const x of text.matchAll(/#(parse|include)\s*\(\s*["']([^"']+)["']\s*\)/g))
      read.includes.push({
        written: x[2] as string,
        mechanism: x[1] === "parse" ? "velocity_parse" : "velocity_include",
        line: line(x.index ?? 0),
        templateName: true,
      });
  }

  // Title.
  const title = /<title>([^<]*)<\/title>/i.exec(text)?.[1] ?? /<h1[^>]*>([^<]*)<\/h1>/i.exec(text)?.[1] ?? null;
  if (title !== null && title.trim() !== "" && !/[\uE000$#]\{?/.test(title)) read.title = title.trim();

  // Forms, with their inputs.
  for (const f of text.matchAll(/<form\b([^<>]*)>([\s\S]*?)<\/form\s*>/gi)) {
    read.forms++;
    const a = attributes(f[1] as string);
    const fields = new Set<string>();
    const hidden: Record<string, string> = {};
    for (const i of (f[2] as string).matchAll(/<(input|select|textarea|button)\b([^<>]*)>/gi)) {
      const ia = attributes(i[2] as string);
      if (!ia.name || /[\uE000$]/.test(ia.name)) continue;
      fields.add(ia.name);
      if ((ia.type ?? "").toLowerCase() === "hidden" && ia.value !== undefined && !/[\uE000$#]/.test(ia.value))
        hidden[ia.name] = ia.value;
    }
    read.requests.push({
      kind: "submit",
      mechanism: "form",
      url: splitExpressions(a.action ?? "", velocity),
      line: line(f.index ?? 0),
      httpMethod: (a.method ?? "GET").toUpperCase(),
      form: a.name ?? a.id ?? "",
      fields: [...fields].sort(),
      hidden,
    });
  }

  // Tags: links, JSP actions, tags that name a template, custom elements (Vue components).
  for (const t of text.matchAll(/<([A-Za-z][\w:.-]*)(\s[^<>]*?)?\s*(\/?)>/g)) {
    const name = (t[1] as string).toLowerCase();
    const a = attributes(t[2] ?? "");
    const at = line(t.index ?? 0);
    if (name === "script" && a.src) {
      const src = scriptSource(a.src, velocity);
      if (src !== null) read.scripts.push({ written: src, line: at });
    } else if ((name === "a" || name === "area") && a.href !== undefined) {
      read.requests.push({
        kind: "navigate",
        mechanism: "href",
        url: splitExpressions(a.href, velocity),
        line: at,
        httpMethod: "GET",
      });
    } else if (name === "jsp:include" && a.page) {
      read.includes.push({ written: a.page, mechanism: "jsp_include", line: at, templateName: false });
    } else if (name === "c:import" && a.url) {
      read.includes.push({ written: a.url, mechanism: "jsp_include", line: at, templateName: false });
    } else if (name === "jsp:forward" && a.page) {
      read.requests.push({
        kind: "navigate",
        mechanism: "forward",
        url: splitExpressions(a.page, velocity),
        line: at,
        httpMethod: "GET",
        forward: true,
      });
    } else if (name === "c:redirect" && a.url) {
      read.requests.push({
        kind: "navigate",
        mechanism: "redirect",
        url: splitExpressions(a.url, velocity),
        line: at,
        httpMethod: "GET",
      });
    } else if (name === "jsp:usebean" && (a.class || a.type)) {
      read.code.push({ written: (a.class || a.type) as string, member: null, mechanism: "use_bean", line: at });
    } else if (renderTagOf(renderTags, name, a, prefixes)) {
      // A configured custom tag renders the template its attribute names, with the tag's suffix.
      const rt = renderTagOf(renderTags, name, a, prefixes) as RenderTag;
      read.includes.push({
        written: a[rt.attribute.toLowerCase()] as string,
        mechanism: "render_tag",
        line: at,
        templateName: true,
        suffix: rt.suffix,
      });
    } else if (name.includes(":")) {
      // A tag of a tag library that names a FreeMarker or Velocity template includes it.
      for (const attr of INCLUDE_TAG_ATTRS) {
        const v = a[attr];
        if (v && TEMPLATE_NAME.test(v)) {
          read.includes.push({ written: v, mechanism: "jsp_tag", line: at, templateName: true });
          break;
        }
      }
    } else if (name.includes("-") && engine !== "vue") {
      read.components.push({ tag: name, line: at });
    } else if (
      name.includes("-") &&
      engine === "vue" &&
      !/^(router-link|router-view|transition|keep-alive)$/.test(name)
    ) {
      read.components.push({ tag: name, line: at });
    }
    // Event attributes hold script.
    for (const [k, v] of Object.entries(a)) {
      if (k.startsWith("on") || k.startsWith("@") || k.startsWith("v-on:"))
        scriptRequests(v, t.index ?? 0, starts, velocity, read.requests);
    }
  }

  // Script: <script> elements of a page, the <script> of a Vue component.
  for (const s of text.matchAll(/<script\b[^<>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const body = s[1] as string;
    const offset = (s.index ?? 0) + (s[0] as string).indexOf(body);
    scriptRequests(body, offset, starts, velocity, read.requests);
    if (engine === "vue") {
      for (const x of body.matchAll(/\bimport\s+\w+\s+from\s+["']([^"']+\.vue)["']/g))
        read.vueImports.push({ written: x[1] as string, line: line(offset + (x.index ?? 0)) });
    }
  }

  // Java of the scriptlets, expressions and declarations; redirects written in them.
  const types = new Map<string, string>();
  for (const t of text.matchAll(/<jsp:useBean\b([^<>]*)>/gi)) {
    const a = attributes(t[1] as string);
    if (a.id && (a.class || a.type)) types.set(a.id, (a.class || a.type) as string);
  }
  for (const b of m.blocks) {
    read.code.push(...javaUses(b.code, b.line, b.kind, types));
    for (const r of b.code.matchAll(/\bsendRedirect\s*\(\s*/g)) {
      const { parts } = readExpression(b.code, (r.index ?? 0) + r[0].length, false);
      const l = b.line + (b.code.slice(0, r.index).match(/\n/g)?.length ?? 0);
      read.requests.push({ kind: "navigate", mechanism: "redirect", url: parts, line: l, httpMethod: "GET" });
    }
  }
  read.requests.sort((a, b) => a.line - b.line);
  read.includes.sort((a, b) => a.line - b.line);
  read.code.sort((a, b) => a.line - b.line);
  // Placeholders never leak into what is reported.
  for (const r of read.requests) for (const p of r.url) if ("expr" in p) p.expr = restore(p.expr, m.blocks);
  return read;
}

/** kebab-case of a component file stem: OrderStatus -> order-status. */
export function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/_/g, "-")
    .toLowerCase();
}
