// Rows that read the same in one list are told apart by the file they come from.
import type { ReactNode } from "react";
import { SECONDARY } from "../ui/text.tsx";

export interface Named {
  /** What the row says. */
  said: string;
  file: string | null;
  line?: number | null | undefined;
}

/**
 * For each row, what to add: nothing when no other says the same; else the end of its path, as long as it takes for
 * two files to differ; the line as well when several are in one file.
 */
export function apart(rows: readonly Named[]): (string | null)[] {
  const same = new Map<string, Named[]>();
  for (const r of rows) same.set(r.said, [...(same.get(r.said) ?? []), r]);
  return rows.map((r) => {
    const group = same.get(r.said) as Named[];
    if (group.length < 2 || r.file === null) return null;
    const files = [...new Set(group.flatMap((x) => (x.file === null ? [] : [x.file])))];
    const end = (file: string, n: number) => file.split("/").slice(-n).join("/");
    let n = 1;
    while (n < r.file.split("/").length && files.some((f) => f !== r.file && end(f, n) === end(r.file as string, n)))
      n++;
    const twins = group.filter((x) => x.file === r.file);
    const line = twins.length > 1 && r.line != null && new Set(twins.map((x) => x.line)).size > 1;
    // nothing known sets them apart
    if (files.length < 2 && !line) return null;
    return `${end(r.file, n)}${line ? `, ligne ${r.line}` : ""}`;
  });
}

/** A name, and under it the file that sets it apart. */
export const Told = ({ name, where }: { name: ReactNode; where: string | null | undefined }) =>
  where == null ? (
    name
  ) : (
    <>
      {name}{" "}
      <span
        style={{
          display: "block",
          fontSize: 11,
          color: SECONDARY,
          overflow: "hidden",
          textOverflow: "ellipsis",
          // too long, a path is cut at its start: its end sets it apart
          direction: "rtl",
          textAlign: "left",
        }}
      >
        <bdi>{where}</bdi>
      </span>
    </>
  );

/** The neighbours of one packet, each with what sets it apart. */
export function told<T extends { name: string; file: string | null; line?: number | null }>(
  rows: readonly T[],
): (readonly [T, string | null])[] {
  const where = apart(rows.map((n) => ({ said: n.name, file: n.file, line: n.line })));
  return rows.map((n, i) => [n, where[i] ?? null]);
}
