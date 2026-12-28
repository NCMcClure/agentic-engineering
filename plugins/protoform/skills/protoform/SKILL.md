---
name: start-here
description: "Use when a person wants the agentic-engineering plugin on a job without saying which part of it, or asks what the plugin offers, which of its areas does a job, or how to begin with it. An agent with a task calls the area whose name fits (agents, code, delivery, design, docs, harness, modeling, planning, writing) and does not come here first; ordinary work no area covers needs no skill, this one included. Given any prompt, it reads the job, picks the route or the few routes in order that do it, says which and why, and starts. With no prompt it takes up the work already under way, or in a fresh session asks which areas they want."
argument-hint: "[what you want done, in your own words]"
---

# start-here

The agentic-engineering plugin holds nine areas and more routes than anyone should
have to remember. A person who types this wants the plugin on their job, and
working out which routes do it is your work, never theirs. This page is the
directory: it routes, and the routes do the work.

Three levels, each opened when the job needs it: **this page**, every route with
a cue; **an area's own table**, `../<area>/SKILL.md` from the directory this file
is in, which says when to take each route and is read as a file whenever the
cues leave ANY doubt; and **the route**, which its area opens when you call it.

## Which mode

- **There are arguments.** They are the task, in the person's own words: route
  it, below. A question about the plugin itself (what is there, what a route
  does) is not a job: answer it in a few lines from the directory, and stop.
- **No arguments, and work is under way in this conversation.** That work is the
  task. Say in a line what you took it to be, then route what is left of it.
- **No arguments, a fresh session, and a person to answer.** Read `guided.md`
  beside this file and follow it.
- **No arguments, and nobody to answer.** The task is the one this session was
  given.

Nobody can answer in a child session, a headless or scheduled run, or a
subagent. When it is not clear that a person is there, nobody is.

## Route a task

**STOP. DO NOT START THE WORK. CHANGE NOTHING until you have said the pick and
CALLED its first area.** The person typed this to have the routes used. A job
that looks small enough to just do is STILL ROUTED: looking around ends in step
6, NEVER in a fix.

1. **Settle what they want to end up with.** Look at what is cheap and would
   change the pick: the conversation so far, the git status and diff, the files
   the prompt names, what `.agents/` holds. "Finish this off" means nothing
   until you have seen the diff.
2. **Shortlist from the directory by what the work is**, not by a word it shares
   with a cue: "make the login page less confusing" is a UI judged by a
   first-time visitor, though it says neither.

   **BE RELENTLESS. KEEP LOOKING UNTIL YOU HAVE THE RIGHT ROUTE.** Most jobs have
   one, and a person who cannot name it will not describe it in its words. When
   no cue fits, DO NOT SETTLE and DO NOT GIVE UP:
   - say the job another way (what is wrong, what would be there when it is
     done, who it is for) and read the WHOLE directory again with each;
   - open the table of EVERY area it could belong to, then the `ROUTE.md` of any
     route that might be it;
   - look further into the repo and the conversation for what the job is about.
3. **Size it.**
   - The thing itself is still undecided, so there is more than one question to
     ask: `/agentic-engineering:planning grill`, alone. One open question is
     step 5, not this.
   - More than one pull or merge request should hold:
     `/agentic-engineering:agents orchestrate`, alone. It has a vague goal
     settled first and splits the work itself.
   - Anything else: one route, or a chain of them in the order the work needs.
4. **Take the fewest routes that cover the job.** A route opens the ones its own
   area needs before or after it, so do not list those. Include one the work
   calls for though nobody said it: a change in behavior takes
   `/agentic-engineering:delivery tdd`, and one that users see, in a repo with
   user docs, takes `/agentic-engineering:docs sync`. NEVER include one that
   sends work off the machine (a push, a request, a merge, published issues)
   unless they asked for that.
5. **Ask only when it changes the work.** Where two readings would end in
   different work and nothing you looked at settles it, ask one question about
   the result they want, in plain words, with no area or route named in it. With
   nobody to answer, take the likelier reading and say what you assumed.
   Something the job needs and you cannot find (the deck, the figure, the app)
   is asked for the same way, before you start.
6. **TELL THE PERSON THE PICK, then start.** Write it as text in your reply
   before the first call. For one route, a line: its area, its name, and why.
   For a chain, a short numbered list, each step's area, route, and reason, with
   any step you can already see will stop (no remote to push to). Do not wait
   for an OK.

Where an area plainly fits and none of its routes does, call the area with the
task and no route.

"No area fits" is NEVER a first impression: say it, in one line, ONLY AFTER the
search in step 2, or at once for what is plainly no work on a project (a sum, a
fact). Then do the task without one. NEVER stretch a route over a job it was not
written for.

**The search does not end at the call.** When the route you opened is not about
this job, or the work turns into another job, STOP, come back to this page, and
ROUTE AGAIN, saying what changed.

## Run a chain

