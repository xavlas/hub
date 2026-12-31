// The entity accesses declared in OFBiz XML: the <entity-one> and <entity-condition> actions of the widget files, and in
// the service definitions the entity-auto engine (the service is the create, update or delete of its entity) and the
// <auto-attributes entity-name> (the entity's fields are the service's parameters, no statement runs).
import { type Call, ENTITY_NAME, type Operation } from "./calls.ts";

import { lineAt, lineStartsOf } from "./strip.ts";

export interface XmlAccesses {
  calls: Call[];
  /** Entity-auto services that name no entity, and names that are not entity names (an expression). */
  unreadable: number;
}

function blankXmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n\r]/g, " "));
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m === null ? null : (m[1] ?? m[2] ?? "");
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function readWidgetActions(xml: string): XmlAccesses {
  const text = blankXmlComments(xml);
  const starts = lineStartsOf(text);
  const out: XmlAccesses = { calls: [], unreadable: 0 };
  for (const m of text.matchAll(/<(entity-one|entity-condition)(?=[\s/>])[^>]*>/g)) {
    const entity = attr(m[0], "entity-name");
    if (entity === null || !ENTITY_NAME.test(entity)) {
      out.unreadable++;
      continue;
    }
    out.calls.push({
      form: m[1] as string,
      entity,
      usage: "read",
      operations: ["select"],
      line: lineAt(starts, m.index),
      statement: oneLine(m[0]),
    });
  }
  return out;
}

const ENTITY_AUTO_OPERATIONS: Record<string, Operation[]> = {
  create: ["insert"],
  update: ["update"],
  delete: ["delete"],
  createOrStore: ["insert", "update"],
  // expire sets the thru date of the record, remove deletes it.
  expire: ["update"],
  remove: ["delete"],
};

export function readServiceAccesses(xml: string): XmlAccesses {
  const text = blankXmlComments(xml);
  const starts = lineStartsOf(text);
  const out: XmlAccesses = { calls: [], unreadable: 0 };
  for (const m of text.matchAll(/<service(?=[\s/>])([^>]*?)(\/?)>/g)) {
    const tag = m[0];
    const close = m[2] === "/" ? m.index + tag.length : text.indexOf("</service>", m.index + tag.length);
    const block = text.slice(m.index, close < 0 ? text.length : close);
    const autos: { entity: string | null; at: number }[] = [];
    for (const a of block.matchAll(/<auto-attributes\b[^>]*>/g)) {
      autos.push({ entity: attr(a[0], "entity-name"), at: m.index + a.index });
    }
    if (attr(tag, "engine") === "entity-auto") {
      const named = attr(tag, "default-entity-name") ?? autos.find((a) => a.entity !== null)?.entity ?? null;
      const invoke = attr(tag, "invoke") ?? "";
      const operations = ENTITY_AUTO_OPERATIONS[invoke];
      if (named === null || !ENTITY_NAME.test(named) || operations === undefined) out.unreadable++;
      else {
        out.calls.push({
          form: "entity-auto",
          entity: named,
          usage: "write",
          operations,
          line: lineAt(starts, m.index),
          statement: oneLine(tag),
        });
      }
    }
    for (const a of autos) {
      // Without entity-name, auto-attributes takes the service's default-entity-name.
      const entity = a.entity ?? attr(tag, "default-entity-name");
      if (entity === null || !ENTITY_NAME.test(entity)) {
        out.unreadable++;
        continue;
      }
      const tagText = /<auto-attributes\b[^>]*>/.exec(text.slice(a.at))?.[0] ?? "";
      out.calls.push({
        form: "auto-attributes",
        entity,
        usage: "shape",
        operations: [],
        line: lineAt(starts, a.at),
        statement: oneLine(tagText),
      });
    }
  }
  return out;
}
