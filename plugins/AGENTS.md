# plugins: what the agents load

One plugin ships everything: `agentic-engineering`, installed as
`agentic-engineering@agentic-engineering`. It is the only directory here: what is new
goes in as one of its areas.

A plugin never references a file outside its own directory: installs are
cached copies, so `../` paths out of it break.

## Layout

- `agentic-engineering/` - the plugin. `.claude-plugin/plugin.json` carries the one
  version, and `CHANGELOG.md` has it as its top entry.
  - `skills/start-here/` - the entry skill, the only one a person types. It
    routes any prompt to one route or a short ordered chain, from the
    directory of every route in its `SKILL.md`. `guided.md` beside it is the
    menu a person gets with no task in a fresh session. The directory is
    generated from each area's `door.json`, the menu from `start-here.json`.
    Descend to change how a task is routed, what a person is asked, or where
    a use hands off.
  - `skills/<area>/` - an area: a skill an agent calls with a route as the
    first word of its arguments. `door.json` says which routes it has and the
    cue for each; `SKILL.md`'s frontmatter and `## Route` table are generated
    from it. `routes/<route>/ROUTE.md` is a route, a document the area reads
    by path. The area's scripts, hooks, and assets sit beside them, with,
    under `history/<old-name>.md`, the changelog of each plugin it was made
    from, which takes no new line. An area has no README: what a person
    reads about it is its Guide page under the root's `docs/guide/`, and its
    Admin pages under `docs/admin/`.
  - `hooks/` - the one hook map (`hooks.json`), the session helper that
    prints every area's critical lines (`critical-context.mjs`,
    `session-start.mjs`), and the briefing. An area's own guards and checks
    stay in `skills/<area>/hooks/` and are registered here.
  - `lib/` - the one copy of what several areas use: `provider.mjs` (GitHub
    and GitLab through `gh` and `glab`), `shell-words.mjs` (the command lexer
    the guards read a Bash call with), `verify-hubs.mjs`, `data-home.mjs`
    (an area's folder in the plugin's data directory), `dcc-run.mjs` (find an
    external 3D tool and run a job in it, judged by its result file),
    `narrative-plan.mjs`
    (the plan a draft, a deck and a film cite: its shape, sealed states and
    beat coverage).
  - `agents/`, `.mcp.json`, `bin/` - the subagents, the MCP server, and the
    `aw` launcher, each the plugin's own and named with no area.

## The areas

Each is `agentic-engineering/skills/<name>/`.

