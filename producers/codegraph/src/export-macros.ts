// Export macros (docs/NATIVE-CPP-BRIEF.md): CodeGraph 1.6.2 loses "class XYZ_EXPORT CItem : public CBase {", and with
// it the class, its inheritance and its fields. The index command blanks the macro in the C++ files of the work copy,
// byte for byte, so every line and column stays where it is in the client's file. It also loses a class whose head holds
// a preprocessor condition ("class CItem", "#ifndef LIGHT", ": public CBase", "#endif", "{"): the directives are blanked
// the same way, and the bases stay.
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { SHADOW_SUFFIX, utf8Hash } from "./proc-bridge.ts";

/** Bumped whenever the blanked text of a given source changes. */
export const EXPORT_MACROS_VERSION = "2";

/**
 * Default EXPORT_MACRO_PATTERN, matched against a whole identifier: capitals, digits and "_" with a letter, or any
 * name ending in EXPORT or Export (export macros are often written in mixed case).
 */
export const DEFAULT_MACRO_PATTERN = "[A-Z0-9_]*[A-Z][A-Z0-9_]*|\\w*(?:EXPORT|Export)";

const CPP_FILE = /\.(h|hh|hpp|hxx|h\+\+|cpp|cc|cxx|c\+\+|inl|ipp|tpp)$/i;
const KEYWORD = /\b(?:class|struct)\b/g;
/** Words that may follow a class name: never the name itself, so "class CONFIG final {" keeps CONFIG. */
const CLASS_SUFFIX = new Set(["final", "sealed"]);
const ATTRIBUTES = new Set(["__declspec", "__attribute__"]);

/** The text with comments and string and character literals blanked (line breaks kept), so they are never matched. */
function mask(s: string): string {
  const token =
    /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\bR"([^\s()\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\n])*"?|(?<![0-9][0-9a-fA-F]*)'(?:\\[\s\S]|[^'\\\n])*'?/g;
  return s.replace(token, (m) => m.replace(/[^\r\n]/g, " "));
}

/** Index of the next character that is neither blank nor a line continuation. */
function skip(s: string, i: number): number {
  const blank = /(?:\s|\\\r?\n)*/y;
  blank.lastIndex = i;
  blank.exec(s);
  return blank.lastIndex || i;
}

function identifierAt(s: string, i: number): string {
  const word = /[A-Za-z_][A-Za-z0-9_]*/y;
  word.lastIndex = i;
  return word.exec(s)?.[0] ?? "";
}

/** Index after the bracket matching the one at i, or -1. */
function closing(s: string, i: number, open: string, close: string): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s.charAt(j);
    if (c === open) depth++;
    else if (c === close && --depth === 0) return j + 1;
    else if (c === ";" || c === "{") return -1;
  }
  return -1;
}

