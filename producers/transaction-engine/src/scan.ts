// The scan: the Spring bean files of the repository read into transactions, steps, checks and actions, their lists,
// the classes that implement them and those they refer to, and the Java string literals that name a transaction.
// A reference that matches nothing is a declared gap with the name kept, never an invented bean.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { innermost, type TechFile, type TechnicalIndex, type TechSymbol } from "@kanopai/producer-data-access/hub";
import { decode, sha256 } from "@kanopai/producer-database/sql";
import { fqnOf, type JavaFile, readJava } from "@kanopai/producer-web-ui/java";
import type { AttrValue, GapReason } from "@kanopai/server/contract";
import { type Kind, kindOfClass, kindOfList, matchesClass, type Profile } from "./profile.ts";
import { childrenNamed, local, parseXml, type XmlElement } from "./xml.ts";

export type LinkType =
  | "has_step"
  | "next_step"
  | "has_check"
  | "has_action"
  | "code_implements"
  | "uses_code"
  | "runs_transaction";

export type End =
  | { graph: "own"; key: string; type: Kind }
  | { graph: "technical"; key: string; type: string }
  | { graph: "gap"; expected: "bean" | "class"; name: string; reason: GapReason; hint: string; searched: string[] };

export interface Finding {
  type: LinkType;
  source: End;
  target: End;
  path: string;
  line: number;
  guess: boolean;
  order?: number;
  transaction?: string;
  condition?: string;
  className?: string;
  property?: string;
  bean?: string;
  literal?: string;
  call?: string;
}

export interface BeanNode {
  key: string;
  kind: Kind;
  label: string;
  beanId: string | null;
  className: string;
  declaredIn: string;
  line: number;
  name: string | null;
  code: string | null;
  message: string | null;
  operation: string | null;
  steps: number;
  /** Attributes the profile adds: the wrapper's key and flags, the script marker. */
  extra: Record<string, AttrValue>;
}

export interface ScanStats {
  files: { walked: number; bean_files: number; java: number; java_without_technical_node: number };
  beans: {
    read: number;
    nodes: Record<string, number>;
    abstract: number;
    other: number;
    wrappers: number;
    direct_steps: number;
    planned_actions: number;
  };
  links: Record<string, number>;
  gaps: { beans: number; classes: number };
  literals: { tool: number; inference: number };
  ignored: Record<string, number>;
}

interface Item {
  ref?: string;
  bean?: Bean;
  value?: string;
  line: number;
}

interface Property {
  name: string;
  line: number;
  items: Item[];
  /** A list, set or array: its items are in order. */
  isList: boolean;
}

interface Bean {
  id: string | null;
  aliases: string[];
  className: string | null;
  parent: string | null;
  abstract: boolean;
  file: string;
  line: number;
  owner: Bean | null;
  properties: Property[];
  kind: Kind | null;
  key: string | null;
  /** A bean of the wrapper list of a transaction: it holds the real step and is no node itself. */
  isWrapper: boolean;
  /** Set on the real step that a wrapper holds. */
  wrapped: { wrapper: Bean; key: string | null; tx: Bean; label: string | null } | null;
}

/** One position of a transaction's wrapper list. */
interface Entry {
  wrapper: Bean;
  step: Bean | null;
  key: string | null;
  order: number;
  line: number;
}

export interface ScanInput {
  codebase: string;
  exclude: string[];
  profile: Profile;
  technical: TechnicalIndex;
  log?: (m: string) => void;
}

export interface ScanResult {
  nodes: BeanNode[];
  findings: Finding[];
  stats: ScanStats;
  snapshot: string;
}

const PLATFORM = /^(java|javax|jakarta|org\.springframework|org\.apache)\./;
const FQN = /^[a-z_]\w*(\.[a-z_]\w*)+\.[A-Z]\w*$/;
const CALLABLE = new Set(["method", "function"]);
const simple = (fqn: string) => fqn.slice(fqn.lastIndexOf(".") + 1);

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

/** The first non-empty value of a property of a bean. */
function textOf(b: Bean, name: string): string | null {
  const v = b.properties
    .find((x) => x.name === name)
    ?.items.find((i) => i.value !== undefined)
    ?.value?.trim();
  return v === undefined || v === "" ? null : v;
}

