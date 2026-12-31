// A FactSink that keeps every fact, and a helper that parses one real fixture file with it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readCommand, readStatement, type StatementOutcome } from "../src/ddl.ts";
import type {
  ColumnDef,
  CommentDef,
  ConstraintDef,
  DerivedDef,
  FactSink,
  IncludeDef,
  IndexColumnDef,
  MemberDef,
  ObjectDef,
  RawRef,
  RenameDef,
  TouchDef,
} from "../src/facts.ts";
import { splitScript } from "../src/split.ts";
import { decode } from "../src/text.ts";

export const FIXTURES = fileURLToPath(new URL("./fixtures/pilot", import.meta.url));
export const DEV = `${FIXTURES}/Bases/Dev`;

export class Recorder implements FactSink {
  defs: (ObjectDef & { id: number })[] = [];
  columns: ColumnDef[] = [];
  constraints: ConstraintDef[] = [];
  comments: CommentDef[] = [];
  members: (MemberDef & { id: number })[] = [];
  indexColumns: IndexColumnDef[] = [];
  refs: RawRef[] = [];
  touches: TouchDef[] = [];
  renames: RenameDef[] = [];
  includes: IncludeDef[] = [];
  deriveds: DerivedDef[] = [];
  private n = 0;
  def(d: ObjectDef): number {
    this.defs.push({ ...d, id: ++this.n });
    return this.n;
  }
  column(c: ColumnDef): void {
    this.columns.push(c);
  }
  constraint(c: ConstraintDef): void {
    this.constraints.push(c);
  }
  comment(c: CommentDef): void {
    this.comments.push(c);
  }
  member(m: MemberDef): number {
    this.members.push({ ...m, id: ++this.n });
    return this.n;
  }
  indexColumn(c: IndexColumnDef): void {
    this.indexColumns.push(c);
  }
  ref(r: RawRef): void {
    this.refs.push(r);
  }
  touch(t: TouchDef): void {
    this.touches.push(t);
  }
  rename(r: RenameDef): void {
    this.renames.push(r);
  }
  include(i: IncludeDef): void {
    this.includes.push(i);
  }
  derived(d: DerivedDef): void {
    this.deriveds.push(d);
  }
  def1(kind: string, name: string): ObjectDef & { id: number } {
    const d = this.defs.find((x) => x.kind === kind && x.name === name);
    if (d === undefined)
      throw new Error(`no ${kind} ${name} among ${this.defs.map((x) => `${x.kind}:${x.name}`).join(", ")}`);
    return d;
  }
}

/** Parses a fixture file (path under Bases/Dev) statement by statement. */
export function parseFixture(rel: string): { rec: Recorder; outcomes: (StatementOutcome & { line: number })[] } {
  const { text } = decode(readFileSync(`${DEV}/${rel}`));
  const rec = new Recorder();
  const ctx = { path: `Bases/Dev/${rel}`, text, owner: "PILDBA", sink: rec };
  const outcomes: (StatementOutcome & { line: number })[] = [];
  for (const u of splitScript(text)) {
    if (u.kind === "sqlplus") readCommand(u, ctx);
    else outcomes.push({ ...readStatement(u, ctx), line: u.line });
  }
  return { rec, outcomes };
}
