// Producer configuration from the environment, like the other producers (DESIGN.md 8.2). The defaults describe the
// common layout of a Java web application (Maven or Gradle, src/main/webapp); on site, the variables say otherwise.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { APPLICATION_PATHS_ENV, type ApplicationPaths, LIMITS, parseApplicationPaths } from "@kanopai/server/contract";
import { DEFAULT_PLACEHOLDER_CAPTIONS } from "./mfc.ts";
import type { RemoteTarget } from "./remote.ts";

export interface ViewResolver {
  /** Prefix under the webapp root, starting and ending with "/". */
  prefix: string;
  suffix: string;
}

export interface RenderTag {
  /** The taglib prefix; "" when the tag is identified by its TLD URI (the page's taglib directive gives the prefix). */
  prefix: string;
  /** The TLD URI of the tag library: the prefix is then the one each page declares for it. */
  uri?: string;
  tag: string;
  attribute: string;
  /** Appended to the attribute's value to make a template name ("" when the value already holds the extension). */
  suffix: string;
}

export interface ProducerConfig {
  app: string;
  repo: string;
  /** Repository root: paths are relative to it, as in the technical graph. */
  codebase: string;
  exclude: string[];
  /** Webapp roots relative to the codebase; empty: every directory holding WEB-INF/web.xml, else src/main/webapp. */
  webappDirs: string[];
  /** Roots that FreeMarker and Velocity names are relative to, under each webapp root. */
  templateRoots: string[];
  /** Custom tags that render a template named by one of their attributes (RENDER_TAGS). */
  renderTags: RenderTag[];
  /** A template name not found is retried as <dir>/<first segment before "_">_<suffix>.<ext> ("" : no retry). */
  templateFallbackSuffix: string;
  /** Directories (names, or paths relative to the webapp root) whose .js files are libraries: never read for URLs. */
  jsLibraryDirs: string[];
  /** Roots outside the repository (delivery variables): a template name found nowhere else is an external_dependency gap. */
  externalTemplateRoots: string[];
  /** How a view name returned by a controller becomes a template path, tried in order. */
  viewResolvers: ViewResolver[];
  /** Request parameters a servlet may dispatch on. */
  dispatchParameters: string[];
  /** Servlet classes that front the Spring MVC routes instead of being entry points of their own. */
  frontControllers: string[];
  /** Servlet classes of Apache CXF: their url-pattern is the mount of the JAX-RS and JAX-WS endpoints. */
  cxfServlets: string[];
  /** Globs, relative to the codebase, of the OpenAPI and Swagger contracts whose paths are CXF routes. */
  openapiContracts: string[];
  /** The web_ui graphs whose entry points the HTTP calls of the code are matched against (REMOTE_GRAPHS); empty: none. */
  remoteGraphs: RemoteTarget[];
  /** The Windows screens of an MFC application: null (auto) reads them when a .rc file declares a dialog or a menu. */
  mfcScreens: boolean | null;
  /** Captions that name no screen (MFC_PLACEHOLDER_CAPTIONS). */
  mfcPlaceholderCaptions: string[];
  /** The parts of a shared repository (APPLICATION_PATHS, set by the launcher); empty: one application, as before. */
  applicationPaths: ApplicationPaths;
  /** The ontology to write (web_ui@x.y.z) when the existing graph's version is not to be kept; null: keep it. */
  ontologyRef: string | null;
  technicalGraph: string;
  workdir: string;
  deltaFile: string;
  mcpUrl: string;
  apiKey: string;
  chunkSize: number;
  onBehalfOf: string | null;
  anchorWaitSeconds: number;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
}

const SLUG = /^[a-z0-9][a-z0-9._-]{0,62}$/;
const GRAPH = /^[a-z][a-z0-9_-]*\/[a-z0-9][a-z0-9._-]*$/;

export class ConfigError extends Error {
  override name = "ConfigError";
}

type Env = Readonly<Record<string, string | undefined>>;

function text(env: Env, name: string, fallback: string): string {
  const v = env[name];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
}

function list(env: Env, name: string, fallback: string): string[] {
  return text(env, name, fallback)
    .split(",")
    .map((d) => d.trim())
    .filter((d) => d !== "");
}

