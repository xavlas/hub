// Pilot headers that name the schema: Tab/Tab/CONST_<table>.h declares the maximum length (LGMAX_<COLUMN>) and
// decimal precision (DCMAX_<COLUMN>) of each column of one table; DB<Table>.h declares TABLE_<T> "<TABLE>", the key
// columns CLE_<T>, and the NTUPLE_<TABLE> enum whose members are the columns of a row, in select order.
import { basename } from "node:path";
import { lineAt, readSource } from "./source.ts";

export interface HeaderConstant {
  name: string;
  value: string;
  role: "max_length" | "relation_name" | "key_columns" | "other";
  line: number;
  /** Column named by the constant (LGMAX_/DCMAX_), or the columns of a key list. */
  columns: string[];
}

export interface ConstHeader {
  /** Relation names the header gives, best first: its "Table X" comment, then its file name. */
  relations: string[];
  constants: HeaderConstant[];
  /** #define lines that name no column (counted, not linked). */
  ignored: number;
}

const TABLE_COMMENT = /^\s*\/\/\s*(?:Table|Vue)\s+([A-Za-z][A-Za-z0-9_$#]*)\b/im;
const DEFINE = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_][A-Za-z0-9_]*)(?:[ \t]+([^\r\n]*?))?[ \t]*$/gm;

export function isConstHeader(path: string): boolean {
  return /^CONST_.+\.h$/i.test(basename(path));
}

export function readConstHeader(path: string, text: string): ConstHeader {
  const relations: string[] = [];
  const comment = TABLE_COMMENT.exec(text)?.[1];
  if (comment) relations.push(comment.toUpperCase());
  const fromName = /^CONST_(.+)\.h$/i.exec(basename(path))?.[1]?.toUpperCase();
  if (fromName && !relations.includes(fromName)) relations.push(fromName);
  const src = readSource(text, "c");
  const constants: HeaderConstant[] = [];
  let ignored = 0;
  DEFINE.lastIndex = 0;
  for (let m = DEFINE.exec(src.code); m !== null; m = DEFINE.exec(src.code)) {
    const name = m[1] as string;
    const value = (m[2] ?? "").trim();
    const col = /^(LGMAX|DCMAX)_([A-Za-z][A-Za-z0-9_]*)$/.exec(name);
    if (!col) {
      if (!name.startsWith("_")) ignored++;
      continue;
    }
    constants.push({
      name,
      value,
      role: col[1] === "LGMAX" ? "max_length" : "other",
      line: lineAt(src, m.index + (m[0].length - m[0].trimStart().length)),
      columns: [(col[2] as string).toUpperCase()],
    });
  }
  return { relations, constants, ignored };
}

export interface NtupleEnum {
  name: string;
  relation: string;
  line: number;
  members: { name: string; line: number }[];
}

export interface DbHeader {
  relation: HeaderConstant | null;
  keys: HeaderConstant[];
  enums: NtupleEnum[];
}

export function isDbHeader(path: string, text: string): boolean {
  return /\.h$/i.test(path) && (/#\s*define\s+TABLE_\w+\s+"/.test(text) || /\benum\s+(class\s+)?NTUPLE_\w+/.test(text));
}

const TABLE_DEFINE = /^[ \t]*#[ \t]*define[ \t]+(TABLE_[A-Za-z0-9_]+)[ \t]+"([^"]*)"/m;
const KEY_DECL = /\b(CLE_[A-Za-z0-9_]+)\b\s*(?:=\s*)?(?:R"\(([^)]*)\)"|"([^"]*)")/g;
const NTUPLE = /\benum\s+(?:class\s+)?(NTUPLE_([A-Za-z0-9_]+))\s*(?::\s*\w+\s*)?\{([^}]*)\}/g;

export function readDbHeader(text: string): DbHeader {
  const src = readSource(text, "cpp");
  const code = src.code;
  let relation: HeaderConstant | null = null;
  const t = TABLE_DEFINE.exec(code);
  if (t) {
    relation = {
      name: t[1] as string,
      value: t[2] as string,
      role: "relation_name",
      line: lineAt(src, t.index + (t[0].length - t[0].trimStart().length)),
      columns: [],
    };
  }
  const keys: HeaderConstant[] = [];
  KEY_DECL.lastIndex = 0;
  for (let m = KEY_DECL.exec(code); m !== null; m = KEY_DECL.exec(code)) {
    const value = (m[2] ?? m[3] ?? "").trim();
    const columns = value
      .split(",")
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z][A-Z0-9_$#]*$/.test(c));
    if (columns.length === 0) continue;
    keys.push({ name: m[1] as string, value, role: "key_columns", line: lineAt(src, m.index), columns });
  }
  const enums: NtupleEnum[] = [];
  NTUPLE.lastIndex = 0;
  for (let m = NTUPLE.exec(code); m !== null; m = NTUPLE.exec(code)) {
    const bodyStart = m.index + m[0].indexOf("{") + 1;
    const members: NtupleEnum["members"] = [];
    const memberRe = /([A-Za-z_][A-Za-z0-9_]*)\s*(?:=\s*[^,}]+)?(?:,|$)/g;
    const body = m[3] as string;
    for (let mm = memberRe.exec(body); mm !== null; mm = memberRe.exec(body)) {
      if (mm[0].trim() === "") break;
      members.push({ name: mm[1] as string, line: lineAt(src, bodyStart + mm.index) });
    }
    enums.push({ name: m[1] as string, relation: (m[2] as string).toUpperCase(), line: lineAt(src, m.index), members });
  }
  return { relation, keys, enums };
}

