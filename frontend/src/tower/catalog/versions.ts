// What a version of an ontology brings (decision 14 of docs/VIEWS-BRIEF.md): computed only, from the difference with
// the version before it, in the screen's French. Reads the expanded document get_ontology returns (format json); no
// note is written or reviewed at a release. Pure: the page loads the documents, this file compares them.

/** A type the catalog never draws nor counts: the anchors' own placeholder, not a thing of the code or the business. */
export const HIDDEN_TYPE = "unresolved_anchor";

export interface AttributeDef {
  name: string;
  type: string;
  required: boolean;
  /** The values of an enum; null for any other type. */
  values: string[] | null;
}

export interface TypeDef {
  name: string;
  key: string | null;
  attributes: AttributeDef[];
}

export interface LinkDef {
  name: string;
  class: string;
  /** As declared: an own type, "@group", "<ontology>/<type>", "<ontology>/@group", "<ontology>/*" or "*". */
  sources: string[];
  targets: string[];
  attributes: AttributeDef[];
  /** The "source->target" pairs the ontology calls typical (refs as above); empty when it names none. */
  typical: string[];
}

export interface OntologySchema {
  name: string;
  version: string;
  status: string;
  description: string;
  types: TypeDef[];
  links: LinkDef[];
  groups: Record<string, string[]>;
}

const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

function attributesOf(v: unknown): AttributeDef[] {
  return Object.entries(rec(v) ?? {}).map(([name, a]) => {
    const r = rec(a);
    const type = text(r?.type);
    return {
      name,
      type,
      required: r?.required === true,
      values: type === "enum" ? strings(r?.values) : null,
    };
  });
}

/** The parts of an ontology document the catalog shows; `status` is the one get_ontology answers beside it. */
export function readSchema(document: unknown, status?: string): OntologySchema {
  const d = rec(document) ?? {};
  const types = Object.entries(rec(d.node_types) ?? {})
    .filter(([name]) => name !== HIDDEN_TYPE)
    .map(([name, t]) => {
      const nk = rec(rec(t)?.natural_key);
      return {
        name,
        key: typeof nk?.template === "string" ? nk.template : null,
        attributes: attributesOf(rec(t)?.attributes),
      };
    });
  const links = Object.entries(rec(d.link_types) ?? {}).map(([name, l]) => {
    const r = rec(l) ?? {};
    return {
      name,
      class: text(r.class),
      sources: strings(r.source).filter((s) => s !== HIDDEN_TYPE),
      targets: strings(r.target).filter((s) => s !== HIDDEN_TYPE),
      attributes: attributesOf(r.attributes),
      typical: strings(r.typical),
    };
  });
  const groups: Record<string, string[]> = {};
  for (const [g, members] of Object.entries(rec(d.type_groups) ?? {})) groups[g] = strings(members);
  return {
    name: text(d.ontology),
    version: text(d.version),
    status: status ?? text(d.status),
    description: text(d.description).replace(/\s+/g, " ").trim(),
    types,
    links,
    groups,
  };
}

// --- versions -------------------------------------------------------------------------------------------------------

function parts(v: string): number[] {
  return v.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : Number.NaN));
}

/** Numeric order of "1.10.0" after "1.9.0"; a part that is not a number sorts after the numbers, by its text. */
export function compareVersions(a: string, b: string): number {
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) {
      if (Number.isNaN(x) && Number.isNaN(y)) continue;
      return Number.isNaN(x) ? 1 : -1;
    }
    if (x !== y) return x - y;
  }
  return a.localeCompare(b);
}

/** Oldest first, each version once. */
export function sortVersions(versions: readonly string[]): string[] {
  return [...new Set(versions)].sort(compareVersions);
}

/**
 * How many versions of the catalog came after the one a graph follows: 0 when it follows the latest, null when the
 * catalog does not hold its version (a graph written with a version since withdrawn).
 */
