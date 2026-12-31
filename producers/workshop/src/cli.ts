// CLI of the workshop producer (src/main.ts). A session is prepared and filled locally (open, question, answer,
// note, show), then closed into a batch of submissions sent in order (close). The agents list the open notes of an
// application (notes, reader key); the consultant closes one with the person key once the agent's delta is applied
// (handle). docs/FOUNDATIONS-BRIEF.md 1.ter, docs/DECISIONS.md 11.7, producers/workshop/README.md.
import { fileURLToPath } from "node:url";
import {
  configFromEnv,
  createClient,
  diffSummary,
  type McpCallClient,
  validationLines,
} from "@kanopai/producer-functional";
import type { DeltaItem, ElementView, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import {
  addNote,
  addQuestion,
  answerQuestion,
  type BatchOptions,
  type CloseOutcome,
  closeSession,
  type McpCall,
  type Nature,
  openSession,
  parseElementRef,
  QUESTION_KINDS,
  type QuestionKind,
  recap,
  type SendHooks,
  type SendSettings,
  type Session,
  SessionInputError,
  sendSubmission,
  sessionUri,
  workshopGraph,
} from "@kanopai/workshop-session";
import { loadSession, nextSessionNumber, readPending, saveSession } from "./files.ts";

export const EXIT = { ok: 0, failure: 1, invalid: 2, pendingReview: 3, unreadableInput: 4 } as const;

/** Default session root: producers/workshop/runs/ (git-ignored: sessions hold the client's questions and answers). */
export const RUNS = fileURLToPath(new URL("../runs/", import.meta.url));

const USAGE = `usage: kanopai-workshop <command> ...
  open <application> <title> --expert <name> --audience business|technical|governance [--from <pending.json>]
       [--date YYYY-MM-DD]          create runs/<application>/<application>-<date>-<n>.json, with one question per
                                    pending decision of the file (a JSON array, or {items: [...]}); its kind is
                                    derived: a re-asked workshop question is open, an element in contradiction an
                                    arbitration, anything else a validation
  question <session> <element ref|-> <text> [--nature question_to_ask|material_to_provide|agent_work|governance_decision]
       [--kind open|validation|arbitration]   validation by default
  answer <session> <q id> <answer> [text] [--confirms] [--code-side supports|contradicts]
                                    the answers of the question's kind:
                                    open: answer <text> [--confirms] | unknown | not_applicable (Sans objet, no note)
                                    validation: yes | no <correction> | unknown | free <text>
                                    arbitration: code_right [text] | expert_right <text> | unknown; --code-side says
                                    where the code's evidence is (default supports: the code asserts the element)
  note <session> <text> [--on <element ref>] [--question <q id>]
  show <session>                     the recap of the session
  close <session> [--cite-submission <id> | --no-evidence] [--dry-run]
                                     one submission on workshop/<application> (re-asked questions leave the queue),
                                     then one evidence submission per graph touched by a yes, a confirming open answer
                                     or an arbitration (human evidence; an arbitration overrules the other side, read
                                     with get_evidence); stops at the first failure or submission waiting for review,
                                     and resumes there when run again after the steward's decision; --dry-run
                                     validates the batch only
  notes <application>                the open notes of workshop/<application> (find_elements, reader key)
  handle <application> <note key> <text>   re-send the note whole with state handled (a delta); the consultant runs it
                                     with the person key once the agent's delta is applied (auto-approved)
<session> is a session id (pilot-2026-10-15-1) or the path of its file. An element ref is <graph>::<key>
(process/pilot::task:settlement-stock-order/book-settlement), <graph>::id=<kernel id>, or - for none.
environment: KANOPAI_MCP_URL (http://localhost:3000/mcp); KANOPAI_API_KEY (close and handle: the consultant's person
  key, who signs the human evidence and closes the notes); KANOPAI_KEY_READER for notes (KANOPAI_API_KEY overrides it);
  ON_BEHALF_OF; CHUNK_SIZE, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS as for producers/functional; RUNS_DIR (the
  session root, default producers/workshop/runs)
exit codes: 0 done or applied, 2 validation errors or invalid, 3 pending_review (a "no" introduces a contradiction:
  a second person reviews, the batch waits), 4 session, pending or element ref unreadable, 1 anything else`;

type Env = Readonly<Record<string, string | undefined>>;
type Log = (m: string) => void;

const nonEmpty = (v: string | undefined) => (v === undefined || v.trim() === "" ? null : v.trim());

/** Positional arguments and --flags; the flags listed in `booleans` take no value. */
function parseArgs(argv: readonly string[], booleans: readonly string[] = []) {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith("--")) {
      const name = a.slice(2);
      if (booleans.includes(name)) flags[name] = true;
      else {
        const v = argv[i + 1];
        if (v === undefined) throw new Error(`--${name} needs a value`);
        flags[name] = v;
        i++;
      }
    } else positional.push(a);
  }
  const flag = (name: string) => (typeof flags[name] === "string" ? (flags[name] as string) : null);
  return { positional, flags, flag };
}

