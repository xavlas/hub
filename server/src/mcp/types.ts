import type { PrincipalRegistry } from "../core/index.ts";
import type { Catalog } from "../ontology/index.ts";
import type { Language, ReadApi } from "../read/index.ts";
import type { Store, StoreConfig } from "../store/index.ts";
import type { SubmissionService } from "../submission/index.ts";
import type { Keys } from "./keys.ts";

export interface ServerConfig {
  port: number;
  /** Address to listen on (KANOPAI_HOST); null or absent: every interface, as in the container. */
  host?: string | null;
  instance: string;
  readLayerUrl: string;
  readerUser: string;
  version: string;
  catalogDir: string;
  dataDir: string;
  principalsFile: string;
  /** Default audience per ontology (FOUNDATIONS-BRIEF 1.ter); an absent file is an empty table. */
  audiencesFile: string;
  /**
   * The frontend's static build, served under /app (docs/FRONTEND-BUILD-BRIEF.md). The three frontend fields are
   * optional so that a config written by hand (tests) keeps compiling; loadServerConfig always sets them.
   */
  frontendDir?: string;
  /** Read-only checkout of the indexed code, for GET /app/source; null or absent: the route answers 404. */
  sourceRoot?: string | null;
  /** compose/config/branding.yaml; an absent file is a neutral branding. */
  brandingFile?: string;
  /**
   * KANOPAI_LANGUAGE: the language of the reasons and suggested actions of list_pending_decisions (en or fr).
   * Optional like the frontend fields; absent: English.
   */
  language?: Language;
  seedFile: string | null;
  seedPrincipal: string | null;
  /** The steward who approves what the seed principal submitted (no self-approval); null leaves it pending. */
  seedReviewer: string | null;
  store: StoreConfig;
}
export interface AppContext {
  store: Store;
  catalog: Catalog;
  principals: PrincipalRegistry;
  read: ReadApi;
  submissions: SubmissionService;
  config: ServerConfig;
  /** Keys created at run time; principals is then keys.registry. Absent in tests that build a context by hand. */
  keys?: Keys;
}
