// Drivers, sessions and the query helpers every store function goes through.
import neo4j, { type Driver, type ManagedTransaction, type Record as Neo4jRecord, type Session } from "neo4j-driver";
import { toNeo4j, toPlain } from "./plain.ts";
import type { Store, StoreConfig } from "./types.ts";

type QueryRunner = Pick<ManagedTransaction, "run"> | Pick<Session, "run">;

let observer: ((query: string, params: Record<string, unknown>) => void) | null = null;

/** Test hook: sees every query the store runs, with its parameters (EXPLAIN tests). */
export function setQueryObserver(fn: ((query: string, params: Record<string, unknown>) => void) | null): void {
  observer = fn;
}

/** Runs one query with converted parameters and returns the raw records. */
export async function run(
  tx: QueryRunner,
  query: string,
  params: Record<string, unknown> = {},
): Promise<Neo4jRecord[]> {
  const p = toNeo4j(params) as Record<string, unknown>;
  observer?.(query, p);
  const result = await tx.run(query, p);
  return result.records;
}

/** First column of the first record, as a plain value. */
export async function runScalar(
  tx: QueryRunner,
  query: string,
  params: Record<string, unknown> = {},
): Promise<unknown> {
  const records = await run(tx, query, params);
  const first = records[0];
  return first === undefined ? null : toPlain(first.get(0));
}

const DRIVER_CONFIG = { userAgent: "kanopai-server/0.1", maxConnectionPoolSize: 20 } as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAuthError(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("Neo.ClientError.Security.");
}

/** Connects both drivers (the reader driver only after ensureReaderUser has run once, lazily). */
export async function connect(c: StoreConfig): Promise<Store> {
  const database = c.database ?? "neo4j";
  const retries = Math.max(1, c.connectRetries ?? 60);
  const delay = c.retryDelayMs ?? 2000;
  const writer = neo4j.driver(c.uri, neo4j.auth.basic(c.user, c.password), DRIVER_CONFIG);
  for (let attempt = 1; ; attempt++) {
    try {
      await writer.verifyConnectivity({ database });
      break;
    } catch (e) {
      // Retrying a refused password only locks the account (Neo4j counts failed attempts).
      if (isAuthError(e) || attempt >= retries) {
        await writer.close();
        const message = e instanceof Error ? e.message : String(e);
        throw new Error(`cannot connect to Neo4j at ${c.uri} as ${c.user} after ${attempt} attempt(s): ${message}`, {
          cause: e,
        });
      }
      await sleep(delay);
    }
  }
  let reader: Driver | null = null;
  return {
    writer,
    get reader(): Driver {
      reader ??= neo4j.driver(c.uri, neo4j.auth.basic(c.readerUser, c.readerPassword), DRIVER_CONFIG);
      return reader;
    },
    database,
    async close(): Promise<void> {
      await writer.close();
      if (reader !== null) await reader.close();
    },
  };
}

function readSession(s: Store, mode: "kernel" | "layer", fetchSize?: number): Session {
  const driver = mode === "kernel" ? s.writer : s.reader;
  return driver.session({
    database: s.database,
    defaultAccessMode: neo4j.session.READ,
    ...(fetchSize === undefined ? {} : { fetchSize }),
  });
}

async function withSession<T>(session: Session, work: (session: Session) => Promise<T>): Promise<T> {
  try {
    return await work(session);
  } finally {
    await session.close();
  }
}

/** Writer driver, READ access mode: the kernel's own lookups. */
export function readKernel<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T> {
  return withSession(readSession(s, "kernel"), (session) => session.executeRead(work));
}

/** Reader driver (kanopai_reader), READ access mode: every MCP read. */
export function readLayer<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T> {
  return withSession(readSession(s, "layer"), (session) => session.executeRead(work));
}

export function writeTx<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T> {
  const session = s.writer.session({ database: s.database, defaultAccessMode: neo4j.session.WRITE });
  return withSession(session, (sess) => sess.executeWrite(work));
}

/** Auto-commit write on the writer driver: schema commands and CALL { ... } IN TRANSACTIONS. */
export function writeAutoCommit<T>(
  s: Store,
  work: (session: Session) => Promise<T>,
  database: string = s.database,
): Promise<T> {
  return withSession(s.writer.session({ database, defaultAccessMode: neo4j.session.WRITE }), work);
}

/** Runs one query and returns plain records (neo4j Integer -> number, temporal -> ISO string). */
export async function runRead(
  s: Store,
  mode: "kernel" | "layer",
  query: string,
  params: Record<string, unknown> = {},
): Promise<Record<string, unknown>[]> {
  const work = async (tx: ManagedTransaction) => {
    const records = await run(tx, query, params);
    return records.map((r) => toPlain(r.toObject()) as Record<string, unknown>);
  };
  return mode === "kernel" ? readKernel(s, work) : readLayer(s, work);
}