function need(positional: readonly string[], n: number, what: string): void {
  if (positional.length < n) throw new UsageError(`missing argument: ${what}`);
}

class UsageError extends Error {
  override name = "UsageError";
}

export function exitCodeOf(status: SubmissionStatus | string): number {
  if (status === "applied") return EXIT.ok;
  if (status === "pending_review") return EXIT.pendingReview;
  if (status === "invalid") return EXIT.invalid;
  return EXIT.failure;
}

const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------------------------
// Local commands

function local(command: string, argv: readonly string[], runs: string, log: Log): number {
  const now = new Date().toISOString();
  if (command === "open") {
    const { positional, flag } = parseArgs(argv);
    need(positional, 2, "<application> <title>");
    const [application, title] = positional as [string, string];
    const date = flag("date") ?? today();
    const from = flag("from");
    const s = openSession({
      application,
      title,
      expert: flag("expert") ?? "",
      audience: flag("audience") ?? "",
      date,
      n: nextSessionNumber(runs, application, date),
      ...(from === null ? {} : { pending: readPending(from) }),
    });
    log(`session ${s.id} opened: ${saveSession(runs, s)}`);
    for (const line of recap(s)) log(line);
    return EXIT.ok;
  }
  const { positional, flags, flag } = parseArgs(argv, ["confirms"]);
  need(positional, 1, "<session>");
  const s = loadSession(runs, positional[0] as string);
  if (command === "question") {
    need(positional, 3, "<session> <element ref|-> <text>");
    const kind = flag("kind") ?? "validation";
    if (!(QUESTION_KINDS as readonly string[]).includes(kind))
      throw new UsageError(`--kind must be one of ${QUESTION_KINDS.join(", ")}`);
    const q = addQuestion(
      s,
      parseElementRef(positional[1] as string),
      positional.slice(2).join(" "),
      (flag("nature") ?? "question_to_ask") as Nature,
      null,
      { kind: kind as QuestionKind },
    );
    saveSession(runs, s);
    log(`${q.id} (${q.kind}) added to ${s.id}`);
  } else if (command === "answer") {
    need(positional, 3, "<session> <q id> <answer> [text]");
    const side = flag("code-side");
    if (side !== null && side !== "supports" && side !== "contradicts")
      throw new UsageError("--code-side must be supports or contradicts");
    const a = answerQuestion(s, positional[1] as string, positional[2] as string, positional.slice(3).join(" "), now, {
      confirms: flags.confirms === true,
      ...(side === null ? {} : { codeSide: side }),
    });
    saveSession(runs, s);
    const how = a.choice === a.verdict ? a.verdict : `${a.choice} (${a.verdict})`;
    log(
      `${positional[1]} answered ${how}${a.confirms ? ", confirms the element" : ""}${a.note ? `, note ${a.note} opened` : ""}`,
    );
  } else if (command === "note") {
    need(positional, 2, "<session> <text>");
    const on = flag("on");
    const qid = flag("question")?.toLowerCase() ?? null;
    const n = addNote(s, positional.slice(1).join(" "), on === null ? null : parseElementRef(on), "follow_up", qid);
    saveSession(runs, s);
    log(`${n.id} added to ${s.id}`);
  } else {
    for (const line of recap(s)) log(line);
  }
  return EXIT.ok;
}