export function lagOf(graphVersion: string, versions: readonly string[]): number | null {
  const sorted = sortVersions(versions);
  const i = sorted.indexOf(graphVersion);
  return i < 0 ? null : sorted.length - 1 - i;
}

// --- the difference -------------------------------------------------------------------------------------------------

export interface Delta {
  added: string[];
  removed: string[];
}

export interface VersionDiff {
  /** No version before: everything is new, nothing is marked. */
  first: boolean;
  types: Delta;
  links: Delta;
  /** Attributes added or removed, by owner (a type or a link that exists in both versions). */
  attributes: Record<string, Delta>;
  /** Ends a link may start from or end on, added or removed, by link (in both versions). */
  sources: Record<string, Delta>;
  targets: Record<string, Delta>;
  /** Enum values, by "owner.attribute" (an attribute in both versions). */
  values: Record<string, Delta>;
  /** Attributes that became required, or optional, by "owner.attribute". */
  required: Record<string, boolean>;
  /** Types whose natural key changed. */
  keys: string[];
}

function delta(before: readonly string[], after: readonly string[]): Delta {
  const b = new Set(before);
  const a = new Set(after);
  return { added: after.filter((x) => !b.has(x)), removed: before.filter((x) => !a.has(x)) };
}

const changed = (d: Delta) => d.added.length > 0 || d.removed.length > 0;

function compareAttributes(
  owner: string,
  before: readonly AttributeDef[],
  after: readonly AttributeDef[],
  diff: VersionDiff,
) {
  const d = delta(
    before.map((a) => a.name),
    after.map((a) => a.name),
  );
  if (changed(d)) diff.attributes[owner] = d;
  const old = new Map(before.map((a) => [a.name, a]));
  for (const a of after) {
    const o = old.get(a.name);
    if (o === undefined) continue;
    const v = delta(o.values ?? [], a.values ?? []);
    if (changed(v)) diff.values[`${owner}.${a.name}`] = v;
    if (o.required !== a.required) diff.required[`${owner}.${a.name}`] = a.required;
  }
}

/** What `after` changes in `before`; `before` null for the first version. */
export function versionDiff(before: OntologySchema | null, after: OntologySchema): VersionDiff {
  const diff: VersionDiff = {
    first: before === null,
    types: { added: [], removed: [] },
    links: { added: [], removed: [] },
    attributes: {},
    sources: {},
    targets: {},
    values: {},
    required: {},
    keys: [],
  };
  if (before === null) return diff;
  diff.types = delta(
    before.types.map((t) => t.name),
    after.types.map((t) => t.name),
  );
  diff.links = delta(
    before.links.map((l) => l.name),
    after.links.map((l) => l.name),
  );
  const oldTypes = new Map(before.types.map((t) => [t.name, t]));
  for (const t of after.types) {
    const o = oldTypes.get(t.name);
    if (o === undefined) continue;
    compareAttributes(t.name, o.attributes, t.attributes, diff);
    if (o.key !== t.key) diff.keys.push(t.name);
  }
  const oldLinks = new Map(before.links.map((l) => [l.name, l]));
  for (const l of after.links) {
    const o = oldLinks.get(l.name);
    if (o === undefined) continue;
    compareAttributes(l.name, o.attributes, l.attributes, diff);
    const s = delta(o.sources, l.sources);
    if (changed(s)) diff.sources[l.name] = s;
    const t = delta(o.targets, l.targets);
    if (changed(t)) diff.targets[l.name] = t;
  }
  return diff;
}

