// The gauges of a platform sheet: the arc says the part, the words say the count, and the freshness of a read.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Gauges } from "../../src/tower/ui/Gauges.tsx";
import { freshness } from "../../src/tower/words.ts";

describe("Gauges", () => {
  it("draws a grey arc and a coloured one for the part shown, and says it in words", () => {
    const { container } = render(
      <Gauges
        summary="2 applications · 144 éléments"
        items={[
          { value: "2", label: "applications", ratio: 1 },
          { value: "72", label: "éléments", ratio: 0.5 },
        ]}
      />,
    );
    expect(screen.getByRole("list", { name: "2 applications · 144 éléments" })).toBeInTheDocument();
    const paths = container.querySelectorAll("path");
    expect(paths).toHaveLength(4);
    expect(paths[3]?.getAttribute("stroke-dasharray")).toBe("50.00 100");
    expect(paths[0]?.getAttribute("stroke-linecap")).toBe("round");
    expect(screen.getByText("éléments")).toBeInTheDocument();
  });

  it("leaves the coloured arc out when nothing is shown, and clamps a ratio out of range", () => {
    const { container } = render(
      <Gauges
        summary="vide"
        items={[
          { value: "0", label: "liens", ratio: 0 },
          { value: "9", label: "trop", ratio: 3 },
        ]}
      />,
    );
    expect(container.querySelectorAll("path")).toHaveLength(3);
    expect(container.querySelectorAll("path")[2]?.getAttribute("stroke-dasharray")).toBe("100.00 100");
  });
});

describe("freshness", () => {
  const NOW = new Date(2026, 11, 31, 12);
  it("is full now, half after 15 days, and empty after 30 days or for an unreadable date", () => {
    expect(freshness(NOW.toISOString(), NOW)).toBe(1);
    expect(freshness(new Date(2026, 11, 16, 12).toISOString(), NOW)).toBeCloseTo(0.5);
    expect(freshness(new Date(2026, 10, 1).toISOString(), NOW)).toBe(0);
    expect(freshness("n'importe quoi", NOW)).toBe(0);
  });
});
