// Offline checks of a process delta, run before validate_delta. validate_delta checks every item against the
// ontology; these checks look at the process as a whole, the way the completeness constraints of
// catalog/process/1.0.0.yaml will after the submission is applied, so an agent sees a broken flow before submitting.
// The header must target a process graph (errors); the rest are warnings, since a pure delta may rely on elements
// already in the graph.

import type { Delta } from "@kanopai/producer-functional";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";

export interface DeltaCheck {
  errors: string[];
  warnings: string[];
}

const FLOW_NODES = new Set(["task", "event", "gateway"]);
const IN_PROCESS = new Set(["lane", "task", "event", "gateway", "data_object"]);

const line = (i: number) => `line ${i + 2}`;
const keyOf = (r: UpsertLinkItem["source"]): string | null => ("key" in r && r.graph === undefined ? r.key : null);

const PERIMETER_HINT =
  'perimeter: {"covers": "<what the run read>", "excludes": ["<what it left out>"], "depth": "<how deep>", "coverage": "complete" | "partial"}';

// A hint only: a few English function words that a French title never needs. It misses short English titles and
// can flag a French title quoting English; a warning, never an error. The language is fixed at discovery
// (producers/process/DISCOVERY.md), not by this check.
const ENGLISH_WORDS = new Set(["the", "of", "and", "for", "from", "with", "to", "is", "by", "on", "an"]);
const looksEnglish = (title: string) =>
  title
    .toLowerCase()
    .split(/[^a-z']+/)
    .some((w) => ENGLISH_WORDS.has(w));

export interface CheckOptions {
  /** Client language (CLIENT_LANGUAGE, default "fr"). The title hint runs when it is not "en". */
  language?: string;
}

function checkPerimeter(d: Delta): string[] {
  const p = d.header.perimeter;
  // Neither scope nor perimeter: a delta that adds to a graph that exists (the journey writer's second journey), whose
  // scope and perimeter the hub keeps.
  if (p === undefined && d.header.scope === undefined) return [];
  if (p === undefined || p === null || typeof p !== "object" || Array.isArray(p))
    return [`header: perimeter is required (${PERIMETER_HINT})`];
  const errors: string[] = [];
  if (typeof p.covers !== "string" || p.covers.trim() === "")
    errors.push(`header: perimeter.covers is empty (${PERIMETER_HINT})`);
  if (!Array.isArray(p.excludes) || p.excludes.some((e) => typeof e !== "string"))
    errors.push(`header: perimeter.excludes must be a list, empty when nothing is left out (${PERIMETER_HINT})`);
  if (typeof p.depth !== "string" || p.depth.trim() === "")
    errors.push(`header: perimeter.depth is empty (${PERIMETER_HINT})`);
  if (p.coverage !== "complete" && p.coverage !== "partial")
    errors.push(`header: perimeter.coverage must be "complete" or "partial" (${PERIMETER_HINT})`);
  return errors;
}

export function checkProcessDelta(d: Delta, options: CheckOptions = {}): DeltaCheck {
  const language = (options.language ?? "fr").toLowerCase();
  const errors: string[] = checkPerimeter(d);
  const warnings: string[] = [];
  if (!/^process\/[^/]+$/.test(d.header.graph))
    errors.push(`header: graph ${d.header.graph} is not a process graph (process/<application>)`);
  if (!d.header.ontology.startsWith("process@"))
    errors.push(`header: ontology ${d.header.ontology} is not a version of the process ontology (process@1.0.0)`);
  const nodes = new Map<string, { item: UpsertNodeItem; index: number }>();
  const links: { item: UpsertLinkItem; index: number }[] = [];
  d.items.forEach((item: DeltaItem, index) => {
    if (item.op === "upsert_node") nodes.set(item.key, { item, index });
    else if (item.op === "upsert_link") links.push({ item, index });
  });
  const incoming = (key: string, types: string[]) =>
    links.some((l) => types.includes(l.item.type) && keyOf(l.item.target) === key);
  const outgoing = (key: string, types: string[]) =>
    links.some((l) => types.includes(l.item.type) && keyOf(l.item.source) === key);
  for (const [key, { item, index }] of nodes) {
    const title = item.attributes?.title;
    if (language !== "en" && typeof title === "string" && looksEnglish(title))
      warnings.push(
        `${line(index)} ${key}: title ${JSON.stringify(title)} looks English on a ${language} run (hint only; labels are in the client language)`,
      );
    if (item.type === "process") {
      const id = key.replace(/^process:/, "");
      if (item.attributes?.process !== id)
        warnings.push(
          `${line(index)} ${key}: attribute process is ${JSON.stringify(item.attributes?.process)}, the key says ${id}`,
        );
      if (!outgoing(key, ["starts_with"])) warnings.push(`${line(index)} ${key}: no start event (starts_with)`);
      if (!incoming(key, ["ends"])) warnings.push(`${line(index)} ${key}: no end event (ends)`);
      continue;
    }
    if (!IN_PROCESS.has(item.type)) continue;
    const id = key.slice(key.indexOf(":") + 1, key.indexOf("/"));
    if (item.attributes?.process !== id)
      warnings.push(
        `${line(index)} ${key}: attribute process is ${JSON.stringify(item.attributes?.process)}, the key says ${id}`,
      );
    else if (!nodes.has(`process:${id}`)) warnings.push(`${line(index)} ${key}: process:${id} is not in this delta`);
    if (FLOW_NODES.has(item.type) && !incoming(key, ["lane_member"]))
      warnings.push(`${line(index)} ${key}: in no lane (lane_member)`);
    // process@1.1.0 adds the screens and the transactions of a web application as sources of a step; 1.2.0 lets the
    // code and the transactions realise a gateway or an event too, which is optional and so not checked.
    if (item.type === "task" && !incoming(key, ["realizes", "implemented_by", "ui_realizes", "engine_realizes"]))
      warnings.push(`${line(index)} ${key}: not sourced (no realizes or implemented_by, not even a declared gap)`);
    if ((item.type === "task" || item.type === "gateway") && !incoming(key, ["sequence_flow"]))
      warnings.push(`${line(index)} ${key}: no incoming sequence flow`);
    if ((item.type === "task" || item.type === "gateway") && !outgoing(key, ["sequence_flow"]))
      warnings.push(`${line(index)} ${key}: no outgoing sequence flow`);
  }
  for (const { item, index } of links) {
    if (item.type !== "sequence_flow") continue;
    for (const end of [item.source, item.target]) {
      const k = keyOf(end);
      if (k !== null && !nodes.has(k)) warnings.push(`${line(index)} sequence_flow: ${k} is not in this delta`);
    }
  }
  return { errors, warnings };
}
