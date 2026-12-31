// The key a producer submits with: a shipped reader writes as its own principal whatever KANOPAI_API_KEY the terminal
// holds (the agent's key, which may not write the readers' graphs); the journey writer and the like write as the caller.
import { describe, expect, it } from "vitest";
import { PRODUCER_KEY_OVERRIDE, PRODUCERS, producerKey, USAGE } from "../template/bin/kanopai.ts";

const READERS = ["codegraph", "database", "data-access", "descriptors", "web-ui", "transaction-engine", "batch"];
const CALLERS = ["functional", "elevation", "workshop"];
const AGENT = { KANOPAI_API_KEY: "agent-key" };

describe("producerKey", () => {
  it("lists exactly the shipped readers as readers", () => {
    expect(Object.keys(PRODUCERS).filter((n) => PRODUCERS[n]?.reader)).toEqual(READERS);
  });

  it("terminal key set, reader command: the reader's own key, and the terminal key is reported set aside", () => {
    for (const name of READERS) {
      expect(producerKey(name, AGENT)).toEqual({ from: "own", variable: PRODUCERS[name]?.key, setAside: true });
    }
    expect(producerKey("database", AGENT).variable).toBe("KANOPAI_KEY_DDL");
  });

  it("terminal key set, caller command: the terminal's key", () => {
    for (const name of CALLERS) {
      expect(producerKey(name, AGENT)).toEqual({ from: "terminal", variable: null, setAside: false });
    }
    // The process CLI picks its key itself from the environment the launcher passes through.
    expect(producerKey("process", AGENT)).toEqual({ from: "terminal", variable: null, setAside: false });
  });

  it("no terminal key: every producer with a key uses its own, nothing set aside", () => {
    for (const name of [...READERS, ...CALLERS]) {
      expect(producerKey(name, {})).toEqual({ from: "own", variable: PRODUCERS[name]?.key, setAside: false });
      expect(producerKey(name, { KANOPAI_API_KEY: "" })).toEqual(producerKey(name, {}));
    }
  });

  it("the override gives a reader another key, with or without a terminal key, and changes nothing for a caller", () => {
    for (const name of READERS) {
      expect(producerKey(name, { [PRODUCER_KEY_OVERRIDE]: "x" })).toEqual({
        from: "override",
        variable: null,
        setAside: false,
      });
      expect(producerKey(name, { ...AGENT, [PRODUCER_KEY_OVERRIDE]: "x" }).from).toBe("override");
    }
    expect(producerKey("functional", { [PRODUCER_KEY_OVERRIDE]: "x" })).toEqual({
      from: "own",
      variable: "KANOPAI_KEY_FUNCTIONAL",
      setAside: false,
    });
  });

  it("the chain is written like a reader: its own key, the terminal's set aside", () => {
    expect(producerKey("elevation", AGENT, true)).toEqual({
      from: "own",
      variable: "KANOPAI_KEY_ELEVATION",
      setAside: true,
    });
  });

  it("is named in the usage text", () => {
    expect(USAGE).toContain(PRODUCER_KEY_OVERRIDE);
    expect(USAGE).toContain("whatever KANOPAI_API_KEY holds");
  });
});
