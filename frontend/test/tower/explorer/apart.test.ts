// Rows of one list that read the same: what is added to tell them apart. Invented names.
import { describe, expect, it } from "vitest";
import { apart } from "../../../src/tower/explorer/apart.tsx";

const row = (said: string, file: string | null, line?: number) => ({ said, file, line });

describe("rows that read the same", () => {
  it("get their file, and only they do", () => {
    expect(apart([row("Basket", "a/basket.h"), row("Basket", "b/sales.h"), row("Shelf", "a/shelf.h")])).toEqual([
      "basket.h",
      "sales.h",
      null,
    ]);
  });
  it("get as much of the path as it takes when the files have one name", () => {
    expect(
      apart([row("Basket", "src/a/v1/basket.h"), row("Basket", "src/b/v1/basket.h"), row("Basket", "basket.h")]),
    ).toEqual(["a/v1/basket.h", "b/v1/basket.h", "basket.h"]);
  });
  it("get the line too in one file, and nothing when nothing sets them apart", () => {
    expect(apart([row("Add", "a.cpp", 3), row("Add", "a.cpp", 9), row("Add", "b.cpp", 3)])).toEqual([
      "a.cpp, ligne 3",
      "a.cpp, ligne 9",
      "b.cpp",
    ]);
    expect(apart([row("Add", "a.cpp"), row("Add", "a.cpp"), row("Sum", null), row("Sum", null)])).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
