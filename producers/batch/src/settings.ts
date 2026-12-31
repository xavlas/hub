// The Spring configuration files of the repository (application*.yml, *.yaml, *.properties, bootstrap*), flattened to
// dotted keys, and the resolution of a ${key:default} placeholder from the files of the caller's module.
import { parseAllDocuments } from "yaml";

export interface SettingsFile {
  path: string;
  /** Directory the file configures: the part of its path before src/main/resources, else its own directory. */
  module: string;
  values: Map<string, string>;
}

export const isSettingsFile = (path: string): boolean =>
  /(^|\/)(application|bootstrap)([-.][\w.-]*)?\.(ya?ml|properties)$/.test(path);

export function moduleOf(path: string): string {
  for (const marker of ["/src/main/", "/src/test/"]) {
    const i = `/${path}`.indexOf(marker);
    if (i >= 0) return path.slice(0, Math.max(0, i - 1));
  }
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

function flatten(value: unknown, prefix: string, out: Map<string, string>): void {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      flatten(v, `${prefix}[${i}]`, out);
    });
    if (value.every((v) => typeof v !== "object")) out.set(prefix, value.join(","));
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      flatten(v, prefix === "" ? k : `${prefix}.${k}`, out);
    return;
  }
  if (!out.has(prefix)) out.set(prefix, String(value));
}

export function readSettings(path: string, text: string): SettingsFile {
  const values = new Map<string, string>();
  if (path.endsWith(".properties")) {
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line === "" || line.startsWith("#") || line.startsWith("!")) continue;
      const m = /^([^=:\s]+)\s*[=:\s]\s*(.*)$/.exec(line);
      if (m && !values.has(m[1] as string)) values.set(m[1] as string, (m[2] as string).trim());
    }
  } else {
    // Profiles are separate documents: the first one (the default profile) wins for a key it holds.
    try {
      for (const doc of parseAllDocuments(text)) {
        if ("errors" in doc && doc.errors.length > 0) continue;
        flatten(doc.toJS(), "", values);
      }
    } catch {
      // An unreadable file holds no value; the placeholder that needed it stays unresolved and says so.
    }
  }
  return { path, module: moduleOf(path), values };
}

export interface Resolved {
  value: string;
  /** "file:key" of every placeholder read; "default" when a default after ':' was used. */
  sources: string[];
  usedDefault: boolean;
}

/** Placeholders resolved from the settings of the module of `from` (then of the repository root); null if one is missing. */
export function resolvePlaceholders(
  text: string,
  from: string,
  settings: readonly SettingsFile[],
  depth = 0,
): Resolved | null {
  if (depth > 5) return null;
  const module = moduleOf(from);
  const ordered = settings
    .filter((s) => s.module === module || s.module === "" || module.startsWith(`${s.module}/`))
    .sort((a, b) => b.module.length - a.module.length || (a.path < b.path ? -1 : 1));
  const sources: string[] = [];
  let usedDefault = false;
  let missing = false;
  const value = text.replace(/\$\{([^}:]+)(?::([^}]*))?\}/g, (_m, key: string, fallback: string | undefined) => {
    for (const s of ordered) {
      const v = s.values.get(key.trim());
      if (v !== undefined) {
        sources.push(`${s.path}:${key.trim()}`);
        const nested = /\$\{/.test(v) ? resolvePlaceholders(v, from, settings, depth + 1) : null;
        if (/\$\{/.test(v) && nested === null) missing = true;
        if (nested) sources.push(...nested.sources);
        return nested ? nested.value : v;
      }
    }
    if (fallback !== undefined) {
      usedDefault = true;
      return fallback;
    }
    missing = true;
    return "";
  });
  return missing || /\$\{|#\{/.test(value) ? null : { value, sources, usedDefault };
}
