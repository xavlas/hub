// The CLI keeps a session in a local file until its closure: runs/<application>/<session id>.json under
// producers/workshop (git-ignored: it holds the client's questions and answers). The session itself (shape and
// operations) is @kanopai/workshop-session; this module only reads and writes the files.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  nextSessionNumber as nextNumber,
  type PendingDecisionInput,
  parsePending,
  parseSession,
  type Session,
  SessionInputError,
} from "@kanopai/workshop-session";

export function sessionPath(runs: string, application: string, sid: string): string {
  return join(runs, application, `${sid}.json`);
}

/** Next n of <application>-<date>-<n> among the session files of that application. */
export function nextSessionNumber(runs: string, application: string, date: string): number {
  const dir = join(runs, application);
  if (!existsSync(dir)) return 1;
  const ids = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length));
  return nextNumber(ids, application, date);
}

export function saveSession(runs: string, s: Session): string {
  const path = sessionPath(runs, s.application, s.id);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(s, null, 2)}\n`);
  renameSync(tmp, path);
  return path;
}

/** A session by id (searched under every application of runs/) or by the path of its file. */
export function loadSession(runs: string, ref: string): Session {
  let path = ref;
  if (!ref.endsWith(".json")) {
    const found = existsSync(runs)
      ? readdirSync(runs)
          .map((app) => join(runs, app, `${ref}.json`))
          .filter((p) => existsSync(p))
      : [];
    if (found.length === 0) throw new SessionInputError(`no session ${ref} under ${runs}`);
    path = found[0] as string;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new SessionInputError(`cannot read the session file ${path}: ${(e as Error).message}`);
  }
  return parseSession(parsed, path);
}

/** Reads `open --from`: the file of a selection of pending decisions (parsePending). */
export function readPending(path: string): PendingDecisionInput[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new SessionInputError(`cannot read the pending decisions file ${path}: ${(e as Error).message}`);
  }
  return parsePending(parsed, path);
}