/** The changes that are neither a type, a link nor an attribute added or removed. */
export function modifications(diff: VersionDiff): number {
  return (
    Object.keys(diff.values).length +
    Object.keys(diff.required).length +
    Object.keys(diff.sources).length +
    Object.keys(diff.targets).length +
    diff.keys.length
  );
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n > 1 ? many : one}`;
}

/** Attributes added and removed over every owner. */
export function attributeCounts(diff: VersionDiff): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const d of Object.values(diff.attributes)) {
    added += d.added.length;
    removed += d.removed.length;
  }
  return { added, removed };
}

/** « + 1 type, + 2 liens, + 4 attributs, 2 modifications »; « première version »; « aucun changement du schéma ». */
export function diffSentence(diff: VersionDiff): string {
  if (diff.first) return "première version";
  const words: string[] = [];
  const signed = (d: Delta, one: string) => {
    if (d.added.length > 0) words.push(`+ ${plural(d.added.length, one)}`);
    if (d.removed.length > 0) words.push(`− ${plural(d.removed.length, one)}`);
  };
  signed(diff.types, "type");
  signed(diff.links, "lien");
  const a = attributeCounts(diff);
  if (a.added > 0) words.push(`+ ${plural(a.added, "attribut")}`);
  if (a.removed > 0) words.push(`− ${plural(a.removed, "attribut")}`);
  const m = modifications(diff);
  if (m > 0) words.push(plural(m, "modification"));
  return words.length === 0 ? "aucun changement du schéma" : words.join(", ");
}

/** « a », « a et b », « a, b et c ». */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

/**
 * The difference in one French sentence, its two first clauses then « et n autres changements »: « Ajoute le type
 * descriptor et les liens descriptor_binding et descriptor_declares. »
 */
export function diffDetail(diff: VersionDiff, schema: OntologySchema): string {
  if (diff.first) {
    return `Première version : ${plural(schema.types.length, "type")}, ${plural(schema.links.length, "lien")}.`;
  }
  const clauses: string[] = [];
  const named = (items: readonly string[], one: string, many: string, masc = true) =>
    items.length === 0
      ? null
      : `${items.length === 1 ? (masc ? "le" : "la") : "les"} ${items.length === 1 ? one : many} ${listWords(items)}`;
  const addT = named(diff.types.added, "type", "types");
  const addL = named(diff.links.added, "lien", "liens");
  if (addT !== null || addL !== null) clauses.push(`ajoute ${[addT, addL].filter((x) => x !== null).join(" et ")}`);
  const remT = named(diff.types.removed, "type", "types");
  const remL = named(diff.links.removed, "lien", "liens");
  if (remT !== null || remL !== null) clauses.push(`retire ${[remT, remL].filter((x) => x !== null).join(" et ")}`);
  // Attributes added to many owners at once (application and library on eight types and links) read as one clause.
  const byAdded = new Map<string, string[]>();
  for (const [owner, d] of Object.entries(diff.attributes)) {
    if (d.added.length === 0) continue;
    const k = [...d.added].sort().join(",");
    byAdded.set(k, [...(byAdded.get(k) ?? []), owner]);
  }
  const linkNames = new Set(schema.links.map((l) => l.name));
  for (const [k, owners] of byAdded) {
    const names = listWords(k.split(","));
    if (owners.length > 2) {
      clauses.push(`${names} ${k.includes(",") ? "sont ajoutés" : "est ajouté"} à ${owners.length} types et liens`);
    } else {
      for (const o of owners) clauses.push(`${linkNames.has(o) ? "le lien" : "le type"} ${o} gagne ${names}`);
    }
  }
  for (const [owner, d] of Object.entries(diff.attributes)) {
    if (d.removed.length > 0) clauses.push(`${owner} perd ${listWords(d.removed)}`);
  }
  for (const [at, d] of Object.entries(diff.values)) {
    if (d.added.length > 0) clauses.push(`l'attribut ${at} accepte ${listWords(d.added)}`);
    if (d.removed.length > 0) clauses.push(`l'attribut ${at} n'accepte plus ${listWords(d.removed)}`);
  }
  for (const [at, req] of Object.entries(diff.required)) {
    clauses.push(`l'attribut ${at} devient ${req ? "requis" : "facultatif"}`);
  }
  for (const [l, d] of Object.entries(diff.sources)) {
    if (d.added.length > 0) clauses.push(`le lien ${l} peut partir de ${listWords(d.added)}`);
    if (d.removed.length > 0) clauses.push(`le lien ${l} ne part plus de ${listWords(d.removed)}`);
  }
  for (const [l, d] of Object.entries(diff.targets)) {
    if (d.added.length > 0) clauses.push(`le lien ${l} peut viser ${listWords(d.added)}`);
    if (d.removed.length > 0) clauses.push(`le lien ${l} ne vise plus ${listWords(d.removed)}`);
  }
  for (const t of diff.keys) clauses.push(`la clé du type ${t} change`);
  if (clauses.length === 0) return "Les types, les liens et leurs attributs sont ceux de la version précédente.";
  const shown = clauses.slice(0, 2);
  const rest = clauses.length - shown.length;
  const body =
    rest > 0
      ? `${shown.join(" ; ")} ; et ${plural(rest, "autre changement", "autres changements")}`
      : shown.join(" ; ");
  return `${body.charAt(0).toUpperCase()}${body.slice(1)}.`;
}

