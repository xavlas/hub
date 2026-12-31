// A tab opened before the hub was updated: once back in front, it says so and offers to reload.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewVersion } from "../src/components/NewVersion.tsx";

const page = (script: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${script}"></script></head><body></body></html>`;
let running: HTMLScriptElement;
const served = vi.fn<() => Promise<Response>>();

beforeEach(() => {
  running = document.createElement("script");
  running.type = "module";
  running.setAttribute("src", "/app/assets/index-old.js");
  document.head.append(running);
  vi.stubGlobal("fetch", served);
});
afterEach(() => {
  running.remove();
  served.mockReset();
  vi.unstubAllGlobals();
});

describe("a tab older than the hub", () => {
  it("offers to reload when it comes back to the front", async () => {
    served.mockResolvedValue(new Response(page("/app/assets/index-new.js")));
    render(<NewVersion />);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.focus(window);
    expect(await screen.findByRole("status")).toHaveTextContent("Nouvelle version");
    expect(screen.getByRole("button", { name: "Recharger" })).toBeInTheDocument();
  });

  it.each([
    ["the same version", () => Promise.resolve(new Response(page("/app/assets/index-old.js")))],
    ["a page without a script", () => Promise.resolve(new Response("<html></html>"))],
    ["a hub in error", () => Promise.resolve(new Response(page("/app/assets/index-new.js"), { status: 502 }))],
    ["a hub that does not answer", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("says nothing for %s", async (_, answer) => {
    served.mockImplementation(answer);
    render(<NewVersion />);
    fireEvent.focus(window);
    await waitFor(() => expect(served).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
