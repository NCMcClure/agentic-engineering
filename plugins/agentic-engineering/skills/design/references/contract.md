# The perceptual-loop contract

What every command and skill of this plugin agrees on: the words, the files on disk, and the JSON they exchange. A project adapts the loop only through `config.json` and its render commands; everything else is the plugin's.

## Words

- **shot**: one reproducible instant of the thing under test, with a name. It holds the state that produces it, the viewpoint, and what each source made of it. Runs, groups, gates, and reports are all counted in shots.
- **source**: who made an output of a shot. One source is the **reference**, what the result is judged against (another renderer, a design export, the last release, a recording). The others are **candidates**, what the work changes. Source ids are short words without dots (`reference`, `candidate`, `web`).
- **pass**: one output of a source for a shot. `beauty` is the picture a person sees. Helper passes make the numbers mean more: `mask` (white is the subject), `id` (flat colours, one per region), `depth`, `albedo` (the surface before light).
- **region**: a named part of the picture, cut from the `id` pass, the `mask`, or boxes in `shot.json`. Metrics are computed for the frame and for each region.
- **metric**: a number comparing a candidate pass with the reference pass of the same shot.
- **baseline**: the accepted metric values of each shot, per candidate, with **tolerances** measured from run-to-run noise.
- **gate**: whether every metric of these shots is within tolerance of its baseline. A gate compares a candidate with its own earlier run. It is a regression check, never a score against the reference.
- **verdict**: a judgement about a difference, made by looking and by going to the source; a metric never gives one. The six verdicts are in `doctrine.md` rule 2, and only there.
- **group**: a named set of shots chosen by name patterns (`smoke`, a topic, a content pair).
- **probe**: a small tool that reads the truth out of a system (a value read back, a log line, a file's numbers), so a rule is measured instead of fitted to pictures.
- **move**: a camera's channels over time in the neutral format (`kind: "move"`), what Blender and Unreal are given. A file wherever the run puts it.
- **recipe**: a parametric camera move (`kind: "recipe"`) that resolves to a move. Shipped in the catalog, kept in the library, or pinned.
- **style**: a shooting style (`kind: "style"`): the recipes it reaches for and its composition habits. It lives where recipes do.
- **pin**: a repo's committed copy of a recipe or style in `.agents/camera/recipes/` or `styles/`, recorded in `.agents/camera/pin.json`. A shot resolves only from its pin; the library is the person's own, at `camera/` in the area's data directory.
- **shot list**: `shots.json` beside a film's narrative plan in `.agents/narrative/<name>/`: what each shot shows and which beats it serves.
- **cut**: `cut.json` beside the shot list: which part of which shot plays when, with titles and sound. Its footage is the perceptual shot `<film>__<shot id>`.
- **journey**: the path a first-time visitor should take through a UI, agreed with the person: who arrives, what they want, the moment they have the value, a budget of steps, and the steps. It is a file, and the `first-use` route scores against it.
- **step**: one thing the visitor must do in a journey, on one screen (a shot, or a picture by path), with one thing. A scroll is a step.
- **target**: the thing a step uses: a region of the step's shot, or a box in 0..1 of the frame.
- **look**: one peak of the saliency model's order of attention on a screen, numbered from 1; a **strong** look is at or above a share of look 1's strength. What a look can and cannot claim is in `first-use.md`.
- **reader**: a blind reader of one step's screen (the `agentic-engineering:first-timer` agent, or a person who has never seen the product), told only what the visitor wants and already knows.

## Files

Everything lives in `.agents/perceptual/` at the project root, or where `PL_DIR` points. The root is the first folder at or above the working directory holding `.agents/perceptual/config.json`, else the git root, else the working directory.

The plugin's first layout kept the same files in `.perceptual-loop/`. The session hook moves that folder to `.agents/perceptual/` in one rename and rewrites nothing inside it; a repo it has not moved yet is read in place, and a `shotsDir` that still says `.perceptual-loop/shots` is read from the new folder until someone edits it.

```
.agents/perceptual/
  config.json            the adapter (below)                                        tracked
  groups.json            { "<group>": ["<glob>", "!<glob>", ...] } over shot names   tracked
  baseline.json          accepted values and tolerances (below)                     tracked
  success/<task>.md      a task's success definition (define-success)              tracked
  journeys/<name>.json   a journey: the path a first-time visitor takes (below)    tracked
  decisions/             the owner's rulings, as files agents read                  tracked
    queue.json           the open look questions (pl.mjs review add)
    <date>-<id>.md       one ruling per answered question (pl.mjs review apply)
    review.html          the page the owner answers on (pl.mjs review build)        ignored
  .gitignore             shots/, runs/, decisions/review.html
  shots/<shot>/          one folder per shot (config.shotsDir or PL_SHOTS_DIR move it)
    shot.json            { "name", "meta": {...}, "regions": { "<name>": [x0, y0, x1, y1] } }   boxes in 0..1
    ids.json             { "<name>": [r, g, b] }, the id pass's colours
    <source>.png         beauty
    <source>.mask.png  <source>.id.png  <source>.depth.png  <source>.albedo.png   optional passes
    frames/<source>/     a clip as frames named by frame number (000000.png, ...); or <source>.mp4 (.webm, .mov, ...)
    <source>.wav         a sound (or .flac, .ogg, .opus, .mp3, .m4a, .aac, through ffmpeg)
  runs/<run>/<shot>/     metrics.<source>.json, before.<source>.png, sheet.<source>.png
                         and from the motion commands (run motion by default): video.<source>.json and .worst.png,
                         sweep.<source>.json and .png, flow.<source>.json and .png, contact.<source>.png, burst.<source>.png
  runs/motion/clips/     the same files for a clip given by path, named after it
  runs/audio/<shot>/     <source>.spectrogram.png (and <a>-vs-<b>.spectrogram.png for several sounds)
  runs/audio/sounds/     the same for a sound given by path, named after it
  runs/sheets/           sheets drawn on their own (pl.mjs sheet)
  runs/blind/<id>.json   the key of a blinded comparison: which letter is the before
  runs/camera/<name>/    a camera job and its result (pl.mjs camera); its render lands in the shot as <source>.mp4 or frames/<source>/
  runs/video/<film>/     an assembled cut, its cut.plan.json, sheet, and measured findings (pl.mjs cut)
  runs/study/<clip>/     study.json, study.png, segments/<n>.recipe.json (pl.mjs study)
  runs/<run>/<step>/     attention.<source>.json and .png, one per journey step (first-use score)
  runs/<run>/            first-use.<name>.json, the report, and journey.<name>.png, the strip (first-use score)
  runs/first-use/        <name>.walk.json, the key of a cold walk: which neutral picture is which step
  runs/journeys/         <name>.sheet.png (journey sheet) and <name>.model.json (journey model)
  runs/attention/<shot>/ attention.<source>.json and .png (attention; --run names another run, and a
                         picture given by --file gets a folder named after it)
  runs/timing.jsonl      one line per iterate run
  runs/budget.log        the large runs the guard allowed, tab-separated
```

`init` writes the `.gitignore`, and when the repo keeps a list of what `.agents/` holds in `.agents/AGENTS.md` it adds the Layout line naming `perceptual/`.

## config.json

```json
{
  "version": 1,
  "reference": "reference",
  "candidates": ["candidate"],
  "shotsDir": ".agents/perceptual/shots",
  "render": {
    "candidate": "npm run render -- {shots}",
    "reference": ["node", "tools/capture.mjs", "--out", "{shotsDir}", "{shots}"]
  },
  "passes": ["beauty"],
  "regionsFrom": "reference",
  "budget": { "free": 3, "match": ["pl\\.mjs[\"']?\\s+iterate\\b", "npm run render"] },
  "metrics": { "ssim": true, "deltaE": true, "edges": true, "detail": true }
}
```

- `render.<source>` writes that source's passes into each shot's folder and exits non-zero on failure. It is started from the project root as a program with its arguments, never through a shell. A string is split into words as a shell would split them, quotes respected, and its leading `NAME=value` words become the program's environment; an array is taken as it is. `{shots}` as a whole argument becomes one argument per shot, and inside an argument the names separated by spaces; `{shotsDir}` is the shots folder, `{source}` the id. A string that needs a shell (a pipeline, a redirection, a `$VARIABLE`) is refused with the fix: a script, or an array that names the shell. Shot names must match `^[A-Za-z0-9][A-Za-z0-9_.-]*$` and are refused, never quoted. Rendering must be **deterministic**: the same shot gives the same picture.
- `regionsFrom` names the source whose `id` or `mask` pass cuts the regions for every candidate, so baseline numbers are the same pixels from run to run.
- `budget.free` is how many shots one command may render without a stated reason; `budget.match` holds regular expressions over command text that mark a command as a render. `pl.mjs camera render` is always a render, one shot a call, whatever `match` says; `pl.mjs cut` and `pl.mjs study` never are. The reason is `PL_RUN="verify: <what already works, what this checks>"` or `PL_RUN="full: <what is finished>"`.

## metrics.<source>.json

One per shot and candidate, written by `compare` (and `iterate`) into the run's shot folder:

```json
{
  "shot": "home__hero__desktop", "source": "candidate", "against": "reference",
  "size": [1920, 1080], "regionsFrom": "reference", "regionsKind": "id",
  "frame": { "ssim": 0.91, "deltaE": 4.2, "deltaENorm": 3.1, "exposureEV": -0.12, "wb": [0.98, 1, 1.03],
             "contrast": 0.95, "edgeF1": 0.83, "edgeRecall": 0.8, "edgePrecision": 0.86, "detailLog2": -0.11 },
  "regions": { "car_body": { "area": 0.12, "ssim": 0.88, "deltaENorm": 2.9, "edgeF1": 0.81, "iou": 0.97 } },
  "notes": []
}
```

- `ssim` and `deltaE` are measured on the candidate as rendered. `exposureEV`, `wb` (green is 1), and `contrast` (the ratio of the 5 to 95 percentile spreads of log luminance) are the fit that brings the candidate to the reference. `deltaENorm`, the edge numbers, and `detailLog2` (log2 of the ratio of fine-detail energy, candidate over reference) are measured after that fit, so they speak of colour, structure, and sharpness rather than repeating the exposure.
- Regions under `minRegionArea` of the frame (0.002 by default) are dropped. `iou` compares the candidate's own cut of a region with the reference's.
- A shot that could not be compared gets a document with `error` and no `frame`. Values are stored to 5 decimals.
- A flat key for one number is `<shot>/<source>/<metric>`, with `<metric>` such as `frame.ssim`, `frame.wb.r`, or `region.car_body.edgeF1`.

## baseline.json

```json
{
  "version": 1,
  "tolerances": { "candidate/frame.ssim": 0.01, "candidate/region.*.edgeF1": 0.04, "*/frame.exposureEV": 0.05 },
  "minRegionArea": 0.002,
  "spread": { "home__hero__desktop/candidate/region.glass.edgeF1": 0.03 },
  "entries": { "home__hero__desktop/candidate/frame.ssim": 0.91 },
  "notes": { "candidate/frame.ssim": "6 runs of 12 shots on 2026-01-10: max spread 0.004, tolerance = 2.5x (floor 0.002)" }
}
```

- An entry's tolerance comes from the most specific matching pattern (`*` matches within one part). An entry with a `spread` is allowed `1.5 x spread` instead.
- `check` reports each entry as `ok`, `beyond` (outside tolerance in either direction), `new`, or `missing`, with the direction it moved relative to the reference. It says moved, never worse.
- `update` is always targeted: one source, and named shots, a group, or `--all-shots-of-run`. It rebuilds in place, so the diff shows exactly what was accepted.

## The CLI

- One entry point: `scripts/pl.mjs <command>` under the perceptual-loop area, run with `node` by the path each route names. Node 22 stdlib only; ffmpeg is the one external tool, for pictures that are not PNG, for video files, and for sounds that are not WAV. Without it, those exit 2 naming the remedies, and a folder of PNG frames or a PCM or float WAV still works.
- Two commands are optional extras that hand over to a Python script beside the CLI, because they need trained models: `semantic` (`scripts/semantic.py`: CLIP and LPIPS, needs torch) and `keypoints` (`scripts/keypoints.py`: pose landmarks, needs mediapipe). They run through `PL_PYTHON` when it is set, else `uv run --no-project` (uv installs what the script lists), else `python3` or `python` as they are. Without the script or without Python they exit 2 and say what is missing; nothing else in the CLI needs either. In a project they write `semantic.<source>.json` and `keypoints.<source>.json` (with its `.png` sheet) into the run's shot folder.
- Every command takes `--help`, and `--json` prints one JSON document on stdout and nothing else. Exit 0 is done (and, for a gate, passed), 1 a gate failed or a check found something, 2 a usage or environment error.
- Everything rendered or measured lands under `.agents/perceptual/` or in an `--out` file it was given. Four kinds of file live elsewhere: `blind` and `first-use walk` put their neutral copies in new folders under the OS temp directory, away from the key; `camera save` and `camera pin` write the library in the area's data directory and the pins in `.agents/camera/`; the shot list and the cut, written by hand, sit beside the narrative plan in `.agents/narrative/<name>/` and are only read; and `camera apply` and `camera render` write into the person's own project: a .blend, which is saved, or in Unreal a Level Sequence, a render preset beside it, and for a possessable a camera actor and the saved map. Only `iterate` runs the project's render commands, and `camera` runs Blender or the Unreal editor, each as a program with its arguments and never through a shell.
- Environment: `PL_RUN` (the reason for a large run), `PL_DIR` (the state folder; `PERCEPTUAL_LOOP_DIR`, its first name, is still read), `PL_SHOTS_DIR` (the shots folder), `PL_FFMPEG` and `PL_FFPROBE` (the tools, when they are not on `PATH`), `PL_BLENDER` and `PL_UNREAL` (Blender and the Unreal command-line editor, likewise), `PL_PYTHON` (the interpreter for the two optional extras), `PL_CACHE_DIR` (where `keypoints` keeps its models).

## Sheets

Every sheet fits `--max-width` (1568 px by default, the largest a vision model reads without shrinking it first), labels its panels in a built-in bitmap font, and draws colour difference (dE2000) on one fixed scale, 0 to 20 and above, so two sheets made apart compare by eye. A box is `x0,y0,x1,y1` in 0..1 of each picture's frame; a zoom enlarges with nearest-neighbour so pixels stay square. `iterate` draws one sheet per shot and candidate: reference, before, after, then what the run changed, where the edges differ (grey both, pink the reference only, green the candidate only), and the colour difference after the exposure and white-balance fit.

## Clips

A **clip** is a folder of frames read in name order, a video file, or a shot's clip (`--shot NAME --source ID`). A frame's number is its index in a video, from 0; in a folder it is the number in the file name when every name is one, else the position in name order, so `frame 17` is `000017.png` and every sheet and report says the same. Times are the number over the rate: a video's own, or `--rate` for a folder.

- `video compare` pairs frames by number (or after `--align`) and gives per frame `ssim` (mean over 7x7 windows of luma, at `--size` on the long side) and `psnr` (dB, 99 for identical); the gate is the worst frame's or the mean.
- `sweep` gives per series `maxStep`, `worstJump` (`step`, `localMedianStep`, `ratio`, `frame`), `flagged` frames, and `flicker`; per motion `judder`, `judderLocal`, `repeated`, `dropped`. Luma and colour series are in 0..1 of display-encoded values.
- `flow` gives per region and pair `dx`, `dy`, `mag`, `speed` (pixels of the original frame per frame step), `direction` (degrees, 0 right, 90 down), `coherence`, and the shares `moving`, `still`, and `unknown`, which sum to 1. A pixel with nothing to measure is unknown, never still.

## Sounds

A **sound** is a WAV file (PCM u8, s16, s24, s32, or float32 and float64, plain or extensible), anything ffmpeg reads, or a shot's sound (`--shot NAME --source ID`). Samples are floats in -1..1, integers scaled by their container's full range; the measurements use the mean of the channels, except loudness, which weights the channels as BS.1770 does, and the silence checks, which look at each channel.

- `probe` gives `rate`, `channels`, `samples`, `duration`, `peakDb` (sample peak, dBFS), `rmsDb`, and `lufs` (integrated, BS.1770-4; null with a `lufsNote` when shorter than 0.4 s or silent).
- `pitch` gives a track every 10 ms of `hz` and `confidence` (1 minus the YIN dip), and against an expectation `medianErrorPct`, `withinTolerance` (a share), `octaveErrors` (a share), and `medianRatio`.
- `onsets` gives `onsets` in seconds, and against expected times `matched`, `missed`, `extra`, and offsets in ms (+ is late).
- `compare` measures B against A: `lagMs` (+ is B later) with `lagFrom` (`waveform` or `envelope`), `levelDb` (+ is B louder), `lsdDb`, `bandsDb` (B - A per octave band, keyed by its centre in Hz), and `envelopeCorrelation`.
- Every gate is `{ passed, failed: [reasons] }`, and a failed gate exits 1.

## queue.json and decisions.json

```json
[{ "id": "sky-exposure", "title": "Sky exposure", "question": "Which exposure is right?", "context": "what differs and why",
   "images": [{ "label": "before", "path": "runs/iterate/sky_0/before.candidate.png", "compare": true }],
   "options": [{ "id": "keep", "label": "Keep the brighter sky" }, { "id": "revert", "label": "Go back" }],
   "recommended": "keep", "defaultOption": "keep",
   "evidence": [{ "label": "exposure fit", "value": "+0.30 EV" }], "verdicts": [{ "by": "agent", "verdict": "different-ok", "note": "..." }] }]
```

Picture paths are relative to the project root, or absolute. Two pictures marked `compare` get the page's slider and blink. The page exports `{ "decidedAt": "<ISO time>", "items": [{ "id", "option" (an option id, or null when the note is the ruling), "note" }] }`, which `review apply` reads.

## journeys/<name>.json

Written with the person by the `journey` route, and tracked:

```json
{
  "version": 1, "name": "send-a-file", "source": "candidate",
  "arrives": "Someone with a large file and an email address, who has never used the site.",
  "goal": "I want to send a big file to someone.",
  "value": "A link to the file is on the screen, ready to copy.",
  "budget": { "steps": 2 },
  "steps": [
    { "id": "add-file", "screen": "Home", "shot": "home__desktop", "target": "upload",
      "label": "Add files", "action": "picks the file to send", "purpose": "start a transfer" },
    { "id": "get-link", "screen": "Ready", "image": "docs/shots/ready.png", "target": [0.42, 0.61, 0.58, 0.67],
      "label": "Get a link", "action": "asks for a link", "purpose": "share what was uploaded",
      "knows": "My file is uploaded." }
  ]
}
```

- `arrives`, `goal`, `value`, a step's `purpose` and `knows`: one sentence each, at most 140 characters; `action` at most 80, `label` 60, `screen` 28. One to twelve steps; a step `id` is kebab-case and unique.
- A step gives exactly one of `shot` (a shot's name) and `image` (a path from the project root). `target` is a region of the shot's `shot.json` or a box `[x0, y0, x1, y1]` in 0..1; a picture has no regions, so its target is a box. A shot's `meta.viewport`, `[width, height]` or `{ "width", "height" }` in CSS px, gives the target's size and catches a picture taller than the viewport.
- `goal` is the whole of what a blind reader is told the visitor wants, with `knows` at later steps. Neither may hold a step's `label`: `journey check` warns.
- `source` is optional: a call's `--source`, else the file's, else the config's first candidate.
- `journey check` exits 1 on an error and 0 on warnings alone. Its files are named by the journey's `name`, as `walk` and `score` name theirs. `journey sheet` draws the strip to `runs/journeys/<name>.sheet.png`, `journey model` the picture-this model to `runs/journeys/<name>.model.json`, one screen per run of consecutive steps on the same screen, at most seven.

## attention.<source>.json

One per screen, from `attention` or from `first-use score`. Boxes and points are in 0..1 of the frame:

```json
{
  "name": "home__desktop", "source": "candidate", "size": [1440, 900], "map": [128, 80],
  "model": "ikn1998-lab-octave1/1", "flat": false, "strong": 2, "edgeDensity": 0.061,
  "peaks": [{ "n": 1, "at": [0.52, 0.41], "strength": 1, "region": "upload" }],
  "target": { "name": "upload", "box": [0.45, 0.38, 0.6, 0.44], "areaShare": 0.009, "share": 0.04, "pull": 4.4,
              "rank": 1, "strength": 1, "competitors": [], "cssSize": [216, 54] },
  "regions": { "upload": { "areaShare": 0.009, "share": 0.04, "pull": 4.4, "rank": 1, "strength": 1 } },
  "notes": []
}
```

`target` is null with no target, its `rank` null when no look reaches it, and `cssSize` absent without a viewport (a note says so). A flat screen has no peaks and every share 0. The formulas are in `first-use.md`.

## The cold walk and the answers

`first-use walk` copies each step's picture to `screen.png` in a new folder under the OS temp directory, as `blind` does, and keeps the key apart in `runs/first-use/<name>.walk.json`: `{ "journey", "made", "source", "steps": [{ "step", "image", "from" }] }`. A reader is given its picture's path and printed prompt, never the key.

The answers file is written by the agent from the readers' JSON, anywhere outside the readers' folders, and read by `first-use score --answers`:

```json
{ "journey": "send-a-file", "by": "agentic-engineering:first-timer",
  "answers": { "add-file": [{ "purpose": "a page to send files", "purposeMatch": "yes",
    "act": { "what": "click the big button", "label": "Add files", "point": [0.52, 0.41], "sure": "yes" },
    "alternatives": [], "unclear": [] }] } }
```

`by` is `agentic-engineering:first-timer` or `person`. Each step holds one answer per reader. `purposeMatch` (`yes`, `partly`, `no`) is the agent's call on the reader's `purpose` against the step's; `act.point` is `[x, y]` in 0..1 or null.

## first-use.<name>.json

The report of one scored run, at `runs/<run>/first-use.<name>.json`, beside `journey.<name>.png` and each step's `<step>/attention.<source>.json` and `.png`. The run is named by the clock unless `--run` or `--out` names it:

```json
{
  "journey": "send-a-file", "journeyHash": "<sha256>", "source": "candidate", "run": "20261127-101500",
  "made": "<ISO time>", "model": "ikn1998-lab-octave1/1", "thresholds": { "strongShare": 0.7, "strongMax": 3 },
  "by": "agentic-engineering:first-timer",
  "scorecard": { "steps": 2, "budget": 2, "readers": 1, "reach": 1, "looksToValue": 5, "weakest": "get-link",
                 "findings": { "misled": 1, "outcompeted": 1 } },
  "steps": [{ "id": "get-link", "screen": "Ready", "attention": "<path>", "sheet": "<path>",
              "target": { "rank": 4, "pull": 0.8, "strength": 0.3, "areaShare": 0.01, "cssSize": null },
              "strong": 3, "edgeDensity": 0.07, "flat": false, "looks": 6, "leader": "banner",
              "readers": { "n": 1, "hits": 0, "hitRate": 0, "purposeShare": 1,
                           "answers": [{ "where": "miss", "label": "Copy", "point": [0.2, 0.3], "on": "banner",
                                         "purpose": "...", "purposeMatch": "yes", "sure": "somewhat", "unclear": [] }] },
              "findings": ["misled", "outcompeted"] }],
  "findings": [{ "rank": 1, "tier": 1, "step": "get-link", "kind": "misled", "evidence": "1 of 1 readers would use 'Copy' instead.",
                 "look": "<sheet path>" }],
  "against": "20261126-170200",
  "deltas": { "scorecard": { "looksToValue": [7, 5] }, "steps": { "get-link": { "rank": [6, 4] } },
              "findings": { "resolved": ["add-file:small"], "new": [], "still": ["get-link:misled"] }, "notes": [] },
  "sheet": "<path of journey.<name>.png>", "notes": []
}
```

- `thresholds` holds all nine in force (`first-use.md` has each with its provenance). A step's `readers` is null when no reader answered it; `where` is `hit`, `miss` or `none`. A finding's `step` is null for a `detour`, which belongs to the journey.
- `against` is `--against`, else the newest other run holding a report for this journey, by the report's `made`; null with none, and `deltas` with it. A delta key is `<step>:<kind>`, or `journey:detour`. `deltas.notes` says when the journey's hash, the model, or the thresholds differ between the two runs.
- Nothing gates: `score` exits 0 whenever it scored, findings or not, and 2 on a usage error, a journey with errors, a missing picture, or malformed answers.