function number(
  env: Env,
  name: string,
  fallback: number,
  check: { min: number; max: number; integer: boolean },
): number {
  const raw = text(env, name, "");
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (check.integer && !Number.isInteger(n)) || n < check.min || n > check.max) {
    throw new ConfigError(
      `${name}=${raw} is invalid: expected ${check.integer ? "an integer" : "a number"} between ${check.min} and ${check.max}`,
    );
  }
  return n;
}

const trimSlashes = (d: string) => d.replace(/^\/+|\/+$/g, "");

export function parseViewResolvers(raw: string): ViewResolver[] {
  return raw
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r !== "")
    .map((r) => {
      const colon = r.lastIndexOf(":");
      if (colon < 0) throw new ConfigError(`VIEW_RESOLVERS entry ${JSON.stringify(r)} is not <prefix>:<suffix>`);
      const prefix = `/${trimSlashes(r.slice(0, colon))}/`.replace(/^\/\/$/, "/");
      return { prefix, suffix: r.slice(colon + 1) };
    });
}

/**
 * `prefix:tag:attribute[:suffix]`, comma-separated: `x:templateVelocity:source:.vt`. The prefix may be replaced by the
 * TLD URI the page declares in its taglib directive: `uri=http://host/tags:templateVelocity:source:.vt`. The URI holds
 * colons, so the entry is read from its right: a last field that is empty or starts with "." is the suffix.
 */
export function parseRenderTags(raw: string): RenderTag[] {
  return raw
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r !== "")
    .map((r) => {
      if (r.startsWith("uri=")) {
        const fields = r.slice("uri=".length).split(":");
        const last = fields[fields.length - 1] as string;
        const suffixed = fields.length >= 4 && (last === "" || last.startsWith("."));
        const suffix = suffixed ? last : "";
        const tail = suffixed ? fields.slice(0, -1) : fields;
        const attribute = tail[tail.length - 1];
        const tag = tail[tail.length - 2];
        const uri = tail.slice(0, -2).join(":");
        if (!uri || !tag || !attribute) {
          throw new ConfigError(
            `RENDER_TAGS entry ${JSON.stringify(r)} is not uri=<tld uri>:<tag>:<attribute>[:<suffix>]`,
          );
        }
        return { prefix: "", uri, tag, attribute, suffix };
      }
      const [prefix, tag, attribute, suffix, ...extra] = r.split(":");
      if (!prefix || !tag || !attribute || extra.length > 0) {
        throw new ConfigError(`RENDER_TAGS entry ${JSON.stringify(r)} is not <prefix>:<tag>:<attribute>[:<suffix>]`);
      }
      return { prefix, tag, attribute, suffix: suffix ?? "" };
    });
}

/**
 * REMOTE_GRAPHS: `web_ui/<application>[=<context path>]`, comma-separated: the graphs of the other parts of the
 * application, and the context path each is deployed under when it is known (`web_ui/orders=/orders`).
 */
export function parseRemoteGraphs(raw: string): RemoteTarget[] {
  return raw
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r !== "")
    .map((r) => {
      const eq = r.indexOf("=");
      const graph = (eq < 0 ? r : r.slice(0, eq)).trim();
      if (!GRAPH.test(graph) || !graph.startsWith("web_ui/"))
        throw new ConfigError(`REMOTE_GRAPHS entry ${JSON.stringify(r)} is not web_ui/<application>[=<context path>]`);
      // "=/" says the application is deployed at the root: no segment is then supposed to be a context path.
      return { graph, context: eq < 0 ? null : `/${trimSlashes(r.slice(eq + 1).trim())}` };
    });
}

/** ONTOLOGY: `web_ui@<version>`, to migrate an existing graph (a reviewed replace); unset keeps the graph's version. */
function webUiOntology(env: Env): string | null {
  const raw = text(env, "ONTOLOGY", "");
  if (raw === "") return null;
  if (!/^web_ui@\d+\.\d+\.\d+$/.test(raw))
    throw new ConfigError(`ONTOLOGY=${raw} is invalid: expected web_ui@<version>`);
  return raw;
}

