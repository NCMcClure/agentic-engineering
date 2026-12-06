---
name: video
description: "Use to make a video or a clip: shots and cuts tied to a plan's beats, camera moves, renders, and the edit. Drives Blender and Unreal cameras from one move format, assembles with ffmpeg or hands the cut to a connected Resolve, and studies a reference clip into a reusable move."
argument-hint: "[<plan> | study <clip>]"
---

# video: shots agreed in words before a frame renders

`W` below is `../..` from the directory this file is in: the area's own directory. `L` below is `../../../../lib` from the directory this file is in. `D` below is the data directory the design area names when it loads. `R` below is the repo this run works in. Write each out as an absolute path wherever a command says its letter.

`P` below is `node "W/scripts/pl.mjs"`. Every command takes `--help`. Exit codes: 0 done, 1 a check found something, 2 usage or a missing tool.

A film goes wrong twice with an agent. Pictures get made before anyone said what the viewer should take away, so they are remade when the argument moves. Then the agent cannot tell whether a render got closer, so it stops at the first plausible one. This route ties every shot to a beat of the narrative plan in `.agents/narrative/<name>/`, agrees the shots in words, checks a move before it renders, and opens the frames after, under `W/references/doctrine.md`.

There is no generated footage, image or voice in this route. Material made elsewhere enters as a `supplied` source.

**Three stops, and only the person passes them:** the contract, the shots in words, the opening shot. With no person to ask (a subagent, a headless run), write the shot list, check it, and return it with its questions: render nothing.

## 0. Which path

- **One short clip, and no plan:** the light path. Ask one inline question that carries the contract (who watches, what they take away, how long, where it plays), each part with the answer you recommend. On the yes, write `plan.json` to the shape `node "L/narrative-plan.mjs" skeleton --light` prints, cut down to one beat, and in the turn after that yes run `node "L/narrative-plan.mjs" accept ".agents/narrative/<name>" contract plan`. Step 4 has no candidates: one opening shot, shown as rendered.
- **A plan that is accepted:** `node "L/narrative-plan.mjs" check ".agents/narrative/<name>" --ready` exits 0. Go on.
- **Anything larger with no plan, or a plan that is not accepted:** offer `/agentic-engineering:writing narrative`, which also writes the script and the storyboard, and stop there.

Never mark a plan accepted by hand: only `accept` does, and the checker fails a hand-made seal.

*Done when: you are on the light path, or `check --ready` passed.*

## 1. The contract, read back

Read the plan's contract back in three sentences: who watches, what should change for them, and the one message with its length. Then **wait for a yes**, because a film made for the wrong viewer is reshot, not trimmed. A plan that is already accepted is not asked again.

*Done when: the person said yes, or the plan was accepted before this run.*

## 2. Shots in words

Write `shots.json` beside the plan, from the storyboard when there is one, per `references/cut-and-assembly.md`. Each shot gives the beats it serves, what it shows, its size, angle and lens, the recipe and its parameters, the subject, the duration, and the source. Choose each move with `references/camera-catalog.md` and frame it with `references/composition.md`: a move picked for its looks, not for its beat, is the one cut later.

```
P camera list
P camera pin <recipe id>... --root "R" --data "D"
P cut check ".agents/narrative/<name>/cut.json" --partial
```

Pin every recipe the shots use, so no move changes under its shot. Write a first `cut.json` and run the check until no error stands. Show the shot table (id, beats, what it shows, size, move, seconds) and **wait for a yes**. Nothing renders before it.

*Done when: the cut check has no error, and the person said yes to the shots.*

## 3. Tools

Run `P camera doctor`, and read your own tool list for the Unreal and Resolve MCP servers. For each missing tool, say what it blocks in the command's own sentence, which also says what still works.

Resolve is edited through the third-party MCP server `samuelgursky/davinci-resolve-mcp`, when the person has connected it (it needs Resolve Studio with external scripting on). When it is not connected, say so and how to connect it, and assemble with ffmpeg.

*Done when: the person knows what can render here and what assembles the cut.*

## 4. Two or three opening shots, one pick

Make two or three candidates for the opening shot that differ in ONE real variable: the move, the lens, or the angle. Candidates that differ in everything say nothing about any of it. For each, under a `--source` of its own:

```
P camera resolve <recipe id> --params <k>=<v> --subject <x,y,z> --root "R" --out <move.json>
P camera sample <move.json> --subject <x,y,z>
P camera apply <move.json> --tool <tool> <its target flags>
P camera render <move.json> --tool <tool> --shot <film>__<shot id> --source <a> --quality preview
P video contact --shot <film>__<shot id> --source <a>
```

