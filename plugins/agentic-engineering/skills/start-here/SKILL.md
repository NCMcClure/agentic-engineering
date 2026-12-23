---
name: start-here
description: "Use when a person asks what the agentic-engineering plugin offers, which of its areas does a job, or how to begin with it. An agent with a task calls the area whose name fits (agents, code, delivery, design, docs, harness, modeling, planning, writing) and does not come here first; ordinary work no area covers needs no skill, this one included. With a person it asks which areas they want, explains each, and hands off to the route that does the work. With the task as its argument, or with nobody to ask, it asks nothing and names the area and route that fit."
argument-hint: "[the task, in a sentence]"
---

# start-here

The agentic-engineering plugin holds nine areas and more routes than anyone should
have to remember, and a job does not say which one it needs. This is the one
way in for a person, and the only skill of the plugin they can type: it finds
out what is wanted, says what each area is for, and hands off to the route
that does the work. It routes and explains, and does none of the work itself.

An agent that already knows its area does not need this skill: it calls the
area by name, `agentic-engineering:<area>`, with the route as the first word of its
arguments.

## Which mode

Settle this before anything else, from two facts: whether this skill was given
arguments, and whether a person is there to answer a question.

- **Guided:** no arguments, and a person is in this session. Ask, explain,
  hand off, in the order below.
- **Direct:** there are arguments, or nobody can answer. Ask nothing.

Nobody can answer in a child session another session started, in a headless or
scheduled run, in a subagent, and on a host with no way to put a question to a
person. When it is not clear that a person is there, nobody is: take the
direct mode.

## Guided: a person, and no arguments

Four steps, in this order. The tables under "The areas" hold everything said
or offered here.

A question tool has limits, and the steps are written to them: in Claude Code,
AskUserQuestion takes two to four options to a question and four questions to
a call. On a host with no question tool, print the options as a numbered list
under each heading and wait for the reply.

1. **Ask which areas they want to use**, once, in one call. Each group of rows
   in the area table is one multi-select question: the group's title is the
   question, the text in its code span is the question's short label, and its
   options are that group's areas in order (the area's name, with its "A
   person picks it to" text as what the option means). The last question
   takes one more option: "Learn more about the areas and their routes". If
   the person answers with a job in their own words and picks nothing, that is
   a task: go to the direct mode with it.
2. **Explain each one they chose**, in the table's order, in two or three
   lines apiece: what it is for (its row) and how it is used (the line under
   its heading). Say it in plain words; do not paste the tables. If they chose
   "Learn more", do that first (below), then come back to whatever else they
   chose.
3. **Ask how they want to use each one**, a single choice per area: one option
   per row of that area's "They want to" table, in order. That is one question
   an area and four questions to a call, so a fifth area and beyond go in a
   second call. An area with one row is not asked about: its one row is its
   use, and say so. The person can always answer in their own words, and what
   they say then is the task for that area; where no row fits it, pick as the
   direct mode does.
4. **Hand off** to the first area they chose, in the table's order, and to
   that one only. Say what it is called first, so they can ask for it by name
   next time: "this is the `<route>` route of `<area>`". Then hand off (below),
   with what they said about the job as its arguments. A use marked `person`
   is handed off like any other here: the person picking it is the person
   asking for it. For every other area they chose, name the area and the
   route and what it will do, one line each, and say they can ask for it when
   this one is done. One run of this skill makes one hand-off: the work it
   starts is theirs to finish before the next begins.

A person cannot type an area: the host keeps every area out of the slash menu
and refuses one typed by hand. So never tell them to type an address from the
tables. They ask for a route in words ("ship this", "grill me on this idea"),
or type `/agentic-engineering:start-here` followed by what they want.

### Learn more

Each area keeps its own table of routes: read `../<area>/SKILL.md`, from the
directory this file is in, for the area in question. Its `## Route` table has
a row for every route: when to take it, its arguments, and who starts it. Read
the file; do not call the area for this, since calling it starts work.

Walk through one group at a time, then one area at a time: what the area is
for, then each of its routes in a line, in plain words, saying of a route
marked `person` that it runs only when they ask for it. Stop after each group
and ask whether to go on, say more about one area, or start using something.
When they pick something to use, go to step 3 for that area.

How the plugin is installed and updated is not in those tables: that is
`/plugin install agentic-engineering@agentic-engineering`, and
https://www.nmcclure.com/docs/agentic-engineering/guide/getting-started/installing.

## Direct: arguments, or nobody to ask

Ask nothing, of anyone, in any form. The task is the arguments; with no
arguments, it is the task this session was given.

