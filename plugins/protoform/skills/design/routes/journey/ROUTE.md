---
name: journey
description: "Use when no file says the path a first-time visitor should take through a UI, or that path changed. Interviews the person one question at a time, writes the journey file, checks it against the shots, draws its strip, and hands a model to the docs figure route."
argument-hint: "[<name>] [what the visitor comes for]"
---

# journey

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command or an argument says `W`.

Every UI is built for a visitor who arrives blind: no onboarding, no docs, nobody to ask. It should hand them what they came for in the fewest steps. Nobody can measure "the fewest" without first writing down which steps, on which screens, using which thing. This route writes that down with the person, as a file the `first-use` route scores against, and draws it so both of you can see it is the path you meant.

`P` below is `node "W/scripts/pl.mjs"`. The words (journey, step, target, look, reader) and the file's shape are in `W/references/contract.md`; what the numbers mean later is in `W/references/first-use.md`.

## Step 1: Read before asking

Read what already answers questions: any journey in `.agents/perceptual/journeys/`, the shots and their regions (`P groups list`, each shot's `shot.json`), and the app's own entry pages and copy. Then draft a candidate journey yourself, so every question in step 2 carries a recommendation.

*Done when: you hold a draft journey, and every field in it you could not read from the repo is marked as a question.*

## Step 2: The interview

Follow the method of `/agentic-engineering:planning grill`: one question at a time, each with your recommended answer, and stop when no open question would change the file. Ask in this order:

1. **Who arrives, knowing what** (`arrives`). Assume nothing: no onboarding, no docs, no one to ask.
2. **What they want** (`goal`), in their words, with no product vocabulary. The blind reader is told this sentence and nothing else.
3. **The moment they have the value** (`value`): something observable on the screen, not a feeling.
4. **Each step**: the screen (`screen`), the thing they use (`target`), the words on it (`label`), what they do (`action`), and what the screen is for at that moment (`purpose`). A scroll is a step.
5. **The budget** (`budget.steps`). Recommend the count of steps that cannot be removed, and say that a step the visitor could skip is a candidate for removal, not a step to budget for.
6. **What they already know** at each later step (`knows`): what the earlier steps taught them, never what this one will.

With no person to answer (a headless run, a child session, a subagent), do not invent a journey: the intended path is the person's to say. Say the journey is owed, put it on the board where the repo keeps one (`/agentic-engineering:agents board`), and stop.

*Done when: every field of the draft has an answer the person gave or accepted.*

## Step 3: Screens and targets

- **With `.agents/perceptual/`**: a step names a `shot` and its `target` is a region of that shot's `shot.json`, or a box. Give the shot a `meta.viewport` (`[width, height]` in CSS px): without it the target's size cannot be checked, and a screen taller than its viewport cannot be caught.
- **Without it**: a step names an `image` by path from the project root, with a box `[x0, y0, x1, y1]` in 0..1 as its target. That serves meanwhile. The screens become reproducible through `/agentic-engineering:design shot-harness`, which the person starts: ask them, and never start it yourself.

A box estimated by eye is checked on the strip (step 5) before the person sees it. A step's `knows` and the journey's `goal` never contain a target's words: they would tell the blind reader the answer, and the check warns.

*Done when: every step has exactly one of `shot` or `image`, and a target.*

## Step 4: Write it, check it

Write `.agents/perceptual/journeys/<name>.json`, tracked with the repo. The shape is in `W/references/contract.md`; in short:

```json
{ "version": 1, "name": "send-a-file", "arrives": "...", "goal": "...", "value": "...", "budget": { "steps": 2 },
  "steps": [{ "id": "add-file", "screen": "Home", "shot": "home__desktop", "target": "upload",
              "label": "Add files", "action": "picks the file", "purpose": "start a transfer" }] }
```

```
P journey check <name>
```

It exits 1 with every error (a missing field, a sentence over its limit, an unknown region, a step with both or neither of `shot` and `image`) and 0 with warnings alone (a picture not rendered yet, a label leaked into `goal` or `knows`, a picture taller than its viewport). Fix every error; fix a leak; a missing picture waits for its render.

*Done when: the check exits 0, and each warning left is one you can name the reason for.*

## Step 5: Draw it and confirm

```
P journey sheet <name>
```

It writes `.agents/perceptual/runs/journeys/<name>.sheet.png`: the screens in order, each target boxed in the accent, the goal and the step count against the budget above them. Open it with the Read tool and confirm every box sits on its thing; move any that does not and draw again.

Then show the person the strip, read the journey back in plain words (who arrives, what they want, each step, the moment of value, the budget), and get a yes. That yes is the record that this is the intended path.

*Done when: every box sits on its thing, and the person said yes to the journey as read back.*

## Step 6: The figure

```
P journey model <name>
```

It writes `.agents/perceptual/runs/journeys/<name>.model.json`, a picture-this model: the visitor, one screen for each run of steps on the same screen, the value, and a beat per run. After a `first-use` score, `--run <run>` puts the hero frame on the weakest step and each step's numbers in the model's data. A figure tells at most seven runs: past that the command exits 1 and names the step to split at, so the journey becomes two files.

Hand the model's path, and the screens' paths, to `/agentic-engineering:docs figure` to draw the journey, and to `/agentic-engineering:docs stills` for a README. Those routes run their own steps, including asking the person before they install their studio.

*Done when: the model is written, or the split is agreed and both files pass the check; and the figure is handed over if the person wants one.*

## Step 7: Next

Measure it: `/agentic-engineering:design first-use <name>`.
