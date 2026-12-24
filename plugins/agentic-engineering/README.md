# agentic-engineering

Nine fixes for problems that keep turning up when engineering with agents, behind one skill you type.

The same problems keep coming back: code written before the spec was settled,
parallel work that dies with its conversation, docs that ship after the code, a
picture nobody looked at. As twelve plugins the fixes listed about eighty skills,
and a job does not say which one it needs. In one plugin, a person remembers
one thing and an agent sees ten names.

## Install

```text
/plugin marketplace add NCMcClure/agentic-engineering
/plugin install agentic-engineering@agentic-engineering
```

If an area is still installed as a plugin of its own, remove it with
`/plugin uninstall <old-name>@agentic-engineering`.

Version 1.x was named `agentcraft`: open one session with this one before
`/plugin uninstall agentcraft@agentic-engineering`, which deletes the data each
area copies on its first run.

## Usage

Type `/agentic-engineering:start-here`, or ask for the work in plain words. Given a
task after its name (`/agentic-engineering:start-here ship this change`), it
picks the routes and starts. The
[docs](https://www.nmcclure.com/docs/agentic-engineering) have a [Guide](https://www.nmcclure.com/docs/agentic-engineering/guide) and an
[Admin](https://www.nmcclure.com/docs/agentic-engineering/admin) part.

## How it works

- **One skill a person types.** `start-here` picks the routes a job needs and
  runs them in order. With no task, a fresh session gets a menu.
- **Nine areas an agent calls.** An area is a skill named for a body of work,
  called with a route, or with the task alone, and the area picks.
- **Routes read as documents.** A `ROUTE.md` under its area is never listed and
  costs nothing until read.

## The areas

| Area | Use it to |
|---|---|
| [planning](https://www.nmcclure.com/docs/agentic-engineering/guide/build/planning) | turn an idea into a spec, a backlog, and issues built test-first |
| [agents](https://www.nmcclure.com/docs/agentic-engineering/guide/build/agents) | run several tasks at once from a kanban board, and hold what only one session may use |
| [delivery](https://www.nmcclure.com/docs/agentic-engineering/guide/build/delivery) | set a repo up on the team's git conventions, test across its lanes, ship a pull or merge request, and land it |
| [code](https://www.nmcclure.com/docs/agentic-engineering/guide/quality/code) | keep new code at the simplest rung that holds, cut what is not needed, and restructure a messy codebase in stages behind its tests |
| [design](https://www.nmcclure.com/docs/agentic-engineering/guide/quality/design) | check work judged by eye or ear, walk a UI as a first-time visitor, hold front ends to your design system, and make a video |
| [modeling](https://www.nmcclure.com/docs/agentic-engineering/guide/quality/modeling) | build a 3D model to numbers set first, fit it to a scanned object, and check or repair a model file |
| [docs](https://www.nmcclure.com/docs/agentic-engineering/guide/explain/docs) | keep user docs, the README, and a system map level with the code, draw how something works as a figure, and build a slide deck |
| [writing](https://www.nmcclure.com/docs/agentic-engineering/guide/explain/writing) | plan a piece, then write it in your own voice, free of AI tells |
| [harness](https://www.nmcclure.com/docs/agentic-engineering/guide/harness/harness) | make, score, and fix a plugin, read a session's transcript for what went wrong, build a Claude Code workflow, and keep a repo's agent-facing setup in one home each |

## What it runs

All of it is Node unless named, and none of it sends telemetry.

- **Hooks.** 24 commands on eight events: SessionStart, SubagentStart,
  UserPromptSubmit, PreToolUse, PostToolUse, Stop, SubagentStop and
  TaskCompleted. Each runs `node` on a file in the plugin, reads the payload,
  the repo's files and git config, and runs local `git`. A repo that has not
  opted in hears one question per clone. No hook opens a
  network connection. Two run the repo's own commands once it turns them on:
  the Stop gate its tests, the TaskCompleted gate its plan verifier.
- **A mod.** `hooks.json` loads the `/kanban` pane and six
  `mcp__agentic-engineering__*` board tools.
- **One MCP server, `miro-browser`.** At session start it runs
  `npx -y chrome-devtools-mcp@1.11.0`, fetched from npm on first start, usage
  statistics off, with a Chrome profile in `~/.cache/system-map`. Chrome opens
  only when a tool is called.
- **`aw`** on the Bash tool's PATH: the board's command line.

Only when someone asks:

- `gh` or `glab` under your own login: pull requests, issues, a design system
  kept on GitHub, and the board's remote sync, which an open kanban pane
  repeats every `syncIntervalSeconds` once sync is on.
- `npm ci` for the two studio apps and the .pptx builder (pptxgenjs), into
  the plugin's data folder, and Playwright's Chromium for the figure studio.
- Your own `ffmpeg`, Blender, Unreal editor, RealityScan, LibreOffice and
  `pdftoppm`, where installed; a Python script drives a camera in Blender or Unreal.
- For modeling, scripts in your own Blender or, on 127.0.0.1 alone, your open
  Plasticity.
- Two optional Python scripts under `uv`, which download their packages and
  models: `keypoints.py` from storage.googleapis.com, `semantic.py` from
  huggingface.co and download.pytorch.org.
- The spec site, served on localhost by MkDocs, which you install.

## Contributing

Changes go through
[NCMcClure/agentic-engineering](https://github.com/NCMcClure/agentic-engineering);
its CONTRIBUTING.md has the dev loop and the rules.

## License

MIT, in [LICENSE](LICENSE).
