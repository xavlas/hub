// The read of one repository: start points, channels and the findings that link them to the code, before the code
// and the services are resolved through the hub (resolve), and before the delta is built (delta.ts).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { innermost, type TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { parseXml } from "@kanopai/producer-transaction-engine";
import { type ApplicationPaths, type Attribution, applicationOf, type GapReason } from "@kanopai/server/contract";
import { parseAllDocuments } from "yaml";
import {
  annotatedTarget,
  annotations,
  candidatesOf,
  closing,
  fqcnOf,
  innermostType,
  type JavaFile,
  type JavaType,
  methodsNamed,
  readJava,
  splitArgs,
  strip,
} from "./java.ts";
import type { JobQueueProfile } from "./job-profile.ts";
import { type Ending, readJobQueue } from "./job-queue.ts";
import { isSettingsFile, readSettings, resolvePlaceholders, type SettingsFile } from "./settings.ts";

export type Trigger = "schedule" | "queue" | "command" | "main" | "job";
export type Framework =
  | "spring_scheduled"
  | "quartz"
  | "spring_task_xml"
  | "cron"
  | "kubernetes_cronjob"
  | "rabbit"
  | "kafka"
  | "jms"
  | "command_line_runner"
  | "application_runner"
  | "script"
  | "ofbiz_job"
  | "ofbiz_startup"
  | "main";
export type Broker = "rabbitmq" | "kafka" | "jms" | "other";
export type ChannelKind = "queue" | "topic" | "exchange" | "destination";
export type GapKind = "channel" | "code" | "service" | "schedule" | "file";
export type LinkType = "code_implements" | "listens_to" | "publishes_to";

export interface Gap {
  expected: GapKind;
  name: string;
  reason: GapReason;
  hint: string;
  searched: string[];
}

export type End =
  | { graph: "technical"; key: string; type: string }
  | { graph: "service"; key: string; serviceGraph: string }
  | { graph: "own"; key: string }
  | { graph: "gap"; gap: Gap };

/** Code before it is resolved in the technical graph: a place in a file. */
interface CodeAt {
  code: { path: string; line: number; label: string; kind: "method" | "type" | "file" };
}
interface ServiceAt {
  service: string;
}
type Pending = End | CodeAt | ServiceAt;

export interface StartPoint {
  key: string;
  name: string;
  /** What the node is called on screen, when the name alone is a code. */
  label?: string;
  trigger: Trigger;
  framework: Framework;
  path: string;
  line: number;
  at: Attribution;
  schedule?: string;
  channelNames?: string[];
  command?: string;
  service?: string;
  guess: boolean;
  gap?: { reason: GapReason; detail: string };
}

export interface Channel {
  key: string;
  name: string;
  broker: Broker;
  kind: ChannelKind;
  declaredIn: string[];
  nameSource?: string;
  guess: boolean;
}

export interface Finding {
  type: LinkType;
  source: End;
  target: End;
  guess: boolean;
  path: string;
  line: number;
  mechanism?: string;
  at?: Attribution;
  /** The lines that lead from the start to its code (job table, scripts), as path:line, the last one last. */
  via?: string[];
}

interface PendingFinding extends Omit<Finding, "source" | "target"> {
  source: Pending;
  target: Pending;
}

export interface ScanStats {
  files: {
    walked: number;
    java: number;
    xml_read: number;
    settings: number;
    yaml_cronjob: number;
    crontab: number;
    scripts: number;
  };
  starts: Record<string, number>;
  channels: Record<string, number>;
  gaps: Record<string, number>;
  ignored: Record<string, number>;
  /** The job queue of the profile: what was read on each side; empty without a profile. */
  jobQueue: Record<string, number>;
}

export interface ScanResult {
  starts: StartPoint[];
  channels: Channel[];
  findings: Finding[];
  /** Gap nodes that no link points to (a declaration the reader could not read). */
  loneGaps: Gap[];
  /** Programs with an entry point that nothing read starts (counted, not written). */
  neverStarted: string[];
  stats: ScanStats;
  snapshot: string;
}

/** The services an OFBiz job names, looked up in transaction_engine graphs. */
export interface ServiceIndex {
  readonly graphs: readonly string[];
  find(name: string): Promise<{ graph: string; key: string } | null>;
}

export interface ScanInput {
  codebase: string;
  exclude: readonly string[];
  technical: TechnicalIndex;
  services: ServiceIndex;
  parts: ApplicationPaths;
  /** The job queue kept in database tables (JOB_QUEUE_PROFILE); absent: none is read. */
  jobQueue?: JobQueueProfile | null;
  log?: (m: string) => void;
}

/** A service name as a transaction_engine key (the OFBiz services reader writes "transaction:<name>"). */
export const serviceKey = (name: string) => `transaction:${name.replace(/[^A-Za-z0-9_.$#-]/g, "_")}`;

/** Copy of pathIsExcluded in producers/codegraph/src/index-db.ts: the readers share one EXCLUDE_DIRS rule. */
function pathIsExcluded(path: string, dirs: readonly string[]): boolean {
  const directories = path.split("/").slice(0, -1);
  return dirs.some((d) =>
    d.includes("/") ? path.startsWith(`${d}/`) || `/${path}`.includes(`/${d}/`) : directories.includes(d),
  );
}

export function walk(codebase: string, exclude: readonly string[]): string[] {
  const out: string[] = [];
  const dirs = exclude.map((e) => e.replace(/\/+$/, ""));
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = join(dir, e.name);
      const rel = relative(codebase, abs).split(sep).join("/");
      if (e.isDirectory()) {
        if (!pathIsExcluded(`${rel}/`, dirs)) visit(abs);
      } else if (e.isFile()) out.push(rel);
    }
  };
  visit(codebase);
  return out;
}

const sha256 = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const MAX_NAME = 200;
const clip = (s: string, n = MAX_NAME) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

type Name = { value: string; sources: string[]; guess: boolean } | { unresolved: string; hint: string };

const isCrontab = (p: string) =>
  /(^|\/)(crontab|[^/]+\.crontab|[^/]+\.cron)$/.test(p) || /(^|\/)(cron\.d|crontabs)\/[^/]+$/.test(p);
const isScript = (p: string) => /\.(sh|bash|ksh|cmd|bat|ps1)$/i.test(p);
const FQCN = /^(?:[a-z_][\w]*\.)+[A-Z][\w$]*$/;

const TEMPLATE_TYPES: Record<string, Broker> = {
  RabbitTemplate: "rabbitmq",
  AmqpTemplate: "rabbitmq",
  RabbitOperations: "rabbitmq",
  RabbitMessagingTemplate: "rabbitmq",
  KafkaTemplate: "kafka",
  KafkaOperations: "kafka",
  ReplyingKafkaTemplate: "kafka",
  JmsTemplate: "jms",
  JmsOperations: "jms",
  JmsMessagingTemplate: "jms",
};
const BROKER_IMPORTS: Partial<Record<Broker, RegExp>> = {
  rabbitmq: /^org\.springframework\.amqp\b/,
  kafka: /^org\.(springframework\.kafka|apache\.kafka)\b/,
  jms: /^(org\.springframework\.jms|javax\.jms|jakarta\.jms)\b/,
};
const MECHANISM: Partial<Record<Broker, string>> = {
  rabbitmq: "rabbit_template",
  kafka: "kafka_template",
  jms: "jms_template",
};

