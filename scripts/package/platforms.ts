// The platform table of the field zip (docs/DELIVERY-BRIEF.md 1, 2): what is downloaded for each platform and where
// its executables sit once unpacked. Pure data, unit-tested; main.ts and the launcher read the same paths.

export const PLATFORMS = ["darwin-arm64", "win-x64", "linux-x64"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const NODE_VERSION = "24.18.0";
/** The image tag of compose/podman-compose.yml (a unit test keeps them equal), the same for every platform. */
export const NEO4J_VERSION = "5.26.30";
export const JRE_MAJOR = 21;
/** The only CodeGraph the adapter reads (DESIGN.md 8.1). */
export const CODEGRAPH_VERSION = "1.6.2";

export interface PlatformSpec {
  platform: Platform;
  windows: boolean;
  /** Archive name under https://nodejs.org/dist/v<NODE_VERSION>/, and its top directory. */
  nodeArchive: string;
  nodeTopDir: string;
  /** Path of the node executable inside the archive's top directory, and inside runtime/node of the zip. */
  nodeBinary: string;
  /** Adoptium API names. */
  adoptiumOs: "mac" | "windows" | "linux";
  adoptiumArch: "aarch64" | "x64";
  /** Neo4j Community archive under https://dist.neo4j.org/. */
  neo4jArchive: string;
  /** The optional dependency of @colbymchenry/codegraph that carries the binary and its runtime. */
  codegraphPackage: string;
  /** Path of java inside runtime/jre. */
  javaBinary: string;
}

export function platformSpec(platform: Platform): PlatformSpec {
  switch (platform) {
    case "darwin-arm64":
      return {
        platform,
        windows: false,
        nodeArchive: `node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
        nodeTopDir: `node-v${NODE_VERSION}-darwin-arm64`,
        nodeBinary: "bin/node",
        adoptiumOs: "mac",
        adoptiumArch: "aarch64",
        neo4jArchive: `neo4j-community-${NEO4J_VERSION}-unix.tar.gz`,
        codegraphPackage: "@colbymchenry/codegraph-darwin-arm64",
        javaBinary: "bin/java",
      };
    case "linux-x64":
      return {
        platform,
        windows: false,
        nodeArchive: `node-v${NODE_VERSION}-linux-x64.tar.gz`,
        nodeTopDir: `node-v${NODE_VERSION}-linux-x64`,
        nodeBinary: "bin/node",
        adoptiumOs: "linux",
        adoptiumArch: "x64",
        neo4jArchive: `neo4j-community-${NEO4J_VERSION}-unix.tar.gz`,
        codegraphPackage: "@colbymchenry/codegraph-linux-x64",
        javaBinary: "bin/java",
      };
    case "win-x64":
      return {
        platform,
        windows: true,
        nodeArchive: `node-v${NODE_VERSION}-win-x64.zip`,
        nodeTopDir: `node-v${NODE_VERSION}-win-x64`,
        nodeBinary: "node.exe",
        adoptiumOs: "windows",
        adoptiumArch: "x64",
        neo4jArchive: `neo4j-community-${NEO4J_VERSION}-windows.zip`,
        codegraphPackage: "@colbymchenry/codegraph-win32-x64",
        javaBinary: "bin/java.exe",
      };
  }
}

export function isPlatform(value: string): value is Platform {
  return (PLATFORMS as readonly string[]).includes(value);
}

/** The platform of the machine running the build, when it is one of the table. */
export function hostPlatform(): Platform | null {
  const key = `${process.platform}-${process.arch}`;
  if (key === "darwin-arm64") return "darwin-arm64";
  if (key === "win32-x64") return "win-x64";
  if (key === "linux-x64") return "linux-x64";
  return null;
}
