// The skills of the repository are what the zip ships as skills/: the exact set, their size and front matter, the names
// they cite (another skill, an MCP operation, a seed view, a launcher command, a reference file), the survey that is
// sent alone, the kit folder, and no word left of the skills that were retired (docs/AGENTIC-SKILLS-DESIGN.md, T6).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHIPPED_DOCS as ZIP_DOCS } from "../main.ts";
import { PRODUCERS, USAGE } from "../template/bin/kanopai.ts";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const SKILLS = join(REPO, "skills");
const DOCS = join(REPO, "docs");
const TEMPLATE = join(REPO, "scripts", "package", "template");

/** The skills the zip ships: the seven of the hub and the survey, which can also be sent alone. */
const SHIPPED = [
  "kanopai",
  "kanopai-answer",
  "kanopai-install",
  "kanopai-ontology",
  "kanopai-read",
  "kanopai-survey",
  "kanopai-view",
  "kanopai-write",
];

/** The skills retired by the design (section 4.3): no shipped file may name one. */
const RETIRED = [
  "kanopai-adapt",
  "kanopai-brief-assessment",
  "kanopai-chain",
  "kanopai-codegraph",
  "kanopai-coverage",
  "kanopai-document",
  "kanopai-fast-design",
  "kanopai-hld",
  "kanopai-impact",
  "kanopai-mission-plan",
  "kanopai-onboarding",
  "kanopai-operate",
  "kanopai-process",
  "kanopai-project-skills",
  "kanopai-resolve",
  "kanopai-rules",
  "kanopai-tool-fork",
  "kanopai-use",
  "kanopai-workshop",
];

/** Words that start with `kanopai-` and are not a skill: a project folder, a file, a format. */
const NOT_SKILLS = new Set(["kanopai-runs", "kanopai-reads", "kanopai-retour"]);

