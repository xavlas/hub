// The writer of one journey (command journey, skills/kanopai-write): from a description file of the journey's steps
// and the business rules read in the code, two pure deltas, the rules into functional/<app> and the steps into
// process/<app>. Bounded to one process: every process item belongs to it, nothing is removed, and an element another
// tool (or a person) wrote last is never restated. The rule key is deterministic, so two passes do not create the same
// rule twice: rule:{norm(Class.method)}:{norm(title)}, or the key of an existing rule implemented by the same method at
// the same line or with the same title (HubFacts, read by journey-hub.ts before building).
import { readFileSync } from "node:fs";
import type { AttrValue, DeltaItem, EvidenceSpec, Ref, SubmissionHeader } from "@kanopai/server/contract";
import type { Delta } from "./delta.ts";

export const JOURNEY_TOOL = { name: "kanopai-journey", version: "0.1.0" } as const;
export const FUNCTIONAL_DEFAULT_VERSION = "1.1.0";
export const PROCESS_DEFAULT_VERSION = "1.2.0";

export class JourneyError extends Error {
  override name = "JourneyError";
}

export interface DataUse {
  graph: string;
  key: string;
  access: "read" | "write" | "read_write" | "unknown";
}

export interface Realizer {
  link: "ui_realizes" | "engine_realizes" | "implemented_by" | "realizes";
  graph: string;
  key: string;
  basis?: string;
  /** "path:line" read in the code; with a technical source it makes the evidence family code. */
  citation?: string;
}

export interface Flow {
  to: string;
  condition?: string;
  default?: boolean;
}

export interface Step {
  id: string;
  type: "task" | "gateway" | "event";
  title: string;
  lane: string;
  /** task_kind of a task (user by default), kind of a gateway (exclusive) or of an event (start, end, intermediate). */
  kind?: string;
  trigger?: "none" | "message" | "timer";
  description?: string;
  realized_by: Realizer[];
  next: Flow[];
  uses_data: DataUse[];
}

export interface Rule {
  title: string;
  condition: string;
  effect: string;
  /** Technical key of the method holding the condition (technical graph of the journey). */
  method: string;
  /** "path:line" of the condition (the test, not the throw). */
  citation: string;
  steps: string[];
  uses_data: DataUse[];
  module?: string;
  /** The key of an existing rule to restate, when the agent knows it. */
  key?: string;
}

export interface Lane {
  id: string;
  title: string;
  kind: "actor" | "system" | "external";
}

export interface Journey {
  application: string;
  process: string;
  title: string;
  description?: string;
  module?: string;
  pass: number;
  lanes: Lane[];
  steps: Step[];
  rules: Rule[];
  technical_graph: string;
  functional_graph: string;
  process_graph: string;
}

/** An existing rule implemented by a method, as the hub holds it. */
export interface ExistingRule {
  key: string;
  title: string;
  path: string | null;
  line: number | null;
  /** Tool that wrote the rule last, null when a person or a tool without a name did. */
  tool: string | null;
  /** The hub flags the code_implements link: the body of the method changed since the rule was read. */
  codeChanged?: boolean;
}

export interface HubFacts {
  functionalVersion: string | null;
  processVersion: string | null;
  /** Per method key: null when the technical graph lacks it, else the rules code_implements links tie it to. */
  methods: Map<string, ExistingRule[] | null>;
  /**
   * Methods the technical graph still holds, retired: removed from the code by a later reading. The hub refuses a
   * link to a retired element, so the rule is tied to a declared gap, as for a method the graph never had.
   */
  retiredMethods?: ReadonlySet<string>;
  /** Writer tool of existing elements, by "<graph>::<natural key>" for nodes and linkId() for links. */
  writers: Map<string, string | null>;
  /** Natural keys of the elements of the process the hub holds (nodes), to report the ones the description lacks. */
  processKeys: string[];
}

export interface JourneyOutput {
  functional: Delta;
  process: Delta;
  report: string[];
}

const ID = /^[a-z0-9][a-z0-9-]*$/;
const CITATION = /^(.+):(\d+)(?:-\d+)?$/;
const TASK_KINDS = ["user", "service", "script", "manual", "send", "receive", "business_rule", "other"];
const ACCESS = ["read", "write", "read_write", "unknown"];
const LINKS = ["ui_realizes", "engine_realizes", "implemented_by", "realizes"];

