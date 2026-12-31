// The file a SQL*Plus START, @ or @@ runs, from what is written after it.
import type { Store } from "./store.ts";

export type IncludePath = (from: string, written: string) => { path: string; exists: boolean; byName: boolean };

export function includePaths(db: Store["db"], schemaDir: string): IncludePath {
  const filesByLower = new Map<string, string>();
  for (const f of db.prepare("SELECT path FROM files ORDER BY ord").iterate() as Iterable<{ path: string }>)
    filesByLower.set(f.path.toLowerCase(), f.path);
  // ($PILOT_BASE and other variables are the DDL root).
  const byBaseName = new Map<string, string[]>();
  for (const p of filesByLower.values()) {
    const base = p.slice(p.lastIndexOf("/") + 1).toLowerCase();
    byBaseName.set(base, [...(byBaseName.get(base) ?? []), p]);
  }
  return (from, written) => {
    let w = written
      .replace(/\\/g, "/")
      .replace(/^["']|["';]+$/g, "")
      .replace(/^@+/, "");
    let roots: string[];
    const v = /^(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|%[A-Za-z_][A-Za-z0-9_]*%|&&?[A-Za-z_][A-Za-z0-9_]*\.?)\/?/.exec(w);
    if (v) {
      w = w.slice(v[0].length);
      roots = [schemaDir];
    } else {
      roots = [from.slice(0, from.lastIndexOf("/")), schemaDir];
    }
    const candidates: string[] = [];
    // An absolute path of another machine that runs through the DDL root (/srv/scm/V9_0/Bases/Dev/Tables/x.tab).
    const through = w.indexOf(`/${schemaDir}/`);
    if (w.startsWith("/") && through >= 0) {
      w = w.slice(through + schemaDir.length + 2);
      roots = [schemaDir];
    }
    for (const r of roots) {
      const p = normalizePath(`${r}/${w}`);
      candidates.push(p);
      if (!/\.[A-Za-z0-9]+$/.test(w)) candidates.push(`${p}.sql`);
    }
    for (const c of candidates) {
      const found = filesByLower.get(c.toLowerCase());
      if (found !== undefined) return { path: found, exists: true, byName: false };
    }
    // A variable other than the DDL root ($PILOT_SCRIPT): the only file of that name under the root.
    if (v) {
      const base = w.slice(w.lastIndexOf("/") + 1).toLowerCase();
      const same = byBaseName.get(base) ?? byBaseName.get(`${base}.sql`) ?? [];
      if (same.length === 1) return { path: same[0] as string, exists: true, byName: true };
    }
    return { path: candidates[0] ?? normalizePath(w), exists: false, byName: false };
  };
}

function normalizePath(p: string): string {
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}
