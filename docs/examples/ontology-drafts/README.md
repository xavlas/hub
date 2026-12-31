# Ontology drafts for use cases 2 and 5

Two ontologies for the second wave of the solo consultant: `dependencies-1.0.0.yaml` (use case 2, a vulnerability is
published on a dependency) and `contributions-1.0.0.yaml` (use case 5, knowledge to rebuild). Each is the smallest
ontology that serves its case, written in the catalog's format and checked by the catalog's loader against the published
`technical` ontology (`server/test/ontology/ontology-drafts.test.ts`).

## Status: drafts, not in the catalog

They are not in `catalog/`, and `status: published` in the files is only what the format requires. The catalog rule
(`docs/SOLO-BRIEF.md`, decision 5): an ontology enters `catalog/` once it is proven on public data (Apache OFBiz) with a
reference connector, a view and a deliverable. None of the three exists yet for these two. Until then a consultant who
needs one proposes it on his own hub, which is what the rest of this page describes. Nothing here changes the kernel:
both are catalog files, linked to the code through the `technical/file` node, as `functional`, `process` and `web_ui` are.

## Proposing one on a hub (rung 5)

First ask whether a new ontology is needed at all (`skills/kanopai-ontology`): is it an enrichment of an existing ontology? For these two, no:
no existing type holds a library version, an advisory, a pseudonymised contributor or a directory with its counts. Then:

1. `propose` with the draft as `ontology_draft`, a title and the reason from the mission fiche, `anchor_types:
   [application, repository]`, `interfaces` (the links into `technical/file`), `producers` (the connector below) and its
   evidence families (`tool`, plus `inference` for `dependencies`). The result's `draft_issues` must be empty.
2. `record_proposal_instruction` with the verdict `new_graph_type` and a summary.
3. The approval is the consultant's, on his go, with the command of the solo method, the proposal being the key returned
   by step 1:
   `kanopai decide <proposal> approve --go "<the consultant's words>"`.
   The commitment names the connector, its team and the principal that will write the graph (one principal per
   connector, allowed those evidence families).
4. Copy the draft to `app/catalog/<name>/1.0.0.yaml`, add `proposal: "<proposal key>"` after `status`, and restart the hub
   (`kanopai stop`, `kanopai start`; `kanopai-install`, section 6). The first graph is born from the connector's first
   submission, which a review then approves with `kanopai review <submission> approve --go "<words>"`.

Until the approval, the connector writes its output as a delta file and waits. The ontology file stays on the client's
hub; only the description of it comes back with the inventory.

## Use case 2: `dependencies`

**What it holds.** `build_module` (key `module:<build file path>`), `library_version` (`lib:<ecosystem>:<name>@<version>`),
`advisory` (`advisory:<OSV id>`), and one gap node, `unresolved_reference`. Links: `declares` (build module to library
version, with scope and whether it is direct), `pulls` (library version to library version, only when a lock file, a
resolved tree or an SBOM says so), `affects` (advisory to library version, with `fixed_in`) and `uses_library` (from a
`technical/file` to a library version, with up to 8 imported names, the number of occurrences and the `basis`).

**Connector to write on site** (`producers/dependencies`, not delivered in v0.26). A program, not an agent, re-run free:
- build part, from the build files already in the code: Maven `pom.xml` (properties, and the parent or
  `dependencyManagement` when they are in the workspace), Gradle (Groovy and Kotlin DSL, `gradle.properties`,
  `libs.versions.toml`), npm `package.json` with `package-lock.json`, `pnpm-lock.yaml` or `yarn.lock`;
- when the client can produce one, a CycloneDX or SPDX SBOM, or the text output of `gradle dependencies` or
  `mvn dependency:tree`: this is what gives `pulls` and the transitive libraries;
- optionally a folder of the jars of a delivered build, which gives `packages[]` and turns `uses_library` from a guess into
  a fact;
- advisories: the OSV export for the ecosystem, brought as a file, dated, and filtered to the libraries of the graph; the
  connector compares versions itself (Maven ComparableVersion rules, npm semver), because Cypher cannot;
- `uses_library`, a second pass after the code index: it reads the `import` nodes of the technical graph through the MCP
  (`find_elements`, type `import`, paginated) and maps each to a library version.

**Evidence.** The connector's run is `tool` evidence (asserted) for `declares`, `pulls`, `affects` and for a `uses_library`
whose package came from a jar or an npm specifier. A `uses_library` attributed from a group id prefix is `inference`
(hypothesis): a Maven coordinate does not list its Java packages, and on OFBiz a naive match by group id attaches only 544
of 1,968 external import statements (28 %).

