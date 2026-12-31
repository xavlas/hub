// Calls through a member object, which CodeGraph 1.6 leaves unresolved: a pilot business class C<X> reaches its
// database layer through a member "DB<X> m_oData;" declared in C<X>.h, and every call "m_oData.SelectCle(...)"
// is an unresolved_calls gap named "m_oData.SelectCle". Without this bridge the traversal stops at the business
// class and never reaches the DB<X>.cpp methods that read the columns. The bridge reads the declaration of the member
// in the caller's header (one file next to the caller, never a search) and looks the method up in the technical graph
// by its qualified name "<Type>::<method>": the hop rests on a line of code, cited, and on a node that exists.
import type { ElementView } from "@kanopai/server/contract";
import type { Hub } from "./hub.ts";
import type { Reached } from "./reach.ts";
import type { SourceFiles } from "./search.ts";

/** "m_oData.SelectCle", "m_pDonnees->Lire", "this->m_oData.Fetch". */
const MEMBER_CALL = /^(?:this->)?([A-Za-z_]\w*)(?:\.|->)([A-Za-z_]\w*)$/;

export interface MemberCall {
  member: string;
  method: string;
}

export function memberCall(referenceName: string): MemberCall | null {
  const m = MEMBER_CALL.exec(referenceName);
  return m ? { member: m[1] as string, method: m[2] as string } : null;
}

/** The class of a method key "method:<path>#<Class>::<name>[~n]", or null for a free function. */
export function classOf(key: string): string | null {
  const q = key.slice(key.indexOf("#") + 1).replace(/~\d+$/, "");
  const i = q.lastIndexOf("::");
  return i > 0 ? q.slice(0, i).trim() : null;
}

const NOT_TYPES = new Set(["return", "delete", "new", "else", "case", "goto", "throw", "sizeof", "typedef", "using"]);

/**
 * The type of a variable declared in these lines: a class member ("DBBranch m_oData;", "static DBLOGT2 m_oData;"),
 * a local ("CBatchComputeRateAllocation oBatch(oParent);", "CX* p = new CX;") or a parameter ("CBatch& oBatch,").
 */
export function memberType(
  lines: readonly string[],
  member: string,
  from = 1,
  to = lines.length,
): { type: string; line: number } | null {
  const re = new RegExp(
    `(?:^|[\\s(,;{])(?:static\\s+|mutable\\s+|const\\s+)*([A-Za-z_][\\w:]*)(?:\\s*<[^;>]*>)?\\s*[*&]*\\s*\\b${member}\\b\\s*(?:\\[[^\\]]*\\])?\\s*(?:[;=({),]|$)`,
  );
  for (let i = Math.max(1, from); i <= Math.min(to, lines.length); i++) {
    const m = re.exec(lines[i - 1] as string);
    if (m && !NOT_TYPES.has(m[1] as string)) return { type: m[1] as string, line: i };
  }
  return null;
}

/** The first base class in a class declaration: "class _MSTEXPORT CX : public CBase". */
export function baseClass(lines: readonly string[], cls: string): { base: string; line: number } | null {
  const re = new RegExp(
    `\\b(?:class|struct)\\s+(?:[A-Za-z_]\\w*\\s+)*${cls}\\s*:\\s*(?:public|protected|private)?\\s*(?:virtual\\s+)?([A-Za-z_][\\w:]*)`,
  );
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i] as string);
    if (m) return { base: m[1] as string, line: i + 1 };
  }
  return null;
}

export interface Bridge {
  nodes: ElementView[];
  /**
   * The nodes of the member's declared type that descriptor bindings start from (its class node, else the file node
   * of its header), when the method is not its own: an inherited PlDBClass method says nothing of the object.
   */
  holders?: ElementView[];
  /** "path:line" of the declaration the hop rests on (and of the base class declaration, for an inherited method). */
  citation: string;
  type: string;
}

const BASE_LEVELS = 2;

export class MemberResolver {
  private readonly hub: Hub;
  private readonly sources: SourceFiles;
  private readonly graph: string;
  private readonly methods = new Map<string, Promise<ElementView[]>>();
  private readonly headers = new Map<string, Promise<ElementView | null>>();
  private readonly holders = new Map<string, Promise<ElementView[]>>();
  /** Member calls looked at (one per caller and call), and those bridged to a method of the member's type. */
  attempts = 0;
  bridged = 0;

