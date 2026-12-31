// CodeGraph index -> technical@1.2.0 delta items (DESIGN.md 8.4 to 8.6). Everything is computed inside SQLite and
// streamed with StatementSync.iterate(): the adapter holds one row at a time, the caller one chunk.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  type ApplicationPaths,
  type AttrValue,
  applicationOf,
  type DeltaItem,
  type EvidenceSpec,
  type GapDeclaration,
  type SubmissionHeader,
  type UpsertLinkItem,
  type UpsertNodeItem,
} from "@kanopai/server/contract";
import { type AdapterConfig, ONTOLOGY_REF, paths } from "./config.ts";
import { type ExportMacrosManifest, readExportMacrosManifest } from "./export-macros.ts";
import { symbolFingerprint } from "./fingerprint.ts";
import { asOpenIndex, type CodegraphIndex } from "./index-db.ts";
import {
  isShadowSql,
  originalPathSql,
  PROC_BRIDGE_VERSION,
  type ProcBridgeManifest,
  readProcManifest,
  utf8Hash,
} from "./proc-bridge.ts";

/** Optional facts about the CodeGraph run, written by the index command next to the index (runInfo path). */
export interface RunInfo {
  command: "init" | "index" | "reused" | "adopted";
  duration_ms: number;
  finished_at: string;
}

const MAX_DOCSTRING = 4000;
const MAX_SITES = 8;
const MAX_CANDIDATES = 10;
const LONG_NAME = 512;
const LONG_NAME_PREFIX = 480;

const RUN: EvidenceInputRef = { ref: "run" };
const RUN_WEAK: EvidenceInputRef = { ref: "run_weak" };
type EvidenceInputRef = { ref: "run" | "run_weak" };

/** `unresolved:<name>`; names over 512 characters keep 480 of them plus a hash, so keys stay short and distinct. */
export function unresolvedKey(referenceName: string): string {
  const chars = Array.from(referenceName);
  if (chars.length <= LONG_NAME) return `unresolved:${referenceName}`;
  const digest = createHash("sha256").update(referenceName, "utf8").digest("hex").slice(0, 16);
  return `unresolved:${chars.slice(0, LONG_NAME_PREFIX).join("")}…#${digest}`;
}

/** DESIGN.md 8.5: tool evidence when at least one occurrence is strong, inference otherwise. */
export function edgeEvidenceRef(strongOccurrences: number): "run" | "run_weak" {
  return strongOccurrences >= 1 ? "run" : "run_weak";
}

interface FileError {
  code: string;
  message: string;
}

function parseFileErrors(errorsJson: string | null): FileError[] {
  if (errorsJson === null || errorsJson.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(errorsJson);
  } catch {
    return [{ code: "unreadable_errors", message: errorsJson.slice(0, 500) }];
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map((e) => {
    const o = (typeof e === "object" && e !== null ? e : { message: String(e) }) as Record<string, unknown>;
    return {
      code: typeof o.code === "string" && o.code !== "" ? o.code : "unknown",
      message: typeof o.message === "string" ? o.message : JSON.stringify(e),
    };
  });
}

/** files.errors -> the gap of the file node: size_exceeded, then parse_error, then any other code (DESIGN.md 8.4). */
export function fileGap(errorsJson: string | null): GapDeclaration | undefined {
  const errors = parseFileErrors(errorsJson);
  if (errors.length === 0) return undefined;
  const first = (code: string) => errors.find((e) => e.code === code);
  const size = first("size_exceeded");
  if (size) return { reason: "unsupported_format", detail: size.message };
  const parse = first("parse_error");
  if (parse) return { reason: "parse_failure", detail: parse.message };
  const other = errors[0] as FileError;
  return { reason: "other", detail: `${other.code}: ${other.message}` };
}

function fileErrorCodes(errorsJson: string | null): string[] {
  return [...new Set(parseFileErrors(errorsJson).map((e) => e.code))].sort();
}

/** JSON array column -> string list; non-string elements are stringified; null, invalid or empty -> undefined. */
function stringList(json: string | null, max = Number.POSITIVE_INFINITY): string[] | undefined {
  if (json === null || json.trim() === "") return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [json];
  }
  const list = (Array.isArray(parsed) ? parsed : [parsed]).filter((v) => v !== null && v !== undefined);
  const out = list.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).slice(0, max);
  return out.length > 0 ? out : undefined;
}

