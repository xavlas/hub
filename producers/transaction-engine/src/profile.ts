// What the reader takes for a transaction, a step, a check and an action. The defaults name them by the list that
// holds a bean and by the prefix or suffix of its class, which fits many engines configured in Spring XML; a client's
// engine that names things its own way is described by a JSON profile written on site (TX_PROFILE), never committed.
// Version 2 adds class prefixes, a wrapper indirection (a list of beans whose property holds the real step, with a key,
// dependencies and flags of their own, or none: an item without the wrapper's property is a direct step), transition
// lists, the script marker of a step and the registry of planned actions.
import { readFileSync } from "node:fs";

export type Kind = "transaction" | "step" | "check" | "action";
export const KINDS: readonly Kind[] = ["transaction", "step", "check", "action"];

export interface KindRule {
  /** Fully qualified class names of this kind. */
  classes: string[];
  /** Simple class name prefixes of this kind. */
  class_prefixes: string[];
  /** Simple class name suffixes of this kind. */
  class_suffixes: string[];
  /** Names of the list properties whose items are of this kind. */
  lists: string[];
}

/** A list whose items are wrappers: each holds the real step in a property, with its key, dependencies and flags. */
export interface WrapperRule {
  /** The list property of the transaction that holds the wrappers. */
  list: string;
  /** The property of a wrapper that holds the real step (an inner bean or a reference). */
  property: string;
  /** The property of a wrapper that holds its key: it becomes the key of the step (among the steps of the transaction). */
  key_property: string;
  /** The property of a wrapper that lists the keys of the steps it depends on, or null: order is then the list order. */
  dependencies_property: string | null;
  /** Properties of a wrapper that become attributes of the step (snake_case, true and false as booleans). */
  flag_properties: string[];
}

/** A registry XML (a map of code to class) read into planned actions: actions run by batch jobs after a transaction. */
export interface PlannedActionsRule {
  /** Path of the registry file, relative to the codebase. */
  file: string;
  /** The property of a bean that holds the map; null: the first util:map or map found in the file. */
  map_property: string | null;
  /** Simple class name prefixes an entry's class must have to be kept; empty: every entry is kept. */
  class_prefixes: string[];
}

/** What marks a step as running a script: its class, or one of its properties, or those of its checks and actions. */
export interface ScriptRule {
  classes: string[];
  class_prefixes: string[];
  class_suffixes: string[];
  properties: string[];
}

export interface Profile {
  transaction: KindRule;
  step: KindRule;
  check: KindRule;
  action: KindRule;
  code_property: string;
  name_properties: string[];
  message_property: string;
  operation_property: string;
  transition_properties: string[];
  /** Properties of a wrapper or a step that list the keys of the steps that precede it (next_step from each of them). */
  transition_lists: string[];
  wrapper: WrapperRule | null;
  planned_actions: PlannedActionsRule | null;
  script: ScriptRule;
  engine_calls: string[];
}

export const DEFAULT_PROFILE: Profile = {
  transaction: { classes: [], class_prefixes: [], class_suffixes: ["Transaction"], lists: [] },
  step: { classes: [], class_prefixes: [], class_suffixes: ["Step"], lists: ["steps"] },
  check: {
    classes: [],
    class_prefixes: [],
    class_suffixes: ["Check", "Validator", "Control", "Rule"],
    lists: ["checks", "validators", "controls", "rules"],
  },
  action: { classes: [], class_prefixes: [], class_suffixes: ["Action", "Command"], lists: ["actions", "commands"] },
  code_property: "code",
  name_properties: ["name", "label", "description", "title"],
  message_property: "message",
  operation_property: "operation",
  transition_properties: ["next", "onSuccess", "onFailure", "onError"],
  transition_lists: [],
  wrapper: null,
  planned_actions: null,
  script: {
    classes: [],
    class_prefixes: ["Groovy", "Script"],
    class_suffixes: ["Script"],
    properties: ["script", "scriptFile", "scriptPath"],
  },
  engine_calls: ["execute", "run", "start", "getBean", "process"],
};

export class ProfileError extends Error {
  override name = "ProfileError";
}

const strings = (v: unknown, where: string): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string"))
    throw new ProfileError(`${where} must be a list of strings`);
  return v as string[];
};