  constructor(hub: Hub, sources: SourceFiles, technicalGraph: string) {
    this.hub = hub;
    this.sources = sources;
    this.graph = technicalGraph;
  }

  private methodsOf(qualified: string): Promise<ElementView[]> {
    let p = this.methods.get(qualified);
    if (p === undefined) {
      p = this.hub
        .labelled(this.graph, "method", qualified)
        .then((list) => list.filter((n) => n.label === qualified || n.attributes.qualified_name === qualified));
      this.methods.set(qualified, p);
    }
    return p;
  }

  /** The header "<Type>.h" of a class, found as a file node of the technical graph, or null. */
  private headerNode(type: string): Promise<ElementView | null> {
    let p = this.headers.get(type);
    if (p === undefined) {
      p = this.hub
        .labelled(this.graph, "file", `/${type}.h`)
        .then((list) => list.find((f) => f.label.endsWith(`/${type}.h`)) ?? null);
      this.headers.set(type, p);
    }
    return p;
  }

  private async headerOf(type: string): Promise<string | null> {
    return (await this.headerNode(type))?.label ?? null;
  }

  /** The class node of a type declared in its header, else the header's file node (CodeGraph made no class node). */
  private holdersOf(type: string): Promise<ElementView[]> {
    let p = this.holders.get(type);
    if (p === undefined) {
      p = (async () => {
        const header = await this.headerNode(type);
        if (header === null) return [];
        const classes = (await this.hub.labelled(this.graph, "class", type)).filter(
          (c) => c.label === type && c.attributes.file_path === header.label,
        );
        return classes.length > 0 ? classes : [header];
      })();
      this.holders.set(type, p);
    }
    return p;
  }

  /** Methods named `method` of `type` or, when it defines none, of its base classes (read in their headers). */
  private async methodsOfType(type: string, method: string): Promise<{ nodes: ElementView[]; via: string[] }> {
    const via: string[] = [];
    let t = type;
    for (let level = 0; level <= BASE_LEVELS; level++) {
      const nodes = await this.methodsOf(`${t}::${method}`);
      if (nodes.length > 0) return { nodes, via };
      const header = await this.headerOf(t);
      const lines = header === null ? null : this.sources.code(header, true);
      const base = lines === null ? null : baseClass(lines, t);
      if (base === null) break;
      via.push(`${header}:${base.line}`);
      t = base.base.slice(base.base.lastIndexOf(":") + 1);
    }
    return { nodes: [], via };
  }

  /**
   * The methods a call through a variable of `caller` reaches: the variable is a local or a parameter declared in the
   * caller's own lines, else a member declared in the caller's header; the method is the type's, or a base class's.
   */
  async resolve(caller: Reached, referenceName: string): Promise<Bridge | null> {
    const call = memberCall(referenceName);
    if (call === null || caller.file === "") return null;
    this.attempts++;
    const cls = classOf(caller.key);
    const dir = caller.file.slice(0, caller.file.lastIndexOf("/") + 1);
    const stem = caller.file.slice(caller.file.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
    const places: { file: string; from?: number; to?: number }[] = [];
    if (caller.startLine > 0) places.push({ file: caller.file, from: caller.startLine, to: caller.endLine });
    if (cls !== null) {
      const simple = cls.slice(cls.lastIndexOf(":") + 1);
      for (const h of new Set([`${dir}${simple}.h`, `${dir}${stem}.h`])) places.push({ file: h });
    }
    for (const place of places) {
      const lines = this.sources.code(place.file, true);
      if (lines === null) continue;
      const decl = memberType(lines, call.member, place.from, place.to);
      if (decl === null) continue;
      const type = decl.type.slice(decl.type.lastIndexOf(":") + 1);
      const found = await this.methodsOfType(type, call.method);
      const own = found.nodes.length > 0 && found.via.length === 0;
      const holders = own ? [] : await this.holdersOf(type);
      if (found.nodes.length === 0 && holders.length === 0) return null;
      if (found.nodes.length > 0) this.bridged++;
      return {
        nodes: found.nodes,
        ...(holders.length > 0 ? { holders } : {}),
        citation: [`${place.file}:${decl.line}`, ...found.via].join(", "),
        type,
      };
    }
    return null;
  }
}