function splitList(csv: string | null): string[] | undefined {
  if (csv === null || csv === "") return undefined;
  const out = [...new Set(csv.split(",").filter((v) => v !== ""))].sort();
  return out.length > 0 ? out : undefined;
}

function sites(csv: string | null): string[] | undefined {
  if (csv === null || csv === "") return undefined;
  return csv.split(",", MAX_SITES);
}

/** Truncates to 4000 UTF-16 units without splitting a surrogate pair. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

type Attrs = Record<string, AttrValue>;

/** Sets optional attributes, dropping NULL and empty strings (DESIGN.md 8.4). */
function put(attrs: Attrs, name: string, value: AttrValue | null | undefined): void {
  if (value === null || value === undefined || value === "") return;
  if (Array.isArray(value) && value.length === 0) return;
  attrs[name] = value;
}

function bool(v: number | null): boolean | undefined {
  return v === null ? undefined : v !== 0;
}

/** The run facts the index command left in WORKDIR, or null when the index was built elsewhere. */
export function readRunInfo(c: Pick<AdapterConfig, "app" | "workdir">): RunInfo | null {
  try {
    const raw = JSON.parse(readFileSync(paths(c).runInfo, "utf8")) as Partial<RunInfo>;
    if (typeof raw.command !== "string" || typeof raw.duration_ms !== "number" || typeof raw.finished_at !== "string") {
      return null;
    }
    return raw as RunInfo;
  } catch {
    return null;
  }
}

/** The sentence on blanked export macros: only the files whose blanked text is the one CodeGraph indexed count. */
function macroNote(db: DatabaseSync, manifest: ExportMacrosManifest | null): string {
  if (manifest === null) return "";
  const hashOf = db.prepare("SELECT content_hash FROM cg.files WHERE path = ?");
  let files = 0;
  let declarations = 0;
  for (const [path, facts] of Object.entries(manifest.files)) {
    const row = hashOf.get(path) as { content_hash: string } | undefined;
    if (row?.content_hash !== facts.content_hash) continue;
    files++;
    declarations += facts.declarations;
  }
  if (files === 0) return "";
  return (
    ` Export macros ${manifest.version} (producers/codegraph/src/export-macros.ts): the macros between class or struct ` +
    `and the name were blanked in the work copy before indexing, lines and columns unchanged ` +
    `(${declarations} declarations in ${files} files).`
  );
}

/**
 * The Pro*C bridge sentence of the shared evidence note: bridge version and statement count from the manifest when
 * it describes every shadow file CodeGraph indexed, the file count alone otherwise.
 */
function procNote(db: DatabaseSync, manifest: ProcBridgeManifest | null): string {
  const rows = db
    .prepare(`SELECT ${originalPathSql("path")} AS path, content_hash FROM cg.files WHERE ${isShadowSql("path")}`)
    .all() as { path: string; content_hash: string }[];
  let statements = 0;
  let described = 0;
  for (const r of rows) {
    const facts = manifest?.files[r.path];
    if (facts === undefined || facts.content_hash !== r.content_hash) continue;
    described++;
    statements += facts.statements;
  }
  const what =
    `${rows.length} Pro*C files (.pc) were read through shadow C++ files with the same lines, ` +
    "their EXEC SQL and EXEC ORACLE statements blanked in place; their nodes carry the .pc path";
  if (manifest !== null && described === rows.length) {
    return (
      ` Pro*C bridge ${manifest.version} (producers/codegraph/src/proc-bridge.ts): ${what} ` +
      `(${statements} statements blanked). The shadow is a deterministic transformation, a reading, not a judgment.`
    );
  }
  return (
    ` Pro*C bridge of an unrecorded version (current ${PROC_BRIDGE_VERSION}; the manifest describes ${described} of ` +
    `the ${rows.length} shadow files): ${what}.`
  );
}

