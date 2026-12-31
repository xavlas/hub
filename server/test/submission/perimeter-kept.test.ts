// Decision 32.21 on the in-memory store: a partial perimeter another contributor declared survives a reader's re-read
// with keep_contributions; the declarer, or anyone, lifts it with a delta that declares the perimeter.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem, Perimeter, SubmissionHeader } from "../../src/contract/index.ts";
import { linkId } from "../../src/core/index.ts";
import type { GraphRecord } from "../../src/store/types.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeDb, fakeStore, resetFakeDb } from "./fake-store.ts";
import {
  contains,
  file,
  functionalHeader,
  implementsRule,
  method,
  methodKey,
  P,
  registry,
  rule,
  service,
  technicalHeader,
} from "./helpers.ts";
import { seedAnchors } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

const T = "technical/demo";
const F = "functional/demo";
const PATH = "checks.cpp";
const AGENT = { ...P.agent, write: { ...P.agent.write, graphs: [...P.agent.write.graphs, "technical/*"] } };
const READER = P.codegraph;

const LIMITED: Perimeter = {
  covers: "the java code of the demo repository",
  excludes: ["groovy and minilang code"],
  coverage: "partial",
};
const WHOLE: Perimeter = { covers: "the whole demo repository", coverage: "complete" };

let svc: SubmissionService;

beforeEach(async () => {
  resetFakeDb();
  svc = await service(fakeStore(), {
    principals: registry([...Object.values(P).filter((p) => p.id !== "agent"), AGENT]),
  });
  await seedAnchors(svc);
});

const reRead = (perimeter: Perimeter): SubmissionHeader => ({
  ...technicalHeader("re-read"),
  perimeter,
  keep_contributions: true,
});
const NOTE = { note: { family: "inference" as const, target: { uri: "kanopai://skill/correction" } } };
/** A delta to the technical graph without replace, declaring the given perimeter. */
function declare(perimeter: Perimeter): SubmissionHeader {
  const { replace_scope: _r, ...h } = technicalHeader("perimeter");
  return { ...h, perimeter, evidence_catalog: NOTE };
}

const reading: DeltaItem[] = [file(PATH), method(PATH, "Checks::amount", 10), contains(PATH, "Checks::amount")];
const touch: DeltaItem[] = [{ ...method(PATH, "Checks::amount", 10), evidence: [{ ref: "note" }] }];
const graphT = (): GraphRecord => fakeDb().graphs.get(T) as GraphRecord;
const ruleLink = () =>
  fakeDb().links.get(
    linkId(F, "implements", `implements_rule(${T}::${methodKey(PATH, "Checks::amount")}->rule:AMOUNT)`),
  )?.props ?? {};

async function settle(r: { id: string; status: string; diff_hash?: string | null }): Promise<void> {
  if (r.status === "pending_review") {
    await svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? "");
    await svc.idle();
  }
  expect((await svc.get(r.id)).status).toBe("applied");
}

/** The reader's first reading, a rule of the agent linked to its code, then the agent's limit on the reader's graph. */
async function agentLimited(): Promise<void> {
  await settle(await svc.submit(READER, reRead(WHOLE), reading));
  await settle(
    await svc.submit(AGENT, functionalHeader("rules"), [
      rule("AMOUNT"),
      implementsRule(PATH, "Checks::amount", "AMOUNT"),
    ]),
  );
  await settle(await svc.submit(AGENT, declare(LIMITED), touch));
  expect(graphT()).toMatchObject({ coverage: "partial", perimeter_by: "agent", contributors: ["agent", READER.id] });
}

describe("a declared perimeter survives re-reads (decision 32.21)", () => {
  it("keeps the perimeter of another contributor on a re-read with keep_contributions, and says so", async () => {
    await agentLimited();
    expect(ruleLink().partial_floor).toBe(true);
    const r = await svc.submit(READER, reRead(WHOLE), reading);
    await settle(r);
    expect(graphT()).toMatchObject({
      coverage: "partial",
      perimeter: { covers: LIMITED.covers, excludes: LIMITED.excludes },
      perimeter_by: "agent",
    });
    expect(r.diff?.validation.warnings).toBe(1);
    // The caps on the links that touch the graph do not flip.
    expect(ruleLink().partial_floor).toBe(true);
  });

  it("applies the header when the declarer is no longer a contributor", async () => {
    await agentLimited();
    graphT().perimeter_by = "gone";
    await settle(await svc.submit(READER, reRead(WHOLE), reading));
    expect(graphT()).toMatchObject({
      coverage: "complete",
      perimeter: { covers: WHOLE.covers },
      perimeter_by: READER.id,
    });
    expect(ruleLink().partial_floor).toBe(false);
  });

  it("keeps a perimeter of unknown declarer when the graph has another contributor", async () => {
    await agentLimited();
    delete graphT().perimeter_by;
    await settle(await svc.submit(READER, reRead(WHOLE), reading));
    expect(graphT()).toMatchObject({ coverage: "partial", perimeter: { covers: LIMITED.covers } });
    expect(graphT().perimeter_by).toBeUndefined();
  });

  it("applies the header on a perimeter of unknown declarer when the submitter is the only contributor", async () => {
    await settle(await svc.submit(READER, reRead(LIMITED), reading));
    delete graphT().perimeter_by;
    await settle(await svc.submit(READER, reRead(WHOLE), reading));
    expect(graphT()).toMatchObject({ coverage: "complete", perimeter_by: READER.id });
  });

  it("lets a reader return to complete from its own partial perimeter", async () => {
    await agentLimited();
    await settle(await svc.submit(AGENT, declare(WHOLE), touch));
    await settle(await svc.submit(READER, reRead(LIMITED), reading));
    expect(graphT()).toMatchObject({ coverage: "partial", perimeter_by: READER.id });
    const r = await svc.submit(READER, reRead(WHOLE), reading);
    await settle(r);
    expect(r.diff?.validation.warnings).toBe(0);
    expect(graphT()).toMatchObject({ coverage: "complete", perimeter_by: READER.id });
  });

  it("lifts the limit with a delta that declares the perimeter, whoever sends it", async () => {
    await agentLimited();
    await settle(await svc.submit(READER, declare(WHOLE), touch));
    expect(graphT()).toMatchObject({
      coverage: "complete",
      perimeter: { covers: WHOLE.covers },
      perimeter_by: READER.id,
    });
    expect(ruleLink().partial_floor).toBe(false);
  });
});
