// parse: read the codebase, resolve the Java it names through the hub, write the delta as NDJSON (first line
// {"header": ...}, then one item per line). The file is the record of what is submitted, and the input of submit.
import { spawnSync } from "node:child_process";
import {
  closeSync,
  createReadStream,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { sha256 } from "@kanopai/producer-database/sql";
import { type ApplicationPaths, applicationOf, type DeltaItem, type SubmissionHeader } from "@kanopai/server/contract";
import type { ProducerConfig } from "./config.ts";
import {
  buildHeader,
  buildItems,
  type DeltaCounts,
  ONTOLOGY_REF,
  runIdOf,
  writesCxf,
  writesGateway,
  writesMfc,
  writesRemote,
} from "./delta.ts";
import { gatewayFindings, readGateway } from "./gateway.ts";
import { DEFAULT_PLACEHOLDER_CAPTIONS, hasWindowsScreens, mfcFindings } from "./mfc.ts";
import { hostIndex, type RemoteEntry, remoteFindings } from "./remote.ts";
import { type ScanResult, type ScanStats, scanCodebase, walk } from "./scan.ts";

export type ParseInput = Pick<
  ProducerConfig,
  | "app"
  | "repo"
  | "codebase"
  | "exclude"
  | "webappDirs"
  | "templateRoots"
  | "viewResolvers"
  | "dispatchParameters"
  | "frontControllers"
  | "cxfServlets"
  | "onBehalfOf"
  | "deltaFile"
> &
  Partial<
    Pick<
      ProducerConfig,
      | "renderTags"
      | "templateFallbackSuffix"
      | "externalTemplateRoots"
      | "openapiContracts"
      | "jsLibraryDirs"
      | "remoteGraphs"
      | "applicationPaths"
      | "mfcScreens"
      | "mfcPlaceholderCaptions"
    >
  > & {
    /** The entry points of the REMOTE_GRAPHS other than this application's own, read from the hub (cli.ts). */
    remoteEntries?: RemoteEntry[];
    technical: TechnicalIndex;
    /** The ontology the delta is written in (the existing graph's version, or ONTOLOGY_REF for a new graph). */
    ontology?: string;
    now?: Date;
  };

export interface ParseResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  scan: ScanResult;
  deltaFile: string;
}

export class DeltaFileError extends Error {
  override name = "DeltaFileError";
}

/** Whether the Windows screens are read: MFC_SCREENS when it says so, else when a resource file declares one. */
export function readsMfc(p: Pick<ProducerConfig, "codebase" | "exclude"> & { mfcScreens?: boolean | null }): boolean {
  if (typeof p.mfcScreens === "boolean") return p.mfcScreens;
  return hasWindowsScreens(walk(p.codebase, p.exclude), (f) => readFileSync(join(p.codebase, f)));
}

/** The commit when CODEBASE is the root of a git work tree, otherwise the content snapshot (as producers/database). */
export function revisionOf(codebase: string, snapshot: string): string {
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-C", codebase, ...args], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  const top = git("rev-parse", "--show-toplevel");
  let same = false;
  try {
    same = top !== "" && realpathSync(top) === realpathSync(codebase);
  } catch {
    same = false;
  }
  const sha = same ? git("rev-parse", "--verify", "HEAD") : "";
  return /^[0-9a-f]{40}$/.test(sha) ? sha : `sha256:${snapshot}`;
}