/** A wrapper's key as the characters a key of the kernel allows. */
const keySafe = (key: string) => key.replace(/[^A-Za-z0-9_.$#-]/g, "_");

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

/** An attribute name of the kernel (lower snake case) from a property name (camelCase or not). */
function snake(name: string): string {
  const s = name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_");
  return /^[a-z]/.test(s) ? s : `f_${s}`;
}

export function walk(codebase: string, exclude: readonly string[]): string[] {
  const out: string[] = [];
  const dirs = exclude.map((e) => e.replace(/\/+$/, ""));
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = join(dir, e.name);
      const rel = relative(codebase, abs).split(sep).join("/");
      if (e.isDirectory()) {
        if (pathIsExcluded(`${rel}/`, dirs)) continue;
        visit(abs);
      } else if (e.isFile()) out.push(rel);
    }
  };
  visit(codebase);
  return out;
}

/** The beans of one file, inner beans with their owner, in document order. */
function readBeans(root: XmlElement, file: string, out: Bean[]): void {
  const bean = (el: XmlElement, owner: Bean | null): Bean => {
    const names = (el.attrs.name ?? "")
      .split(/[,;\s]+/)
      .map((n) => n.trim())
      .filter((n) => n !== "");
    const b: Bean = {
      id: el.attrs.id ?? names[0] ?? null,
      aliases: names,
      className: el.attrs.class ?? null,
      parent: el.attrs.parent ?? null,
      abstract: el.attrs.abstract === "true",
      file,
      line: el.line,
      owner,
      properties: [],
      kind: null,
      key: null,
      isWrapper: false,
      wrapped: null,
    };
    out.push(b);
    for (const p of [...childrenNamed(el, "property"), ...childrenNamed(el, "constructor-arg")]) {
      const name =
        local(p.name) === "property" ? (p.attrs.name ?? "") : `constructor-arg:${p.attrs.name ?? p.attrs.index ?? ""}`;
      const prop: Property = { name, line: p.line, items: [], isList: false };
      if (p.attrs.ref) prop.items.push({ ref: p.attrs.ref, line: p.line });
      if (p.attrs.value !== undefined) prop.items.push({ value: p.attrs.value, line: p.line });
      for (const c of p.children) {
        const n = local(c.name);
        if (n === "list" || n === "set" || n === "array") {
          prop.isList = true;
          for (const i of c.children) item(i, prop, b);
        } else item(c, prop, b);
      }
      b.properties.push(prop);
    }
    return b;
  };
  const item = (el: XmlElement, prop: Property, owner: Bean) => {
    const n = local(el.name);
    if (n === "ref" || n === "idref") {
      const ref = el.attrs.bean ?? el.attrs.local ?? el.attrs.parent;
      if (ref) prop.items.push({ ref, line: el.line });
    } else if (n === "bean") prop.items.push({ bean: bean(el, owner), line: el.line });
    else if (n === "value") prop.items.push({ value: el.text.trim(), line: el.line });
  };
  for (const el of root.children) if (local(el.name) === "bean") bean(el, null);
}

class Scanner {
  readonly stats: ScanStats = {
    files: { walked: 0, bean_files: 0, java: 0, java_without_technical_node: 0 },
    beans: { read: 0, nodes: {}, abstract: 0, other: 0, wrappers: 0, direct_steps: 0, planned_actions: 0 },
    links: {},
    gaps: { beans: 0, classes: 0 },
    literals: { tool: 0, inference: 0 },
    ignored: {},
  };
  readonly findings: Finding[] = [];
  readonly nodes: BeanNode[] = [];
  private readonly input: ScanInput;
  private readonly beans: Bean[] = [];
  private readonly byId = new Map<string, Bean>();
  private readonly entries = new Map<Bean, Entry[]>();
  private readonly java = new Map<string, { path: string; file: JavaFile }>();
  private readonly javaFiles: { path: string; file: JavaFile }[] = [];

  constructor(input: ScanInput) {
    this.input = input;
  }

