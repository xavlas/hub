// The string constants of the scanned Java classes (static final String with one literal as value), and the views a
// Spring controller returns through them: `return Views.ORDER_LIST;`, `return ok ? Views.A : "b";`. Only what is
// written in the repository is followed: a constant built by concatenation or a call is not indexed, and a view
// expression that stays unresolved is counted by the caller, never guessed.
import type { JavaFile, JavaMethod, JavaType } from "./java.ts";
import { lineOf } from "./java.ts";
import type { Forward } from "./server-side.ts";

export interface ClassRef {
  fqn: string;
  file: JavaFile;
  type: JavaType;
}

export class ConstantsIndex {
  private readonly constants = new Map<string, Map<string, string>>();
  private readonly classes = new Map<string, ClassRef>();
  private readonly bySimpleName = new Map<string, string[]>();

  constructor(classes: Iterable<ClassRef>) {
    for (const c of classes) {
      this.classes.set(c.fqn, c);
      this.bySimpleName.set(c.type.name, [...(this.bySimpleName.get(c.type.name) ?? []), c.fqn]);
      const own = new Map<string, string>();
      for (const f of c.type.fields) {
        // The fields of an interface are implicitly static and final.
        if (f.stringValue !== null && ((f.isStatic && f.isFinal) || c.type.kind === "interface"))
          own.set(f.name, f.stringValue);
      }
      if (own.size > 0) this.constants.set(c.fqn, own);
    }
  }

  get size(): number {
    let n = 0;
    for (const m of this.constants.values()) n += m.size;
    return n;
  }

  /** The class a name stands for, seen from a file: qualified, imported, of the same package, or the only one. */
  private classOf(name: string, from: JavaFile): string | null {
    if (this.classes.has(name)) return name;
    const simple = name.slice(name.lastIndexOf(".") + 1);
    const candidates = (this.bySimpleName.get(simple) ?? []).filter((f) => f === name || f.endsWith(`.${name}`));
    if (candidates.length <= 1) return candidates[0] ?? null;
    return (
      candidates.find((f) => from.imports.includes(f)) ??
      candidates.find((f) => f === (from.pkg ? `${from.pkg}.${simple}` : simple)) ??
      null
    );
  }

  /** A constant of a class, or of the classes and interfaces it extends or implements (depth 5). */
  private inClass(fqn: string, name: string, depth = 0): string | null {
    const own = this.constants.get(fqn)?.get(name);
    if (own !== undefined) return own;
    const c = this.classes.get(fqn);
    if (!c || depth >= 5) return null;
    for (const parent of [c.type.extendsName, ...c.type.implementsNames]) {
      if (!parent) continue;
      const pf = this.classOf(parent.replace(/<.*$/, ""), c.file);
      const v = pf === null ? null : this.inClass(pf, name, depth + 1);
      if (v !== null) return v;
    }
    return null;
  }

  /** `Views.ORDER_LIST`, `com.app.Views.ORDER_LIST` or a bare `ORDER_LIST` (own, inherited, statically imported). */
  resolve(ref: string, from: ClassRef): string | null {
    const dot = ref.lastIndexOf(".");
    if (dot < 0) return this.inClass(from.fqn, ref);
    const owner = this.classOf(ref.slice(0, dot), from.file);
    return owner === null ? null : this.inClass(owner, ref.slice(dot + 1));
  }
}

const RETURN = /\breturn\s+([^;]+);/g;
const LITERAL = /^"((?:[^"\\]|\\.)*)"$/;
const NAME = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;

/** The two branches of a conditional expression, or the expression alone. Strings are not split. */
function branchesOf(expr: string): string[] {
  const q = expr.search(/\?(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (q < 0) return [expr.trim()];
  const rest = expr.slice(q + 1);
  const c = rest.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (c < 0) return [expr.trim()];
  return [...branchesOf(rest.slice(0, c)), ...branchesOf(rest.slice(c + 1))];
}

export interface ControllerViews {
  views: Forward[];
  /** Return expressions that are neither a view name nor a constant of the repository (counted by the caller). */
  unresolved: number;
}

/**
 * The views a controller method returns that `springRoutes` does not read: constants of another class
 * (`Views.ORDER_LIST`) and the branches of a conditional expression. A bare literal and a bare constant of the
 * class itself are left to it.
 */
export function constantViews(index: ConstantsIndex, owner: ClassRef, method: JavaMethod): ControllerViews {
  const views: Forward[] = [];
  let unresolved = 0;
  if (method.returnType !== "String") return { views, unresolved };
  for (const r of method.body.matchAll(RETURN)) {
    const expr = (r[1] as string).trim();
    if (LITERAL.test(expr)) continue;
    if (/^[A-Z_][A-Z0-9_]*$/.test(expr) && owner.type.fields.some((f) => f.name === expr && f.stringValue !== null))
      continue;
    const line = lineOf(owner.file.lineStarts, method.bodyOffset + (r.index ?? 0));
    for (const branch of branchesOf(expr)) {
      const lit = LITERAL.exec(branch);
      let value: string | null = null;
      if (lit) value = lit[1] as string;
      else if (NAME.test(branch)) value = index.resolve(branch, owner);
      else if (/^(?:null|true|false)$/.test(branch)) continue;
      if (value === null) {
        // `return "redirect:" + x` and a name that is no constant (a local variable) are not views of the repository.
        if (!/^"(?:redirect|forward):/.test(branch)) unresolved++;
        continue;
      }
      if (/^(redirect|forward):/.test(value)) continue;
      views.push({ written: value, mechanism: "view_name", line });
    }
  }
  return { views, unresolved };
}