/**
 * Streams the records of a read query with the driver's flow control: the result is pulled in batches of
 * fetchSize and paused while the consumer is behind, so memory stays constant whatever the result size.
 */
export async function* streamRecords(
  s: Store,
  query: string,
  params: Record<string, unknown> = {},
  fetchSize = 2000,
): AsyncGenerator<Neo4jRecord> {
  const session = readSession(s, "kernel", fetchSize);
  try {
    const p = toNeo4j(params) as Record<string, unknown>;
    observer?.(query, p);
    for await (const record of session.run(query, p)) yield record;
  } finally {
    await session.close();
  }
}

/** One operator of an EXPLAIN plan: its type without the "@neo4j" runtime suffix, its Details text, its children. */
export interface PlanOperator {
  operatorType: string;
  details: string;
  children: PlanOperator[];
}

interface DriverPlan {
  operatorType: string;
  arguments?: Record<string, unknown>;
  children?: DriverPlan[];
}

function planOperator(p: DriverPlan): PlanOperator {
  const details = p.arguments?.Details ?? p.arguments?.details;
  return {
    operatorType: String(p.operatorType).replace(/@.*$/, ""),
    details: typeof details === "string" ? details : details === undefined ? "" : String(toPlain(details)),
    children: (p.children ?? []).map(planOperator),
  };
}

/**
 * EXPLAIN of a read-layer query on the reader driver, READ access mode: the plan Neo4j would run, nothing executed
 * (run_view checks it before running a stored view). Null when Neo4j returns no plan.
 */
export async function explainLayer(
  s: Store,
  query: string,
  params: Record<string, unknown> = {},
): Promise<PlanOperator | null> {
  return readLayer(s, async (tx) => {
    const p = toNeo4j(params) as Record<string, unknown>;
    observer?.(`EXPLAIN ${query}`, p);
    const result = await tx.run(`EXPLAIN ${query}`, p);
    const plan = result.summary.plan;
    return plan ? planOperator(plan as unknown as DriverPlan) : null;
  });
}

/**
 * A value of a stored view's result, as plain JSON: integers become numbers, temporals ISO strings, and graph values
 * tagged objects that keep what run_view needs to build element references (the endpoints of a relationship are named
 * by their Neo4j element ids, resolved against the nodes of the result).
 */
export type LayerValue =
  | null
  | boolean
  | number
  | string
  | LayerValue[]
  | { $node: { element_id: string; props: Record<string, unknown> } }
  | { $rel: { element_id: string; type: string; start: string; end: string; props: Record<string, unknown> } }
  | { $path: LayerValue[] }
  | { [key: string]: LayerValue };

function layerValue(value: unknown): LayerValue {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return value as LayerValue;
  if (neo4j.isNode(value)) {
    return { $node: { element_id: value.elementId, props: toPlain(value.properties) as Record<string, unknown> } };
  }
  if (neo4j.isRelationship(value)) {
    return {
      $rel: {
        element_id: value.elementId,
        type: value.type,
        start: value.startNodeElementId,
        end: value.endNodeElementId,
        props: toPlain(value.properties) as Record<string, unknown>,
      },
    };
  }
  if (neo4j.isPath(value)) {
    const out: LayerValue[] = [layerValue(value.start)];
    for (const seg of value.segments) out.push(layerValue(seg.relationship), layerValue(seg.end));
    return { $path: out };
  }
  if (Array.isArray(value)) return value.map(layerValue);
  if (neo4j.isInt(value) || !(value.constructor === Object || value.constructor === undefined)) {
    return toPlain(value) as LayerValue;
  }
  const out: Record<string, LayerValue> = {};
  for (const [k, v] of Object.entries(value)) out[k] = layerValue(v);
  return out;
}

export interface BoundedRows {
  columns: string[];
  rows: LayerValue[][];
  /** The result had a record past skip + take. */
  more: boolean;
}

/**
 * Runs a read-layer query in one read transaction on the reader driver with a transaction timeout, skips `skip`
 * records and keeps at most `take`; the rest of the result is discarded, never pulled.
 */
export async function runLayerBounded(
  s: Store,
  query: string,
  params: Record<string, unknown>,
  bounds: { timeoutMs: number; skip: number; take: number },
): Promise<BoundedRows> {
  const session = readSession(s, "layer", Math.min(bounds.skip + bounds.take + 1, 1000));
  return withSession(session, (sess) =>
    sess.executeRead(
      async (tx) => {
        const p = toNeo4j(params) as Record<string, unknown>;
        observer?.(query, p);
        const result = tx.run(query, p);
        const columns = await result.keys();
        const rows: LayerValue[][] = [];
        let seen = 0;
        let more = false;
        for await (const record of result) {
          seen++;
          if (seen <= bounds.skip) continue;
          if (rows.length === bounds.take) {
            more = true;
            break;
          }
          rows.push(columns.map((c) => layerValue(record.get(c))));
        }
        return { columns: [...columns], rows, more };
      },
      { timeout: bounds.timeoutMs },
    ),
  );
}