  read(files: readonly string[]): void {
    for (const path of files) {
      const ext = extname(path).toLowerCase();
      if (ext === ".java") {
        this.stats.files.java++;
        const file = readJava(decode(readFileSync(join(this.input.codebase, path))).text);
        this.javaFiles.push({ path, file });
        for (const t of file.types) this.java.set(fqnOf(file, t.name), { path, file });
      } else if (ext === ".xml") {
        const root = parseXml(decode(readFileSync(join(this.input.codebase, path))).text);
        if (!root || local(root.name) !== "beans") continue;
        this.stats.files.bean_files++;
        readBeans(root, path, this.beans);
      }
    }
    this.stats.beans.read = this.beans.length;
    for (const b of this.beans) {
      if (b.owner !== null) continue;
      for (const id of [b.id, ...b.aliases]) if (id && !this.byId.has(id)) this.byId.set(id, b);
    }
  }

  /** The class of a bean: its own, else its parent's (followed across files). */
  classOf(b: Bean): string | null {
    const seen = new Set<Bean>();
    let cur: Bean | undefined = b;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (cur.className) return cur.className;
      cur = cur.parent ? this.byId.get(cur.parent) : undefined;
    }
    return null;
  }

  /** Kinds: by the list that holds a bean, else by its class. Then keys, owners before their inner beans. */
  classify(): void {
    const p = this.input.profile;
    const byList = new Map<Bean, Kind>();
    for (const b of this.beans) {
      for (const prop of b.properties) {
        const k = kindOfList(p, prop.name);
        if (k === null) continue;
        for (const i of prop.items) {
          const target = i.bean ?? (i.ref ? this.byId.get(i.ref) : undefined);
          if (target && !byList.has(target)) byList.set(target, k);
        }
      }
    }
    this.readWrappers(byList);
    for (const b of this.beans) {
      if (b.abstract) {
        this.stats.beans.abstract++;
        continue;
      }
      if (b.isWrapper) {
        this.stats.beans.wrappers++;
        continue;
      }
      b.kind = byList.get(b) ?? kindOfClass(p, this.classOf(b));
      if (b.kind === null) this.stats.beans.other++;
    }
    const ordinals = new Map<string, number>();
    for (const b of this.beans) {
      if (b.kind === null) continue;
      let part: string | null;
      // A step held by a wrapper belongs to the transaction that lists the wrapper, and the wrapper's key names it.
      const keyOwner = b.wrapped && b.owner === b.wrapped.wrapper ? b.wrapped.tx : b.owner;
      if (keyOwner === null) part = b.id;
      else {
        const owner = this.keyPart(keyOwner);
        if (owner === null) part = null;
        else {
          const named = b.wrapped?.key ?? b.wrapped?.label ?? null;
          const label = named ? keySafe(named) : simple(this.classOf(b) ?? "Bean");
          const base = `${owner}/${label}`;
          const n = ordinals.get(`${b.kind}:${base}`) ?? 0;
          ordinals.set(`${b.kind}:${base}`, n + 1);
          part = n === 0 ? base : `${base}~${n}`;
        }
      }
      if (part === null) {
        bump(this.stats.ignored, "bean_without_id_or_keyed_owner");
        b.kind = null;
        continue;
      }
      b.key = `${b.kind}:${part}`;
      bump(this.stats.beans.nodes, b.kind);
    }
  }

  /** The wrappers of the transactions' wrapper list, and the real steps they hold (always steps). */
  private readWrappers(byList: Map<Bean, Kind>): void {
    const p = this.input.profile;
    const w = p.wrapper;
    if (w === null) return;
    for (const tx of this.beans) {
      const list = tx.properties.find((x) => x.name === w.list);
      if (list === undefined || tx.abstract) continue;
      const entries: Entry[] = [];
      list.items.forEach((item, at) => {
        const wrapper = item.bean ?? (item.ref ? this.byId.get(item.ref) : undefined);
        if (wrapper === undefined) {
          bump(this.stats.ignored, "wrapper_item_that_is_no_bean");
          return;
        }
        // An item that has no wrapper property is the step itself.
        if (!wrapper.properties.some((x) => x.name === w.property)) {
          this.stats.beans.direct_steps++;
          const key = textOf(wrapper, w.key_property);
          const label = wrapper.id ?? p.name_properties.map((n) => textOf(wrapper, n)).find((v) => v !== null) ?? null;
          entries.push({ wrapper, step: wrapper, key: key ?? wrapper.id, order: at + 1, line: item.line });
          byList.set(wrapper, "step");
          wrapper.wrapped ??= { wrapper, key, tx, label };
          return;
        }
        wrapper.isWrapper = true;
        const holder = wrapper.properties.find((x) => x.name === w.property)?.items.find((i) => i.bean || i.ref);
        const step = holder?.bean ?? (holder?.ref ? this.byId.get(holder.ref) : undefined) ?? null;
        const key = textOf(wrapper, w.key_property);
        entries.push({ wrapper, step, key, order: at + 1, line: item.line });
        if (step === null) {
          bump(this.stats.ignored, "wrapper_without_step");
          return;
        }
        byList.set(step, "step");
        step.wrapped ??= { wrapper, key, tx, label: null };
      });
      this.entries.set(tx, entries);
    }
  }

  private keyPart(b: Bean): string | null {
    if (b.key) return b.key.slice(b.key.indexOf(":") + 1);
    if (b.owner === null) return b.id;
    const owner = this.keyPart(b.owner);
    return owner === null ? null : `${owner}/${simple(this.classOf(b) ?? "Bean")}`;
  }

  /** Whether a step runs a script: its class or a property of it, of its checks or of its actions says so. */
  private runsScript(step: Bean): boolean {
    const rule = this.input.profile.script;
    const marks = (b: Bean) => {
      const cls = this.classOf(b);
      return (
        (cls !== null && matchesClass(rule, cls)) ||
        b.properties.some((x) => rule.properties.includes(x.name) && x.items.length > 0)
      );
    };
    if (marks(step)) return true;
    return step.properties.some(
      (prop) =>
        kindOfList(this.input.profile, prop.name) !== null &&
        prop.items.some((i) => {
          const target = i.bean ?? (i.ref ? this.byId.get(i.ref) : undefined);
          return target !== undefined && marks(target);
        }),
    );
  }

  /** The attributes the profile adds to a step: the key and flags of its wrapper, and the script marker. */
  private extraOf(b: Bean): Record<string, AttrValue> {
    const extra: Record<string, AttrValue> = {};
    if (b.kind !== "step") return extra;
    const w = this.input.profile.wrapper;
    if (w !== null && b.wrapped !== null) {
      if (b.wrapped.key !== null) extra.wrapper_key = b.wrapped.key;
      for (const f of w.flag_properties) {
        const v = textOf(b.wrapped.wrapper, f);
        if (v === null) continue;
        extra[snake(f)] = v === "true" ? true : v === "false" ? false : v;
      }
    }
    if (this.runsScript(b)) extra.script = true;
    return extra;
  }

  private own(b: Bean): End {
    return { graph: "own", key: b.key as string, type: b.kind as Kind };
  }

  private beanGap(ref: string): End {
    this.stats.gaps.beans++;
    return {
      graph: "gap",
      expected: "bean",
      name: ref,
      reason: "unresolved_target",
      hint: `no bean of the XML files read is named ${ref}`,
      searched: ["the Spring bean files of the repository"],
    };
  }

  private async techClass(fqn: string): Promise<TechSymbol | null> {
    const j = this.java.get(fqn);
    if (!j) return null;
    const t = await this.input.technical.symbols(j.path);
    if (t === null) return null;
    const name = simple(fqn);
    return (
      t.symbols.find(
        (s) =>
          (s.type === "class" || s.type === "interface") &&
          s.name === name &&
          (s.qualifiedName === name || s.qualifiedName.endsWith(`::${name}`) || s.qualifiedName.endsWith(`.${name}`)),
      ) ?? null
    );
  }

  /** The technical class of a class name, or a declared gap. */
  private async classEnd(fqn: string): Promise<End> {
    const t = await this.techClass(fqn);
    if (t) return { graph: "technical", key: t.key, type: t.type };
    this.stats.gaps.classes++;
    const inRepo = this.java.has(fqn);
    return {
      graph: "gap",
      expected: "class",
      name: fqn,
      reason: PLATFORM.test(fqn) && !inRepo ? "external_dependency" : "unresolved_target",
      hint: inRepo
        ? `${fqn} is in the repository but ${this.input.technical.graph} has no node for it`
        : `${fqn} is not a class of the repository`,
      searched: ["the Java sources of the repository", this.input.technical.graph],
    };
  }

  private push(f: Finding): void {
    bump(this.stats.links, f.type);
    this.findings.push(f);
  }

  async links(): Promise<void> {
    const p = this.input.profile;
    const nameOf = (b: Bean, props: readonly string[]) => {
      for (const n of props) {
        const v = b.properties.find((x) => x.name === n)?.items.find((i) => i.value !== undefined)?.value;
        if (v !== undefined && v !== "") return v;
      }
      return null;
    };
    for (const b of this.beans) {
      if (b.kind === null || b.key === null) continue;
      const cls = this.classOf(b) as string | null;
      const stepsProp = b.properties.find((x) => kindOfList(p, x.name) === "step");
      const name = nameOf(b, p.name_properties);
      this.nodes.push({
        key: b.key,
        kind: b.kind,
        label: name ?? b.id ?? simple(cls ?? "bean"),
        beanId: b.owner === null ? b.id : null,
        className: cls ?? "",
        declaredIn: b.file,
        line: b.line,
        name,
        code: b.kind === "transaction" ? nameOf(b, [p.code_property]) : null,
        message: b.kind === "check" ? nameOf(b, [p.message_property]) : null,
        operation: b.kind === "action" ? nameOf(b, [p.operation_property]) : null,
        steps: (stepsProp?.items.length ?? 0) + (this.entries.get(b)?.length ?? 0),
        extra: this.extraOf(b),
      });
      const source = this.own(b);
      // The class that implements the bean.
      if (cls === null) bump(this.stats.ignored, "bean_without_class");
      else {
        const target = await this.classEnd(cls);
        this.push({
          type: "code_implements",
          source: target,
          target: source,
          path: b.file,
          line: b.line,
          guess: false,
          className: cls,
        });
      }
      for (const prop of b.properties) {
        if (b.kind === "transaction" && p.wrapper !== null && prop.name === p.wrapper.list) continue;
        const listKind = kindOfList(p, prop.name);
        const holds: Record<Kind, LinkType | null> = {
          transaction: null,
          step: b.kind === "transaction" ? "has_step" : null,
          check: b.kind === "action" || b.kind === "step" || b.kind === "transaction" ? "has_check" : null,
          action: b.kind === "step" || b.kind === "transaction" ? "has_action" : null,
        };
        const linkType = listKind === null ? null : holds[listKind];
        if (listKind !== null && linkType === null) {
          bump(this.stats.ignored, `${listKind}_list_of_a_${b.kind}`);
          continue;
        }
        let order = 0;
        for (const i of prop.items) {
          if (linkType !== null) {
            order++;
            const target = i.bean ?? (i.ref ? this.byId.get(i.ref) : undefined);
            if (i.value !== undefined && !i.ref && !i.bean) continue;
            const end = target?.key ? this.own(target) : i.ref && !target ? this.beanGap(i.ref) : null;
            if (end === null) {
              bump(this.stats.ignored, "list_item_of_another_kind");
              continue;
            }
            this.push({ type: linkType, source, target: end, path: b.file, line: i.line, guess: false, order });
            continue;
          }
          // A property that refers to a bean or names a class: the code the bean uses.
          if (i.ref) {
            const target = this.byId.get(i.ref);
            if (target?.key) {
              if (p.transition_properties.includes(prop.name) && b.kind === "step" && target.kind === "step")
                this.push({
                  type: "next_step",
                  source,
                  target: this.own(target),
                  path: b.file,
                  line: i.line,
                  guess: false,
                  condition: prop.name,
                });
              else bump(this.stats.ignored, "reference_to_a_bean_of_the_engine");
              continue;
            }
            const end = target ? await this.refClass(target) : this.beanGap(i.ref);
            if (end === null) continue;
            this.push({
              type: "uses_code",
              source,
              target: end,
              path: b.file,
              line: i.line,
              guess: false,
              property: prop.name,
              bean: i.ref,
            });
          } else if (i.bean && i.bean.key === null) {
            const end = await this.refClass(i.bean);
            if (end)
              this.push({
                type: "uses_code",
                source,
                target: end,
                path: b.file,
                line: i.line,
                guess: false,
                property: prop.name,
              });
          } else if (i.value !== undefined && FQN.test(i.value.trim()) && this.java.has(i.value.trim())) {
            const end = await this.classEnd(i.value.trim());
            this.push({
              type: "uses_code",
              source,
              target: end,
              path: b.file,
              line: i.line,
              guess: false,
              property: prop.name,
            });
          }
        }
      }
      if (b.kind === "transaction") this.wrapperLinks(b, source);
      // Transition lists of the plain steps of a transaction.
      if (b.kind === "transaction" && stepsProp && p.transition_lists.length > 0) {
        for (const i of stepsProp.items) {
          const step = i.bean ?? (i.ref ? this.byId.get(i.ref) : undefined);
          if (step?.key) this.precedingLinks(b, step, [step], p.transition_lists, new Map());
        }
      }
      // Consecutive steps of a transaction's list.
      if (b.kind === "transaction" && stepsProp) {
        const steps = stepsProp.items.map((i) => i.bean ?? (i.ref ? this.byId.get(i.ref) : undefined));
        for (let k = 0; k + 1 < steps.length; k++) {
          const a = steps[k];
          const c = steps[k + 1];
          if (!a?.key || !c?.key) {
            bump(this.stats.ignored, "step_order_through_an_unresolved_step");
            continue;
          }
          this.push({
            type: "next_step",
            source: this.own(a),
            target: this.own(c),
            path: b.file,
            line: stepsProp.line,
            guess: false,
            transaction: b.key,
          });
        }
      }
    }
  }

  /** The steps a transaction holds through its wrappers: has_step, then the order the wrappers say. */
  private wrapperLinks(tx: Bean, source: End): void {
    const w = this.input.profile.wrapper;
    const entries = this.entries.get(tx);
    if (w === null || entries === undefined) return;
    const scope = new Map<string, Bean>();
    for (const e of entries) if (e.key !== null && e.step?.key && !scope.has(e.key)) scope.set(e.key, e.step);
    const names = [...this.input.profile.transition_lists];
    if (w.dependencies_property !== null && !names.includes(w.dependencies_property))
      names.push(w.dependencies_property);
    for (const e of entries) {
      if (e.step === null || !e.step.key) continue;
      this.push({
        type: "has_step",
        source,
        target: this.own(e.step),
        path: tx.file,
        line: e.line,
        guess: false,
        order: e.order,
      });
      this.precedingLinks(tx, e.step, e.wrapper === e.step ? [e.step] : [e.wrapper, e.step], names, scope);
    }
    // Without a dependency list the wrappers run in the order of the list.
    if (w.dependencies_property !== null) return;
    for (let k = 0; k + 1 < entries.length; k++) {
      const a = entries[k]?.step;
      const c = entries[k + 1]?.step;
      if (!a?.key || !c?.key) {
        bump(this.stats.ignored, "step_order_through_an_unresolved_step");
        continue;
      }
      this.push({
        type: "next_step",
        source: this.own(a),
        target: this.own(c),
        path: tx.file,
        line: entries[k + 1]?.line ?? tx.line,
        guess: false,
        transaction: tx.key as string,
      });
    }
  }

  /** The steps named by the transition lists of a step (or its wrapper) precede it: next_step from each of them. */
  private precedingLinks(
    tx: Bean,
    step: Bean,
    holders: readonly Bean[],
    names: readonly string[],
    scope: Map<string, Bean>,
  ): void {
    for (const holder of holders) {
      for (const prop of holder.properties) {
        if (!names.includes(prop.name)) continue;
        for (const i of prop.items) {
          const tokens = i.ref ? [i.ref] : (i.value ?? "").split(/[,;\s]+/).filter((t) => t !== "");
          for (const t of tokens) {
            const before = scope.get(t) ?? this.byId.get(t);
            if (!before?.key || before.kind !== "step" || before === step) {
              bump(this.stats.ignored, "transition_to_an_unknown_step");
              continue;
            }
            this.push({
              type: "next_step",
              source: this.own(before),
              target: this.own(step),
              path: tx.file,
              line: i.line,
              guess: false,
              transaction: tx.key as string,
            });
          }
        }
      }
    }
  }

  /** The technical class of a bean that is not part of the engine (a service, a client of the back end). */
  private async refClass(b: Bean): Promise<End | null> {
    const cls = this.classOf(b);
    if (cls === null) {
      bump(this.stats.ignored, "referred_bean_without_class");
      return null;
    }
    return this.classEnd(cls);
  }

  /**
   * The registry of planned actions: a map of code to class in a configuration file, read into action nodes of kind
   * planned. The catalog wants every action held by a transaction or a step, so they hang under a synthetic step
   * "planned" of a synthetic transaction "planned-actions".
   */
  async plannedActions(): Promise<void> {
    const rule = this.input.profile.planned_actions;
    if (rule === null) return;
    const file = rule.file;
    let root: XmlElement | null = null;
    try {
      root = parseXml(decode(readFileSync(join(this.input.codebase, file))).text);
    } catch {
      bump(this.stats.ignored, "planned_actions_file_unreadable");
      return;
    }
    const map = root === null ? null : findMap(root, rule.map_property);
    if (map === null) {
      bump(this.stats.ignored, "planned_actions_map_not_found");
      return;
    }
    const entries: { code: string; cls: string; line: number }[] = [];
    for (const e of map.children) {
      if (local(e.name) !== "entry") continue;
      const keyEl = childrenNamed(e, "key")[0];
      const code = e.attrs.key ?? (keyEl ? childrenNamed(keyEl, "value")[0]?.text.trim() : undefined) ?? null;
      const cls = this.entryClass(e);
      if (code === null || code === "" || cls === null) {
        bump(this.stats.ignored, "planned_action_without_code_or_class");
        continue;
      }
      if (rule.class_prefixes.length > 0 && !rule.class_prefixes.some((x) => simple(cls).startsWith(x))) {
        bump(this.stats.ignored, "planned_action_class_without_prefix");
        continue;
      }
      entries.push({ code, cls, line: e.line });
    }
    if (entries.length === 0) return;
    const tx = "transaction:planned-actions";
    const step = "step:planned-actions/planned";
    const base = { className: "", declaredIn: file, name: null, code: null, message: null, operation: null, steps: 0 };
    this.nodes.push(
      {
        ...base,
        key: tx,
        kind: "transaction",
        label: "planned-actions",
        beanId: "planned-actions",
        line: map.line,
        steps: 1,
        extra: { synthetic: true },
      },
      { ...base, key: step, kind: "step", label: "planned", beanId: null, line: map.line, extra: { synthetic: true } },
    );
    bump(this.stats.beans.nodes, "transaction");
    bump(this.stats.beans.nodes, "step");
    this.push({
      type: "has_step",
      source: { graph: "own", key: tx, type: "transaction" },
      target: { graph: "own", key: step, type: "step" },
      path: file,
      line: map.line,
      guess: false,
      order: 1,
    });
    const used = new Map<string, number>();
    for (const [at, e] of entries.entries()) {
      const stem = `action:planned-actions/planned/${keySafe(e.code)}`;
      const n = used.get(stem) ?? 0;
      used.set(stem, n + 1);
      const key = n === 0 ? stem : `${stem}~${n}`;
      this.nodes.push({
        ...base,
        key,
        kind: "action",
        label: e.code,
        beanId: null,
        className: e.cls,
        line: e.line,
        extra: { kind: "planned", code: e.code },
      });
      bump(this.stats.beans.nodes, "action");
      this.stats.beans.planned_actions++;
      const action: End = { graph: "own", key, type: "action" };
      this.push({
        type: "has_action",
        source: { graph: "own", key: step, type: "step" },
        target: action,
        path: file,
        line: e.line,
        guess: false,
        order: at + 1,
      });
      this.push({
        type: "code_implements",
        source: await this.classEnd(e.cls),
        target: action,
        path: file,
        line: e.line,
        guess: false,
        className: e.cls,
      });
    }
  }

  /** The class an entry of the registry map names: a class name value, an inner bean, or a reference to a bean. */
  private entryClass(e: XmlElement): string | null {
    const value = e.attrs.value ?? childrenNamed(e, "value")[0]?.text.trim() ?? null;
    if (value !== null && value !== "") return value;
    const inner = childrenNamed(e, "bean")[0];
    if (inner?.attrs.class) return inner.attrs.class;
    const ref = e.attrs["value-ref"] ?? childrenNamed(e, "ref")[0]?.attrs.bean ?? null;
    const bean = ref === null ? undefined : this.byId.get(ref);
    return bean === undefined ? null : this.classOf(bean);
  }

  /** String literals of the Java code equal to a transaction's bean id or code. */
  async literals(): Promise<void> {
    const names = new Map<string, BeanNode>();
    for (const n of this.nodes) {
      if (n.kind !== "transaction") continue;
      if (n.beanId) names.set(n.beanId, n);
      if (n.code) names.set(n.code, n);
    }
    if (names.size === 0) return;
    const calls = new Set(this.input.profile.engine_calls);
    for (const { path, file } of this.javaFiles) {
      const hits = file.literals.filter((l) => names.has(l.value));
      if (hits.length === 0) continue;
      const tech = await this.input.technical.symbols(path);
      if (tech === null) {
        this.stats.files.java_without_technical_node++;
        bump(this.stats.ignored, "literal_in_a_file_without_technical_node", hits.length);
        continue;
      }
      for (const l of hits) {
        const tx = names.get(l.value) as BeanNode;
        const before = file.code.slice(Math.max(0, l.offset - 200), l.offset);
        const call = /([A-Za-z_]\w*)\s*\(\s*$/.exec(before)?.[1] ?? null;
        const tool = call !== null && calls.has(call);
        if (tool) this.stats.literals.tool++;
        else this.stats.literals.inference++;
        this.push({
          type: "runs_transaction",
          source: holderOf(tech, l.line),
          target: { graph: "own", key: tx.key, type: "transaction" },
          path,
          line: l.line,
          guess: !tool,
          literal: l.value,
          ...(call ? { call } : {}),
        });
      }
    }
  }
}

