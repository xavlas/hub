// The database graphs of the toy application, as producers/database keys them: the schema of
// fixtures/toy-webapp/db in database/toyapp, and the second schema (db-audit, owner AUDIT) in database/toyapp-audit.
import { DatabaseIndex, type DbNode } from "../src/hub.ts";

export const TOY_DATABASE_GRAPH = "database/toyapp";
export const TOY_AUDIT_GRAPH = "database/toyapp-audit";

const COLUMNS: Record<string, string[]> = {
  CUSTOMER: ["CUSTOMER_ID", "NAME", "IS_ACTIVE", "CREDIT_LIMIT"],
  ORDERS: ["ORDER_ID", "CUSTOMER_ID", "AMOUNT", "STATUS"],
  ORDER_LINE: ["ORDER_ID", "LINE_NO", "LABEL", "AMOUNT"],
};

const AUDIT_COLUMNS: Record<string, string[]> = {
  ORDER_AUDIT: ["AUDIT_ID", "ORDER_ID", "AT"],
};

function schemaNodes(
  graph: string,
  columns: Record<string, string[]>,
  others: readonly (readonly [string, string])[],
): DbNode[] {
  const n = (type: string, key: string): DbNode => ({ graph, key, type, gap: false, attributes: {} });
  return [
    ...Object.keys(columns).map((t) => n("table", `table:${t}`)),
    ...Object.entries(columns).flatMap(([t, cs]) => cs.map((c) => n("column", `column:${t}.${c}`))),
    ...others.map(([type, key]) => n(type, key)),
  ];
}

export function toyDatabaseNodes(): DbNode[] {
  return schemaNodes(TOY_DATABASE_GRAPH, COLUMNS, [
    ["sequence", "sequence:SEQ_ORDERS"],
    ["package", "package:PKG_ORDER"],
    ["procedure", "procedure:PKG_ORDER.RECALC"],
  ]);
}

/** The nodes of db-audit/schema.sql (a test in producers/database reads that file: the two stay in step). */
export function toyAuditNodes(): DbNode[] {
  return schemaNodes(TOY_AUDIT_GRAPH, AUDIT_COLUMNS, [["sequence", "sequence:SEQ_AUDIT"]]);
}

/** One schema: the first, as the scanner saw it before the second was loaded. */
export function toyDatabase(): DatabaseIndex {
  return new DatabaseIndex(TOY_DATABASE_GRAPH, toyDatabaseNodes());
}

/** Both schemas of the application, searched in id order. */
export function toyDatabases(): DatabaseIndex {
  return new DatabaseIndex([TOY_DATABASE_GRAPH, TOY_AUDIT_GRAPH], [...toyDatabaseNodes(), ...toyAuditNodes()]);
}
