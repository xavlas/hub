// The answers of the tower's HTTP routes (server/src/mcp/tower.ts and keys.ts). They are written again here because
// those modules are server code (zod, node:fs) the browser build must not type-check; the contract only holds the MCP
// tools. Keep them in step with HubStatus, CatalogEntry, TowerView and KeyView of the server.
import type { PendingDecision, SubmissionSummary } from "@kanopai/server/contract";

export type Coverage = "complete" | "partial" | null;

export interface HubGraph {
  id: string;
  ontology: string;
  ontology_version: string;
  coverage: Coverage;
  covers: string | null;
  excludes: string[];
  declared_by: string | null;
  last_write_at: string;
  nodes: number;
  links: number;
}

export interface PartReadInPart {
  /** "application:<slug>" of the platform the part belongs to. */
  platform: string;
  part: string;
  kind: string;
  technologies: string[];
  reason: "not_loaded" | "no_entry_point";
}

export type PendingNatureCount = Partial<
  Record<"question_to_ask" | "material_to_provide" | "agent_work" | "governance_decision", number>
>;

/** GET /app/api/hub. */
export interface HubStatus {
  version: string;
  neo4j: boolean;
  queue_length: number;
  /** Always null: the hub records no backup, so the screen shows no « sauvegardé » line. */
  last_backup_at: null;
  /** Latest write of the code graphs (technical, web_ui, data_access, batch, transaction_engine, database). */
  code_read_at: string | null;
  graphs: HubGraph[];
  /** null: unknown (parts_read_in_part_error says why). */
  parts_read_in_part: PartReadInPart[] | null;
  parts_read_in_part_error: string | null;
  pending: { total: number; by_nature: PendingNatureCount; items: PendingDecision[] };
  recent_submissions: SubmissionSummary[];
}

/** GET /health; 503 with the same body when Neo4j does not answer. */
export interface Health {
  ok: boolean;
  neo4j: boolean;
  queue_length: number;
  catalog: string[];
  version: string;
}

export interface CatalogEntry {
  name: string;
  version: string;
  status: "published" | "deprecated";
  versions: string[];
  description: string;
  audience: string[];
  node_types: { name: string; description: string; natural_key_example: string }[];
  /** An end in another ontology is written "<ontology>/<type>". */
  link_types: {
    name: string;
    class: string;
    description: string;
    sources: string[];
    targets: string[];
    typical?: string[];
  }[];
  graphs: { id: string; coverage: Coverage; last_write_at: string }[];
  /** « Copier » copies `request`; grey it when `answerable` is false and name `missing`. */
  examples: { request: string; needs: string[]; answerable: boolean; missing: string[] }[];
}

/** GET /app/api/catalog. */
export interface Catalog {
  ontologies: CatalogEntry[];
}

export type Presentation = "table" | "paths" | "map" | "diagram" | "bpmn";

export interface TowerView {
  /** "view:<slug>" */
  key: string;
  name: string;
  description: string;
  presentation: Presentation | string;
  scope: string;
  /** "name:type" or "name:type?" (optional). */
  parameters: string[];
  language: string | null;
  /** The principal id that wrote it. */
  author: string;
  on_behalf_of: string | null;
  created_at: string;
  updated_at: string;
  shipped: boolean;
}

/** GET /app/api/views: mission views newest first, shipped views by key. */
export interface ViewsList {
  mission: TowerView[];
  shipped: TowerView[];
}

/** DELETE /app/api/views/<slug>: deleted at once (200) or waiting for another person (202). */
export interface ViewDeletion {
  deleted: boolean;
  submission: SubmissionSummary;
}

export type KeyRights = "read" | "read_propose";

export interface KeyView {
  name: string;
  /** file: a key of the principals file; hub: created on screen. */
  source: "file" | "hub";
  rights: KeyRights | "grant";
  /** The referent's key: it alone creates and revokes keys. */
  referent: boolean;
  display_name: string | null;
  created_at: string | null;
  created_by: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  /** The last new value given to a created key, and by whom; absent on a hub from before the replacement. */
  replaced_at?: string | null;
  replaced_by?: string | null;
}

/** GET /app/keys, for the referent only (403 for the others, details.referent naming who manages the keys). */
export interface KeysList {
  /** Only on a hub from before that rule, which listed the keys to everyone: false means not the referent. */
  manage?: boolean;
  keys: KeyView[];
}

/** POST /app/keys and POST /app/keys/<name>/replace: the clear value is given this once. */
export interface CreatedKey {
  key: KeyView;
  value: string;
}
