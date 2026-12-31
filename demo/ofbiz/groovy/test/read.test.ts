// biome-ignore-all lint/suspicious/noTemplateCurlyInString: GStrings are plain strings here
// The light reader: what it blanks, and the classes, methods and top-level defs it finds with their line ranges.
import { describe, expect, it } from "vitest";
import { blank, declarationOf, readGroovy } from "../src/read.ts";

const names = (src: string) =>
  readGroovy(src).symbols.map((s) => `${s.kind} ${s.qualifiedName} ${s.startLine}-${s.endLine}`);

describe("blank", () => {
  it("keeps the length and every newline, and blanks comments and strings", () => {
    const src = `a = 'x}' // c {\nb = "y\${z}" /* { \n } */ c = '''t\n{''' d = """u}"""\n`;
    const out = blank(src);
    expect(out).toHaveLength(src.length);
    expect(out.split("\n")).toHaveLength(src.split("\n").length);
    expect(out).not.toMatch(/[{}]/);
    expect(out).toContain("a =");
    expect(out).toContain("d =");
  });

  it("handles an apostrophe in a comment, an escaped quote, a nested quote in a GString and a slashy string", () => {
    const out = blank(`// it's\nx = 'a\\'b'\ny = "\${foo("}")}"\nz = ~/{[a-z]}/\nw = a / b\n`);
    expect(out).not.toMatch(/[{}]/);
    expect(out).toContain("w = a / b");
  });
});

describe("declarationOf", () => {
  it("reads a def, a static def, a typed method, a generic return type and a constructor-less modifier method", () => {
    expect(declarationOf("def createToy(Map ctx)", null)).toMatchObject({ kind: "function", name: "createToy" });
    expect(declarationOf("static def  helper()", "A")).toMatchObject({
      kind: "method",
      name: "helper",
      isStatic: true,
    });
    expect(
      declarationOf("public static Map<String, Object> findToys(DispatchContext dctx, Map<String, ?> ctx)", "A"),
    ).toMatchObject({
      kind: "method",
      name: "findToys",
      returnType: "Map<String, Object>",
      visibility: "public",
      isStatic: true,
    });
    expect(declarationOf("String name()", null)).toMatchObject({ kind: "function", returnType: "String" });
    expect(declarationOf("private run()", "A")).toMatchObject({ kind: "method", name: "run", visibility: "private" });
    expect(declarationOf("@Override String toString() throws IOException", "A")).toMatchObject({ name: "toString" });
  });

  it("reads classes, interfaces, enums and traits, with modifiers and annotations", () => {
    expect(declarationOf("class Toy extends Base implements Runnable", null)).toMatchObject({
      kind: "class",
      name: "Toy",
    });
    expect(declarationOf("@CompileStatic public abstract class Toy", null)).toMatchObject({
      kind: "class",
      name: "Toy",
    });
    expect(declarationOf("interface Shape", null)?.kind).toBe("interface");
    expect(declarationOf("enum Color", null)?.kind).toBe("enum");
    expect(declarationOf("trait Walks", null)?.kind).toBe("trait");
  });

  it("is not fooled by control flow, calls, closures and constructors", () => {
    for (const stmt of [
      "if (a)",
      "else if (a)",
      "for (x in list)",
      "while (true)",
      "switch (x)",
      "catch (Exception e)",
      "try",
      "list.each",
      "foo(x)",
      "return foo(x)",
      "new Thread()",
      "synchronized (this)",
      "def x = foo(a)",
      "def f = ",
    ]) {
      expect(declarationOf(stmt, null), stmt).toBeNull();
    }
    expect(declarationOf("public Toy(String x)", "Toy")).toBeNull();
    expect(declarationOf("def foo(a) extra", null)).toBeNull();
  });
});

describe("readGroovy", () => {
  it("finds the top-level defs of a script with their lines, and ignores the statements and closures between them", () => {
    const src = `import org.apache.ofbiz.base.util.UtilMisc

result = [:]
def first() {
    return 1
}
list.each { item ->
    def inner() { }
}

static def second(a,
                  b) {
    if (a) {
        return b
    }
    return a
}
`;
    expect(names(src)).toEqual(["function first 4-6", "function second 11-17"]);
    expect(readGroovy(src).unbalanced).toBe(0);
  });

  it("finds a class, its methods and a nested class, with the package in the qualified name", () => {
    const src = `package org.apache.ofbiz.toy

import groovy.transform.CompileStatic

/** The toy. { */
@CompileStatic
class ToyHelper extends Object {
    static final String NAME = 'toy {'
    String label

    ToyHelper(String label) {
        this.label = label
    }

    String greet(String who) {
        return "hello \${who}"
    }

    static Map<String, Object> make() { [a: 1] }

    abstract void notHere()

    class Inner {
        def deep() { 1 }
    }
}

def afterClass() { }
`;
    const r = readGroovy(src);
    expect(r.package).toBe("org.apache.ofbiz.toy");
    expect(names(src)).toEqual([
      "class org.apache.ofbiz.toy::ToyHelper 7-26",
      "method org.apache.ofbiz.toy::ToyHelper::greet 15-17",
      "method org.apache.ofbiz.toy::ToyHelper::make 19-19",
      "class org.apache.ofbiz.toy::ToyHelper::Inner 23-25",
      "method org.apache.ofbiz.toy::ToyHelper::Inner::deep 24-24",
      "function org.apache.ofbiz.toy::afterClass 28-28",
    ]);
    expect(r.symbols[1]).toMatchObject({ parent: 0, returnType: "String", signature: "String greet(String who)" });
    expect(r.symbols[3]?.parent).toBe(0);
    expect(r.symbols[4]?.parent).toBe(3);
    expect(r.symbols[5]?.parent).toBeNull();
  });

  it("takes a brace on a line of its own and a class header on two lines", () => {
    const src = `class A
    extends B
{
    def run()
    {
        return 1
    }
}
`;
    expect(names(src)).toEqual(["class A 1-8", "method A::run 4-7"]);
  });

  it("counts unbalanced braces and ends a symbol that never closes on the last line", () => {
    const open = readGroovy("def a() {\n  x\n");
    expect(open.unbalanced).toBe(1);
    expect(open.symbols[0]).toMatchObject({ startLine: 1, endLine: 3 });
    expect(readGroovy("def a() { }\n}\n").unbalanced).toBe(1);
  });

  it("reads a script of statements only as no symbol, and an empty file", () => {
    expect(readGroovy("x = 1\nlist.each { println it }\n").symbols).toEqual([]);
    expect(readGroovy("").symbols).toEqual([]);
  });

  it("does not read a method that has no body, nor a closure bound to a name", () => {
    expect(names("interface Shape {\n  double area()\n}\ndef f = { a -> a }\n")).toEqual(["interface Shape 1-3"]);
  });
});
