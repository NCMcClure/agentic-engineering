---
name: doctor
description: Use when AGENTS.md, memory or status bloats, rules repeat, ./docs holds agent files, or a command fails because the machine lacks Node, git or the forge's command line.
---

# doctor

`W` below is `../../../agents` from the directory this file is in: the agents area, which holds the `aw` command line, its references and templates. Write it out as an absolute path wherever a command or an argument says `W`.

`aw doctor` finds what has grown, repeated, gone stale or landed in the wrong place. Repairs come in two kinds:
those a command does, and those that need a reader. Do the first kind first; it clears noise from the second.

## Step 1: Audit

```
node "W/scripts/aw.mjs" doctor
```

`aw` below is `node "W/scripts/aw.mjs"`: call it that way. `aw doctor --machine` is a different check, of the
machine instead of the repository: Node 22 or newer, git, and the command line of the remote's forge (`gh` or
`glab`), each with the fix for the person. Run it when a command fails for want of one of them; it installs
nothing and signs nobody in.


`--all` lists every finding (the default shows eight per code), `--accepted` lists the findings the project
accepted with the why of each (they are not counted: Step 3), `--json` is for scripts, `--html <file>` writes a
page for the owner (outside the repository: a report is not a repo file). If the last lines show no "since the
baseline", record one first with `aw doctor --baseline`.

*Done when: you have the finding counts by code, and a baseline exists from before your first repair.*

## Step 2: Mechanical repairs

