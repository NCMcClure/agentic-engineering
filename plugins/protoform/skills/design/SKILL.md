---
name: design
description: "Use for work judged by eye or ear (a render, an image, an animation, a sound), and for a web front end held to the person's design system. Look work: what will prove it is said before the first change, each change is checked by measured shots, defects are fixed, and taste is left to the owner. A UI: the path a first-time visitor should take, walked screen by screen. A front end: one system for every repo, a pin, and a check that fails on anything off-system. Routes are its arguments, not skills: define-success (about to start, or nothing says what will prove it); iterate (a change is being made and checked: a few proving shots); judge (a difference needs a verdict, or taste waits for the owner); probe (a colour, shape, or timing differs and the cause is unknown); calibrate (a gate fails on something untouched, or numbers wobble); motion (what a still cannot show: animation, smoothness, a clip); audio (sound is produced or changed, or must stay in sync); video (a film or clip to plan, shoot, and cut, or a move to study); shot-harness (no .agents/perceptual/ folder, or no shot renders on command); journey (no file says the path a first-time visitor should take); first-use (a UI must work for a visitor who arrives knowing nothing); system (declare or see the one design system your front ends use); adopt (a web front end is not yet on the design system); check (front-end work in a pinned repo, or the design check fails)."
user-invocable: false
argument-hint: "[route] [the route's arguments]"
---

# design

Four parts: look work (below), a film (the `video` route), a UI a first-time visitor must find their way through (**First use**), and a front end on a design system (**A design system**).

An agent cannot tell whether a look change got closer, so it stops at the first plausible picture or asks after every change. Here the result is **reproducible** (a shot), **measured** (metrics against a reference), **gated** (measured tolerances), **looked at** (with your own vision), and **judged** by the right party (the agent for defects, the owner for taste, in batches).

Read `${CLAUDE_PLUGIN_ROOT}/skills/design/references/doctrine.md` once a session before look work: nine rules. The two broken most:

- **A metric that moved is not a verdict.** Look at the picture and classify the difference.
- **The smallest run that answers the question.** A few proving shots per iteration, never the suite.

Words and file shapes: `${CLAUDE_PLUGIN_ROOT}/skills/design/references/contract.md`; use them in plans, briefs, and reports.

Read your route's file before you act or ask. Across routes:

- **No pixel-aligned reference** (a generated image, a restyle): pixel metrics do not apply. Gate the candidate against its own earlier runs, and queue the look for the owner.
- **Look work handed to other sessions** carries `${CLAUDE_PLUGIN_ROOT}/skills/design/references/agent-brief.md` in every child's brief; a render one session at a time goes under `/agentic-engineering:agents locks`.
- **An owed full run or a stale baseline** goes on the board, `/agentic-engineering:agents board`.

