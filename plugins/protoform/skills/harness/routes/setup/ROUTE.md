---
name: setup
description: Run to set a repository up for agent work, adopt the agent files it already has, or install the aw launcher. A person starts it.
---

# setup

`W` below is `../../../agents` from the directory this file is in: the agents area, which holds the `aw` command line, its references and templates. Write it out as an absolute path wherever a command or an argument says `W`.

`aw setup` writes what is missing and never overwrites what is there. On a repository that already has agent
files it keeps the prose, reports what is in the wrong place, and leaves every move to you and the owner.

## Step 1: Plan

```
node "W/scripts/aw.mjs" setup --plan
```

`aw` below is `node "W/scripts/aw.mjs"`: call it that way.

It writes nothing. Read every line: `create`, `add to`, `regenerate`, `move`, `twins` are what `--apply` will do;
`keep` is yours and stays; `REPORT` is something in the wrong place, with the commands that move it.

*Done when: you can say whether the repository is fresh or adopted, and you have the list of REPORT lines.*

## Step 2: Interview the owner

Ask only what the plan and the tree did not answer, in one batch:

1. **CLAUDE.md twins:** `link` (a tracked symlink to `AGENTS.md`; the default, and the one-line file on Windows),
   `generated` (git-ignored one-line files, healed at session start), `committed`, or `off`.
2. **The kanban board:** local to this machine (the default: working state, kept out of git, and it may follow
   GitHub or GitLab issues with `aw board remote on`), or shared through git (`"kanban": { "tracked": true }` in
   the config, and the folder committed).
3. **Owner files:** files local to the owner's machine that must never be staged or edited by an agent.
4. **Generated files:** paths written by a tool, and the command that writes them.
5. **Scarce resources:** applications or devices of which one runs at a time, the commands that start them, and
   whether one exists per project or per machine.
6. **Expensive runs:** commands whose cost grows with a count (a test matrix, a render suite), and how many items
   are free.
7. **Shared counters:** numbers several branches bump (a schema or format version).
8. **For each REPORT line**, what to do now:
   - decision records under the user docs (`docs/adr`), a glossary at the root or under the docs: move with
     `git mv`, or leave for later;
   - an old `.agents/board`: move it (it keeps working until then);
   - a `.plan/` workspace: planning moves it to `.agents/plan/` itself;
   - a `.perceptual-loop/` folder: its applications become `resources` in the config;
   - a root `CLAUDE.md` with content of its own: move the content into `AGENTS.md`;
   - an `.agents/README.md` this plugin did not write: merge it into `AGENTS.md`, or delete it.

*Done when: every question has an answer or an explicit "later", and each "later" is a line in your report.*

## Step 3: Apply

```
aw setup --apply --twins <link|generated|committed|off> --kanban <tracked|ignored>
```

`--kanban ignored` also names the board's folder in `.gitignore`; for a shared board pass `--kanban tracked`, which
records `"kanban": { "tracked": true }` in the config it writes. Then, for each move the owner agreed to, run the `git mv` the plan printed (a tracked `.agents/board` moves with
`git mv .agents/board .agents/kanban`; an untracked one with `--move-board`), then `aw decisions index` and
`aw links` to find what the moves broke. Fill answers 3 to 7 into `.agents/agent-works.json`: that is the `guard`
skill's Step 2, and `W/references/guard-config.md` documents every key. The generated
files name the project after the folder of its main working tree (a worktree's own folder is never the name); when
the folder is not the project's name, set `"name"` in the config and run `aw setup --apply` again.

`aw setup --apply` fills the templates of `W/assets/templates`: `config.json`,
`agents-readme.md`, `agents-root.md`, `memory-index.md`, `status.md`, `glossary.md`, `gitignore-twins`,
`gitignore-kanban`. Do not write those files by hand.

*Done when: a second `aw setup --plan` shows no `create` line and only the REPORT lines the owner deferred.*

## Step 4: Fill what only a reader of the code can write

- A new root `AGENTS.md` has four placeholders in angle brackets: what the project is, the repo map, the
  commands, the rules. Fill them from the code and the README. 200 lines at most.
- The status memory's Goal, from the owner.
- Hubs for the non-leaf code directories: the `hubs` route.
- An existing root `AGENTS.md` is not rewritten here, except for one marked section, § Agent plugins, which
  `--apply` puts in or brings up to date: which plugins the project works with, what each is for and when to open
  each skill. Every session and sub-agent loads the root file, so this is what primes them. The list is `plugins`
  in the config; ask the owner which of the three the project uses if that is not plain. Slimming the rest is the
  `doctor` route.

*Done when: no `<…>` placeholder is left in the root `AGENTS.md` or the status memory.*

## Step 5: The launcher and the permission rule

Both change the owner's own machine. **Ask before each; do neither unasked.**

- `aw setup --install-launcher [DIR]` writes `aw` and `aw.cmd` into a folder on the PATH (default `~/.local/bin`),
  so plain `aw` runs in the owner's terminal and in PowerShell. The skills need none: they call the script by its
  path. So must you here: a launcher an older version wrote answers to `aw` with that version, which would write the
  same launcher again.
- One allow rule lets agents and sub-agents run `aw` without a prompt: `Bash(aw:*)` in `permissions.allow` of the
  owner's Claude Code settings, for sessions where `aw` is on the PATH. Everything outside the repository goes
  through that one command, so one rule covers it. Show the owner the line; add it only on a yes.

*Done when: the owner has answered both, and `aw --help` runs in the shell the owner uses.*

## Step 6: Baseline

```
aw doctor --baseline
```

It records today's sizes and finding counts; later runs print what moved. Commit the set-up (everything under
`.agents/`, the root `AGENTS.md`, `.gitignore`, staged by path) on a branch and take it through the project's
cadence without waiting for approval, unless the owner asked to approve a step. Report the counts. Findings on
an adopted repository are the `doctor` route's work, not a failure of setup.

*Done when: the baseline is written, and the set-up is committed, and the owner has the finding counts.*