| Finding | Command |
|---|---|
| `MEM_INDEX_STALE` (a missing index, or a generated one out of date) | `aw memory index`. It refuses while the tree has hand-written indexes: there, add the missing line or file by hand in the form of its neighbours. |
| `DEC_INDEX_STALE` (a missing index, or a generated one out of date) | `aw decisions index`. It refuses over an index written by hand, which reports as `DEC_INDEX_HANDWRITTEN` instead. |
| `GEN_TWIN_MISSING`, `CLAUDE_CHAIN` (a missing twin) | `aw twins` |
| `CONTRACT_MISSING`, `CONTRACT_STALE` (another version) | `aw setup --apply` |
| `ROOT_PLUGINS` (the root `AGENTS.md` does not introduce the project's plugins, or the section is out of date) | `aw setup --apply`: it writes only the marked § Agent plugins. A plugin the project does not use comes out of `plugins` in the config, not out of the section by hand. |
| `ROOT_OLD_ADDRESS` (a line of the root `AGENTS.md` names a skill, an agent or a tool under a name the plugin had before) | Write what the finding gives in its place. An agent that follows the old one is told there is no such skill. |
| `MEM_FRONTMATTER` (the file's date and `updated` differ) | `aw memory touch <slug>` |
| `MEM_INDEX_PLACEHOLDER` (a folder's index still says `<one line: what belongs in this folder>`) | Write the folder's one line in its place, from what its memories hold; then `aw memory index`. |

*Done when: `aw doctor` no longer prints any of these codes as a warning.*

## Step 3: Repairs that need a reader

Work by code, largest files first, critical findings before all (`HUB_ISOLATION`, `CONFIG_INVALID`, a status
memory over three times its budget). **Never delete the owner's prose without showing it:** move text with its
wording intact, and quote in your report every passage you removed rather than moved.

| Finding | Repair |
|---|---|
| `ROOT_SIZE`, `ROOT_STATUS_PROSE` | Slim the root `AGENTS.md`: keep what the project is, the repo map, the commands, and each rule in five lines. Move a rule's why to a decision or a memory and link it; status to the status memory and cards; a folder's detail to that folder's hub; generic contract text out (it is in `.agents/README.md`). |
| `HUB_*` | The `hubs` route. |
| `STATUS_*`, `MEM_FILE_SIZE`, `MEM_FOLDER_OVER`, `MEM_HOOK_LONG` | Consolidation, in `W/references/memory.md`: split by topic, split the folder, rewrite the description, compact status to Goal, Current focus and Known issues. |
| `MEM_SLUG_DUP`, `MEM_NAME_MISMATCH`, `MEM_ROOT_LOOSE`, `MEM_LINK_DANGLING` | Rename to `<date>-<slug>.md` with `git mv`, move into a category folder, fix or drop the link. |
| `MEM_INDEX_HANDWRITTEN` (info) | Nothing is wrong: the index was written by hand, and `aw memory new` and `touch` change one line of it at a time. Converting is the owner's decision. To adopt: move what each list line says beyond its memory's `description` into that description (160 characters, `MEM_HOOK_LONG`) or the memory, then `aw memory index --adopt`, and read the diff. |
| `DEC_INDEX_HANDWRITTEN` (info) | Nothing is wrong: `.agents/decisions/README.md` was written by hand, and `aw decisions new` adds one line to it. Converting is the owner's decision: move what its lines say beyond number, title and status into the records, then `aw decisions index --adopt`, and read the diff. |
| `MEM_SHARED_CANDIDATE` | If it holds on any project: `aw learn add`, then delete the memory or leave one line pointing at the learning. |
| `DUP_RULE` | Choose the single home with `W/references/homes.md` (a rule: the root `AGENTS.md`). Keep that copy; replace the other with a link. If the copies disagree, ask the owner which is right. |
| `DOCS_AGENT_FILE` | `git mv` the file or folder to the home the finding names, then `aw decisions index` and `aw links`, and fix every link and path the move broke (code comments too: search for the old path). |
| `GLOSSARY_*`, `DEC_*` | The `decisions` route. |
| `LINK_BROKEN`, `PATH_MISSING` | Fix the link or the path. A path named before it exists goes into `links.planned` of the config; build output into `links.notChecked`. |
| `KANBAN_OLD_FOLDER` | The session hook moves an old `.agents/board` by itself; where both folders exist, merge the old one's cards into `.agents/kanban` by hand and delete it. |
| `KANBAN_UNTRACKED` | The config says the board is shared (`kanban.tracked`) and nothing of it is committed. Ask the owner: commit the folder, or take the key out for a local board. |
| `TASKS_TWO_HOMES`, other `KANBAN_*`, `GATE_OWED_OLD` | The `board` route. |
| `BRIEF_UNTRACKED`, `BRIEF_SIZE` | Track the brief; move rules that bind beyond a round into the root `AGENTS.md` and link them. |
| `BRIEF_STRAY` (a file named like a brief or a hand-over outside `.agents/briefs/`, often in a git-ignored scratch folder) | Read it. Move what holds for every round into `.agents/briefs/common.md`, and each lasting fact to its home: a rule to the root `AGENTS.md`, a lesson to memory, a task to a card, a ruling to a decision. Then delete the file, and quote in your report what you dropped. A file that is no brief: rename it, or narrow `briefs.stray` in the config. |
| `CONFIG_INVALID` | The `guard` route. |

### Accepting a finding instead of repairing it

A finding is sometimes right about the file and wrong about the project: a directory that mixes loose files with
sub-folders because every command names one of those files, a reference memory that is the approved plan as
written. Then the repair would cost more than the finding, and the entry goes into `accept` of
`.agents/agent-works.json`:

```json
"accept": [{ "code": "HUB_MIXED_DIR", "path": "apps/hub/src", "why": "cli.ts is the path every run command names" }]
```

- **Only with the owner's say.** Accepting is the owner's decision, never an agent's way to a clean run: ask, with
  the finding and what repairing it would take, and wait for the answer. A finding you merely have no time for is
  a card (`aw board add`), not an entry.
- **The why is written down**, in the entry, as the owner gave it: a reader a year on must see why it stays.
- One entry per place: the exact path, or a glob where the name carries a date. Never a glob wide enough to take
  findings nobody has looked at.
- Critical findings and `CONFIG_INVALID` cannot be accepted. `ACCEPT_UNUSED` (info) names an entry that no longer
  matches anything: remove it.
- `aw doctor --accepted` lists what is accepted, each with its why. The syntax:
  `W/references/guard-config.md`, § Accepted findings.

*Done when: each remaining finding is either repaired, accepted by the owner with its why in the config, or
listed in your report with the reason it stays.*

## Step 4: Compare with the baseline

```
aw doctor
```

Its last lines print what moved since the baseline: sizes and counts per code. Report those lines, the passages
removed, and the questions that wait for the owner. Record a new baseline only when the owner accepts the state.

*Done when: no critical finding is left, and your report holds the before → after lines from `aw doctor` itself.*
