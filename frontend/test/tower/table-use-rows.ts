// Rows in the shape of view:table_use for an invented application of fourteen components: what the unit, page and
// browser tests of « Par domaine » read. Nothing here comes from a real application.
import type { ViewCell } from "@kanopai/server/contract";
import { nodeRef } from "./fake-tower.ts";

export const USE = [
  "layer",
  "element",
  "kind",
  "button",
  "screen",
  "screen_title",
  "screen_class",
  "screen_kind",
  "screen_file",
  "file",
  "part",
  "program",
  "through",
  "launchers",
  "place",
  "code",
  "confirmed",
  "operations",
  "writes",
  "may_write",
  "level",
  "total",
];

/** The folder of component `d`, as the fixtures of the large application declare it. */
export const folder = (d: number): string => `libs/d${d}`;

export interface ActionOf {
  id: string;
  domain?: number;
  button?: string | null;
  kind?: string;
  /** The screen's id; absent when no screen leads to this entry point. */
  screen?: string;
  title?: string | null;
  confirmed?: boolean;
  writes?: boolean;
  level?: string;
  /** How many jobs launch the program its path goes through, when it is to be confirmed. */
  launchers?: number;
}
export function action(a: ActionOf): ViewCell[] {
  const dir = folder(a.domain ?? 1);
  const key = `method:${dir}/${a.id}.cpp#${a.id}Dlg::OnRun`;
  return [
    "action",
    nodeRef("entry_point", `entry_point:${a.id}`, `${a.button ?? "ID_RUN"} (${a.id}Dlg::OnRun)`),
    a.kind ?? "windows_command",
    a.button === undefined ? "Save" : a.button,
    a.screen === undefined ? null : nodeRef("screen", `screen:${dir}/${a.screen}`, `${a.screen}Dlg`),
    a.title ?? null,
    a.screen === undefined ? null : `${a.screen}Dlg`,
    a.screen === undefined ? null : "dialog",
    a.screen === undefined ? null : `${dir}/${a.screen}.cpp`,
    `${dir}/${a.id}.cpp`,
    "depot",
    null,
    null,
    a.launchers ?? null,
    null,
    key,
    a.confirmed ?? true,
    [a.writes ? "update" : "select"],
    a.writes ?? false,
    false,
    a.level ?? "asserted",
    null,
  ];
}

export interface JobOf {
  id: string;
  label?: string;
  /** The component of its own program; absent for a job that only launches a shared one. */
  domain?: number;
  confirmed?: boolean;
  writes?: boolean;
  mayWrite?: boolean;
  /** The id of the job this one asks for. */
  through?: string;
  /** How many jobs launch its program, when it is to be confirmed. */
  launchers?: number;
}
export function job(j: JobOf): ViewCell[] {
  const own = j.domain === undefined ? null : `function:${folder(j.domain)}/${j.id}.cpp#main`;
  return [
    "job",
    nodeRef("start_point", `start_point:job:${j.id}`, j.label ?? `${j.id} (Nightly run ${j.id})`),
    "job",
    null,
    null,
    null,
    null,
    null,
    null,
    "batch/night.sql",
    "depot",
    own,
    j.through === undefined ? null : `start_point:job:${j.through}`,
    j.launchers ?? null,
    own,
    own,
    j.confirmed ?? own !== null,
    [j.writes ? "update" : "select"],
    j.writes ?? false,
    j.mayWrite ?? false,
    "asserted",
    null,
  ];
}

/** Every row with the number the hub counted, as the view gives it. */
export const withTotal = (rows: ViewCell[][], total = rows.length): ViewCell[][] =>
  rows.map((r) => [...r.slice(0, -1), total]);

/** 180 screens and 150 jobs confirmed in fourteen components, 80 and 150 through a shared program only. */
export function largeUse(): ViewCell[][] {
  const rows: ViewCell[][] = [];
  for (let i = 0; i < 300; i++) {
    const own = i < 150;
    rows.push(
      job({
        id: `NIGHTLY_STOCK_CONSOLIDATION_${i}`,
        label: `NIGHTLY_STOCK_${i} (Nightly consolidation of the stock movements, run ${i})`,
        ...(own || i < 200 ? { domain: 1 + ((i * i) % 14) } : {}),
        confirmed: own,
        writes: own && i % 5 < 2,
        ...(own && i % 7 === 0 ? { launchers: 5 } : {}),
      }),
    );
  }
  for (let s = 0; s < 260; s++)
    for (let b = 0; b <= s % 4; b++)
      rows.push(
        action({
          id: `StockMovementEntryAndControl${s}_${b}`,
          domain: 1 + ((s * s) % 14),
          button: b === 0 ? "Save the stock movement and print its delivery note" : `Open ${b}`,
          screen: `StockMovementEntryAndControlOfTheDay${s}`,
          title: s % 3 === 0 ? null : `Entry and control of the stock movements of the day, warehouse ${s}`,
          confirmed: s < 180,
          writes: s < 180 && b === 0 && s % 3 === 1,
          ...(s < 180 && s % 11 === 1 ? { launchers: 2 } : {}),
        }),
      );
  return withTotal(rows);
}