`pl.mjs semantic` (how alike two pictures, or a picture and a description) and `pl.mjs keypoints` (a character's joints) need Python (`pl.mjs semantic --help` says what is here). Both are models: gate against an earlier run, never a verdict; where neither is installed, say so.

## First use

Every UI is built for a visitor who arrives blind: no onboarding, no one to ask. It hands them the value in the fewest steps and is never loud, noisy, contradictory or scattered. `journey` agrees the intended path with the person and writes it down; `first-use` measures what pulls the eye on each screen, has blind readers walk it, and ranks where the path breaks. What the numbers can claim: `${CLAUDE_PLUGIN_ROOT}/skills/design/references/first-use.md`.

## A design system

One design system serves all the person's projects; every repo with a web front end adopts it. Any system with a `design-system.json` at its root works (or one the person describes once); the plugin builds none.

- **The profile**, on this machine and never committed: which system, at which tag. The data directory for this area is `${CLAUDE_PLUGIN_DATA}/design`; pass it to `design.mjs` as `--data`. The person starts `system`, which declares it.
- **The pin**, committed by `adopt`: `.agents/design.json`, the rules at `.agents/rules/design.md`, and the checker at `.agents/scripts/design-check.mjs`, on Node alone.
- **The check**: `check` runs it and fixes findings with the system's own tokens and components. A missing component is installed from the system, never hand-rolled; a new look is a variant in the system, never a restyle at a call site; an exception is an allow entry, only on the person's yes.

## Route

A route is `routes/<route>/ROUTE.md` under the directory this file is in, which the host names when it loads this skill.

The arguments are the text this skill was invoked with. Their first word is the route: read that route's `ROUTE.md` and follow it, with the rest as its arguments. If the first word is not a route, the arguments are the task; with no arguments, the task is the one at hand. Take the route whose row fits the task, and when none plainly does, the default, `define-success`.

A route is a document to read, never a skill to call: no skill is named after one.

| Route | In short | Use when | Arguments | Starts it |
| --- | --- | --- | --- | --- |
| `define-success` | about to start, or nothing says what will prove it | Use before changing how something looks, moves, or sounds, or when a brief only says make it look right. | `<task in a sentence>` | agent |
| `iterate` | a change is being made and checked: a few proving shots | Use for every change and check on a picture or render, and when tempted to run the whole suite: a few proving shots, before and after, the gate. | `<shot> [<shot> <shot>] \| --group <g> --match <glob>` | agent |
| `judge` | a difference needs a verdict, or taste waits for the owner | Use when a difference in a picture needs a verdict, a finished look change needs a blind second look, or taste questions wait for the owner: one review page. |  | agent |
| `probe` | a colour, shape, or timing differs and the cause is unknown | Use when a colour, brightness, shape, or timing differs from the reference and the cause is unknown, or before implementing a rule guessed from pictures. |  | agent |
| `calibrate` | a gate fails on something untouched, or numbers wobble | Use when a perceptual gate fails on something untouched, numbers wobble between identical runs, or a baseline is about to be accepted. |  | agent |
| `motion` | what a still cannot show: animation, smoothness, a clip | Use for animation, transitions, smoothness, latency, or any clip, where a still cannot show it. |  | agent |
| `audio` | sound is produced or changed, or must stay in sync | Use when a task produces or changes sound, or sound must stay in sync with a picture. |  | agent |
| `video` | a film or clip to plan, shoot, and cut, or a move to study | Use to make a video or a clip: shots and cuts tied to a plan's beats, camera moves, renders, and the edit. | `[<plan> \| study <clip>]` | agent |
| `shot-harness` | no .agents/perceptual/ folder, or no shot renders on command | Use to set a project up for perceptual checks: the state folder, the render commands, shots, helper passes, groups, and the render budget. | `[what the project renders, and what the reference is]` | person |
| `journey` | no file says the path a first-time visitor should take | Use when no file says the path a first-time visitor should take through a UI, or that path changed. | `[<name>] [what the visitor comes for]` | agent |
| `first-use` | a UI must work for a visitor who arrives knowing nothing | Use to measure whether a visitor who arrives knowing nothing finds the way through a UI, and where the journey breaks. | `<journey> [--against <run>]` | agent |
| `system` | declare or see the one design system your front ends use | Use when the person wants to declare, change, or see the one design system all their front ends follow: where it lives, at which tag, and what it bans. | `[<local folder or owner/repo> [--ref <tag>]]` | person |
| `adopt` | a web front end is not yet on the design system | Use to put a repo's web front end on the person's design system: install the kit at the pinned tag, wire its entry CSS and root setup, commit a pin and the rules, and add the check. | `[--upgrade]` | agent |
| `check` | front-end work in a pinned repo, or the design check fails | Use before calling front-end work done in a repo with .agents/design.json, and when its design check fails: read each finding, fix it with the system's own tokens and components, install a missing component from the system, and allow an exception only on the person's yes. | `[paths...]` | agent |

A `person` route runs when the person asks for it, by name or by what it does; never start one on your own. That holds when its name is the first word of the arguments too: read it only where the person in this session asked, or the arguments say they did (`start-here` says so when it hands one over). In a child session, a headless run, or a subagent, say that it needs a person, name it, and do not do its work another way.

After a compaction, read your route's `ROUTE.md` again before going on: the host re-attaches this skill, not a file read by path.

<!-- end of the generated Route section -->
