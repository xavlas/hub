// Export macros: what is blanked in a C++ source, and the work copy that results. Synthetic sources only.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import {
  blankExportMacros,
  DEFAULT_MACRO_PATTERN,
  macroRegExp,
  readExportMacrosManifest,
} from "../src/export-macros.ts";
import { prepareWorkdir } from "../src/workdir.ts";

const MACRO = macroRegExp(DEFAULT_MACRO_PATTERN);
const blank = (s: string) => blankExportMacros(s, MACRO).text;
const gap = (macro: string) => " ".repeat(macro.length);

describe("blankExportMacros", () => {
  it.each([
    ["class _XYZEXPORT CItem : public CBase {", "_XYZEXPORT"],
    ["class AFX_EXT_CLASS CItem\r\n\t: public CBase\r\n{", "AFX_EXT_CLASS"],
    ["struct XYZ_API SThing {\n  int n;\n};", "XYZ_API"],
    ["class __declspec(dllexport) CItem {", "__declspec(dllexport)"],
    ["class XYZ_DECL(core) CItem final : public CBase {", "XYZ_DECL(core)"],
    ["class XYZ_API Outer::CItem // the item\n{", "XYZ_API"],
    ["class XYZ_API CList<int> : public CBase {", "XYZ_API"],
    ["class XYZ_API CEmpty {};", "XYZ_API"],
    ["class _XyzExport CItem : public CBase {", "_XyzExport"],
  ])("blanks the macro of %j, keeping every column", (source, macro) => {
    expect(blank(source)).toBe(source.replace(macro, gap(macro)));
  });

  it("blanks the conditions between the name of a class and its body, and keeps the base they hold", () => {
    const head = (open: string, close: string, macro = "XYZ_API") =>
      `class ${macro} CItem\r\n${open}\r\n\t: public CBase\r\n${close}\r\n{\r\n#if 1\r\n int n;\r\n#endif\r\n};`;
    expect(blank(head("#ifndef LIGHT", "#endif"))).toBe(head(gap("#ifndef LIGHT"), gap("#endif"), gap("XYZ_API")));
    expect(blank("struct SThing\n#if A > 1\n : SOrigin\n#endif // A\n{ };")).not.toContain("#");
    for (const kept of [
      "class CItem\n#ifdef A\n : public CBase\n#else\n : public COther\n#endif\n{",
      "class CItem;\n#ifdef A\nclass COther {\n#endif",
    ])
      expect(blank(kept)).toBe(kept);
  });

  it("blanks several macros in a row", () => {
    expect(blank("class XYZ_API XYZ_ALIGN CItem {")).toBe(`class ${gap("XYZ_API")} ${gap("XYZ_ALIGN")} CItem {`);
  });

  it.each([
    "class CItem;",
    "class XYZ_API CItem;",
    "class CITEM : public CBase {",
    "class CONFIG final {",
    "class CONFIG final : public CBase {",
    "struct STAT st;",
    "struct STAT st = {0};",
    "struct STAT st{0};",
    "struct TAG flags : 3;",
    "class FOO bar(1);",
    "struct RECT area() {",
    "template <class T, class U> struct Pair {",
    "// class XYZ_API CItem {",
    "/* class XYZ_API CItem : public CBase { */",
    'const char* s = "class XYZ_API CItem {";',
    "class CItem : public CBase {",
  ])("leaves %j as it is", (source) => {
    expect(blank(source)).toBe(source);
  });

  it("is not confused by an apostrophe in a comment or a directive, and keeps latin1 bytes", () => {
    const source = "// l'élément\r\n#error can't\r\nint n = 1'000;\r\nclass XYZ_API CItem { char c = '\"'; };\r\n";
    const r = blankExportMacros(source, MACRO);
    expect(r).toEqual({ text: source.replace("XYZ_API", gap("XYZ_API")), declarations: 1 });
  });

  it("takes another pattern", () => {
    const source = "class Exported CItem {}; class XYZ_API CBase {};";
    expect(blank(source)).toBe(source.replace("XYZ_API", gap("XYZ_API")));
    expect(blankExportMacros(source, macroRegExp("Exported")).text).toBe(source.replace("Exported", gap("Exported")));
  });
});

const hasRsync = spawnSync("rsync", ["--version"]).status === 0;
const SOURCE = "// d\xe9finition\r\nclass _XYZEXPORT CItem : public CBase\r\n{\r\n};\r\n";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-macros-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe.each([
  { tool: "rsync", skip: !hasRsync },
  { tool: "node", skip: false },
])("the work copy with $tool", ({ tool, skip }) => {
  if (skip) return;
  it("is blanked once, follows the codebase, and is restored with EXPORT_MACROS=0", async () => {
    const codebase = join(tmp, "codebase");
    const header = join(codebase, "Lib", "Item.h");
    mkdirSync(join(codebase, "Lib"), { recursive: true });
    writeFileSync(header, SOURCE, "latin1");
    chmodSync(header, 0o444);
    const env = { CODEBASE: codebase, WORKDIR: join(tmp, "work"), COPY_TOOL: tool };
    const copy = join(tmp, "work", "pilot", "Lib", "Item.h");
    const manifest = join(tmp, "work", "pilot.export-macros.json");
    const blanked = SOURCE.replace("_XYZEXPORT", gap("_XYZEXPORT"));

    const c = configFromEnv(env);
    expect(await prepareWorkdir(c)).toBeGreaterThan(0);
    expect(readFileSync(copy, "latin1")).toBe(blanked);
    expect(readFileSync(header, "latin1")).toBe(SOURCE);
    expect(statSync(copy).mode & 0o777).toBe(0o444);
    expect(readExportMacrosManifest(manifest)?.files["Lib/Item.h"]?.declarations).toBe(1);
    expect(await prepareWorkdir(c)).toBe(0);
    expect(readFileSync(copy, "latin1")).toBe(blanked);

    expect(await prepareWorkdir(configFromEnv({ ...env, EXPORT_MACROS: "0" }))).toBe(1);
    expect(readFileSync(copy, "latin1")).toBe(SOURCE);
    expect(existsSync(manifest)).toBe(false);
    expect(await prepareWorkdir(c)).toBe(1);
    // An index built elsewhere read the files as they are.
    expect(await prepareWorkdir(configFromEnv({ ...env, ADOPT_INDEX: "1" }))).toBe(1);
    expect(readFileSync(copy, "latin1")).toBe(SOURCE);
  });
});

// Set PROC_BRIDGE_CODEGRAPH_BIN to a CodeGraph 1.6.2 binary (see proc-bridge.test.ts).
const REAL_BIN = process.env.PROC_BRIDGE_CODEGRAPH_BIN;

describe.skipIf(!REAL_BIN)("CodeGraph 1.6.2 on a blanked header", () => {
  it("finds the class and its base", () => {
    const dir = join(tmp, "src");
    mkdirSync(dir);
    writeFileSync(join(dir, "Base.h"), "class CBase {\n};\n");
    writeFileSync(join(dir, "Item.h"), blank("class _XYZEXPORT CItem : public CBase {\n  int n;\n};\n"));
    const run = (args: string[]) => spawnSync(REAL_BIN as string, args, { encoding: "utf8" });
    expect(run(["init", "-y", dir]).status).toBe(0);
    expect(run(["query", "CItem", "-p", dir]).stdout).toContain("class");
  });
});
