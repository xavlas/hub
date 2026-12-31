// A headless Chrome driven over its own debugging protocol, without a library: enough to open a page at a size, click,
// and read the geometry it really has. The browser is CHROME_PATH, or the one installed at a usual place.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const CHROME: string | undefined = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/opt/pw-browsers/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p !== undefined && p !== "" && existsSync(p));

export interface Page {
  /** The value of an expression in the page; a promise is awaited. */
  read<T>(expression: string): Promise<T>;
  /** Waits until the expression is true. */
  until(expression: string): Promise<void>;
  close(): Promise<void>;
}

export interface Chrome {
  open(url: string, width: number, height: number, before: string): Promise<Page>;
  close(): Promise<void>;
}

export async function startChrome(path: string): Promise<Chrome> {
  const profile = mkdtempSync(join(tmpdir(), "kanopai-chrome-"));
  const child: ChildProcess = spawn(
    path,
    [
      "--headless=new",
      "--no-sandbox",
      "--no-first-run",
      "--disable-gpu",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const address = await new Promise<string>((done, fail) => {
    let said = "";
    child.stderr?.on("data", (d) => {
      said += String(d);
      const m = /DevTools listening on (ws:\S+)/.exec(said);
      if (m !== null) done(m[1] as string);
    });
    child.once("error", fail);
    child.once("exit", () => fail(new Error(`Chrome did not start: ${said.slice(-400)}`)));
  });
  const socket = new WebSocket(address);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });
  let last = 0;
  const waiting = new Map<number, { done: (v: unknown) => void; fail: (e: Error) => void }>();
  socket.addEventListener("message", (m) => {
    const said = JSON.parse(String(m.data)) as { id?: number; result?: unknown; error?: { message: string } };
    const w = said.id === undefined ? undefined : waiting.get(said.id);
    if (w === undefined) return;
    waiting.delete(said.id as number);
    if (said.error === undefined) w.done(said.result);
    else w.fail(new Error(said.error.message));
  });
  const send = <T>(method: string, params: object = {}, sessionId?: string) =>
    new Promise<T>((done, fail) => {
      waiting.set(++last, { done: done as (v: unknown) => void, fail });
      socket.send(JSON.stringify({ id: last, method, params, sessionId }));
    });

  return {
    async open(url, width, height, before) {
      const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
      await send(
        "Emulation.setDeviceMetricsOverride",
        { width, height, deviceScaleFactor: 1, mobile: false },
        sessionId,
      );
      await send("Page.enable", {}, sessionId);
      await send("Page.addScriptToEvaluateOnNewDocument", { source: before }, sessionId);
      await send("Page.navigate", { url }, sessionId);
      const read = async <T>(expression: string): Promise<T> => {
        const r = await send<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string } } }>(
          "Runtime.evaluate",
          { expression, awaitPromise: true, returnByValue: true },
          sessionId,
        );
        if (r.exceptionDetails !== undefined)
          throw new Error(r.exceptionDetails.exception?.description ?? "page error");
        return r.result.value;
      };
      return {
        read,
        async until(expression) {
          const end = Date.now() + 15_000;
          while (!(await read<boolean>(`Boolean(${expression})`).catch(() => false))) {
            if (Date.now() > end)
              throw new Error(`still false: ${expression}\n${await read("document.body?.innerText.slice(0, 600)")}`);
            await new Promise((r) => setTimeout(r, 50));
          }
        },
        async close() {
          await send("Target.closeTarget", { targetId });
        },
      };
    },
    async close() {
      const gone = new Promise((r) => child.once("exit", r));
      socket.close();
      child.kill();
      await gone;
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