1. If the task is a question about the areas or routes themselves (what is
   there, what one does, whether one exists for a job), it is not a job to
   hand off: answer from the tables below, and from the area's own table,
   read as "Learn more" reads it, where the question is about an area's
   routes (the tables here list only a few of them), in a few lines, and stop.
2. Otherwise find the area whose row fits the task, then the row of its "They
   want to" table that fits.
3. Where an area fits and none of its rows does, hand the task to the area
   alone, with no route: it holds every route it has, not only the few listed
   here, and picks its own.
4. Say in one line which area and route fit, and why. Then hand off, with the
   task as the arguments.
5. When none fits, say so plainly: no area of the agentic-engineering plugin covers
   this task. Name the nearest one only if it is close, with what it would
   leave uncovered. Never stretch a route over a job it was not written for.
   This skill ends there, and the task is still the session's to do, without
   one of these areas.

## Handing off

An address in the tables is how an agent reaches its route, and the "Starts
it" column says who may start it.

- `/agentic-engineering:<area> <route>` is an area with a route: invoke the skill
  `agentic-engineering:<area>` with the host's skill tool, with the route as the first
  word of the arguments and the task after it. A route is a document the area
  reads, never a skill to call under its own name: no skill is named after
  one.
- `/agentic-engineering:<area>` alone is the area with no route: invoke it with the
  task as its arguments. It does its own job where it has one (writing in the
  person's voice, opening the workflow studio, the doctrine for work judged by
  eye), and otherwise takes the route that fits.
- **A row that says `person`** is the person's to start, never an agent's on
  its own.
  - A person is in the session and picked it or asked for it: hand off to the
    area, and say in the arguments that the person asked for this route.
  - Nobody can answer: do not start it by any path, and do not do its work
    another way. Say that it needs a person and what to ask for, and take
    nothing else on in its place.

Once a hand-off is made, the area it reached owns the work and this one has
nothing more to say about it.

## The areas

Generated by `scripts/gen-guide.mjs` from `start-here.json` beside this file and each skill's own frontmatter. Change those, never this section.

| Ask under | Area | A person picks it to |
| --- | --- | --- |
| Plan it, run it, land it (`Build`) | `planning` | turn an idea into a spec, a backlog, and built issues |
| Plan it, run it, land it (`Build`) | `agents` | run several tasks at once, each in its own session |
| Plan it, run it, land it (`Build`) | `delivery` | set up, check, or ship a repo the team's way |
| Keep the code, the look, and the models sound (`Quality`) | `code` | keep code small, and restructure what has grown messy |
| Keep the code, the look, and the models sound (`Quality`) | `design` | check work judged by eye or ear, or by a design system |
| Keep the code, the look, and the models sound (`Quality`) | `modeling` | build, check, or repair a 3D model that measures right |
| Document it and write it (`Explain`) | `docs` | keep docs level with the code; make figures and decks |
| Document it and write it (`Explain`) | `writing` | plan what a piece says, then write it in your own voice |
| Shape what agents know and may do (`Harness`) | `harness` | make plugins, read what a session got, build workflows |

### planning

Three phases, each leaving files in a workspace: write and sharpen a spec, decompose it into a backlog, then build that backlog one issue at a time, test-first. The project's workspace is `.agents/plan/`, which `spec-init` scaffolds the first time; a feature or a long task gets its own, `.agents/plans/<name>/`, made when you ask for its spec.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| be questioned on a goal until nothing about it is left unsaid | `/agentic-engineering:planning grill` | agent |
| write or extend the spec for a project or a feature | `/agentic-engineering:planning spec-write` | agent |
| break a finished spec into epics, sprints, and issues | `/agentic-engineering:planning plan-decompose` | agent |
| find the next unblocked issue of the plan | `/agentic-engineering:planning build-next-issue` | agent |

### agents

The session becomes the orchestrator: it turns a goal into cards on a kanban board, asks before starting anything, has a subagent build each card in its own worktree (or a child session, when you ask for sessions), and reviews what comes back.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| build a goal bigger than one change, or resume a round | `/agentic-engineering:agents orchestrate` | agent |
| see what is on the board, add to it, or move a card | `/agentic-engineering:agents board` | agent |
| hold a port, a simulator, or a GPU only one session may use | `/agentic-engineering:agents locks` | agent |

### delivery