/** norm(x) of the catalog: NFKD, diacritics removed, lower case, runs outside [a-z0-9] -> "-", trimmed. */
export function norm(x: string): string {
  return x
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "Class.method" of a technical key "method:<path>#<pkg>::<Class>::<method>[~n]"; the last segments otherwise. */
export function methodScope(key: string): string {
  const qualified = (key.includes("#") ? key.slice(key.indexOf("#") + 1) : key.slice(key.indexOf(":") + 1)).replace(
    /~\d+$/,
    "",
  );
  const parts = qualified.split(/::|\./).filter((p) => p !== "");
  const type = key.slice(0, key.indexOf(":"));
  return (type === "method" || type === "function" ? parts.slice(-2) : parts.slice(-1)).join(".");
}

export function ruleKey(scope: string, title: string): string {
  return `rule:${norm(scope)}:${norm(title)}`;
}

export function parseCitation(citation: string | null | undefined): { path: string; line: number } | null {
  const m = CITATION.exec(citation ?? "");
  return m ? { path: m[1] as string, line: Number(m[2]) } : null;
}

/** Identity of a link in HubFacts.writers: type, then both endpoints as "<graph>::<key>". */
export function linkId(type: string, source: string, target: string): string {
  return `${type}|${source}|${target}`;
}

// ------------------------------------------------------------------------------------------------- the description

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function text(o: Obj, field: string, where: string, required = true): string | undefined {
  const v = o[field];
  if (v === undefined && !required) return undefined;
  if (typeof v !== "string" || v.trim() === "") throw new JourneyError(`${where}.${field} must be a non-empty string`);
  return v.trim();
}

function list(o: Obj, field: string, where: string): unknown[] {
  const v = o[field];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new JourneyError(`${where}.${field} must be a list`);
  return v;
}

function dataUses(o: Obj, where: string): DataUse[] {
  return list(o, "uses_data", where).map((d, i) => {
    const w = `${where}.uses_data[${i}]`;
    if (!isObj(d)) throw new JourneyError(`${w} must be an object`);
    const access = d.access ?? "unknown";
    if (typeof access !== "string" || !ACCESS.includes(access))
      throw new JourneyError(`${w}.access must be one of ${ACCESS.join(", ")}`);
    return {
      graph: text(d, "graph", w) as string,
      key: text(d, "key", w) as string,
      access: access as DataUse["access"],
    };
  });
}

/** Reads and checks a description file (JSON). Every error names the field. */
export function readJourney(path: string): Journey {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new JourneyError(`cannot read the journey description ${path}: ${(e as Error).message}`);
  }
  return parseJourney(raw);
}