// --- the description -------------------------------------------------------------------------------------------------

/** Sentences of a description: a full stop followed by a capital or an opening parenthesis starts a new one. */
export function sentencesOf(description: string): string[] {
  const t = description.replace(/\s+/g, " ").trim();
  return t === "" ? [] : t.split(/(?<=\.)\s+(?=[A-Z(])/);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * What the description of `after` says that the one of `before` does not, at most two sentences: those that name the
 * version (« Since 1.4.0 … », or « … and, since 1.1.0, the components … »), whole from their capital to their full
 * stop; when the version is never named, the new sentences themselves.
 */
export function newSentences(before: string | null, after: string, version: string): string[] {
  if (before === null) return [];
  const old = new Set(sentencesOf(before));
  const fresh = sentencesOf(after).filter((s) => !old.has(s));
  const named = fresh.filter((s) => new RegExp(`\\b[Ss]ince ${escapeRe(version)}\\b`).test(s));
  return (named.length > 0 ? named : fresh).slice(0, 2);
}

// --- the marks on the schema -----------------------------------------------------------------------------------------

export interface Marks {
  newTypes: Set<string>;
  newLinks: Set<string>;
  /** Attributes added, by owner (type or link). */
  added: Map<string, string[]>;
  /** Owners changed otherwise: an attribute removed, an enum value, required or not, an end, the natural key. */
  modified: Set<string>;
}

/** What the schema marks; nothing for a first version or when the comparison is off. */
export function marksOf(diff: VersionDiff | null): Marks {
  const m: Marks = { newTypes: new Set(), newLinks: new Set(), added: new Map(), modified: new Set() };
  if (diff === null || diff.first) return m;
  for (const t of diff.types.added) m.newTypes.add(t);
  for (const l of diff.links.added) m.newLinks.add(l);
  for (const [o, d] of Object.entries(diff.attributes)) {
    if (d.added.length > 0) m.added.set(o, d.added);
    if (d.removed.length > 0) m.modified.add(o);
  }
  const owner = (at: string) => at.slice(0, at.indexOf("."));
  for (const at of [...Object.keys(diff.values), ...Object.keys(diff.required)]) m.modified.add(owner(at));
  for (const l of [...Object.keys(diff.sources), ...Object.keys(diff.targets)]) m.modified.add(l);
  for (const t of diff.keys) m.modified.add(t);
  return m;
}

/** What the version removed, for the struck-through line under the schema: types, links, then « owner.attribute ». */
export function removedOf(diff: VersionDiff): string[] {
  if (diff.first) return [];
  const attrs = Object.entries(diff.attributes).flatMap(([o, d]) => d.removed.map((a) => `${o}.${a}`));
  return [...diff.types.removed, ...diff.links.removed, ...attrs];
}
