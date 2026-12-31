import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type AppRoutes, SOURCE_MAX_LINES } from "../../src/mcp/app.ts";
import { type AppContext, createHttpServer, type ServerConfig } from "../../src/mcp/index.ts";
import { setLogSink } from "../../src/mcp/log.ts";
import { fakeContext } from "./fakes.ts";

let tmp: string;
let dist: string;
let root: string;
let outside: string;
const logs: string[] = [];
let previousSink: ReturnType<typeof setLogSink>;

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), "kanopai-app-"));
  dist = join(tmp, "dist");
  root = join(tmp, "source");
  outside = join(tmp, "outside");
  await mkdir(join(dist, "assets"), { recursive: true });
  await writeFile(join(dist, "index.html"), "<!doctype html><title>app</title>");
  await writeFile(join(dist, "assets", "main-abc123.js"), "console.log(1)");
  await writeFile(join(dist, "assets", "main-abc123.css"), "body{}");
  await mkdir(outside);
  await writeFile(join(outside, "secret.txt"), "TOPSECRET");
  await symlink(join(outside, "secret.txt"), join(dist, "leak.txt"));
  await mkdir(join(root, "src"), { recursive: true });
  const lines = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`);
  await writeFile(join(root, "src", "Billing.cpp"), `${lines.join("\n")}\n`);
  await writeFile(join(root, "src", "Legacy.c"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])); // "café" in Latin-1
  await symlink(join(outside, "secret.txt"), join(root, "src", "link.cpp"));
  previousSink = setLogSink((line) => logs.push(line));
});

afterAll(async () => {
  setLogSink(previousSink);
  await rm(tmp, { recursive: true, force: true });
});

const servers: Server[] = [];
afterEach(async () => {
  logs.length = 0;
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((resolve) => s.close(resolve));
  }
});

const KNOWN = new Set(["src/Billing.cpp", "src/Legacy.c", "src/link.cpp", "src/Gone.cpp"]);

async function start(config: Partial<ServerConfig>, routes: AppRoutes = {}): Promise<string> {
  const base = fakeContext();
  const ctx: AppContext = { ...base, config: { ...base.config, ...config } };
  const server = createHttpServer(ctx, { knownFile: async (path) => KNOWN.has(path), ...routes });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const AUTH = { authorization: "Bearer dev-operator-key" };

describe("static /app", () => {
  it("answers 503 with one line when the build is absent", async () => {
    const url = await start({ frontendDir: join(tmp, "nowhere") });
    const res = await fetch(`${url}/app`);
    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    expect((await res.text()).trim().split("\n")).toHaveLength(1);
  });

  it("serves index.html for /app and the routes of the single-page app, revalidated", async () => {
    const url = await start({ frontendDir: dist });
    for (const path of ["/app", "/app/", "/app/queue", "/app/workshop/s-1"]) {
      const res = await fetch(`${url}${path}`);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(res.headers.get("cache-control")).toBe("no-cache");
      expect(await res.text()).toContain("<title>app</title>");
    }
  });

  it("serves the assets with their content type and a long cache", async () => {
    const url = await start({ frontendDir: dist });
    const js = await fetch(`${url}/app/assets/main-abc123.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(js.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await js.text()).toBe("console.log(1)");
    const css = await fetch(`${url}/app/assets/main-abc123.css`);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    const head = await fetch(`${url}/app/assets/main-abc123.js`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  it("answers 404 for a missing file, a traversal and a symlink out of the build, 405 for POST", async () => {
    const url = await start({ frontendDir: dist });
    // %2e%2e is normalised by the URL parser before routing; an encoded slash reaches the route as "../".
    const paths = [
      "/app/assets/missing.js",
      "/app/%2e%2e/outside/secret.txt",
      "/app/..%2Foutside%2Fsecret.txt",
      "/app/assets%2F..%2F..%2Foutside%2Fsecret.txt",
      "/app/leak.txt",
      "/app/a%5Cb.js",
    ];
    for (const path of paths) {
      const res = await fetch(`${url}${path}`);
      expect(res.status, path).toBe(404);
      expect(await res.text()).not.toContain("TOPSECRET");
    }
    expect((await fetch(`${url}/app`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${url}/application`)).status).toBe(404);
  });
});

describe("GET /app/source", () => {
  it("authenticates like /mcp", async () => {
    const url = await start({ sourceRoot: root });
    for (const headers of [{}, { authorization: "Bearer wrong" }]) {
      const res = await fetch(`${url}/app/source?file=src/Billing.cpp`, { headers });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
    }
  });

  it("answers 404 when the source root is not configured", async () => {
    const url = await start({ sourceRoot: null });
    const res = await fetch(`${url}/app/source?file=src/Billing.cpp`, { headers: AUTH });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(/not configured/);
  });

  it("reads the asked lines, at most 60, and logs one line per call", async () => {
    const url = await start({ sourceRoot: root });
    const res = await fetch(`${url}/app/source?file=src/Billing.cpp&from=10&to=12`, { headers: AUTH });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      file: "src/Billing.cpp",
      from: 10,
      to: 12,
      lines: ["line 10", "line 11", "line 12"],
    });
    const wide = (await (
      await fetch(`${url}/app/source?file=src/Billing.cpp&from=100&to=400`, { headers: AUTH })
    ).json()) as { from: number; to: number; lines: string[] };
    expect(wide.lines).toHaveLength(SOURCE_MAX_LINES);
    expect(wide).toMatchObject({ from: 100, to: 159 });
    const tail = (await (await fetch(`${url}/app/source?file=src/Billing.cpp&from=195`, { headers: AUTH })).json()) as {
      to: number;
      lines: string[];
    };
    expect(tail).toMatchObject({ to: 200 });
    expect(tail.lines.at(-1)).toBe("line 200");
    const latin = (await (await fetch(`${url}/app/source?file=src/Legacy.c`, { headers: AUTH })).json()) as {
      lines: string[];
    };
    expect(latin.lines).toEqual(["café"]);
    const entries = logs.map((l) => JSON.parse(l) as { message: string; principal: string; status: number });
    expect(entries.filter((e) => e.message === "source excerpt")).toHaveLength(4);
    expect(entries[0]).toMatchObject({ principal: "operator", status: 200 });
  });

  it("refuses a path that escapes the root, before any lookup", async () => {
    const asked: string[] = [];
    const url = await start(
      { sourceRoot: root },
      {
        knownFile: async (p) => {
          asked.push(p);
          return true;
        },
      },
    );
    for (const file of [
      "../outside/secret.txt",
      "src/../../outside/secret.txt",
      "/etc/passwd",
      "./src/Billing.cpp",
      "src\\..\\x",
      "C:/x",
      "",
    ]) {
      const res = await fetch(`${url}/app/source?file=${encodeURIComponent(file)}`, { headers: AUTH });
      expect(res.status, file).toBe(400);
      expect(await res.text()).not.toContain("TOPSECRET");
    }
    expect(asked).toEqual([]);
  });

  it("refuses a symlink that leads out of the root", async () => {
    const url = await start({ sourceRoot: root });
    const res = await fetch(`${url}/app/source?file=src/link.cpp`, { headers: AUTH });
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain("TOPSECRET");
  });

  it("refuses a file that is not a file node of a technical graph, and one missing on disk", async () => {
    const url = await start({ sourceRoot: root });
    const unknown = await fetch(`${url}/app/source?file=src/Other.cpp`, { headers: AUTH });
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: { message: string } }).error.message).toMatch(/technical graph/);
    expect((await fetch(`${url}/app/source?file=src/Gone.cpp`, { headers: AUTH })).status).toBe(404);
  });

  it("refuses a bad line range", async () => {
    const url = await start({ sourceRoot: root });
    for (const q of ["from=0", "from=x", "from=10&to=5", "to=-1"]) {
      const res = await fetch(`${url}/app/source?file=src/Billing.cpp&${q}`, { headers: AUTH });
      expect(res.status, q).toBe(400);
    }
  });
});

describe("GET /app/branding", () => {
  it("is neutral when the file is absent", async () => {
    const url = await start({ brandingFile: join(tmp, "no-branding.yaml") });
    const res = await fetch(`${url}/app/branding`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ client_name: null, accent: null, logo_url: null });
    expect((await fetch(`${url}/app/branding/logo`)).status).toBe(404);
  });

  it("serves the configured file as JSON, and its logo", async () => {
    const dir = join(tmp, "branding");
    await mkdir(dir);
    await writeFile(join(dir, "branding.yaml"), 'client_name: "[Client]"\naccent: "#1DB8F2"\nlogo: logo.svg\n');
    await writeFile(join(dir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
    const url = await start({ brandingFile: join(dir, "branding.yaml") });
    expect(await (await fetch(`${url}/app/branding`)).json()).toEqual({
      client_name: "[Client]",
      accent: "#1DB8F2",
      logo_url: "/app/branding/logo",
    });
    const logo = await fetch(`${url}/app/branding/logo`);
    expect(logo.status).toBe(200);
    expect(logo.headers.get("content-type")).toBe("image/svg+xml");
  });

  it("answers 500 for an invalid file, a logo path included", async () => {
    const dir = join(tmp, "bad-branding");
    await mkdir(dir);
    await writeFile(join(dir, "branding.yaml"), "client_name: x\nlogo: ../outside/secret.txt\n");
    const url = await start({ brandingFile: join(dir, "branding.yaml") });
    expect((await fetch(`${url}/app/branding`)).status).toBe(500);
    expect((await fetch(`${url}/app/branding/logo`)).status).toBe(500);
  });

  it("parses the committed dev file and its example", async () => {
    const { loadBranding } = await import("../../src/mcp/app.ts");
    const { REPO_ROOT } = await import("../../src/mcp/config.ts");
    expect(await loadBranding(join(REPO_ROOT, "compose", "config", "branding.yaml"))).toEqual({
      client_name: "[Nom du client]",
      accent: "#1DB8F2",
      logo: null,
    });
    expect((await loadBranding(join(REPO_ROOT, "compose", "config", "branding.yaml.example"))).logo).toBe(
      "client-logo.svg",
    );
  });
});

describe("configuration", () => {
  it("reads the three frontend variables, with their defaults", async () => {
    const { loadServerConfig, REPO_ROOT } = await import("../../src/mcp/config.ts");
    expect(loadServerConfig({})).toMatchObject({
      frontendDir: join(REPO_ROOT, "frontend", "dist"),
      sourceRoot: null,
      brandingFile: join(REPO_ROOT, "compose", "config", "branding.yaml"),
    });
    expect(
      loadServerConfig({
        KANOPAI_FRONTEND_DIR: "/app/frontend/dist",
        KANOPAI_SOURCE_ROOT: "/source",
        KANOPAI_BRANDING: "/config/b.yaml",
      }),
    ).toMatchObject({ frontendDir: "/app/frontend/dist", sourceRoot: "/source", brandingFile: "/config/b.yaml" });
    expect(loadServerConfig({ KANOPAI_SOURCE_ROOT: "" }).sourceRoot).toBeNull();
  });
});
