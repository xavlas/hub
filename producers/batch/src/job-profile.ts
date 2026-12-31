// The profile of a job queue kept in database tables (JOB_QUEUE_PROFILE, a JSON file): the names one application gives
// to a mechanism that many back offices share. Nothing here is guessed: without a profile the reader reads no queue.
import { readFileSync } from "node:fs";

export interface RequestSetter {
  /** The method (or function) that receives the identifier of the job. */
  setter: string;
  /** Position of the identifier among its arguments. */
  argument: number;
  /** Classes of the request object: a receiver declared with another class is left out. Empty: any class. */
  classes: string[];
}

export interface JobQueueProfile {
  /** The queue table; with the job identifier it names the channel. */
  queueTable: string;
  requests: RequestSetter[];
  /** Methods that write the request to the queue: a request with none of them after it is a hypothesis. */
  saves: string[];
  jobTable: string;
  /** SQL scripts that load the job table, relative to the repository root. */
  jobScripts: string[];
  idColumn: string;
  labelColumn: string;
  commandColumn: string;
  /** Column order of the job table, for INSERT statements that name no column. */
  columnOrder: string[];
  /** Folders of the shell scripts; empty: every shell script of the repository. */
  shellDirs: string[];
  /** Variable of the folder of the deployed programs: a command under it is a program even without an extension. */
  binVariable: string;
  /** Scripts run once at start-up, whose commands stay up. */
  startupScripts: string[];
  /** Names of the entry function of a program, macros included. */
  entryPoints: string[];
}

type Json = Record<string, unknown>;
const KEYS = [
  "queue_table",
  "requests",
  "saves",
  "job_table",
  "job_scripts",
  "id_column",
  "label_column",
  "command_column",
  "column_order",
  "shell_dirs",
  "bin_variable",
  "startup_scripts",
  "entry_points",
];

const wrong = (what: string) => new Error(`the job queue profile is invalid: ${what}`);

function str(o: Json, key: string, fallback?: string): string {
  const v = o[key] ?? fallback;
  if (typeof v !== "string" || v.trim() === "") throw wrong(`${key} must be a non-empty string`);
  return v.trim();
}

function list(o: Json, key: string, fallback?: readonly string[]): string[] {
  const v = o[key] ?? fallback;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || x.trim() === ""))
    throw wrong(`${key} must be a list of non-empty strings`);
  return v.map((x: string) => x.trim());
}

const path = (p: string) => p.replace(/^\.?\/+|\/+$/g, "");

export function parseJobQueueProfile(value: unknown): JobQueueProfile {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw wrong("an object is expected");
  const o = value as Json;
  const unknown = Object.keys(o).filter((k) => !KEYS.includes(k));
  if (unknown.length > 0) throw wrong(`unknown ${unknown.join(", ")} (known: ${KEYS.join(", ")})`);
  if (!Array.isArray(o.requests) || o.requests.length === 0) throw wrong("requests must name at least one setter");
  const requests = o.requests.map((r: unknown): RequestSetter => {
    if (typeof r !== "object" || r === null) throw wrong("each of requests is an object with a setter");
    const e = r as Json;
    const argument = e.argument ?? 0;
    if (typeof argument !== "number" || !Number.isInteger(argument) || argument < 0)
      throw wrong("requests.argument must be a position, from 0");
    return { setter: str(e, "setter"), argument, classes: list(e, "classes", []) };
  });
  const jobScripts = list(o, "job_scripts").map(path);
  if (jobScripts.length === 0) throw wrong("job_scripts must name at least one SQL script");
  const idColumn = str(o, "id_column", "JOB_ID");
  const labelColumn = str(o, "label_column", "JOB_LABEL");
  const commandColumn = str(o, "command_column", "JOB_COMMAND");
  return {
    queueTable: str(o, "queue_table"),
    requests,
    saves: list(o, "saves", []),
    jobTable: str(o, "job_table"),
    jobScripts,
    idColumn,
    labelColumn,
    commandColumn,
    columnOrder: list(o, "column_order", [idColumn, labelColumn, commandColumn]),
    shellDirs: list(o, "shell_dirs", []).map(path),
    binVariable: str(o, "bin_variable", "BIN_DIR"),
    startupScripts: list(o, "startup_scripts", []).map(path),
    entryPoints: list(o, "entry_points", ["main", "wmain", "_tmain", "WinMain", "wWinMain", "_tWinMain"]),
  };
}

export function readJobQueueProfile(file: string): JobQueueProfile {
  return parseJobQueueProfile(JSON.parse(readFileSync(file, "utf8")));
}
