// The mission folder (docs/AGENTIC-BRIEF.md 8.7): created at start, never overwritten nor emptied, kept by an update
// that moves it into the new hub folder; its fiche mirrors the survey's opening questions.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureMissionFolder, layout, MISSION_DIRS, MISSION_FILES } from "../template/bin/kanopai.ts";

const TEMPLATE = new URL("../template/config/mission/", import.meta.url);
const templateDir = fileURLToPath(TEMPLATE);
const read = (f: string) => readFileSync(new URL(f, TEMPLATE), "utf8");

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-mission-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("the mission folder at start", () => {
  it("sits at the root of the hub folder, its template in config/mission", () => {
    const l = layout(tmp);
    expect(l.mission).toBe(join(tmp, "mission"));
    expect(l.missionTemplate).toBe(join(tmp, "config", "mission"));
  });

  it("is created whole on a fresh hub, with its README and the fiche", () => {
    const m = join(tmp, "mission");
    const created = ensureMissionFolder(m, templateDir);
    expect(created[0]).toBe("");
    for (const d of MISSION_DIRS) expect(existsSync(join(m, ...d.split("/"))), d).toBe(true);
    for (const f of MISSION_FILES) expect(readFileSync(join(m, f), "utf8")).toBe(read(f));
    expect(readdirSync(m).sort()).toEqual(
      ["MISSION.md", "README.md", "code", "database", "deliverables", "docs", "misc", "survey", "workshops"].sort(),
    );
  });

  it("creates nothing at the next start, and never overwrites a filled fiche or touches dropped files", () => {
    const m = join(tmp, "mission");
    ensureMissionFolder(m, templateDir);
    writeFileSync(join(m, "MISSION.md"), "filled by the consultant\n");
    writeFileSync(join(m, "code", "repositories.txt"), "/shares/legacy-code\n");
    expect(ensureMissionFolder(m, templateDir)).toEqual([]);
    expect(readFileSync(join(m, "MISSION.md"), "utf8")).toBe("filled by the consultant\n");
    expect(readFileSync(join(m, "code", "repositories.txt"), "utf8")).toBe("/shares/legacy-code\n");
  });

  it("adds only what is missing to a folder made by hand or by an older hub", () => {
    const m = join(tmp, "mission");
    mkdirSync(join(m, "code", "shop"), { recursive: true });
    writeFileSync(join(m, "code", "shop", "pom.xml"), "<project/>\n");
    const created = ensureMissionFolder(m, templateDir);
    expect(created).not.toContain("");
    expect(created).not.toContain("code/");
    expect(created).toContain("docs/architecture/");
    expect(created).toContain("MISSION.md");
    expect(readFileSync(join(m, "code", "shop", "pom.xml"), "utf8")).toBe("<project/>\n");
  });

  it("is kept by an update: moved into the new hub folder before its first start, nothing is recreated", () => {
    const oldRoot = join(tmp, "kanopai-old");
    const newRoot = join(tmp, "kanopai-new");
    mkdirSync(newRoot);
    ensureMissionFolder(layout(oldRoot).mission, templateDir);
    writeFileSync(join(layout(oldRoot).mission, "survey", "REPORT.md"), "# Report\n");
    renameSync(layout(oldRoot).mission, layout(newRoot).mission);
    expect(ensureMissionFolder(layout(newRoot).mission, templateDir)).toEqual([]);
    expect(readFileSync(join(newRoot, "mission", "survey", "REPORT.md"), "utf8")).toBe("# Report\n");
  });

  it("without the template (an older zip), still creates the folders", () => {
    const m = join(tmp, "mission");
    expect(ensureMissionFolder(m, join(tmp, "nowhere"))).toHaveLength(1 + MISSION_DIRS.length);
    expect(existsSync(join(m, "MISSION.md"))).toBe(false);
  });
});

describe("the fiche", () => {
  const skill = readFileSync(new URL("../../../skills/kanopai-survey/SKILL.md", import.meta.url), "utf8");
  const section2 = skill.slice(skill.indexOf("## 2."), skill.indexOf("## 3."));
  const questions = section2.split("\n").filter((l) => l.startsWith("| ") && !/^\| (Question|---)/.test(l));
  const fiche = read("MISSION.md");

  it("holds one section per opening question of the survey, in the same order", () => {
    expect(questions).toHaveLength(7);
    const headings = fiche.split("\n").filter((l) => l.startsWith("## "));
    expect(headings).toHaveLength(questions.length);
    const keys = ["code", "production", "documentation|documents", "deliverable", "scope", "databases", "machine"];
    keys.forEach((k, i) => {
      expect(questions[i], k).toMatch(new RegExp(k, "i"));
      expect(headings[i], k).toMatch(new RegExp(k, "i"));
    });
  });

  it("names the folders of the layout it sends things to, and the README names every folder", () => {
    for (const d of ["code/", "docs/architecture/", "database/"]) expect(fiche).toContain(`\`${d}`);
    const readme = read("README.md");
    for (const d of MISSION_DIRS) expect(readme, d).toContain(`\`${d}/\``);
    expect(readme).toContain("repositories.txt");
  });
});