export interface HostStructHeader {
  /** Relation names the header gives, best first: its "Table X" comment, then its file name. */
  relations: string[];
  /** Row and key structures of that relation: SI_<x>, SAI_<x> (arrays) and SC_<x> (key), as declared. */
  structs: { name: string; line: number }[];
}

export function isHostStructHeader(path: string): boolean {
  return /^S(I|AI)_.+\.h$/i.test(basename(path));
}

/** Tab/Tab/SI_<table>.h and SAI_<table>.h: the host structures of one table (typedef struct {...} SI_<table>;). */
export function readHostStructHeader(path: string, text: string): HostStructHeader {
  const relations: string[] = [];
  const comment = /^\s*(?:\/\*|\/\/)\s*(?:Table|Vue)\s+([A-Za-z][A-Za-z0-9_$#]*)\b/im.exec(text)?.[1];
  if (comment) relations.push(comment.toUpperCase());
  const suffix = /^S(?:I|AI)_(.+)\.h$/i.exec(basename(path))?.[1] ?? "";
  if (suffix && !relations.includes(suffix.toUpperCase())) relations.push(suffix.toUpperCase());
  const src = readSource(text, "c");
  const wanted = new Set(["SI_", "SAI_", "SC_"].map((p) => `${p}${suffix}`.toUpperCase()));
  const structs: HostStructHeader["structs"] = [];
  const re = /\}\s*([A-Za-z_][A-Za-z0-9_]*)\s*;|\bstruct\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g;
  for (let m = re.exec(src.code); m !== null; m = re.exec(src.code)) {
    const name = (m[1] ?? m[2]) as string;
    if (wanted.has(name.toUpperCase()) && !structs.some((x) => x.name === name)) {
      structs.push({ name, line: lineAt(src, m.index) });
    }
  }
  return { relations, structs };
}

const PROTOTYPE =
  /(?:^|[;{}])[ \t]*(?:extern[ \t]+)?((?:(?:const|unsigned|signed|struct|static|inline)[ \t]+)*[A-Za-z_][\w:]*)(?:[ \t]*<[^;{}()]*>)?[ \t*&]+([A-Za-z_]\w*)[ \t]*\([^;{}]*\)[ \t]*(?:const[ \t]*)?;/gm;
const NOT_TYPES = new Set(["return", "else", "new", "delete", "case", "goto", "throw", "typedef", "define"]);

/** Brace depth at each offset of code; the body of extern "C" { ... } stays at the depth outside it. */
function braceDepths(code: string): Int32Array {
  const depth = new Int32Array(code.length + 1);
  const linkage: boolean[] = [];
  let d = 0;
  for (let i = 0; i < code.length; i++) {
    depth[i] = d;
    const c = code[i];
    if (c === "{") {
      const extern = /extern\s*"C(\+\+)?"\s*$/.test(code.slice(Math.max(0, i - 20), i));
      linkage.push(extern);
      if (!extern) d++;
    } else if (c === "}") {
      if (linkage.pop() !== true) d = Math.max(0, d - 1);
    }
  }
  depth[code.length] = d;
  return depth;
}

/**
 * Free function prototypes of a C or C++ header (`int PCBRANCHUpdate(SI_branch&);`): name -> first line. Declarations
 * inside a class, a struct or a function body (methods, calls) are not free functions and are left out.
 */
export function readPrototypes(text: string): Map<string, number> {
  const src = readSource(text, "cpp");
  const out = new Map<string, number>();
  const depth = braceDepths(src.code);
  PROTOTYPE.lastIndex = 0;
  for (let m = PROTOTYPE.exec(src.code); m !== null; m = PROTOTYPE.exec(src.code)) {
    const type = (m[1] as string).split(/[ \t]+/).pop() as string;
    const name = m[2] as string;
    const at = m.index + m[0].indexOf(name, m[0].indexOf(type) + type.length);
    if (NOT_TYPES.has(type) || out.has(name) || (depth[at] ?? 0) > 0) continue;
    out.set(name, lineAt(src, at));
  }
  return out;
}