- Put its steps in the session's task list first, each as its area and route,
  so the person can follow them and a compaction does not lose the ones to come.
- **CALL THE AREA FOR EVERY STEP**, one at a time, with its route and that
  step's part of the task. Doing a step yourself is skipping it. Finish it, by
  that route's own idea of done, before you call the next.
- Then look at what is left. A route may have handed on to one of the steps
  itself, or shown that one is not needed: drop it, and say so.
- A step that fails or is blocked stops the chain. Say what is done, what
  stopped it, and what is left.
- End with one report for the whole chain, a line to each step that opens with
  its area and route (`docs sync`: what it did), so the person learns what to
  ask for by name next time.
- Each route keeps its own questions, checks, and approvals.

## Hand off

- Invoke the skill `agentic-engineering:<area>` with the host's skill tool, the
  route as the first word of its arguments and the task after it, in plain
  words: the route knows its own flags. A route is a document its area reads,
  never a skill to call under its own name.
- A "no route" line in the directory is a job the area does itself: call it with
  the task alone.
- **A route marked `(person)` is the person's to start.** Their prompt asking
  for what it does, in any words, is them starting it (a complaint that it would
  fix is not): hand it over, and say in the arguments that the person asked for
  it. One you worked out for yourself that they did not ask for needs their yes
  first. With nobody to answer, DO NOT start it by any path or do its work
  another way: say that it needs a person, and what to ask for.
- A person cannot type an area: the host refuses it. Tell them to ask in words
  ("ship this"), or to type `/agentic-engineering:start-here` and what they
  want.

## The areas

Generated by `scripts/gen-guide.mjs` from each area's `door.json` and `start-here.json`. Change those, never this section.

### planning

Use to pin down a vague request by interview, and to take a project, a feature, or a long task from spec to published plan to test-first build: write or change the spec, break it into issues, build the next one, audit a sprint.

- `grill`: a vague or ambiguous ask: one question at a time
- `spec-init` (person): scaffold a workspace: the project's, or a named one
- `spec-write`: author the spec from a brief or a codebase
- `spec-grill`: interrogate the spec for gaps and contradictions
- `spec-architect`: pressure-test the design, record ADRs
- `spec-edit`: change a spec page, keep plan and tracker level
- `spec-open` (person): serve the spec site to read and comment on
- `plan-decompose`: the spec into epics, sprints, and issues
- `plan-publish`: a sprint of the plan tree into GitHub or GitLab issues
- `build-next-issue`: what is next: the unblocked issue, or a dispatch plan
- `build-tdd`: one plan issue: criteria to failing tests to done
- `build-sprint`: a sprint's issues in parallel, by subagents
- `build-audit` (person): a finished plan tree: what the plan missed
- `build-assess-drift`: where spec, plan, and code disagree
- `build-improve-architecture`: deepening refactors in built code, fed back to ADRs
- `build-rubber-duck`: talk a stuck problem through, changing no file
- `build-user-docs`: end-user docs from the spec and what shipped
- `autopilot` (person): every phase in order, spec to docs, one human gate

### agents

Use when this session was started to build a single card, and to run work in parallel from a kanban board that the person and the agents share: putting work on it, a goal or a sprint built by subagents (or child sessions when asked), starting or reviewing a card, and locking a port or another resource one session can hold.

- `orchestrate`: run several tasks or a sprint in parallel, resume a round
- `board`: file out-of-scope work, read or move cards, owe a check
- `dispatch`: start an approved card: a subagent, or a session if asked
- `work-card`: this session was started to build one card
- `review-card`: a child reports its card in review: check, land, close
- `sync-cards`: the board drifted from the work
- `locks`: a port, simulator, GPU, or database one session may hold
- `coordinate`: a heavy job or timing run on a machine agents share

### delivery

Use for the team's git conventions: setting a repo up or auditing it, writing tests across the lanes, and taking finished work to an open pull or merge request and then to merged.

- `tdd`: tests: red, green, refactor, across the repo's lanes
- `ship`: commit, push, open the pull or merge request
- `land`: merge a reviewed request once its checks are green
- `audit-project`: check this repo against the conventions, repair drift
- `bootstrap` (person): put a new repo on the conventions before code is written
- `init-project` (person): scaffold a repo from a template, or upgrade one in place

### code

Use on any coding task to build at the simplest rung that holds, reuse before building, cut over-engineering and track debt, and to restructure a repo that has already accreted: a sprawling tree, god-files, shallow coupled modules.

- `ladder`: any coding task: the simplest rung that holds
- `reuse`: before building: what this repo and others already have
- `review`: hunt over-engineering in the diff, cut behind a check
- `debt`: inventory the debt: markers, and whether each still holds
- `capture`: wrapping up: what another project could use
- `restructure`: the whole sweep: organize, split god-files, deepen
- `organize`: the file tree alone: a bloated root, AGENTS.md hubs
- `deepen`: the seams alone: shallow modules, leaky interfaces

### design

