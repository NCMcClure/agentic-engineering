---
name: video
description: "Use to make a video or a clip: shots and cuts tied to a plan's beats, camera moves, renders, and the edit. Drives Blender and Unreal cameras from one move format, assembles with ffmpeg or hands the cut to a connected Resolve, and studies a reference clip into a reusable move."
argument-hint: "[<plan> | study <clip>]"
---

# video: shots agreed in words before a frame renders

`W` below is `../..` from the directory this file is in: the area's own directory. `L` below is `../../../../lib` from the directory this file is in. `D` below is the data directory the design area names when it loads. `R` below is the repo this run works in. Write each out as an absolute path wherever a command says its letter.

`P` below is `node "W/scripts/pl.mjs"`. Every command takes `--help`. Exit codes: 0 done, 1 a check found something, 2 usage or a missing tool.

A film goes wrong twice with an agent: pictures get made before anyone said what the viewer should take away, and nobody can tell whether a render got closer. So every shot is tied to a beat of the plan in `.agents/narrative/<name>/`, agreed in words, checked before it renders, and opened after, under `W/references/doctrine.md`.

There is no generated footage, image or voice in this route. Material made elsewhere enters as a `supplied` source.

**Three stops, and only the person passes them:** the contract, the shots in words, the opening shot. With no person to ask (a subagent, a headless run), write the shot list, check it, and return it with its questions: render nothing.

## 0. Which path

- **One short clip, and no plan:** the light path. Ask one inline question that carries the contract (who watches, what they take away, how long, where it plays), each part with the answer you recommend. On the yes, write `plan.json` to the shape `node "L/narrative-plan.mjs" skeleton --light` prints, cut down to one beat, and in the turn after that yes run `node "L/narrative-plan.mjs" accept ".agents/narrative/<name>" contract plan`. Step 4 then has one opening shot, shown as rendered.
- **A plan that is accepted:** `node "L/narrative-plan.mjs" check ".agents/narrative/<name>" --ready` exits 0. Go on.
- **Anything larger with no plan, or a plan that is not accepted:** offer `/agentic-engineering:writing narrative`, which also writes the script and the storyboard, and stop there.

Never mark a plan accepted by hand: only `accept` does, and the checker fails a hand-made seal.

*Done when: you are on the light path, or `check --ready` passed.*

## 1. The contract, read back

Read the plan's contract back in three sentences: who watches, what should change for them, and the one message with its length. Then **wait for a yes**, because a film made for the wrong viewer is reshot, not trimmed. A plan that is already accepted is not asked again.

*Done when: the person said yes, or the plan was accepted before this run.*

## 2. Shots in words

Write `shots.json` beside the plan, from the storyboard when there is one, per `references/cut-and-assembly.md`: each shot's beats, what it shows, its size, angle, lens, recipe, subject, duration and source. Choose each move with `references/camera-catalog.md` and frame it with `references/composition.md`: a move picked for its looks, not for its beat, is the one cut later.

```
P camera list --data "D" --root "R"
P camera pin <recipe id>... --root "R" --data "D"
P cut check ".agents/narrative/<name>/cut.json" --partial
P cut check ".agents/narrative/<name>/cut.json"
```

Pin every recipe the shots use, so no move changes under its shot. Write a first `cut.json`. `--partial` lets a beat go unserved while the cut is half made; the last check before the yes runs without it, so every beat is served. When no error stands, show the shot table (id, beats, what it shows, size, move, seconds) and **wait for a yes**. Nothing renders before it.

*Done when: the plain cut check has no error, and the person said yes to the shots.*

## 3. Tools, and the rules of an apply

Run `P camera doctor`, read your own tool list for the Unreal and Resolve MCP servers, and say what each missing tool blocks. When `R` has no `.agents/perceptual/config.json`, run `P init --root "R"`: the footage and its contact sheets live there.

These hold from the first apply on, step 4's candidates included:

- **Read the tool's reference first:** `references/dcc-blender.md` or `references/dcc-unreal.md`.
- **An apply writes into the person's own project.** Ask before pointing it at a file, scene, sequence or camera they made; `--replace` takes one over, only on their yes.
- **Unreal** has three situations: the editor closed, open with a tool that runs an editor Python file, and open with stock tools only. Before the first call into an open editor, whichever tool makes it, ask once: it creates assets in their open project, and a render blocks the editor. Never drive the person's editor window without their yes. After `--print-job`, make the call it prints, then run `P camera verify`.
- **Every Unreal run and every final** goes under `/agentic-engineering:agents locks`: `aw lock run gpu ... --` before the command.
- **Budget:** every `camera render` is one shot. More than the free budget in one command, or a loop round one, needs `PL_RUN="verify: ..."` or `PL_RUN="full: ..."`. `--print-job`, an Unreal `--collect`, `cut` and `study` are never counted.

