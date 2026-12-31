// Names the code uses -> database nodes, by natural key (catalog/database/1.0.0.yaml): an exact key, or a declared
// gap with the name kept (data_access unresolved_object). The scanner never invents an object of the schema.
import type { GapReason } from "@kanopai/server/contract";
import type { DatabaseIndex, DbNode } from "./hub.ts";

export type ExpectedKind = "relation" | "column" | "sequence" | "routine" | "unknown";

export type Target =
  | { kind: "db"; graph: string; key: string; type: string; gap: boolean }
  | {
      kind: "unresolved";
      name: string;
      expected: ExpectedKind;
      reason: GapReason;
      candidates?: string[];
      /** Why the name does not resolve, when it is not simply absent from the schema read. */
      detail?: string;
      /** The name is an entity class no mapping covers, not a database name: its detail is the link's too. */
      entity?: boolean;
    };

const RELATION_TYPES = ["table", "view", "materialized_view"] as const;
const ROUTINE_TYPES = ["procedure", "function"] as const;
const IDENT = /^[A-Za-z][A-Za-z0-9_$#]*$/;

function db(n: DbNode): Target {
  return { kind: "db", graph: n.graph, key: n.key, type: n.type, gap: n.gap };
}

export interface NameParts {
  /** Unqualified name, upper case unless it was a quoted identifier. */
  name: string;
  /** Another schema owner, or a database link: the object is outside this schema. */
  foreign: boolean;
}

export class Resolver {
  private readonly db: DatabaseIndex;
  private readonly owner: string;

  /** The database graphs searched, in order. */
  get graphs(): readonly string[] {
    return this.db.graphs;
  }

  private readonly perGraph = new Map<string, Resolver>();

  constructor(dbIndex: DatabaseIndex, owner: string) {
    this.db = dbIndex;
    this.owner = owner.toUpperCase();
  }

  /** A resolver that looks in one of the graphs only (built once); throws when the graph is not one searched. */
  inGraph(graph: string): Resolver {
    let r = this.perGraph.get(graph);
    if (r === undefined) {
      if (!this.db.graphs.includes(graph)) {
        throw new Error(`database graph ${graph} is not among the graphs searched: ${this.db.graphs.join(", ")}`);
      }
      r = new Resolver(this.db.restrict(graph), this.owner);
      this.perGraph.set(graph, r);
    }
    return r;
  }

  /**
   * OWNER.NAME and NAME@LINK: the owner of this schema is dropped, another owner or a link is foreign. Without an
   * owner (the Java profile's default), any owner is taken for this schema's: only a database link is foreign.
   */
  parts(written: string): NameParts {
    const at = written.indexOf("@");
    const base = at >= 0 ? written.slice(0, at) : written;
    const dot = base.lastIndexOf(".");
    const owner = dot >= 0 ? base.slice(0, dot).toUpperCase() : null;
    const name = dot >= 0 ? base.slice(dot + 1) : base;
    const otherOwner = owner !== null && this.owner !== "" && owner !== this.owner && owner !== "PUBLIC";
    return { name, foreign: at >= 0 || otherOwner };
  }

  private relationNode(name: string): DbNode | undefined {
    for (const t of RELATION_TYPES) {
      const n = this.db.get(`${t}:${name}`);
      if (n) return n;
    }
    return undefined;
  }

  /**
   * The graphs that define a name as the given kinds of object, when there are several: the same table in two
   * schemas of the application. The scanner does not choose between them (the code may mean either), it declares an
   * ambiguity gap that names both.
   */
  private clash(name: string, types: readonly string[], expected: ExpectedKind): Target | null {
    const found = types.flatMap((t) => this.db.all(`${t}:${name}`));
    const graphs = [...new Set(found.map((n) => n.graph))];
    if (graphs.length < 2) return null;
    const candidates = graphs.map((g) => `${g}::${(found.find((n) => n.graph === g) as DbNode).key}`);
    return {
      kind: "unresolved",
      name,
      expected,
      reason: "ambiguity",
      candidates,
      detail: `${name} (${expected}) is defined in several database graphs of the application: ${candidates.join(", ")}`,
    };
  }

  /** The table, view or materialized view a name designates, directly or through a synonym of this schema. */
  relationName(written: string): string | null {
    const p = this.parts(written);
    if (p.foreign || !IDENT.test(p.name)) return null;
    if (this.clash(p.name, RELATION_TYPES, "relation") !== null) return null;
    if (this.relationNode(p.name)) return p.name;
    const syn = this.db.get(`synonym:${p.name}`) ?? this.db.get(`synonym:PUBLIC.${p.name}`);
    const target = syn?.attributes.target_name;
    if (typeof target === "string") {
      const t = this.parts(target.toUpperCase());
      if (!t.foreign && this.relationNode(t.name)) return t.name;
    }
    return null;
  }

  /** A relation named in a FROM, INTO, UPDATE or DELETE position, an @Table or a TABLE_ constant. */
  relation(written: string): Target {
    const p = this.parts(written);
    if (p.foreign) return { kind: "unresolved", name: written, expected: "relation", reason: "external_dependency" };
    if (!IDENT.test(p.name))
      return { kind: "unresolved", name: written, expected: "relation", reason: "unresolved_target" };
    const clash = this.clash(p.name, RELATION_TYPES, "relation");
    if (clash) return clash;
    const rel = this.relationNode(p.name);
    if (rel) return db(rel);
    const syn = this.db.get(`synonym:${p.name}`) ?? this.db.get(`synonym:PUBLIC.${p.name}`);
    if (syn) return db(syn);
    const undef = this.db.get(`undefined:${p.name}`);
    if (undef) return db(undef);
    return { kind: "unresolved", name: p.name, expected: "relation", reason: "unresolved_target" };
  }

  /**
   * A relation a header, an enum or an entity maps rows of: a table, view or materialized view, reached through a
   * synonym of this schema when there is one (those link types cannot target a synonym), or a gap.
   */
  mappedRelation(written: string): Target {
    const t = this.relation(written);
    if (t.kind !== "db" || t.type !== "synonym") return t;
    const rel = this.relationName(written);
    if (rel !== null) return db(this.relationNode(rel) as DbNode);
    const target = this.db.get(t.key)?.attributes.target_name;
    const name = this.parts(written).name;
    return {
      kind: "unresolved",
      name,
      expected: "relation",
      reason:
        typeof target === "string" && this.parts(target.toUpperCase()).foreign
          ? "external_dependency"
          : "unresolved_target",
      detail: `${name} is ${t.key}, a synonym of ${String(target)}, which is not a table or view of the schema read`,
    };
  }

  /**
   * A column with an explicit relation (TABLE.COLUMN, an alias, an INSERT or SET list, a header of that table).
   * Returns null when the relation itself is not a relation of the schema: the relation's own link carries the gap.
   */
  column(relationWritten: string, column: string): Target | null {
    const rel = this.relationName(relationWritten);
    if (rel === null) return null;
    if (!IDENT.test(column)) return null;
    const n = this.db.get(`column:${rel}.${column}`);
    if (n) return db(n);
    return {
      kind: "unresolved",
      name: `${rel}.${column}`,
      expected: "column",
      reason: "unresolved_target",
      candidates: [...this.db.relationsWithColumn(column)].slice(0, 10),
    };
  }

  /** A column of the relation if it has it; otherwise null (an unqualified name may be anything else). */
  columnIfExists(relationWritten: string, column: string): Target | null {
    const rel = this.relationName(relationWritten);
    if (rel === null || !IDENT.test(column)) return null;
    const n = this.db.get(`column:${rel}.${column}`);
    return n ? db(n) : null;
  }

  /**
   * A column a header or a structure attributes to a relation: that relation's column (exact), else the column of the
   * only other relation that has the name (a guess), else a gap named RELATION.COLUMN (ambiguity when several do).
   */
  attributedColumn(relationWritten: string, column: string): { target: Target; guess: boolean } {
    const rel = this.relationName(relationWritten);
    const name = `${rel ?? this.parts(relationWritten).name}.${column}`;
    if (rel !== null) {
      const n = this.db.get(`column:${rel}.${column}`);
      if (n) return { target: db(n), guess: false };
    }
    const others = this.db.relationsWithColumn(column).filter((r) => r !== rel);
    if (others.length === 1) {
      const n = this.db.get(`column:${others[0]}.${column}`) as DbNode;
      return { target: db(n), guess: true };
    }
    return {
      target: {
        kind: "unresolved",
        name,
        expected: "column",
        reason: others.length > 1 ? "ambiguity" : "unresolved_target",
        ...(others.length > 0 ? { candidates: others.slice(0, 10) } : {}),
      },
      guess: false,
    };
  }

  /** A.B outside a statement alias: PACKAGE.MEMBER, SEQUENCE.NEXTVAL, OWNER.OBJECT or TABLE.COLUMN; null otherwise. */
  dotted(a: string, b: string | null, c: string | null, call: boolean): { target: Target; operation: string } | null {
    if (b === null) return null;
    if (a === this.owner) {
      if (c !== null) {
        const col = this.column(b, c);
        return col ? { target: col, operation: "select" } : null;
      }
      return this.dotted(b, null, null, call) ?? { target: this.relation(b), operation: call ? "call" : "select" };
    }
    if (this.db.get(`package:${a}`)) {
      const member = this.db.get(`procedure:${a}.${b}`) ?? this.db.get(`function:${a}.${b}`);
      if (member) return { target: db(member), operation: "call" };
      return {
        target: { kind: "unresolved", name: `${a}.${b}`, expected: "routine", reason: "unresolved_target" },
        operation: "call",
      };
    }
    if ((b === "NEXTVAL" || b === "CURRVAL") && this.db.get(`sequence:${a}`)) {
      return { target: db(this.db.get(`sequence:${a}`) as DbNode), operation: "nextval" };
    }
    if (this.relationName(a) !== null) {
      const col = this.column(a, b);
      return col ? { target: col, operation: "select" } : null;
    }
    return null;
  }

  /** A bare name called: a standalone procedure or function of the schema, or null (SQL built-ins, host calls). */
  routine(name: string): Target | null {
    const clash = this.clash(name, ROUTINE_TYPES, "routine");
    if (clash) return clash;
    const n = this.db.get(`procedure:${name}`) ?? this.db.get(`function:${name}`);
    return n ? db(n) : null;
  }

  /**
   * The routines whose name starts with a prefix: what a procedure class names when its name method returns a
   * concatenation. One routine is a guess (inference), several an ambiguity, none a gap named PREFIX*.
   */
  routineByPrefix(prefix: string): Target {
    const wanted = prefix.toUpperCase();
    const found = ROUTINE_TYPES.flatMap((t) => this.db.withPrefix(t, wanted));
    if (found.length === 1) return db(found[0] as DbNode);
    const name = `${wanted}*`;
    if (found.length === 0) return { kind: "unresolved", name, expected: "routine", reason: "unresolved_target" };
    const candidates = found.slice(0, 10).map((n) => `${n.graph}::${n.key}`);
    return {
      kind: "unresolved",
      name,
      expected: "routine",
      reason: "ambiguity",
      candidates,
      detail: `${name} (routine): the class builds the name after this prefix, and the database graphs hold ${found.length} routines that start with it: ${candidates.join(", ")}`,
    };
  }

  /** A sequence named by a generator (JPA @SequenceGenerator). */
  sequence(written: string): Target {
    const p = this.parts(written);
    if (p.foreign) return { kind: "unresolved", name: written, expected: "sequence", reason: "external_dependency" };
    const clash = this.clash(p.name, ["sequence"], "sequence");
    if (clash) return clash;
    const n = this.db.get(`sequence:${p.name}`) ?? this.db.get(`synonym:PUBLIC.${p.name}`);
    if (n) return db(n);
    return { kind: "unresolved", name: p.name, expected: "sequence", reason: "unresolved_target" };
  }
}