export function buildHeader(idx: CodegraphIndex, c: AdapterConfig): SubmissionHeader {
  const open = asOpenIndex(idx);
  const m = open.meta;
  const run = readRunInfo(c);
  const uri = `codegraph://${c.app}?version=${m.version}&schema=${m.schema}&extraction=${m.extraction}&snapshot=${m.snapshot}`;
  const built = run
    ? `; built by "codegraph ${run.command}" in ${(run.duration_ms / 1000).toFixed(1)} s (${run.finished_at})`
    : "";
  const x = open.excluded;
  const excludedNote =
    x.dirs.length > 0
      ? ` SUBMIT_EXCLUDE_DIRS=${x.dirs.join(",")} dropped ${x.files} files, ${x.symbols} symbols and ${x.edges} edges ` +
        `from this submission (${x.edges_to_dropped} edges from kept symbols became unresolved references of reason ` +
        `missing_source, ${x.unresolved} unresolved references of dropped symbols were not submitted).`
      : "";
  const proc = m.proc_files > 0 ? procNote(open.db, readProcManifest(paths(c).procManifest)) : "";
  const macros = macroNote(open.db, readExportMacrosManifest(paths(c).macroManifest));
  const pc = open.partCounts;
  const partsNote =
    pc.parts > 0
      ? ` APPLICATION_PATHS declared ${pc.parts} parts holding ${pc.files_in_parts} files; ${pc.cut_edges} edges ` +
        "between two parts that do not depend on each other became unresolved references (resolved_elsewhere)."
      : "";
  const pr = open.programCounts;
  const programsNote =
    pr.moved_edges + pr.unresolved_edges > 0
      ? ` C and C++ calls checked against ${pr.executables} executables and ${pr.libraries} libraries of the project ` +
        `files and against the caller's base classes (producers/codegraph/src/programs.ts): ${pr.moved_edges} moved to ` +
        `the class of their own program or base, ${pr.unresolved_edges} left unresolved, ${pr.found_calls} found that CodeGraph had left unresolved, ` +
        `${pr.doubtful_calls} kept as a hypothesis. C++ inheritance read from the class declarations: ${pr.bases} bases ` +
        `resolved, ${pr.unresolved_bases} unresolved, ${pr.member_types} recorded as references to the type of a member.`
      : "";
  const evidence: Record<string, EvidenceSpec> = {
    run: {
      family: "tool",
      target: { uri },
      note:
        `CodeGraph ${m.version} index of ${c.app}: ${m.counts.files} files, ${m.counts.nodes} nodes, ` +
        `${m.counts.edges} edges, ${m.counts.unresolved} unresolved references${built}. ` +
        `A deterministic read of the code (tree-sitter extraction and resolution).${excludedNote}${proc}${macros}${partsNote}${programsNote}`,
    },
    run_weak: {
      family: "inference",
      target: { uri },
      note:
        `References CodeGraph ${m.version} resolved without certainty: every occurrence is heuristic (provenance), ` +
        `fuzzy (resolvedBy) or below confidence ${c.lowConfidenceThreshold} (LOW_CONFIDENCE_THRESHOLD). ` +
        "The tool judged rather than read, so the claim is a hypothesis (DESIGN.md 8.5).",
    },
  };
  const header: SubmissionHeader = {
    graph: `technical/${c.app}`,
    ontology: ONTOLOGY_REF,
    title: `CodeGraph ${m.version} index of ${c.app} (snapshot ${m.snapshot.slice(0, 12)})`,
    scope: [`application:${c.app}`, `repository:${c.repo}`],
    perimeter: {
      covers:
        `Every file of repository:${c.repo} that CodeGraph ${m.version} discovers (${m.files_discovered} files)` +
        (x.dirs.length > 0 ? `, except the ${x.files} files under ${x.dirs.join(", ")}` : ""),
      excludes: [".git", ".codegraph", ...x.dirs],
      depth: `symbols, references and unresolved references (CodeGraph extraction ${m.extraction})`,
      coverage: m.coverage,
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: "codegraph", version: m.version, run_id: open.runId },
    evidence_catalog: evidence,
  };
  if (c.onBehalfOf !== null) header.on_behalf_of = { person: c.onBehalfOf };
  return header;
}

