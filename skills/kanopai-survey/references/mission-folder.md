# Working in a mission folder

Open this file when the survey runs in a mission folder (skill, ground rules). It changes four things: the opening
questions start from the fiche, the code may come from three kinds of source, every file dropped in the folder is
listed in an inventory, and the outputs go to the folder's `survey/`. Everything else in the skill holds as written.

Contents: 1. Recognise it. 2. The fiche. 3. The code. 4. Cloning. 5. The inventory of the folder. 6. Where things go.

## 1. Recognise it

A mission folder holds `MISSION.md` and a `code/` folder: the current folder, or a `mission/` folder in it. Below,
`mission/` is that folder, wherever it is. Its layout is the same in every mission; never move, rename or add a folder
in it:

```
mission/
  MISSION.md      the fiche, filled by the consultant
  code/           one folder per repository; repositories.txt: one git link or one absolute local path per line
  docs/           architecture/  functional/  operations/
  database/       table and procedure scripts, schema exports
  workshops/      notes and minutes
  misc/           everything else
  survey/         what the survey writes
  deliverables/   what the mission produces (not the survey's)
```

## 2. The fiche

Read `mission/MISSION.md` before anything else. Its seven numbered headings are the seven opening questions of the
skill (section 2), in the same order. A heading with an answer under it settles its question: do not ask it again. Ask,
one at a time, only the questions whose heading is empty (a lone `-`) or whose answer the folder contradicts (a
repository the fiche names that is neither in `code/` nor in `repositories.txt`; a document it cites that is not in
the folder). The answers, the fiche's and the consultant's, go into the report as before. The fiche is the
consultant's: edit it only when he asks.

What section 5 of the fiche forbids is never opened, wherever it sits in the folder: its files may be listed (name,
size, date) for the inventory, never read.

## 3. The code

Three kinds of source, often mixed:

- **A folder in `mission/code/`**: one repository each. Its id is the folder's name.
- **A local path in `repositories.txt`**: an absolute path to code that stays where it is (several gigabytes, a
  read-only share). Read it there; write nothing in it, as in any repository. Its id is the last part of the path.
  A relative path is a question: ask for the absolute one.
- **A git link in `repositories.txt`** (`https://`, `ssh://`, `git@`, `file://`, or ending in `.git`): cloned under
  section 4, then a folder of `mission/code/` like the others.

In `repositories.txt`, blank lines and lines starting with `#` are ignored. Run the inventory commands of the skill
(section 4) from each repository's root with `OUT` set to the absolute path of `mission/survey`. In `applications.json`,
`location` is `code/<id>` for a repository inside the folder (the set-up resolves it against the folder that holds
`survey/`) and the absolute path for one outside.

## 4. Cloning

The survey's only network access, in a mission folder only, for the links of `mission/code/repositories.txt` only.

1. Before the first pass, show the consultant the links, one per line, and ask once whether to clone them. Without a
   clear yes, clone nothing: each link becomes a `repository-link` line of the inventory and a question in the report.
2. With his yes, clone each link into `mission/code/<id>`, `<id>` being the last part of the link without `.git` (a
   folder that already exists is skipped, and said). Use the access already set up on this machine, and nothing that
   could stop on a prompt or fetch more: in bash, from `mission/`, `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never
   GIT_LFS_SKIP_SMUDGE=1 git clone --no-recurse-submodules <link> code/<id>`; in PowerShell set
   `$env:GIT_TERMINAL_PROMPT = "0"`, `$env:GCM_INTERACTIVE = "never"` and `$env:GIT_LFS_SKIP_SMUDGE = "1"` first. For an
   `ssh` link, add `GIT_SSH_COMMAND="ssh -o BatchMode=yes"` unless `git config --get core.sshCommand` prints a command
   of the machine's own. A full clone, never shallow: the dates come from the history.
3. If git asks for or fails on a password, a token, a key passphrase, a host key or any other credential, stop cloning
   at once. Do not retry, do not try another protocol, account or link; hand over: the consultant clones it himself
   into `mission/code/`, then you go on. Never ask him for a credential, never type one. A link that holds one
   (`user:password@`, a token in the address) is not cloned and is never copied into an output: say so.
4. Nothing else goes to the network: no submodule, no large-file fetch, no `fetch` or `pull` later, no link found in
   the code or in a document. Once cloned, a repository is read-only like any other.

## 5. The inventory of the folder

`mission/survey/mission-inventory.tsv` lists every file dropped in the mission folder. Nothing is converted or
extracted: the inventory says what is there; you open a document when the survey needs it, as any other file. Each run
rewrites it whole.

Format, always the same: UTF-8, tab-separated, a header line, one line per file, sorted by `path` (`LC_ALL=C` order).

```
path	kind	bytes	modified	what
code/shop/	repository	48213504	2026-11-30	git repository, 3,412 files, Java and TypeScript
database/schema-2026.sql	sql	182344	2026-10-02	table and procedure scripts of the order schema
docs/architecture/overview.pdf	document	2311090	2026-06-14	architecture overview (from its name)
```

| Column | Value |
|---|---|
| `path` | relative to `mission/`, with `/`; a repository folder ends with `/`; a repository outside: its absolute path; a link not cloned: the link |
| `kind` | one of `repository`, `repository-path`, `repository-link`, `document`, `spreadsheet`, `presentation`, `diagram`, `image`, `sql`, `schema-export`, `email`, `archive`, `other` |
| `bytes` | the size; for a repository, its whole size; `-` for a link not cloned |
| `modified` | `YYYY-MM-DD`: the file's date; for a repository, its last commit (or newest file); `-` for a link |
| `what` | a few words, no tab: from the name and the folder, and for a text file its first lines; `(from its name)` when the file was not opened; `forbidden: not opened` for what the fiche forbids |

One line per repository, never per file in it (`inventory.txt` covers the code). An archive is one line, never
unpacked and its content never listed. Left out: `MISSION.md` and `README.md` at the root, `survey/`, `deliverables/`,
and the agent's own files (`.claude/`, `.mcp.json`, `CLAUDE.md`, `AGENTS.md`, the gaps file, the field journal and the
folder of its runs). A file in an unexpected folder is listed where it is, never moved.

Sizes and dates, from `mission/` (keep the first ten characters of a date; then add `kind` and `what` yourself):

```sh
find . -type f ! -path './survey/*' ! -path './deliverables/*' ! -path './code/*' ! -path './.claude/*' \
  -exec stat -c '%s|%y|%n' {} + 2>/dev/null \
|| find . -type f ! -path './survey/*' ! -path './deliverables/*' ! -path './code/*' ! -path './.claude/*' \
  -exec stat -f '%z|%Sm|%N' -t '%Y-%m-%d' {} +        # the first form on Linux and Git Bash, the second on macOS
du -sk code/*/                                        # repository sizes, in kilobytes
```

PowerShell: `Get-ChildItem -Recurse -File | ForEach-Object { '{0}|{1:yyyy-MM-dd}|{2}' -f $_.Length, $_.LastWriteTime,
$_.FullName }`, then the same folders left out.

## 6. Where things go

- **The outputs** (`references/outputs.md`) and the working files of the inventory commands: `mission/survey/`.
  Nothing else is written in the folder, except the clones of section 4 in `mission/code/`.
- **The architecture document of a monolith** (skill section 7): `mission/docs/architecture/`. One already there
  answers the question of section 7; when several are there, ask which one names the parts. The list drawn from it is
  still shown to the consultant, who corrects or confirms it. A component taken from it
  carries `document` with the file's path in the folder, its title and page.
- **The report** says, in its section on documentation, which files of the inventory were opened for the survey.
