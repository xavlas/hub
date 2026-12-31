import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CODEGRAPH_VERSION, NEO4J_VERSION, NODE_VERSION, PLATFORMS, platformSpec } from "../platforms.ts";

describe("platform table", () => {
  it("names the downloads of each platform", () => {
    expect(PLATFORMS.map((p) => platformSpec(p))).toMatchObject([
      {
        platform: "darwin-arm64",
        windows: false,
        nodeArchive: `node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
        nodeBinary: "bin/node",
        adoptiumOs: "mac",
        adoptiumArch: "aarch64",
        neo4jArchive: `neo4j-community-${NEO4J_VERSION}-unix.tar.gz`,
        codegraphPackage: "@colbymchenry/codegraph-darwin-arm64",
        javaBinary: "bin/java",
      },
      {
        platform: "win-x64",
        windows: true,
        nodeArchive: `node-v${NODE_VERSION}-win-x64.zip`,
        nodeBinary: "node.exe",
        adoptiumOs: "windows",
        adoptiumArch: "x64",
        neo4jArchive: `neo4j-community-${NEO4J_VERSION}-windows.zip`,
        codegraphPackage: "@colbymchenry/codegraph-win32-x64",
        javaBinary: "bin/java.exe",
      },
      {
        platform: "linux-x64",
        windows: false,
        nodeArchive: `node-v${NODE_VERSION}-linux-x64.tar.gz`,
        adoptiumOs: "linux",
        adoptiumArch: "x64",
        neo4jArchive: `neo4j-community-${NEO4J_VERSION}-unix.tar.gz`,
        codegraphPackage: "@colbymchenry/codegraph-linux-x64",
      },
    ]);
  });

  it("pins the versions of the brief, Neo4j as in the compose file and Node as in the images", () => {
    const compose = readFileSync(new URL("../../../compose/podman-compose.yml", import.meta.url), "utf8");
    expect(compose).toContain(`neo4j:${NEO4J_VERSION}-community`);
    const server = readFileSync(new URL("../../../compose/server.Containerfile", import.meta.url), "utf8");
    expect(server).toContain(`node:${NODE_VERSION}-`);
    const codegraph = readFileSync(
      new URL("../../../compose/producer-codegraph.Containerfile", import.meta.url),
      "utf8",
    );
    expect(codegraph).toContain(`CODEGRAPH_VERSION=${CODEGRAPH_VERSION}`);
    expect(NEO4J_VERSION).toMatch(/^5\.26\.\d+$/);
  });
});