Use for work judged by eye or ear (a render, an image, an animation, a sound), and for a web front end held to the person's design system. Look work: what will prove it is said before the first change, each change is checked by measured shots, defects are fixed, and taste is left to the owner. A UI: the path a first-time visitor should take, walked screen by screen. A front end: one system for every repo, a pin, and a check that fails on anything off-system.

- no route: start any change to how something looks, moves, or sounds
- `define-success`: about to start, or nothing says what will prove it
- `iterate`: a change is being made and checked: a few proving shots
- `judge`: a difference needs a verdict, or taste waits for the owner
- `probe`: a colour, shape, or timing differs and the cause is unknown
- `calibrate`: a gate fails on something untouched, or numbers wobble
- `motion`: what a still cannot show: animation, smoothness, a clip
- `audio`: sound is produced or changed, or must stay in sync
- `video`: a film or clip to plan, shoot, and cut, or a move to study
- `shot-harness` (person): no .agents/perceptual/ folder, or no shot renders on command
- `journey`: no file says the path a first-time visitor should take
- `first-use`: a UI must work for a visitor who arrives knowing nothing
- `system` (person): declare or see the one design system your front ends use
- `adopt`: a web front end is not yet on the design system
- `check`: front-end work in a pinned repo, or the design check fails

### modeling

Use on any task that makes, changes, or judges a 3D model file (GLB, glTF, STL, OBJ, STEP, .blend) in Blender or Plasticity: parts with dimensions or a fit, printed parts, hard-surface props, kit pieces, parts that must fit a real object known from photos, a video, a scan or caliper readings, and meshes that need checking or repair. Numbers are fixed before the build, the model is built by a script that can run again, and the exported file is measured. Not covered yet: organic forms and characters, scenes, retopology, engine import, slicing.

- `brief`: before building: the numbers the file will be held to
- `scan`: a real object to fit or copy: photos, video, calipers
- `solid`: a dimension or a fit decides: Plasticity, STEP
- `hard-surface`: bevels, booleans, normals, props, kit pieces: Blender
- `inspect`: a file to measure, explain, or repair

### docs

Use whenever a change touches what a user, integrator, or operator sees, for any README being written or cut down, when a module or a call between modules is added in a repo that keeps a system map, and to turn a system, a feature, an idea, or an argument into an animated figure, a Miro frame, or a slide deck: the docs, the map, and the pictures move in the same change as the code.

- `sync`: bring user docs level with a diff before it is committed
- `audit`: are the user docs current: report only
- `shots`: the docs screenshot harness: add, retake, repair a shot
- `readme`: write or cut down a README
- `init` (person): adopt the user-docs checks in a repo
- `map-sync`: a code change moved the system map or its board
- `miro`: draw or update a frame, fix overlaps, pull layout back
- `map-init` (person): give a repo a system map generated from its code
- `browser-setup` (person): the live check has no browser tools or cannot reach Miro
- `figure`: a description or a feature into an animated figure
- `stills`: a figure's stills, beat strip, or GIF for a README
- `present`: a talk or a pre-read as slides: a web deck or a .pptx

### writing

Use every time you are about to write or rewrite prose a human will read (emails, docs, READMEs, reports, posts, summaries, chat replies), and before a pitch, memo, talk, script, or story is drafted, to settle what it says and in what order, and whenever the person says draft, write up, humanize, de-AI, make it sound like me, or says text sounds like AI: writes in their own voice, free of AI tells, to a structure agreed first.

- no route: draft something in their voice
- `audit`: check existing text for AI tells, optionally rewrite it
- `narrative`: plan a pitch, talk, memo, or story before it is drafted
- `calibrate` (person): build or rebuild the voice profile from samples
- `review` (person): show, prune, or undo what the learning loop changed

### harness

Use when a session ignored a rule, lost its instructions after a compaction, stopped at a skill, or ran short of room; to make, score, or fix a plugin; to write or open a Claude Code workflow; and for a repo's agent-facing setup: its hubs, memory, decisions, guard, and doctor. It is everything that shapes what an agent knows and may do.

- no route: open the visual editor for workflows
- `plugin-improve`: raise an existing plugin's score, fix scorecard findings
- `plugin-create`: make a new plugin, or wrap existing skills or scripts
- `plugin-evaluate` (person): score a plugin into a scorecard with a verdict
- `marketplace-refresh` (person): reinstall a marketplace from the working tree
- `diagnose`: what went wrong with a session's context, and the fix
- `lens`: what entered an agent's context, by area and hook
- `workflow`: write or edit a workflow script or its graph by hand
- `memory`: read project memory, record a lesson, update status
- `decisions`: a hard-to-reverse choice, a new term, a contract page
- `hubs`: a directory added or moved, an AGENTS.md hub finding
- `guard`: the guard refused or warned, or a mistake must not recur
- `doctor`: agent files bloated or repeated, or the machine lacks a tool
- `setup` (person): set a repository up for agent work, install the launcher

<!-- end of the generated areas section -->