export async function parseToDelta(p: ParseInput, log: (m: string) => void = () => {}): Promise<ParseResult> {
  const started = Date.now();
  const ontology = p.ontology ?? ONTOLOGY_REF;
  const scan = await scanCodebase({ ...p, cxf: writesCxf(ontology), log });
  log(`read ${scan.stats.files.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const targets = p.remoteGraphs ?? [];
  const map: ApplicationPaths = p.applicationPaths ?? { parts: [] };
  const applications = new Set(map.parts.filter((x) => x.kind === "application").map((x) => x.slug));
  const ownGraph = `web_ui/${p.app}`;
  // A Spring mapping CodeGraph read is a technical route, not a web_ui entry point (one URL, one element): since 1.4.0
  // the calls and the gateway routes reach it there.
  const technicalRoutes = (): RemoteEntry[] =>
    writesGateway(ontology)
      ? scan.technicalRoutes.map((r) => {
          const application = applicationOf(r.declaredIn, map).application;
          return {
            graph: ownGraph,
            own: true,
            key: r.key,
            url: r.url,
            httpMethod: r.httpMethod,
            technical: p.technical.graph,
            ...(application ? { application } : {}),
          };
        })
      : [];
  const ownEntries = (): RemoteEntry[] => [
    ...technicalRoutes(),
    ...scan.entries.map((e) => {
      const application = applicationOf(e.declaredIn, map).application;
      return {
        graph: ownGraph,
        own: true,
        key: e.key,
        url: e.url,
        httpMethod: e.httpMethod,
        ...(application ? { application } : {}),
        ...(e.kind === "gateway_route" ? { kind: e.kind } : {}),
      };
    }),
  ];
  const others = (p.remoteEntries ?? []).filter(
    (e) => e.graph !== ownGraph && (e.technical === undefined || writesGateway(ontology)),
  );
  const files = walk(p.codebase, p.exclude);
  const read = (f: string) => readFileSync(join(p.codebase, f), "utf8");

  const gateway = readGateway(files, read);
  for (const [reason, n] of Object.entries(gateway.notRead)) {
    scan.stats.ignored[reason] = (scan.stats.ignored[reason] ?? 0) + n;
    log(`${reason}: ${(gateway.notReadFiles[reason] ?? []).slice(0, 5).join(", ")}${n > 5 ? ", ..." : ""}`);
  }
  if (gateway.routes.length > 0 && !writesGateway(ontology)) {
    scan.stats.ignored.gateway_route_needs_1_4_0 = gateway.routes.length;
    log(`web_ui/${p.app} is written in ${ontology}: ${gateway.routes.length} gateway routes are counted, not written`);
  } else if (gateway.routes.length > 0) {
    const entries = [...ownEntries(), ...others];
    const g = gatewayFindings({
      routes: gateway.routes,
      taken: new Set(scan.entries.map((e) => e.key)),
      entries,
      entriesOfHost: hostIndex(entries, applications, targets).entriesOfHost,
      searched: [ownGraph, ...others.map((e) => e.graph).filter((x, i, a) => a.indexOf(x) === i)],
      technicalGraph: p.technical.graph,
    });
    scan.entries.push(...g.entries);
    scan.findings.push(...g.findings);
    scan.stats.entries.gateway_route = (scan.stats.entries.gateway_route ?? 0) + g.entries.length;
    for (const [reason, n] of Object.entries(g.ignored))
      scan.stats.ignored[reason] = (scan.stats.ignored[reason] ?? 0) + n;
    scan.stats.gateway = g.stats;
    const s = g.stats;
    log(
      `gateway: ${s.routes} routes, ${s.paths} paths, ${s.linked} linked (${s.guessed} by a guess only), ${s.gaps} declared as gaps, ${s.links} routes_to links, ${s.without_path} without a Path predicate`,
    );
  }

  if (targets.length > 0 && !writesRemote(ontology)) {
    scan.stats.ignored.calls_remote_needs_1_3_0 = 1;
    log(`web_ui/${p.app} is written in ${ontology}: the HTTP calls to the other parts are not read`);
  } else if (targets.length > 0) {
    const own: RemoteEntry[] = targets.some((t) => t.graph === ownGraph) ? ownEntries() : [];
    const remote = await remoteFindings({
      codebase: p.codebase,
      files,
      read,
      webappRoots: scan.webappRoots,
      jsLibraryDirs: p.jsLibraryDirs ?? [],
      targets,
      entries: [...own, ...others],
      technical: p.technical,
      applications,
    });
    scan.findings.push(...remote.findings);
    scan.stats.remote = remote.stats;
    const r = remote.stats;
    log(
      `remote calls: ${r.calls} read, ${r.linked} linked (${r.guessed} by a guess), ${r.unmatched} unmatched and ${r.ambiguous} ambiguous declared as gaps, ${r.not_read} URLs not read`,
    );
  }
  if (readsMfc(p)) {
    if (!writesMfc(ontology)) {
      scan.stats.ignored.windows_screens_need_1_5_0 = 1;
      log(`web_ui/${p.app} is written in ${ontology}: the Windows screens are not read`);
    } else {
      const mfc = await mfcFindings({
        files,
        bytes: (f) => readFileSync(join(p.codebase, f)),
        technical: p.technical,
        placeholderCaptions: p.mfcPlaceholderCaptions ?? DEFAULT_PLACEHOLDER_CAPTIONS.split(","),
      });
      scan.templates.push(...mfc.templates);
      scan.entries.push(...mfc.entries);
      scan.findings.push(...mfc.findings);
      if (mfc.missingDialogs.length > 0)
        log(
          `dialogs named by a class and declared by no resource file of its library: ${mfc.missingDialogs.slice(0, 20).join(", ")}${mfc.missingDialogs.length > 20 ? ", ..." : ""}`,
        );
      scan.stats.mfc = mfc.stats;
      scan.stats.files.templates.mfc = mfc.templates.length;
      scan.stats.entries.windows_command = mfc.entries.length;
      scan.snapshot = sha256([scan.snapshot, ...mfc.hashes].join("\n"));
    }
  }
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    ontology,
    runId: runIdOf(scan.snapshot, p.now ?? new Date()),
    rev: revisionOf(p.codebase, scan.snapshot),
    stats: scan.stats,
    webappRoots: scan.webappRoots,
    onBehalfOf: p.onBehalfOf,
  });
  const { items, counts } = buildItems(scan, p.technical.graph, writesGateway(ontology) ? map : undefined);
  mkdirSync(dirname(p.deltaFile), { recursive: true });
  const tmp = join(dirname(p.deltaFile), `.${Date.now()}.${process.pid}.tmp`);
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, `${JSON.stringify({ header })}\n`);
    for (let i = 0; i < items.length; i += 1000) {
      writeSync(
        fd,
        `${items
          .slice(i, i + 1000)
          .map((x) => JSON.stringify(x))
          .join("\n")}\n`,
      );
    }
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, p.deltaFile);
  return { header, counts, stats: scan.stats, scan, deltaFile: p.deltaFile };
}

/** Reads a delta file back: its header, then its items one at a time. */
export async function openDelta(path: string): Promise<{ header: SubmissionHeader; items: AsyncGenerator<DeltaItem> }> {
  const lines = createInterface({
    input: createReadStream(path, { encoding: "utf8" }),
    crlfDelay: Number.POSITIVE_INFINITY,
  })[Symbol.asyncIterator]();
  const first = await lines.next();
  let header: SubmissionHeader | undefined;
  try {
    header = first.done ? undefined : (JSON.parse(first.value) as { header?: SubmissionHeader }).header;
  } catch {
    header = undefined;
  }
  if (header === undefined) {
    lines.return?.();
    throw new DeltaFileError(`${path} is not a delta file: its first line must be {"header": ...}`);
  }
  async function* rest(): AsyncGenerator<DeltaItem> {
    let n = 1;
    for (let l = await lines.next(); !l.done; l = await lines.next()) {
      n++;
      if (l.value.trim() === "") continue;
      try {
        yield JSON.parse(l.value) as DeltaItem;
      } catch {
        throw new DeltaFileError(`${path}:${n}: not a JSON item`);
      }
    }
  }
  return { header, items: rest() };
}

const fmt = (m: Record<string, number>) =>
  Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

/** The counts printed by parse (the dry-run summary). */
export function countLines(r: Pick<ParseResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  const share = (ok: number, gaps: number) => (ok + gaps === 0 ? "-" : `${Math.round((100 * ok) / (ok + gaps))} %`);
  return [
    `delta ${r.deltaFile}: ${c.items} items`,
    `nodes: ${fmt(c.nodes)}; node gaps: ${fmt(c.nodeGaps)}`,
    `links: ${fmt(c.links)}`,
    `link gaps: ${fmt(c.linkGaps)}`,
    `links by target: ${fmt(c.byTarget)}`,
    `links by expected level: ${fmt(c.levels)}`,
    `files: walked ${s.files.walked}, templates ${fmt(s.files.templates)} (${s.files.vue_technical} Vue components held by the technical graph), Java ${s.files.java}, web.xml ${s.files.web_xml}`,
    `entry points: ${fmt(s.entries)}; Spring routes held by the technical graph ${s.technical_routes}; front controllers ${s.front_controllers}; CXF servlets ${s.cxf_servlets}`,
    `CXF endpoints read: ${s.xml_endpoints} declared in Spring XML, ${s.openapi_routes} routes of ${s.openapi_contracts} OpenAPI contracts (${s.ignored.openapi_without_implementation ?? 0} without an implementing class)`,
    `requests: ${s.requests.resolved} resolved (${s.requests.guessed} by a guess), ${s.requests.gaps} gaps, ${s.requests.ignored} ignored; resolved ${share(s.requests.resolved, s.requests.gaps)}`,
    `code calls: ${s.code.resolved} resolved (${s.code.guessed} by a guess), ${s.code.gaps} gaps, ${s.code.platform} to the Java platform; resolved ${share(s.code.resolved, s.code.gaps)}`,
    `includes: ${s.includes.resolved} resolved (${s.includes.fallback} through the fallback suffix), ${s.includes.gaps} gaps (${s.includes.external} external); Ajax calls seen ${s.ajaxCalls}; renders: ${s.renders.resolved} resolved, ${s.renders.gaps} gaps, ${s.renders.redirects} redirects not read`,
    ...(s.remote
      ? [
          `remote calls: ${s.remote.calls} read, ${s.remote.linked} linked (${s.remote.guessed} by a guess), ${s.remote.unmatched} unmatched and ${s.remote.ambiguous} ambiguous (gaps), ${s.remote.not_read} URLs not read, ${s.remote.without_code_node} in files without a technical node${s.remote.host_named > 0 ? `, ${s.remote.host_named} whose host names a part` : ""}`,
        ]
      : []),
    ...(s.gateway
      ? [
          `gateway routes: ${s.gateway.routes} routes, ${s.gateway.paths} paths, ${s.gateway.linked} linked (${s.gateway.guessed} by a guess only), ${s.gateway.gaps} gaps, ${s.gateway.links} routes_to links, ${s.gateway.without_path} without a Path predicate`,
        ]
      : []),
    ...(s.mfc
      ? [
          `Windows screens: ${s.mfc.dialogs} dialogs of ${s.mfc.rc_files} resource files (${s.mfc.dialogs_with_class} with a class, ${s.mfc.dialogs_without_class} without), ${s.mfc.menus} menus; ${s.mfc.dialog_ids_not_found} classes name a dialog no resource file declares`,
          `Windows titles: ${s.mfc.captions} captions, ${s.mfc.placeholder_captions} placeholders, ${s.mfc.without_caption} without a caption, ${s.mfc.code_titles} titles set by code, ${s.mfc.code_titles_not_read} computed ones not read, ${s.mfc.without_title} screens without any title`,
          `Windows entry points: ${s.mfc.entry_points} from ${s.mfc.map_entries} entries of ${s.mfc.message_maps} message maps; handlers: ${s.mfc.handlers} in the technical graph, ${s.mfc.handlers_not_in_graph} defined but not in it, ${s.mfc.handlers_not_found} not found, ${s.mfc.handlers_of_mfc} of MFC`,
          `Windows push buttons: ${s.mfc.push_buttons}, ${s.mfc.buttons_linked} linked, ${s.mfc.buttons_of_mfc} answered by MFC, ${s.mfc.buttons_hidden_without_entry} hidden without an entry, ${s.mfc.buttons_without_entry} gaps; menu commands: ${s.mfc.menu_commands}, ${s.mfc.menu_commands_linked} linked, ${s.mfc.menu_commands_of_mfc} answered by MFC, ${s.mfc.menu_commands_without_entry} gaps`,
          `Windows dialogs opened: ${s.mfc.openings} calls, ${s.mfc.openings_linked} linked, ${s.mfc.openings_common} common dialogs of Windows, ${s.mfc.openings_gaps} gaps`,
        ]
      : []),
    `ignored: ${fmt(s.ignored)}`,
  ];
}