**Granularity.** The unit of use is the file: about 100 library nodes, a few advisories and about 730 cross-graph links on
OFBiz, under 1 % of its technical graph, and the file is where the climb to the entry points starts. The imported names
are an attribute of the link, never links of their own. Measured on OFBiz (2,670 files, 16,870 import nodes in the
technical graph, of which 1,968 external): 434 of the 1,078 Java files that import something import an external package;
about 97 external package families; 729 distinct file-to-library links (202 with naive group-id matching to the 84 declared
Maven coordinates); 370 directory-to-library and 234 component-to-library links. Groovy adds 9 external imports, which is
negligible. Rejected: a graph of advisories for the whole hub, a `library` node above the versions, a "calls the vulnerable
function" link.

**Views and deliverable.** Two views, to write after the connector (`compose/config/seed-views.ndjson`): `library_usage`
(per library version, the build modules that declare it and the files that use it, by repository) and `retest_from_library`
(from a library or an advisory, the entry points, screens, services and process tasks reached, with the path length and
the file that uses the library). Deliverable: the exposure analysis, the note for the security officer, the retest list and
the remediation plan (which build module to move to which `fixed_in`), every line with its source.

**What remains unproven.** The connector, both views and the deliverable. On OFBiz the transitive tree cannot be shown (no
lock file, no build cache), nor several repositories with internal libraries, nor a modern front with imports (its
JavaScript is vendored). A library imported almost everywhere (the servlet API, in 223 OFBiz files) honestly gives "retest
everything". "The vulnerable function is really called" is not in the graph: OSV rarely names a function for Maven, and
library calls are unresolved by the receiver's variable name, not its type; that analysis is asked once per advisory.

## Use case 5: `contributions`

**What it holds.** `contributor` (key `contributor:<pseudonym>`), `area` (a directory, key `area:<path>`) and the gap node
`unresolved_reference`. Links: `contributed` (contributor to area, with commits and dates) and `covers_file` (area to a
`technical/file`, with the commits, contributors and active contributors of that file and its last change, no person).
Who "knows" an area is never stored: a view reads it from the counts and a workshop confirms it.

**Connector to write on site** (`producers/git-history`, not delivered in v0.26). A program, from a clone with its full
history, never an archive: `git log --numstat --find-renames --use-mailmap`, a `.mailmap` built with the client, a
bulk-commit filter (files per commit, message patterns for reformatting, licence headers, migrations and bots, the rule
written in `header.perimeter.excludes`), the folding of small directories into their parent, and `covers_file` for every
file the technical graph holds. A file without history becomes a link to an `unresolved_reference` (reason
`missing_source`), so that a shallow clone or an archive produces a declared gap and not an empty success. The connector
warns when one identity holds most of the commits (a migrated or squashed history).

**Pseudonym rule.** No name and no e-mail in the graph, in a key, an attribute or an evidence. The pseudonym is the HMAC-SHA256
of the normalised e-mail, with a secret generated for the mission, truncated and written in hexadecimal (the key pattern of
`contributor` accepts nothing else, 12 to 32 digits). The secret and the table that reverses a pseudonym stay on the
consultant's disk and are handed to the client at the end; they never go to the hub. The same e-mail gives the same
pseudonym on every run. The data protection agreement of the client is a prerequisite of the mission, obtained before the
run; it is not a step of the connector. "Active in the repository" is not "still at the company": only the client can match
a pseudonym to a person, locally.

**Granularity.** Counts per person are kept per area (a directory), not per file. By estimate, about 3,600 code files and 4
to 15 authors each would be 15,000 to 50,000 file-to-person links of personal data; about 300 to 400 areas after folding and
5 to 10 contributors each is 2,000 to 4,000 links, plus about 3,600 `covers_file` links that carry per-file counts without a
person. The measured part, on OFBiz: 3,598 code files (Java, Groovy, FreeMarker, XML, JavaScript) in 758 directories, 231 at
depth 3. The number of authors cannot be measured on the public clone, which is shallow (one commit, one author): the
figures above are an estimate, to measure on a full clone before the ontology is proposed.

**Views and deliverable.** Two views, to write after the connector: `documentation_coverage` (per area, the methods with a
docstring, the files reached by an implements link from `process`, `functional`, `web_ui` or `transaction_engine`, and the
share confirmed by a person) and `knowledge_priorities` (per area, coverage against active contributors and against the
number of entry points and process tasks that reach it, with the action: no active contributor and low coverage, document
from the code; one, hold a workshop now; two or more, workshop later; high coverage, nothing). Deliverable: the
documentation roadmap, the workshop plan (open questions on the tasks or files of each area, through the workshop already
shipped) and the reading path for a newcomer.

**What remains unproven.** The connector, both views and the deliverable, and the figures above on a full clone
(`git fetch --unshallow`, a download the owner approves). OFBiz is a migrated history in which contributors are credited in
commit messages: to verify, because a history rewritten or squashed makes the case unreliable without anything breaking.
A public project has no staff list, no departures and no identity table, so the action rule and the data protection
procedure cannot be proven on it.
