// The scan: the service definitions and the service ECAs of the components of one application read into
// transaction_engine@1.0.0 nodes and links, and the Java classes that implement the services resolved in the technical
// graph. What is not understood is a declared gap or a count, never an invention.
//
// Shape (docs/OFBIZ-DEMO-BRIEF.md decision 4): a service is a transaction with one step "invoke". The step holds a
// check per permission-service, required permission and implemented service, and an action per ECA rule action whose
// trigger is the service. A next_step goes from the trigger's step to the action service's step when both are in the
// graph. The implementing class is linked from the technical graph (code_implements).
import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pool, type TechFile, type TechnicalIndex, type TechSymbol } from "@kanopai/producer-data-access/hub";
import { sha256 } from "@kanopai/producer-database/sql";
import type { AttrValue, GapReason } from "@kanopai/server/contract";
import { type Component, discoverComponents, locate, selectComponents } from "./components.ts";
import {
  type Cited,
  type EcaAction,
  type EcaRule,
  readEcaFile,
  readServiceFile,
  type ServiceDef,
  serviceFiles,
} from "./read.ts";

export type Kind = "transaction" | "step" | "check" | "action";
export type LinkType = "has_step" | "next_step" | "has_check" | "has_action" | "code_implements";

export type End = { graph: "own"; key: string } | { graph: "technical"; key: string } | { graph: "gap"; key: string };

export interface GraphNode {
  key: string;
  kind: Kind;
  label: string;
  attributes: Record<string, AttrValue>;
  cite: Cited;
}

export interface GraphLink {
  type: LinkType;
  source: End;
  target: End;
  attributes: Record<string, AttrValue>;
  cite: Cited;
  gap?: { reason: GapReason; detail: string };
}

export interface GapNode {
  key: string;
  expected: "class" | "other";
  name: string;
  reason: GapReason;
  hint: string;
  searched: string[];
  occurrences: number;
  cite: Cited;
}

export interface ScanStats {
  components: string[];
  files: { model: number; eca: number; missing: number };
  services: { read: number; duplicates: number; byEngine: Record<string, number> };
  checks: Record<string, number>;
  eca: {
    /** Rules declared anywhere in the repository. */
    rules: number;
    /** Rules whose trigger is a service of this graph. */
    held: number;
    /** Rules whose trigger is a service of another component: written by the run of that component. */
    otherGraph: number;
    /** Rules whose trigger is no service of the repository: counted, not written. */
    triggerUnknown: number;
    actions: number;
    /** Actions whose service is in this graph (a next_step is written) and actions whose service is not. */
    actionsInGraph: number;
    actionsElsewhere: number;
  };
  code: Record<string, number>;
  /** Groups: engine="group" services with their invoked services kept as an attribute. */
  groupInvokes: number;
  entities: number;
  nextSteps: number;
}

export interface ScanResult {
  nodes: GraphNode[];
  links: GraphLink[];
  gaps: GapNode[];
  stats: ScanStats;
  snapshot: string;
}

export interface ScanInput {
  codebase: string;
  app: string;
  /** COMPONENTS: the component names to read, or null for the ones the application slug stands for. */
  components: readonly string[] | null;
  technical: TechnicalIndex;
  log?: (m: string) => void;
}