interface FileRow {
  path: string;
  content_hash: string;
  language: string;
  size: number | null;
  node_count: number | null;
  errors: string | null;
  generated: number | null;
  codegraph_id: string | null;
  proc_shadow: number;
}

interface SymbolRow {
  key: string;
  ordinal: number | null;
  id: string;
  kind: string;
  name: string;
  qualified_name: string;
  file_path: string;
  language: string;
  start_line: number;
  end_line: number;
  start_column: number | null;
  end_column: number | null;
  docstring: string | null;
  signature: string | null;
  visibility: string | null;
  is_exported: number | null;
  is_async: number | null;
  is_static: number | null;
  is_abstract: number | null;
  decorators: string | null;
  type_parameters: string | null;
  return_type: string | null;
  /** cg.files.path as CodeGraph read it (the shadow of a .pc file) and its content_hash, for body_hash. */
  raw_path: string;
  file_hash: string | null;
}

interface NameRow {
  reference_name: string;
  name_tail: string | null;
  kinds: string;
  languages: string | null;
  occurrences: number;
  referencing_symbols: number;
  declared_in_repository: number;
}

interface EdgeRow {
  kind: string;
  source_key: string;
  target_key: string;
  occurrences: number;
  strong_occurrences: number;
  max_confidence: number | null;
  min_confidence: number | null;
  resolved_by: string | null;
  provenance: string | null;
  first_line: number | null;
  sites_all: string | null;
}

interface GapLinkRow {
  source_key: string;
  reference_name: string;
  reference_kind: string;
  occurrences: number;
  first_line: number | null;
  sites_all: string | null;
  candidates: string | null;
  resolved_elsewhere: string;
  /** Why a C or C++ call was cut (programs.ts). */
  why: string | null;
  declared_in_repository: number;
}

// Shadow paths of the Pro*C bridge are read as their .pc path; the joins stay on the raw columns (indexed).
const FILES_SQL = `
SELECT ${originalPathSql("f.path")} AS path, f.content_hash, f.language, f.size, f.node_count, f.errors, f.generated,
       n.id AS codegraph_id, ${isShadowSql("f.path")} AS proc_shadow
FROM cg.files f LEFT JOIN cg.nodes n ON n.kind = 'file' AND n.file_path = f.path
WHERE f.path NOT IN (SELECT path FROM dropped_files)
ORDER BY 1`;

const SYMBOLS_SQL = `
SELECT k.key, k.ordinal, n.id, n.kind, n.name, n.qualified_name, ${originalPathSql("n.file_path")} AS file_path,
       n.language, n.start_line, n.end_line,
       n.start_column, n.end_column, n.docstring, n.signature, n.visibility, n.is_exported, n.is_async, n.is_static,
       n.is_abstract, n.decorators, n.type_parameters, n.return_type, n.file_path AS raw_path, f.content_hash AS file_hash
FROM k JOIN cg.nodes n ON n.id = k.id LEFT JOIN cg.files f ON f.path = n.file_path
WHERE k.kind <> 'file' AND k.id NOT IN (SELECT id FROM dropped_ids)
ORDER BY n.file_path, k.key`;

const NAMES_SQL = `
SELECT reference_name, name_tail, kinds, languages, occurrences, referencing_symbols, declared_in_repository
FROM names ORDER BY reference_name`;