/** auto (or unset), 1 or 0. */
function threeState(env: Env, name: string): boolean | null {
  const raw = text(env, name, "auto").toLowerCase();
  if (raw === "auto") return null;
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  throw new ConfigError(`${name}=${raw} is invalid: expected auto, 1 or 0`);
}

function applicationPaths(env: Env): ApplicationPaths {
  try {
    return parseApplicationPaths(env[APPLICATION_PATHS_ENV]);
  } catch (e) {
    throw new ConfigError((e as Error).message);
  }
}

export const DEFAULT_OPENAPI_CONTRACTS = "**/openapi.json,**/openapi.yaml,**/swagger.json";
export const DEFAULT_JS_LIBRARY_DIRS = "lib,libs,vendor,node_modules,dist";

export const DEFAULT_VIEW_RESOLVERS =
  "/WEB-INF/jsp/:.jsp,/WEB-INF/views/:.jsp,/WEB-INF/ftl/:.ftl,/WEB-INF/templates/:.ftl,/WEB-INF/vm/:.vm,/WEB-INF/vm/:.vt";

export function configFromEnv(env: Env): ProducerConfig {
  const app = text(env, "APP", "");
  if (app === "") throw new ConfigError("APP is required: the application anchor slug (application:<APP>)");
  const repo = text(env, "REPO", app);
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value)) {
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-' (VISION 4.4)`);
    }
  }
  const technicalGraph = text(env, "TECHNICAL_GRAPH", `technical/${app}`);
  if (!GRAPH.test(technicalGraph)) throw new ConfigError(`TECHNICAL_GRAPH=${technicalGraph} is not a graph id`);
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    // Test code serves no route and calls no service in production: src/test is left out unless EXCLUDE_DIRS says
    // otherwise. SUBMIT_EXCLUDE_DIRS (the hub's exclusions, passed by the launcher) is added, never instead.
    exclude: [
      ...list(env, "EXCLUDE_DIRS", "node_modules,target,build,dist,.git,.codegraph,.svn,src/test"),
      ...list(env, "SUBMIT_EXCLUDE_DIRS", ""),
    ].map(trimSlashes),
    webappDirs: list(env, "WEBAPP_DIRS", "").map(trimSlashes),
    templateRoots: list(
      env,
      "TEMPLATE_ROOTS",
      "WEB-INF/ftl,WEB-INF/freemarker,WEB-INF/vm,WEB-INF/velocity,WEB-INF/templates,WEB-INF/views",
    ).map(trimSlashes),
    renderTags: parseRenderTags(text(env, "RENDER_TAGS", "")),
    templateFallbackSuffix: text(env, "TEMPLATE_FALLBACK_SUFFIX", ""),
    jsLibraryDirs: list(env, "JS_LIBRARY_DIRS", DEFAULT_JS_LIBRARY_DIRS).map(trimSlashes),
    externalTemplateRoots: list(env, "EXTERNAL_TEMPLATE_ROOTS", "").map(trimSlashes),
    viewResolvers: parseViewResolvers(text(env, "VIEW_RESOLVERS", DEFAULT_VIEW_RESOLVERS)),
    dispatchParameters: list(env, "DISPATCH_PARAMETERS", "task,command,action,method,op,cmd"),
    frontControllers: list(env, "FRONT_CONTROLLERS", "org.springframework.web.servlet.DispatcherServlet"),
    cxfServlets: list(
      env,
      "CXF_SERVLETS",
      "org.apache.cxf.transport.servlet.CXFServlet,org.apache.cxf.transport.servlet.CXFNonSpringServlet",
    ),
    openapiContracts: list(env, "OPENAPI_CONTRACTS", DEFAULT_OPENAPI_CONTRACTS).map(trimSlashes),
    remoteGraphs: parseRemoteGraphs(text(env, "REMOTE_GRAPHS", "")),
    mfcScreens: threeState(env, "MFC_SCREENS"),
    mfcPlaceholderCaptions: list(env, "MFC_PLACEHOLDER_CAPTIONS", DEFAULT_PLACEHOLDER_CAPTIONS),
    applicationPaths: applicationPaths(env),
    ontologyRef: webUiOntology(env),
    technicalGraph,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `web-ui-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, { min: 0, max: 86_400, integer: true }),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
  };
}
