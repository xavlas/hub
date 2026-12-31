// The code scan: every file of the repository that reaches the schema, read for these mechanisms, each occurrence a
// finding from the technical node that holds it (or an unindexed_file) to a database node or a declared gap.
//   1. EXEC SQL statements of Pro*C files (.pc), and the SQL strings those files prepare at run time;
//   2. SQL in string literals of C, C++ and Java code (OCCI, the in-house layer, JPA native queries);
//   3. Tab/Tab/CONST_<table>.h: LGMAX_<COLUMN> and DCMAX_<COLUMN> constants;
//   4. DB<Table>.h: TABLE_<T> "<TABLE>", CLE_<T> key columns, and the NTUPLE_<TABLE> enum of row positions;
//   5. JPA entities: @Table, @Column, @JoinColumn, @Id and default field names, @SequenceGenerator.
//   6. C++ access classes: the class whose table method returns the table name, and the methods that call it;
//   7. Spring Data repositories (Java profile): the entity each one manages, its derived queries and @Query, and the
//      calls to the methods it inherits (save, findById...), which the technical graph leaves unresolved.
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { decode, type Encoding, PSEUDO_COLUMNS, sha256 } from "@kanopai/producer-database/sql";
import { type CppAccessResult, type CppAccessSettings, cppAccessOf, DEFAULT_CPP_ACCESS } from "./cpp-access.ts";
import { type CppFileModel, type CppFunction, readCpp } from "./cpp-model.ts";
import { type EntityAccessFile, type EntityCall, readEntityAccesses } from "./entities.ts";
import { isHbm, readHbm, readHibernateCfg } from "./hbm.ts";
import {
  isConstHeader,
  isDbHeader,
  isHostStructHeader,
  readConstHeader,
  readDbHeader,
  readHostStructHeader,
  readPrototypes,
} from "./headers.ts";
import { readHql } from "./hql.ts";
import { innermost, type TechFile, type TechnicalIndex, type TechSymbol } from "./hub.ts";
import {
  defaultColumnNames,
  isJpaSource,
  isPersistenceXml,
  type JpaClass,
  readJpa,
  readPersistenceUnits,
} from "./jpa.ts";
import {
  type ClassDecl,
  DEFAULT_PROCEDURE_BASE_CLASSES,
  DEFAULT_PROCEDURE_NAME_METHODS,
  procedureChains,
  readClassDeclarations,
} from "./procedure.ts";
import type { Resolver, Target } from "./resolve.ts";
import {
  execSqlStatements,
  type FunctionDef,
  groupLine,
  type Language,
  type LiteralGroup,
  literalGroups,
  readSource,
  topLevelFunctions,
} from "./source.ts";
import {
  type JavaFileNames,
  meaningOf,
  type RepositoryFile,
  type RepositoryInterface,
  readRepositoryCalls,
  readRepositoryFile,
  SPRING_BASES,
  variableNameOf,
} from "./spring-data.ts";
import { endsOpen, hasPlaceholder, isStatement, looksLikeSql, procedureCall, type SqlName, sqlNames } from "./sql.ts";

export type LinkType = "embedded_sql" | "header_constant" | "row_mapping";
export type Host = "proc" | "occi" | "odbc" | "jdbc" | "jpa_native" | "hibernate" | "spring_data" | "jpql" | "other";

export type Source =
  | { kind: "technical"; key: string; type: string }
  | { kind: "unindexed"; key: string; path: string };

export interface Finding {
  type: LinkType;
  source: Source;
  target: Target;
  path: string;
  line: number;
  /** The match needed a guess (a fragment, a default name, another table's column): inference evidence. */
  guess: boolean;
  why?: string;
  operation?: string;
  host?: Host;
  fn?: string | null;
  dynamic?: boolean;
  /** An entity access: the call or the HQL it was read from, kept in the evidence's note. */
  statement?: string;
  constant?: { name: string; value: string; role: "max_length" | "relation_name" | "key_columns" | "other" };
  mapping?: {
    mechanism: "ntuple_enum" | "host_struct" | "jpa_entity" | "hibernate_mapping" | "other";
    mappedName: string;
    defaulted: boolean;
  };
  /** Read in a configuration file the technical indexer does not read (a Hibernate mapping): tool evidence. */
  viaConfig?: boolean;
}

/**
 * A link between two technical nodes read from Spring Data code: a repository interface to the entity class it
 * manages (manages_entity), or a caller to the repository whose inherited method it calls (calls_repository).
 */
export interface RepositoryLink {
  type: "manages_entity" | "calls_repository";
  source: { key: string; type: string };
  target: { key: string; type: string };
  path: string;
  line: number;
  /** The receiver's type is guessed from its name: inference evidence. */
  guess: boolean;
  why?: string;
  /** calls_repository: the inherited method called, and what it does by its name. */
  method?: string;
  operations?: readonly string[];
  /** manages_entity: the entity class as the generic argument names it, and the Spring Data base reached. */
  entity?: string;
  base?: string;
}

export interface UnindexedFile {
  path: string;
  language: string;
  encoding: Encoding;
  contentHash: string;
  functions: string[];
  statements: number;
}

export interface ScanStats {
  files: {
    walked: number;
    proc: number;
    /** Pro*C files the technical graph has no node for: their statements hang on an unindexed_file gap. */
    proc_unindexed: number;
    code_with_sql: number;
    const_headers: number;
    db_headers: number;
    host_struct_headers: number;
    jpa: number;
    hbm: number;
    /** Java profile: classes that extend a procedure base class. */
    procedure_classes: number;
  };
  exec_sql: {
    statements: number;
    by_verb: Record<string, number>;
    with_names: number;
    /** Statements of the Pro*C files counted in files.proc_unindexed. */
    in_unindexed_files: number;
  };
  literals: { sql_groups: number; statements: number; fragments: number; procedure_calls: number };
  /** C++ access classes (cpp-access.ts), null in the Java profile. */
  cpp_access: (CppAccessResult["stats"] & { accesses: number; guesses: number }) | null;
  /** Pro*C files left out by PROC_BRIDGE=0; null when they are read. */
  proc_skipped: number | null;
  /** Java profile: calls that reach an entity (a class or an instance as argument, an HQL string), HQL among them. */
  entity_accesses: { calls: number; hql: number; unmapped: number };
  /**
   * Java profile: how the default table name of an entity without @Table is formed. snake_case (PriceConfig ->
   * PRICE_CONFIG) under Spring Boot's physical naming strategy, the class name (PRICECONFIG) in plain JPA or when the
   * configuration sets PhysicalNamingStrategyStandardImpl; why says which file decided.
   */
  jpa_naming: { naming: "class_name" | "snake_case"; why: string };
  /** Java profile: Spring Data repositories, their declared methods, and the calls to the methods they inherit. */
  spring_data: {
    repositories: number;
    /** Base interfaces of the code (their entity is a type parameter): not repositories themselves. */
    base_interfaces: number;
    /** MongoDB repositories: a document collection is no table, they are counted and not read. */
    mongo_repositories: number;
    declared_methods: number;
    derived_queries: number;
    queries: number;
    native_queries: number;
    /** Calls to a method the repository inherits (save, findById...), and among them those on a guessed receiver. */
    inherited_calls: number;
    guessed_calls: number;
    /** Calls to a method the repository declares: the technical graph resolves them itself. */
    declared_calls: number;
  };
  names: { resolved: number; gaps: number; ignored: number };
  ignored: Record<string, number>;
  /** Things the operator should look at: a mapping that no Hibernate cfg lists, a mapping two cfgs give to two graphs. */
  warnings: string[];
  technical: { files_found: number; files_missing: number; method_sources: number; file_sources: number };
}

export interface ScanInput {
  codebase: string;
  /** Directories relative to the codebase that are never scanned (the DDL root is the database graph itself). */
  exclude: string[];
  technical: TechnicalIndex;
  resolver: Resolver;
  /** pilot (the default) or java: see config.ts. */
  profile?: "pilot" | "java";
  /** Java profile: classes whose subclasses call the procedure they name (default: Spring's StoredProcedure). */
  procedureBaseClasses?: readonly string[];
  /** Java profile: methods whose override returns the procedure name (default getProcedureName). */
  procedureNameMethods?: readonly string[];
  /** Java profile: cfg file -> database graph of the mappings it lists. */
  hibernateConfigs?: readonly { path: string; graph: string }[];
  /** Java profile: the database graph of the JPA entities; absent: every graph is searched. */
  jpaGraph?: string | null;
  /** Java profile: persistence unit name -> database graph of its entities (listed or scanned), before jpaGraph. */
  jpaUnits?: readonly { unit: string; graph: string }[];
  /** False (PROC_BRIDGE=0): .pc files, and the prototypes headers give of their functions, are not read. */
  proc?: boolean;
  /** Pilot profile: the conventions of the C++ access classes. */
  cppAccess?: CppAccessSettings;
  log?: (m: string) => void;
}

/** A Hibernate mapping file read by the Java profile: a descriptor node, and the classes it declares. */
export interface HbmDescriptor {
  path: string;
  contentHash: string;
  encoding: Encoding;
  classes: {
    fqn: string;
    table: string | null;
    techKey: string | null;
    techType: string | null;
    properties: string[];
  }[];
  mappings: number;
}