// ---------------------------------------------------------------------------------------------------------------
// close

/** The MCP call of the package over the SDK client, and the hooks that print what producers/functional prints. */
function sending(client: McpCallClient, c: ReturnType<typeof configFromEnv>, log: Log) {
  const call: McpCall = (tool, args) => client.call(tool, args);
  const settings: SendSettings = {
    chunkSize: c.chunkSize,
    timeoutSeconds: c.submissionTimeoutSeconds,
    pollSeconds: c.pollSeconds,
  };
  const hooks: SendHooks = {
    log,
    onValidated: (v) => {
      for (const line of validationLines(v)) log(line);
    },
    onSettled: (final) => {
      for (const line of diffSummary(final)) log(line);
    },
  };
  return { call, settings, hooks };
}

const OUTCOME_EXIT: Record<CloseOutcome, number> = {
  closed: EXIT.ok,
  valid: EXIT.ok,
  already_closed: EXIT.ok,
  pending_review: EXIT.pendingReview,
  invalid: EXIT.invalid,
  failed: EXIT.failure,
};

async function close(argv: readonly string[], runs: string, env: Env, log: Log): Promise<number> {
  const { positional, flags, flag } = parseArgs(argv, ["no-evidence", "dry-run"]);
  need(positional, 1, "<session>");
  const s: Session = loadSession(runs, positional[0] as string);
  const c = configFromEnv(env);
  if (c.apiKey === "") throw new Error("KANOPAI_API_KEY (the consultant's person key) is required by close");
  if (s.state === "closed") {
    log(`session ${s.id} is already closed`);
    for (const line of recap(s)) log(line);
    return EXIT.ok;
  }
  const dryRun = flags["dry-run"] === true;
  const options: BatchOptions = {
    citeSubmission: flag("cite-submission"),
    noEvidence: flags["no-evidence"] === true,
    onBehalfOf: c.onBehalfOf,
  };
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const { call, settings, hooks } = sending(client, c, log);
    const outcome = await closeSession(
      s,
      call,
      { options, dryRun, settings },
      { ...hooks, save: (x) => void saveSession(runs, x) },
    );
    const code = OUTCOME_EXIT[outcome];
    log(`== recap of ${s.id}${dryRun ? " (dry run: nothing submitted)" : ""}`);
    for (const b of s.batch)
      log(
        `${b.graph}: ${b.submission_id} ${b.status}${b.review_reasons.length > 0 ? ` (${b.review_reasons.join(", ")})` : ""}`,
      );
    if (code === EXIT.pendingReview)
      log(
        "pending_review: the session introduces a contradiction (a no); a second person (the steward) reviews it. The batch stops here: run close again after the decision (approved: the rest is sent; rejected: correct the answers first)",
      );
    if (code === EXIT.invalid || code === EXIT.failure)
      log("the batch stopped at the first failure; fix it and run close again: what was sent is not sent twice");
    if (outcome === "closed") log(`session ${s.id} closed`);
    return code;
  } finally {
    await client.close();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// notes (the agents), handle (the consultant, person key: auto-approved; with the agent's key the rewrite of a node
// another principal wrote waits for a review, removes_other_contributors)

async function openNotes(client: McpCallClient, graph: string): Promise<ElementView[]> {
  const out: ElementView[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.call("find_elements", {
      graph_id: graph,
      kind: "node",
      type: "note",
      attributes: { state: "open" },
      limit: 200,
      ...(cursor === undefined ? {} : { cursor }),
    });
    out.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined);
  return out;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

async function notes(argv: readonly string[], env: Env, log: Log): Promise<number> {
  const { positional } = parseArgs(argv);
  need(positional, 1, "<application>");
  const key = nonEmpty(env.KANOPAI_API_KEY) ?? nonEmpty(env.KANOPAI_KEY_READER);
  if (key === null) throw new Error("KANOPAI_KEY_READER (or KANOPAI_API_KEY) is required by notes");
  const client = await createClient(configFromEnv(env).mcpUrl, key);
  try {
    const graph = workshopGraph(positional[0] as string);
    const list = await openNotes(client, graph);
    log(`${graph}: ${list.length} open note${list.length === 1 ? "" : "s"}`);
    for (const n of list) {
      const a = n.attributes;
      const element = a.element_graph
        ? ` on ${str(a.element_graph)}::${str(a.element_key) || `id=${str(a.element_id)}`}`
        : "";
      const question = a.question_id ? ` (question ${str(a.question_id)})` : "";
      log(`${n.natural_key} [${str(a.reason)}]${element}${question}: ${str(a.text)}`);
    }
    return EXIT.ok;
  } finally {
    await client.close();
  }
}

async function handle(argv: readonly string[], env: Env, log: Log): Promise<number> {
  const { positional } = parseArgs(argv);
  need(positional, 3, "<application> <note key> <text>");
  const [application, noteKey] = positional as [string, string];
  const text = positional.slice(2).join(" ").trim();
  const c = configFromEnv(env);
  if (c.apiKey === "") throw new Error("KANOPAI_API_KEY is required by handle");
  const graph = workshopGraph(application);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const found = await client.call("find_elements", {
      graph_id: graph,
      kind: "node",
      type: "note",
      natural_key_prefix: noteKey,
      limit: 10,
    });
    const note = found.items.find((e) => e.natural_key === noteKey);
    if (note === undefined) throw new Error(`no note ${noteKey} in ${graph}`);
    if (note.attributes.state === "handled") {
      log(`${noteKey} is already handled`);
      return EXIT.ok;
    }
    const g = await client.call("get_graph", { graph_id: graph });
    const header: SubmissionHeader = {
      graph,
      ontology: `${g.ontology}@${g.ontology_version}`,
      title: `Handle workshop note ${noteKey}`,
      tool: { name: "kanopai-workshop", version: "0.1.0" },
      ...(c.onBehalfOf === null ? {} : { on_behalf_of: { person: c.onBehalfOf } }),
    };
    const items: DeltaItem[] = [
      {
        op: "upsert_node",
        key: noteKey,
        type: "note",
        attributes: { ...note.attributes, state: "handled", handled_text: text, handled_at: new Date().toISOString() },
        evidence: [
          {
            family: "inference",
            target: { uri: sessionUri(str(note.attributes.session)) },
            note: "Workshop note handled; the change itself is in its own submission on the element's graph.",
          },
        ],
      },
    ];
    const { call, settings, hooks } = sending(client, c, log);
    const r = await sendSubmission(call, { header, items }, settings, false, hooks);
    return exitCodeOf(r.status);
  } finally {
    await client.close();
  }
}

/** CLI entry (src/main.ts). Returns the exit code. */
export async function runCli(argv: readonly string[], env: Env): Promise<number> {
  const log: Log = (m) => console.log(m);
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return EXIT.ok;
  }
  const localCommands = ["open", "question", "answer", "note", "show"];
  const known = [...localCommands, "close", "notes", "handle"];
  if (command === undefined || !known.includes(command)) {
    console.error(command === undefined ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`);
    return EXIT.failure;
  }
  const runs = nonEmpty(env.RUNS_DIR) ?? RUNS;
  try {
    if (localCommands.includes(command)) return local(command, rest, runs, log);
    if (command === "close") return await close(rest, runs, env, log);
    if (command === "notes") return await notes(rest, env, log);
    return await handle(rest, env, log);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`error: ${message}`);
    if (e instanceof UsageError) console.error(USAGE);
    if (e instanceof SessionInputError) return EXIT.unreadableInput;
    return EXIT.failure;
  }
}
