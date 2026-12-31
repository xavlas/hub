# Pilot: the functional graph of pilot from two SPECs

Measurements of the functional producer of the pilot (`docs/PILOT-BRIEF.md` section 2, row "Functional
producer"), in two parts: part 1 (sections 1 to 8) measures the graph poured from the documents, part 2 (sections 2.1
to 2.10, at the end) measures the elevation that looked for the cited data in the code. An agent read two SPECs
(spécifications fonctionnelles détaillées), wrote one delta file per document and submitted it with the generic CLI
`producers/functional` (`kanopai-functional`). The delta files are in
`producers/functional/runs/` (git-ignored, they hold client text). This file gives counts, identifiers and titles, never
the text of a requirement.

| Document | File read | sha256 (first 12) | Requirements | Delta items |
|---|---|---|---|---|
| SPEC600 V1.0 « Paiements via le circuit interbancaire - Virements URG » | `SPEC600 - Paiements via le circuit interbancaire - Virements URG - V1.0.docx` (639 KB) | `1466b2e1499a` | 6 | 72 |
| SPEC564B V1.1 « Gestion des droits acquis » | `SPEC564B - Gestion des droits acquis - V1.1.docx` (5.6 MB) | `1caa37ad9a18` | 1,197 | 6,942 |

# Part 1. The functional graph poured from the documents

## 1. How the delta was made

1. **Reading.** The agent read both documents in full: SPEC600 (1,100 words) at once, SPEC564B (81,000 words, 2,279
   lines of Markdown) in 22 consecutive reads, requirement tables included, writing reading notes per section
   (subject, module, cost, cited tables and columns, named rules, cross-references).
2. **Extraction.** Text and tables were taken again from the `.docx` itself, not from the Markdown conversion: the
   conversion joins the paragraphs of a table cell without a separator (two source IDs become one string, two table
   names become `ISSRSEC`) and drops empty headings, which shifts the section numbers (SPEC564B has an empty heading
   2.1.3.5, so its menu « Stock-option » is 2.1.3.6, as its table of contents says). The scratch extractor keeps cell
   paragraphs apart and numbers headings as Word does.