/** A header that declares functions an unindexed (Pro*C) file defines: a declares link. */
export interface Declaration {
  header: { key: string; path: string };
  /** Path of the unindexed file. */
  file: string;
  functions: string[];
  line: number;
}

export interface ScanResult {
  findings: Finding[];
  repositories: RepositoryLink[];
  unindexed: Map<string, UnindexedFile>;
  declarations: Declaration[];
  descriptors: HbmDescriptor[];
  stats: ScanStats;
  snapshot: string;
}

const SKIP_DIRS = new Set([".git", ".codegraph", "node_modules", ".svn", ".vs", "target", "build", "out"]);
const CODE_EXT: Record<string, Language> = { ".cpp": "cpp", ".cxx": "cpp", ".cc": "cpp", ".c": "c", ".java": "java" };
/** The C++ copy producers/codegraph writes next to each .pc file of its work copy: the .pc itself is read here. */
const PROC_SHADOW = /\.pc\.kanopai\.cxx$/i;
const CALLABLE = new Set(["method", "function"]);
const ROWID = /(^|_)ROWID$/;

function emptyStats(): ScanStats {
  return {
    files: {
      walked: 0,
      proc: 0,
      proc_unindexed: 0,
      code_with_sql: 0,
      const_headers: 0,
      db_headers: 0,
      host_struct_headers: 0,
      jpa: 0,
      hbm: 0,
      procedure_classes: 0,
    },
    exec_sql: { statements: 0, by_verb: {}, with_names: 0, in_unindexed_files: 0 },
    literals: { sql_groups: 0, statements: 0, fragments: 0, procedure_calls: 0 },
    cpp_access: null,
    proc_skipped: null,
    entity_accesses: { calls: 0, hql: 0, unmapped: 0 },
    jpa_naming: { naming: "class_name", why: "plain JPA: no Spring Boot build file, no naming strategy configured" },
    spring_data: {
      repositories: 0,
      base_interfaces: 0,
      mongo_repositories: 0,
      declared_methods: 0,
      derived_queries: 0,
      queries: 0,
      native_queries: 0,
      inherited_calls: 0,
      guessed_calls: 0,
      declared_calls: 0,
    },
    names: { resolved: 0, gaps: 0, ignored: 0 },
    ignored: {},
    warnings: [],
    technical: { files_found: 0, files_missing: 0, method_sources: 0, file_sources: 0 },
  };
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

/**
 * Copy of pathIsExcluded in producers/codegraph/src/index-db.ts: the four readers share one EXCLUDE_DIRS rule. A bare
 * name matches any directory segment of the path (the file name itself is not a directory); an entry with a "/" is a
 * path from the root or a run of directories anywhere in the path (src/test matches applications/order/src/test/...).
 */
function pathIsExcluded(path: string, dirs: readonly string[]): boolean {
  const segments = path.split("/");
  const directories = segments.slice(0, -1);
  return dirs.some((d) =>
    d.includes("/") ? path.startsWith(`${d}/`) || `/${path}`.includes(`/${d}/`) : directories.includes(d),
  );
}

/** Files under the codebase, sorted, with "/" separators, outside excluded and tool directories. */
export function walk(codebase: string, exclude: readonly string[]): string[] {
  const out: string[] = [];
  const dirs = exclude.map((e) => e.replace(/\/+$/, ""));
  const visit = (dir: string) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      const abs = join(dir, e.name);
      const rel = relative(codebase, abs).split(sep).join("/");
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || pathIsExcluded(`${rel}/`, dirs)) continue;
        visit(abs);
      } else if (e.isFile()) out.push(rel);
    }
  };
  visit(codebase);
  return out;
}

/** Offset in a text of the start of its n-th line (1-based). */
function lineOffset(text: string, line: number): number {
  let at = 0;
  for (let k = 1; k < line; k++) {
    const nl = text.indexOf("\n", at);
    if (nl < 0) return text.length;
    at = nl + 1;
  }
  return at;
}

/** A mapped entity class, from a Hibernate mapping or a JPA annotation, as the entity accesses resolve it. */
interface EntityInfo {
  fqn: string;
  pkg: string | null;
  /** The relation queries on the entity read, as written (OWNER.NAME when the annotation names a schema). */
  table: string | null;
  /** Why the table is a guess (a JPA default name), else null. */
  defaulted: string | null;
  /** The resolver of the graph the mapping belongs to. */
  resolver: Resolver;
  /** Association property -> entity class as written. */
  associations: Map<string, string>;
  /** The technical node of the entity class, once the technical graph is read (a Spring Data repository manages it). */
  classKey: string | null;
  /** Property -> the column names it may map to (the written one, else the defaults), for derived queries. */
  columns: Map<string, string[]>;
}

/** A Spring Data repository interface of the codebase, with the entity its base types name. */
interface Repository {
  path: string;
  fqn: string;
  names: JavaFileNames;
  iface: RepositoryInterface;
  base: string;
  entity: string;
}

/** A persistence unit named in JPA_UNITS and found in a persistence.xml. */
interface JpaUnit {
  name: string;
  graph: string;
  classes: ReadonlySet<string>;
  /** Directory whose entities the unit scans ("" for the whole codebase); null when only listed classes belong. */
  scanDir: string | null;
}

interface PendingAccess {
  path: string;
  source: Source;
  file: Pick<EntityAccessFile, "pkg" | "imports" | "wildcards">;
  call: EntityCall;
  /** jpql for the @Query of a Spring Data repository; hibernate otherwise. */
  host?: Host;
}

/** Where a persistence.xml scans for entities: the module that holds it (src/main/resources and the like dropped). */
function unitRoot(xmlPath: string): string {
  const dir = xmlPath.replace(/(^|\/)META-INF\/persistence\.xml$/i, "").replace(/\/+$/, "");
  return dir.replace(/(^|\/)src\/(?:main|test)\/(?:resources|java)$/, "").replace(/(^|\/)src\/(?:main|test)$/, "");
}

class Scanner {
  readonly findings: Finding[] = [];
  readonly repositories: RepositoryLink[] = [];
  /** Interfaces that extend another type, by simple name, until every file is read (Spring Data). */
  private readonly interfaces = new Map<
    string,
    { path: string; fqn: string; file: RepositoryFile; iface: RepositoryInterface }[]
  >();
  private readonly javaFiles: string[] = [];
  readonly unindexed = new Map<string, UnindexedFile>();
  readonly descriptors: HbmDescriptor[] = [];
  /** Function prototypes of every header read: path -> name -> line. */
  readonly prototypes = new Map<string, Map<string, number>>();
  readonly stats = emptyStats();
  /** Hibernate mapping file -> the database graph the cfg files that list it give it (HIBERNATE_CONFIGS). */
  readonly hbmGraphs = new Map<string, string>();
  /** Every class that extends another one, with the procedure name it gives (Java profile). */
  private readonly classDecls: { path: string; decl: ClassDecl }[] = [];
  /** Mapped entity classes by simple name (and by JPA entity name). */
  private readonly entities = new Map<string, EntityInfo[]>();
  private readonly pendingAccesses: PendingAccess[] = [];
  private readonly units: JpaUnit[] = [];
  private readonly warned = new Set<string>();
  private readonly input: ScanInput;
  private readonly r: Resolver;

  constructor(input: ScanInput) {
    this.input = input;
    this.r = input.resolver;
  }

  private add(f: Finding): void {
    if (f.target.kind === "db") this.stats.names.resolved++;
    else this.stats.names.gaps++;
    this.findings.push(f);
  }

  private ignore(why: string): void {
    this.stats.names.ignored++;
    bump(this.stats.ignored, why);
  }

  /** The technical node that holds a line: the innermost method or function, else the file node. */
  private holder(line: number, tech: TechFile | null): Source | null {
    if (tech === null) return null;
    const s = innermost(tech, line, CALLABLE);
    if (s) {
      this.stats.technical.method_sources++;
      return { kind: "technical", key: s.key, type: s.type };
    }
    this.stats.technical.file_sources++;
    return { kind: "technical", key: tech.key, type: "file" };
  }

  private async techFile(path: string, withSymbols: boolean): Promise<TechFile | null> {
    let t: TechFile | null;
    if (withSymbols) t = await this.input.technical.symbols(path);
    else {
      const f = await this.input.technical.file(path);
      t = f === null ? null : { key: f.key, symbols: [], truncated: false };
    }
    if (t === null) this.stats.technical.files_missing++;
    else this.stats.technical.files_found++;
    return t;
  }

  private unindexedSource(
    path: string,
    language: string,
    bytes: Buffer,
    encoding: Encoding,
    fns: FunctionDef[],
    statements: number,
  ): Source {
    if (!this.unindexed.has(path)) {
      this.unindexed.set(path, {
        path,
        language,
        encoding,
        contentHash: sha256(bytes),
        functions: fns.map((f) => f.name),
        statements,
      });
    }
    return { kind: "unindexed", key: `file:${path}`, path };
  }