/** A character of a key of the kernel (transaction_engine natural keys). */
const keySafe = (s: string) => s.replace(/[^A-Za-z0-9_.$#-]/g, "_");
const simple = (fqn: string) => fqn.slice(fqn.lastIndexOf(".") + 1);

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

/** The class name a service names: its location and invoke, or the engine when it has no location. */
function classOf(s: ServiceDef): string {
  if (s.location === null) return s.engine;
  return s.invoke === null ? s.location : `${s.location}::${s.invoke}`;
}

const conditionsText = (r: EcaRule) => r.conditions.join(" and ");

function transitionText(r: EcaRule, a: EcaAction): string {
  const head = [r.event, a.mode].filter((x) => x !== null && x !== "").join(" ");
  const when = conditionsText(r);
  return when === "" ? head : `${head} when ${when}`;
}

type Code =
  | { kind: "linked"; class: TechSymbol; className: string; method: TechSymbol | null }
  | { kind: "gap"; node: GapNode; link: { reason: GapReason; detail: string }; scriptFile?: string }
  | { kind: "none" };

class Scanner {
  readonly nodes: GraphNode[] = [];
  readonly links: GraphLink[] = [];
  readonly stats: ScanStats = {
    components: [],
    files: { model: 0, eca: 0, missing: 0 },
    services: { read: 0, duplicates: 0, byEngine: {} },
    checks: {},
    eca: { rules: 0, held: 0, otherGraph: 0, triggerUnknown: 0, actions: 0, actionsInGraph: 0, actionsElsewhere: 0 },
    code: {},
    groupInvokes: 0,
    entities: 0,
    nextSteps: 0,
  };
  private readonly input: ScanInput;
  private readonly all: Component[];
  private readonly selected: Component[];
  private readonly hashes: string[] = [];
  private readonly gaps = new Map<string, GapNode>();
  private readonly javaRoots: string[];
  private readonly javaPaths = new Map<string, string | null>();

  constructor(input: ScanInput) {
    this.input = input;
    this.all = discoverComponents(input.codebase);
    this.selected = selectComponents(this.all, input.app, input.components);
    this.stats.components = this.selected.map((c) => c.name);
    this.javaRoots = this.all.map((c) => join(c.dir, "src", "main", "java")).filter((d) => existsSync(d));
  }

  /** Where the services of every component are defined, then the services of the selected ones in order. */
  private readServices(): { defs: ServiceDef[]; owner: Map<string, string> } {
    const owner = new Map<string, string>();
    const defs: ServiceDef[] = [];
    const chosen = new Set(this.selected.map((c) => c.name));
    for (const c of this.all) {
      for (const f of serviceFiles(c, "model")) {
        if (!existsSync(join(this.input.codebase, f.file))) {
          this.stats.files.missing++;
          continue;
        }
        const r = readServiceFile(this.input.codebase, f.file, c.name);
        if (chosen.has(c.name)) {
          this.stats.files.model++;
          this.hashes.push(`${f.file}\0${r.hash}`);
        }
        for (const s of r.items) {
          if (!owner.has(s.name)) owner.set(s.name, c.name);
          if (chosen.has(c.name)) defs.push(s);
        }
      }
    }
    return { defs, owner };
  }

  private readRules(): EcaRule[] {
    const chosen = new Set(this.selected.map((c) => c.name));
    const rules: EcaRule[] = [];
    for (const c of this.all) {
      for (const f of serviceFiles(c, "eca")) {
        if (!existsSync(join(this.input.codebase, f.file))) {
          this.stats.files.missing++;
          continue;
        }
        const r = readEcaFile(this.input.codebase, f.file, c.name);
        if (chosen.has(c.name)) this.stats.files.eca++;
        rules.push(...r.items);
        // The rules of any component can trigger a service of the graph: their files are part of the snapshot.
        this.hashes.push(`${f.file}\0${r.hash}`);
      }
    }
    return rules;
  }

  private gap(
    expected: "class" | "other",
    name: string,
    reason: GapReason,
    hint: string,
    searched: string[],
    cite: Cited,
  ): GapNode {
    const key = `unresolved:${expected}:${name}`;
    let g = this.gaps.get(key);
    if (g === undefined) {
      g = { key, expected, name, reason, hint, searched, occurrences: 0, cite };
      this.gaps.set(key, g);
    }
    g.occurrences++;
    return g;
  }

  /** The repository-relative path of a Java class, from the src/main/java roots of the components. */
  private javaPath(fqn: string): string | null {
    if (this.javaPaths.has(fqn)) return this.javaPaths.get(fqn) ?? null;
    const tail = `${fqn.split(".").join("/")}.java`;
    let found: string | null = null;
    for (const root of this.javaRoots) {
      if (existsSync(join(root, tail))) {
        found = `${relative(this.input.codebase, root).split(sep).join("/")}/${tail}`;
        break;
      }
    }
    this.javaPaths.set(fqn, found);
    return found;
  }

  private classSymbol(t: TechFile, name: string): TechSymbol | null {
    return (
      t.symbols.find(
        (s) =>
          (s.type === "class" || s.type === "interface") &&
          s.name === name &&
          (s.qualifiedName === name || s.qualifiedName.endsWith(`::${name}`) || s.qualifiedName.endsWith(`.${name}`)),
      ) ?? null
    );
  }

  private async java(s: ServiceDef): Promise<Code> {
    const fqn = s.location as string;
    const cite: Cited = { file: s.file, line: s.line };
    const searched = ["the Java sources of the repository", this.input.technical.graph];
    const path = this.javaPath(fqn);
    if (path === null) {
      bump(this.stats.code, "java class not in the repository");
      const external = !fqn.startsWith("org.apache.ofbiz.");
      const node = this.gap(
        "class",
        fqn,
        external ? "external_dependency" : "unresolved_target",
        `${fqn} is not a class of the repository (no src/main/java file of any component)`,
        searched,
        cite,
      );
      return { kind: "gap", node, link: { reason: node.reason, detail: node.hint } };
    }
    const t = await this.input.technical.symbols(path);
    const cls = t === null ? null : this.classSymbol(t, simple(fqn));
    if (t === null || cls === null) {
      bump(this.stats.code, "java class not in the technical graph");
      const node = this.gap(
        "class",
        fqn,
        "unresolved_target",
        `${fqn} is in the repository (${path}) but ${this.input.technical.graph} has no node for it`,
        searched,
        cite,
      );
      return { kind: "gap", node, link: { reason: node.reason, detail: node.hint } };
    }
    const method = s.invoke === null ? null : this.method(t, cls, s.invoke);
    bump(this.stats.code, "java class linked");
    if (s.invoke !== null) bump(this.stats.code, method === null ? "java method not found" : "java method found");
    return { kind: "linked", class: cls, className: fqn, method };
  }

  /** The method of the class that has the invoke name (CodeGraph qualified name "<package>::<Type>::<method>"). */
  private method(t: TechFile, cls: TechSymbol, invoke: string): TechSymbol | null {
    const suffix = `::${cls.name}::${invoke}`;
    const found = t.symbols.filter(
      (x) => (x.type === "method" || x.type === "function") && x.qualifiedName.endsWith(suffix),
    );
    return found.sort((a, b) => (a.key < b.key ? -1 : 1))[0] ?? null;
  }

  private async groovy(s: ServiceDef, comp: Component): Promise<Code> {
    const location = s.location as string;
    const cite: Cited = { file: s.file, line: s.line };
    const path = locate(location, comp, this.all);
    if (path === null) {
      bump(this.stats.code, "groovy location not read");
      const node = this.gap(
        "other",
        location,
        "unresolved_target",
        `the location ${location} is not a component:// path of a component of the repository`,
        ["the components of the repository"],
        cite,
      );
      return { kind: "gap", node, link: { reason: node.reason, detail: node.hint } };
    }
    const searched = [path, this.input.technical.graph];
    const t = await this.input.technical.symbols(path);
    if (t === null) {
      bump(this.stats.code, "groovy script not in the technical graph");
      const node = this.gap(
        "other",
        path,
        "unresolved_target",
        `the Groovy script ${path} has no node in ${this.input.technical.graph} (not indexed, or excluded)`,
        searched,
        cite,
      );
      return { kind: "gap", node, link: { reason: node.reason, detail: node.hint }, scriptFile: path };
    }
    const stem = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
    const cls = this.classSymbol(t, stem);
    if (cls !== null) {
      bump(this.stats.code, "groovy class linked");
      return {
        kind: "linked",
        class: cls,
        className: location,
        method: s.invoke === null ? null : this.method(t, cls, s.invoke),
      };
    }
    bump(this.stats.code, "groovy_script_service");
    const fn = s.invoke === null ? null : t.symbols.find((x) => x.type === "function" && x.name === s.invoke);
    const node = this.gap(
      "other",
      path,
      "unsupported_format",
      `the Groovy script ${path} is indexed (${t.key}${fn ? `, function ${fn.key}` : ""}) but defines no class: code_implements links classes only; the script is on the service as script_file`,
      searched,
      cite,
    );
    return { kind: "gap", node, link: { reason: node.reason, detail: node.hint }, scriptFile: path };
  }

  private async code(s: ServiceDef, comp: Component): Promise<Code> {
    if (s.location === null) {
      bump(this.stats.code, `no code link: engine ${s.engine}`);
      return { kind: "none" };
    }
    switch (s.engine) {
      case "java":
        return this.java(s);
      case "groovy":
        return this.groovy(s, comp);
      default:
        bump(this.stats.code, `no code link: engine ${s.engine}`);
        return { kind: "none" };
    }
  }

  async run(): Promise<ScanResult> {
    const { defs, owner } = this.readServices();
    const rules = this.readRules();
    const byName = new Map<string, ServiceDef>();
    const txKey = new Map<string, string>();
    const usedKeys = new Set<string>();
    const unique: ServiceDef[] = [];
    for (const s of defs) {
      const key = `transaction:${keySafe(s.name)}`;
      if (usedKeys.has(key)) {
        this.stats.services.duplicates++;
        continue;
      }
      usedKeys.add(key);
      txKey.set(s.name, key);
      byName.set(s.name, s);
      unique.push(s);
      bump(this.stats.services.byEngine, s.engine);
    }
    this.stats.services.read = unique.length;

    // Warm the technical index: the distinct files of the Java classes, a few calls at a time.
    const paths = new Set<string>();
    for (const s of unique)
      if (s.engine === "java" && s.location !== null) {
        const p = this.javaPath(s.location);
        if (p !== null) paths.add(p);
      }
    await pool([...paths], 8, (p) => this.input.technical.symbols(p));

    const heldBy = new Map<string, { rule: EcaRule; action: EcaAction; order: number }[]>();
    const sorted = [...rules].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line);
    for (const r of sorted) {
      this.stats.eca.rules++;
      if (byName.has(r.trigger)) {
        this.stats.eca.held++;
        const list = heldBy.get(r.trigger) ?? [];
        for (const a of r.actions) list.push({ rule: r, action: a, order: list.length + 1 });
        heldBy.set(r.trigger, list);
      } else if (owner.has(r.trigger)) this.stats.eca.otherGraph++;
      else this.stats.eca.triggerUnknown++;
    }

    const compOf = new Map(this.all.map((c) => [c.name, c]));
    for (const s of unique) {
      const comp = compOf.get(s.component) as Component;
      const tx = txKey.get(s.name) as string;
      const stepKey = `step:${tx.slice("transaction:".length)}/invoke`;
      const code = await this.code(s, comp);
      const cite: Cited = { file: s.file, line: s.line };
      const attrs: Record<string, AttrValue> = {
        bean_id: s.name,
        code: s.name,
        class: classOf(s),
        declared_in: s.file,
        line: s.line,
        steps: 1,
        engine: s.engine,
        component: s.component,
        ...(s.auth === null ? {} : { auth: s.auth }),
        ...(s.useTransaction === null ? {} : { use_transaction: s.useTransaction }),
        ...(s.description === null ? {} : { description: s.description }),
        ...(s.location === null ? {} : { location: s.location }),
        ...(s.invoke === null ? {} : { invoke: s.invoke }),
        ...(s.entities.length === 0 ? {} : { entities: s.entities }),
        ...(s.invokes.length === 0 ? {} : { invokes: s.invokes }),
      };
      // A Groovy script is a file, and code_implements links classes: the path stays on the service, the gap stays.
      if (code.kind === "gap" && code.scriptFile !== undefined) attrs.script_file = code.scriptFile;
      if (s.entities.length > 0) this.stats.entities++;
      if (s.invokes.length > 0) this.stats.groupInvokes++;
      this.nodes.push({ key: tx, kind: "transaction", label: s.name, attributes: attrs, cite });
      this.nodes.push({
        key: stepKey,
        kind: "step",
        label: `${s.name} (invoke)`,
        attributes: { class: classOf(s), declared_in: s.file, line: s.line, name: "invoke" },
        cite,
      });
      this.links.push({
        type: "has_step",
        source: { graph: "own", key: tx },
        target: { graph: "own", key: stepKey },
        attributes: { order: 1 },
        cite,
      });
      if (code.kind === "linked") {
        this.links.push({
          type: "code_implements",
          source: { graph: "technical", key: code.class.key },
          target: { graph: "own", key: tx },
          attributes: {
            class_name: code.className,
            ...(s.invoke === null ? {} : { method: s.invoke }),
            ...(code.method === null ? {} : { method_key: code.method.key }),
          },
          cite,
        });
      } else if (code.kind === "gap") {
        this.links.push({
          type: "code_implements",
          source: { graph: "gap", key: code.node.key },
          target: { graph: "own", key: tx },
          attributes: {
            class_name: s.location as string,
            ...(s.invoke === null ? {} : { method: s.invoke }),
            ...(code.scriptFile === undefined ? {} : { script_file: code.scriptFile }),
          },
          cite,
          gap: code.link,
        });
      }
      this.checks(s, stepKey);
      this.actions(stepKey, tx, heldBy.get(s.name) ?? [], byName, txKey);
    }
    const snapshot = sha256(this.hashes.sort().join("\n"));
    return { nodes: this.nodes, links: this.links, gaps: [...this.gaps.values()], stats: this.stats, snapshot };
  }

  /** One check per permission-service, required permission and implemented service, in the order of the file. */
  private checks(s: ServiceDef, stepKey: string): void {
    type C = { kind: string; name: string; label: string; cite: Cited; extra: Record<string, AttrValue> };
    const list: C[] = [
      ...s.permissionServices.map((p) => ({
        kind: "permission-service",
        name: p.service,
        label: `permission service ${p.service}`,
        cite: p,
        extra: { service: p.service, ...(p.mainAction === null ? {} : { main_action: p.mainAction }) },
      })),
      ...s.requiredPermissions.map((p) => ({
        kind: "required-permission",
        name: `${p.permission}${p.action ?? ""}`,
        label: `permission ${p.permission}${p.action ?? ""}`,
        cite: p,
        extra: {
          permission: p.permission,
          ...(p.action === null ? {} : { action: p.action }),
          ...(p.joinType === null ? {} : { join_type: p.joinType }),
        },
      })),
      ...s.implementsServices.map((i) => ({
        kind: "implements",
        name: i.service,
        label: `implements ${i.service}`,
        cite: i,
        extra: { service: i.service, optional: i.optional },
      })),
    ].sort((a, b) => a.cite.line - b.cite.line);
    const seen = new Map<string, number>();
    list.forEach((c, i) => {
      const base = `check:${stepKey.slice("step:".length)}/${c.kind}-${keySafe(c.name)}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const key = n === 0 ? base : `${base}~${n}`;
      this.nodes.push({
        key,
        kind: "check",
        label: c.label,
        attributes: { class: c.name, declared_in: c.cite.file, line: c.cite.line, kind: c.kind, ...c.extra },
        cite: c.cite,
      });
      this.links.push({
        type: "has_check",
        source: { graph: "own", key: stepKey },
        target: { graph: "own", key },
        attributes: { order: i + 1 },
        cite: c.cite,
      });
      bump(this.stats.checks, c.kind);
    });
  }

  private actions(
    stepKey: string,
    tx: string,
    held: { rule: EcaRule; action: EcaAction; order: number }[],
    byName: Map<string, ServiceDef>,
    txKey: Map<string, string>,
  ): void {
    const seen = new Map<string, number>();
    const nexts = new Map<string, { link: GraphLink; conditions: Set<string> }>();
    for (const h of held) {
      const a = h.action;
      const r = h.rule;
      this.stats.eca.actions++;
      const base = `action:${stepKey.slice("step:".length)}/${keySafe(a.service)}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const key = n === 0 ? base : `${base}~${n}`;
      const conditions = conditionsText(r);
      this.nodes.push({
        key,
        kind: "action",
        label: `${a.service} (${r.event})`,
        attributes: {
          class: a.service,
          operation: a.service,
          declared_in: a.file,
          line: a.line,
          kind: "eca",
          event: r.event,
          component: r.component,
          ...(a.mode === null ? {} : { mode: a.mode }),
          ...(conditions === "" ? {} : { conditions }),
          ...(r.runOnError === null ? {} : { run_on_error: r.runOnError }),
          ...(r.runOnFailure === null ? {} : { run_on_failure: r.runOnFailure }),
          ...(a.runAsUser === null ? {} : { run_as_user: a.runAsUser }),
          ...(a.persist === null ? {} : { persist: a.persist }),
        },
        cite: a,
      });
      this.links.push({
        type: "has_action",
        source: { graph: "own", key: stepKey },
        target: { graph: "own", key },
        attributes: { order: h.order },
        cite: a,
      });
      const target = byName.get(a.service);
      if (target === undefined) {
        this.stats.eca.actionsElsewhere++;
        continue;
      }
      this.stats.eca.actionsInGraph++;
      const targetKey = `step:${(txKey.get(target.name) as string).slice("transaction:".length)}/invoke`;
      const text = transitionText(r, a);
      const next = nexts.get(targetKey);
      if (next === undefined)
        nexts.set(targetKey, {
          link: {
            type: "next_step",
            source: { graph: "own", key: stepKey },
            target: { graph: "own", key: targetKey },
            attributes: { transactions: [tx] },
            cite: a,
          },
          conditions: new Set(text === "" ? [] : [text]),
        });
      else if (text !== "") next.conditions.add(text);
    }
    for (const { link, conditions } of nexts.values()) {
      if (conditions.size > 0) link.attributes.condition = [...conditions].join("; ");
      this.links.push(link);
      this.stats.nextSteps++;
    }
  }
}

export async function scanServices(input: ScanInput): Promise<ScanResult> {
  return new Scanner(input).run();
}
