// The field adaptation of the template reader (docs/FIELD-ADAPT-BRIEF.md, decision 3): a custom tag that renders a
// template by name, the loader's fallback suffix, template roots outside the repository, and the perimeter header.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv, parseRenderTags } from "../src/config.ts";
import { type ParseResult, parseToDelta } from "../src/pipeline.ts";
import { readTemplate } from "../src/templates.ts";
import { checkDelta, toolPrincipal } from "./kernel.ts";
import { TOY_ROOT, toyTechnical } from "./toy-technical.ts";

const T = (p: string) => `template:src/main/webapp/${p}`;
const keyOf = (r: unknown) => (r as { key: string }).key;
const RECEIPT = T("WEB-INF/jsp/invoice/receipt.jsp");

const FIELD_ENV = {
  APP: "toyapp",
  CODEBASE: TOY_ROOT,
  RENDER_TAGS: "toy:render:name:.vt",
  TEMPLATE_FALLBACK_SUFFIX: "_default",
  EXTERNAL_TEMPLATE_ROOTS: "/delivery/templates, /delivery/custom/",
};

let dir: string;

async function parse(env: Record<string, string>) {
  const c = configFromEnv({ ...env, ON_BEHALF_OF: "operator" });
  const r: ParseResult = await parseToDelta({
    ...c,
    deltaFile: join(dir, `${Object.keys(env).length}.ndjson`),
    technical: toyTechnical(),
    now: new Date("2026-10-20T12:00:00Z"),
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  const header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  const items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
  return {
    r,
    header,
    items,
    nodes: items.filter((i): i is UpsertNodeItem => i.op === "upsert_node"),
    links: items.filter((i): i is UpsertLinkItem => i.op === "upsert_link"),
  };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "web-ui-render-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("RENDER_TAGS", () => {
  it("parses prefix:tag:attribute[:suffix], comma-separated, and refuses anything else", () => {
    expect(parseRenderTags("x:templateVelocity:source:.vt, y:t:a")).toEqual([
      { prefix: "x", tag: "templateVelocity", attribute: "source", suffix: ".vt" },
      { prefix: "y", tag: "t", attribute: "a", suffix: "" },
    ]);
    expect(parseRenderTags("")).toEqual([]);
    expect(() => parseRenderTags("x:tag")).toThrow(ConfigError);
    expect(() => parseRenderTags("x:tag:a:.vt:more")).toThrow(ConfigError);
  });

  it("makes the reader list the template a configured tag names, with the suffix, whatever the case of the tag", () => {
    const tags = parseRenderTags("x:templateVelocity:source:.vt");
    const src = '<x:templateVelocity source="a/b"/>\n<x:other source="c.vt"/>\n<x:templateVelocity source=""/>';
    expect(readTemplate(src, "jsp", tags).includes).toEqual([
      { written: "a/b", mechanism: "render_tag", line: 1, templateName: true, suffix: ".vt" },
    ]);
    expect(readTemplate(src, "jsp").includes).toEqual([]);
  });
});

describe("the field variables on the toy application", () => {
  let out: Awaited<ReturnType<typeof parse>>;
  beforeAll(async () => {
    out = await parse(FIELD_ENV);
  });
  const link = (source: string, target: string) =>
    out.links.find((l) => l.type === "includes" && keyOf(l.source) === source && keyOf(l.target) === target);

  it("links a JSP to the template its custom tag renders", () => {
    expect(link(RECEIPT, T("WEB-INF/vm/invoice/layout.vt"))?.attributes).toMatchObject({
      mechanisms: ["render_tag"],
      written: ["invoice/layout.vt"],
    });
    expect(link(RECEIPT, T("WEB-INF/vm/invoice/layout.vt"))?.gap).toBeUndefined();
  });

  it("retries a name with the fallback suffix before its extension", () => {
    expect(link(RECEIPT, T("WEB-INF/vm/invoice/footer_default.vt"))?.attributes).toMatchObject({
      mechanisms: ["render_tag"],
      written: ["invoice/footer.vt"],
    });
    expect(out.r.stats.includes.fallback).toBe(1);
  });

  it("declares a name no root of the repository holds as an external_dependency gap when roots are declared external", () => {
    const gap = out.nodes.find((n) => n.key === "unresolved:template:branding/banner.vt");
    expect(gap?.gap?.reason).toBe("external_dependency");
    expect(out.links.find((l) => keyOf(l.source) === RECEIPT && keyOf(l.target) === gap?.key)?.gap?.reason).toBe(
      "external_dependency",
    );
    // The #parse of a template that does not exist follows the same rule: the loader would look in those roots first.
    expect(out.nodes.find((n) => n.key === "unresolved:template:invoice/tax.vt")?.gap?.reason).toBe(
      "external_dependency",
    );
    expect(out.r.stats.includes.external).toBe(2);
  });

  it("passes the kernel's validation", () => {
    const principal = toolPrincipal("web-ui", "web_ui/toyapp", ["application:toyapp", "repository:toyapp"]);
    const { errors, endpointErrors, missing } = checkDelta(out.header, out.items, principal);
    expect({ errors, endpointErrors, missing }).toEqual({ errors: [], endpointErrors: [], missing: [] });
  }, 20_000);

  it("keeps the unresolved_target gap and ignores the tag when the variables are not set", async () => {
    const plain = await parse({ APP: "toyapp", CODEBASE: TOY_ROOT });
    expect(plain.links.filter((l) => keyOf(l.source) === RECEIPT)).toEqual([]);
    expect(plain.nodes.find((n) => n.key === "unresolved:template:invoice/tax.vt")?.gap?.reason).toBe(
      "unresolved_target",
    );
    expect(plain.r.stats.includes.fallback).toBe(0);
  });

  it("declares JavaScript excluded in the perimeter and counts the Ajax calls seen in templates", () => {
    const excl = out.header.perimeter?.excludes?.[0] ?? "";
    expect(excl).toMatch(/JavaScript files/);
    expect(excl).toContain(`${out.r.stats.ajaxCalls} Ajax calls seen in templates`);
    expect(out.r.stats.ajaxCalls).toBeGreaterThan(0);
  });
});