  /** One SQL name -> a finding, or a counted reason to ignore it. */
  private sqlFinding(
    n: SqlName,
    base: Omit<Finding, "target" | "operation" | "line" | "type">,
    line: number,
    plsql = false,
  ): void {
    const r = this.sqlTarget(n, plsql);
    if (typeof r === "string") this.ignore(r);
    else this.add({ ...base, type: "embedded_sql", target: r.target, operation: r.operation, line });
  }

  private sqlTarget(n: SqlName, plsql: boolean): { target: Target; operation: string } | string {
    const b = n.b ?? "";
    const sequenceCall = n.form === "dotted" && (b === "NEXTVAL" || b === "CURRVAL");
    const qualified = n.form === "column" || n.form === "implicit_column" || n.form === "dotted";
    if (qualified && PSEUDO_COLUMNS.has(b) && !sequenceCall) return "pseudo_column";
    const op = n.usage === "type_ref" || n.usage === "rowtype_ref" || n.usage === "other" ? "select" : n.usage;
    switch (n.form) {
      case "rel":
      case "rowtype":
        return { target: this.r.relation(n.a), operation: op };
      case "type_ref": {
        const t = n.b === null ? null : n.c === null ? this.r.column(n.a, n.b) : this.r.column(n.b, n.c);
        return t ? { target: t, operation: "select" } : "type_ref_not_a_column";
      }
      case "column": {
        const t = n.b === null ? null : this.r.column(n.a, n.b);
        return t ? { target: t, operation: op } : "column_of_unresolved_relation";
      }
      case "implicit_column": {
        const t = n.b === null ? null : this.r.columnIfExists(n.a, n.b);
        return t ? { target: t, operation: op } : "unqualified_name_not_a_column";
      }
      case "dotted": {
        const d = this.r.dotted(n.a, n.b, n.c, n.call);
        if (d) return d;
        // PACKAGE.MEMBER( in a PL/SQL block: a routine the schema read does not define (never a host variable).
        if (plsql && n.call && n.b !== null && n.c === null) {
          return {
            target: { kind: "unresolved", name: `${n.a}.${n.b}`, expected: "routine", reason: "unresolved_target" },
            operation: "call",
          };
        }
        return "dotted_name_not_in_schema";
      }
      case "call": {
        const t = this.r.routine(n.a);
        return t ? { target: t, operation: "call" } : "call_not_a_routine";
      }
      default:
        return `form_${n.form}`;
    }
  }

  async proc(path: string, bytes: Buffer, text: string, encoding: Encoding): Promise<void> {
    const src = readSource(text, "proc");
    const stmts = execSqlStatements(src);
    const fns = topLevelFunctions(src);
    const groups = literalGroups(src, "proc").filter(
      (g) => looksLikeSql(g.value) && !stmts.some((s) => s.start <= g.start && g.start < s.end),
    );
    if (stmts.length === 0 && groups.length === 0) return;
    this.stats.files.proc++;
    // When the technical graph holds the file (CodeGraph read it through the Pro*C bridge of producers/codegraph, the
    // node keeps the .pc path and the shadow keeps its line numbers), a statement hangs on the function whose lines
    // contain it, else on the file node. Without a node for the file, on an unindexed_file gap as before.
    const tech = await this.techFile(path, true);
    if (tech === null) {
      this.stats.files.proc_unindexed++;
      this.stats.exec_sql.in_unindexed_files += stmts.length;
    }
    const fnAt = (line: number) => fns.find((f) => f.line <= line && line <= f.endLine)?.name ?? null;
    const sourceAt = async (line: number): Promise<Source> =>
      this.holder(line, tech) ?? this.unindexedSource(path, "pro*c", bytes, encoding, fns, stmts.length);
    for (const s of stmts) {
      this.stats.exec_sql.statements++;
      bump(this.stats.exec_sql.by_verb, s.verb || "?");
      const names = sqlNames(s.text, false);
      if (names.length > 0) this.stats.exec_sql.with_names++;
      for (const n of names) {
        const line = s.line + n.line - 1;
        const source = await sourceAt(line);
        this.sqlFinding(
          n,
          { source, path, guess: false, host: "proc", fn: fnAt(line), dynamic: false },
          line,
          s.verb === "EXECUTE",
        );
      }
    }
    for (const g of groups) await this.literal(path, g, "proc", (line) => sourceAt(line), fnAt);
  }

  private async literal(
    path: string,
    g: LiteralGroup,
    host: Host,
    sourceAt: (line: number) => Promise<Source>,
    fnAt: (line: number) => string | null,
  ): Promise<void> {
    this.stats.literals.sql_groups++;
    const complete = isStatement(g.value) && !hasPlaceholder(g.value) && !g.concatenated && !endsOpen(g.value);
    if (complete) this.stats.literals.statements++;
    else this.stats.literals.fragments++;
    for (const n of sqlNames(g.value)) {
      const line = groupLine(g, lineOffset(g.value, n.line));
      const source = await sourceAt(line);
      this.sqlFinding(
        n,
        {
          source,
          path,
          guess: !complete,
          ...(complete ? {} : { why: "a fragment of SQL assembled at run time" }),
          host,
          fn: fnAt(line),
          dynamic: !complete,
        },
        line,
      );
    }
  }