`sample` says where the subject lands before any render; `apply` reads every frame back and verifies it. Three candidates is exactly the default free budget. Queue the contact sheets as one question on the review page (step 7). **Wait for the pick.** With one real option, say so and ask for the yes on it.

*Done when: the person picked, and `shots.json` holds the pick.*

## 5. Shoot

Before the first apply, read `references/dcc-blender.md` or `references/dcc-unreal.md`, whichever tool is in use. Then per shot: resolve the pinned recipe, sample it against the subject, apply, verify, render a preview, open its contact sheet, and give what you see a verdict from the table in `W/references/doctrine.md`. Fix framing in the parameters and sample again: a sample is free and a render is minutes.

- **Unreal** has three situations: the editor open with a tool that runs an editor Python file, the editor closed, and the editor open with stock tools only. Find out which from `camera doctor` and the reference. After `--print-job`, make the call it prints, then run `P camera verify`. Never drive the person's editor window without their yes.
- **Heavy or exclusive runs** (every Unreal run, every final) go under `/agentic-engineering:agents locks`: `aw lock run gpu ... --` before the command.
- **Budget:** every `camera render` is one shot. More than the free budget in one command needs `PL_RUN="verify: ..."` or `PL_RUN="full: ..."`. `--print-job`, `--collect`, `cut` and `study` are never counted.
- **Other sources:** a screen or web capture; a figure from `/agentic-engineering:docs figure`, as its still or GIF; a supplied file, which is probed (`P video probe`) and never altered.

*Done when: every shot has a preview you opened, or is listed as not rendered, with why.*

## 6. Cut

```
P cut check ".agents/narrative/<name>/cut.json"
P cut assemble ".agents/narrative/<name>/cut.json" --quality animatic
```

Assemble the animatic first: a shot with no render is stood in by a card, so pace and order are judged before everything is rendered. Then finals. When the Resolve server is connected, hand the cut over with `P cut handoff <cut.json> --for resolve`, and verify every operation against that server's own tools and skills at run time; otherwise ffmpeg assembles. Sound goes through `/agentic-engineering:design audio`, and the report says nobody has listened.

*Done when: an animatic exists, and each warning is fixed or kept with a reason.*

## 7. Look, blind, batch

Run `P cut sheet <cut.json>` and `P video contact` on the film, and open both. Dispatch `agentic-engineering:vision-critic` with only the sheets, each as picture `A`, the beats rephrased as neutral yes-or-no questions, and `W` as the plugin root it crops with: never the plan or what changed, because a critic told what to find finds it. Measure a clip through `/agentic-engineering:design motion`.

Taste (pace, which of two takes, how long a hold) is the person's. Queue each as one question with `P review add` and build one page with `P review build`; the mechanics are `/agentic-engineering:design judge`'s. Render finals once, after the rulings. Run `P lint` on the report. Never write that a film was watched when no frame was opened.

*Done when: the critic's answers sit beside yours, the page is built, and the report says what did not run.*

## Study a reference

Run `P study <clip> --cuts-only` first, then one shot at a time with `--segment N`. Open the sheet, and say what could not be recovered, per `references/reference-study.md`. Rewrite the recipe's `expresses`, `pairs` and `misuse` from looking: the study measures motion, not what a move is for. Then:

```
P camera save <recipe file> --data "D"
P camera pin <id> --root "R" --data "D"
```

A style's composition habits come from looking at contact sheets, and are recorded as observed, never measured.

## Handing it on

- A finished clip for a deck: `/agentic-engineering:docs present`, copied into the deck's media folder with a poster frame.
- A shot with a look to hold to: `/agentic-engineering:design define-success`.
- Board cards for video work carry `--labels motion`, or `sound`.

## What this cannot do

- **Blender:** no viewport render in the background, no keyed field of view, no bezier carried to another tool (`references/dcc-blender.md`).
- **Unreal:** no camera cut blends, no baked rigs, no shake as keys, no exact curves through stock MCP tools alone (`references/dcc-unreal.md`).
- **No generated media**, and no listening. Every measurement so far is from Windows builds of Blender 5.2 and Unreal 5.8.

## References

- `references/camera-catalog.md`: steps 2 and 4: a move chosen by what the beat needs
- `references/composition.md`: steps 2 and 5: framing rules, each checked before a render
- `references/cut-and-assembly.md`: steps 2 and 6: `shots.json`, `cut.json`, the findings, assembly, Resolve
- `references/camera-format.md`: before writing a move or a recipe by hand
- `references/dcc-blender.md`: before the first apply in Blender
- `references/dcc-unreal.md`: before the first apply in Unreal: the three situations, bindings, traps
- `references/reference-study.md`: before studying a clip or trusting a learned recipe
