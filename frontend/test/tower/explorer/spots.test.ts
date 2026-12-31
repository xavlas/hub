// Where the children of an unfolded node sit: a ring while they are few, a packed disc beyond.
import { describe, expect, it } from "vitest";
import { spotsAround } from "../../../src/tower/explorer/physics.ts";

const ring = (n: number) => 60 + n * 2.2;

describe("spotsAround", () => {
  it("few children sit on one ring, long enough for them side by side", () => {
    const { spots, reach } = spotsAround(Array(10).fill(40), 6, ring(10), 5);
    const at = spots[0]?.distance ?? 0;
    expect(new Set(spots.map((s) => Math.round(s.distance))).size).toBe(1);
    expect(2 * Math.PI * at).toBeGreaterThanOrEqual(10 * 90);
    expect(reach).toBeCloseTo(at + 40);
  });

  it("many children pack into a disc far smaller than their ring would be, the first nearest the parent", () => {
    const { spots, reach } = spotsAround(Array(500).fill(8), 6, ring(500), 5);
    expect(spots).toHaveLength(500);
    expect(reach).toBeLessThan(ring(500) / 2);
    expect(spots[0]?.distance ?? 0).toBeLessThan(spots[499]?.distance ?? 0);
    expect(reach).toBeCloseTo((spots[499]?.distance ?? 0) + 8);
  });

  it("a child that takes more room is given it: the disc grows", () => {
    const plain = spotsAround(Array(100).fill(8), 6, ring(100), 5).reach;
    const roomy = spotsAround([120, ...Array(99).fill(8)], 6, ring(100), 5).reach;
    expect(roomy).toBeGreaterThan(plain);
  });
});