// A site is "line:col", or "line" when CodeGraph recorded no column.
const EDGES_SQL = `
SELECT e.kind, ks.key AS source_key, kt.key AS target_key,
       COUNT(*) AS occurrences,
       SUM(COALESCE(e.proven, CASE WHEN e.provenance IS NULL
                 AND COALESCE(json_extract(e.metadata, '$.resolvedBy'), '') <> 'fuzzy'
                 AND COALESCE(json_extract(e.metadata, '$.confidence'), 1.0) >= :threshold THEN 1 ELSE 0 END)) AS strong_occurrences,
       MAX(json_extract(e.metadata, '$.confidence')) AS max_confidence,
       MIN(json_extract(e.metadata, '$.confidence')) AS min_confidence,
       group_concat(DISTINCT json_extract(e.metadata, '$.resolvedBy')) AS resolved_by,
       MAX(e.provenance) AS provenance,
       MIN(e.line) AS first_line,
       group_concat(CASE WHEN e.col IS NULL THEN CAST(e.line AS TEXT) ELSE e.line || ':' || e.col END, ','
                    ORDER BY e.line, e.col) AS sites_all
FROM (SELECT COALESCE(rt.kind, o.kind) AS kind, o.source, COALESCE(mv.target, o.target) AS target, o.metadata,
             o.provenance, o.line, o.col, j.proven
      FROM cg.edges o LEFT JOIN moved_edges mv ON mv.edge_id = o.id LEFT JOIN judged_edges j ON j.edge_id = o.id
        LEFT JOIN retyped_edges rt ON rt.edge_id = o.id
      WHERE o.source NOT IN (SELECT id FROM dropped_ids) AND o.target NOT IN (SELECT id FROM dropped_ids)
        AND o.id NOT IN (SELECT edge_id FROM cut_edges)
      UNION ALL
      SELECT kind, source, target, metadata, NULL, line, col, 1 FROM added_edges) AS e
  JOIN k ks ON ks.id = e.source JOIN k kt ON kt.id = e.target
GROUP BY e.kind, ks.key, kt.key
ORDER BY e.kind, ks.key, kt.key`;

// An edge cut by APPLICATION_PATHS (cut_edges) joins the references CodeGraph could not resolve, its target cited.
const GAP_LINKS_SQL = `
SELECT g.source_key, g.reference_name, g.reference_kind, g.occurrences, g.first_line, g.sites_all, g.candidates,
       g.resolved_elsewhere, g.why, n.declared_in_repository
FROM (SELECT k.key AS source_key, u.reference_name, u.reference_kind, COUNT(*) AS occurrences, MIN(u.line) AS first_line,
             group_concat(CASE WHEN u.col IS NULL THEN CAST(u.line AS TEXT) ELSE u.line || ':' || u.col END, ','
                          ORDER BY u.line, u.col) AS sites_all,
             MAX(u.candidates) AS candidates,
             json_group_array(DISTINCT u.resolved_elsewhere) FILTER (WHERE u.resolved_elsewhere IS NOT NULL)
               AS resolved_elsewhere,
             MIN(u.why) AS why
      FROM (SELECT from_node_id, reference_name, kind_read AS reference_kind, line, col, candidates,
                   NULL AS resolved_elsewhere,
                   NULL AS why
            FROM (SELECT u0.*, COALESCE(rt.kind, u0.reference_kind) AS kind_read
                  FROM cg.unresolved_refs u0 LEFT JOIN retyped_refs rt ON rt.ref_id = u0.id)
            WHERE status = 'failed' AND from_node_id NOT IN (SELECT id FROM dropped_ids)
              AND id NOT IN (SELECT ref_id FROM settled_refs)
            UNION ALL
            SELECT source, reference_name, kind, line, col, NULL, target_key, why FROM cut_edges) AS u
      JOIN k ON k.id = u.from_node_id
      GROUP BY k.key, u.reference_name, u.reference_kind) AS g
JOIN names n ON n.reference_name = g.reference_name
ORDER BY g.source_key, g.reference_name, g.reference_kind`;