export function parseJourney(raw: unknown): Journey {
  if (!isObj(raw)) throw new JourneyError("the journey description must be a JSON object");
  const application = text(raw, "application", "journey") as string;
  const process = text(raw, "process", "journey") as string;
  if (!ID.test(process)) throw new JourneyError(`journey.process ${JSON.stringify(process)} must match [a-z0-9-]`);
  const pass = raw.pass ?? 1;
  if (pass !== 1 && pass !== 2) throw new JourneyError("journey.pass must be 1 or 2");

  const lanes = list(raw, "lanes", "journey").map((l, i): Lane => {
    const w = `lanes[${i}]`;
    if (!isObj(l)) throw new JourneyError(`${w} must be an object`);
    const id = text(l, "id", w) as string;
    if (!ID.test(id)) throw new JourneyError(`${w}.id must match [a-z0-9-]`);
    const kind = l.kind ?? "system";
    if (kind !== "actor" && kind !== "system" && kind !== "external")
      throw new JourneyError(`${w}.kind must be actor, system or external`);
    return { id, title: text(l, "title", w) as string, kind };
  });
  if (lanes.length === 0) throw new JourneyError("journey.lanes must hold at least one lane");
  const laneIds = new Set(lanes.map((l) => l.id));

  const steps = list(raw, "steps", "journey").map((s, i): Step => {
    const w = `steps[${i}]`;
    if (!isObj(s)) throw new JourneyError(`${w} must be an object`);
    const id = text(s, "id", w) as string;
    if (!ID.test(id)) throw new JourneyError(`${w}.id must match [a-z0-9-]`);
    const type = s.type ?? "task";
    if (type !== "task" && type !== "gateway" && type !== "event")
      throw new JourneyError(`${w}.type must be task, gateway or event`);
    const lane = text(s, "lane", w) as string;
    if (!laneIds.has(lane)) throw new JourneyError(`${w}.lane ${lane} is not a lane of the journey`);
    const kind = text(s, "kind", w, false);
    const allowed =
      type === "task" ? TASK_KINDS : type === "gateway" ? ["exclusive", "parallel"] : ["start", "end", "intermediate"];
    if (kind !== undefined && !allowed.includes(kind))
      throw new JourneyError(`${w}.kind of a ${type} must be one of ${allowed.join(", ")}`);
    if (type === "event" && kind === undefined) throw new JourneyError(`${w}.kind is required for an event`);
    const trigger = s.trigger;
    if (trigger !== undefined && trigger !== "none" && trigger !== "message" && trigger !== "timer")
      throw new JourneyError(`${w}.trigger must be none, message or timer`);
    const realized_by = list(s, "realized_by", w).map((r, j): Realizer => {
      const wr = `${w}.realized_by[${j}]`;
      if (!isObj(r)) throw new JourneyError(`${wr} must be an object`);
      const link = text(r, "link", wr) as string;
      if (!LINKS.includes(link)) throw new JourneyError(`${wr}.link must be one of ${LINKS.join(", ")}`);
      const citation = text(r, "citation", wr, false);
      if (citation !== undefined && parseCitation(citation) === null)
        throw new JourneyError(`${wr}.citation must be "path:line"`);
      return {
        link: link as Realizer["link"],
        graph: text(r, "graph", wr) as string,
        key: text(r, "key", wr) as string,
        ...(text(r, "basis", wr, false) ? { basis: text(r, "basis", wr) as string } : {}),
        ...(citation ? { citation } : {}),
      };
    });
    const next = list(s, "next", w).map((f, j): Flow => {
      if (typeof f === "string") return { to: f };
      const wf = `${w}.next[${j}]`;
      if (!isObj(f)) throw new JourneyError(`${wf} must be a step id or {to, condition?, default?}`);
      return {
        to: text(f, "to", wf) as string,
        ...(text(f, "condition", wf, false) ? { condition: text(f, "condition", wf) as string } : {}),
        ...(f.default === true ? { default: true } : {}),
      };
    });
    return {
      id,
      type,
      title: text(s, "title", w) as string,
      lane,
      ...(kind ? { kind } : {}),
      ...(trigger ? { trigger } : {}),
      ...(text(s, "description", w, false) ? { description: text(s, "description", w) as string } : {}),
      realized_by,
      next,
      uses_data: dataUses(s, w),
    };
  });
  if (steps.length === 0) throw new JourneyError("journey.steps must hold at least one step");
  const stepIds = new Set<string>();
  for (const s of steps) {
    if (stepIds.has(s.id)) throw new JourneyError(`step id ${s.id} is used twice`);
    stepIds.add(s.id);
  }
  for (const s of steps)
    for (const f of s.next)
      if (!stepIds.has(f.to)) throw new JourneyError(`step ${s.id}: next ${f.to} is not a step of the journey`);

  const rules = list(raw, "rules", "journey").map((r, i): Rule => {
    const w = `rules[${i}]`;
    if (!isObj(r)) throw new JourneyError(`${w} must be an object`);
    const citation = text(r, "citation", w) as string;
    if (parseCitation(citation) === null)
      throw new JourneyError(`${w}.citation must be "path:line" (the line of the condition)`);
    const key = text(r, "key", w, false);
    if (key !== undefined && !/^rule:[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/.test(key))
      throw new JourneyError(`${w}.key must be a rule key rule:<scope>:<title>`);
    const ruleSteps = list(r, "steps", w).map((x) => String(x));
    for (const s of ruleSteps)
      if (!stepIds.has(s)) throw new JourneyError(`${w}.steps: ${s} is not a step of the journey`);
    return {
      title: text(r, "title", w) as string,
      condition: text(r, "condition", w) as string,
      effect: text(r, "effect", w) as string,
      method: text(r, "method", w) as string,
      citation,
      steps: ruleSteps,
      uses_data: dataUses(r, w),
      ...(text(r, "module", w, false) ? { module: text(r, "module", w) as string } : {}),
      ...(key ? { key } : {}),
    };
  });

  return {
    application,
    process,
    title: text(raw, "title", "journey") as string,
    ...(text(raw, "description", "journey", false) ? { description: text(raw, "description", "journey") } : {}),
    ...(text(raw, "module", "journey", false) ? { module: text(raw, "module", "journey") } : {}),
    pass,
    lanes,
    steps,
    rules,
    technical_graph: text(raw, "technical_graph", "journey", false) ?? `technical/${application}`,
    functional_graph: text(raw, "functional_graph", "journey", false) ?? `functional/${application}`,
    process_graph: text(raw, "process_graph", "journey", false) ?? `process/${application}`,
  };
}

// ------------------------------------------------------------------------------------------------- the rule keys

export interface RuleResolution {
  rule: Rule;
  key: string;
  /** How the key was found: given by the description, an existing rule of the same method, or new. */
  how: "given" | "same_line" | "same_title" | "new";
  /** The method is not in the technical graph: the code_implements link is a declared gap. */
  unresolved: boolean;
  /** An existing rule of the same method within 12 lines, not taken as the same rule: reported. */
  near: ExistingRule | null;
}

/** The key of each rule, from the description and the rules the hub already ties to the same method. */
export function resolveRules(
  j: Journey,
  methods: HubFacts["methods"],
  retired: ReadonlySet<string> = new Set(),
): RuleResolution[] {
  const out = j.rules.map((rule): RuleResolution => {
    const existing = methods.get(rule.method);
    const unresolved = existing === null || retired.has(rule.method);
    const own = ruleKey(methodScope(rule.method), rule.title);
    if (rule.key) return { rule, key: rule.key, how: "given", unresolved, near: null };
    const at = parseCitation(rule.citation);
    const rules = existing ?? [];
    const sameLine = rules.find((e) => e.path === at?.path && e.line === at?.line);
    if (sameLine) return { rule, key: sameLine.key, how: "same_line", unresolved, near: null };
    const sameTitle = rules.find((e) => e.key === own || norm(e.title) === norm(rule.title));
    if (sameTitle) return { rule, key: sameTitle.key, how: "same_title", unresolved, near: null };
    const near =
      rules
        .filter((e) => e.path === at?.path && e.line !== null && Math.abs(e.line - (at?.line ?? 0)) <= 12)
        .sort((a, b) => Math.abs((a.line ?? 0) - (at?.line ?? 0)) - Math.abs((b.line ?? 0) - (at?.line ?? 0)))[0] ??
      null;
    return { rule, key: own, how: "new", unresolved, near };
  });
  const seen = new Map<string, string>();
  for (const r of out) {
    const other = seen.get(r.key);
    if (other !== undefined)
      throw new JourneyError(
        `rules "${other}" and "${r.rule.title}" resolve to the same rule ${r.key} (same method and line, or same title): merge them, or cite each at the line of its own condition`,
      );
    seen.set(r.key, r.rule.title);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------- the deltas

const at = (graph: string, key: string) => `${graph}::${key}`;
type KeyRef = { key: string; graph?: string };
const atLeast = (version: string, min: string) => {
  const [a, b, c] = version.split(".").map(Number);
  const [x, y, z] = min.split(".").map(Number);
  return (a ?? 0) - (x ?? 0) || (b ?? 0) - (y ?? 0) || (c ?? 0) - (z ?? 0);
};

const PERIMETER_DEPTH =
  "one process per journey written: its steps, flows and what realises them; its rules with condition, effect and the line of code";

function header(
  j: Journey,
  graph: string,
  ontology: string,
  existing: string | null,
  title: string,
  covers: string,
): SubmissionHeader {
  return {
    graph,
    ontology: `${ontology}@${existing ?? (ontology === "functional" ? FUNCTIONAL_DEFAULT_VERSION : PROCESS_DEFAULT_VERSION)}`,
    title,
    // A graph that exists keeps its scope and its perimeter: this delta adds one journey to it.
    ...(existing === null
      ? {
          scope: [`application:${j.application}`],
          // excludes and depth are required by the process producer's checks (process submit).
          perimeter: { covers, excludes: [], depth: PERIMETER_DEPTH, coverage: "partial" as const },
        }
      : {}),
    tool: { name: JOURNEY_TOOL.name, version: JOURNEY_TOOL.version, run_id: `${j.process}-pass-${j.pass}` },
  };
}

/** Builds the two deltas and the report. Pure: what the hub holds comes in facts. */
export function buildJourney(j: Journey, facts: HubFacts): JourneyOutput {
  const report: string[] = [];
  const retiredMethods = facts.retiredMethods ?? new Set<string>();
  const resolved = resolveRules(j, facts.methods, retiredMethods);
  const F = j.functional_graph;
  const P = j.process_graph;
  const T = j.technical_graph;
  const fVersion = facts.functionalVersion ?? FUNCTIONAL_DEFAULT_VERSION;
  const withCondition = atLeast(fVersion, "1.1.0") >= 0;
  const pVersion = facts.processVersion ?? PROCESS_DEFAULT_VERSION;
  const ours = (id: string) => {
    const w = facts.writers.get(id);
    return w === undefined || w === JOURNEY_TOOL.name;
  };
  const skipped: string[] = [];

  // ---- functional: the rules, their code_implements links, the data they use
  const fItems: DeltaItem[] = [];
  const fLinks = new Set<string>();
  const unresolvedName = (method: string) => methodScope(method);
  const unresolvedKey = (method: string, kind: string) => `unresolved:${kind}:${unresolvedName(method)}`;
  const fKind = withCondition ? "method" : "other";
  const addedUnresolved = new Set<string>();
  const ruleEvidence = (r: RuleResolution): EvidenceSpec[] =>
    r.unresolved
      ? [
          {
            family: "inference",
            target: { uri: `code:${r.rule.citation}` },
            note: `condition read in the code at ${r.rule.citation}; the method ${r.rule.method} is not in ${T}`,
          },
        ]
      : [{ family: "code", target: { element: { key: r.rule.method, graph: T } }, citation: r.rule.citation }];

  for (const r of resolved) {
    const ruleId = at(F, r.key);
    const mine = ours(ruleId);
    if (!mine) skipped.push(`${ruleId} (written by ${facts.writers.get(ruleId) ?? "a person"})`);
    if (mine) {
      fItems.push({
        op: "upsert_node",
        key: r.key,
        type: "business_rule",
        attributes: {
          title: r.rule.title,
          scope: methodScope(r.rule.method),
          ...((r.rule.module ?? j.module) ? { module: (r.rule.module ?? j.module) as string } : {}),
          ...(withCondition ? { condition: r.rule.condition, effect: r.rule.effect } : {}),
        },
        evidence: ruleEvidence(r),
      });
    }
    let source: Ref = { key: r.rule.method, graph: T };
    if (r.unresolved) {
      const key = unresolvedKey(r.rule.method, fKind);
      source = { key };
      if (!addedUnresolved.has(key) && ours(at(F, key))) {
        addedUnresolved.add(key);
        fItems.push({
          op: "upsert_node",
          key,
          type: "unresolved_reference",
          attributes: {
            name: unresolvedName(r.rule.method),
            expected_kind: fKind,
            searched_graphs: [T],
            hint: `method ${r.rule.method}, cited at ${r.rule.citation}`,
          },
          gap: { reason: "unresolved_target" },
          evidence: ruleEvidence(r),
        });
      }
    }
    const implId = linkId("code_implements", r.unresolved ? at(F, source.key as string) : at(T, r.rule.method), ruleId);
    if (ours(implId) && !fLinks.has(implId)) {
      fLinks.add(implId);
      fItems.push({
        op: "upsert_link",
        type: "code_implements",
        source,
        target: { key: r.key },
        attributes: { basis: "the condition of the rule, read in the code" },
        ...(r.unresolved ? { gap: { reason: "unresolved_target" as const } } : {}),
        evidence: ruleEvidence(r),
      });
    }
    if (!mine) continue;
    for (const d of r.rule.uses_data) {
      const id = linkId("uses_data", ruleId, at(d.graph, d.key));
      if (!ours(id) || fLinks.has(id)) continue;
      fLinks.add(id);
      fItems.push({
        op: "upsert_link",
        type: "uses_data",
        source: { key: r.key },
        target: { key: d.key, graph: d.graph },
        attributes: { access: d.access },
        evidence: ruleEvidence(r),
      });
    }
  }

  // ---- process: the process, its lanes, steps and flows, what realizes each step
  const p = j.process;
  const pItems: DeltaItem[] = [];
  const pLinks = new Set<string>();
  const stepKey = (s: Step) => `${s.type}:${p}/${s.id}`;
  const byId = new Map(j.steps.map((s) => [s.id, s]));
  const note = `journey ${p} written by ${JOURNEY_TOOL.name}, pass ${j.pass}`;
  const described: EvidenceSpec[] = [{ family: "inference", target: { uri: `journey:${p}` }, note }];
  const node = (key: string, type: string, attributes: Record<string, AttrValue>) => {
    if (!ours(at(P, key))) {
      skipped.push(`${at(P, key)} (written by ${facts.writers.get(at(P, key)) ?? "a person"})`);
      return;
    }
    pItems.push({
      op: "upsert_node",
      key,
      type,
      attributes,
      evidence: described,
    });
  };
  const link = (
    type: string,
    source: KeyRef,
    target: KeyRef,
    evidence: EvidenceSpec[],
    attributes: Record<string, string | number | boolean> = {},
    gap = false,
  ) => {
    const id = linkId(type, at(source.graph ?? P, source.key), at(target.graph ?? P, target.key));
    if (pLinks.has(id) || !ours(id)) return;
    pLinks.add(id);
    pItems.push({
      op: "upsert_link",
      type,
      source,
      target,
      ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      ...(gap ? { gap: { reason: "unresolved_target" as const } } : {}),
      evidence,
    });
  };

  node(`process:${p}`, "process", {
    process: p,
    title: j.title,
    ...(j.description ? { description: j.description } : {}),
    ...(j.module ? { module: j.module } : {}),
  });
  j.lanes.forEach((l, i) => {
    node(`lane:${p}/${l.id}`, "lane", { process: p, title: l.title, lane_kind: l.kind, order: i + 1 });
    link("process_contains", { key: `process:${p}` }, { key: `lane:${p}/${l.id}` }, described);
  });
  for (const s of j.steps) {
    const key = stepKey(s);
    const common = { process: p, title: s.title, ...(s.description ? { description: s.description } : {}) };
    if (s.type === "task") node(key, "task", { ...common, task_kind: s.kind ?? "user" });
    else if (s.type === "gateway") node(key, "gateway", { ...common, kind: s.kind ?? "exclusive" });
    else node(key, "event", { ...common, kind: s.kind as string, trigger: s.trigger ?? "none" });
    link("lane_member", { key: `lane:${p}/${s.lane}` }, { key }, described);
    if (s.type === "event" && s.kind === "start") link("starts_with", { key: `process:${p}` }, { key }, described);
    if (s.type === "event" && s.kind === "end") link("ends", { key }, { key: `process:${p}` }, described);
    s.next.forEach((f, i) => {
      const to = byId.get(f.to) as Step;
      link("sequence_flow", { key }, { key: stepKey(to) }, described, {
        ...(f.condition ? { condition: f.condition } : {}),
        ...(f.default ? { is_default: true } : {}),
        order: i + 1,
      });
    });
    for (const r of s.realized_by) {
      const code = r.citation !== undefined && r.graph.startsWith("technical/");
      const evidence: EvidenceSpec[] = code
        ? [{ family: "code", target: { element: { key: r.key, graph: r.graph } }, citation: r.citation as string }]
        : [
            {
              family: "inference",
              target: { element: { key: r.key, graph: r.graph } },
              note: `${r.basis ?? "named by the journey description"}${r.citation ? ` (${r.citation})` : ""}`,
            },
          ];
      link(r.link, { key: r.key, graph: r.graph }, { key }, evidence, r.basis ? { basis: r.basis } : {});
    }
    for (const d of s.uses_data)
      link("uses_data", { key }, { key: d.key, graph: d.graph }, described, { access: d.access });
  }
  // Rules into the steps: a rule realizes a task; a gateway or an event is implemented by the method of its rule.
  for (const r of resolved) {
    for (const id of r.rule.steps) {
      const s = byId.get(id) as Step;
      if (s.type === "task") {
        link(
          "realizes",
          { key: r.key, graph: F },
          { key: stepKey(s) },
          [
            {
              family: "inference",
              target: { element: { key: r.key, graph: F } },
              note: `the rule applies in this step (${note})`,
            },
          ],
          { basis: "rule read in the code of the step" },
        );
      } else if (r.unresolved) {
        const key = `unresolved:method:${unresolvedName(r.rule.method)}`;
        if (ours(at(P, key)) && !pItems.some((i) => i.op === "upsert_node" && i.key === key)) {
          pItems.push({
            op: "upsert_node",
            key,
            type: "unresolved_reference",
            attributes: {
              name: unresolvedName(r.rule.method),
              expected_kind: "method",
              searched_graphs: [T],
              hint: `method ${r.rule.method}, cited at ${r.rule.citation}`,
            },
            gap: { reason: "unresolved_target" },
            evidence: ruleEvidence(r),
          });
        }
        link(
          "implemented_by",
          { key },
          { key: stepKey(s) },
          ruleEvidence(r),
          { basis: `condition of the rule: ${r.rule.title}` },
          true,
        );
      } else {
        link("implemented_by", { key: r.rule.method, graph: T }, { key: stepKey(s) }, ruleEvidence(r), {
          basis: `condition of the rule: ${r.rule.title}`,
        });
      }
    }
  }

  // ---- the report
  const count = (how: RuleResolution["how"]) => resolved.filter((r) => r.how === how).length;
  report.push(
    `journey ${p} (pass ${j.pass}): ${j.steps.length} steps in ${j.lanes.length} lanes, ${resolved.length} rules: ` +
      `${count("new")} new, ${count("same_line") + count("same_title")} found on their method, ${count("given")} given`,
  );
  report.push(
    `functional delta: ${F} (functional@${fVersion}${facts.functionalVersion === null ? ", new graph" : ""}), ${fItems.length} items`,
  );
  report.push(
    `process delta: ${P} (process@${pVersion}${facts.processVersion === null ? ", new graph" : ""}), ${pItems.length} items`,
  );
  if (!withCondition)
    report.push(
      `warning: ${F} is at functional@${fVersion}: condition and effect are left out; migrate the graph to functional@${FUNCTIONAL_DEFAULT_VERSION} (replace submission, reviewed) to keep them`,
    );
  for (const r of resolved.filter((x) => x.how === "same_line" || x.how === "same_title"))
    report.push(
      `  same rule: "${r.rule.title}" -> ${r.key} (${r.how.replace("_", " ")} on ${methodScope(r.rule.method)})`,
    );
  for (const r of resolved.filter((x) => x.near !== null))
    report.push(
      `  check: "${r.rule.title}" (${r.rule.citation}) is new, but ${r.near?.key} sits on the same method at line ${r.near?.line}: if it is the same rule, give its key`,
    );
  for (const r of resolved.filter((x) => x.unresolved))
    report.push(
      retiredMethods.has(r.rule.method)
        ? `  gap: method ${r.rule.method} was removed from the code (retired in ${T}); the rule "${r.rule.title}" is tied to it as a declared gap: cite the method that carries the rule now, or take the rule out of the description and retire it`
        : `  gap: method ${r.rule.method} is not in ${T}; the rule "${r.rule.title}" is tied to it as a declared gap`,
    );
  for (const r of resolved.filter((x) => !x.unresolved))
    if ((facts.methods.get(r.rule.method) ?? []).find((e) => e.key === r.key)?.codeChanged)
      report.push(
        `  to review: ${r.key}: the code of ${methodScope(r.rule.method)} changed since the rule was read; restating its link clears the flag, so re-read ${r.rule.citation} before submitting (view:to_review)`,
      );
  for (const s of skipped) report.push(`  not restated, another writer: ${s}`);
  const keys = new Set(pItems.filter((i) => i.op === "upsert_node").map((i) => (i as { key: string }).key));
  // The process and its lanes are described too, even when another writer's version is kept.
  keys.add(`process:${p}`);
  for (const l of j.lanes) keys.add(`lane:${p}/${l.id}`);
  for (const s of j.steps) keys.add(stepKey(s));
  for (const k of facts.processKeys.filter((k) => !keys.has(k)).sort())
    report.push(
      `  stale: ${k} is in the hub and not in the description (not removed: remove it in a delta if it is gone)`,
    );

  return {
    functional: {
      header: header(
        j,
        F,
        "functional",
        facts.functionalVersion,
        `Journey ${p}: business rules read in the code, pass ${j.pass}`,
        `business rules read in the code, journey by journey (first: ${j.title})`,
      ),
      items: fItems,
    },
    process: {
      header: header(
        j,
        P,
        "process",
        facts.processVersion,
        `Journey ${p}: steps, pass ${j.pass}`,
        `user journeys written from the code, one process per journey (first: ${j.title})`,
      ),
      items: pItems,
    },
    report,
  };
}
