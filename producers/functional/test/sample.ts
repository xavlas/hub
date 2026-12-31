// A small functional delta written the way an agent run writes one (the shapes of catalog/functional/1.0.0.yaml).
import { writeFileSync } from "node:fs";
import type { DeltaItem, SubmissionHeader } from "@kanopai/server/contract";

export const HEADER: SubmissionHeader = {
  graph: "functional/pilot",
  ontology: "functional@1.0.0",
  title: "SPEC900 read by an agent",
  scope: ["application:pilot"],
  tool: { name: "kanopai-functional", version: "0.1.0" },
};

const doc = (citation: string) => [
  { family: "document" as const, target: { element: { key: "document:SPEC900" } }, citation },
];

export const ITEMS: DeltaItem[] = [
  {
    op: "upsert_node",
    key: "document:SPEC900",
    type: "document",
    attributes: { reference: "SPEC900", title: "A test", version: "1.0", file_name: "SPEC900.docx" },
    evidence: doc("SPEC900.docx"),
  },
  {
    op: "upsert_node",
    key: "requirement:S_TEST_900_010",
    type: "requirement",
    attributes: { requirement_id: "S_TEST_900_010", description: "d", document: "SPEC900", section: "2.1" },
    evidence: doc("§2.1, S_TEST_900_010"),
  },
  {
    op: "upsert_node",
    key: "unresolved:column:BRANCH.NOPE",
    type: "unresolved_reference",
    attributes: { name: "BRANCH.NOPE", expected_kind: "column" },
    gap: { reason: "unresolved_target" },
    evidence: [{ family: "inference", target: { uri: "kanopai://search/database/pilot" }, note: "no match" }],
  },
  {
    op: "upsert_link",
    type: "document_part",
    source: { key: "document:SPEC900" },
    target: { key: "requirement:S_TEST_900_010" },
    evidence: doc("§2.1"),
  },
  {
    op: "upsert_link",
    type: "concerns",
    source: { key: "requirement:S_TEST_900_010" },
    target: { key: "column:CNTRY.CNTRY_INDI_SEPA", graph: "database/pilot" },
    attributes: { role: "cited" },
    evidence: doc("§2.1, S_TEST_900_010"),
  },
  {
    op: "upsert_link",
    type: "concerns",
    source: { key: "requirement:S_TEST_900_010" },
    target: { key: "unresolved:column:BRANCH.NOPE" },
    attributes: { role: "cited" },
    gap: { reason: "unresolved_target" },
    evidence: doc("§2.1, S_TEST_900_010"),
  },
];

export function writeDelta(path: string, items: DeltaItem[] = ITEMS, header: SubmissionHeader = HEADER): void {
  writeFileSync(path, `${[JSON.stringify({ header }), ...items.map((i) => JSON.stringify(i))].join("\n")}\n`);
}