*Done when: the person knows what can render here and what assembles the cut.*

## 4. Two or three opening shots, one pick

Make two or three candidates for the opening shot that differ in ONE real variable: the move, the lens, or the angle. For each, under a `--source` of its own:

```
P camera resolve <recipe id> --params <k>=<v> --subject <x,y,z> --root "R" --out <move.json>
P camera sample <move.json> --subject <x,y,z>
P camera apply <move.json> --tool <tool> <its target flags>
P camera render <move.json> --tool <tool> <its target flags> --shot <film>__<shot id> --source <a> --quality preview --root "R"
P video contact --shot <film>__<shot id> --source <a>
```

`resolve` says when the subject leaves the frame and `sample` where it lands, before any render; `apply` reads every frame back and verifies it. Three candidates is exactly the default free budget. Queue the contact sheets as one question on the review page (step 7). **Wait for the pick.** With one real option, say so and ask for the yes on it.

*Done when: the person picked, and `shots.json` holds the pick.*

## 5. Shoot

Per shot: resolve, sample, apply, verify, render a preview, open its contact sheet, and give what you see a verdict from the table in `W/references/doctrine.md`. Fix framing in the parameters and sample again: a sample is free, a render is minutes. Re-applying to a camera or sequence this run made needs `--replace`.

- **Three previews a round**, then look at all three before the next. The guard counts one command line, not across calls, so this limit is yours to hold; anything larger states its reason with `PL_RUN`.
- **Other sources:** a screen or web capture; a figure from `/agentic-engineering:docs figure`, as its still or GIF; a supplied file, which is probed (`P video probe`) and never altered.

*Done when: every shot has a preview you opened, or is listed as not rendered, with why.*

## 6. Cut

```
P cut check ".agents/narrative/<name>/cut.json"
P cut assemble ".agents/narrative/<name>/cut.json" --quality animatic
```

Assemble the animatic first: a shot with no render is stood in by a card, so pace and order are judged before everything renders. Then finals. When the person has connected the third-party server `samuelgursky/davinci-resolve-mcp`, hand the cut over with `P cut handoff <cut.json> --for resolve`; otherwise say so, and ffmpeg assembles. Sound goes through `/agentic-engineering:design audio`, and the report says nobody has listened.

*Done when: an animatic exists, and each warning is fixed or kept with a reason.*

## 7. Look, blind, batch

Run `P cut sheet <cut.json>` and `P video contact <film file>`, and open both. Dispatch `agentic-engineering:vision-critic` with only the sheets, each as picture `A`, the beats rephrased as neutral yes-or-no questions, and `W` as the design area's directory it crops with: never the plan or what changed, because a critic told what to find finds it. Measure a clip through `/agentic-engineering:design motion`.

Taste (pace, which of two takes, how long a hold) is the person's: queue each as one question with `P review add` and build one page with `P review build`, as `/agentic-engineering:design judge` does. Render finals once, after the rulings. Run `P lint` on the report. Never write that a film was watched when no frame was opened.

*Done when: the critic's answers sit beside yours, the page is built, and the report says what did not run.*

## Study a reference

Run `P study <clip> --cuts-only`, then one shot at a time with `--segment N`. Open the sheet, read what could not be recovered (`references/reference-study.md`), and rewrite the recipe's `expresses`, `pairs` and `misuse` from looking. Then:

```
P camera save <recipe file> --data "D"
P camera pin <id> --root "R" --data "D"
```

## Handing it on

- A finished clip for a deck: `/agentic-engineering:docs present`, copied into the deck's media folder with a poster frame.
- A shot with a look to hold to: `/agentic-engineering:design define-success`.
- Board cards for video work carry `--labels motion`, or `sound`.

## What this cannot do

Each tool's limits are in its reference. No generated media, and no listening. The calls the two tools' scripts make were measured on Windows builds of Blender 5.2 and Unreal 5.8; the script itself has not yet run in either tool, so treat the first apply as a test, and report a failure with its trace instead of working around it.

## References

- `references/camera-catalog.md`: steps 2 and 4: a move chosen by what the beat needs
- `references/composition.md`: steps 2 and 5: framing rules, each checked before a render
- `references/cut-and-assembly.md`: steps 2 and 6: `shots.json`, `cut.json`, the findings, assembly, Resolve
- `references/camera-format.md`: before writing a move or a recipe by hand
- `references/dcc-blender.md`: before the first apply in Blender, and what a reuse changes
- `references/dcc-unreal.md`: before the first apply in Unreal: the three situations, bindings, traps
- `references/reference-study.md`: before studying a clip or trusting a learned recipe
