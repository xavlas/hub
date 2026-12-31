// Which of two statements runs first, when the scripts say so (docs/READER-REPLAY-BRIEF.md). "unknown" is a normal
// answer: a path order would always give one, and a wrong one would remove an object that is in the base.

export interface Site {
  file: string;
  line: number;
  /** The object the statement creates: a file named after it is its definition file, whatever number the name holds. */
  object?: string;
}

export type Precedence = "before" | "after" | "unknown";

interface Version {
  /** v: "V10_2"; n: "10.2"; y: "2025-10". Two scales do not compare. */
  scale: "v" | "n" | "y";
  parts: number[];
}

const LEADING = /^v(?:er(?:sion)?)?[ _.-]?(\d+(?:[._-]\d+)*)/i;
/** Inside a name: two parts at least (patch_V10_2, MigrateV10_2); a lone "_V2" is the revision of the document. */
const INNER = /(?:(?<![A-Za-z0-9])[vV]|(?<=[a-z])V)(\d+(?:[._-]\d+)+)/g;
const UPGRADE = /(?:^|[_ .-])to[_ .-]*v?(\d+(?:[._-]\d+)*)/i;
const PLAIN = /^(?:release|rel|patch|lot|r)?[ _.-]?(\d+(?:[._-]\d+)+)/i;

function numbers(text: string): number[] {
  const parts = text.split(/[._-]/).map(Number);
  while (parts.length > 1 && parts.at(-1) === 0) parts.pop();
  return parts;
}

/** The version a file or folder name carries; of an upgrade script ("V9_to_V10"), the version it leads to. */
export function versionOf(name: string): Version | null {
  const inner = [...name.matchAll(INNER)];
  const v = LEADING.exec(name)?.[1] ?? inner[0]?.[1];
  if (v !== undefined) return { scale: "v", parts: numbers(UPGRADE.exec(name)?.[1] ?? v) };
  const plain = PLAIN.exec(name)?.[1];
  if (plain === undefined) return null;
  const parts = numbers(plain);
  return { scale: (parts[0] as number) >= 1900 ? "y" : "n", parts };
}

