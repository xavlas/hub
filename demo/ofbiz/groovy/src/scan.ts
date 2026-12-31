// The scan: every .groovy file of the components of an OFBiz checkout (not src/test, as the technical graph leaves the
// tests out), read into file nodes, class nodes and method or function nodes of technical@1.2.0 with their lines and the
// contains links between them. Nothing is read from the hub.
import { statSync } from "node:fs";
import { join } from "node:path";
import { Codebase } from "@kanopai/demo-ofbiz-screens";
import { sha256 } from "@kanopai/producer-database/sql";
import { type GroovySymbol, readGroovy, type SymbolKind } from "./read.ts";

export interface FileNode {
  key: string;
  path: string;
  contentHash: string;
  size: number;
  lines: number;
  /** Symbols found: the node_count of the file. */
  symbols: number;
}

export interface SymbolNode {
  key: string;
  kind: SymbolKind;
  name: string;
  qualifiedName: string;
  filePath: string;
  keyOrdinal: number | null;
  startLine: number;
  endLine: number;
  signature: string;
  returnType: string | null;
  visibility: GroovySymbol["visibility"];
  isStatic: boolean;
}

export interface Contains {
  source: string;
  target: string;
  /** Line of the contained symbol: the citation. */
  line: number;
  path: string;
}

export interface ScanStats {
  components: number;
  walked: number;
  files: number;
  filesWithoutSymbol: number;
  unbalancedFiles: number;
  classes: number;
  /** Interfaces, enums and traits are class nodes' siblings: counted with their own type. */
  byKind: Record<string, number>;
  methods: number;
  functions: number;
  lines: number;
  ignoredTests: number;
  unreadable: number;
}

export interface ScanResult {
  files: FileNode[];
  symbols: SymbolNode[];
  contains: Contains[];
  stats: ScanStats;
  snapshot: string;
}

export interface ScanInput {
  codebase: string;
  exclude?: string[];
  log?: (m: string) => void;
}

const TESTS = /(^|\/)src\/test\//;

function bump(m: Record<string, number>, k: string): void {
  m[k] = (m[k] ?? 0) + 1;
}

export function scanGroovy(input: ScanInput): ScanResult {
  const cb = new Codebase(input.codebase, input.exclude);
  const stats: ScanStats = {
    components: cb.components.length,
    walked: cb.files.length,
    files: 0,
    filesWithoutSymbol: 0,
    unbalancedFiles: 0,
    classes: 0,
    byKind: {},
    methods: 0,
    functions: 0,
    lines: 0,
    ignoredTests: 0,
    unreadable: 0,
  };
  const files: FileNode[] = [];
  const symbols: SymbolNode[] = [];
  const contains: Contains[] = [];
  const hashes: string[] = [];
  for (const path of cb.files) {
    if (!path.endsWith(".groovy") || cb.ownerOf(path) === null) continue;
    if (TESTS.test(path)) {
      stats.ignoredTests++;
      continue;
    }
    let text: string;
    try {
      text = cb.text(path);
    } catch {
      stats.unreadable++;
      continue;
    }
    const read = readGroovy(text);
    const fileKey = `file:${path}`;
    const seen = new Map<string, number>();
    const keys: string[] = [];
    for (const s of read.symbols) {
      const base = `${s.kind}:${path}#${s.qualifiedName}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const key = n === 0 ? base : `${base}~${n}`;
      keys.push(key);
      symbols.push({
        key,
        kind: s.kind,
        name: s.name,
        qualifiedName: s.qualifiedName,
        filePath: path,
        keyOrdinal: n === 0 ? null : n,
        startLine: s.startLine,
        endLine: s.endLine,
        signature: s.signature,
        returnType: s.returnType,
        visibility: s.visibility,
        isStatic: s.isStatic,
      });
      contains.push({
        source: s.parent === null ? fileKey : (keys[s.parent] as string),
        target: key,
        line: s.startLine,
        path,
      });
      bump(stats.byKind, s.kind);
      if (s.kind === "method") stats.methods++;
      else if (s.kind === "function") stats.functions++;
      else stats.classes++;
    }
    const contentHash = sha256(text);
    hashes.push(`${path}\0${contentHash}`);
    files.push({
      key: fileKey,
      path,
      contentHash,
      size: statSync(join(cb.root, path)).size,
      lines: read.lines,
      symbols: read.symbols.length,
    });
    stats.files++;
    stats.lines += read.lines;
    if (read.symbols.length === 0) stats.filesWithoutSymbol++;
    if (read.unbalanced > 0) stats.unbalancedFiles++;
  }
  input.log?.(`${stats.files} Groovy files of ${stats.components} components, ${symbols.length} symbols`);
  return { files, symbols, contains, stats, snapshot: sha256(hashes.sort().join("\n")) };
}