/**
 * The map of a registry file: the map held by a property of the given name, else the map (`<map>` or `<util:map>`) of
 * that id, else (no designation) the first map of the document.
 */
function findMap(root: XmlElement, property: string | null): XmlElement | null {
  const find = (el: XmlElement, test: (x: XmlElement) => boolean): XmlElement | null => {
    if (test(el)) return el;
    for (const c of el.children) {
      const r = find(c, test);
      if (r) return r;
    }
    return null;
  };
  if (property === null) return find(root, (x) => local(x.name) === "map");
  const holder = find(root, (x) => local(x.name) === "property" && x.attrs.name === property);
  if (holder === null) return find(root, (x) => local(x.name) === "map" && x.attrs.id === property);
  const inline = find(holder, (x) => local(x.name) === "map");
  if (inline) return inline;
  return holder.attrs.ref ? find(root, (x) => local(x.name) === "map" && x.attrs.id === holder.attrs.ref) : null;
}

/** The innermost method or function whose lines hold a line, else the innermost type, else the file node. */
function holderOf(tech: TechFile, line: number): End {
  const m = innermost(tech, line, CALLABLE);
  if (m) return { graph: "technical", key: m.key, type: m.type };
  const t = innermost(tech, line, new Set(["class", "interface", "enum"]));
  if (t) return { graph: "technical", key: t.key, type: t.type };
  return { graph: "technical", key: tech.key, type: "file" };
}

export async function scanCodebase(input: ScanInput): Promise<ScanResult> {
  statSync(input.codebase);
  const files = walk(input.codebase, input.exclude);
  const s = new Scanner(input);
  s.stats.files.walked = files.length;
  s.read(files);
  s.classify();
  await s.links();
  await s.literals();
  await s.plannedActions();
  const hashes = files
    .filter((f) => f.endsWith(".xml") || f.endsWith(".java"))
    .map((f) => `${f}:${sha256(readFileSync(join(input.codebase, f)))}`);
  return { nodes: s.nodes, findings: s.findings, stats: s.stats, snapshot: sha256(hashes.join("\n")) };
}
