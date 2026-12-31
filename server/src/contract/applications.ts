// Which application (or shared library) a file of a shared repository belongs to (decision 32.13, design L2.1).
//
// How a reader receives the map: the environment variable `APPLICATION_PATHS` (constant APPLICATION_PATHS_ENV) holds
// the text itself, a JSON object. The launcher computes it from the platform's landscape graph and sets it on every
// reader it starts (and the compose file passes it into the codegraph container). No file: the map of 80 parts is a
// few kilobytes, far under the 32 KB a Windows environment variable allows, and a variable crosses `podman run`
// without a mount.
//
// Format, one example with two applications and one library:
//
//   {"applications":{"order-service":["order-service/"],"shop-web":["web/"]},
//    "libraries":{"shop-common":{"paths":["common/"],"used_by":["order-service"]}}}
//
// - Paths are relative to the repository root. `\` is read as `/`, a leading `./` or `/` is dropped, a trailing `/`
//   is optional. "" or "." is the whole repository. Matching is case-sensitive and by whole segments: `order-service/`
//   never takes `order-service-ui/Foo.java`. A path may also name a single file.
// - Longest prefix wins, applications and libraries together. A nested part (a batch inside a service's folder) thus
//   takes its own files; the enclosing part keeps the rest.
// - A file under no part gets `{}`: the reader writes no attribute and `dependsOn` answers true for its links, as
//   today (folders such as old documentation are not parts and are not filtered).
// - A file of a library gets `{library: slug}`, never an application.
// - Slugs are JSON strings, so any character is allowed; nothing in the format is a separator.
// - No variable, an empty or blank one, or `{}`: an empty map. `applicationOf` answers `{}` and `dependsOn` answers
//   true for everything: the hub behaves exactly as before lot 2.
// - Strict: invalid JSON, a wrong shape, an empty slug, a slug that is both an application and a library, one path in
//   two parts, or a `used_by` naming no application throws. The launcher builds the text, so an error is a bug to see
//   at once, not a map to half-apply.

export const APPLICATION_PATHS_ENV = "APPLICATION_PATHS";

export interface ApplicationPart {
  slug: string;
  kind: "application" | "library";
  /** Normalised: no leading or trailing slash, "" for the whole repository. */
  paths: string[];
  /** For a library: the applications the survey saw using it. Information only, `dependsOn` does not use it. */
  usedBy: string[];
}

export interface ApplicationPaths {
  parts: ApplicationPart[];
}

export interface Attribution {
  application?: string;
  library?: string;
}

export function normalisePath(path: string): string {
  let p = path.replaceAll("\\", "/").replace(/\/{2,}/g, "/");
  while (p.startsWith("./")) p = p.slice(2);
  p = p.replace(/^\/+/, "").replace(/\/+$/, "");
  return p === "." ? "" : p;
}

function isUnder(file: string, prefix: string): boolean {
  return prefix === "" || file === prefix || file.startsWith(`${prefix}/`);
}

function fail(message: string): never {
  throw new Error(`${APPLICATION_PATHS_ENV}: ${message}`);
}

function stringList(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) fail(`${where} must be an array of strings`);
  return value as string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseApplicationPaths(text: string | undefined): ApplicationPaths {
  if (text === undefined || text.trim() === "") return { parts: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    fail(`not valid JSON (${(error as Error).message})`);
  }
  if (!isObject(raw)) fail("must be a JSON object");
  const apps = raw.applications ?? {};
  const libs = raw.libraries ?? {};
  if (!isObject(apps)) fail("`applications` must be an object of slug -> paths");
  if (!isObject(libs)) fail("`libraries` must be an object of slug -> {paths, used_by}");

  const parts: ApplicationPart[] = [];
  for (const [slug, paths] of Object.entries(apps)) {
    if (slug === "") fail("an application has an empty slug");
    parts.push({
      slug,
      kind: "application",
      paths: stringList(paths, `applications.${slug}`).map(normalisePath),
      usedBy: [],
    });
  }
  for (const [slug, lib] of Object.entries(libs)) {
    if (slug === "") fail("a library has an empty slug");
    if (slug in apps) fail(`"${slug}" is both an application and a library`);
    if (!isObject(lib)) fail(`libraries.${slug} must be an object {paths, used_by}`);
    const usedBy = stringList(lib.used_by ?? [], `libraries.${slug}.used_by`);
    for (const user of usedBy) {
      if (!(user in apps)) fail(`libraries.${slug}.used_by names "${user}", which is not an application`);
    }
    parts.push({
      slug,
      kind: "library",
      paths: stringList(lib.paths, `libraries.${slug}.paths`).map(normalisePath),
      usedBy,
    });
  }

  const owner = new Map<string, string>();
  for (const part of parts) {
    for (const path of part.paths) {
      const other = owner.get(path);
      if (other !== undefined && other !== part.slug) fail(`path "${path}" is in both "${other}" and "${part.slug}"`);
      owner.set(path, part.slug);
    }
  }
  return { parts };
}

/** The part holding a file: the longest of the parts' paths it lies under, or undefined. */
export function partOf(path: string, map: ApplicationPaths): ApplicationPart | undefined {
  const file = normalisePath(path);
  let best: ApplicationPart | undefined;
  let bestLength = -1;
  for (const part of map.parts) {
    for (const prefix of part.paths) {
      if (prefix.length > bestLength && isUnder(file, prefix)) {
        best = part;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

export function applicationOf(path: string, map: ApplicationPaths): Attribution {
  const part = partOf(path, map);
  if (part === undefined) return {};
  return part.kind === "application" ? { application: part.slug } : { library: part.slug };
}

function nested(a: ApplicationPart, b: ApplicationPart): boolean {
  return a.paths.some((pa) => b.paths.some((pb) => isUnder(pa, pb) || isUnder(pb, pa)));
}

/**
 * Whether code in file `from` may really reach code in file `to`, as a build of `from`'s part alone would see it.
 * False only for: two applications that are not nested in one another, or a library reaching into an application.
 * Anything may reach a library, listed in its `used_by` or not: the list comes from a survey that may have missed a
 * user, and cutting a real link costs more than keeping one. A file under no part, or an empty map, gives true.
 */
export function dependsOn(from: string, to: string, map: ApplicationPaths): boolean {
  const source = partOf(from, map);
  const target = partOf(to, map);
  return source === undefined || target === undefined || partDependsOn(source, target);
}

/** dependsOn for two parts already found (a reader that classifies its files once). */
export function partDependsOn(source: ApplicationPart, target: ApplicationPart): boolean {
  return source === target || nested(source, target) || target.kind === "library";
}
