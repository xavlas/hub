// The session files of the CLI: the pending decisions file of open --from, save and load, the session numbers of a
// day. The session itself is tested in packages/workshop-session.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSession, SessionInputError } from "@kanopai/workshop-session";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadSession, nextSessionNumber, readPending, saveSession, sessionPath } from "../src/files.ts";

let runs: string;
beforeEach(() => {
  runs = mkdtempSync(join(tmpdir(), "kanopai-workshop-session-"));
});
afterEach(() => rmSync(runs, { recursive: true, force: true }));

describe("pending decisions file", () => {
  it("reads an array or {items}, and names the file in its errors", () => {
    const file = join(runs, "pending.json");
    const item = { element: { graph: "process/toyapp", key: "task:p/a" }, nature: "question_to_ask", reason: "r" };
    writeFileSync(file, JSON.stringify({ items: [item], next_cursor: null }));
    expect(readPending(file)).toEqual([{ ...item, kind: "validation" }]);
    writeFileSync(file, JSON.stringify([{ ...item, nature: "chat" }]));
    expect(() => readPending(file)).toThrow(`${file}: item 0: nature must be one of`);
    expect(() => readPending(join(runs, "nope.json"))).toThrow(SessionInputError);
  });
});

describe("session file", () => {
  it("saves, loads by id or path, and numbers the sessions of a day", () => {
    const s = openSession({
      application: "toyapp",
      title: "T",
      expert: "E",
      audience: "business",
      date: "2026-10-15",
      n: 1,
    });
    expect(saveSession(runs, s)).toBe(sessionPath(runs, "toyapp", s.id));
    expect(nextSessionNumber(runs, "toyapp", "2026-10-15")).toBe(2);
    expect(nextSessionNumber(runs, "toyapp", "2026-10-16")).toBe(1);
    expect(nextSessionNumber(runs, "other", "2026-10-15")).toBe(1);
    expect(loadSession(runs, s.id)).toEqual(s);
    expect(loadSession(runs, sessionPath(runs, "toyapp", s.id))).toEqual(s);
    expect(() => loadSession(runs, "toyapp-2026-10-15-9")).toThrow(SessionInputError);
    const bad = join(runs, "bad.json");
    writeFileSync(bad, JSON.stringify({ format: "other" }));
    expect(() => loadSession(runs, bad)).toThrow(`${bad} is not a kanopai-workshop-session/1 file`);
  });
});
