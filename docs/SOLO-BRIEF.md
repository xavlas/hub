# Solo consultant chantier: brief

Decided by the product owner on 2026-12-02, by questions. Target: **v0.26**, handed to colleagues for first trials.

## The yardstick

A consultant **alone with his agent**, holding the field zip, the method it ships and a mission fiche, carries a use
case on **one application made of several linked repositories**. No call to the product's author. Success is not the
deliverable alone: the graphs the case needs are in the hub, complete and reliable enough to produce the promised
deliverable **and other deliverables on the same graphs**. First results fast, coverage raised step by step; the hub
and the agent tell him where coverage is weak and what to do next.

Principles the method carries: (1) programmatic first, so re-indexing costs no tokens; (2) agent completion by
perimeter (a journey, a module), never the whole application; (3) completion by peers (queue, workshops); (4) a balance
between loading into the hub and computing on demand; (5) a cost and fan-out check before adding a graph.

## Measured facts (hub v0.25, 2026-12-02)

Five read-only assessments, kept outside the repository (`local/solo/*.md` in the main checkout, git-ignored):
`consultant-framing.md` (the yardstick), `solo-common.md`, `solo-cases-1-4.md`, `solo-case-3.md`, `solo-cases-2-5.md`,
`mission-gaps-triage.md`. Verdict: no use case is carried by a consultant alone on several repositories today.

- The zip ships three documents only (`scripts/package/main.ts`, `stageTemplate`): the use case fiches and the agent's
  guide (witness levels, traps, wiring) stay in the repository.
- Nothing turns an RFP, objectives and use cases into a list of graphs and an adaptation plan.
- Nothing writes business rules from code: the mission's "two verified passes" were a workflow and a script built on
  site. `skills/kanopai-functional`, cited in two documents, never existed.
- `view:rule_perimeter` stops at two hops and does not follow calls: an impact analysis sees only what was written in
  `functional` and `process`.
- No path from a screen or an entry point down to the tables (`traverse` stops at depth 4); no link between
  repositories (an HTTP call from one to an entry point of another); the screens reader ignores `.ts`/`.tsx`.
- Coverage is not measured: the hub says what is unread, not what is read and linked.
- Review rules (`server/src/submission/service.ts`, `review`): tools never review, nobody approves a submission made by
  or on behalf of himself. Alone on a workstation, every view, ontology and breaking re-run stops the agent.
- Mission orders of magnitude for one journey: first pass 27 rules of 47 in 12 minutes (about 132k tokens), second pass
  with a verifier 40 to 43 of 47.

## Decisions

1. **Scope of v0.26 (option A)**: everything below except the kernel lot. The hub's core (how graphs are replaced, how
   cross-graph links are classified) is **not** modified in v0.26.
2. **Kernel lot (option C)** follows on its own branch if time allows: "to review" when the code under a rule changed
   (M-048), corrections that survive a re-read (M-047). It never enters the v0.26 zip.
3. **Stability rule**: a lot that is not green (lint, unit tests, its own integration tests) stays on its branch and
   out of the zip.
4. **Approval alone**: the agent performs the approval on the consultant's explicit go, recorded in the consultant's
   name with his words. Off unless configured; the multi-person rule is unchanged elsewhere.
5. **Catalog rule**: an ontology enters `catalog/` only once proven on public data (Apache OFBiz) with a reference
   connector, a view and a deliverable. The ontologies of use cases 2 and 5 ship as **drafts outside the catalog**.
6. **Reader corrections of the mission** do not enter the product now. The method tells the next consultant how to get
   through them (recipe sheet).
7. **Not in v0.26**: the TypeScript front profile of the screens reader, connectors for use cases 2 and 5.
8. Confidentiality: no client name, no client term, no real path, no copied code, anywhere. Cite "the mission".

## Fixed names (every lot uses these, none renames them)

| Thing | Name |
|---|---|
| Method, shipped in the zip | `docs/METHOD.md` |
| Use case cards, shipped in the zip | `docs/USE-CASE-CARDS.md` |
| Skills | `kanopai-mission-plan`, `kanopai-rules`, `kanopai-document`, `kanopai-coverage`, `kanopai-chain` |
| Launcher commands | `kanopai review <submission> approve\|reject --go "<words>"`, `kanopai decide <proposal> approve\|reject --go "<words>"` |
| Review mode recorded | `review_mode: "delegated_go"`, `decided_by: <the consultant>` |
| Views | `view:code_reach_up`, `view:chain_coverage`, `view:rules_coverage`, `view:entry_point_chain`, `view:table_writers` |
| Derived link, entry point to data | `reaches_data` |
| Link between repositories | `calls_remote` |
| Ontology drafts | `docs/examples/ontology-drafts/dependencies-1.0.0.yaml`, `contributions-1.0.0.yaml` |