3. **Annotation by the agent.** One small file per document says, for each section, what it specifies: the subject
   (screen, menu, treatment and its shell, webservice, set of business rules, extract, table, view, trigger set, BI
   model), the kind of change (create or modify, as the section's purpose sentence says), the module of the heading,
   which sub-sections belong to the same change, and seven `launches` links and two cross-section `realizes_rule` links
   that the document states across sections. It also holds 50 agent matches between a costing line and the requirement
   rows that state the rule (section 4).
4. **Mechanical part.** Requirement rows, costing lines, business rules (the parenthesis of every costing line
   « ... règle de gestion ... (title) »), cited names and every link are produced by a scratch builder from the
   extraction and the annotation. Every name was resolved through the MCP before a link was written (section 3).
5. **Submission.** `kanopai-functional validate`, then `submit`, as `functional-pilot` on behalf of `operator`
   (origin person `operator`). A third, one-item submission declared the graph's perimeter (section 6).

| Step | Wall time (agent session) |
|---|---|
| CLI `producers/functional` with its tests | 6 min |
| Reading both documents in full, with notes | 11 min 22 s |
| Annotation, extraction, builder, resolution, checks | 13 min 32 s |
| Build of the SPEC564B delta, resolution included (553 distinct MCP calls, cold cache) | 3 s |
| Submission SPEC600: validate, open, append, close, settle | 2 s (instruct and apply 1.1 s) |
| Submission SPEC564B: validate (2 batches), append (2 chunks, 0.3 s), settle | 5 s (instruct and apply 3.4 s) |

Reading and the agent's judgment took about 25 minutes; every machine step took seconds. The hub was never the
bottleneck.

## 2. What the graph holds

`functional/pilot`, ontology `functional@1.0.0`, owner `team-pilot`, contributor `functional-pilot`, scope
`application:pilot`, graph version 3 (two document submissions and the perimeter).

| Node type | SPEC600 | SPEC564B | Graph |
|---|---|---|---|
| document | 1 | 1 | 2 |
| change | 1 | 58 | 59 |
| requirement | 6 | 1,197 | 1,203 |
| business_rule | 3 | 115 | 118 |
| module | 1 | 5 | 6 |
| screen | 0 | 20 | 20 |
| treatment | 1 | 11 | 12 |
| webservice | 0 | 4 | 4 |
| unresolved_reference (gap) | 0 | 40 | 40 |
| **nodes** | 13 | 1,451 | **1,464** |

| Link type (class) | Target graph | SPEC600 | SPEC564B | Graph |
|---|---|---|---|---|
| document_part (contains) | functional | 7 | 1,255 | 1,262 |
| module_member (contains) | functional | 1 | 28 | 29 |
| concerns (concerns) | functional | 11 | 1,209 | 1,220 |
| concerns (concerns) | database/pilot | 25 | 1,962 | 1,987 |
| rule_derives_from (derives_from) | functional | 6 | 356 | 362 |
| realizes_rule (implements) | functional | 3 | 110 | 113 |
| code_implements (implements), source technical/pilot | functional | 1 | 12 | 13 |
| code_implements (implements), source database/pilot | functional | 0 | 2 | 2 |
| code_implements (implements), source unresolved_reference | functional | 0 | 6 | 6 |
| uses_data (depends_on) | database/pilot | 5 | 512 | 517 |
| uses_data (depends_on), to an unresolved_reference | functional | 0 | 32 | 32 |
| launches (depends_on) | functional | 0 | 7 | 7 |
| **links** | | 59 | 5,491 | **5,550** |

By class: concerns 3,207, contains 1,291, depends_on 556, derives_from 362, implements 134. Cross-graph links: 2,519
(1,987 concerns and 517 uses_data to `database/pilot`, 13 code_implements from `technical/pilot`, 2 from
`database/pilot`).

SPEC564B details:

- **Changes** by subject kind: screen 17, menu 3, treatment 8, shell 3, webservice 4, report 2, business_rule 1 (the
  rule set of §2.2.1), extract 1, table 10, view 1, trigger 1, bi_model 7; 35 modify, 23 create.
- **Requirements**: 1,197 rows with an identifier, all distinct; 779 continue the row above (empty short description);
  308 have no source ID; 7 have no version (`requirements_have_a_version`). **7 rows have no identifier** and are not in
  the graph (a requirement is keyed by its ID): one in each of §2.1.4.3, 2.3.2.2, 2.3.3.1, 2.6.5, 2.6.10 and two in
  §2.3.5.2.2. The one of §2.3.2.2 carries the short description « Contrôle de couverture », so the rule of that name has
  no requirement to derive from.
- **Treatments**: XCtl06, XOpt02, XOpt11, XGrp04, XSord01, XCtl67, XCtl68, XCtl69 (subjects), XOpt05 and XGrp071
  (reports run by a shell), XCtl21 (cited only: the three new shells use it to format their log).
- **Webservices** with call and return formats as written (field tables as text): « Référentiel », « Contrôle préalable
  sur une levée d’option », « Créer levée d’options », « Validation du taux d’assiduité par tranche ».
- **Costs.** The document's own subtotals do not add up: its screens sections sum to 87.75 jh against « Impacts sur les
  écrans (85,25 jh) », its server treatments to 65.50 against 62.00; the differences are exactly the stale costs of
  its table of contents (2.1.4 at 20.00 instead of 22.50, 2.3.4 at 8.25 instead of 11.75). The graph keeps each
  heading's cost as written and the document total of the costing section (185.00 jh, table total 460.75 days).

## 3. Resolution before any link

| What | Rule | Looked up (distinct) | Found | Not found |
|---|---|---|---|---|
| `TABLE.COLUMN` | `get_element column:T.C` in `database/pilot` (spaces around the dot tolerated) | 194 | 170 | 24 |
| `S.NEXTVAL` | `get_element sequence:S` | 2 | 2 | 0 |
| relation in parentheses or after « table » / « vue » | `table:`, `view:`, `materialized_view:`, `synonym:`, then a column of a relation the same row cites | 39 | 21 | 18 (habilitation codes, function ids, bare column names cited with several tables, one typo) |
| table, view or trigger subject of a data-model section | `get_element` | 14 | 13 | 1 (`AUDT2_MODI_MOVE`) |
| executable `X.exe` | `find_elements` on `technical/pilot` files labelled `Executables_server/<X>/`, directory matched case-insensitively, main file `<X>.cpp/.c/.pc` | 10 | 10 | 0 |
| shell `X.sh` | `find_elements` on files named `X.sh` | 5 | 0 | 5 |
| method named in a technical remark | `search_existing` on technical methods, label match | 4 | 3 | 1 ambiguous (two overloads) |
| cited screen « ... » | title of a screen of `functional/pilot` (normalized, trailing e/s/x of each word ignored, then unique suffix or prefix match) | 62 citation links | 51 | 11 links to 5 names |
| cited webservice « ... » | same rule over webservices | 4 citation links | 0 | 4 links to 4 names |
| shared node before creation | `get_element` in `functional/pilot` for every module, screen, treatment, webservice, rule and gap of SPEC564B after SPEC600 was applied | 195 | 0 | 195 (no overlap between the two documents) |

- **The executable rule** (`XPilca05.exe` is `Executables_server/XPILCA05/Xpilca05/XPilca05.cpp`) is written in the
  `basis` attribute of every `code_implements` link, with an inference evidence listing the files of the directory.
  It linked all ten executables. One match is suspicious and is left to the elevation: SPEC564B creates `XCtl67.exe` as
  the PEC « Validation des taux d’assiduité », but `Executables_server/XCtl67/` of this revision holds
  `XCtl67.cpp` and `CBatchResetTaxChoiceHolder.cpp/.h`; `XCtl69/` holds
  `CBatchCheckConsistencyHolderMove`, which matches its document.
- **Shells** are never in the technical graph: CodeGraph does not index `.sh` files (its only file under `Shell_Unix/`
  is `Shell_Unix/Shell_Unix/config.xml`). The five shells of SPEC564B are gaps.
- **A cited column that the database graph declares a gap.** Nine columns (`VSALE.*`, `VHOLD2SORD.VHOLD2SORD_ID`) and
  the tables `VSALE` and `VHOLD2SORD` exist in `database/pilot` only as `missing_source` gaps (referenced by
  scripts, defined in no file of `Bases/Dev`). The links to them are declared gaps of the same reason: 56 concerns and
  23 uses_data.
- 138 citations of a screen, webservice or executable by its own section were recognized as self-references and not
  linked.

## 4. Business rules

| | SPEC600 | SPEC564B |
|---|---|---|
| rules (one per costing line « règle de gestion (...) », per subject) | 3 | 115 |
| derived from a requirement whose short description equals the rule title (normalized) | 1 | 57 |
| derived by an agent match (inference evidence with the reason) | 2 | 48 |
| without any requirement (`rules_derive_from_requirements`) | 0 | 10 |
| `rule_derives_from` links, exact / agent | 2 / 4 | 226 / 130 |

The ten underived rules: the four rules of the Excel extract (§2.3.6), the three of the webservice « Référentiel »,
« Contrôle de cohérence » of XCtl67, « Gestion des cas d’erreur » of the XCtl67 shell, and « Contrôle de couverture » of
XOpt11 (its row has no ID). `realizes_rule` links each subject to the rules of its section (110), plus XOpt02 and the
webservice « Créer levée d’options » to three rules of §2.2.1, which says these controls apply to the « PEC levée » and
the « WS levée ». Two rules « Création du déclencheur ... » are implemented (`code_implements`) by the database triggers
`AUDT2_CREA_MOVE` and `AUDT2_SUPP_MOVE`; `AUDT2_MODI_MOVE` is not in the DDL.

The kernel's `duplicate_check` reported **22 probable duplicates**, all business rules with the same title under
different subjects (« Contrôle de cohérence » under seven screens and treatments, the OPT and GRP attendance-rate screens
that repeat the same rules). The check compares normalized labels only, so generic rule titles always collide; none of
the 22 is a duplicate (the keys differ by their scope, as the ontology intends).

## 5. Gaps and levels

Every element is `hypothesis` or `gap`: 6,771 hypothesis, 243 gap, 0 asserted. All 7,185 document evidence resolved
(they target the document node, which resolves `document`), so no evidence was downgraded; the 2,874 inference
evidence (resolution notes, shared or inline) cap at hypothesis as well.

| Gap | Reason | Count | Examples |
|---|---|---|---|
| unresolved_reference column | unresolved_target | 24 | `MOVE.DATE_STAR`, `MOVE.MOVE_DATE_BEGIN`, `VVEST_EXER.EXER_ID` (the data model names `EXER_NUM`), `POPT.REFR_PROC` (the data model names `REFR_PROCS`), `VSR.VSR_SORD_QTY`, `ATTN_RATE_PLAN.ISSR_ID`, `VSALES.VSALES_QTY`, `PLPO.ISSR_ID`, `QLFR.QLFR_FLAG_RANGE`, `MVDE.MVDE_DIR` |
| unresolved_reference screen | unresolved_target | 5 | « Détail d’un actionnaire », « Détails d’un actionnaire », « Liste des périodes », « Suivi des taux d’assiduité des actionnaires par tranche d’acquisition » (the menus open this title, the screen is titled « Recalcul ... » or « Calcul ... »), « Recalcul des taux d’assiduité du titulaire par tranche d’acquisition » |
| unresolved_reference webservice | unresolved_target | 4 | « Créer actionnaire », « Période de rattachement », « Créer lever d’option », « Stock-options » |
| unresolved_reference shell | unresolved_target | 5 | `XCtl67.sh`, `XCtl68.sh`, `XCtl69.sh`, `XOpt05.sh`, `XGrp071.sh` |
| unresolved_reference trigger | unresolved_target | 1 | `AUDT2_MODI_MOVE` |
| unresolved_reference other (method) | ambiguity | 1 | `CStockOrder::SplitSecurities` (two overloads, the document gives the parameters, the technical graph has no signature) |
| links to the gaps above | unresolved_target / ambiguity | 123 / 1 | concerns 86, uses_data 32, code_implements 6 |
| links to database gaps | missing_source | 79 | concerns 56, uses_data 23 (`VSALE`, `VHOLD2SORD`) |

Completeness after SPEC564B (`get_completeness` evaluates the same on the graph):

| Constraint | Violations | Meaning |
|---|---|---|
| requirements_are_in_a_document, changes_are_in_a_document | 0 | |
| treatments_are_implemented | 0 | every treatment has a code_implements link, a gap when the code was not found |
| screens_and_webservices_are_implemented | 24 | the 20 screens and 4 webservices: screens resolve against nothing by design; this is the elevation's worklist |
| subjects_belong_to_a_module | 7 | XOpt05, XGrp071, XCtl21 and the four webservices: the document gives them no module |
| rules_derive_from_requirements | 10 | section 4 |
| requirements_have_a_version | 7 | rows whose Version cell is empty |
| cited_targets_resolved_or_gap | 0 | every link to a gap is declared a gap |

From the functional treatment, one `traverse(implements, depends_on, both, depth 1)` over the three graphs reaches the
main file `XPilca05.cpp` and the five columns SPEC600 cites (`BRANCH.BRANCH_AMOUNT_LIMIT_URG`, `BRANCH.BRANCH_FLAG_TRGT2`,
`CNTRY.CNTRY_FLAG_SEPA`, `PAYT.CNTRY_ID`, `PAYT.PAYT_AMT`): the starting point of the elevation.

## 6. Submissions and review

| Submission | Items | Instruction | Review | Diff |
|---|---|---|---|---|
| `s-20261014T191453Z-504987aaeafac00e` SPEC600 | 72 | created the graph, 13 nodes and 59 links created, 81 evidence | not required, auto-approved | introduced hypothesis 72; breaks elsewhere 0; link states elsewhere examined 0; probable duplicates 0; diff_hash `8146669ca887…` |
| `s-20261014T191523Z-5684bbb966d3902d` SPEC564B | 6,942 | 1,451 nodes and 5,491 links created, 7,251 evidence | not required, auto-approved | introduced hypothesis 6,699 and gap 243 (unresolved_target 162, missing_source 79, ambiguity 2); breaks elsewhere 0; probable duplicates 22; diff_hash `2fb109ca752c…` |
| `s-20261014T191607Z-a3aa0d46a6048575` perimeter | 1 (the SPEC600 document node, unchanged) | nothing written but the graph's perimeter, coverage `partial` | not required | nodes unchanged 1 |

**No submission required review**, so this stage is not an E1 case: a new graph that breaks nothing elsewhere,
contradicts nothing and names only existing anchors is approved automatically (VISION 5.2). The elevation, whose contrary
evidence always triggers review, is the next candidate (part 2, section 2.6).

The perimeter submission exists because a graph that never declared a perimeter counts as `coverage: complete` in the
kernel (`server/src/submission/instruct.ts`), which is false for a functional graph that holds two documents of an
application.

## 7. What the ontology could not express

- **A costed section without a subject.** Module subtotals (« Ecrans du module « Référentiel » (10,50 jh) », « Impacts
  sur les écrans (85,25 jh) ») have no node; their costs, and the document's inconsistency between subtotals and
  section costs, are not in the graph.
- **A requirement row without an identifier** (7 rows): the requirement key is its ID.
- **An extract without a program**: the Excel model of §2.3.6 is produced by the Export button of two screens, has no
  executable or shell, so no `treatment` key; its change has no subject node and its four rules belong to nothing that
  can be implemented.
- **Record formats of a file intake** (the PEC records of XCtl06, XOpt02 and XCtl67, the `G` line of FSORDEXEC, the
  annex formats of the PEC levée): the treatment has `files` but no format; they are kept as the free attribute
  `format_tables` of the change.
- **Read or write per citation**: `uses_data.access` is required, but SPEC564B mixes conditions, displays and assignments
  of the same column in one requirement; its 512 links say `unknown` (SPEC600's five, all conditions, say `read`).
- **Function ids, habilitations and messages** (`CAL_RATE_ATTN`, `CTRL_REF_MOVE`, `PEC_VALD_RATE`, `GES_RATE_ATTN_OPT`,
  rows of `MSGS`): they are data of the tables `FUNC` and `MSGS`, not schema objects, so they are cited only in
  evidence; the seven `launches` links rest on them.
- **A rule's verb in one document** (« Ajout », « Modification », « Suppression » d’une règle de gestion): it is a
  per-document fact, so it stays in the change's `cost_items`; « this document removes rule X » is not queryable. One
  section adds and removes the same rule.
- **Another name for the same screen or webservice**: a screen has no aliases, so « Détail d’un actionnaire » and the
  heading « Ecran détail « Actionnaire » » stay apart (a gap the owner reconciles by hand; `same_as` is not a link type
  of this ontology).
- **A method as an expected kind**: `unresolved_reference.expected_kind` has `class` but no `method`; the ambiguous
  overload is `other`.
- **One report in two technologies** (Oracle report and BI Publisher for `XOpt05.sh`): one treatment, one `technology`
  string.
- **Images**: screen mock-ups and the five algorithm diagrams of SPEC564B annex 4.1.2 to 4.1.6 are images; nothing was
  read from them.

## 8. Reproduce

```sh
KANOPAI_API_KEY=dev-functional-key node producers/functional/src/main.ts validate producers/functional/runs/SPEC600.ndjson
KANOPAI_API_KEY=dev-functional-key ON_BEHALF_OF=operator node producers/functional/src/main.ts submit producers/functional/runs/SPEC600.ndjson
KANOPAI_API_KEY=dev-functional-key ON_BEHALF_OF=operator node producers/functional/src/main.ts submit producers/functional/runs/SPEC564B.ndjson
```

Re-submitting a delta is idempotent (same keys, same inline evidence): elements come back `unchanged`. The extractor,
the builder and the annotations live in the agent's scratch directory, not in the repository, because they are the
agent's working material for two client documents.

# Part 2. Elevation: code evidence on the functional links

The elevation (`producers/elevation`, `kanopai-elevation`: a TypeScript helper and its runbook) looked, for every
functional link that cites database data or an executable, for the use in the code reachable from the executable of
the treatment the link belongs to, and deposited `code` evidence on the links whose use it found. It ran as the tool
principal `elevation-pilot` on behalf of `operator`, read the hub through the MCP and the source files the
traversal reached in `codebasetest/` (the revision of `technical/pilot`), and submitted evidence-only deltas. The
deltas, their reports and the agent's judgments are in `producers/elevation/runs/` (git-ignored).

## 2.1 Method

1. **Links examined**: `uses_data` and `concerns` links whose target is a table, view, column or sequence of
   `database/pilot`, or an `unresolved_reference` standing for a cited table or column, plus every
   `code_implements` link. A link belongs to a treatment when its source is the treatment (`uses_data`) or a
   requirement or change whose subject (`concerns`, role `subject`) is the treatment. Links of screens, webservices,
   data-model sections and requirements without a treatment subject have no executable to start from: they are
   counted, not searched.
2. **Start**: the file nodes of the executable's directory (`Executables_server/XPILCA05/`, 7 files), given by the
   treatment's `code_implements` link (depth 0).
3. **Traversal** in `technical/pilot`, one `traverse` of depth 1 per node, breadth first, at most 8 hops and 20,000
   nodes per executable: `calls`, `references`, `instantiates`, `extends`, `type_of`, `returns`, `overrides`,
   `unresolved_calls` from every node, `contains` only from the executable's own files and classes. Never `imports`:
   a depth-4 closure over includes from the XPILCA05 files reaches 2,143 database targets, so every cited column would
   look used. Never a link of status `hypothesis` (2,323 such links skipped over the ten executables).
4. **Calls through a variable** (`m_oData.SelectCle(...)`, `oBatchCalcAttnRateGrant.CreateAllRates(...)`)
   are `unresolved_calls` gaps in CodeGraph 1.6.2. The helper reads the variable's declaration in the caller's own lines
   (a local or a parameter), else in the caller's class header, and looks the method up in the declared type or, when
   the type does not define it, in the base class its header names: 5,826 such calls looked at, 1,737 bridged, each hop
   citing the declaration line.
5. **Uses**: the `data_access/pilot` links whose source was reached, the embedded SQL of the Pro*C functions the
   reached code calls by name, then one step in the database graph (view column to table column, synonym, routine).
   When no link shows the use, a **text search bounded to the reached methods and functions** (their line ranges,
   comments removed): the column as SQL text, enum member or structure field, or an identifier that mirrors it
   (`GetBranchFlagTRGT2`, `m_cBranchFlagTRGT2`, `LGMAX_ECHE_TYPE`); never qualified by another relation
   (`cntry.cntry_id` is not `PAYT.CNTRY_ID`); a column name several relations share counts only where the code ties it
   to the cited relation (its qualifier, the declared type of its qualifier, or the relation named within 8 lines).
6. **Evidence**: found, one `code` evidence on the link, target the method or function that holds the use, citation
   `path:line`, note with the depth, the path and how the use was found. Not found, nothing: an absence is not a
   contradiction. A `code_implements` from a main file is raised when its `main` exists and at least one cited datum is
   used by code that at most half of the executables reach (the batch framework and the `ASYN` job table every batch
   updates do not count); from a method, when the traversal reaches the method; from a trigger, when the DDL defines it.
7. **Contradictions**: the helper lists candidates (another column of the same relation whose name ends with the cited
   one; a main file whose cited data are used only by shared code), the agent read each in the code and the document
   and judged two cases (section 2.5). Contrary evidence is deposited only for those.

## 2.2 What was examined

**2,613 links examined: 537 raised to asserted, 1,885 stayed hypothesis, 183 gaps, 8 contradictions.** Of the 770
data links that could be searched (a treatment whose executable has code), 524 were raised (68 %), 239 stayed
hypothesis after the bounded search and 7 were contradicted.

| Link type, target | raised | contradicted | hypothesis: not found | hypothesis: no executable | hypothesis: executable is a gap | gap | total |
|---|---|---|---|---|---|---|---|
| uses_data, column | 136 | 1 | 73 | 231 | 18 | 21 | 480 |
| uses_data, table | 10 | 0 | 2 | 17 | 0 | 2 | 31 |
| uses_data, view | 3 | 0 | 0 | 0 | 0 | 0 | 3 |
| uses_data, sequence | 0 | 0 | 0 | 3 | 0 | 0 | 3 |
| uses_data, unresolved table or column | 0 | 0 | 0 | 0 | 0 | 32 | 32 |
| concerns, column | 344 | 6 | 161 | 996 | 34 | 47 | 1,588 |
| concerns, table | 20 | 0 | 3 | 322 | 0 | 9 | 354 |
| concerns, view | 11 | 0 | 0 | 12 | 0 | 0 | 23 |
| concerns, sequence | 0 | 0 | 0 | 12 | 0 | 0 | 12 |
| concerns, unresolved table or column | 0 | 0 | 0 | 0 | 0 | 66 | 66 |
| code_implements | 13 | 1 | 1 | 0 | 0 | 6 | 21 |
| **total** | **537** | **8** | **240** | **1,593** | **52** | **183** | **2,613** |

- **Hypothesis, not found (240)**: 233 data links whose datum the code reached within 8 hops does not use, 6 data
  links of XCtl67 whose use comes from the code of another treatment (section 2.5), and the `code_implements` of
  XCtl21, a treatment for which no datum is cited.
- **Hypothesis, no executable (1,593)**: requirements of data-model sections (table 535, trigger 96, view 90, changes
  18), of screens (476) and webservices (53), links from screens (230) and webservices (21), requirements whose subject
  is a gap (48) or that have no subject (26). The functional graph links no screen or webservice to code
  (`screens_and_webservices_are_implemented`: 24 violations), and the elevation, which only adds evidence, cannot create
  those links.
- **Hypothesis, executable is a gap (52)**: the reports XOpt05 (37 links) and XGrp071 (15), run by shells the technical
  graph does not hold.
- **Gaps (183)**: a cited column the database graph lacks (98 links, for example `VSR.VSR_SORD_QTY`), a database gap of
  reason `missing_source` (79, the `VSALE` and `VHOLD2SORD` names), and the six `code_implements` from shells or from the
  ambiguous method. Counted, not searched.
- In distinct (treatment, datum) pairs: 149 raised, 75 not found, 1 contradicted, 21 gaps, 18 whose executable is a gap.

## 2.3 By treatment, and the traversal

| Treatment | Start files | Nodes reached | Database targets reached by links | traverse calls | ms | raised | contradicted | not found | gap |
|---|---|---|---|---|---|---|---|---|---|
| XPILCA05 | 7 | 1,279 | 19 | 760 | 1,686 | 24 | 7 | 0 | 0 |
| XCTL06 | 4 | 4,423 | 92 | 3,198 | 9,547 | 18 | 0 | 0 | 0 |
| XOPT02 | 4 | 3,454 | 110 | 1,849 | 2,997 | 36 | 0 | 24 | 0 |
| XOPT11 | 2 | 2,788 | 109 | 1,449 | 2,206 | 130 | 0 | 66 | 17 |
| XGRP04 | 2 | 3,070 | 55 | 1,994 | 12,686 | 97 | 0 | 57 | 4 |
| XSORD01 | 4 | 2,969 | 89 | 1,712 | 4,690 | 64 | 0 | 3 | 25 |
| XCTL67 | 3 | 1,087 | 7 | 609 | 642 | 0 | 1 | 41 | 1 |
| XCTL68 | 1 | 493 | 0 | 253 | 346 | 86 | 0 | 46 | 13 |
| XCTL69 | 3 | 497 | 5 | 258 | 429 | 80 | 0 | 2 | 1 |
| XCTL21 | 4 | 878 | 17 | 557 | 1,347 | 0 | 0 | 1 | 0 |

The counts include the treatment's `code_implements` links; the two other raised links are the `code_implements` of the
triggers `AUDT2_CREA_MOVE` and `AUDT2_SUPP_MOVE`, which belong to no treatment. No traversal exhausted its node budget;
two nodes of XCTL06 stayed truncated after their hop was split by link type; every traversal still found new nodes at
hop 8, so the depth is a bound, not a closure.

How the 537 raised links were found, and at which depth (hops from the executable's files to the node that holds the
use):

| Kind of use | Links |
|---|---|
| text in a reached method or function | 493 |
| `embedded_sql` link of `data_access` from a reached method | 23 |
| `embedded_sql` link to a column of the cited table | 8 |
| `code_implements`: entry point and cited data used by the executable's own code | 8 |
| `code_implements`: method reached | 3 |
| `code_implements`: trigger defined in the DDL | 2 |

| Depth | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|---|
| Raised links | 2 | 211 | 86 | 112 | 74 | 43 | 1 | 2 | 6 |

The evidence targets 440 methods, 95 functions and 2 triggers. **The `data_access` links of part 1 carried 31 of the
524 raised data links.** Their `row_mapping` and `header_constant` links hang off enum members, structures and headers
that executed code reaches only through includes, and none of the reached code calls a Pro*C function by name (the
Pro*C bridge found no use, as part 1 measured). The methods that read the columns name the enum members, structure
fields and accessors, which the bounded text search finds.

The bridge of calls through variables decided a third of the result. The first run, which bridged class members only
(34 of 4,814 calls), raised 427 links; reading locals, parameters and base classes too (1,737 of 5,826) raised 110 more,
all in XGrp04 and XOpt11, which compute the attendance rates through `CBatchCalcAttnRateGrant` and
`CBatchCalcAttnRateOption`, subclasses of `CBatchCalcAttnRate`.

## 2.4 Examples

| Outcome | Link (requirement or treatment, datum) | Executable | Node that holds the use | Depth | Citation, how |
|---|---|---|---|---|---|
| raised | `S_PIL_PIL05_600_010` concerns `BRANCH.BRANCH_FLAG_TRGT2` (and the `uses_data` of XPILCA05) | XPilca05 | `CBatchTransfer::CreateFilesBranchUrg` | 1 | `CBatchTransfer.cpp:669`, names `GetBranchFlagTRGT2` |
| raised | `uses_data` XPILCA05 `BRANCH.BRANCH_AMOUNT_LIMIT_URG` | XPilca05 | `CBatchTransfer::GenerateClassicTransfers` | 1 | `CBatchTransfer.cpp:838`, names `GetBranchAmountLimitUrg` |
| raised | `uses_data` XPILCA05 `PAYT.PAYT_AMT` | XPilca05 | `CBatchTransfer::CreateSepaConditions` | 1 | `CBatchTransfer.cpp:2849`, SQL text `PAYT.PAYT_AMT > 0` |
| raised | `S_REF_REF13_564_180` concerns `VELIG_CTRL_MOVE.SEC_ID` | XCtl69 | `CBatchCheckConsistencyHolderMove::BuildQuery` | 1 | `CBatchCheckConsistencyHolderMove.cpp:43`, `embedded_sql` link |
| raised | `S_REF_PEC_564_150` concerns `MOVE.MOVE_DATE_START` | XCtl06 | `CMove::IsConsistencyCheck~1` | 3 | `CMove.cpp:427`, `embedded_sql` link |
| raised | `S_CTL_OPTGRP_564_020` concerns `ATTN_RATE_PLAN.TRCH_ID` | XCtl68 | `CBatchCalcAttnRate::ExecuteProcessing` | 2 | `CBatchCalcAttnRate.cpp:198`, `pSIAttnRatePlan.tran_iden` (a shared name tied by its `SI_attn_rate_plan` qualifier) |
| raised | `S_OPT_ECHOPT_564_160` concerns `MOVE.CNTRY_ID` | XOpt11 | `CBatchCalcAttnRate::CreateRatesForAllMoves` | 3 | `CBatchCalcAttnRate.cpp:116`, through the call on `CBatchCalcAttnRateOption`, inherited from its base class |
| raised | `S_CTL_OPTGRP_564_170` concerns `MOVE.MOVE_DATE_START` | XCtl68 | `CBatchCalcAttnRate::BuildDayCountAttnRate` | 5 | `CBatchCalcAttnRate.cpp:136`, names `GetMoveDateStart` |
| raised | `code_implements` `CStockOrder::GenerateRemovalNoticeHoldingLine` to XSORD01 | XSord01 | the method itself | 6 | reached through `CStockOrder::ValidateStockOrder` and `PostStockOrderToPROV` |
| raised | `code_implements` `XPilca05.cpp` to XPILCA05 | XPilca05 | `main` | 1 | entry point; 23 of the 30 cited data used, all by the executable's own code |
| not found | `S_WAT_ECHGRA_564_060` concerns `ATTN_RATE_PLAN.VEST_LEN` | XGrp04 | none within 8 hops (3,070 nodes) | | other columns of the same requirement rose (`MSGS_LABEL` at depth 3, `SEC_ID` at depth 2) |
| not found | `S_CTL_OPTGRP_564_090` concerns `RNGE.RNGE_DATE_START_ACQ` | XCtl68 | none (493 nodes) | | |
| no executable | `E_GRP_CALATT_564_920` concerns `RNGE.RNGE_DATE_ADMN` | (screen requirement) | | | not searched |
| no executable | `R_OPT_VALATT_564_1040` concerns `ATTN_RATE_PLAN.RATE_STATUS` | (data-model requirement) | | | not searched |
| executable is a gap | `uses_data` XOPT05 `ATTN_RATE_PLAN.QLFR_ID` | `XOpt05.sh` (gap) | | | not searched |
| gap | `S_OPT_ECHOPT_564_020` concerns `unresolved:column:VSR.VSR_SORD_QTY` | | | | the column is not in `database/pilot` |
| gap | `uses_data` of a screen to `VSALE.ISSR_ID` | | | | `VSALE` is a `missing_source` gap of the database graph |
| contradiction | `S_PIL_PIL05_600_010` to `_060` and `uses_data` XPILCA05 to `PAYT.CNTRY_ID` | XPilca05 | `CBatchTransfer::GenerateClassicTransfers` | 1 | `CBatchTransfer.cpp:990` reads `bank_cntry_id` (section 2.5) |
| contradiction | `code_implements` `XCtl67.cpp` to XCTL67 | XCtl67 | `main` | 1 | `XCtl67.cpp:13` runs `CBatchResetTaxChoiceHolder` (section 2.5) |

The 233 data links not found concentrate on a few columns: `VELIG_CTRL_MOVE.DATE_END_COVER`, `DATE_START_COVER` and
`ACTV_ID` (40 links), `ATTN_RATE_PLAN.RATE_FORCED`, `VEST_LEN` and `RESI_LEN` (39), `ASYN.USR_ID` (14), and the 35
attendance-rate data of XCtl67, whose code is another treatment's. For the first two groups the reached code reads the
view and the table (other columns of the same requirements rose), not these columns by a name the search recognizes.

## 2.5 The two contradictions

**A column the document cites and the code does not use: `PAYT.CNTRY_ID` in XPilca05 (7 links).** SPEC600 gives
`PAYT.CNTRY_ID` as the country of the payment whose SEPA-zone indicator (`CNTRY.CNTRY_FLAG_SEPA`) decides between the
URG and SEPA flows, in its six requirements. The code written for this change (its comments name SPEC600) takes the
country from the payment's bank account: at `CBatchTransfer.cpp:990` it looks the country up from the payment's
`bank_cntry_id` field, for grouped payments from `GetBankCntryId()` of the grouping, and its SQL joins `CNTRY` on
`BANK_CNTRY_ID`. `PAYT.CNTRY_ID` is read nowhere in the 1,279 nodes reached from XPilca05. The
helper proposed `PAYT.BANK_CNTRY_ID` as a variant column of the same relation; the agent read the code and the
requirements and judged it the same rule with another column. Contrary `code` evidence on the `uses_data` link and on
the six `concerns` links, target `CBatchTransfer::GenerateClassicTransfers`, citation `CBatchTransfer.cpp:990`. The
other four columns SPEC600 cites rose to asserted.

**An executable that implements another treatment: XCtl67 (1 link).** SPEC564B section 2.3.5.1 creates `XCtl67.exe` as
the intake of the attendance-rate validation file `PEC_VALD_RATE`. `Executables_server/XCtl67/` of this revision holds
`CBatchResetTaxChoiceHolder`, whose file header describes the reset of the holders' tax choices (created
19/07/2023); `main` runs it. Of the 41 data the document cites for XCtl67, the code uses 6, all columns of `ASYN`
through the batch framework every executable reaches; its own code uses `TAXW_LIB`, `BANK2SEC`, `JUST`, `BANK2JUST`.
The `code_implements` link rested on the directory name only. Contrary `code` evidence, target `main` of `XCtl67.cpp`.
The judged link disowns that code for XCTL67: its 6 `ASYN` uses are not deposited (counted as not found, section 2.2).

## 2.6 Submissions and review (E1)

| Submission | Items | Instruction | Review | Applied |
|---|---|---|---|---|
| `s-20261014T200313Z-57547e8639b645d5` (first run, class members bridged only) | 435 `add_evidence`: 427 supporting, 8 contrary, all `code`, all resolved | 1 validation batch, 0 errors; instructed in 1.1 s | required, `introduces_contradiction`; approved by `operator` (person, team `team-pilot`, the owner) with the `diff_hash` | graph version 4, 0.6 s after the approval |
| `s-20261014T201508Z-89820d6ec8525ddf` (second run, locals, parameters and base classes bridged) | 545 `add_evidence`, the whole run again | 112 evidence created, the 433 already held skipped; instructed in 1.1 s | not required (mode auto): no new contradiction | graph version 5 |

What the reviewer of the first submission saw in `get_submission` and `get_submission_diff`: 435 evidence created, no
node or link created, updated or retired; `status_transitions` hypothesis to asserted 427 and hypothesis to
contradiction 8, with the key of each link (section `status_transitions`, 435 rows); `introduced.contradiction` 8;
breaks elsewhere 0; link states elsewhere 0; `diff_hash` `19b346cc8ab5fa958387af2be5ee59fea7ec33ab623a4615feb494a2edf94e33`;
and a notification `review_requested` to `team-pilot`. The diff does not show the evidence itself (target,
citation, note): to judge the eight contradictions the reviewer read them in the delta file. Its completeness block
reports 0 violations for every constraint against 24, 7, 10 and 7 before, as if the evidence had resolved them;
`get_completeness` after the apply still finds 24, 7, 10 and 7. The approval comment says both.

The second submission re-sent the 433 unchanged evidence of the first one as no-ops (deterministic inline ids), added
the 110 new ones and a second note on the `code_implements` of XGrp04 and XOpt11, whose counts of cited data used had
grown. A re-run of the elevation therefore costs one instruction and writes only what changed.

After both, `functional/pilot` holds 6,226 hypothesis, 537 asserted, 243 gap and 8 contradiction elements (before
the elevation: 6,771 hypothesis, 243 gap).

## 2.7 What an agent sees

`get_element`, `get_evidence` and `get_history` on a raised link, `uses_data(treatment:XPILCA05->database/pilot::column:BRANCH.BRANCH_FLAG_TRGT2)`
(document citations and long notes shortened here; the hub holds them in full):

```json
{ "status": "asserted", "confidence": "asserted",
  "explanation": { "level_basis": "code", "caps": [], "status_rule": "asserted",
                   "next_step": "Human confirmation (a workshop or an arbitration) would raise this element to confirmed." },
  "evidence_count": 3 }
```

```json
{ "element_id": "l-depends_on-6117e96758d0cbe41e314399", "locator": {},
  "supports": [
    { "family": "document", "polarity": "supports", "resolution": "resolved", "target": { "element": { "key": "document:SPEC600" } },
      "citation": "<section 2.1.1 and requirement ids S_PIL_PIL05_600_010 to 060>", "note": null,
      "origin": { "principal": "functional-pilot", "at": "2026-10-14T19:14:53.521Z" } },
    { "family": "code", "polarity": "supports", "resolution": "resolved",
      "target": { "element": { "graph": "technical/pilot",
                               "key": "method:Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp#CBatchTransfer::CreateFilesBranchUrg" } },
      "citation": "Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp:669",
      "note": "Elevation: Executables_server/XPILCA05/ reaches CBatchTransfer::CreateFilesBranchUrg at depth 1 (CBatchTransfer.cpp > CBatchTransfer::CreateFilesBranchUrg); its body names \"GetBranchFlagTRGT2\" (bounded text search; no data_access link from this code).",
      "origin": { "principal": "elevation-pilot", "at": "2026-10-14T20:04:02.351Z" } },
    { "family": "inference", "polarity": "supports", "resolution": "not_applicable",
      "target": { "uri": "kanopai-functional:SPEC600/SPEC600-20261014T191443Z#resolution" }, "citation": null,
      "note": "Names resolved mechanically through the MCP before any link was written: get_element by na...",
      "origin": { "principal": "functional-pilot", "at": "2026-10-14T19:14:53.521Z" } } ],
  "contradicts": [], "overruled": [], "last_reaffirmed": null }
```

```json
{ "items": [
  { "at": "2026-10-14T19:14:53.521Z", "kind": "created", "submission_id": "s-20261014T191453Z-504987aaeafac00e", "principal": "functional-pilot", "reason": "created" },
  { "at": "2026-10-14T20:04:02.351Z", "kind": "level_changed", "submission_id": "s-20261014T200313Z-57547e8639b645d5", "principal": "elevation-pilot", "reason": "dependency", "from_confidence": "hypothesis", "to_confidence": "asserted" },
  { "at": "2026-10-14T20:04:02.351Z", "kind": "status_changed", "submission_id": "s-20261014T200313Z-57547e8639b645d5", "principal": "elevation-pilot", "reason": "dependency", "from_status": "hypothesis", "to_status": "asserted" },
  { "at": "2026-10-14T20:04:02.351Z", "kind": "evidence_added", "submission_id": "s-20261014T200313Z-57547e8639b645d5", "principal": "elevation-pilot", "reason": "add_evidence" } ] }
```

The same on the contradicted link `uses_data(treatment:XPILCA05->database/pilot::column:PAYT.CNTRY_ID)`:

```json
{ "status": "contradiction", "confidence": "hypothesis",
  "explanation": { "level_basis": "document", "caps": ["contrary"], "status_rule": "contradiction: contrary evidence or contradicts link",
                   "next_step": "Contrary evidence or a contradicts link exists. An arbitration (human evidence with overrules) settles it." },
  "evidence_count": 3 }
```

```json
{ "element_id": "l-depends_on-4842ba4b0a138d06989366cc", "locator": {},
  "supports": [
    { "family": "document", "resolution": "resolved", "target": { "element": { "key": "document:SPEC600" } },
      "citation": "<section 2.1.1 and requirement ids S_PIL_PIL05_600_010 to 060>", "origin": { "principal": "functional-pilot" } },
    { "family": "inference", "resolution": "not_applicable", "target": { "uri": "kanopai-functional:SPEC600/SPEC600-20261014T191443Z#resolution" },
      "origin": { "principal": "functional-pilot" } } ],
  "contradicts": [
    { "family": "code", "polarity": "contradicts", "resolution": "resolved",
      "target": { "element": { "graph": "technical/pilot",
                               "key": "method:Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp#CBatchTransfer::GenerateClassicTransfers" } },
      "citation": "Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp:990",
      "note": "Elevation, judged by the agent: The requirements of SPEC600 (S_PIL_PIL05_600_010 to 060) name PAYT.CNTRY_ID as the country of the payment whose SEPA-zone indicator decides between the URG and SEPA flows. The code written for this change (comment naming SPEC600, shortened here) takes that country from the payment's bank account instead: spCntryPayt = GetCntry(pSIPayt[nLigne].bank_cntry_id) in CBatchTransfer::GenerateClassicTransfers, and GetBankCntryId() of the grouping for grouped payments; PAYT.CNTRY_ID is read nowhere in the code reached from XPilca05 (depth 8). Same executable, same rule, another column (PAYT.BANK_CNTRY_ID): to settle in a workshop, by correcting the document or the code. Facts: PAYT.CNTRY_ID is not used by the code reached from Executables_server/XPILCA05/ (depth 8); CBatchTransfer::GenerateClassicTransfers, reached at depth 1 (CBatchTransfer.cpp > CBatchTransfer::GenerateClassicTransfers), uses PAYT.BANK_CNTRY_ID instead: it names \"bank_cntry_id\" at Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp:990.",
      "origin": { "principal": "elevation-pilot", "at": "2026-10-14T20:04:02.351Z" } } ],
  "overruled": [], "last_reaffirmed": null }
```

```json
{ "items": [
  { "at": "2026-10-14T19:14:53.521Z", "kind": "created", "submission_id": "s-20261014T191453Z-504987aaeafac00e", "principal": "functional-pilot", "reason": "created" },
  { "at": "2026-10-14T20:04:02.351Z", "kind": "status_changed", "submission_id": "s-20261014T200313Z-57547e8639b645d5", "principal": "elevation-pilot", "reason": "dependency", "from_status": "hypothesis", "to_status": "contradiction" },
  { "at": "2026-10-14T20:04:02.351Z", "kind": "evidence_added", "submission_id": "s-20261014T200313Z-57547e8639b645d5", "principal": "elevation-pilot", "reason": "add_evidence" } ] }
```

From these calls an agent learns what the document says, what the code does and where, who said each, and what to do
next. It does not learn from the history who approved the contrary evidence (the reviewer is on the submission, read
with `get_submission`), nor which evidence an `evidence_added` event added; the level and status changes carry the
reason `dependency` although evidence caused them.

## 2.8 Cost

| Step | Time |
|---|---|
| Reading the briefs and the ontologies, probing the hub (graph dumps, traversal prototypes) | about 15 min of agent time |
| Helper, its tests and six rounds of precision checks on samples of the evidence against the code | about 35 min |
| Judging the candidates (reading `CBatchTransfer.cpp`, `XCtl67.cpp` and the requirements) | about 3 min |
| `scan` (second run): 10 traversals (20,938 nodes, 12,639 traverse and lookup calls), 13,033 MCP calls in all, 654 files read (18.2 MB) | 51.1 s |
| `submit`: validate, open, append, close, instruct (each run) | 1.5 s, instruction 1.1 s |
| Review of the first submission by the owner, then apply | one call; applied 0.6 s later |

The machine steps take under a minute. The agent's time went into the reading rules (what counts as a use of a column
in pilot code, and what ties a shared column name to its table) and into checking them on the code: the first
rules attributed `cntry.cntry_id` to `PAYT` and `oGrantPlan.GetSEC_ID()` to `VSR`, which the qualifier and
declaration rules now refuse.

