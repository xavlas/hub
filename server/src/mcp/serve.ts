// Startup sequence of section 10.1: principals and catalog (fail fast), drivers, schema, reader user, hub, resume,
// listen, catalog sync, seed.
import { mkdir } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { loadPrincipals } from "../core/index.ts";
import { loadAudienceTable, loadCatalog } from "../ontology/index.ts";
import { createReadApi } from "../read/index.ts";
import { connect, ensureHub, ensureReaderUser, ensureSchema } from "../store/index.ts";
import { createSubmissionService } from "../submission/index.ts";
import { createHttpServer } from "./http.ts";
import { openKeys } from "./keys.ts";
import { errorData, log } from "./log.ts";
import type { AppContext, ServerConfig } from "./types.ts";

const STOP_IDLE_WAIT_MS = 5000;

function listen(server: Server, port: number, host: string | null): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    const ready = () => {
      server.off("error", reject);
      resolve();
    };
    if (host === null) server.listen(port, ready);
    else server.listen(port, host, ready);
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

/** Catalog sync then seed, both through the submission queue; failures are logged, the server keeps serving. */
async function afterListen(ctx: AppContext): Promise<void> {
  try {
    const { submitted } = await ctx.submissions.syncCatalog();
    log("info", "catalog synced", { ontology_releases_submitted: submitted });
  } catch (e) {
    log("error", "catalog sync failed", errorData(e));
  }
  const { seedFile, seedPrincipal, seedReviewer } = ctx.config;
  if (seedFile === null || seedPrincipal === null) return;
  log(
    "warn",
    "dev seed: the seed principal submits the anchors; another steward must approve them (no self-approval)",
    {
      seed_file: seedFile,
      principal: seedPrincipal,
      reviewer: seedReviewer,
    },
  );
  try {
    const seeded = await ctx.submissions.seed(seedFile, seedPrincipal, seedReviewer ?? undefined);
    log("info", "seed done", seeded);
  } catch (e) {
    log("error", "seed failed", errorData(e));
  }
}

export async function serve(cfg: ServerConfig): Promise<{ server: Server; ctx: AppContext; stop(): Promise<void> }> {
  const filePrincipals = loadPrincipals(cfg.principalsFile, process.env);
  await mkdir(cfg.dataDir, { recursive: true });
  const keys = openKeys(filePrincipals, join(cfg.dataDir, "keys.json"));
  const principals = keys.registry;
  const catalog = loadCatalog(cfg.catalogDir);
  const audiences = loadAudienceTable(cfg.audiencesFile);
  log("info", "configuration loaded", {
    instance: cfg.instance,
    principals: principals.all().length,
    referent: principals.referent ?? null,
    catalog: catalog.list().map((o) => o.ref),
    audience_defaults: Object.keys(audiences).length,
    language: cfg.language ?? "en",
  });
  const store = await connect(cfg.store);
  try {
    const schema = await ensureSchema(store);
    log("info", "schema ensured", { constraints: schema.constraints.length, indexes: schema.indexes.length });
    const reader = await ensureReaderUser(store, cfg.store.readerUser, cfg.store.readerPassword);
    log("info", "read-layer user ensured (read-only by convention only)", { user: cfg.store.readerUser, reader });
    await ensureHub(store);
    const read = createReadApi({ store, catalog, audiences, ...(cfg.language ? { language: cfg.language } : {}) });
    const submissions = createSubmissionService({
      store,
      catalog,
      principals,
      dataDir: cfg.dataDir,
      log: (message, data) => log("info", message, data),
    });
    await submissions.resume();
    const ctx: AppContext = { store, catalog, principals, read, submissions, config: cfg, keys };
    const server = createHttpServer(ctx);
    await listen(server, cfg.port, cfg.host ?? null);
    const address = server.address() as AddressInfo;
    log("info", "listening", { host: address.address, port: address.port, version: cfg.version });
    await afterListen(ctx);
    let stopped = false;
    return {
      server,
      ctx,
      async stop() {
        if (stopped) return;
        stopped = true;
        await closeServer(server);
        // An interrupted apply resumes at the next start; waiting briefly only avoids noisy driver errors.
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([
          submissions.idle().catch(() => undefined),
          new Promise((resolve) => {
            timer = setTimeout(resolve, STOP_IDLE_WAIT_MS);
          }),
        ]);
        clearTimeout(timer);
        keys.flush();
        await store.close();
        log("info", "stopped");
      },
    };
  } catch (e) {
    await store.close().catch(() => undefined);
    throw e;
  }
}
