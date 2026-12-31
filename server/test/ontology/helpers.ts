import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import type { Principal } from "../../src/contract/index.ts";

export const CATALOG_DIR = fileURLToPath(new URL("../../../catalog", import.meta.url));

export function principal(over: Partial<Principal> = {}): Principal {
  return {
    id: "codegraph-demo",
    kind: "tool",
    team: "team-demo",
    roles: [],
    evidence_families: ["tool", "inference"],
    write: { graphs: ["*"], anchors: ["*"] },
    acts_for: [],
    ...over,
  };
}

/** A small valid ontology document; tests break one rule at a time. */
export function demoDocument(): Record<string, unknown> {
  return {
    kanopai_ontology: 1,
    ontology: "demo",
    version: "1.0.0",
    status: "published",
    description: "Demo ontology for loader tests.",
    graph: {
      scope_anchor_types: ["application"],
      cardinality: "one_per_scope",
      id_pattern: "demo/{application}",
      default_owner: "submitter_team",
      always_review: false,
      replace: "anchors",
    },
    type_groups: { things: ["rule", "screen"] },
    node_types: {
      rule: {
        description: "A rule.",
        natural_key: { template: "rule:{id}", example: "rule:r1", pattern: "^rule:[a-z0-9]+$" },
        label_attribute: "name",
        anchor: "optional",
        anchor_types: ["application"],
        gap: "allowed",
        duplicate_check: true,
        form: ["kind"],
        fallback_keys: [["name"]],
        locator: ["name"],
        attributes: {
          name: { type: "string", required: true, max_length: 20 },
          kind: { type: "enum", values: ["business", "technical"] },
          weight: { type: "integer", volatile: true },
          ratio: { type: "number" },
          active: { type: "boolean" },
          since: { type: "date" },
          tags: { type: "string[]", max_length: 5 },
          lines: { type: "integer[]", volatile: true },
          body: { type: "text", max_length: 50 },
        },
      },
      screen: {
        description: "A screen.",
        natural_key: { template: "screen:{id}", example: "screen:s1" },
        anchor: "inherit",
        gap: "never",
        writers: ["role:steward"],
        attributes: { title: { type: "string" } },
      },
      module: {
        description: "A module, always anchored.",
        natural_key: { template: "module:{id}", example: "module:m1" },
        anchor: "required",
        anchor_types: ["application", "repository"],
        gap: "always",
        attributes: {},
      },
    },
    link_types: {
      shows: {
        class: "contains",
        description: "A screen shows a rule.",
        source: ["screen"],
        target: ["@things"],
        gap: "never",
        typical: ["screen->rule"],
        locator: ["position"],
        attributes: { position: { type: "integer", required: true, volatile: true } },
      },
      implements_rule: {
        class: "implements",
        description: "A method of a technical graph implements the rule.",
        source: ["technical/@callable"],
        target: ["rule"],
        gap: "allowed",
      },
      about: {
        class: "concerns",
        description: "A rule is about an application.",
        source: ["rule"],
        target: ["anchors/application"],
        gap: "never",
      },
      tagged: {
        class: "concerns",
        description: "Anything of this ontology about anything of this ontology.",
        source: ["*"],
        target: ["demo/*"],
        gap: "never",
        writers: ["role:steward"],
      },
    },
    constraints: [
      {
        id: "rules_shown",
        kind: "node_has_link_of_class",
        node_types: ["rule"],
        class: "contains",
        direction: "in",
        description: "Every rule is shown.",
      },
      {
        id: "rules_anchored",
        kind: "node_has_anchor_ref",
        node_types: ["rule"],
        anchor_type: "application",
        description: "Every rule is anchored.",
      },
      {
        id: "screens_titled",
        kind: "node_has_attribute",
        node_types: ["screen"],
        attribute: "title",
        description: "Every screen has a title.",
      },
      {
        id: "implemented",
        kind: "link_target_resolved_or_gap",
        link_types: ["implements_rule", "about"],
        description: "Resolved.",
      },
    ],
  };
}

export function yamlOf(doc: unknown): string {
  return stringify(doc, { aliasDuplicateObjects: false });
}

/** The mapping at a dotted path of a test document, created when missing. */
export function at(doc: Record<string, unknown>, path: string): Record<string, unknown> {
  let cur = doc;
  for (const k of path.split(".")) {
    if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  return cur;
}