function wrapperRule(v: unknown): WrapperRule {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new ProfileError("wrapper must be an object");
  const o = v as Record<string, unknown>;
  const text = (f: string, fallback: string | null): string | null => {
    const x = o[f];
    if (x === undefined) return fallback;
    if (typeof x !== "string" || x === "") throw new ProfileError(`wrapper.${f} must be a non-empty string`);
    return x;
  };
  for (const f of Object.keys(o))
    if (!["list", "property", "key_property", "dependencies_property", "flag_properties"].includes(f))
      throw new ProfileError(`unknown field wrapper.${f}`);
  const list = text("list", null);
  const property = text("property", null);
  if (list === null || property === null) throw new ProfileError("wrapper needs a list and a property");
  return {
    list,
    property,
    key_property: text("key_property", "key") as string,
    dependencies_property: text("dependencies_property", null),
    flag_properties: o.flag_properties === undefined ? [] : strings(o.flag_properties, "wrapper.flag_properties"),
  };
}

function plannedActionsRule(v: unknown): PlannedActionsRule {
  if (v === null || typeof v !== "object" || Array.isArray(v))
    throw new ProfileError("planned_actions must be an object");
  const o = v as Record<string, unknown>;
  for (const f of Object.keys(o))
    if (!["file", "map_property", "class_prefixes"].includes(f))
      throw new ProfileError(`unknown field planned_actions.${f}`);
  const text = (f: string): string | null => {
    const x = o[f];
    if (x === undefined) return null;
    if (typeof x !== "string" || x === "") throw new ProfileError(`planned_actions.${f} must be a non-empty string`);
    return x;
  };
  const file = text("file");
  if (file === null) throw new ProfileError("planned_actions needs a file");
  return {
    file,
    map_property: text("map_property"),
    class_prefixes: o.class_prefixes === undefined ? [] : strings(o.class_prefixes, "planned_actions.class_prefixes"),
  };
}

/** The defaults, overridden field by field by a JSON profile. */
export function mergeProfile(override: unknown): Profile {
  if (override === null || typeof override !== "object" || Array.isArray(override))
    throw new ProfileError("a profile is a JSON object");
  const o = override as Record<string, unknown>;
  const p: Profile = structuredClone(DEFAULT_PROFILE);
  for (const [k, v] of Object.entries(o)) {
    if ((KINDS as readonly string[]).includes(k)) {
      if (v === null || typeof v !== "object") throw new ProfileError(`${k} must be an object`);
      for (const [f, list] of Object.entries(v as Record<string, unknown>)) {
        if (f !== "classes" && f !== "class_prefixes" && f !== "class_suffixes" && f !== "lists")
          throw new ProfileError(`unknown field ${k}.${f}`);
        p[k as Kind][f] = strings(list, `${k}.${f}`);
      }
    } else if (
      k === "name_properties" ||
      k === "transition_properties" ||
      k === "transition_lists" ||
      k === "engine_calls"
    ) {
      p[k] = strings(v, k);
    } else if (k === "wrapper") {
      p.wrapper = v === null ? null : wrapperRule(v);
    } else if (k === "planned_actions") {
      p.planned_actions = v === null ? null : plannedActionsRule(v);
    } else if (k === "script") {
      if (v === null || typeof v !== "object" || Array.isArray(v)) throw new ProfileError("script must be an object");
      for (const [f, list] of Object.entries(v as Record<string, unknown>)) {
        if (f !== "classes" && f !== "class_prefixes" && f !== "class_suffixes" && f !== "properties")
          throw new ProfileError(`unknown field script.${f}`);
        p.script[f] = strings(list, `script.${f}`);
      }
    } else if (k === "code_property" || k === "message_property" || k === "operation_property") {
      if (typeof v !== "string") throw new ProfileError(`${k} must be a string`);
      p[k] = v;
    } else throw new ProfileError(`unknown field ${k}`);
  }
  return p;
}

export function loadProfile(path: string | null): Profile {
  if (path === null) return DEFAULT_PROFILE;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new ProfileError(`cannot read the profile ${path}: ${(e as Error).message}`);
  }
  return mergeProfile(parsed);
}

const simple = (fqn: string) => fqn.slice(fqn.lastIndexOf(".") + 1);

/** The kind a class says, or null. */
export function kindOfClass(p: Profile, fqn: string | null): Kind | null {
  if (fqn === null) return null;
  for (const k of KINDS) {
    const r = p[k];
    if (matchesClass(r, fqn)) return k;
  }
  return null;
}

/** Whether a class is named by the fully qualified names, prefixes or suffixes of a rule. */
export function matchesClass(
  r: { classes: string[]; class_prefixes: string[]; class_suffixes: string[] },
  fqn: string,
): boolean {
  const name = simple(fqn);
  return (
    r.classes.includes(fqn) ||
    r.class_prefixes.some((s) => name.startsWith(s)) ||
    r.class_suffixes.some((s) => name.endsWith(s))
  );
}

/** The kind of the items of a list property, or null. */
export function kindOfList(p: Profile, property: string): Kind | null {
  for (const k of KINDS) if (p[k].lists.includes(property)) return k;
  return null;
}