const EXCLUDED_NAMES_SQL =
  "SELECT reference_name, kinds, occurrences, referencing_symbols FROM excluded_names ORDER BY reference_name";

const EXCLUDED_LINKS_SQL = `
SELECT source_key, kind, dropped_path, occurrences, first_line, sites_all
FROM excluded_edges ORDER BY source_key, dropped_path, kind`;

interface ExcludedNameRow {
  reference_name: string;
  kinds: string;
  occurrences: number;
  referencing_symbols: number;
}

interface ExcludedLinkRow {
  source_key: string;
  kind: string;
  dropped_path: string;
  occurrences: number;
  first_line: number | null;
  sites_all: string | null;
}

function nameReason(declared: number): "unresolved_target" | "external_dependency" {
  return declared ? "unresolved_target" : "external_dependency";
}

/**
 * Free-enrichment attributes (DESIGN.md 4.4) of a .pc file node read through the Pro*C bridge; technical@1.0.0 stays
 * as it is. content_hash, size and node_count are the shadow file's, as CodeGraph read it.
 */
export const PROC_FILE_ATTRIBUTES = {
  proc_bridge: "boolean",
  proc_sql_statements: "integer",
} as const;

/** application or library of a file under a part (nothing without a map); the last file is remembered. */
function partAttributes(map: ApplicationPaths): (path: string) => Attrs {
  let last: string | null = null;
  let attrs: Attrs = {};
  return (path) => {
    if (path !== last) {
      last = path;
      attrs = map.parts.length === 0 ? {} : { ...applicationOf(path, map) };
    }
    return attrs;
  };
}

function fileItem(r: FileRow, manifest: ProcBridgeManifest | null, part: Attrs): UpsertNodeItem {
  const attributes: Attrs = { path: r.path, language: r.language, content_hash: r.content_hash, ...part };
  put(attributes, "size", r.size);
  put(attributes, "node_count", r.node_count);
  put(attributes, "generated", bool(r.generated));
  put(attributes, "index_errors", fileErrorCodes(r.errors));
  put(attributes, "codegraph_id", r.codegraph_id);
  if (r.proc_shadow) {
    attributes.proc_bridge = true;
    // Only a manifest that describes the shadow CodeGraph indexed counts; any other run's numbers would be wrong.
    const facts = manifest?.files[r.path];
    if (facts !== undefined && facts.content_hash === r.content_hash) attributes.proc_sql_statements = facts.statements;
  }
  const item: UpsertNodeItem = { op: "upsert_node", key: `file:${r.path}`, type: "file", attributes, evidence: [RUN] };
  const gap = fileGap(r.errors);
  if (gap) item.gap = gap;
  return item;
}

/** Symbols seen and symbols given a body_hash by one items() run, for the run log. */
export interface FingerprintStats {
  symbols: number;
  fingerprinted: number;
}

/**
 * The text of the file CodeGraph read, or null when it cannot be read or no longer is what CodeGraph indexed (its
 * UTF-8 sha256 differs from files.content_hash): body_hash is then omitted, never guessed. One file is kept at a time,
 * the symbols coming ordered by file.
 */
function sourceReader(dir: string): (r: SymbolRow) => string | null {
  let path: string | null = null;
  let text: string | null = null;
  return (r) => {
    if (r.raw_path !== path) {
      path = r.raw_path;
      text = null;
      try {
        const bytes = readFileSync(join(dir, r.raw_path));
        if (r.file_hash !== null && utf8Hash(bytes) === r.file_hash) text = bytes.toString("utf8");
      } catch {
        text = null;
      }
    }
    return text;
  };
}