/** Length of the common prefix of two paths: the closer file wins when a class name is declared in several parts. */
function shared(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

function unquote(literal: string): string {
  return literal.slice(1, -1).replace(/\\(["'\\nrt])/g, (_m, c: string) => ({ n: "\n", r: "\r", t: "\t" })[c] ?? c);
}

/** Why a job ends in no code, and how the counts call it. */
const MISSING: Record<
  "script" | "program" | "entry" | "computed" | "no_program",
  { reason: GapReason; hint: string; count: string }
> = {
  script: { reason: "missing_source", hint: "a script the repository does not hold", count: "script missing" },
  program: {
    reason: "missing_source",
    hint: "no program of the repository has this name",
    count: "program missing",
  },
  entry: {
    reason: "unresolved_target",
    hint: "a program the build declares, where no entry function was found",
    count: "program without a readable entry function",
  },
  computed: {
    reason: "unresolved_target",
    hint: "a program or script name computed when the script runs",
    count: "program name computed at run time",
  },
  no_program: {
    reason: "unsupported_format",
    hint: "a script that starts no program of the repository: what it runs (SQL, reports) is not read",
    count: "script that starts no program",
  },
};

interface CronJobManifest {
  kind?: string;
  metadata?: { name?: string };
  spec?: {
    schedule?: string;
    jobTemplate?: {
      spec?: { template?: { spec?: { containers?: { image?: string; command?: unknown[]; args?: unknown[] }[] } } };
    };
  };
}

/** The element shape of the transaction engine reader's parseXml (src/xml.ts there). */
interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
  line: number;
}

/** The child elements of an element, by local name, and their text. */
const local = (name: string) => name.slice(name.indexOf(":") + 1);
const kids = (el: XmlElement, name: string) => el.children.filter((c) => local(c.name) === name);
const textOf = (el: XmlElement | undefined) => (el === undefined ? "" : el.text.trim());
function descendants(el: XmlElement, out: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    out.push(c);
    descendants(c, out);
  }
  return out;
}

class Scanner {
  readonly stats: ScanStats = {
    files: { walked: 0, java: 0, xml_read: 0, settings: 0, yaml_cronjob: 0, crontab: 0, scripts: 0 },
    starts: {},
    channels: {},
    gaps: {},
    ignored: {},
    jobQueue: {},
  };
  readonly neverStarted: string[] = [];
  readonly starts: StartPoint[] = [];
  readonly channels = new Map<string, Channel>();
  readonly pending: PendingFinding[] = [];
  readonly loneGaps: Gap[] = [];
  private readonly keys = new Set<string>();
  private readonly java: JavaFile[] = [];
  private readonly constants = new Map<string, JavaFile[]>();
  private readonly typesByFqcn = new Map<string, { file: JavaFile; type: JavaType }[]>();
  private readonly mains = new Map<string, { file: JavaFile; at: number }>();
  private readonly quartzJobs = new Map<string, { file: JavaFile; type: JavaType }>();
  private readonly scheduledQuartz = new Set<string>();
  private settings: SettingsFile[] = [];
  // OFBiz data records and Spring beans, read from every file before they are linked to each other.
  private readonly jobRecords: { el: XmlElement; path: string }[] = [];
  private readonly recurrenceInfo = new Map<string, string>();
  private readonly recurrenceRule = new Map<string, string>();
  private readonly beans = new Map<string, { el: XmlElement; path: string }>();
  private readonly beanFiles: { root: XmlElement; path: string }[] = [];
  private readonly scriptStarts = new Map<string, Pending>();

  private readonly input: ScanInput;
  private readonly read: (path: string) => string;

  constructor(input: ScanInput, read: (path: string) => string) {
    this.input = input;
    this.read = read;
  }

  private at(path: string): Attribution {
    return applicationOf(path, this.input.parts);
  }

  private addStart(s: Omit<StartPoint, "key" | "at" | "guess"> & { guess?: boolean }, code: Pending): StartPoint {
    let key = `start_point:${s.trigger}:${s.path}#${clip(s.name)}`;
    for (let n = 2; this.keys.has(key); n++) key = `start_point:${s.trigger}:${s.path}#${clip(s.name)}~${n}`;
    this.keys.add(key);
    const start: StartPoint = { ...s, key, at: this.at(s.path), guess: s.guess ?? false };
    this.starts.push(start);
    bump(this.stats.starts, s.framework);
    this.pending.push({
      type: "code_implements",
      source: code,
      target: { graph: "own", key },
      guess: start.guess,
      path: s.path,
      line: s.line,
    });
    return start;
  }

  private channelEnd(broker: Broker, kind: ChannelKind, name: Name, declared?: string): { end: End; guess: boolean } {
    if ("unresolved" in name) {
      return {
        end: {
          graph: "gap",
          gap: {
            expected: "channel",
            name: clip(oneLine(name.unresolved)),
            reason: "unresolved_target",
            hint: `${broker}: ${name.hint}`,
            searched: ["literals", "constants of the repository", "configuration files"],
          },
        },
        guess: false,
      };
    }
    const key = `channel:${broker}:${clip(name.value)}`;
    let c = this.channels.get(key);
    if (c === undefined) {
      c = { key, name: name.value, broker, kind, declaredIn: [], guess: name.guess };
      this.channels.set(key, c);
      bump(this.stats.channels, broker);
    }
    if (!name.guess) c.guess = false;
    if (declared !== undefined) {
      if (c.declaredIn.length === 0) c.kind = kind;
      if (c.declaredIn.length < 8) c.declaredIn.push(declared);
    }
    const source = name.sources.find((s) => s !== "literal");
    if (c.nameSource === undefined && source !== undefined) c.nameSource = source;
    return { end: { graph: "own", key }, guess: name.guess };
  }

  // ---- names ---------------------------------------------------------------------------------------------------

  private constant(fqcn: string, member: string, near: string): { file: JavaFile; expr: string } | null {
    const files = (this.constants.get(fqcn) ?? []).filter((f) => f.constants.get(fqcn)?.has(member));
    // The same class name in several parts: the declaration closest to the reader of the constant.
    const file = files.sort((a, b) => shared(b.path, near) - shared(a.path, near))[0];
    return file === undefined ? null : { file, expr: file.constants.get(fqcn)?.get(member) ?? "" };
  }

  resolveName(expr: string, f: JavaFile, depth = 0): Name {
    const e = expr
      .trim()
      .replace(/^\((.*)\)$/s, "$1")
      .trim();
    if (depth > 6) return { unresolved: e, hint: "constants refer to each other too deeply" };
    const { masked } = strip(e);
    const parts: string[] = [];
    let level = 0;
    let from = 0;
    for (let i = 0; i < masked.length; i++) {
      const c = masked[i];
      if (c === "(" || c === "[" || c === "{") level++;
      else if (c === ")" || c === "]" || c === "}") level--;
      else if (c === "+" && level === 0) {
        parts.push(e.slice(from, i).trim());
        from = i + 1;
      }
    }
    parts.push(e.slice(from).trim());
    let value = "";
    const sources: string[] = [];
    let guess = false;
    for (const p of parts) {
      const r = this.resolvePart(p, f, depth);
      if ("unresolved" in r) return parts.length === 1 ? r : { unresolved: e, hint: r.hint };
      value += r.value;
      sources.push(...r.sources);
      guess ||= r.guess;
    }
    return { value, sources, guess };
  }

  private resolvePart(p: string, f: JavaFile, depth: number): Name {
    if (/^"(?:[^"\\]|\\.)*"$/.test(p)) {
      const literal = unquote(p);
      if (literal.includes("#{")) return { unresolved: p, hint: "a SpEL expression, evaluated at run time" };
      if (!literal.includes("${")) return { value: literal, sources: ["literal"], guess: false };
      const r = resolvePlaceholders(literal, f.path, this.settings);
      if (r === null)
        return {
          unresolved: literal,
          hint: "a placeholder that no configuration file of the module holds (set at deployment)",
        };
      return { value: r.value, sources: r.sources, guess: r.usedDefault };
    }
    const member = /^(?:([\w$.]+)\.)?([A-Za-z_$][\w$]*)$/.exec(p);
    if (member) {
      const owner = member[1];
      const name = member[2] as string;
      const candidates: string[] = [];
      if (owner === undefined) {
        for (const t of f.types) candidates.push(fqcnOf(f, t));
        const imported = f.staticMembers.get(name);
        if (imported) candidates.push(imported);
        candidates.push(...f.staticWildcards);
      } else candidates.push(...candidatesOf(f, owner));
      for (const fqcn of candidates) {
        const c = this.constant(fqcn, name, f.path);
        if (c === null) continue;
        const r = this.resolveName(c.expr, c.file, depth + 1);
        if ("unresolved" in r) return r;
        return { ...r, sources: [`${fqcn.slice(fqcn.lastIndexOf(".") + 1)}.${name}`, ...r.sources] };
      }
      return {
        unresolved: p,
        hint: "a variable, a parameter or a constant the repository does not declare: computed at run time",
      };
    }
    return { unresolved: p, hint: "computed at run time" };
  }

  /** The names of an annotation attribute: one expression or an array {a, b}. */
  private names(expr: string | undefined, f: JavaFile): Name[] {
    if (expr === undefined) return [];
    const e = expr.trim();
    if (e.startsWith("{") && e.endsWith("}")) {
      const inner = e.slice(1, -1);
      return splitArgs(inner, strip(inner).masked)
        .filter((x) => x !== "")
        .map((x) => this.resolveName(x, f));
    }
    return [this.resolveName(e, f)];
  }

  // ---- Java ----------------------------------------------------------------------------------------------------

  readJavaFile(path: string, text: string): void {
    const f = readJava(path, text);
    this.java.push(f);
    for (const [fqcn] of f.constants) this.constants.set(fqcn, [...(this.constants.get(fqcn) ?? []), f]);
    for (const t of f.types) {
      const list = this.typesByFqcn.get(fqcnOf(f, t)) ?? [];
      list.push({ file: f, type: t });
      this.typesByFqcn.set(fqcnOf(f, t), list);
    }
  }

  private codeOf(f: JavaFile, at: number, label: string, kind: "method" | "type"): CodeAt {
    return { code: { path: f.path, line: f.lineAt(at), label, kind } };
  }

  private typeNamed(fqcn: string, near: string): { file: JavaFile; type: JavaType } | null {
    const all = this.typesByFqcn.get(fqcn) ?? [];
    return [...all].sort((a, b) => shared(b.file.path, near) - shared(a.file.path, near))[0] ?? null;
  }

  /** The code of a class named in configuration (with a method when one is named), or a gap. */
  private classCode(fqcn: string, method: string | null, near: string, fallbacks: string[] = []): Pending {
    const found = this.typeNamed(fqcn, near);
    if (found === null)
      return {
        graph: "gap",
        gap: {
          expected: "code",
          name: method ? `${fqcn}.${method}` : fqcn,
          reason: "unresolved_target",
          hint: "no Java file of the repository declares this class (a library, or code generated at build time)",
          searched: ["Java files of the repository"],
        },
      };
    for (const m of [method, ...fallbacks]) {
      if (m === null) continue;
      const at = methodsNamed(found.file, found.type, m)[0];
      if (at !== undefined) return this.codeOf(found.file, at, `${found.type.qualified}.${m}`, "method");
    }
    return this.codeOf(found.file, found.type.at, found.type.qualified, "type");
  }

  scanJava(f: JavaFile): void {
    const imports = [...f.imports.values(), ...f.wildcards, ...f.staticMembers.values(), ...f.staticWildcards];
    const uses = (b: Broker) => imports.some((i) => BROKER_IMPORTS[b]?.test(i) ?? false);

    for (const a of annotations(f, ["Scheduled"])) {
      const t = annotatedTarget(f, a.end);
      if (t === null || t.kind !== "method") {
        bump(this.stats.ignored, "scheduled_not_on_a_method");
        continue;
      }
      const owner = innermostType(f.types, t.at);
      const name = `${owner?.qualified ?? "?"}.${t.name}`;
      const parts: string[] = [];
      const missing: string[] = [];
      let guess = false;
      for (const attr of [
        "cron",
        "fixedRate",
        "fixedDelay",
        "fixedRateString",
        "fixedDelayString",
        "initialDelay",
        "initialDelayString",
      ]) {
        const v = a.args.get(attr);
        if (v === undefined) continue;
        const r = this.resolveName(v, f);
        if ("unresolved" in r) {
          parts.push(`${attr}=${oneLine(v)}`);
          missing.push(`${attr} ${r.hint}`);
        } else {
          parts.push(attr === "cron" ? r.value : `${attr.replace(/String$/, "")}=${r.value}`);
          guess ||= r.guess;
        }
      }
      if (parts.length === 0 && a.args.has("value")) parts.push(oneLine(a.args.get("value") as string));
      this.addStart(
        {
          name,
          trigger: "schedule",
          framework: "spring_scheduled",
          path: f.path,
          line: f.lineAt(t.at),
          schedule: parts.join(", "),
          guess,
          ...(missing.length > 0 ? { gap: { reason: "unresolved_target", detail: missing.join("; ") } } : {}),
        },
        this.codeOf(f, t.at, name, "method"),
      );
    }

    for (const a of annotations(f, ["RabbitListener", "KafkaListener", "JmsListener"])) {
      const t = annotatedTarget(f, a.end);
      if (t === null) continue;
      const owner = t.kind === "type" ? f.types.find((x) => x.at === t.at) : innermostType(f.types, t.at);
      const name = t.kind === "type" ? (owner?.qualified ?? t.name) : `${owner?.qualified ?? "?"}.${t.name}`;
      const ends: { end: End; guess: boolean }[] = [];
      const broker: Broker = a.name === "RabbitListener" ? "rabbitmq" : a.name === "KafkaListener" ? "kafka" : "jms";
      const framework: Framework =
        a.name === "RabbitListener" ? "rabbit" : a.name === "KafkaListener" ? "kafka" : "jms";
      const nested = (ann: string, attrs: string[]) => {
        const out: string[] = [];
        const raw = a.raw;
        const m = strip(raw).masked;
        for (const x of m.matchAll(new RegExp(`@(?:[\\w.]+\\.)?${ann}\\s*\\(`, "g"))) {
          const open = (x.index ?? 0) + x[0].length - 1;
          const close = closing(m, open);
          if (close < 0) continue;
          const inner = raw.slice(open + 1, close);
          for (const arg of splitArgs(inner, m.slice(open + 1, close))) {
            const named = /^([A-Za-z_]\w*)\s*=\s*([\s\S]*)$/.exec(arg);
            if (named === null && attrs.includes("value")) out.push(arg);
            else if (named && attrs.includes(named[1] as string)) out.push((named[2] as string).trim());
          }
        }
        return out;
      };
      if (broker === "rabbitmq") {
        for (const n of this.names(a.args.get("queues"), f)) ends.push(this.channelEnd(broker, "queue", n));
        for (const q of nested("Queue", ["value", "name"]))
          for (const n of this.names(q, f)) ends.push(this.channelEnd(broker, "queue", n));
        for (const x of nested("Exchange", ["value", "name"]))
          for (const n of this.names(x, f)) ends.push(this.channelEnd(broker, "exchange", n));
      } else if (broker === "kafka") {
        for (const n of this.names(a.args.get("topics") ?? a.args.get("value"), f))
          ends.push(this.channelEnd(broker, "topic", n));
        for (const x of nested("TopicPartition", ["topic"]))
          for (const n of this.names(x, f)) ends.push(this.channelEnd(broker, "topic", n));
        const pattern = a.args.get("topicPattern");
        if (pattern !== undefined)
          ends.push(
            this.channelEnd(broker, "topic", {
              unresolved: `pattern ${oneLine(pattern)}`,
              hint: "a pattern of topic names, matched at run time",
            }),
          );
      } else {
        for (const n of this.names(a.args.get("destination"), f)) ends.push(this.channelEnd(broker, "destination", n));
      }
      if (ends.length === 0)
        ends.push(
          this.channelEnd(broker, "queue", {
            unresolved: `@${a.name}(${oneLine(a.raw)})`,
            hint: "the annotation names no channel the reader reads (a container factory, an id, a class-level listener)",
          }),
        );
      const line = f.lineAt(t.at);
      const start = this.addStart(
        {
          name,
          trigger: "queue",
          framework,
          path: f.path,
          line,
          channelNames: ends.map((e) =>
            e.end.graph === "own"
              ? (this.channels.get(e.end.key)?.name ?? "")
              : e.end.graph === "gap"
                ? e.end.gap.name
                : "",
          ),
          guess: ends.every((e) => e.guess),
        },
        this.codeOf(f, t.at, name, t.kind),
      );
      for (const e of ends)
        this.pending.push({
          type: "listens_to",
          source: { graph: "own", key: start.key },
          target: e.end,
          guess: e.guess,
          path: f.path,
          line,
        });
    }

    for (const t of f.types) {
      const runner = /\bimplements\b[^{]*\b(CommandLineRunner|ApplicationRunner)\b/.exec(t.header);
      if (runner) {
        const at = methodsNamed(f, t, "run")[0];
        const name = `${t.qualified}.run`;
        this.addStart(
          {
            name,
            trigger: "command",
            framework: runner[1] === "CommandLineRunner" ? "command_line_runner" : "application_runner",
            path: f.path,
            line: f.lineAt(at ?? t.at),
          },
          this.codeOf(f, at ?? t.at, name, at === undefined ? "type" : "method"),
        );
      }
      const quartz =
        /\bextends\s+QuartzJobBean\b/.test(t.header) ||
        (/\bimplements\b[^{]*\b(Job|StatefulJob|InterruptableJob)\b/.test(t.header) &&
          imports.some((i) => i.startsWith("org.quartz")));
      if (quartz) this.quartzJobs.set(fqcnOf(f, t), { file: f, type: t });
      // A listener class wired to its destination in configuration: the start is read, its channel is a gap.
      if (/\bimplements\b[^{]*\b\w*MessageListener\b/.test(t.header)) {
        const broker = (["jms", "rabbitmq", "kafka"] as const).find(uses);
        if (broker !== undefined) {
          const at = methodsNamed(f, t, "onMessage")[0] ?? t.at;
          const name = `${t.qualified}.onMessage`;
          const line = f.lineAt(at);
          const end = this.channelEnd(broker, "destination", {
            unresolved: `${t.qualified} (listener container)`,
            hint: "a listener class: the destination is set where its container is configured, which the reader does not read",
          });
          const start = this.addStart(
            {
              name,
              trigger: "queue",
              framework: broker === "rabbitmq" ? "rabbit" : broker,
              path: f.path,
              line,
              channelNames: [`${t.qualified} (listener container)`],
            },
            this.codeOf(f, at, name, at === t.at ? "type" : "method"),
          );
          this.pending.push({
            type: "listens_to",
            source: { graph: "own", key: start.key },
            target: end.end,
            guess: false,
            path: f.path,
            line,
          });
        }
      }
    }
    for (const m of f.masked.matchAll(/\b(CommandLineRunner|ApplicationRunner)\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
      const at = (m.index ?? 0) + m[0].indexOf(m[2] as string, (m[1] as string).length);
      const close = closing(f.masked, f.masked.indexOf("(", at));
      if (!/^\s*(throws\b[^;{]*)?\{/.test(f.masked.slice(close + 1, close + 200))) continue;
      const owner = innermostType(f.types, at);
      const name = `${owner?.qualified ?? "?"}.${m[2]}`;
      this.addStart(
        {
          name,
          trigger: "command",
          framework: m[1] === "CommandLineRunner" ? "command_line_runner" : "application_runner",
          path: f.path,
          line: f.lineAt(at),
        },
        this.codeOf(f, at, name, "method"),
      );
    }

    for (const m of f.masked.matchAll(
      /\b(?:public\s+static|static\s+public)\s+(?:final\s+)?void\s+(main)\s*\(\s*(?:final\s+)?String\b/dg,
    )) {
      const at = m.indices?.[1]?.[0] ?? m.index ?? 0;
      const owner = innermostType(f.types, at);
      if (owner === null) continue;
      const name = `${owner.qualified}.main`;
      this.mains.set(fqcnOf(f, owner), { file: f, at });
      this.addStart(
        { name, trigger: "main", framework: "main", path: f.path, line: f.lineAt(at) },
        this.codeOf(f, at, name, "method"),
      );
    }

    const brokers = (["rabbitmq", "kafka", "jms"] as const).filter(uses);
    if (brokers.length === 0) return;
    this.senders(f, brokers);
    this.declarations(f, brokers);
  }

  private senders(f: JavaFile, brokers: readonly Broker[]): void {
    const typed = new Map<string, Broker>();
    const typeNames = Object.keys(TEMPLATE_TYPES).join("|");
    for (const m of f.masked.matchAll(
      new RegExp(`\\b(${typeNames})\\b(?:\\s*<[^;{}()]*>)?\\s+([A-Za-z_$][\\w$]*)\\b`, "g"),
    ))
      typed.set(m[2] as string, TEMPLATE_TYPES[m[1] as string] as Broker);
    const calls =
      /\b([A-Za-z_$][\w$]*)\s*(?:\(\s*\))?\s*\.\s*(convertAndSend|convertSendAndReceive|sendAndReceive|sendDefault|send)\s*\(/g;
    for (const m of f.masked.matchAll(calls)) {
      const variable = m[1] as string;
      let broker = typed.get(variable) ?? typed.get(variable.replace(/^get(\w)/, (_x, c: string) => c.toLowerCase()));
      let guess = false;
      if (broker === undefined) {
        const byName: Broker | undefined = /rabbit|amqp/i.test(variable)
          ? "rabbitmq"
          : /kafka/i.test(variable)
            ? "kafka"
            : /jms/i.test(variable)
              ? "jms"
              : undefined;
        if (byName === undefined || !brokers.includes(byName)) continue;
        broker = byName;
        guess = true;
      }
      const method = m[2] as string;
      const open = (m.index ?? 0) + m[0].length - 1;
      const close = closing(f.masked, open);
      if (close < 0) continue;
      const args = splitArgs(f.text.slice(open + 1, close), f.masked.slice(open + 1, close));
      const line = f.lineAt(m.index ?? 0);
      let target: { end: End; guess: boolean };
      const deflt = (what: string) =>
        this.channelEnd(broker, "queue", {
          unresolved: `${variable}.${method}(${clip(oneLine(args.join(", ")), 80)})`,
          hint: `${what}, set on the template or in the message at run time`,
        });
      if (broker === "rabbitmq") {
        if (args.length <= 1 || method === "sendDefault") target = deflt("the default routing key");
        else if (args.length === 2) target = this.channelEnd(broker, "queue", this.resolveName(args[0] as string, f));
        else {
          const exchange = this.resolveName(args[0] as string, f);
          target =
            !("unresolved" in exchange) && exchange.value === ""
              ? this.channelEnd(broker, "queue", this.resolveName(args[1] as string, f))
              : this.channelEnd(broker, "exchange", exchange);
        }
      } else if (broker === "kafka") {
        if (method === "sendDefault") target = deflt("the default topic");
        else if (args.length === 1 && /^new\s+ProducerRecord\b/.test(args[0] as string)) continue;
        else if (args.length <= 1) target = deflt("the topic of a record or a message built elsewhere");
        else target = this.channelEnd(broker, "topic", this.resolveName(args[0] as string, f));
      } else if (args.length <= 1) target = deflt("the default destination");
      else target = this.channelEnd(broker, "destination", this.resolveName(args[0] as string, f));
      this.pending.push({
        type: "publishes_to",
        source: this.codeOf(f, m.index ?? 0, `${variable}.${method}`, "method"),
        target: target.end,
        guess: guess || target.guess,
        path: f.path,
        line,
        mechanism: MECHANISM[broker],
        at: this.at(f.path),
      });
    }
    if (brokers.includes("kafka"))
      for (const m of f.masked.matchAll(/\bnew\s+ProducerRecord\s*(?:<[^()]*>)?\s*\(/g)) {
        const open = (m.index ?? 0) + m[0].length - 1;
        const close = closing(f.masked, open);
        const args = splitArgs(f.text.slice(open + 1, close), f.masked.slice(open + 1, close));
        if (args.length === 0) continue;
        const target = this.channelEnd("kafka", "topic", this.resolveName(args[0] as string, f));
        this.pending.push({
          type: "publishes_to",
          source: this.codeOf(f, m.index ?? 0, "ProducerRecord", "method"),
          target: target.end,
          guess: target.guess,
          path: f.path,
          line: f.lineAt(m.index ?? 0),
          mechanism: "producer_record",
          at: this.at(f.path),
        });
      }
  }

  private declarations(f: JavaFile, brokers: readonly Broker[]): void {
    const forms: [Broker, ChannelKind, RegExp][] = [
      ["rabbitmq", "queue", /\bnew\s+Queue\s*\(/g],
      ["rabbitmq", "queue", /\bQueueBuilder\s*\.\s*(?:durable|nonDurable)\s*\(/g],
      ["rabbitmq", "exchange", /\bnew\s+(?:Topic|Direct|Fanout|Headers)Exchange\s*\(/g],
      ["rabbitmq", "exchange", /\bExchangeBuilder\s*\.\s*\w+Exchange\s*\(/g],
      ["kafka", "topic", /\bnew\s+NewTopic\s*\(/g],
      ["kafka", "topic", /\bTopicBuilder\s*\.\s*name\s*\(/g],
      ["jms", "queue", /\bnew\s+(?:ActiveMQQueue|ActiveMQQueueImpl)\s*\(/g],
      ["jms", "topic", /\bnew\s+(?:ActiveMQTopic|ActiveMQTopicImpl)\s*\(/g],
    ];
    for (const [broker, kind, re] of forms) {
      if (!brokers.includes(broker)) continue;
      for (const m of f.masked.matchAll(re)) {
        const open = (m.index ?? 0) + m[0].length - 1;
        const close = closing(f.masked, open);
        const args = splitArgs(f.text.slice(open + 1, close), f.masked.slice(open + 1, close));
        if (args.length === 0 || args[0] === "") continue;
        const name = this.resolveName(args[0] as string, f);
        const where = `${f.path}:${f.lineAt(m.index ?? 0)}`;
        const r = this.channelEnd(broker, kind, name, where);
        if (r.end.graph === "gap") this.loneGaps.push(r.end.gap);
      }
    }
  }

  // ---- XML: OFBiz data, Quartz, Spring beans ---------------------------------------------------------------------

  readXml(path: string, text: string): void {
    if (!/JobSandbox|startup-service|job-scheduling-data|scheduled-tasks|Trigger(Factory)?Bean|JobDetail/.test(text))
      return;
    this.stats.files.xml_read++;
    let root: XmlElement | null;
    try {
      root = parseXml(text);
    } catch {
      root = null;
    }
    if (root === null) {
      this.unreadable(path, "an XML file that names jobs or triggers and does not parse");
      return;
    }
    const kind = local(root.name);
    if (kind === "entity-engine-xml" || kind === "entity-engine-transform-xml") {
      for (const el of descendants(root)) {
        const n = local(el.name);
        if (n === "JobSandbox") this.jobRecords.push({ el, path });
        else if (n === "RecurrenceInfo" && el.attrs.recurrenceInfoId)
          this.recurrenceInfo.set(el.attrs.recurrenceInfoId, el.attrs.recurrenceRuleId ?? "");
        else if (n === "RecurrenceRule" && el.attrs.recurrenceRuleId)
          this.recurrenceRule.set(
            el.attrs.recurrenceRuleId,
            [el.attrs.frequency, el.attrs.intervalNumber ? `every ${el.attrs.intervalNumber}` : ""]
              .filter(Boolean)
              .join(" "),
          );
      }
    } else if (kind === "service-config") {
      for (const el of descendants(root).filter((e) => local(e.name) === "startup-service")) {
        const service = el.attrs.name ?? "";
        this.addStart(
          {
            name: service,
            trigger: "job",
            framework: "ofbiz_startup",
            path,
            line: el.line,
            service,
            schedule: "at start-up",
          },
          { service },
        );
      }
    } else if (kind === "job-scheduling-data") {
      this.quartzXml(root, path);
    } else if (kind === "beans") {
      this.beanFiles.push({ root, path });
      for (const el of descendants(root))
        if (local(el.name) === "bean")
          for (const id of [el.attrs.id, ...(el.attrs.name ?? "").split(/[,;\s]+/)])
            if (id) this.beans.set(id, { el, path });
    }
  }

  private unreadable(path: string, hint: string): void {
    this.loneGaps.push({ expected: "file", name: path, reason: "parse_failure", hint, searched: [path] });
  }

  private quartzXml(root: XmlElement, path: string): void {
    const jobs = new Map<string, string>();
    for (const job of descendants(root).filter((e) => local(e.name) === "job")) {
      const name = textOf(kids(job, "name")[0]);
      const cls = textOf(kids(job, "job-class")[0]);
      if (name && cls) jobs.set(name, cls);
    }
    for (const trig of descendants(root).filter((e) => local(e.name) === "trigger")) {
      for (const t of trig.children) {
        const jobName = textOf(kids(t, "job-name")[0]);
        const name = textOf(kids(t, "name")[0]) || jobName;
        const schedule =
          textOf(kids(t, "cron-expression")[0]) ||
          (textOf(kids(t, "repeat-interval")[0]) ? `repeatInterval=${textOf(kids(t, "repeat-interval")[0])}` : "");
        const cls = jobs.get(jobName);
        if (cls) this.scheduledQuartz.add(cls);
        this.addStart(
          { name: name || "trigger", trigger: "schedule", framework: "quartz", path, line: t.line, schedule },
          cls
            ? this.classCode(cls, "execute", path, ["executeInternal"])
            : this.gapCode(jobName, "a trigger whose job the file does not declare"),
        );
      }
    }
  }

  private gapCode(name: string, hint: string): End {
    return {
      graph: "gap",
      gap: {
        expected: "code",
        name: name || "(none)",
        reason: "unresolved_target",
        hint,
        searched: ["the files read"],
      },
    };
  }

  /** The value, reference or inner bean of a property of a Spring bean. */
  private property(bean: XmlElement, name: string): { value?: string; ref?: string; inner?: XmlElement } {
    const p = kids(bean, "property").find((x) => x.attrs.name === name);
    if (p === undefined) return {};
    if (p.attrs.value !== undefined) return { value: p.attrs.value };
    if (p.attrs.ref !== undefined) return { ref: p.attrs.ref };
    const ref = kids(p, "ref")[0];
    if (ref) return { ref: ref.attrs.bean ?? ref.attrs.local ?? ref.attrs.parent ?? "" };
    const inner = kids(p, "bean")[0];
    if (inner) return { inner };
    const value = kids(p, "value")[0];
    return value ? { value: textOf(value) } : {};
  }

  private beanClass(ref: string | undefined, inner?: XmlElement): string | null {
    const el = inner ?? (ref ? this.beans.get(ref)?.el : undefined);
    return el?.attrs.class ?? null;
  }

  private springBeans(): void {
    for (const { root, path } of this.beanFiles) {
      for (const el of descendants(root)) {
        const n = local(el.name);
        if (n === "scheduled" && local(root.name) === "beans") {
          const cls = this.beanClass(el.attrs.ref);
          const method = el.attrs.method ?? "";
          const schedule =
            el.attrs.cron ??
            (el.attrs["fixed-rate"]
              ? `fixedRate=${el.attrs["fixed-rate"]}`
              : el.attrs["fixed-delay"]
                ? `fixedDelay=${el.attrs["fixed-delay"]}`
                : "");
          this.addStart(
            {
              name: `${el.attrs.ref ?? "?"}.${method}`,
              trigger: "schedule",
              framework: "spring_task_xml",
              path,
              line: el.line,
              schedule,
            },
            cls
              ? this.classCode(cls, method, path)
              : this.gapCode(
                  `${el.attrs.ref ?? ""}.${method}`,
                  "a bean reference that no bean file of the repository declares",
                ),
          );
        } else if (n === "bean" && /(Cron|Simple)Trigger(FactoryBean|Bean)$/.test(el.attrs.class ?? "")) {
          const cron = this.property(el, "cronExpression").value;
          const interval = this.property(el, "repeatInterval").value;
          const detailRef = this.property(el, "jobDetail");
          const detail = detailRef.inner ?? (detailRef.ref ? this.beans.get(detailRef.ref)?.el : undefined);
          let code: Pending = this.gapCode(
            detailRef.ref ?? "jobDetail",
            "a job detail that no bean file of the repository declares",
          );
          if (detail) {
            const jobClass = this.property(detail, "jobClass").value;
            const target = this.property(detail, "targetObject");
            const targetMethod = this.property(detail, "targetMethod").value ?? null;
            const targetClass = this.property(detail, "targetClass").value ?? this.beanClass(target.ref, target.inner);
            if (jobClass) {
              this.scheduledQuartz.add(jobClass);
              code = this.classCode(jobClass, "execute", path, ["executeInternal"]);
            } else if (targetClass) code = this.classCode(targetClass, targetMethod, path);
          }
          this.addStart(
            {
              name: el.attrs.id ?? el.attrs.name ?? `${local(el.name)}@${el.line}`,
              trigger: "schedule",
              framework: "quartz",
              path,
              line: el.line,
              schedule: cron ?? (interval ? `repeatInterval=${interval}` : ""),
            },
            code,
          );
        }
      }
    }
  }

  private ofbizJobs(): void {
    for (const { el, path } of this.jobRecords) {
      const a = el.attrs;
      const name = a.jobId || a.jobName || `JobSandbox@${el.line}`;
      const rule = a.recurrenceInfoId
        ? this.recurrenceRule.get(this.recurrenceInfo.get(a.recurrenceInfoId) ?? "")
        : undefined;
      const schedule = a.tempExprId
        ? `temporal expression ${a.tempExprId}`
        : rule
          ? rule
          : a.recurrenceInfoId
            ? `recurrence ${a.recurrenceInfoId}`
            : a.runTime
              ? `once at ${a.runTime}`
              : "";
      const service = a.serviceName ?? "";
      this.addStart(
        {
          name,
          trigger: "job",
          framework: "ofbiz_job",
          path,
          line: el.line,
          service,
          ...(schedule ? { schedule } : {}),
          ...(a.jobName && a.jobName !== name ? { command: a.jobName } : {}),
        },
        service ? { service } : this.gapCode("", "a job record that names no service"),
      );
    }
  }

  private quartzWithoutSchedule(): void {
    for (const [fqcn, { file, type }] of this.quartzJobs) {
      if (this.scheduledQuartz.has(fqcn)) continue;
      const code = this.classCode(fqcn, "execute", file.path, ["executeInternal"]);
      this.addStart(
        {
          name: type.qualified,
          trigger: "schedule",
          framework: "quartz",
          path: file.path,
          line: file.lineAt(type.at),
          gap: {
            reason: "missing_source",
            detail:
              "a Quartz job whose trigger the repository does not declare in a file the reader reads (built in code, or stored in the scheduler's database)",
          },
        },
        code,
      );
    }
  }

  // ---- Kubernetes, crontab, scripts --------------------------------------------------------------------------------

  readCronJobs(path: string, text: string): void {
    if (!/\bkind:\s*["']?CronJob\b/.test(text)) return;
    this.stats.files.yaml_cronjob++;
    let docs: unknown[];
    try {
      docs = parseAllDocuments(text).map((d) => d.toJS());
    } catch {
      this.unreadable(path, "a YAML file that declares a CronJob and does not parse (a template?)");
      return;
    }
    const lines = text.split(/\r?\n/);
    for (const d of docs) {
      // A manifest is free-form YAML: read by path, each step may be missing.
      const doc = d as CronJobManifest | null;
      if (doc?.kind !== "CronJob") continue;
      const name = String(doc.metadata?.name ?? "cronjob");
      const containers = doc.spec?.jobTemplate?.spec?.template?.spec?.containers ?? [];
      const words = containers.flatMap((c) => [...(c.command ?? []), ...(c.args ?? [])].map(String));
      const command = clip(words.join(" "), 500);
      const line = Math.max(1, lines.findIndex((l) => l.includes(`name: ${name}`)) + 1);
      const images = containers.map((c) => String(c.image ?? "")).filter(Boolean);
      this.addStart(
        {
          name,
          trigger: "schedule",
          framework: "kubernetes_cronjob",
          path,
          line,
          schedule: String(doc.spec?.schedule ?? ""),
          command: command || images.join(" "),
        },
        this.commandCode(words, path, `image ${images.join(", ") || "(none)"}`),
      );
    }
  }

  /** The code a command line starts: a class with a main, a script of the repository, or a gap. */
  private commandCode(words: readonly string[], near: string, otherwise: string): Pending {
    for (const w of words) {
      const clean = w.replace(/^["']|["']$/g, "");
      if (FQCN.test(clean)) {
        const main = this.mains.get(clean);
        if (main) return this.codeOf(main.file, main.at, `${clean}.main`, "method");
        return this.classCode(clean, "main", near);
      }
    }
    for (const w of words) {
      const clean = w.replace(/^["']|["']$/g, "").replace(/^\.\//, "");
      const script =
        this.scriptStarts.get(clean) ??
        [...this.scriptStarts.entries()].find(([p]) => p.endsWith(`/${clean}`) || clean.endsWith(`/${p}`))?.[1];
      if (script) return script;
    }
    const jar = words.find((w) => w.endsWith(".jar"));
    return this.gapCode(
      jar ?? otherwise,
      jar
        ? "a jar: which part of the repository builds it is not read"
        : "a command that names no class nor script of the repository",
    );
  }

  readScript(path: string, text: string): void {
    const lines = text.split(/\r?\n/);
    let found = false;
    lines.forEach((raw, i) => {
      const line = raw.trim();
      if (line === "" || line.startsWith("#") || /^(rem|::)/i.test(line)) return;
      if (!/(^|[\s"'/\\])javaw?(\.exe)?["']?\s/.test(`${line} `)) return;
      const words = line.split(/\s+/);
      const start = words.findIndex((w) => /javaw?(\.exe)?["']?$/.test(w));
      const rest = words.slice(start + 1);
      let target: string | null = null;
      for (let k = 0; k < rest.length; k++) {
        const w = (rest[k] as string).replace(/^["']|["']$/g, "");
        if (w === "-cp" || w === "-classpath" || w === "--class-path") {
          k++;
          continue;
        }
        if (w === "-jar") {
          target = (rest[k + 1] ?? "").replace(/^["']|["']$/g, "");
          break;
        }
        if (FQCN.test(w)) {
          target = w;
          break;
        }
      }
      if (target === null || target === "") return;
      found = true;
      const code = FQCN.test(target)
        ? this.commandCode([target], path, target)
        : this.gapCode(target, "a jar: which part of the repository builds it is not read");
      const name = `${path.slice(path.lastIndexOf("/") + 1)} ${target}`;
      this.addStart(
        { name, trigger: "command", framework: "script", path, line: i + 1, command: clip(line, 500) },
        code,
      );
      if (!this.scriptStarts.has(path)) this.scriptStarts.set(path, code);
    });
    if (found) this.stats.files.scripts++;
  }

  readCrontab(path: string, text: string): void {
    this.stats.files.crontab++;
    const system = /(^|\/)cron\.d\//.test(path);
    text.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (line === "" || line.startsWith("#") || /^[A-Za-z_][\w]*\s*=/.test(line)) return;
      const words = line.split(/\s+/);
      const fields = words[0]?.startsWith("@") ? 1 : 5;
      if (words.length <= fields) return;
      const schedule = words.slice(0, fields).join(" ");
      const command = words.slice(fields + (system ? 1 : 0));
      this.addStart(
        {
          name: `line ${i + 1}`,
          trigger: "schedule",
          framework: "cron",
          path,
          line: i + 1,
          schedule,
          command: clip(command.join(" "), 500),
        },
        this.commandCode(command, path, clip(command.join(" "), 120)),
      );
    });
  }

  // ---- the run -------------------------------------------------------------------------------------------------

  scan(files: readonly string[]): void {
    const java: [string, string][] = [];
    const xml: string[] = [];
    const yaml: string[] = [];
    const scripts: string[] = [];
    const crontabs: string[] = [];
    for (const p of files) {
      if (p.endsWith(".java")) java.push([p, this.read(p)]);
      else if (p.endsWith(".xml")) xml.push(p);
      else if (isSettingsFile(p)) this.settings.push(readSettings(p, this.read(p)));
      if (/\.ya?ml$/.test(p)) yaml.push(p);
      if (isScript(p)) scripts.push(p);
      else if (isCrontab(p)) crontabs.push(p);
    }
    this.stats.files.java = java.length;
    this.stats.files.settings = this.settings.length;
    for (const [p, t] of java) this.readJavaFile(p, t);
    for (const f of this.java) this.scanJava(f);
    for (const p of xml) this.readXml(p, this.read(p));
    this.springBeans();
    this.ofbizJobs();
    this.quartzWithoutSchedule();
    for (const p of scripts) this.readScript(p, this.read(p));
    for (const p of yaml) this.readCronJobs(p, this.read(p));
    for (const p of crontabs) this.readCrontab(p, this.read(p));
    if (this.input.jobQueue) this.jobQueue(this.input.jobQueue, files);
  }

  // ---- a job queue kept in tables ----------------------------------------------------------------------------------

  private ending(e: Ending): { code: Pending; via: string[]; guess: boolean } {
    const via = e.via.map((s) => `${s.path}:${s.line}`);
    if ("entry" in e) {
      const { path, line, name } = e.entry;
      return { code: { code: { path, line, label: name, kind: "method" } }, via, guess: e.guess };
    }
    bump(this.stats.jobQueue, `gaps: ${MISSING[e.why].count}`);
    const { reason, hint } = MISSING[e.why];
    const gap: Gap = { expected: "code", name: clip(oneLine(e.missing)), reason, hint, searched: ["the files read"] };
    return { code: { graph: "gap", gap }, via, guess: false };
  }

  /** A start point with all the code it ends in: the job of a table, a command of a start-up script. */
  private addProgramStart(s: Omit<StartPoint, "key" | "at" | "guess">, endings: readonly Ending[]): StartPoint {
    const all = endings.map((e) => this.ending(e));
    const [first, ...others] = all;
    const start = this.addStart(s, first?.code ?? this.gapCode(s.name, "the job table gives no command for this job"));
    const pending = this.pending.at(-1) as PendingFinding;
    if (first) Object.assign(pending, { via: first.via, guess: first.guess });
    for (const o of others) this.pending.push({ ...pending, source: o.code, via: o.via, guess: o.guess });
    return start;
  }

  private jobQueue(p: JobQueueProfile, files: readonly string[]): void {
    const r = readJobQueue(p, files, this.read);
    Object.assign(this.stats.jobQueue, r.counts);
    this.neverStarted.push(...r.neverStarted);
    for (const f of r.missingFiles)
      this.loneGaps.push({
        expected: "file",
        name: f,
        reason: "missing_source",
        hint: "a file the job queue profile names and the repository does not hold",
        searched: [f],
      });
    const channelName = (id: string) => `${p.queueTable}/${id}`;
    const channels = new Map<string, End>();
    for (const j of r.jobs) {
      const start = this.addProgramStart(
        {
          name: j.id,
          ...(j.label ? { label: `${j.id} (${j.label})` } : {}),
          trigger: "job",
          framework: "script",
          path: j.path,
          line: j.line,
          channelNames: [channelName(j.id)],
          ...(j.commands.length > 0 ? { command: clip(j.commands.join(" | "), 500) } : {}),
          ...(j.commands.length === 0
            ? {
                gap: {
                  reason: "missing_source" as const,
                  detail: "a job the code requests and whose row has no command",
                },
              }
            : {}),
        },
        j.endings,
      );
      const { end } = this.channelEnd("other", "queue", { value: channelName(j.id), sources: [], guess: false });
      const channel = this.channels.get(`channel:other:${clip(channelName(j.id))}`);
      if (channel) channel.declaredIn = j.rows.slice(0, 8).map((x) => `${x.path}:${x.line}`);
      channels.set(j.id, end);
      this.pending.push({
        type: "listens_to",
        source: { graph: "own", key: start.key },
        target: end,
        guess: false,
        path: j.path,
        line: j.line,
      });
    }
    for (const s of r.startup)
      this.addProgramStart(
        {
          name: s.name,
          trigger: "command",
          framework: "script",
          path: s.path,
          line: s.line,
          schedule: "at start-up",
          command: clip(s.command, 500),
        },
        s.endings,
      );
    const publish = (x: { path: string; line: number; label: string }, target: End, guess: boolean) =>
      this.pending.push({
        type: "publishes_to",
        source: { code: { path: x.path, line: x.line, label: x.label, kind: "method" } },
        target,
        guess,
        path: x.path,
        line: x.line,
        mechanism: "job_queue_table",
        at: this.at(x.path),
      });
    const noChannel = (name: string, hint: string, searched: string[]): End => ({
      graph: "gap",
      gap: { expected: "channel", name: clip(name), reason: "unresolved_target", hint, searched },
    });
    for (const q of r.requests) {
      // Trailing blanks do not count in a fixed-length column: the match without them is a hypothesis.
      const known = channels.get(q.id) ?? channels.get(q.id.trim());
      if (known === undefined) bump(this.stats.jobQueue, "gaps: request of an identifier absent from the job table");
      publish(
        q,
        known ??
          noChannel(
            channelName(q.id),
            `the scripts read declare no job of this identifier in ${p.jobTable}`,
            p.jobScripts,
          ),
        q.guess || (known !== undefined && !channels.has(q.id)),
      );
    }
    for (const u of r.unread) {
      bump(this.stats.jobQueue, "gaps: request with an identifier not readable");
      publish(u, noChannel(oneLine(u.expr), `job identifier: ${u.hint}`, ["literals", "constants", "callers"]), false);
    }
  }

  // ---- resolution through the hub --------------------------------------------------------------------------------

  private async resolveEnd(p: Pending): Promise<End> {
    if ("graph" in p) return p;
    if ("service" in p) {
      if (this.input.services.graphs.length === 0)
        return {
          graph: "gap",
          gap: {
            expected: "service",
            name: p.service,
            reason: "unresolved_target",
            hint: "SERVICE_GRAPHS names no transaction_engine graph: the service the job runs is not looked up",
            searched: [],
          },
        };
      const found = await this.input.services.find(p.service);
      if (found) return { graph: "service", key: found.key, serviceGraph: found.graph };
      return {
        graph: "gap",
        gap: {
          expected: "service",
          name: p.service,
          reason: "unresolved_target",
          hint: `no transaction_engine graph read holds ${serviceKey(p.service)}`,
          searched: [...this.input.services.graphs],
        },
      };
    }
    const { path, line, label, kind } = p.code;
    const t = this.input.technical;
    const gap = (hint: string): End => ({
      graph: "gap",
      gap: { expected: "code", name: clip(`${path}#${label}`), reason: "unresolved_target", hint, searched: [t.graph] },
    });
    if (kind === "file") {
      const file = await t.file(path);
      return file ? { graph: "technical", key: file.key, type: "file" } : gap(`${t.graph} has no node for this file`);
    }
    const tech = await t.symbols(path);
    if (tech === null) return gap(`${t.graph} has no node for this file`);
    const order: ReadonlySet<string>[] =
      kind === "method"
        ? [new Set(["method", "function"]), new Set(["class", "interface", "enum", "struct"])]
        : [new Set(["class", "interface", "enum", "struct"])];
    for (const types of order) {
      const s = innermost(tech, line, types);
      if (s) return { graph: "technical", key: s.key, type: s.type };
    }
    return { graph: "technical", key: tech.key, type: "file" };
  }

  async resolve(): Promise<Finding[]> {
    const out: Finding[] = [];
    for (const f of this.pending) {
      const source = await this.resolveEnd(f.source);
      const target = await this.resolveEnd(f.target);
      out.push({ ...f, source, target });
      for (const e of [source, target]) if (e.graph === "gap") bump(this.stats.gaps, e.gap.expected);
    }
    for (const g of this.loneGaps) bump(this.stats.gaps, g.expected);
    for (const s of this.starts) if (s.gap) bump(this.stats.gaps, "start_point");
    return out;
  }
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });
const WINDOWS = new TextDecoder("windows-1252");
/** UTF-8, else the Windows encoding of older sources: a label keeps its accents either way. */
function decode(b: Buffer): string {
  try {
    return UTF8.decode(b);
  } catch {
    return WINDOWS.decode(b);
  }
}

export async function scanCodebase(input: ScanInput): Promise<ScanResult> {
  statSync(input.codebase);
  const files = walk(input.codebase, input.exclude);
  const texts = new Map<string, string>();
  const read = (p: string) => {
    let t = texts.get(p);
    if (t === undefined) {
      t = decode(readFileSync(join(input.codebase, p)));
      texts.set(p, t);
    }
    return t;
  };
  const s = new Scanner(input, read);
  s.stats.files.walked = files.length;
  s.scan(files);
  const findings = await s.resolve();
  const hashes = [...texts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, t]) => `${p}:${sha256(t)}`);
  return {
    starts: s.starts,
    channels: [...s.channels.values()],
    findings,
    loneGaps: s.loneGaps,
    neverStarted: s.neverStarted,
    stats: s.stats,
    snapshot: sha256(hashes.join("\n")),
  };
}
