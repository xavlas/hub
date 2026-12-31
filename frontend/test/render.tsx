// Test helpers for the screens: the whole application at a path (MemoryRouter, as BrowserRouter would see it under
// /app), against a fake hub.
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { App } from "../src/App.tsx";
import { setHubOrigin } from "../src/mcp/client.ts";
import { storeKey } from "../src/mcp/key.ts";
import { FAKE_KEY, type FakeMcp } from "./fake-mcp.ts";

/** Points the client at the fake hub; with `signedIn`, the key is already in sessionStorage. */
export function connectTo(hub: FakeMcp, signedIn = true): void {
  setHubOrigin(hub.origin);
  if (signedIn) storeKey(FAKE_KEY);
}

/** The application at `path`, a path under /app without its /app prefix ("/", "/vues"). */
export function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