Most of it runs unasked: hooks judge commits and pushes against the team's git conventions. What a person starts by name is the setup, the audit, and the two ends of landing work.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| put a new repo on the team conventions before any code is written | `/agentic-engineering:delivery bootstrap` | person |
| check the repo against the conventions and repair what drifted | `/agentic-engineering:delivery audit-project` | agent |
| commit the work in hand and open its pull or merge request | `/agentic-engineering:delivery ship` | agent |
| merge a reviewed request once its checks are green | `/agentic-engineering:delivery land` | agent |

### code

On any coding task the agent takes the simplest rung that works, checks what already exists, and marks what it defers as debt; a repo that has already accreted is restructured in stages on a branch, each checked by its own tests and reverted on red.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| hunt over-engineering in the working diff before a request | `/agentic-engineering:code review` | agent |
| check what already exists before building something | `/agentic-engineering:code reuse` | agent |
| the whole sweep, stage by stage | `/agentic-engineering:code restructure` | agent |
| find shallow modules and leaky seams and nothing else | `/agentic-engineering:code deepen` | agent |

### design

The session writes down what will prove a change, renders reproducible shots before and after, gates the numbers against the last accepted run, and looks at the picture before calling it done; taste waits for you on one review page. For a UI, it agrees the path a first-time visitor should take, then has blind readers walk it to show where the path breaks. For a film, it agrees the shots in words, drives the camera in Blender or Unreal, and cuts with ffmpeg. For a web front end, it holds every repo to the one design system you already have: you name it once, each repo pins it, and a check fails on anything off-system.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| start any change to how something looks, moves, or sounds | `/agentic-engineering:design` | agent |
| set a project up so it can render a shot on command | `/agentic-engineering:design shot-harness` | person |
| see whether a first-time visitor finds their way through a UI | `/agentic-engineering:design first-use` | agent |
| hold your front ends to the design system you already use | `/agentic-engineering:design system` | person |

### modeling

The numbers a model has to meet are worked out before it is built, from the request or from photos, a video and caliper readings of a real object; a script builds it in Blender or Plasticity, and the exported file is measured against them, with pictures to look at. It is new: exact solids and STEP files need Plasticity open, and a scan needs a scanning program the person already has, and organic forms, scenes, retopology, UV layout, engine import, and slicing are not covered.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| make a part that fits a real object, from photos, a video, or caliper readings of it | `/agentic-engineering:modeling scan` | agent |
| make a part whose sizes or fit matter, such as a bracket or a box with a lid | `/agentic-engineering:modeling solid` | agent |
| make a prop, a piece of furniture, or a kit piece in Blender | `/agentic-engineering:modeling hard-surface` | agent |
| find out what is wrong with a 3D file, or have it repaired | `/agentic-engineering:modeling inspect` | agent |

### docs

Pages, screenshots, the README, and a system map drawn on Miro move in the same change as the code they describe, with a Stop check and CI to say when they did not; a figure of how something works is drawn from a model of it and captured for a README; a deck is built from a plan its slides cite, as a web deck or a .pptx.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| bring the docs level with a change before it is committed | `/agentic-engineering:docs sync` | agent |
| cut a README down to what a newcomer needs | `/agentic-engineering:docs readme` | agent |
| make a presentation: a web deck or a PowerPoint file | `/agentic-engineering:docs present` | agent |
| turn a system, a mechanism, or an idea into a figure | `/agentic-engineering:docs figure` | agent |

### writing

A calibrated profile of how the person writes, applied to prose a human will read, with hooks that learn from style feedback; a longer piece first gets its audience, structure, and beats agreed in a plan that the draft, a deck, or a film then cites.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| plan a pitch, a talk, or a story before it is drafted | `/agentic-engineering:writing narrative` | agent |
| draft something in their voice | `/agentic-engineering:writing` | agent |
| check a draft for AI-writing tells | `/agentic-engineering:writing audit` | agent |
| build or rebuild the voice profile | `/agentic-engineering:writing calibrate` | person |

### harness

One rubric scores a plugin from its files and its fixes are applied by the points each is worth; a session transcript is read back for what reached the agent and what went wrong; a node editor and hand-writing rules cover Claude Code workflows.

| They want to | Hand off to | Starts it |
| --- | --- | --- |
| make a new plugin, or wrap skills and scripts they already have | `/agentic-engineering:harness plugin-create` | agent |
| score a plugin and get a scorecard with a verdict | `/agentic-engineering:harness plugin-evaluate` | person |
| find out why a session ignored a rule or forgot its instructions | `/agentic-engineering:harness diagnose` | agent |
| open the visual editor | `/agentic-engineering:harness` | agent |

<!-- end of the generated areas section -->
