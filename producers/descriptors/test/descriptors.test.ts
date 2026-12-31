// Reading of the descriptors: two synthetic files, and the irregular values met in pilot's 360.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDescriptor, readDescriptors } from "../src/descriptors.ts";
import { CODEBASE } from "./fixture.ts";

describe("readDescriptors", () => {
  const { descriptors, failures } = readDescriptors(CODEBASE, "JSON");

  it("reads both fixtures, sorted by path", () => {
    expect(failures).toEqual([]);
    expect(descriptors.map((d) => d.path)).toEqual(["JSON/Allowance.json", "JSON/SequenceBatch.json"]);
  });

  it("keeps the object, its table, its row structure and its bound operations in file order", () => {
    const d = descriptors[0];
    expect(d).toMatchObject({ objet: "Allowance", table: "ALLOW", si: "SI_allow", encoding: "iso-8859-1" });
    // 19 entries; the constructor, the destructor and two conversions have an empty pcFonction.
    expect(d?.operations).toBe(19);
    expect(d?.bindings).toHaveLength(15);
    expect(d?.bindings[0]).toEqual({ nom: "InitRec", pcFonction: "PCALLOWInitStruct", params: [], sortie: "void" });
    expect(d?.bindings.find((b) => b.nom === "SelectCle")).toMatchObject({ params: ["SC_allow"] });
    expect(d?.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("takes the object from nom when the descriptor has no objet (SequenceBatch.json)", () => {
    const d = descriptors[1];
    expect(d).toMatchObject({ objet: "SequenceBatch", table: "", si: "" });
    expect(d?.bindings.map((b) => b.pcFonction)).toEqual(["PCSQGetBatchFileSequence", "PCSQGetBatchSequence"]);
  });
});

describe("parseDescriptor", () => {
  const parse = (doc: unknown) => parseDescriptor("JSON/X.json", Buffer.from(JSON.stringify(doc), "latin1"));

  it("splits a pcFonction that names two functions and counts the values that name none", () => {
    const d = parse({
      objet: "LedgerLine",
      fonctions: [
        { nom: "InitTab", pcFonction: "PCLEDGInitArray, PCLEDGInitStruct" },
        { nom: "Lister", pcFonction: "No PC function" },
        { nom: "TLedgerLine", pcFonction: "" },
      ],
    });
    expect(d.bindings.map((b) => `${b.nom}=${b.pcFonction}`)).toEqual([
      "InitTab=PCLEDGInitArray",
      "InitTab=PCLEDGInitStruct",
    ]);
    expect(d.notNames).toEqual(["No PC function"]);
  });

  it("reads a descriptor without fonctions as one without operations (RetRightMulti.json)", () => {
    expect(parse({ objet: "RetRightMulti", table: "VRET_RGT_MULTI", fields: [] })).toMatchObject({
      operations: 0,
      bindings: [],
    });
  });

  it("decodes ISO-8859-1, and UTF-8 when the high bytes are valid UTF-8", () => {
    const latin = parseDescriptor("JSON/E.json", Buffer.from('{"objet": "Echéance", "fonctions": []}', "latin1"));
    expect(latin).toMatchObject({ objet: "Echéance", encoding: "iso-8859-1" });
    const utf8 = parseDescriptor("JSON/E.json", Buffer.from('{"objet": "Echéance", "fonctions": []}', "utf8"));
    expect(utf8).toMatchObject({ objet: "Echéance", encoding: "utf-8" });
  });

  it("refuses a file that is not a JSON object", () => {
    expect(() => parseDescriptor("JSON/A.json", Buffer.from("[1]"))).toThrow(/not a JSON object/);
    expect(() => parseDescriptor("JSON/B.json", Buffer.from("{"))).toThrow();
  });

  it("hashes the bytes", () => {
    const bytes = readFileSync(join(CODEBASE, "JSON", "SequenceBatch.json"));
    expect(parseDescriptor("JSON/SequenceBatch.json", bytes).contentHash).toHaveLength(64);
  });
});