function symbolItem(r: SymbolRow, source: string | null, part: Attrs): UpsertNodeItem {
  // Required attributes are kept even when empty; the others drop NULL and "".
  const attributes: Attrs = {
    name: r.name,
    qualified_name: r.qualified_name,
    file_path: r.file_path,
    language: r.language,
    start_line: r.start_line,
    end_line: r.end_line,
    codegraph_id: r.id,
  };
  put(attributes, "key_ordinal", r.ordinal);
  put(attributes, "signature", r.signature);
  put(attributes, "return_type", r.return_type);
  put(attributes, "visibility", r.visibility);
  put(attributes, "is_exported", bool(r.is_exported));
  put(attributes, "is_async", bool(r.is_async));
  put(attributes, "is_static", bool(r.is_static));
  put(attributes, "is_abstract", bool(r.is_abstract));
  put(attributes, "decorators", stringList(r.decorators));
  put(attributes, "type_parameters", stringList(r.type_parameters));
  put(attributes, "docstring", r.docstring === null ? null : truncate(r.docstring, MAX_DOCSTRING));
  put(attributes, "start_column", r.start_column);
  put(attributes, "end_column", r.end_column);
  Object.assign(attributes, part);
  if (source !== null) attributes.body_hash = symbolFingerprint(source, r.start_line, r.end_line);
  return { op: "upsert_node", key: r.key, type: r.kind, attributes, evidence: [RUN] };
}

function nameItem(r: NameRow): UpsertNodeItem {
  const declared = r.declared_in_repository !== 0;
  const attributes: Attrs = {
    reference_name: r.reference_name,
    reference_kinds: splitList(r.kinds) ?? [],
    declared_in_repository: declared,
    occurrences: r.occurrences,
    referencing_symbols: r.referencing_symbols,
  };
  put(attributes, "name_tail", r.name_tail);
  put(attributes, "languages", splitList(r.languages));
  const tail = r.name_tail && r.name_tail !== "" ? r.name_tail : r.reference_name;
  const detail = declared
    ? `a symbol named "${tail}" exists in the repository, but CodeGraph could not tell which one is meant (${r.occurrences} references)`
    : `no symbol of the repository is named "${tail}": the code is outside the indexed perimeter (${r.occurrences} references)`;
  if (Array.from(r.reference_name).length > LONG_NAME) {
    // A minified script can be one reference of 180,000 characters: Neo4j's text index refuses such a label.
    attributes.reference_name = `${Array.from(r.reference_name).slice(0, LONG_NAME_PREFIX).join("")}…`;
    attributes.reference_name_length = Array.from(r.reference_name).length;
  }
  return {
    op: "upsert_node",
    key: unresolvedKey(r.reference_name),
    type: "unresolved_reference",
    attributes,
    gap: { reason: nameReason(r.declared_in_repository), detail },
    evidence: [RUN],
  };
}

/**
 * A file dropped by SUBMIT_EXCLUDE_DIRS that kept symbols point at: one gap node named after its path (key
 * unresolved:excluded:<path>), reason missing_source, the path in the free attribute hint.
 */
function excludedNameItem(r: ExcludedNameRow): UpsertNodeItem {
  const attributes: Attrs = {
    reference_name: `excluded:${r.reference_name}`,
    reference_kinds: splitList(r.kinds) ?? [],
    declared_in_repository: true,
    occurrences: r.occurrences,
    referencing_symbols: r.referencing_symbols,
    hint: r.reference_name,
  };
  return {
    op: "upsert_node",
    key: unresolvedKey(`excluded:${r.reference_name}`),
    type: "unresolved_reference",
    attributes,
    gap: {
      reason: "missing_source",
      detail: `${r.reference_name} is in the index but excluded from this submission by SUBMIT_EXCLUDE_DIRS (${r.occurrences} references from kept symbols)`,
    },
    evidence: [RUN],
  };
}

