// What the parser reads from one file, before any resolution across files. The reader writes these facts to the
// scratch store; resolution and the delta are computed from the store once every file has been read.
import type { AttrValue } from "@kanopai/server/contract";

export type ObjectKind =
  | "table"
  | "view"
  | "materialized_view"
  | "sequence"
  | "synonym"
  | "index"
  | "object_type"
  | "trigger"
  | "procedure"
  | "function"
  | "package"
  | "package_body"
  | "scheduler_job"
  // Internal: a TYPE BODY, merged into its object_type (has_body, references), never a node of its own.
  | "type_body";

export type Attrs = Record<string, AttrValue>;

/** One defining statement of a schema object. `name` is upper case and unqualified ("PUBLIC.X" for a public synonym). */
export interface ObjectDef {
  kind: ObjectKind;
  name: string;
  line: number;
  endLine: number;
  /** Statement kind in lower case, e.g. "create table", "create or replace package body". */
  statement: string;
  attrs: Attrs;
  /** The statement was not followed to its end (a package body whose END was not found). */
  gap?: { reason: "parse_failure"; detail: string };
}

export interface ColumnDef {
  /** The CREATE (table, view, materialized view) whose column list holds the column; null for ALTER TABLE ADD. */
  defId: number | null;
  table: string;
  name: string;
  position: number | null;
  definedBy: "create_table" | "alter_table" | "view_select";
  statement: string;
  line: number;
  attrs: Attrs;
}

export interface ConstraintDef {
  defId: number | null;
  table: string;
  type: "primary" | "unique" | "check" | "foreign";
  name: string | null;
  columns: string[];
  refTable?: string;
  refColumns?: string[];
  onDelete?: string;
  condition?: string;
  line: number;
}

/**
 * T-SQL: a column that an ALTER TABLE drops or modifies. The resolution replays the creations, the additions
 * (ColumnDef with defId null) and these changes in delivery order, so that the table has the columns the last release
 * leaves it.
 */
export interface ColumnChange {
  table: string;
  name: string;
  action: "drop" | "modify";
  /** The attributes a MODIFY states (type, length, nullability); merged over the column's. */
  attrs: Attrs;
  statement: string;
  line: number;
}

export interface CommentDef {
  target: "table" | "column";
  table: string;
  column: string | null;
  text: string;
  line: number;
}

export interface MemberDef {
  /** The package or package body def the member was read from. */
  defId: number;
  package: string;
  kind: "procedure" | "function";
  name: string;
  inSpec: boolean;
  line: number;
  endLine: number;
  parameters: string[];
  signature: string;
  returnType: string | null;
}

export interface IndexColumnDef {
  defId: number;
  position: number;
  column: string | null;
  expression: string | null;
  descending: boolean;
}

/** Who a reference found in code belongs to. */
export type RefSource = { def: number } | { member: number } | { file: true };

/**
 * A name found in code, unresolved. form:
 * - rel: a relation in a FROM, JOIN, INTO, UPDATE, MERGE or USING position (a = name as written, upper);
 * - column: a column with an explicit relation (a = relation as written or found through an alias, b = column);
 * - implicit_column: an unqualified identifier in a statement that names one relation (a = relation, b = column);
 * - dotted: A.B or A.B.C outside a resolved alias (a, b, c), to resolve against packages, relations, sequences;
 * - type_ref: A.B%TYPE (a, b); rowtype: A%ROWTYPE (a); call: a bare name called or run as a statement (a);
 * - type_name: a name used as the type of an attribute or the element of a collection type (a);
 * - dynamic_call (T-SQL): a procedure run through a variable, EXECUTE @r = @proc (a = the variable, upper, without "@");
 * - dynamic_sql (T-SQL): SQL built at run time, EXEC (<expression>) (a = "EXEC"); counted apart from dynamic_call.
 */
export interface RawRef {
  source: RefSource;
  form:
    | "rel"
    | "column"
    | "implicit_column"
    | "dotted"
    | "type_ref"
    | "rowtype"
    | "call"
    | "type_name"
    | "dynamic_call"
    | "dynamic_sql";
  a: string;
  b: string | null;
  c: string | null;
  usage: string;
  line: number;
  /** For dotted names: whether a "(" follows (a call). */
  call?: boolean;
}

/** A top-level statement of a script that names an object without defining it (touches links). */
export interface TouchDef {
  operation: string;
  /** Kind the statement says the object is, when it says one (DROP TABLE, ALTER INDEX, COMMENT ON TABLE...). */
  kindHint: ObjectKind | null;
  /** Name as written, upper case, possibly OWNER.NAME or NAME@LINK. */
  name: string;
  column: string | null;
  line: number;
}

/** A rename (T-SQL sp_rename with literal arguments, Oracle RENAME): an object, an index, a trigger or a column. */
export interface RenameDef {
  kind: "object" | "index" | "trigger" | "column";
  /** For a column: the table that holds it, upper case, unqualified. */
  table: string | null;
  from: string;
  to: string;
  line: number;
}

/**
 * A statement that takes something out of the schema (DROP, RENAME, ALTER TABLE ... DROP), for the replay
 * (replay.ts). It comes on top of the touch that records the statement.
 */
export interface RemovalDef {
  target: "object" | "column" | "constraint";
  /** Kind of an object, when the statement says it (RENAME a TO b does not). */
  kind: ObjectKind | null;
  /** The object, or the table of the column or constraint: upper case, unqualified. */
  name: string;
  /** The column, or the constraint: its name, "PRIMARY KEY", or "UNIQUE(A,B)". */
  item: string | null;
  /** The new name, when the statement renames. */
  to: string | null;
  /** The table a T-SQL DROP INDEX names; its index names are unique per table only. */
  parent: string | null;
  /** False when the statement may not run: SQL built at run time, or under a condition. */
  sure: boolean;
  line: number;
}

export interface IncludeDef {
  asWritten: string;
  line: number;
}

/** A view column that selects a plain column (derived_column): `relation` as written or found through an alias. */
export interface DerivedDef {
  defId: number;
  column: string;
  relation: string | null;
  sourceColumn: string;
  expression: string;
}

export interface StatementIssue {
  line: number;
  message: string;
}

/** Where the parser puts what it reads. The reader implements it on the scratch store; tests record. */
export interface FactSink {
  def(d: ObjectDef): number;
  column(c: ColumnDef): void;
  /** Only the T-SQL reader records column changes; the Oracle reader leaves them to touches. */
  columnChange?(c: ColumnChange): void;
  /** What leaves the schema, for the replay. */
  removal?(r: RemovalDef): void;
  /** Renames; the resolution applies them to everything known to come before. */
  rename?(r: RenameDef): void;
  constraint(c: ConstraintDef): void;
  comment(c: CommentDef): void;
  member(m: MemberDef): number;
  indexColumn(c: IndexColumnDef): void;
  ref(r: RawRef): void;
  touch(t: TouchDef): void;
  include(i: IncludeDef): void;
  derived(d: DerivedDef): void;
}
