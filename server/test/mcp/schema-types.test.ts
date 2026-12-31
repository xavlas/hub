// Compile-time check (tsc runs over server/test): what each input schema parses to is a valid ToolInputs value,
// so the casts in tools.ts cannot hide a drift between the schemas and the shared contract.
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import type { ToolInputs, ToolName } from "../../src/contract/index.ts";
import type { INPUTS } from "../../src/mcp/schemas.ts";

type Inputs = typeof INPUTS;
type Parsed<N extends ToolName> = Inputs[N] extends z.ZodType ? z.output<Inputs[N]> : Record<string, never>;
type Assignable<N extends ToolName> = Parsed<N> extends ToolInputs[N] ? true : N;
type Mismatches = { [N in ToolName]: Assignable<N> }[ToolName];
const noMismatch: Mismatches extends true ? true : Mismatches = true;

describe("input schema types", () => {
  it("parse to the ToolInputs of the shared contract", () => {
    expect(noMismatch).toBe(true);
  });
});
