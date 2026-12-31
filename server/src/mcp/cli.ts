// The kanopai CLI (section 9): serve | schema | doctor | export | import | hash-key.
import { createHash } from "node:crypto";
import { type ParseArgsOptionsConfig, parseArgs } from "node:util";
import { loadCatalog } from "../ontology/index.ts";
import { connect, ensureReaderUser, ensureSchema, type Store, type StoreConfig } from "../store/index.ts";
import { loadServerConfig } from "./config.ts";
import { doctor } from "./doctor.ts";
import { exportGraphs } from "./export.ts";
import { importFile } from "./import.ts";
import { serve } from "./serve.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
  /** Resolves when the serve command must stop (SIGINT or SIGTERM by default). */
  stopSignal(): Promise<void>;
}

export const USAGE = `Usage: kanopai <command>

  serve                                                 run the MCP server (startup sequence of DESIGN 10.1)
  schema                                                ensure constraints, indexes and the reader user; print them
  doctor                                                read-layer integrity report; exit 1 when something is wrong
  export (--graph <id>... | --anchor <anchor_id>) --out <file.ndjson.gz>
  import <file.ndjson.gz> --url <mcp url> --key-env <VAR> [--dry-run] [--accept-link-state-loss]
  hash-key <key>                                        print the sha256 to put in api_key_sha256

Configuration comes from the environment: NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD, KANOPAI_READER_USER,
KANOPAI_READER_PASSWORD, KANOPAI_PORT, KANOPAI_INSTANCE, KANOPAI_CATALOG, KANOPAI_DATA, KANOPAI_PRINCIPALS, ...`;

class UsageError extends Error {}

export const processIo: CliIo = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  stopSignal: () =>
    new Promise((resolve) => {
      process.once("SIGINT", () => resolve());
      process.once("SIGTERM", () => resolve());
    }),
};

export function hashKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/** CLI commands other than serve should fail in seconds, not after the server's 2-minute connection retry. */
function cliStore(store: StoreConfig, env: Env): StoreConfig {
  if (env.KANOPAI_CONNECT_RETRIES !== undefined && env.KANOPAI_CONNECT_RETRIES !== "") return store;
  return { ...store, connectRetries: 3, retryDelayMs: store.retryDelayMs ?? 1000 };
}

async function withStore<T>(env: Env, work: (store: Store) => Promise<T>): Promise<T> {
  const cfg = loadServerConfig(env);
  const store = await connect(cliStore(cfg.store, env));
  try {
    return await work(store);
  } finally {
    await store.close();
  }
}

function parse(args: readonly string[], options: ParseArgsOptionsConfig) {
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
}

async function run(argv: readonly string[], env: Env, io: CliIo): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case undefined:
      io.err(USAGE);
      return 2;
    case "help":
    case "--help":
    case "-h":
      io.out(USAGE);
      return 0;
    case "serve": {
      const running = await serve(loadServerConfig(env));
      await io.stopSignal();
      await running.stop();
      return 0;
    }
    case "schema":
      return withStore(env, async (store) => {
        const cfg = loadServerConfig(env);
        const report = await ensureSchema(store);
        const reader = await ensureReaderUser(store, cfg.store.readerUser, cfg.store.readerPassword);
        for (const c of report.constraints) io.out(`constraint ${c}`);
        for (const i of report.indexes) io.out(`index ${i}`);
        io.out(`reader user ${cfg.store.readerUser}: ${reader} (read-only by convention only)`);
        return 0;
      });
    case "doctor":
      return withStore(env, async (store) => {
        const result = await doctor(store);
        for (const f of result.findings) io.out(f);
        io.out(result.ok ? "doctor: no finding" : `doctor: ${result.findings.length} findings`);
        return result.ok ? 0 : 1;
      });
    case "export": {
      const { values, positionals } = parse(rest, {
        graph: { type: "string", multiple: true },
        anchor: { type: "string" },
        out: { type: "string" },
      });
      if (positionals.length > 0) throw new UsageError(`unexpected argument ${positionals[0]}`);
      const out = values.out as string | undefined;
      if (out === undefined) throw new UsageError("export needs --out <file.ndjson.gz>");
      const graphs = values.graph as string[] | undefined;
      const anchor = values.anchor as string | undefined;
      if ((graphs === undefined) === (anchor === undefined)) {
        throw new UsageError("export needs either --graph <id>... or --anchor <anchor_id>");
      }
      const cfg = loadServerConfig(env);
      const catalog = loadCatalog(cfg.catalogDir);
      return withStore(env, async (store) => {
        const selection = graphs === undefined ? { anchor: anchor as string } : { graphs };
        // Export reads through the reader account (it is a read-layer consumer); M3 opens that driver only once
        // the reader user is known to exist, which this idempotent call guarantees in a fresh CLI process.
        await ensureReaderUser(store, cfg.store.readerUser, cfg.store.readerPassword);
        const r = await exportGraphs({ store, catalog, instance: cfg.instance }, selection, out);
        io.out(`exported ${r.graphs} graphs and ${r.items} items to ${out}`);
        return 0;
      });
    }
    case "import": {
      const { values, positionals } = parse(rest, {
        url: { type: "string" },
        "key-env": { type: "string" },
        "dry-run": { type: "boolean" },
        "accept-link-state-loss": { type: "boolean" },
      });
      const [file, extra] = positionals;
      if (file === undefined || extra !== undefined) throw new UsageError("import needs exactly one <file.ndjson.gz>");
      const url = values.url as string | undefined;
      const keyEnv = values["key-env"] as string | undefined;
      if (url === undefined || keyEnv === undefined) throw new UsageError("import needs --url and --key-env");
      const apiKey = env[keyEnv];
      if (apiKey === undefined || apiKey === "") throw new UsageError(`environment variable ${keyEnv} is not set`);
      const dryRun = values["dry-run"] === true;
      const acceptLinkStateLoss = values["accept-link-state-loss"] === true;
      const summaries = await importFile(file, { url, apiKey }, { dryRun, acceptLinkStateLoss, log: (m) => io.out(m) });
      for (const s of summaries) io.out(`${s.graph_id}\t${s.id}\t${s.status}`);
      return summaries.every((s) => s.status === "applied") ? 0 : 1;
    }
    case "hash-key": {
      const [key, extra] = rest;
      if (key === undefined || extra !== undefined) throw new UsageError("hash-key needs exactly one <key>");
      io.out(hashKey(key));
      return 0;
    }
    default:
      throw new UsageError(`unknown command ${command}`);
  }
}

export async function runCliWith(argv: readonly string[], env: Env, io: CliIo): Promise<number> {
  try {
    return await run(argv, env, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`kanopai: ${e.message}`);
      io.err(USAGE);
      return 2;
    }
    io.err(`kanopai: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

/** CLI entry (server/src/cli/main.ts calls it): serve | schema | doctor | export | import | hash-key. Returns the exit code. */
export function runCli(argv: readonly string[], env: Env): Promise<number> {
  return runCliWith(argv, env, processIo);
}