/** True when what follows a class name opens a definition: a base clause or a body. */
function opensDefinition(s: string, from: number): boolean {
  let i = skip(s, from);
  if (s.charAt(i) === "<") {
    const end = closing(s, i, "<", ">");
    if (end === -1) return false;
    i = skip(s, end);
  }
  while (CLASS_SUFFIX.has(identifierAt(s, i))) i = skip(s, i + identifierAt(s, i).length);
  if (s.charAt(i) === "{") {
    // "struct STAT st{0};" declares a variable.
    return !/[0-9"'&.{-]/.test(s.charAt(skip(s, i + 1)));
  }
  if (s.charAt(i) !== ":" || s.charAt(i + 1) === ":") return false;
  // A base clause reaches "{"; a bit field ("struct TAG flags : 3;") reaches ";".
  const next = /[{;]/g;
  next.lastIndex = i + 1;
  return next.exec(s)?.[0] === "{";
}

/** The [start, end) spans to blank in the declaration whose class or struct keyword ends at from. */
function decorations(s: string, from: number, macro: RegExp): [number, number][] {
  const spans: [number, number][] = [];
  let i = skip(s, from);
  for (;;) {
    const word = identifierAt(s, i);
    if (word === "") return [];
    let end = i + word.length;
    const paren = skip(s, end);
    if (s.charAt(paren) === "(") {
      end = closing(s, paren, "(", ")");
      if (end === -1) return [];
    }
    const next = skip(s, end);
    const following = identifierAt(s, next);
    const decorates = following !== "" && !CLASS_SUFFIX.has(following) && (ATTRIBUTES.has(word) || macro.test(word));
    if (!decorates) break;
    spans.push([i, end]);
    i = next;
  }
  // i is the name, possibly qualified ("Outer::Inner").
  const name = /[A-Za-z_][A-Za-z0-9_]*(?:\s*::\s*[A-Za-z_][A-Za-z0-9_]*)*/y;
  name.lastIndex = i;
  return spans.length > 0 && name.exec(s) !== null && opensDefinition(s, name.lastIndex) ? spans : [];
}

/**
 * The [start, end) spans of the conditions (#if to #endif) between the class or struct keyword that ends at from and
 * the "{" of its body. None with an #else: there would be two heads, and the text is left as it is.
 */
function conditions(s: string, from: number): [number, number][] {
  const spans: [number, number][] = [];
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s.charAt(i);
    if (c === "{") return depth === 0 ? spans : [];
    if (";()}".includes(c)) return [];
    if (c !== "#") continue;
    const directive = /#[ \t]*(\w+)[^\r\n]*/y;
    directive.lastIndex = i;
    const m = directive.exec(s);
    if (m === null || !/^(if|ifdef|ifndef|endif)$/.test(m[1] as string)) return [];
    depth += m[1] === "endif" ? -1 : 1;
    spans.push([i, i + m[0].length]);
    i += m[0].length - 1;
  }
  return [];
}

export interface BlankResult {
  /** Same length and same line breaks as the input. */
  text: string;
  /** Declarations with something blanked. */
  declarations: number;
}

/**
 * Blanks, in one C++ source decoded as latin1 (one character per byte), what stands between class or struct and the
 * name of a definition: identifiers matching macro (with their arguments, if any), __declspec(...) and
 * __attribute__((...)); and the conditions of its head. Forward declarations, variable declarations, comments and strings are left as they are.
 */
export function blankExportMacros(source: string, macro: RegExp): BlankResult {
  if (!/\b(?:class|struct)\b/.test(source)) return { text: source, declarations: 0 };
  let masked = mask(source);
  const out = source.split("");
  let declarations = 0;
  for (const m of masked.matchAll(KEYWORD)) {
    const from = m.index + m[0].length;
    const inHead = conditions(masked, from);
    for (const [start, end] of inHead) masked = masked.slice(0, start) + " ".repeat(end - start) + masked.slice(end);
    const spans = [...inHead, ...decorations(masked, from, macro)];
    if (spans.length === 0) continue;
    declarations++;
    for (const [start, end] of spans) {
      for (let i = start; i < end; i++) if (out[i] !== "\n" && out[i] !== "\r") out[i] = " ";
    }
  }
  return { text: declarations === 0 ? source : out.join(""), declarations };
}

export function macroRegExp(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern})$`);
}

/** WORKDIR/<app>.export-macros.json: the files of the copy that differ from the codebase by blanked macros. */
export interface ExportMacrosManifest {
  version: string;
  pattern: string;
  /** content_hash is CodeGraph's: sha256 of the blanked file decoded as UTF-8. */
  files: Record<string, { content_hash: string; declarations: number }>;
}

export interface ExportMacrosRun {
  files: number;
  declarations: number;
  /** Files of the copy rewritten: changes CodeGraph must see. */
  changes: number;
}

function cppFiles(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    if (e.name === ".codegraph" || e.name === ".git" || e.name.endsWith(SHADOW_SUFFIX)) continue;
    const next = rel === "" ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory()) out.push(...cppFiles(root, next));
    else if (e.isFile() && CPP_FILE.test(e.name)) out.push(next);
  }
  return out;
}

/** Replaces the content of a copied file, keeping its mode and taking the original's mtime: rsync leaves it alone. */
function rewrite(target: string, bytes: Buffer, original: string): void {
  const mode = statSync(target).mode & 0o7777;
  if ((mode & 0o200) === 0) chmodSync(target, mode | 0o200);
  writeFileSync(target, bytes);
  if ((mode & 0o200) === 0) chmodSync(target, mode);
  const { atimeMs, mtimeMs } = statSync(original);
  utimesSync(target, atimeMs / 1000, mtimeMs / 1000);
}

/**
 * Brings every C++ file of the copy at dir to the blanked text of its original in codebase, or back to the original
 * when macro is null (EXPORT_MACROS=0). Only the originals are transformed, so a second run changes nothing and a new
 * pattern needs no memory of the previous one. The codebase is only read. Writes the manifest, or removes it.
 */
export function applyExportMacros(
  codebase: string,
  dir: string,
  manifestPath: string,
  macro: { pattern: string } | null,
): ExportMacrosRun {
  const regexp = macro === null ? null : macroRegExp(macro.pattern);
  const manifest: ExportMacrosManifest = { version: EXPORT_MACROS_VERSION, pattern: macro?.pattern ?? "", files: {} };
  let declarations = 0;
  let changes = 0;
  for (const file of cppFiles(dir)) {
    const original = join(codebase, file);
    if (!existsSync(original)) continue;
    const source = readFileSync(original);
    let bytes = source;
    if (regexp !== null) {
      const blanked = blankExportMacros(source.toString("latin1"), regexp);
      if (blanked.declarations > 0) {
        bytes = Buffer.from(blanked.text, "latin1");
        manifest.files[file] = { content_hash: utf8Hash(bytes), declarations: blanked.declarations };
        declarations += blanked.declarations;
      }
    }
    const target = join(dir, file);
    if (!readFileSync(target).equals(bytes)) {
      rewrite(target, bytes, original);
      changes++;
    }
  }
  if (macro === null) rmSync(manifestPath, { force: true });
  else {
    const tmp = `${manifestPath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(manifest)}\n`);
    renameSync(tmp, manifestPath);
  }
  return { files: Object.keys(manifest.files).length, declarations, changes };
}

/** The manifest of the last run, or null when there is none or it cannot be read. */
export function readExportMacrosManifest(manifestPath: string): ExportMacrosManifest | null {
  try {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<ExportMacrosManifest>;
    if (typeof raw.version !== "string" || typeof raw.files !== "object" || raw.files === null) return null;
    return raw as ExportMacrosManifest;
  } catch {
    return null;
  }
}
