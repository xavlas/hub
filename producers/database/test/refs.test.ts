// The name scanner of code on statements that the fixture files do not cover.
import { describe, expect, it } from "vitest";
import { tokenize } from "../src/lexer.ts";
import { scanRefs } from "../src/refs.ts";
import { Recorder } from "./recorder.ts";

function relations(sql: string): string[] {
  const toks = tokenize(sql);
  const r = new Recorder();
  scanRefs(toks, 0, toks.length, r, { sourceAt: () => ({ file: true }) });
  return r.refs.filter((x) => x.form === "rel").map((x) => x.a);
}

describe("common table expressions", () => {
  it("are local names in the subqueries of the statement that declares them, not relations", () => {
    const sql =
      "WITH t AS (SELECT a FROM TITU), r AS (SELECT a FROM t WHERE EXISTS (SELECT 1 FROM t x)) SELECT * FROM r, MIFU";
    expect(relations(sql)).toEqual(["TITU", "MIFU"]);
  });
});

describe("bare calls", () => {
  function calls(sql: string): Array<{ a: string; call?: boolean }> {
    const toks = tokenize(sql);
    const r = new Recorder();
    scanRefs(toks, 0, toks.length, r, { sourceAt: () => ({ file: true }) });
    return r.refs.filter((x) => x.form === "call").map((x) => ({ a: x.a, call: x.call }));
  }

  it("marks a procedure call statement, with or without arguments, as a statement call", () => {
    expect(calls("BEGIN SPNOTIFY(p_order); SPREFRESH; END;")).toEqual([
      { a: "SPNOTIFY", call: true },
      { a: "SPREFRESH", call: true },
    ]);
  });

  it("does not mark a call inside an expression: a built-in or a function is not a statement", () => {
    expect(calls("BEGIN SELECT COUNT(*) INTO v FROM TITU; v := NVL(v, 0); END;")).toEqual([
      { a: "COUNT", call: false },
      { a: "NVL", call: false },
    ]);
  });
});