function compareVersions(a: Version, b: Version): number {
  if (a.scale !== b.scale) return 0;
  for (let k = 0; k < Math.max(a.parts.length, b.parts.length); k++) {
    const d = (a.parts[k] ?? 0) - (b.parts[k] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const byNumber = (n: number): Precedence => (n < 0 ? "before" : n > 0 ? "after" : "unknown");

function stemOf(file: string): string {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

export class ScriptOrder {
  /** File -> the files that run it, directly or not -> the lines there that lead to it. */
  private readonly runsOf = new Map<string, Map<string, number[]>>();
  private readonly callers = new Map<string, { file: string; line: number }[]>();
  private readonly root: string;
  private readonly delivery: ReadonlyMap<string, number> | null;

  /** delivery: the rank of each file, when the operator stated the order of the scripts (SCHEMA_PATTERNS). */
  constructor(
    schemaDir: string,
    includes: Iterable<{ from: string; to: string; line: number }>,
    delivery: ReadonlyMap<string, number> | null = null,
  ) {
    this.root = schemaDir === "" || schemaDir === "." ? "" : `${schemaDir}/`;
    this.delivery = delivery;
    for (const i of includes) {
      const list = this.callers.get(i.to) ?? [];
      list.push({ file: i.from, line: i.line });
      this.callers.set(i.to, list);
    }
  }

  compare(a: Site, b: Site): Precedence {
    if (a.file === b.file) return byNumber(a.line - b.line);
    const run = this.byRunner(a, b);
    if (run !== null) return run;
    const va = this.version(a);
    const vb = this.version(b);
    if (va !== null && vb !== null) {
      const d = compareVersions(va, vb);
      if (d !== 0) return byNumber(d);
    }
    const series = this.bySeries(a.file, b.file);
    if (series !== "unknown" || this.delivery === null) return series;
    return byNumber((this.delivery.get(a.file) ?? 0) - (this.delivery.get(b.file) ?? 0));
  }

  /**
   * The file states what the object is, and not what was done to it one day: it is named after the object, or a
   * script without a version, and no folder above it carries one.
   */
  isDefinitionFile(s: Site): boolean {
    return s.object !== undefined && stemOf(s.file).toUpperCase() === s.object && this.folderVersion(s.file) === null;
  }

  /** A script that runs `create` and never comes to `drop`: installing the schema this way leaves the object there. */
  installedWithout(create: Site, drop: Site): boolean {
    if (this.version(create) !== null) return false;
    const after = this.runners(drop.file);
    for (const [runner] of this.runners(create.file)) {
      if (this.callers.has(runner) || runner === drop.file || this.version({ file: runner, line: 0 }) !== null)
        continue;
      if (!after.has(runner)) return true;
    }
    return false;
  }

  private runners(file: string): Map<string, number[]> {
    const known = this.runsOf.get(file);
    if (known !== undefined) return known;
    const out = new Map<string, number[]>();
    const seen = new Set([file]);
    const queue = [file];
    for (let f = queue.shift(); f !== undefined; f = queue.shift())
      for (const c of this.callers.get(f) ?? []) {
        const lines = out.get(c.file) ?? [];
        lines.push(c.line);
        out.set(c.file, lines);
        if (seen.has(c.file)) continue;
        seen.add(c.file);
        queue.push(c.file);
      }
    this.runsOf.set(file, out);
    return out;
  }

  /** null when no file runs both. */
  private byRunner(a: Site, b: Site): Precedence | null {
    const ra = this.runners(a.file);
    const rb = this.runners(b.file);
    const answers = new Set<Precedence>();
    const vote = (x: readonly number[], y: readonly number[]) => {
      if (Math.max(...x) < Math.min(...y)) answers.add("before");
      else if (Math.min(...x) > Math.max(...y)) answers.add("after");
      // The same line runs both through another script, which votes for itself; anything else is interleaved.
      else if (!(x.length === 1 && y.length === 1)) answers.add("unknown");
    };
    for (const [runner, x] of ra) {
      const y = runner === b.file ? [b.line] : rb.get(runner);
      if (y !== undefined) vote(x, y);
    }
    const y = rb.get(a.file);
    if (y !== undefined) vote([a.line], y);
    if (answers.size === 0) return null;
    return answers.size === 1 ? ([...answers][0] as Precedence) : "unknown";
  }

  private folderVersion(file: string): Version | null {
    const path = file.startsWith(this.root) ? file.slice(this.root.length) : file;
    const folders = path.split("/").slice(0, -1);
    for (let k = folders.length - 1; k >= 0; k--) {
      const v = versionOf(folders[k] as string);
      if (v !== null) return v;
    }
    return null;
  }

  private version(s: Site): Version | null {
    const stem = stemOf(s.file);
    const own = s.object !== undefined && stem.toUpperCase() === s.object;
    return (own ? null : versionOf(stem)) ?? this.folderVersion(s.file);
  }

  /** 001_a.sql before 002_b.sql in one folder; patch_7.sql before patch_12.sql in the folder of one version. */
  private bySeries(a: string, b: string): Precedence {
    if (a.slice(0, a.lastIndexOf("/") + 1) !== b.slice(0, b.lastIndexOf("/") + 1)) return "unknown";
    const x = stemOf(a);
    const y = stemOf(b);
    const nx = /^\d+/.exec(x);
    const ny = /^\d+/.exec(y);
    if (nx !== null && ny !== null) return byNumber(Number(nx[0]) - Number(ny[0]));
    if (this.folderVersion(a) === null || x.replace(/\d+/g, "#") !== y.replace(/\d+/g, "#")) return "unknown";
    const dx = x.match(/\d+/g) ?? [];
    const dy = y.match(/\d+/g) ?? [];
    for (let k = 0; k < dx.length; k++) {
      const d = Number(dx[k]) - Number(dy[k]);
      if (d !== 0) return byNumber(d);
    }
    return "unknown";
  }
}
