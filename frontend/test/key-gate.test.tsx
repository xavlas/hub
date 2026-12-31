// The key gate: asked once, checked with whoami, kept in sessionStorage; a wrong key is said so; a stored key opens
// the tower without asking.
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readKey } from "../src/mcp/key.ts";
import { FAKE_KEY, type FakeMcp, startFakeMcp } from "./fake-mcp.ts";
import { connectTo, renderApp } from "./render.tsx";

let hub: FakeMcp;
beforeAll(async () => {
  hub = await startFakeMcp();
});
afterAll(() => hub.close());

describe("key gate", () => {
  it("asks the key, refuses an unknown one, then opens the hub and keeps the key in sessionStorage", async () => {
    connectTo(hub, false);
    const user = userEvent.setup();
    renderApp("/");
    const field = await screen.findByLabelText("Clé personnelle");
    expect(screen.queryByRole("navigation", { name: "Entrées de la tour" })).toBeNull();

    await user.type(field, "not-a-key");
    await user.click(screen.getByRole("button", { name: "Ouvrir" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Clé inconnue du hub.");
    // the hub's hint (the header an agent must send) is not shown to a person
    expect(screen.getByRole("alert")).not.toHaveTextContent("Authorization");
    expect(readKey()).toBeNull();

    await user.clear(screen.getByLabelText("Clé personnelle"));
    await user.type(screen.getByLabelText("Clé personnelle"), FAKE_KEY);
    await user.click(screen.getByRole("button", { name: "Ouvrir" }));
    expect(await screen.findByRole("navigation", { name: "Entrées de la tour" })).toBeInTheDocument();
    expect(sessionStorage.getItem("kanopai.key")).toBe(FAKE_KEY);
    // the unknown key never reached a tool: the hub answered 401 before
    expect(hub.calls.filter((c) => c.tool === "whoami").map((c) => c.authorization)).toEqual([`Bearer ${FAKE_KEY}`]);
  });

  it("opens directly with a key already in the tab", async () => {
    connectTo(hub);
    renderApp("/");
    expect(await screen.findByRole("navigation", { name: "Entrées de la tour" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Clé personnelle")).toBeNull();
  });

  it("asks again when the hub refuses the stored key", async () => {
    connectTo(hub, false);
    sessionStorage.setItem("kanopai.key", "revoked-key");
    renderApp("/");
    expect(await screen.findByLabelText("Clé personnelle")).toBeInTheDocument();
    expect(readKey()).toBeNull();
  });
});
