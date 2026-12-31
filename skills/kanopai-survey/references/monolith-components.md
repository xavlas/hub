# Components of a monolith by business domain: the deep read

Open this file only when the consultant asks for the components of a monolith by business domain (skill section 7).
The quick proposal reads nothing more than the first pass; this read opens code, so it costs tokens and time, and it
starts only after you have announced that cost and the consultant has said go.

When it is worth it: the folders of the monolith are technical layers (`web/`, `service/`, `dao/`), or one module
holds several trades, so the quick proposal would draw layers or one big disc. When the build modules already carry
business names, as in Apache OFBiz (`applications/accounting/`, `applications/order/`, `framework/entity/`), the quick
proposal is the answer: say so instead of offering the deep read.

## 1. Announce the cost, then wait

Compute it from what the survey already counted, never from a guess:

1. **Scope**: the monolith's paths, or only the module the consultant wants split.
2. **Files the read would open**: not the whole code, but the files that carry business words, counted with the
   first pass's file list (`files-<repository>.txt`, or `git ls-files <path>` if it was deleted): entity or table
   definitions, DDL, service or transaction definitions, controllers and screen menus, label bundles. Give the count
   and their size (`wc -c`); the package tree itself costs nothing (folder names only).
3. **Tokens**: about one token per four bytes read, doubled for reasoning and writing. Above about 2 MB of such files,
   read a fixed sample per folder (the first files in sorted order) and say so.
4. **Time**: in workflow hours, a judgement, not measured; for scale, an agent wrote the rules of one journey in about
   12 minutes and 130,000 tokens.

Tell the consultant: the scope, the file count and size, the token range, the time range, what the quick proposal
already gives, and what the deep read adds. Then stop until the go. If the cost is too high, propose a narrower scope:
the one module that mixes trades.

## 2. Where the domains show

From the cheapest source to the most expensive; stop as soon as the domains are clear.

- **Package or folder segments below the technical layer**: `com/example/web/order/`, `com/example/service/order/`,
  `com/example/dao/order/` name one domain, Orders, across three layers.
- **Entities and tables**: their names and prefixes (`ORD_`, `INV_`, `CUST_`) often are the domains; the DDL and the
  entity definitions give them without reading any logic.
- **Entry points**: URL prefixes of controllers, menu entries of screens, names of service definitions.
- **Labels**: the client's words for each domain, in the label bundles and the screen titles. Use them for the names.
- **History**, only if the above leave folders undecided: files that change together (`git log --name-only -- <path>`)
  belong to the same domain.

## 3. From domains to paths

1. Write the vocabulary: one line per domain, its name in the client's words and the words found for it (package
   segments, table prefixes, URL prefixes).
2. Map each folder to one domain, layer by layer. A domain's `paths` then holds one folder per layer, sorted.
3. A folder that serves several domains goes to the domain whose entities it uses most: count the references to each
   domain's entity names with `git grep -c`, the largest count wins. A tie, or code used by all domains alike, goes to
   a shared technical component (`Common services`) or stays out of the list; ask only when it changes the map.
4. Keep the rules of a good list (`references/outputs.md`, the `components` field): no path inside another, every
   path inside the application's paths, about 5 to 25 components. Files left at the root of a layer folder (`web/`
   itself) belong to no component.

The same code must give the same list on a second run: the mapping comes from the vocabulary and the counts, not from
taste. Write both in the report, under the monolith's components.

## 4. What you hand back

- `components` in `applications.json` as for any monolith, each `"status": "proposed"` until the consultant confirms
  it; a name that came from a client document keeps its `document` reference.
- In `REPORT.md`: the vocabulary, the mapping table (folder, domain, rule that decided it), the share of files that
  belong to no component, and the tokens and time spent against what you announced.
- Then stop: the consultant renames, merges and drops, as for the quick proposal.
