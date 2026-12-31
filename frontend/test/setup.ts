import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";
import { setHubOrigin } from "../src/mcp/client.ts";
import { clearKey } from "../src/mcp/key.ts";

// Lazy chunks (the process viewer, the workshop) load cold in each test file: 1 s is too short when several test
// workers, or other work on the machine, compete for the CPU.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  clearKey();
  localStorage.clear();
  setHubOrigin("");
  document.documentElement.removeAttribute("style");
});
