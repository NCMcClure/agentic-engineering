<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner.dark.gif">
  <img alt="Nick McClure. I build superpowers, creative bridges, for tomorrow. Protoform: one plugin of nine areas for Claude Code." src="docs/assets/banner.gif" width="100%">
</picture>

# Protoform

Protoform is a Claude Code plugin that takes work from its first form, a rough
idea, to something you'd sign off on.

Agents can write the code. What they don't do on their own is keep a project
something you can scale, maintain, understand, and hand to a user. Protoform is
nine areas that each hold one of those lines, from the first question about an
idea to the merge.

**It scales.** [planning](https://www.nmcclure.com/docs/protoform/guide/build/planning) settles what is being built before
anyone builds it. [agents](https://www.nmcclure.com/docs/protoform/guide/build/agents) runs many pieces of that work in
parallel without sessions stepping on each other or starving your machine of
the compute a test-heavy build needs. [delivery](https://www.nmcclure.com/docs/protoform/guide/build/delivery) holds every
contributor's agents to the same standards, so a team can grow and still move
fast in one direction.

**You can still follow it.** People no longer read every line an agent
writes, so the understanding has to live somewhere they will look.
[docs](https://www.nmcclure.com/docs/protoform/guide/explain/docs) moves the user docs in the same change as the code, draws the
system map from the code itself, and turns a mechanism into an animated
figure a stakeholder understands at a glance. You always know what changed
and how it works, and so do the people using it.

**It is good, not only finished.** A great deal of what makes software usable
is judged by eye or ear: an interface, a render, an animation, a sound.
[design](https://www.nmcclure.com/docs/protoform/guide/quality/design) gives an agent a way to iterate on exactly that, and holds
every front end to the design system you already have.
[code](https://www.nmcclure.com/docs/protoform/guide/quality/code) keeps the code small and its structure sound as it grows.
[modeling](https://www.nmcclure.com/docs/protoform/guide/quality/modeling) is new: it holds a 3D model to numbers written down
before it was built, and measures the exported file against them.

**It sounds like you, and it compounds.** [writing](https://www.nmcclure.com/docs/protoform/guide/explain/writing) runs through
all of it: docs, specs, figures and copy come out in one voice, yours.
[harness](https://www.nmcclure.com/docs/protoform/guide/harness/harness) is the work on the agent's own surroundings: it keeps a
repo's instructions and guard rails in order, shows why a session went wrong,
and turns something you worked out with an agent into a plugin held to a
standard, so the next project starts ahead.

No single area is the point. Each closes one way a project built with agents
goes wrong, and the sum is a project that reaches the goal you set for it.

> The premise: agents didn't make the fundamentals optional.
> They made them necessary.

## Install

```text
/plugin marketplace add protospatial/protoform
/plugin install protoform@protospatial
```

Start a new session, then type `/protoform`, or just ask for the work in words.
[Installing](https://www.nmcclure.com/docs/protoform/guide/getting-started/installing) covers the question each repo is asked once and
keeping the plugin current.

Already have it as `agentic-engineering` or `agentcraft`? It's the same plugin
with a new name. Run these two instead, then start a new session:

```text
/plugin marketplace update agentic-engineering
/plugin install protoform@agentic-engineering
```

The second one matters: without it Claude Code has the new name switched on and
no copy of the plugin, so it stays off without telling you.
[Upgrading](https://www.nmcclure.com/docs/protoform/guide/getting-started/upgrading) covers what carries over, and moving from the
separate plugins that came before it.

## How the areas work together

The areas are not a pile of tools. A goal too big for one change gets
questioned into a spec and a plan, each issue runs as a card in a session of
its own, and the change that comes out is tested first, judged by eye where
that matters, documented in the same change, written in your voice, reviewed,
and landed. Each area names the next one, so nobody has to remember the step.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/goal-to-main.dark.gif">
  <img alt="How a goal moves through the areas. Each area takes the work from the one before or checks what it built, so a big goal lands as small changes: tested, documented, reviewed." src="docs/assets/goal-to-main.gif" width="720">
</picture>

<sub>One goal, three issues, three sessions. Every hand-off drawn here is a line in one area that names another.</sub>

## The areas

An area is a kind of work, not a tool, so a new route has an obvious home and
the list stays nine names long as the plugin grows. It is something an agent
calls, with a route as the first word of its arguments, and a route is a
document the area reads, so it costs the skill listing nothing until it is
taken. `/protoform` is the only entry in the slash menu.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/routes-behind-names.dark.gif">
  <img alt="How one plugin keeps 88 routes behind ten names. A session lists ten names, not 88 routes: a route is a document that takes no room in the context window until an area reads it." src="docs/assets/routes-behind-names.gif" width="720">
</picture>

<sub>Ten names are listed. The 88 routes behind them stay on disk until an area reads one.</sub>

| Area | Use it to |
|---|---|
| [planning](https://www.nmcclure.com/docs/protoform/guide/build/planning) | turn an idea into a spec, a backlog, and issues built test-first |
| [agents](https://www.nmcclure.com/docs/protoform/guide/build/agents) | run several tasks at once from a kanban board, and hold what only one session may use |
| [delivery](https://www.nmcclure.com/docs/protoform/guide/build/delivery) | set a repo up on the team's git conventions, test across its lanes, ship a pull or merge request, and land it |
| [code](https://www.nmcclure.com/docs/protoform/guide/quality/code) | keep new code at the simplest rung that holds, cut what is not needed, and restructure a messy codebase in stages behind its tests |
| [design](https://www.nmcclure.com/docs/protoform/guide/quality/design) | check work judged by eye or ear, walk a UI as a first-time visitor, hold front ends to your design system, and make a video |
| [modeling](https://www.nmcclure.com/docs/protoform/guide/quality/modeling) | build a 3D model to numbers set first, fit it to a scanned object, and check or repair a model file |
| [docs](https://www.nmcclure.com/docs/protoform/guide/explain/docs) | keep user docs, the README, and a system map level with the code, draw how something works as a figure, and build a slide deck |
| [writing](https://www.nmcclure.com/docs/protoform/guide/explain/writing) | plan a piece, then write it in your own voice, free of AI tells |
| [harness](https://www.nmcclure.com/docs/protoform/guide/harness/harness) | make, score, and fix a plugin, read a session's transcript for what went wrong, build a Claude Code workflow, and keep a repo's agent-facing setup in one home each |

## Documentation

The long form lives on the site, split by reader: a Guide for anyone who uses
the plugin, an Admin part for people who run its command lines and set a repo
up, and a reference generated from the plugin's own files.

- [The docs](https://www.nmcclure.com/docs/protoform): the home page, and where each part starts
- [The Guide](https://www.nmcclure.com/docs/protoform/guide): what each area does for you, in plain words, with the figures that show it working
- [Admin](https://www.nmcclure.com/docs/protoform/admin): opting a repo in, team rules, the command lines, and the guards
- [The reference](https://www.nmcclure.com/docs/protoform/reference): every area and route, by an agent's address
- [The changelog](plugins/protoform/CHANGELOG.md)
- [Known limits](https://www.nmcclure.com/docs/protoform/known-limits): host behaviors the plugin leans on, and the build each was measured on

## What it runs

Node hooks on eight events that read the repo and run local `git`, a mod for
the kanban board, and one MCP server; none of it sends telemetry, and a repo
that has not opted in hears one question per clone. The plugin's README has
[the full list](plugins/protoform/README.md#what-it-runs), and
[the hooks page](https://www.nmcclure.com/docs/protoform/reference/hooks) every command.

## Working in this repo

The contribution contract (layout invariants, the versioning rule, how to
add or change an area or a route) lives in [.agents/rules/dev-rules.md](.agents/rules/dev-rules.md).
`npm run validate` checks the enforceable parts and `npm test` runs every hook;
CI runs both on every push. Agents maintaining this repo read the same rules
you do, and [CONTRIBUTING.md](CONTRIBUTING.md) has the dev loop.

## License

MIT; see [LICENSE](LICENSE). Protoform is made by
[Protospatial](https://github.com/protospatial), which also makes NodeToCode.