  async code(
    path: string,
    bytes: Buffer,
    text: string,
    encoding: Encoding,
    language: Language,
    hql: ReadonlySet<number> = new Set(),
  ): Promise<void> {
    const java = this.input.profile === "java";
    if (!/\b(FROM|INTO|UPDATE|DELETE|JOIN)\b/i.test(text) && !(java && /\bcall\s+\w/i.test(text))) return;
    const src = readSource(text, language);
    // The HQL the entity access reader took is not SQL: it names entities, and the mappings give the tables.
    const groups = literalGroups(src, language).filter(
      (g) =>
        !hql.has(g.start) && !g.inAnnotation && (looksLikeSql(g.value) || (java && procedureCall(g.value) !== null)),
    );
    if (groups.length === 0) return;
    this.stats.files.code_with_sql++;
    const tech = await this.techFile(path, true);
    const host: Host =
      language === "java"
        ? /createNativeQuery|NamedNativeQuery/.test(text)
          ? "jpa_native"
          : "jdbc"
        : /\bocci\b/i.test(text)
          ? "occi"
          : /\b(SQLExecDirect|SQLPrepare)\b/.test(text)
            ? "odbc"
            : "other";
    const fns = tech === null ? topLevelFunctions(src) : [];
    const sourceAt = async (line: number): Promise<Source> =>
      this.holder(line, tech) ??
      this.unindexedSource(path, language === "java" ? "java" : "c++", bytes, encoding, fns, 0);
    const fnAt = (line: number) =>
      tech === null ? (fns.find((f) => f.line <= line && line <= f.endLine)?.name ?? null) : null;
    for (const g of groups) {
      if (!java) {
        await this.literal(path, g, host, sourceAt, fnAt);
        continue;
      }
      // The Java profile says the host by the call the SQL is passed to: a Hibernate session, JPA, or JDBC.
      const call = /([A-Za-z_]\w*)\s*\(\s*$/.exec(src.code.slice(Math.max(0, g.start - 120), g.start))?.[1] ?? "";
      // HQL and JPQL name entities, not tables: the statements the entity access reader did not take (a named
      // query, a text that names no entity) are counted and left alone.
      if (call === "createQuery" || call === "createNamedQuery") {
        this.ignore("hql_or_jpql_query");
        continue;
      }
      const hibernate = /\bimport\s+org\.hibernate\./.test(text);
      const javaHost: Host =
        call === "createSQLQuery" || (call === "createNativeQuery" && hibernate)
          ? "hibernate"
          : call === "createNativeQuery"
            ? "jpa_native"
            : "jdbc";
      const proc = procedureCall(g.value);
      if (proc !== null) await this.procedure(path, g, proc, sourceAt, fnAt);
      else await this.literal(path, g, javaHost, sourceAt, fnAt);
    }
  }

  /** A JDBC call escape ({call PKG.PROC(?)}) or CALL statement: embedded_sql of operation call to the routine. */
  private async procedure(
    path: string,
    g: LiteralGroup,
    name: string,
    sourceAt: (line: number) => Promise<Source>,
    fnAt: (line: number) => string | null,
  ): Promise<void> {
    this.stats.literals.sql_groups++;
    this.stats.literals.procedure_calls++;
    await this.procedureLink(path, g.line, name, await sourceAt(g.line), fnAt(g.line));
  }

  private async procedureLink(
    path: string,
    line: number,
    name: string,
    source: Source,
    fn: string | null,
  ): Promise<void> {
    const parts = name.toUpperCase().split(".");
    const resolved =
      parts.length === 1
        ? (() => {
            const t = this.r.routine(parts[0] as string);
            return t ? { target: t, operation: "call" } : null;
          })()
        : this.r.dotted(parts[0] as string, parts[1] ?? null, parts[2] ?? null, true);
    const target: Target = resolved?.target ?? {
      kind: "unresolved",
      name: name.toUpperCase(),
      expected: "routine",
      reason: "unresolved_target",
    };
    this.add({
      type: "embedded_sql",
      source,
      target,
      path,
      line,
      guess: false,
      operation: "call",
      host: "jdbc",
      fn,
      dynamic: false,
    });
  }

  /** Java profile: the classes of a file that extend another one, kept until every file is read. */
  collectClasses(path: string, text: string): void {
    const methods = this.input.procedureNameMethods ?? DEFAULT_PROCEDURE_NAME_METHODS;
    for (const decl of readClassDeclarations(text, methods)) this.classDecls.push({ path, decl });
  }

  /**
   * Java profile: a class that reaches a procedure base class (Spring's StoredProcedure, or an application helper
   * named by PROCEDURE_BASE_CLASSES) by at most five extends steps through the scanned classes calls the procedure it
   * names: in super(...) or setSql(...), or by the override of a name method (PROCEDURE_NAME_METHODS), its own or the
   * nearest ancestor's. embedded_sql of operation call from the class (the constructor is not a symbol of its own in
   * the technical graph). A name method that returns a concatenation gives a prefix: the routines that start with it.
   */
  async procedureClasses(): Promise<void> {
    const chains = procedureChains(this.classDecls, this.input.procedureBaseClasses ?? DEFAULT_PROCEDURE_BASE_CLASSES);
    const techs = new Map<string, TechFile | null>();
    for (const [entry, ancestors] of chains) {
      this.stats.files.procedure_classes++;
      const { path, decl } = entry;
      const naming = [entry, ...ancestors]
        .map((e) => ({ own: e === entry, name: e.decl.named ?? e.decl.method }))
        .find((x) => x.name !== null);
      if (naming === undefined || naming.name === null) {
        this.ignore("procedure_class_without_literal_name");
        continue;
      }
      if (!techs.has(path)) techs.set(path, await this.techFile(path, true));
      const node = techs.get(path)?.symbols.find((s) => s.type === "class" && s.name === decl.name);
      if (!node) {
        this.ignore("procedure_class_without_technical_node");
        continue;
      }
      // The line of the name when this class writes it; the class line when an ancestor of another file does.
      const line = naming.own ? naming.name.line : decl.line;
      const source: Source = { kind: "technical", key: node.key, type: "class" };
      if ("prefix" in naming.name && naming.name.prefix) {
        this.add({
          type: "embedded_sql",
          source,
          target: this.r.routineByPrefix(naming.name.value),
          path,
          line,
          guess: true,
          why: `the name method of ${decl.name} returns a concatenation: only its prefix ${naming.name.value} is known`,
          operation: "call",
          host: "jdbc",
          fn: null,
          dynamic: true,
        });
      } else {
        await this.procedureLink(path, line, naming.name.value, source, null);
      }
    }
  }

  /** Where a persistence.xml puts the entities: the units JPA_UNITS names (the others keep JPA_GRAPH). */
  /**
   * The physical naming strategy of the repository, for the default table names: Spring Boot's (snake_case) when a
   * build file depends on Spring Boot, unless a configuration file sets the standard one; a configured strategy wins.
   * One decision for the whole repository.
   */
  readNaming(files: readonly string[]): void {
    const read = (f: string) => readFileSync(join(this.input.codebase, f), "utf8");
    const boot = files.find((f) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/.test(f) && /spring-boot/.test(read(f)));
    if (boot !== undefined) this.stats.jpa_naming = { naming: "snake_case", why: `Spring Boot in ${boot}` };
    for (const f of files.filter((x) => /(^|\/)application[^/]*\.(properties|ya?ml)$/.test(x))) {
      const line = read(f)
        .split("\n")
        .find((l) => /physical[-_.]?(naming[-_.]?)?strategy/i.test(l) && !/^\s*#/.test(l));
      if (line === undefined) continue;
      if (/PhysicalNamingStrategyStandardImpl/.test(line))
        this.stats.jpa_naming = { naming: "class_name", why: `standard physical naming strategy set in ${f}` };
      else if (/CamelCaseToUnderscores|SpringPhysicalNamingStrategy/.test(line))
        this.stats.jpa_naming = { naming: "snake_case", why: `Spring physical naming strategy set in ${f}` };
      return;
    }
  }

  assignUnits(files: readonly string[]): void {
    const wanted = this.input.jpaUnits ?? [];
    if (wanted.length === 0) return;
    for (const u of wanted) this.r.inGraph(u.graph);
    const found = new Set<string>();
    for (const f of files.filter(isPersistenceXml)) {
      for (const unit of readPersistenceUnits(readFileSync(join(this.input.codebase, f), "utf8"))) {
        const configured = wanted.find((w) => w.unit === unit.name);
        if (configured === undefined) {
          this.stats.warnings.push(`${f}: the persistence unit ${unit.name} is not in JPA_UNITS`);
          continue;
        }
        found.add(unit.name);
        this.units.push({
          name: unit.name,
          graph: configured.graph,
          classes: new Set(unit.classes),
          scanDir: unit.excludeUnlisted ? null : unitRoot(f),
        });
      }
    }
    for (const w of wanted) {
      if (!found.has(w.unit))
        this.stats.warnings.push(`JPA_UNITS: the unit ${w.unit} is in no persistence.xml of the codebase`);
    }
  }

  /** The graph of a JPA entity: the unit that lists it, else the nearest unit that scans it, else JPA_GRAPH. */
  private jpaResolver(path: string, fqn: string): Resolver {
    const listed = this.units.filter((u) => u.classes.has(fqn));
    let chosen = listed;
    if (chosen.length === 0) {
      const scanning = this.units.filter(
        (u) => u.scanDir !== null && (u.scanDir === "" || path.startsWith(`${u.scanDir}/`)),
      );
      const deepest = Math.max(-1, ...scanning.map((u) => (u.scanDir as string).length));
      chosen = scanning.filter((u) => (u.scanDir as string).length === deepest);
    }
    const graphs = [...new Set(chosen.map((u) => u.graph))];
    if (graphs.length > 1 && !this.warned.has(fqn)) {
      this.warned.add(fqn);
      this.stats.warnings.push(
        `${fqn} belongs to the persistence units ${chosen.map((u) => u.name).join(", ")}, of ${graphs.length} graphs: it stays in ${graphs[0]}`,
      );
    }
    const graph = graphs[0] ?? this.input.jpaGraph ?? null;
    return graph === null ? this.r : this.r.inGraph(graph);
  }

  private register(names: readonly string[], info: EntityInfo): void {
    for (const name of new Set(names)) {
      const list = this.entities.get(name) ?? [];
      if (!list.some((e) => e.fqn === info.fqn)) list.push(info);
      this.entities.set(name, list);
    }
  }

  /**
   * Java profile: the calls of a file that reach an entity (see entities.ts), kept with their technical source until
   * the mappings are all read. Returns the offsets of the string literals that were read as HQL.
   */
  async entityAccesses(path: string, bytes: Buffer, text: string, encoding: Encoding): Promise<ReadonlySet<number>> {
    const file = readEntityAccesses(text);
    if (file.calls.length === 0) return file.hqlLiterals;
    const tech = await this.techFile(path, true);
    for (const call of file.calls) {
      const source = this.holder(call.line, tech) ?? this.unindexedSource(path, "java", bytes, encoding, [], 0);
      this.pendingAccesses.push({ path, source, file, call });
    }
    return file.hqlLiterals;
  }

  /** The mapped entity a name designates in a file: one, none, or several that the imports do not tell apart. */
  private lookup(
    name: string,
    file: Pick<EntityAccessFile, "pkg" | "imports" | "wildcards">,
  ): { info: EntityInfo } | { none: true } | { several: EntityInfo[] } {
    const simple = name.slice(name.lastIndexOf(".") + 1);
    let found = this.entities.get(simple) ?? [];
    if (name.includes(".")) found = found.filter((e) => e.fqn === name);
    if (found.length > 1) {
      const imported = file.imports.get(simple);
      const narrow = (keep: (e: EntityInfo) => boolean) => {
        const kept = found.filter(keep);
        if (kept.length > 0) found = kept;
        return kept.length > 0;
      };
      if (imported === undefined || !narrow((e) => e.fqn === imported)) {
        if (file.pkg === null || !narrow((e) => e.fqn === `${file.pkg}.${simple}`)) {
          narrow((e) => file.wildcards.some((w) => e.fqn === `${w}.${simple}`));
        }
      }
    }
    if (found.length === 0) return { none: true };
    return found.length === 1 ? { info: found[0] as EntityInfo } : { several: found };
  }

  /** Every entity access, once the mappings (Hibernate files and JPA entities) are known. */
  resolveEntityAccesses(): void {
    for (const pa of this.pendingAccesses) {
      const { call } = pa;
      // A repository's @Query is counted with Spring Data, not as a call on a session.
      const counted = pa.host !== "jpql";
      if (counted) this.stats.entity_accesses.calls++;
      const done = new Set<string>();
      const emit = (name: string, file: PendingAccess["file"], operation: string): EntityInfo | null => {
        const hit = this.lookup(name, file);
        const simple = name.slice(name.lastIndexOf(".") + 1);
        const dynamic = call.kind === "hql" && call.concatenated;
        let target: Target;
        let why: string | undefined;
        let info: EntityInfo | null = null;
        if ("info" in hit) {
          info = hit.info;
          if (info.table === null) {
            this.ignore("entity_without_table");
            return info;
          }
          target = info.resolver.mappedRelation(info.table);
          why = [
            info.defaulted ?? undefined,
            dynamic ? "HQL assembled at run time: only its literal parts are read" : undefined,
          ]
            .filter(Boolean)
            .join("; ");
        } else {
          if (counted) this.stats.entity_accesses.unmapped++;
          const candidates = "several" in hit ? hit.several.map((e) => e.fqn).sort() : undefined;
          target = {
            kind: "unresolved",
            name: simple,
            expected: "relation",
            reason: candidates ? "ambiguity" : "unresolved_target",
            entity: true,
            ...(candidates ? { candidates } : {}),
            detail: candidates
              ? `${simple} is the name of several mapped entity classes (${candidates.join(", ")}) and the file does not say which`
              : `${simple} is used as an entity class, and no Hibernate mapping (.hbm.xml) or @Entity class of the codebase maps it to a table`,
          };
          why = dynamic ? "HQL assembled at run time: only its literal parts are read" : undefined;
        }
        const key = `${target.kind === "db" ? target.key : target.name}|${operation}`;
        if (done.has(key)) return info;
        done.add(key);
        this.add({
          type: "embedded_sql",
          source: pa.source,
          target,
          path: pa.path,
          line: call.line,
          guess: why !== undefined && why !== "",
          ...(why ? { why } : {}),
          operation,
          host: pa.host ?? "hibernate",
          fn: null,
          dynamic,
          statement: call.statement,
        });
        return info;
      };
      if (call.kind === "entity") {
        emit(call.entity, pa.file, call.operation);
        continue;
      }
      if (counted) this.stats.entity_accesses.hql++;
      const aliases = new Map<string, EntityInfo | null>();
      const named = new Set<string>();
      for (const op of call.ops) {
        if (op.kind === "entity") {
          named.add(op.name.slice(op.name.lastIndexOf(".") + 1));
          const info = emit(op.name, pa.file, op.write ?? "select");
          if (op.alias !== null) aliases.set(op.alias, info);
          continue;
        }
        let cur = aliases.get(op.path[0] as string) ?? null;
        for (const prop of op.path.slice(1)) {
          if (cur === null) break;
          const target = cur.associations.get(prop);
          if (target === undefined) {
            this.ignore("hql_join_unknown_association");
            cur = null;
            break;
          }
          cur = emit(target, { pkg: cur.pkg, imports: new Map(), wildcards: [] }, "select");
        }
        if (cur === null && !aliases.has(op.path[0] as string)) this.ignore("hql_join_unknown_alias");
        if (op.alias !== null) aliases.set(op.alias, cur);
      }
      if (call.typed !== null && !named.has(call.typed.slice(call.typed.lastIndexOf(".") + 1))) {
        emit(call.typed, pa.file, "select");
      }
    }
  }

  /** Java profile: the interfaces of a file that extend a type, kept until every file is read (Spring Data). */
  collectInterfaces(path: string, text: string): void {
    this.javaFiles.push(path);
    if (!/\binterface\b[^{;]*\bextends\b/.test(text)) return;
    const file = readRepositoryFile(text);
    for (const iface of file.interfaces) {
      const fqn = file.pkg === null ? iface.name : `${file.pkg}.${iface.name}`;
      const list = this.interfaces.get(iface.name) ?? [];
      list.push({ path, fqn, file, iface });
      this.interfaces.set(iface.name, list);
    }
  }

  /** The one interface of the codebase a simple name designates in a file (imports, then package, then wildcards). */
  private interfaceNamed<T extends { fqn: string }>(found: readonly T[], name: string, names: JavaFileNames): T | null {
    if (found.length <= 1) return found[0] ?? null;
    const simple = name.slice(name.lastIndexOf(".") + 1);
    const pick = (keep: (x: T) => boolean) => found.filter(keep);
    for (const kept of [
      pick((x) => x.fqn === (name.includes(".") ? name : names.imports.get(simple))),
      pick((x) => names.pkg !== null && x.fqn === `${names.pkg}.${simple}`),
      pick((x) => names.wildcards.some((w) => x.fqn === `${w}.${simple}`)),
    ]) {
      if (kept.length === 1) return kept[0] as T;
    }
    return null;
  }

  /**
   * The Spring Data base an interface reaches through its extends list, directly or through interfaces of the code
   * (at most five steps), with the entity type its arguments give: a type parameter of a base interface is replaced
   * by the argument the extending interface passes.
   */
  private springBase(
    entry: { file: RepositoryFile; iface: RepositoryInterface },
    depth = 0,
  ): { base: string; store: "jpa" | "mongo"; entity: string } | null {
    for (const ext of entry.iface.extends) {
      const store = SPRING_BASES[ext.name];
      if (store !== undefined) return { base: ext.name, store, entity: ext.args[0] ?? "" };
      if (depth >= 5) continue;
      const parent = this.interfaceNamed(this.interfaces.get(ext.name) ?? [], ext.name, entry.file);
      if (parent === null) continue;
      const r = this.springBase(parent, depth + 1);
      if (r === null) continue;
      const k = parent.iface.typeParams.indexOf(r.entity);
      return { ...r, entity: k >= 0 ? (ext.args[k] ?? r.entity) : r.entity };
    }
    return null;
  }

  /**
   * Java profile, after the mappings: each Spring Data repository manages its entity (manages_entity, from the
   * interface to the entity class); each method it declares reaches the entity's table (embedded_sql of host
   * spring_data for a derived query or a CRUD method, jpql or jpa_native for a @Query); each call to a method it
   * inherits is a calls_repository from the calling method to the interface, since the technical graph has no node
   * for an inherited method and leaves the call unresolved.
   */
  async springData(): Promise<void> {
    const st = this.stats.spring_data;
    const repos = new Map<string, Repository[]>();
    const keys = new Map<Repository, string | null>();
    for (const list of this.interfaces.values()) {
      for (const entry of list) {
        const b = this.springBase(entry);
        if (b === null || b.entity === "") continue;
        if (entry.iface.typeParams.includes(b.entity)) {
          st.base_interfaces++;
          continue;
        }
        if (b.store === "mongo") {
          st.mongo_repositories++;
          continue;
        }
        st.repositories++;
        const repo: Repository = { path: entry.path, fqn: entry.fqn, names: entry.file, iface: entry.iface, ...b };
        const rl = repos.get(repo.iface.name) ?? [];
        rl.push(repo);
        repos.set(repo.iface.name, rl);
        keys.set(repo, await this.repository(repo));
      }
    }
    if (repos.size === 0) return;
    const types = new Set(repos.keys());
    const mention = new RegExp(`\\b(?:${[...types].flatMap((t) => [t, variableNameOf(t)]).join("|")})\\b`);
    for (const path of this.javaFiles) {
      const text = decode(readFileSync(join(this.input.codebase, path))).text;
      if (!mention.test(text)) continue;
      const calls = readRepositoryCalls(text, types);
      if (calls.length === 0) continue;
      const names = readRepositoryFile(text);
      let tech: TechFile | null | undefined;
      for (const call of calls) {
        const repo = this.interfaceNamed(repos.get(call.type) ?? [], call.type, names);
        if (repo === null) {
          this.ignore("repository_call_type_not_told_apart");
          continue;
        }
        if (repo.iface.methods.some((m) => m.name === call.method)) {
          st.declared_calls++;
          continue;
        }
        const key = keys.get(repo) ?? null;
        if (key === null) {
          this.ignore("repository_without_technical_node");
          continue;
        }
        if (tech === undefined) tech = await this.techFile(path, true);
        const source = this.holder(call.line, tech);
        if (source === null || source.kind !== "technical") {
          this.ignore("repository_call_without_technical_node");
          continue;
        }
        st.inherited_calls++;
        if (call.guessed) st.guessed_calls++;
        this.repositories.push({
          type: "calls_repository",
          source: { key: source.key, type: source.type },
          target: { key, type: "interface" },
          path,
          line: call.line,
          guess: call.guessed,
          ...(call.guessed
            ? { why: `${call.variable} is not declared in the file: its type ${call.type} is guessed from its name` }
            : {}),
          method: call.method,
          operations: meaningOf(call.method)?.operations ?? [],
        });
      }
    }
  }

  /** One repository: its manages_entity link and its declared methods. The key of its interface node, or null. */
  private async repository(repo: Repository): Promise<string | null> {
    const st = this.stats.spring_data;
    const tech = await this.techFile(repo.path, true);
    const node = tech?.symbols.find((s) => s.type === "interface" && s.name === repo.iface.name) ?? null;
    if (node === null || tech === null) {
      this.ignore("repository_without_technical_node");
      return null;
    }
    const hit = this.lookup(repo.entity.replace(/<.*$/, ""), repo.names);
    const info = "info" in hit ? hit.info : null;
    if (info === null) this.ignore("repository_entity_not_mapped");
    else if (info.classKey === null) this.ignore("repository_entity_without_technical_node");
    else {
      this.repositories.push({
        type: "manages_entity",
        source: { key: node.key, type: node.type },
        target: { key: info.classKey, type: "class" },
        path: repo.path,
        line: repo.iface.line,
        guess: false,
        entity: info.fqn,
        base: repo.base,
      });
    }
    for (const m of repo.iface.methods) {
      st.declared_methods++;
      if (m.hasBody) {
        this.ignore("repository_default_method");
        continue;
      }
      const source = this.holder(m.line, tech);
      if (source === null || source.kind !== "technical" || source.type === "file") {
        this.ignore("repository_method_without_technical_node");
        continue;
      }
      if (m.query !== null) {
        st.queries++;
        if (m.query.native) {
          st.native_queries++;
          await this.literal(
            repo.path,
            m.query.group,
            "jpa_native",
            async () => source,
            () => null,
          );
          continue;
        }
        const ops = readHql(m.query.text);
        if (ops.length === 0) {
          this.ignore("jpql_without_entity");
          continue;
        }
        this.pendingAccesses.push({
          path: repo.path,
          source,
          file: repo.names,
          call: {
            kind: "hql",
            ops,
            typed: null,
            concatenated: m.query.group.concatenated,
            call: "@Query",
            line: m.line,
            statement: m.query.text.replace(/\s+/g, " ").trim().slice(0, 240),
          },
          host: "jpql",
        });
        continue;
      }
      const meaning = meaningOf(m.name);
      if (meaning === null) {
        this.ignore("repository_method_not_derived");
        continue;
      }
      if (info === null || info.table === null) continue;
      if (meaning.derived) st.derived_queries++;
      const what = `${repo.iface.name}.${m.name}: ${meaning.derived ? "a derived query" : "a Spring Data method"} on ${info.fqn}`;
      for (const operation of meaning.operations) {
        this.add({
          type: "embedded_sql",
          source,
          target: info.resolver.mappedRelation(info.table),
          path: repo.path,
          line: m.line,
          guess: info.defaulted !== null,
          ...(info.defaulted !== null ? { why: info.defaulted } : {}),
          operation,
          host: "spring_data",
          fn: null,
          dynamic: false,
          statement: what,
        });
      }
      // The columns of a derived query follow Spring's naming rule (property -> column): a hypothesis, and only
      // when the database graph has the column (a missing one would be noise, not a gap the code shows).
      for (const prop of meaning.properties) {
        const candidates = info.columns.get(prop) ?? defaultColumnNames(prop);
        const t = candidates.map((c) => info.resolver.columnIfExists(info.table as string, c)).find((x) => x !== null);
        if (!t) continue;
        this.add({
          type: "embedded_sql",
          source,
          target: t,
          path: repo.path,
          line: m.line,
          guess: true,
          why: `derived query ${m.name}: the column of property ${prop} by the naming rule of Spring Data and JPA`,
          operation: meaning.operations[0] as string,
          host: "spring_data",
          fn: null,
          dynamic: false,
          statement: what,
        });
      }
    }
    return node.key;
  }

  /** The resolver of a mapping file: the graph its cfg gives it, else every graph (no HIBERNATE_CONFIGS). */
  private hbmResolver(path: string): Resolver {
    if ((this.input.hibernateConfigs ?? []).length === 0) return this.r;
    const listed = this.hbmGraphs.get(path);
    if (listed !== undefined) return this.r.inGraph(listed);
    const first = this.r.graphs[0] as string;
    this.stats.warnings.push(
      `${path} is listed by no Hibernate cfg of HIBERNATE_CONFIGS: its mappings are resolved in ${first}, the first database graph`,
    );
    return this.r.inGraph(first);
  }

  /** Reads the cfg files of HIBERNATE_CONFIGS: which graph each mapping file they list belongs to. */
  assignMappings(files: readonly string[]): void {
    for (const cfg of this.input.hibernateConfigs ?? []) {
      this.r.inGraph(cfg.graph);
      const resources = readHibernateCfg(readFileSync(join(this.input.codebase, cfg.path), "utf8"));
      let found = 0;
      for (const res of resources) {
        for (const f of files.filter((f) => isHbm(f) && (f === res || f.endsWith(`/${res}`)))) {
          found++;
          const had = this.hbmGraphs.get(f);
          if (had === undefined) this.hbmGraphs.set(f, cfg.graph);
          else if (had !== cfg.graph) {
            this.stats.warnings.push(
              `${f} is listed by cfg files of two graphs (${had}, ${cfg.graph}): it stays in ${had}`,
            );
          }
        }
      }
      if (found < resources.length) {
        this.stats.warnings.push(
          `${cfg.path} lists ${resources.length} mapping resources, ${found} found in the codebase`,
        );
      }
    }
  }

  /** Hibernate mapping files: class to table, id and properties to columns, generators to sequences. */
  async hbm(path: string, bytes: Buffer, text: string, encoding: Encoding, files: readonly string[]): Promise<void> {
    const classes = readHbm(text);
    if (classes.length === 0) return;
    this.stats.files.hbm++;
    const r = this.hbmResolver(path);
    const d: HbmDescriptor = { path, contentHash: sha256(bytes), encoding, classes: [], mappings: 0 };
    for (const c of classes) {
      const simple = c.name.slice(c.name.lastIndexOf(".") + 1);
      const info: EntityInfo = {
        fqn: c.name,
        pkg: c.name.includes(".") ? c.name.slice(0, c.name.lastIndexOf(".")) : null,
        table: c.entityTable,
        defaulted: null,
        resolver: r,
        associations: new Map(c.associations.map((a) => [a.name, a.target])),
        classKey: null,
        columns: new Map(c.properties.map((p) => [p.name, [p.column]])),
      };
      this.register([simple], info);
      const suffix = `/${c.name.replace(/\./g, "/")}.java`;
      const javaPath = files.find((f) => f.endsWith(suffix) || f === suffix.slice(1)) ?? null;
      const tech = javaPath === null ? null : await this.techFile(javaPath, true);
      const node =
        tech?.symbols.find((s) => s.type === "class" && s.name === simple && s.qualifiedName.endsWith(`::${simple}`)) ??
        null;
      info.classKey ??= node?.key ?? null;
      d.classes.push({
        fqn: c.name,
        table: c.table,
        techKey: node?.key ?? null,
        techType: node?.type ?? null,
        properties: c.properties.map((p) => p.name).sort(),
      });
      if (c.table !== null) d.mappings++;
      d.mappings += c.properties.length;
      if (node === null || tech === null) {
        this.ignore("hbm_class_without_technical_node");
        continue;
      }
      const classSource: Source = { kind: "technical", key: node.key, type: node.type };
      if (c.table === null) {
        this.ignore("hbm_class_without_table");
        continue;
      }
      const relation = r.mappedRelation(c.table);
      this.add({
        type: "row_mapping",
        source: classSource,
        target: relation,
        path,
        line: c.line,
        guess: false,
        viaConfig: true,
        mapping: { mechanism: "hibernate_mapping", mappedName: c.table, defaulted: false },
      });
      for (const p of c.properties) {
        const field = tech.symbols.find(
          (s) => s.type === "field" && s.name === p.name && s.qualifiedName.endsWith(`::${simple}::${p.name}`),
        );
        const source: Source = field ? { kind: "technical", key: field.key, type: "field" } : classSource;
        if (p.sequence) {
          this.add({
            type: "row_mapping",
            source,
            target: r.sequence(p.sequence),
            path,
            line: p.line,
            guess: false,
            viaConfig: true,
            mapping: { mechanism: "hibernate_mapping", mappedName: p.sequence, defaulted: false },
          });
        }
        const target = r.column(c.table, p.column);
        if (target === null) {
          this.ignore("hbm_column_of_unresolved_table");
          continue;
        }
        this.add({
          type: "row_mapping",
          source,
          target,
          path,
          line: p.line,
          guess: p.defaulted,
          ...(p.defaulted ? { why: `no column for ${p.name}: ${p.column} is Hibernate's default name` } : {}),
          viaConfig: true,
          mapping: { mechanism: "hibernate_mapping", mappedName: p.column, defaulted: p.defaulted },
        });
      }
    }
    this.descriptors.push(d);
  }

  async constHeader(path: string, text: string): Promise<void> {
    const h = readConstHeader(path, text);
    if (h.constants.length === 0) return;
    this.stats.files.const_headers++;
    const tech = await this.techFile(path, false);
    if (tech === null) {
      for (const _ of h.constants) this.ignore("header_without_technical_node");
      return;
    }
    const relation = h.relations.find((r) => this.r.relationName(r) !== null) ?? h.relations[0] ?? null;
    bump(this.stats.ignored, "const_define_not_a_column", h.ignored);
    for (const c of h.constants) {
      const col = c.columns[0] as string;
      if (relation === null) {
        this.ignore("header_without_relation");
        continue;
      }
      const a = this.r.attributedColumn(relation, col);
      this.add({
        type: "header_constant",
        source: { kind: "technical", key: tech.key, type: "file" },
        target: a.target,
        path,
        line: c.line,
        guess: a.guess,
        ...(a.guess
          ? { why: `${col} is not a column of ${relation}; the only relation that has it is another one` }
          : {}),
        constant: { name: c.name, value: c.value, role: c.role },
      });
    }
  }

  async dbHeader(path: string, text: string): Promise<void> {
    const h = readDbHeader(text);
    if (h.relation === null && h.keys.length === 0 && h.enums.length === 0) return;
    this.stats.files.db_headers++;
    const tech = await this.techFile(path, h.enums.length > 0);
    if (tech === null) {
      this.ignore("header_without_technical_node");
      return;
    }
    const fileSource: Source = { kind: "technical", key: tech.key, type: "file" };
    if (h.relation && h.relation.value.trim() === "") {
      // TABLE_X "": the class runs its own query, so its keys and row positions name no single relation.
      this.ignore("db_header_with_empty_table");
      return;
    }
    const tableName = h.relation?.value.toUpperCase() ?? null;
    if (h.relation) {
      this.add({
        type: "header_constant",
        source: fileSource,
        target: this.r.mappedRelation(tableName as string),
        path,
        line: h.relation.line,
        guess: false,
        constant: { name: h.relation.name, value: h.relation.value, role: "relation_name" },
      });
    }
    for (const k of h.keys) {
      const relation = tableName ?? k.name.replace(/^CLE_/, "").toUpperCase();
      for (const col of k.columns) {
        const a = this.r.attributedColumn(relation, col);
        this.add({
          type: "header_constant",
          source: fileSource,
          target: a.target,
          path,
          line: k.line,
          guess: a.guess,
          ...(a.guess ? { why: `${col} is not a column of ${relation}` } : {}),
          constant: { name: k.name, value: k.value, role: "key_columns" },
        });
      }
    }
    for (const e of h.enums) {
      const relation = tableName ?? e.relation;
      const enumNode = tech.symbols.find((s) => s.type === "enum" && s.name === e.name);
      if (!enumNode) {
        this.ignore("ntuple_enum_without_technical_node");
        continue;
      }
      this.add({
        type: "row_mapping",
        source: { kind: "technical", key: enumNode.key, type: "enum" },
        target: this.r.mappedRelation(relation),
        path,
        line: e.line,
        guess: false,
        mapping: { mechanism: "ntuple_enum", mappedName: e.name, defaulted: false },
      });
      const members = new Map<string, TechSymbol>();
      for (const s of tech.symbols) {
        if (s.type === "enum_member" && s.qualifiedName.startsWith(`${e.name}::`)) members.set(s.name, s);
      }
      for (const m of e.members) {
        const col = m.name.toUpperCase();
        if (ROWID.test(col)) {
          this.ignore("ntuple_rowid_position");
          continue;
        }
        const node =
          members.get(m.name) ??
          (tech.truncated ? await this.input.technical.node(`enum_member:${path}#${e.name}::${m.name}`) : undefined);
        if (!node) {
          this.ignore("ntuple_member_without_technical_node");
          continue;
        }
        const a = this.r.attributedColumn(relation, col);
        this.add({
          type: "row_mapping",
          source: { kind: "technical", key: node.key, type: "enum_member" },
          target: a.target,
          path,
          line: m.line,
          guess: a.guess,
          ...(a.guess ? { why: `${col} is not a column of ${relation}` } : {}),
          mapping: { mechanism: "ntuple_enum", mappedName: m.name, defaulted: false },
        });
      }
    }
  }

  async hostStructHeader(path: string, text: string): Promise<void> {
    const h = readHostStructHeader(path, text);
    if (h.structs.length === 0) return;
    this.stats.files.host_struct_headers++;
    const tech = await this.techFile(path, true);
    if (tech === null) {
      this.ignore("header_without_technical_node");
      return;
    }
    const relation = h.relations.find((r) => this.r.relationName(r) !== null) ?? h.relations[0] ?? null;
    if (relation === null) return;
    for (const st of h.structs) {
      const node = tech.symbols.find((x) => x.type === "struct" && x.name === st.name);
      if (!node) {
        this.ignore("host_struct_without_technical_node");
        continue;
      }
      this.add({
        type: "row_mapping",
        source: { kind: "technical", key: node.key, type: "struct" },
        target: this.r.mappedRelation(relation),
        path,
        line: st.line,
        guess: false,
        mapping: { mechanism: "host_struct", mappedName: st.name, defaulted: false },
      });
    }
  }

  /** Headers whose prototypes name functions of unindexed files, once every file is read. */
  async declarations(): Promise<Declaration[]> {
    const definedIn = new Map<string, string[]>();
    for (const f of this.unindexed.values())
      for (const fn of f.functions) definedIn.set(fn, [...(definedIn.get(fn) ?? []), f.path]);
    const out: Declaration[] = [];
    for (const [path, protos] of this.prototypes) {
      const byFile = new Map<string, { functions: string[]; line: number }>();
      for (const [fn, line] of protos) {
        for (const file of definedIn.get(fn) ?? []) {
          const d = byFile.get(file) ?? { functions: [], line };
          d.functions.push(fn);
          d.line = Math.min(d.line, line);
          byFile.set(file, d);
        }
      }
      if (byFile.size === 0) continue;
      const tech = await this.input.technical.file(path);
      if (tech === null) {
        this.ignore("declaring_header_without_technical_node");
        continue;
      }
      for (const [file, d] of [...byFile].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
        out.push({ header: { key: tech.key, path }, file, functions: d.functions.sort(), line: d.line });
    }
    return out;
  }

  /**
   * The technical node of a C++ function: by its qualified name, the definition whose lines hold the access or start
   * nearest to it (overloads); else its file node. A node of another name that holds the line is never taken.
   */
  private cppSource(fn: CppFunction, line: number, tech: TechFile): Source {
    const wanted = fn.cls === null ? fn.name : `${fn.cls}::${fn.name}`;
    const same = tech.symbols.filter(
      (s) => CALLABLE.has(s.type) && (s.qualifiedName === wanted || s.qualifiedName.endsWith(`::${wanted}`)),
    );
    const holding = same.filter((s) => s.startLine <= line && line <= s.endLine);
    const near = (holding.length > 0 ? holding : same).sort(
      (a, b) => Math.abs(a.startLine - fn.line) - Math.abs(b.startLine - fn.line),
    )[0];
    if (near) {
      this.stats.technical.method_sources++;
      return { kind: "technical", key: near.key, type: near.type };
    }
    this.stats.technical.file_sources++;
    this.count("cpp_function_without_technical_node");
    return { kind: "technical", key: tech.key, type: "file" };
  }

  private count(why: string): void {
    const unread = this.stats.cpp_access?.unread;
    if (unread) bump(unread, why);
  }

  /** Pilot profile: C++ access classes and the methods that reach a table through them (cpp-access.ts). */
  async cppAccess(models: CppFileModel[]): Promise<void> {
    const r = cppAccessOf(models, this.input.cppAccess ?? DEFAULT_CPP_ACCESS, (name) => {
      const t = this.r.relation(name);
      return t.kind === "db" || t.reason === "ambiguity";
    });
    this.stats.cpp_access = {
      ...r.stats,
      accesses: r.accesses.length,
      guesses: r.accesses.filter((a) => a.guess).length,
    };
    for (const c of r.classes) {
      // The class node when the technical graph has one, else the method that returns the name.
      const header = await this.techFile(c.cls.path, true);
      const node = header?.symbols.find((s) => (s.type === "class" || s.type === "struct") && s.name === c.cls.name);
      let source: Source | null = node ? { kind: "technical", key: node.key, type: node.type } : null;
      if (source === null && c.method.cls === c.cls.name) {
        const tech = await this.techFile(c.method.unit.path, true);
        const method = tech ? this.cppSource(c.method, c.method.line, tech) : null;
        if (method?.kind === "technical" && method.type === "method") source = method;
      }
      if (source === null) {
        this.count("access_class_without_technical_node");
        continue;
      }
      for (const t of c.tables) {
        this.add({
          type: "row_mapping",
          source,
          target: this.r.mappedRelation(t.name),
          path: t.path,
          line: t.line,
          guess: c.tables.length > 1,
          ...(c.tables.length > 1 ? { why: `${c.cls.name} returns one of several table names` } : {}),
          mapping: { mechanism: "other", mappedName: t.name, defaulted: false },
        });
      }
    }
    for (const a of r.accesses) {
      const path = a.fn.unit.path;
      const tech = await this.techFile(path, true);
      if (tech === null) {
        this.count("cpp_file_without_technical_node");
        continue;
      }
      this.add({
        type: "embedded_sql",
        source: this.cppSource(a.fn, a.line, tech),
        target: this.r.relation(a.table),
        path,
        line: a.line,
        guess: a.guess,
        ...(a.why ? { why: a.why } : {}),
        operation: a.operation,
        host: "other",
        // The statement itself is built by the access template.
        dynamic: true,
        statement: a.statement.slice(0, 240),
      });
    }
  }

  async jpa(files: { path: string; classes: JpaClass[] }[]): Promise<void> {
    // The table of an entity is @Table(name), else its default: the entity name (@Entity(name), else the class name).
    // A default is a naming rule, not a name the code writes, so every link that rests on it is inference.
    // An @Embeddable's columns belong to the table of the entity that embeds it, with that table's provenance.
    if (this.input.jpaGraph) this.r.inGraph(this.input.jpaGraph);
    interface Mapped {
      table: string;
      /** Why the table is a guess, when it is the entity's default name. */
      defaulted: string | null;
      /** The graph of the entity: its persistence unit's (JPA_UNITS), else JPA_GRAPH, else every graph. */
      resolver: Resolver;
    }
    // The default name follows the repository's naming strategy; the other form is kept in the note, and wins when
    // only it is a relation of the schema read.
    const snake = this.stats.jpa_naming.naming === "snake_case";
    const entityTable = (path: string, c: JpaClass): Mapped => {
      const resolver = this.jpaResolver(path, c.pkg === null ? c.name : `${c.pkg}.${c.name}`);
      if (c.table !== null) return { table: c.table.toUpperCase(), defaulted: null, resolver };
      const plain = (c.entityName ?? c.name).toUpperCase();
      const snaked = (c.entityName ?? c.name).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
      let [table, other] = snake ? [snaked, plain] : [plain, snaked];
      if (resolver.relationName(table) === null && resolver.relationName(other) !== null)
        [table, other] = [other, table];
      // Plain JPA that keeps the class name keeps the note it always had.
      if (plain === snaked || (!snake && table === plain))
        return {
          table,
          defaulted: `no @Table on ${c.name}: the table ${table} is the entity's default name`,
          resolver,
        };
      return {
        table,
        defaulted:
          `no @Table on ${c.name}: the table ${table} is the entity's default name (${this.stats.jpa_naming.why}); ` +
          `${other} under the other naming strategy`,
        resolver,
      };
    };
    const tableOfEmbeddable = new Map<string, Mapped>();
    const jpaInfos = new Map<string, EntityInfo>();
    for (const f of files) {
      for (const c of f.classes) {
        if (c.kind !== "entity") continue;
        const mapped = entityTable(f.path, c);
        for (const fld of c.fields) if (fld.embeddedType) tableOfEmbeddable.set(fld.embeddedType, mapped);
        const info: EntityInfo = {
          fqn: c.pkg === null ? c.name : `${c.pkg}.${c.name}`,
          pkg: c.pkg,
          table: c.tableSchema ? `${c.tableSchema}.${mapped.table}` : mapped.table,
          defaulted: mapped.defaulted,
          resolver: mapped.resolver,
          associations: new Map(c.associations.map((a) => [a.name, a.target])),
          classKey: null,
          columns: new Map(
            c.fields.map((fld) => [
              fld.name,
              fld.column !== null ? [fld.column.toUpperCase()] : defaultColumnNames(fld.name),
            ]),
          ),
        };
        jpaInfos.set(`${f.path}\u0000${c.name}`, info);
        this.register([c.name, ...(c.entityName === null ? [] : [c.entityName])], info);
      }
    }
    for (const f of files) {
      this.stats.files.jpa++;
      const tech = await this.techFile(f.path, true);
      if (tech === null) {
        this.ignore("jpa_file_without_technical_node");
        continue;
      }
      for (const c of f.classes) {
        const classNode = tech.symbols.find((s) => s.type === "class" && s.name === c.name);
        const mapped = c.kind === "entity" ? entityTable(f.path, c) : (tableOfEmbeddable.get(c.name) ?? null);
        if (mapped === null) {
          this.ignore("embeddable_not_embedded");
          continue;
        }
        const { table, defaulted, resolver: r } = mapped;
        const info = jpaInfos.get(`${f.path}\u0000${c.name}`);
        if (info && classNode) info.classKey = classNode.key;
        if (c.kind === "entity" && classNode) {
          this.add({
            type: "row_mapping",
            source: { kind: "technical", key: classNode.key, type: "class" },
            target: r.mappedRelation(c.tableSchema ? `${c.tableSchema}.${table}` : table),
            path: f.path,
            line: c.line,
            guess: defaulted !== null,
            ...(defaulted !== null ? { why: defaulted } : {}),
            mapping: {
              mechanism: "jpa_entity",
              mappedName: c.table ?? c.entityName ?? c.name,
              defaulted: defaulted !== null,
            },
          });
        } else if (!classNode) this.ignore("jpa_class_without_technical_node");
        for (const fld of c.fields) {
          if (fld.embeddedType) continue;
          const node =
            tech.symbols.find(
              (s) => s.type === "field" && s.name === fld.name && s.qualifiedName.endsWith(`${c.name}::${fld.name}`),
            ) ??
            (tech.truncated && classNode
              ? await this.input.technical.node(`field:${classNode.key.slice("class:".length)}::${fld.name}`)
              : null);
          if (!node) {
            this.ignore("jpa_field_without_technical_node");
            continue;
          }
          const source: Source = { kind: "technical", key: node.key, type: "field" };
          if (fld.sequence) {
            this.add({
              type: "row_mapping",
              source,
              target: r.sequence(fld.sequence),
              path: f.path,
              line: fld.line,
              guess: false,
              mapping: { mechanism: "jpa_entity", mappedName: fld.sequence, defaulted: false },
            });
          }
          if (fld.column !== null) {
            const t = r.column(table, fld.column.toUpperCase());
            if (!t) {
              this.ignore("jpa_column_of_unresolved_table");
              continue;
            }
            this.add({
              type: "row_mapping",
              source,
              target: t,
              path: f.path,
              line: fld.line,
              guess: defaulted !== null,
              ...(defaulted !== null ? { why: defaulted } : {}),
              mapping: { mechanism: "jpa_entity", mappedName: fld.column, defaulted: false },
            });
            continue;
          }
          const hit = defaultColumnNames(fld.name)
            .map((n) => ({ n, t: r.columnIfExists(table, n) }))
            .find((x) => x.t !== null);
          if (!hit) {
            this.ignore("jpa_default_name_not_a_column");
            continue;
          }
          this.add({
            type: "row_mapping",
            source,
            target: hit.t as Target,
            path: f.path,
            line: fld.line,
            guess: true,
            why: `no @Column: ${hit.n} is the default name of field ${fld.name}${defaulted !== null ? `; ${defaulted}` : ""}`,
            mapping: { mechanism: "jpa_entity", mappedName: fld.name, defaulted: true },
          });
        }
      }
    }
  }
}

export async function scanCodebase(input: ScanInput): Promise<ScanResult> {
  const log = input.log ?? (() => {});
  const s = new Scanner(input);
  const files = walk(input.codebase, input.exclude);
  s.stats.files.walked = files.length;
  const snapshot = sha256(files.join("\n"));
  const hashes: string[] = [];
  const jpaFiles: { path: string; classes: JpaClass[] }[] = [];
  const cppModels: CppFileModel[] = [];
  const java = input.profile === "java";
  const proc = input.proc !== false;
  if (!proc && !java) s.stats.proc_skipped = 0;
  if (java) {
    s.assignMappings(files);
    s.assignUnits(files);
    s.readNaming(files);
  }
  let done = 0;
  for (const path of files) {
    done++;
    if (done % 1000 === 0) log(`scanned ${done}/${files.length} files`);
    const ext = extname(path).toLowerCase();
    const isHeader = ext === ".h" || ext === ".hpp";
    // The Java profile reads Java sources and Hibernate mappings; the pilot conventions mean nothing there.
    if (java ? ext !== ".java" && !isHbm(path) : ext !== ".pc" && !(ext in CODE_EXT) && !isHeader) continue;
    if (PROC_SHADOW.test(path)) continue;
    if (ext === ".pc" && !proc) {
      if (s.stats.proc_skipped !== null) s.stats.proc_skipped++;
      continue;
    }
    const bytes = readFileSync(join(input.codebase, path));
    const { text, encoding } = decode(bytes);
    let read = false;
    if (!java && (isHeader || CODE_EXT[ext] === "cpp")) cppModels.push(readCpp(path, text));
    if (java && isHbm(path)) {
      await s.hbm(path, bytes, text, encoding, files);
      read = true;
    } else if (ext === ".pc") {
      await s.proc(path, bytes, text, encoding);
      read = true;
    } else if (isHeader) {
      // Only the links to Pro*C files use them.
      const protos = proc ? readPrototypes(text) : new Map<string, number>();
      if (protos.size > 0) s.prototypes.set(path, protos);
      if (isConstHeader(path)) {
        await s.constHeader(path, text);
        read = true;
      } else if (isHostStructHeader(path)) {
        await s.hostStructHeader(path, text);
        read = true;
      } else if (isDbHeader(path, text)) {
        await s.dbHeader(path, text);
        read = true;
      }
    } else {
      const language = CODE_EXT[ext] as Language;
      if (language === "java" && isJpaSource(text)) {
        const classes = readJpa(text);
        if (classes.length > 0) jpaFiles.push({ path, classes });
      }
      let hql: ReadonlySet<number> = new Set();
      if (java) {
        s.collectClasses(path, text);
        s.collectInterfaces(path, text);
        hql = await s.entityAccesses(path, bytes, text, encoding);
      }
      await s.code(path, bytes, text, encoding, language, hql);
      read = true;
    }
    if (read) hashes.push(`${path}:${sha256(bytes)}`);
  }
  await s.jpa(jpaFiles);
  if (!java) await s.cppAccess(cppModels);
  if (java) {
    await s.procedureClasses();
    await s.springData();
    s.resolveEntityAccesses();
  }
  const declarations = await s.declarations();
  return {
    findings: s.findings,
    repositories: s.repositories,
    unindexed: s.unindexed,
    declarations,
    descriptors: s.descriptors,
    stats: s.stats,
    snapshot: sha256(`${snapshot}\n${hashes.join("\n")}`),
  };
}
