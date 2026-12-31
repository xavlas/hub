import { describe, expect, it } from "vitest";
import { DEFAULT_HINTS, ERROR_CODES } from "../../src/contract/index.ts";
import { isKanopaiError, KanopaiError, toToolError } from "../../src/core/index.ts";

describe("KanopaiError", () => {
  it("carries code, message, hint and details", () => {
    const e = new KanopaiError("FORBIDDEN", "not yours", "ask the owner", { graph: "g" });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("KanopaiError");
    expect([e.code, e.message, e.hint, e.details]).toEqual(["FORBIDDEN", "not yours", "ask the owner", { graph: "g" }]);
  });

  it.each(ERROR_CODES)("defaults the hint of %s", (code) => {
    expect(new KanopaiError(code, "m").hint).toBe(DEFAULT_HINTS[code]);
    expect(new KanopaiError(code, "m", "").hint).toBe(DEFAULT_HINTS[code]);
  });

  it("isKanopaiError tells it apart from other errors", () => {
    expect(isKanopaiError(new KanopaiError("CONFLICT", "m"))).toBe(true);
    expect(isKanopaiError(new Error("m"))).toBe(false);
    expect(isKanopaiError({ code: "CONFLICT", message: "m", hint: "h" })).toBe(false);
    expect(isKanopaiError(undefined)).toBe(false);
  });
});

describe("toToolError", () => {
  it("maps a KanopaiError to its fields", () => {
    expect(toToolError(new KanopaiError("NOT_FOUND", "no element", "look elsewhere", { id: "n-1" }))).toEqual({
      code: "NOT_FOUND",
      message: "no element",
      hint: "look elsewhere",
      details: { id: "n-1" },
    });
  });

  it("omits absent details and uses the default hint", () => {
    const out = toToolError(new KanopaiError("STALE_DIFF", "changed"));
    expect(out).toEqual({ code: "STALE_DIFF", message: "changed", hint: DEFAULT_HINTS.STALE_DIFF });
    expect("details" in out).toBe(false);
  });

  it.each([new Error("secret path /etc/x"), "a string", null, { code: "FORBIDDEN" }])(
    "maps anything else to INTERNAL without leaking it (%s)",
    (e) => {
      expect(toToolError(e)).toEqual({
        code: "INTERNAL",
        message: "Unexpected server error.",
        hint: DEFAULT_HINTS.INTERNAL,
      });
    },
  );
});