- `agents` - a kanban board the person and the agents share, a goal run from
  it as subagents or child sessions in their own worktrees, machine-wide
  locks and leases, and the `aw` CLI with every agent-works hook, lib, and
  reference behind it (harness's setup routes run on the same CLI). Descend
  to change a check, the card format, the board pane, or what a session is
  told.
- `delivery` - team git conventions: hooks that judge a commit, a
  push and a stop, a scaffold, and routes to ship, land and test. Descend to
  change a rule, the scaffold a repo gets, or how a change request is landed.
- `planning` - spec, plan, build, as files under `.agents/plan/` (the
  project's) and `.agents/plans/<name>/` (one feature's or task's).
  Descend to change a phase of that workflow or its status scripts.
- `code` - write only what the task needs, reuse before building,
  delete the rest behind validate-or-revert, and track debt; and reorganize a
  drifted repo in stages, each validated and reverted on red. Descend to
  change the ladder line, a scan, a stage, or the recon a stage reasons from.
- `docs` - user docs that move in the same change as the code, one checker
  for missing, stale and broken pages, and a README check (`references/`,
  `scripts/docs-check.mjs`, `scripts/readme-check.mjs`); a system map
  extracted from `@system` annotations and checked against the import graph,
  with the Miro board loop that draws it (`scripts/system-map.mjs`, the
  `miro` route's generators, lint, live check, pull); and animated figures:
  a kit of shapes copied into the repo (`kit/`, `blank/`), studies
  (`studies/`), a studio that renders drafts and stills (`app/`), and the
  `pt` CLI (`scripts/pt.mjs`); and decks, by the `present` route: a
  `deck.json` beside a narrative plan, a deck tier of the kit (`kit/deck/`),
  and a .pptx builder installed on consent (`pptx/`). Descend to change the
  writer contract, a checker, what the map checks, how a board is built, the
  kit, the studio, or how a deck is checked and built.
- `design` - checks for work judged by eye or ear: reproducible shots,
  metrics, sheets, a blind critic, and a review queue for the person; a
  UI walked as a first-time visitor (journey, saliency, blind readers);
  video, by the `video` route: one camera-move format with a recipe catalog
  (`assets/camera/`), a library and pin, scripts that run inside Blender and
  the Unreal editor (`scripts/dcc/`), a cut list assembled by ffmpeg, and a
  study of a reference clip; and a front end held to the person's design
  system. Descend to change what a number means, how the gate decides, a
  camera recipe, or what a tool is asked to do.
- `modeling` - 3D model files made or judged by measurement: a brief of
  numbers written first, a numbered script run in Blender or Plasticity,
  and the exported file checked against both, by the `mdl` CLI
  (`scripts/mdl.mjs`). `scripts/lib/core/` is the checker, the readers and
  the contract an adapter meets, with no tool in it;
  `scripts/lib/scan/` places a scan of a real object in millimetres and
  holds a part against it (`mdl scan`, `mdl fit`);
  `scripts/lib/blender/` and `scripts/lib/plasticity/` are the adapters,
  the second with the guard on the person's open document (`guard.mjs`);
  `scripts/dcc/` runs inside Blender; `assets/profiles/` holds each limit
  with its source. Its before and after lane is
  `scripts/test-hooks/live/modeling/`, never run in full yet. Descend to
  change a check or a limit, how a scan is placed or compared, an adapter, what a commit may touch, or a route's craft.
- `harness` - what shapes what an agent knows and may do: make, score and
  fix plugins against one rubric (`core/`); read a session's transcript for
  what entered the agent's context, from which area, and what a compaction
  dropped (`scripts/`); a node-canvas editor for Claude Code workflows
  (`app/`, launched by `scripts/launch-studio.mjs`), plus a hand-authoring
  route; and a repo's agent-facing setup (hubs, memory, decisions, the
  guard, the doctor), whose routes run on the `aw` CLI in `agents/`.
  Descend to change a grade, a finding or threshold, the app, or a route.
- `writing` - a calibrated voice profile, AI-tell auditing, and hooks
  that learn from style feedback; and, by the `narrative` route, what a
  piece says before it is drafted: a plan of audience, structure and beats,
  checked by `lib/narrative-plan.mjs`. Descend to change the profile, the
  hooks, a structure, or the route's stops.

## The harness area: the vendored studio

The workflow studio, `agentic-engineering/skills/harness/app/` (a Vite app,
launched by `scripts/launch-studio.mjs`), was vendored from
`github.com/NCMcClure/workflow-editor`, branch `studio-overhaul`, commit
`8c65333534077e44cced1bc37beb3fc937512195` (workflow-studio 0.1.0, in
`skills/harness/history/workflow-studio.md`). It has diverged since: the
security hardening, the Publish flow and the launcher lock were made here,
so this plugin is the app's primary home. Bringing the two repositories into
step is a manual merge by hand, in whichever direction is wanted, never a
blind re-copy over `app/`.

## The agents area: layout

Paths are under `agentic-engineering/skills/agents/` unless they say otherwise.

| Path | Holds |
|---|---|
| `routes/` | the eight routes; `routes/orchestrate/references/subagent-fallback.md` is what the multi-agent ones do on a host without sessions, subagents or the Workflow tool |
| `references/` | the contracts, each written once: `homes`, `hubs`, `memory`, `decisions`, `coordination`, `guard-config` |
| `assets/templates/` | what `aw setup` and the routes fill: config, root and hub `AGENTS.md`, the contracts page, memory, status, decision, glossary, cards, briefs, the report |
| `scripts/` | `aw.mjs` and one module per command; `scripts/coord/` is the machine's store |
| `lib/` | the rules as functions: config, cards, the board, the loop, card sync, the guard's rules, a plan approved in plan mode |
| `hooks/` | the guard, card-sync, `plan-gate` and `plan-follow` (plan mode), the briefing, the critical lines, and `hooks/kanban/` (the pane) |
| `agentic-engineering/bin/` | the `aw` launchers (the plugin's own, beside `skills/`) |

Its tests are the `agents-*` suites in `scripts/test-hooks/unit/` and the hook cases in `scripts/test-hooks/cases/agents/`, run by this repo's unit lane (`npm test` at the root).