## Lots

Each lot has its own branch and worktree, owns the files listed, and touches no other file. A lot is done when its
code, tests and skill texts are committed on its branch, `pnpm lint` and `pnpm test:unit` are green there, and its own
integration tests pass.

| Lot | Branch | Owns | Delivers |
|---|---|---|---|
| L1 approval and wiring | `solo/approval` | `server/src/submission/**`, `server/src/core/principals.ts`, `scripts/package/template/**`, `frontend/src/**` (review labels only), `skills/kanopai-operate`, `skills/kanopai-onboarding`, `skills/kanopai-view`, `skills/kanopai-adapt` (approval paragraphs only), `docs/GUIDE-AGENT.md` (rule on approval only), `docs/DESIGN.md` (review section only) | Decision 4 end to end: server review mode, the two launcher commands, the field principals template, `app add` and seed views recorded in the consultant's name in that mode; `kanopai skills install` writes the agent's `.mcp.json` (M-002); `README-FIRST.md` corrected and pointing to `docs/METHOD.md` |
| L2 method and zip | `solo/method` | `docs/METHOD.md`, `docs/USE-CASE-CARDS.md`, `skills/kanopai-mission-plan`, `skills/_kit/**` (new templates), `skills/README.md`, `scripts/package/main.ts` and its tests, `docs/DEMO-EIL.md` and `docs/EIL-DEMO-BRIEF.md` (the stale skill name only) | The general method (table of contents of `solo-common.md`), the five cards in English and agent-shaped, the framing skill, the recipe for N repositories, the cost card, the rule "corrections are replayable scripts", the Java recipe sheet (themes of `solo-case-3.md`), all shipped in the zip with `docs/GUIDE-AGENT.md` |
| L3 rules and document | `solo/rules` | `catalog/functional/1.1.0.yaml`, `producers/functional/**`, `producers/process/src/render.ts` and its tests, `skills/kanopai-rules`, `skills/kanopai-document` | `functional@1.1.0` (rule `condition` and `effect`, a completeness that does not penalise rules read from code); a writer of the two pure deltas of one journey, bounded to one process, searching before creating; the two skills; the standalone BPMN page without network |
| L7 drafts | `solo/drafts` | `docs/examples/ontology-drafts/**` and one test that loads them | The two drafts with a README: what to propose, which connector to write, measured fan-out, the pseudonym rule |
| L4 views and coverage | `solo/views` | `compose/config/seed-views.ndjson` (three views), `skills/kanopai-coverage`, `skills/kanopai-impact` | `view:code_reach_up`, `view:chain_coverage`, `view:rules_coverage`; the coverage skill naming the weakest link and the next action; `kanopai-impact` using the upward view |
| L5 chain | `solo/chain` | a chain producer (new, or `producers/elevation/**`), its catalog change, `compose/config/seed-views.ndjson` (two views), `skills/kanopai-chain` | `reaches_data` per entry point, programmatic; `view:entry_point_chain`, `view:table_writers`; the deliverable skill of use case 3 |
| L6 remote calls | `solo/remote` | the catalog change for `calls_remote`, its reader, `fixtures/toy-webapp/**` (a second repository), launcher support for a part with its own repository | The link between repositories, proven on the fixture; unmatched calls declared as gaps |

L1, L2, L3 and L7 run first; L4, L5 and L6 are cut from the integrated result.

## What done means for v0.26

- `pnpm lint` and `pnpm test` green on `feat/solo-consultant`.
- The zip builds for `win-x64` and `darwin-arm64`, and contains the method, the cards and the agent's guide.
- A blind rehearsal on Apache OFBiz: an agent holding only the zip and the method declares the application, loads it,
  measures coverage, writes the rules of one journey, produces the impact analysis of one rule, the chain of one screen
  and the document of one journey, approving on a recorded go. Its report lists what blocked it.
- `docs/GUIDE-COLLEGUE.md` and `docs/GUIDE-AGENT.md` updated; decisions recorded in `docs/DECISIONS.md` (French).