/** The name and description of a SKILL.md: the first block between two lines of three dashes, key: value. */
function frontmatter(text: string): Record<string, string> {
  const m = /^---\n(.*?)\n---\n/s.exec(text);
  if (m === null) return {};
  const out: Record<string, string> = {};
  for (const line of (m[1] as string).split("\n")) {
    const kv = /^([a-z_-]+):\s*(.*)$/.exec(line);
    if (kv !== null) out[kv[1] as string] = (kv[2] as string).trim();
  }
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const folders = readdirSync(SKILLS, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith("_"))
  .map((e) => e.name)
  .sort();

const read = (rel: string) => readFileSync(join(SKILLS, rel), "utf8");
const skillFiles = walk(SKILLS).filter((f) => f.endsWith(".md"));
const skillTexts = skillFiles.map((f) => ({ rel: relative(REPO, f), text: readFileSync(f, "utf8") }));
/** The skills of the hub, without the survey (which cites nothing outside its folder, checked apart). */
const hubTexts = skillTexts.filter((t) => !t.rel.startsWith("skills/kanopai-survey/"));

describe("skills: the shipped set", () => {
  it("holds exactly the seven skills of the hub and the survey", () => {
    expect(folders).toEqual([...SHIPPED].sort());
  });

  it("every skill has a SKILL.md with a name equal to its folder, a description, and no field of the old sets", () => {
    for (const name of folders) {
      const text = read(`${name}/SKILL.md`);
      const fm = frontmatter(text);
      expect(fm.name, `${name}: name`).toBe(name);
      expect((fm.description ?? "").length, `${name}: description`).toBeGreaterThan(40);
      expect(Object.keys(fm).sort(), `${name}: front matter`).toEqual(["description", "name"]);
    }
  });

  it("every SKILL.md holds under 200 lines (the survey, sent alone, under 220)", () => {
    for (const name of folders) {
      const lines = read(`${name}/SKILL.md`).split("\n").length;
      expect(lines, name).toBeLessThan(name === "kanopai-survey" ? 220 : 200);
    }
  });

  it("holds no file other than SKILL.md, references/*.md and the README", () => {
    const rel = walk(SKILLS).map((f) => relative(SKILLS, f));
    for (const f of rel)
      expect(f, f).toMatch(/^(README\.md|_kit\/[A-Za-z-]+\.md|kanopai[a-z-]*\/(SKILL\.md|references\/[a-z-]+\.md))$/);
  });

  it("README.md names every skill and the kit folder, and no other", () => {
    const readme = read("README.md");
    for (const name of folders) expect(readme, name).toContain(`\`${name}\``);
    expect(readme).toContain("_kit");
    expect(readme).toContain("KANOPAI-MANQUES.md");
  });
});

describe("skills: every name cited exists", () => {
  const toolNames = (() => {
    const src = readFileSync(join(REPO, "server", "src", "mcp", "tools.ts"), "utf8");
    const block = /TOOL_NAMES = \[([\s\S]*?)\] as const/.exec(src);
    expect(block).not.toBeNull();
    return new Set([...((block as RegExpExecArray)[1] as string).matchAll(/"([a-z_]+)"/g)].map((m) => m[1] as string));
  })();
  const seed = readFileSync(join(REPO, "compose", "config", "seed-views.ndjson"), "utf8");

  it("another skill: a kanopai-<name> is a shipped skill or one of the few words that are not skills", () => {
    for (const { rel, text } of skillTexts)
      for (const m of text.matchAll(/kanopai-[a-z][a-z-]*/g)) {
        const name = m[0];
        expect(SHIPPED.includes(name) || NOT_SKILLS.has(name), `${rel}: ${name}`).toBe(true);
      }
  });

  it("an MCP operation: a snake_case name used as an operation is one of the tools of the hub", () => {
    const verbs =
      /^(get|list|find|run|search|validate|submission|withdraw|review|record|decide)_[a-z_]+$|^(submit|traverse|whoami|propose|describe_contract|anchor_neighbourhood)$/;
    /** Fields and parameters that start like an operation. */
    const fields = new Set(["review_mode", "get_elements"]);
    for (const { rel, text } of hubTexts)
      for (const m of text.matchAll(/`([a-z][a-z_]*)(?=[` ({])/g)) {
        const name = m[1] as string;
        if (!verbs.test(name) || fields.has(name)) continue;
        expect(toolNames.has(name), `${rel}: ${name}`).toBe(true);
      }
  });

  it("a seed view: every view:<name> cited is in the seed views", () => {
    for (const { rel, text } of skillTexts)
      for (const m of text.matchAll(/view:([a-z][a-z_]*)/g)) {
        expect(seed.includes(`view:${m[1]}`), `${rel}: view:${m[1]}`).toBe(true);
      }
  });

  it("a launcher command: every `kanopai <command>` is a command of the launcher, a producer is a shipped one", () => {
    const producers = new Set(Object.keys(PRODUCERS));
    for (const { rel, text } of skillTexts)
      for (const m of text.matchAll(/`kanopai ([a-z][a-z-]*)(?: ([a-z][a-z0-9-]*))?/g)) {
        const [, command, arg] = m;
        if (command === "help") continue;
        expect(USAGE.includes(`\n  ${command}`), `${rel}: kanopai ${command}`).toBe(true);
        if (command === "producer" && arg !== undefined && !arg.startsWith("<"))
          expect(producers.has(arg), `${rel}: kanopai producer ${arg}`).toBe(true);
      }
  });

  it("a reference file: every references/<file> and skills/_kit/<file> cited exists", () => {
    for (const { rel, text } of skillTexts) {
      const own = rel.split("/")[1] as string;
      for (const m of text.matchAll(/(?:(kanopai[a-z-]*)\/)?references\/([a-z-]+\.md)/g)) {
        const skill = m[1] ?? own;
        if (!folders.includes(skill)) continue;
        expect(existsSync(join(SKILLS, skill, "references", m[2] as string)), `${rel}: ${m[0]}`).toBe(true);
      }
      for (const m of text.matchAll(/skills\/_kit\/([A-Za-z-]+\.md)/g))
        expect(existsSync(join(SKILLS, "_kit", m[1] as string)), `${rel}: ${m[0]}`).toBe(true);
    }
  });

  it("the skills of the hub cite no hub file outside the zip and no producer test", () => {
    for (const { rel, text } of hubTexts) {
      expect(text, rel).not.toMatch(/app\/producers\/[a-z-]+\/test\//);
      expect(text, rel).not.toMatch(/compose\/|DECISIONS|MVP-STATUS|VISION\.md|\bdocs\/proposals|\blocal\//);
    }
  });
});

describe("skills: no retired skill name in what the zip ships", () => {
  const shippedFiles = [
    ...walk(SKILLS),
    ...ZIP_DOCS.map((f) => join(DOCS, f)),
    join(TEMPLATE, "docs", "README-FIRST.md"),
    ...walk(join(TEMPLATE, "bin")),
    ...walk(join(TEMPLATE, "config")),
  ].filter((f) => /\.(md|ts|ya?ml|json|sh|cmd)$/.test(f));

  it("names none of the nineteen retired skills, nor the kit, the run kit or the mission plan", () => {
    const words = [...RETIRED, "kanopai kit", "CLAUDE-build", "CLAUDE-run", "MISSION-PLAN", "/app/kit"];
    for (const f of shippedFiles) {
      const text = readFileSync(f, "utf8");
      for (const w of words) expect(text.includes(w), `${relative(REPO, f)}: ${w}`).toBe(false);
    }
  });

  it("the shipped documents exist, and the documents that left the package are not in the list", () => {
    for (const f of ZIP_DOCS) expect(existsSync(join(DOCS, f)), `docs/${f}`).toBe(true);
    expect([...ZIP_DOCS].sort()).toEqual(["DESIGN.md", "PRODUCER-GUIDE.md", "READ-LAYER.md", "USE-CASE-CARDS.md"]);
    for (const f of ["METHOD.md", "GUIDE-COLLEGUE.md", "GUIDE-AGENT.md", "MISE-EN-PLACE.md", "USE-CASES.md"])
      expect(ZIP_DOCS as readonly string[], f).not.toContain(f);
  });

  it("the skills, the first-read guide and the cards cite only documents the zip ships", () => {
    const docs = new Set<string>(["README-FIRST.md", ...ZIP_DOCS]);
    const files = [...skillFiles, join(DOCS, "USE-CASE-CARDS.md"), join(TEMPLATE, "docs", "README-FIRST.md")];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      // the docs/ folders of a mission folder hold the client's documents, not the zip's
      for (const m of text.matchAll(
        /(?<!mission\/)\bdocs\/(?!(architecture|functional|operations)\/)([A-Za-z0-9._/-]+)/g,
      )) {
        const target = (m[2] as string).replace(/[.,;:)]+$/, "");
        if (target.startsWith("examples/")) {
          expect(existsSync(join(DOCS, target)), `${relative(REPO, f)}: docs/${target}`).toBe(true);
          continue;
        }
        expect(docs.has(target), `${relative(REPO, f)}: docs/${target}`).toBe(true);
      }
    }
  });

  it("every relative link of a shipped Markdown file points to a shipped file", () => {
    const shipped = (target: string) =>
      target.startsWith(`${SKILLS}/`) ||
      ZIP_DOCS.some((d) => target === join(DOCS, d)) ||
      target.startsWith(`${join(DOCS, "examples")}/`) ||
      target === join(TEMPLATE, "docs", "README-FIRST.md");
    const files = [...skillFiles, ...ZIP_DOCS.map((f) => join(DOCS, f)), join(TEMPLATE, "docs", "README-FIRST.md")];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        const link = m[1] as string;
        if (/^[a-z]+:/.test(link) || link.startsWith("/")) continue;
        const target = join(f.slice(0, f.lastIndexOf("/")), link);
        expect(
          shipped(target) && existsSync(target) && statSync(target).isFile(),
          `${relative(REPO, f)}: ${link}`,
        ).toBe(true);
      }
    }
  });

  it("names producers, the catalog and packages by their path in the zip (under app/)", () => {
    for (const { rel, text } of hubTexts) {
      expect(text, rel).not.toMatch(/(?<!app\/)producers\/[a-z]/);
      expect(text, rel).not.toMatch(/(?<![a-z_])(?<!app\/)catalog\/[a-z]/);
      expect(text, rel).not.toMatch(/(?<!app\/)packages\/[a-z]/);
    }
  });
});

describe("skills/kanopai-survey: sent alone (docs/AGENTIC-BRIEF.md, lot 1)", () => {
  const dir = join(SKILLS, "kanopai-survey");
  const files = [
    "SKILL.md",
    "references/kanopai-reads.md",
    "references/mission-folder.md",
    "references/monolith-components.md",
    "references/outputs.md",
  ];
  const texts = files.map((f) => ({ f, text: readFileSync(join(dir, f), "utf8") }));

  it("holds the skill and its four reference files, the skill short", () => {
    expect(readdirSync(dir).sort()).toEqual(["SKILL.md", "references"]);
    expect(readdirSync(join(dir, "references")).sort()).toEqual([
      "kanopai-reads.md",
      "mission-folder.md",
      "monolith-components.md",
      "outputs.md",
    ]);
    expect(read("kanopai-survey/SKILL.md").split("\n").length).toBeLessThan(220);
  });

  it("cites no file outside its folder and needs no hub command", () => {
    for (const { f, text } of texts) {
      // the docs/ folders of a mission folder are the client's, not the repository's
      expect(text, f).not.toMatch(
        /(^|[\s`("])(docs(?!\/(architecture|functional|operations)\/)|skills|app|producers|catalog|packages|demo|local)\/[A-Za-z]/m,
      );
      expect(text, f).not.toMatch(/kanopai-(?!survey|reads)[a-z]+/);
      expect(text, f).not.toMatch(/`kanopai [a-z]/);
    }
    for (const m of read("kanopai-survey/SKILL.md").matchAll(/references\/[a-z-]+\.md/g))
      expect(existsSync(join(dir, m[0])), m[0]).toBe(true);
  });

  it("the example of applications.json parses, with valid unique slugs and evidence on every application", () => {
    const outputs = read("kanopai-survey/references/outputs.md");
    const block = /```json\n([\s\S]*?)\n```/.exec(outputs);
    expect(block).not.toBeNull();
    const doc = JSON.parse((block as RegExpExecArray)[1] as string);
    expect(doc.format).toBe("kanopai-survey/1");
    const slugs = [...doc.applications, ...doc.libraries].map((a: { slug: string }) => a.slug);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9][a-z0-9._-]{0,62}$/);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const a of doc.applications) expect(a.evidence.length, a.slug).toBeGreaterThan(0);
    for (const m of doc.macro_applications) for (const s of m.applications) expect(slugs).toContain(s);
    const ids = doc.technologies.map((t: { id: string }) => t.id);
    for (const a of doc.applications) for (const t of a.technologies) expect(ids, `${a.slug}: ${t}`).toContain(t);
    for (const l of doc.links)
      for (const e of l.examples)
        for (const end of l.mechanism === "shared_database" ? e.applications : [e.from, e.to])
          expect(slugs.includes(end) || end.startsWith("external:"), end).toBe(true);
    const lines: { low: number; high: number }[] = doc.estimate.lines;
    expect(doc.estimate.workflow_hours).toEqual([
      lines.reduce((n, l) => n + l.low, 0),
      lines.reduce((n, l) => n + l.high, 0),
    ]);
    expect(Array.isArray(doc.cited_absent)).toBe(true);
  });

  it("works in a mission folder: the skill says when to open its reference, which holds the clone rule and the inventory", () => {
    const skill = read("kanopai-survey/SKILL.md");
    expect(skill).toContain("`references/mission-folder.md` first");
    expect(skill).toContain("`mission/docs/architecture/`");
    const ref = read("kanopai-survey/references/mission-folder.md");
    expect(ref.split("\n").slice(0, 10).join("\n")).toMatch(/^Contents: 1\./m);
    for (const d of ["code/", "docs/", "database/", "workshops/", "misc/", "survey/", "deliverables/"])
      expect(ref, d).toContain(`  ${d}`);
    expect(ref).toContain("GIT_TERMINAL_PROMPT=0");
    expect(ref).toContain("--no-recurse-submodules");
    expect(ref).toMatch(/stop cloning\s+at once/);
    expect(ref).toContain("mission/survey/mission-inventory.tsv");
    expect(ref).toContain("path\tkind\tbytes\tmodified\twhat");
  });

  it("states the KanopAI version the verdicts describe", () => {
    expect(read("kanopai-survey/references/kanopai-reads.md")).toMatch(/v0\.2\d/);
  });

  it("lists the same technology ids as the table of the reader skill", () => {
    /** The ids of the first column of the first table that follows a heading matching `heading`. */
    const ids = (text: string, heading: RegExp): Set<string> => {
      const at = text.search(heading);
      expect(at, String(heading)).toBeGreaterThanOrEqual(0);
      const out = new Set<string>();
      for (const line of text.slice(at).split("\n").slice(1)) {
        if (!line.startsWith("|")) {
          if (out.size > 0) break;
          continue;
        }
        const first = line.split("|")[1] ?? "";
        for (const m of first.matchAll(/`([^`]+)`/g)) out.add(m[1] as string);
      }
      out.delete("Id");
      return out;
    };
    const survey = ids(read("kanopai-survey/references/kanopai-reads.md"), /^## 3\. Technologies/m);
    const reader = ids(read("kanopai-read/references/readers.md"), /^## 2\. By technology id/m);
    expect(survey.size).toBeGreaterThan(40);
    expect([...survey].sort()).toEqual([...reader].sort());
  });
});

describe("skills/_kit", () => {
  it("holds the three files and nothing is installed from it as a skill", () => {
    const files = readdirSync(join(SKILLS, "_kit")).sort();
    expect(files).toEqual(["AGENT.md", "JOURNAL-TERRAIN.md", "KANOPAI-MANQUES.md"]);
    expect(folders).not.toContain("_kit");
  });

  it("the instruction file holds at most 120 lines, no key, and only the two placeholders the install fills", () => {
    const text = read("_kit/AGENT.md");
    expect(text.split("\n").length).toBeLessThanOrEqual(120);
    expect(text).not.toMatch(/dev-[a-z0-9-]*-key|Bearer [A-Za-z0-9_-]{16,}/);
    expect(new Set(text.match(/\{\{[a-z_]+\}\}/g))).toEqual(new Set(["{{hub}}", "{{kanopai}}"]));
  });

  it("the instruction file lists each shipped skill", () => {
    const text = read("_kit/AGENT.md");
    for (const name of SHIPPED) expect(text, name).toContain(`\`${name}\``);
  });

  it("the gaps file states the anonymisation rule at its top and holds one filled example", () => {
    const text = read("_kit/KANOPAI-MANQUES.md");
    const top = text.split("\n").slice(0, 25).join("\n");
    expect(top).toContain("Règle d'anonymisation");
    expect(top).toContain("Interdit");
    for (const field of [
      "Catégorie",
      "Besoin",
      "Cas observé",
      "Ce que le hub fait aujourd'hui",
      "Ce qui manque",
      "Proposition",
      "Test d'acceptation",
      "Contournement utilisé sur site",
      "Priorité",
      "Auteur (rôle)",
      "Date",
      "Relu et anonymisé",
    ])
      expect(text, field).toContain(`**${field}**`);
    expect(text).toContain("### M-001");
    expect(text).toMatch(/Order|Customer/);
  });

  it("the field journal states the anonymisation rule, one filled entry and the inventory of what goes back", () => {
    const text = read("_kit/JOURNAL-TERRAIN.md");
    const top = text.split("\n").slice(0, 25).join("\n");
    expect(top).toContain("Règle d'anonymisation");
    expect(top).toContain("Interdit");
    for (const field of [
      "Besoin",
      "Échelon",
      "Ce qui a été fait",
      "Mesure avant / après",
      "Contrôle",
      "Temps passé",
      "Pour revenir en arrière",
      "Leçon pour le produit",
      "Manque lié",
      "Relu et anonymisé",
    ])
      expect(text, field).toContain(`**${field}**`);
    expect(text).toContain("### J-001");
    expect(text).toContain("## Bilan de fin de mission");
    for (const word of ["Propre au client", "À remonter", "kanopai-retour/", "la pièce elle-même"])
      expect(text, word).toContain(word);
    expect(read("_kit/AGENT.md")).toContain("JOURNAL-TERRAIN.md");
  });
});

describe("skills: the instruction files", () => {
  it("every shipped document is cited by no skill as a procedure to follow: the cards are read, not run", () => {
    const cards = readFileSync(join(DOCS, "USE-CASE-CARDS.md"), "utf8");
    for (const name of SHIPPED) expect(cards, name).not.toContain(name);
  });
});
