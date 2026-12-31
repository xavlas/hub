// The URLs a JavaScript file of the application writes (a .js file under a webapp root, outside the library
// directories): the calls that name a URL ($.get, fetch, location = ...) and any other string literal that is an
// application path or a prefix of one ("/order.do?task=list", "/mvc/orders/" + id, `${ctx}/x.do`). A script has no
// page of its own: the scanner attaches what is read here to every page that includes the script by <script src>.
// A reader, not an interpreter: a URL assembled from several variables is counted, never guessed.
import { type RequestRef, readExpression, readScriptRequests } from "./templates.ts";
import { type UrlPart, writtenOf } from "./urls.ts";

interface Literal {
  /** Offset of the opening quote. */
  start: number;
}

/** Comments and regular expression literals blanked (newlines kept); the offsets of the string literals. */
export function lex(source: string): { text: string; literals: Literal[] } {
  const out = source.split("");
  const literals: Literal[] = [];
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n" && out[k] !== "\r") out[k] = " ";
  };
  let i = 0;
  let previous = "";
  while (i < source.length) {
    const c = source[i] as string;
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      literals.push({ start: i });
      let k = i + 1;
      let depth = 0;
      while (k < source.length) {
        const d = source[k] as string;
        if (d === "\\") {
          k += 2;
          continue;
        }
        if (c === "`" && d === "$" && source[k + 1] === "{") {
          depth++;
          k += 2;
          continue;
        }
        if (c === "`" && depth > 0 && d === "}") depth--;
        else if (d === c && depth === 0) break;
        else if (d === "\n" && c !== "`") break;
        k++;
      }
      i = k + 1;
      previous = c;
      continue;
    }
    if (c === "/" && (previous === "" || /[(,=:[!&|?{};+]/.test(previous))) {
      // A regular expression literal, on one line: blanked so that its quotes and slashes are not read.
      let k = i + 1;
      let inClass = false;
      while (k < source.length && source[k] !== "\n") {
        const d = source[k] as string;
        if (d === "\\") k++;
        else if (d === "[") inClass = true;
        else if (d === "]") inClass = false;
        else if (d === "/" && !inClass) break;
        k++;
      }
      if (source[k] === "/") {
        blank(i, k + 1);
        i = k + 1;
        previous = ")";
        continue;
      }
    }
    if (!/\s/.test(c)) previous = c;
    i++;
  }
  return { text: out.join(""), literals };
}

const CONTEXT_EXPR = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\(\))?$/;

/**
 * A script writes the context path as a variable (`ctx + "/x.do"`, `${baseUrl}/x.do`): a leading expression that
 * is a plain name, followed by text that starts with "/", is the context path and is dropped.
 */
export function withoutContext(parts: readonly UrlPart[]): UrlPart[] {
  const [first, second] = parts;
  if (first && "expr" in first && CONTEXT_EXPR.test(first.expr.trim()) && second && "lit" in second) {
    if (second.lit.startsWith("/") && !second.lit.startsWith("//")) return parts.slice(1);
  }
  return [...parts];
}

const CONTEXT_BEFORE = /(?:^|[=(,:;{[?&|!]\s*|\breturn\s+)[A-Za-z_$][\w$.]*(?:\(\))?\s*\+$/;

const ASSET = /\.(css|js|map|png|jpe?g|gif|svg|ico|bmp|webp|woff2?|ttf|eot|otf)$/i;
const APP_PATH = /^\/[A-Za-z0-9_][A-Za-z0-9_\-./%{}~]*(?:[?#]\S*)?$/;

/** Whether the beginning of a URL looks like an application path; the end of a whole literal is not an asset. */
function looksLikeApplicationPath(parts: readonly UrlPart[]): boolean {
  const first = parts[0];
  if (!first || !("lit" in first) || !APP_PATH.test(first.lit) || !/[A-Za-z]/.test(first.lit)) return false;
  if (parts.length === 1) return !ASSET.test(first.lit.replace(/[?#].*$/, ""));
  return true;
}

export interface JavaScriptRead {
  /** The URLs, in line order. `literal`: no call names it, the string alone looks like an application path. */
  requests: (RequestRef & { literal: boolean })[];
}

export function readJavaScript(source: string): JavaScriptRead {
  const { text, literals } = lex(source);
  const requests: (RequestRef & { literal: boolean })[] = [];
  for (const r of readScriptRequests(text)) {
    const url = withoutContext(r.url);
    if (url.length > 0) requests.push({ ...r, url, literal: false });
  }
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineOf = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const called = requests.map((r) => ({ line: r.line, written: writtenOf(r.url) }));
  for (const lit of literals) {
    // A literal that continues a concatenation ("/a/" + b + "/c.do") is read with the first one; a name before the
    // "+" (ctx + "/c.do") is the context path.
    const before = text.slice(Math.max(0, lit.start - 120), lit.start).trimEnd();
    if (before.endsWith("+") && !CONTEXT_BEFORE.test(before)) continue;
    const { parts } = readExpression(text, lit.start, false);
    const url = withoutContext(parts);
    if (!looksLikeApplicationPath(url)) continue;
    const line = lineOf(lit.start);
    const written = writtenOf(url);
    // The same URL as a call a few lines above is that call's argument.
    if (called.some((c) => c.written === written && Math.abs(c.line - line) <= 3)) continue;
    if (requests.some((r) => r.literal && r.line === line && writtenOf(r.url) === written)) continue;
    requests.push({ kind: "ajax", mechanism: "js_literal", url, line, httpMethod: null, literal: true });
  }
  return { requests: requests.sort((a, b) => a.line - b.line) };
}

/** Whether a .js file (path relative to its webapp root, and from the repository root) is in a library directory. */
export function inLibraryDir(relativeToRoot: string, fromRepository: string, dirs: readonly string[]): boolean {
  const folders = relativeToRoot.split("/").slice(0, -1);
  return dirs.some((d) =>
    d.includes("/") ? relativeToRoot.startsWith(`${d}/`) || fromRepository.startsWith(`${d}/`) : folders.includes(d),
  );
}