function excludedLinkItem(r: ExcludedLinkRow): UpsertLinkItem {
  const attributes: Attrs = { reference_kind: r.kind, occurrences: r.occurrences, hint: r.dropped_path };
  put(attributes, "first_line", r.first_line);
  put(attributes, "sites", sites(r.sites_all));
  return {
    op: "upsert_link",
    type: `unresolved_${r.kind}`,
    source: { key: r.source_key },
    target: { key: unresolvedKey(`excluded:${r.dropped_path}`) },
    attributes,
    gap: {
      reason: "missing_source",
      detail: `${r.dropped_path} is excluded from this submission by SUBMIT_EXCLUDE_DIRS`,
    },
    evidence: [RUN],
  };
}

function edgeItem(r: EdgeRow): UpsertLinkItem {
  const attributes: Attrs = { occurrences: r.occurrences, strong_occurrences: r.strong_occurrences };
  put(attributes, "max_confidence", r.max_confidence);
  put(attributes, "min_confidence", r.min_confidence);
  put(attributes, "resolved_by", splitList(r.resolved_by));
  put(attributes, "provenance", r.provenance);
  put(attributes, "first_line", r.first_line);
  put(attributes, "sites", sites(r.sites_all));
  return {
    op: "upsert_link",
    type: r.kind,
    source: { key: r.source_key },
    target: { key: r.target_key },
    attributes,
    evidence: [edgeEvidenceRef(r.strong_occurrences) === "run" ? RUN : RUN_WEAK],
  };
}

function gapLinkItem(r: GapLinkRow): UpsertLinkItem {
  const attributes: Attrs = { reference_kind: r.reference_kind, occurrences: r.occurrences };
  put(attributes, "first_line", r.first_line);
  put(attributes, "sites", sites(r.sites_all));
  put(attributes, "candidates", stringList(r.candidates, MAX_CANDIDATES));
  put(attributes, "resolved_elsewhere", stringList(r.resolved_elsewhere, MAX_SITES));
  return {
    op: "upsert_link",
    type: `unresolved_${r.reference_kind}`,
    source: { key: r.source_key },
    target: { key: unresolvedKey(r.reference_name) },
    attributes,
    gap: { reason: nameReason(r.declared_in_repository), ...(r.why === null ? {} : { detail: r.why }) },
    evidence: [RUN],
  };
}

/** File nodes, symbol nodes, gap nodes, links, gap links (section 8.4), streamed. */
export function* items(
  idx: CodegraphIndex,
  c: AdapterConfig,
  stats: FingerprintStats = { symbols: 0, fingerprinted: 0 },
): Generator<DeltaItem> {
  const { db, meta } = asOpenIndex(idx);
  const manifest = meta.proc_files > 0 ? readProcManifest(paths(c).procManifest) : null;
  const part = partAttributes(c.applicationPaths);
  for (const r of db.prepare(FILES_SQL).iterate() as Iterable<FileRow>) yield fileItem(r, manifest, part(r.path));
  const read = sourceReader(paths(c).dir);
  for (const r of db.prepare(SYMBOLS_SQL).iterate() as Iterable<SymbolRow>) {
    const source = read(r);
    stats.symbols++;
    if (source !== null) stats.fingerprinted++;
    yield symbolItem(r, source, part(r.file_path));
  }
  for (const r of db.prepare(NAMES_SQL).iterate() as Iterable<NameRow>) yield nameItem(r);
  for (const r of db.prepare(EXCLUDED_NAMES_SQL).iterate() as Iterable<ExcludedNameRow>) yield excludedNameItem(r);
  const edges = db.prepare(EDGES_SQL).iterate({ threshold: c.lowConfidenceThreshold }) as Iterable<EdgeRow>;
  for (const r of edges) yield edgeItem(r);
  for (const r of db.prepare(GAP_LINKS_SQL).iterate() as Iterable<GapLinkRow>) yield gapLinkItem(r);
  for (const r of db.prepare(EXCLUDED_LINKS_SQL).iterate() as Iterable<ExcludedLinkRow>) yield excludedLinkItem(r);
}