## 2.9 What would raise more

- **Screens and webservices** (1,593 links not searched): a producer that writes the functional graph would have to
  add their `code_implements` links (dialog classes of `Executables_client`, classes of `PlServerWS`); the elevation
  would then search them the same way.
- **The generic database layer**: `m_oData.SelectCle` reaches `PlDBClassCache<...>::SelectCle`, which calls back
  `DB<X>::assignSI` where the columns are read. The bridge stops at the inherited template method, so a use is found
  only where the business code names the column or an accessor named after it.
- **Accessors not named after the column** (`GetOrderAmount`, `GetFlagZoneSEPA`) are not recognized.
- **`data_access` links from the users**: the scanner attaches `row_mapping` and `header_constant` to declarations; a
  link from each method that names an `NTUPLE_` member or an `SI_` field would put them on the call path.
- **Calls CodeGraph resolved by a weak match** (2,323 `hypothesis` links not followed): following them would raise more
  links on weaker ground; the measurement keeps them out.

## 2.10 Reproduce

```sh
KANOPAI_API_KEY=dev-elevation-key CODEBASE=codebasetest ON_BEHALF_OF=operator \
  JUDGMENTS_FILE=producers/elevation/runs/judgments.json node producers/elevation/src/main.ts scan
KANOPAI_API_KEY=dev-elevation-key ON_BEHALF_OF=operator node producers/elevation/src/main.ts submit
```

Re-submitting the same delta writes nothing: inline evidence ids are deterministic, so the evidence already held is
skipped, and an unchanged contrary evidence does not ask for review again.
