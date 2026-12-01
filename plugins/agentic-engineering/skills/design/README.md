# design

Two halves: work judged by eye or ear, which is most of this page, and a web front end held to the design
system you already have, under [A design system](#a-design-system). The first half was perceptual-loop, an
area and before that a plugin of its own; its changelog is kept as it was in
[history/perceptual-loop.md](history/perceptual-loop.md).

An agent can't iterate on what it can't measure. Ask one to "make it look right" and it either stops at the
first plausible picture or asks you after every change, and nothing catches the shot it broke three steps ago.
Code has tests; a picture has a person squinting at it. perceptual-loop gives image, video and audio work the
loop code already has: a reproducible unit (a *shot*), numbers that gate regressions, a sheet the agent opens
with its own vision after every change, a second look from a critic who does not know what was meant, and one
page where you answer the taste questions in a sitting.

A model can look at a picture but cannot measure it, sees a clip one still at a time, and has no ears. So the
plugin measures, and draws what it measured as a picture the model can read: where a render differs from its
reference, which frame of a clip stutters, when in a sound something starts that should not.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/figures/toward-a-reference.dark.gif">
  <img alt="Closing in on a reference picture. A model can look at a picture but cannot measure it, so pl hands it the numbers and a map of where to look next." src="assets/figures/toward-a-reference.gif" width="720">
</picture>

**A still against its reference.** `compare` gives the numbers and a map of where the two differ. The agent
boxes the marked place, `sheet crop` enlarges it from both, and that box gets numbers of its own: here the
whole frame scores 0.98 and hides a fault the box alone scores 0.75.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/figures/motion-between-frames.dark.gif">
  <img alt="Motion, measured between the frames. An agent that only ever sees stills can find a stutter, name the frame and the spot, fix it, and show the motion is even again." src="assets/figures/motion-between-frames.gif" width="720">
</picture>

**Motion.** `sweep` tracks a clip across time and flags the frame whose step stands out, `video burst` lays
out the frames round it, and `flow` draws which way things moved between them, and how far.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/figures/sound-you-can-see.dark.gif">
  <img alt="A sound an agent can see. An agent with no ears can still see what is wrong with a sound, and when, then check its own fix." src="assets/figures/sound-you-can-see.gif" width="720">
</picture>

**Sound.** `audio spectrogram` draws a sound with time across and pitch up, and `audio onsets` times when its
sounds start: a click shows as a tall line, and is named by its time.

## How it works

A project keeps its state in `.agents/perceptual/`: a config naming the reference (another renderer, a design
export, last release), the candidates, and the command that renders a source's shots. Everything else is the
plugin's, through one CLI, `node scripts/pl.mjs <command>`.

| | |
|---|---|
| **A reproducible instant** | Every check is a named shot: the state, the viewpoint, and what each source made of it. |
| **A gate, not a score** | Numbers compare a candidate with *its own* accepted run, inside tolerances measured from run-to-run noise. A gate says an entry moved and which way, never better or worse. |
| **A metric that moved is not a verdict** | The agent opens the sheet, goes to the source, and gives each difference one of six verdicts (`references/doctrine.md`). |
| **The smallest run that answers the question** | The few proving shots per iteration, a group once, everything once. A hook enforces the budget. |
| **Measure the reference, don't fit pictures** | Probes read the rule out of the source system. |
| **The owner's eye, in batches** | Taste questions become cards on one review page, each with reference, before, after and a recommendation. |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/figures/score-beside-its-band.dark.gif">
  <img alt="A gate that compares a picture with itself. The gate asks whether anything moved that you did not mean to move, not how close you are to the reference." src="assets/figures/score-beside-its-band.gif" width="720">
</picture>

**Measure.** `compare` writes, per shot, SSIM and CIEDE2000 on the candidate as rendered; the exposure,
white-balance and contrast fit that brings it to the reference; and colour difference, edge F1 and detail
after that fit, so a brighter picture is reported once as brighter and not four times. Regions from an id
pass, a mask or boxes get the same numbers. `calibrate` turns the spread of repeated runs into tolerances and
finds entries that flip between two values.

**Look.** `iterate` renders a few shots, compares, gates, and draws each shot's sheet: reference, before and
after side by side, then what the run changed, where the edges differ, and the colour difference on one fixed
scale. Triptychs, zoomed crops, contact sheets and heat maps are drawn on demand, in a built-in bitmap font,
at a width a vision model reads without shrinking.

**Over time, and by ear.** A clip (a folder of frames, or a video) gets numbers made for sequences: `sweep`
finds jumps, flicker and judder, `flow` measures which way and how fast pixels move and counts what it cannot
measure as unknown, `video compare` puts the worst frames of two clips side by side. `audio` turns a sound into
loudness (BS.1770-4), silence and clipping, pitch, onsets, lag, spectral distance, and a spectrogram to look at.

**Judge.** `blind` copies a before and after to `A` and `B` and keeps the key apart; the `vision-critic` agent
judges them without knowing which is which or what was meant, and a workflow has a skeptic try to refute each
finding. Your questions go on one self-contained review page, and `review apply` turns your answers into
ruling files later sessions read. `lint` checks a report for verdicts read off a number and claims with no
evidence.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screens/review.dark.png">
  <img alt="The review page with one look question: three stills of the same figure side by side, the measured numbers, the agent's verdict, and the options, with the chosen one marked in orange." src="assets/screens/review.light.png" width="880">
</picture>

The review page `pl.mjs review build` wrote for two questions about this repo's own figures: each picture
sits whole on a neutral face, and the only orange is the answer you gave and the export.

Everything is Node 22, standard library only: the PNG codec, the JPEG encoder, the WAV reader, the metrics,
the optical flow and the DSP are written here. `ffmpeg` is the one external tool, and only for pictures that
are not PNG, video files, and sounds that are not WAV. The numbers match the Python scripts this plugin
shipped until 0.2.0 (within 0.00002 for a frame's metrics and 0.00005 for a region's, edge scores exactly,
sound to the printed digit, onsets within 2 ms), so a baseline accepted then still gates now.

## The guard

One hook on Bash and PowerShell, inert until a project has a perceptual config:

- **Budget:** a command matching `budget.match` that renders more than `budget.free` shots is refused unless
  it states its reason (`PL_RUN="verify: ..."` or `PL_RUN="full: ..."`); allowed large runs are logged.
- **Baseline:** `pl.mjs baseline update` without `--source` and a selection is refused.

It reads the command the way a shell does, so a render inside `bash -c "..."` or `powershell -Command "..."`
is seen, a commit message that quotes one is not, and a render behind the agent-works lock wrapper
(`aw lock run <resource> ... -- <command>`) is judged as the command it runs. It matches command text: a
coordination aid, not a security boundary.

The render command a project configures is started as a program with its arguments and never through a
shell. A string is split into words as a shell would split them; a pipeline or a redirection goes in a script,
or in `config.json` as an array that names the shell (`["bash", "-c", "..."]`).

## First use

Every UI is built for a visitor who arrives blind: no onboarding, no tour, no one to ask. It should hand them
what they came for in the fewest steps, and never be loud, noisy, contradictory or scattered. The builder is
the one person who cannot check that, because they already know where to click.

- **`journey`** agrees the intended path with you, one question at a time, each with a recommended answer:
  who arrives, what they want in their own words, the moment they have it, each step and the thing used, and
  how many steps it should take. It writes `.agents/perceptual/journeys/<name>.json`, draws the strip of
  screens with each target boxed for your yes, and hands a model of it to the picture-this figure route.
- **`first-use`** walks it. On each screen a classical saliency model (Itti, Koch and Niebur, adapted for
  screens, in plain Node) orders what pulls the eye, so the report can say the button you need is look 5 of 8
  and the banner is look 1. A blind reader, the **first-timer** agent, is shown each screen and only what the
  visitor wants, and says what the screen is for and where it would act. Both are scored against the journey:
  ranked findings (unnoticed, outcompeted, misled, misread, noisy, scattered, small, detour), a scorecard,
  and deltas against the last run. Defects are fixed; how loud and what to cut go to your review page.

Nothing gates. Saliency predicts the first seconds of free viewing, not where people look; the reader is a
model that has read the internet, not a naive person. A finding is a prompt to look, and the defensible
number is how a screen moved between two runs. `references/first-use.md` has the formulas, the thresholds
and where each came from.

## A design system

An agent asked for a new screen writes `rounded-xl` and `#ff6600` because nothing in the repo says not to,
and every repo drifts from the system a little differently. So you pick one design system for all your
projects, every repo with a web front end adopts it, and a check fails on anything off-system. Any system
works that describes itself in a `design-system.json` at its root: how to install it, its entry CSS and root
setup, its token files, its rules and component catalog, what is banned (raw colours, class families given as
patterns), and the name of the allow file. A system that ships none is described once, by interview.

- **`system`** (you start it) records which system and which tag in your profile, on your machine and never
  in a repo. A GitHub source is read through your own `gh` login, so a private system works.
- **`adopt`** installs the kit at that tag (asking first), wires the entry CSS in order and the root setup,
  and commits a pin, `.agents/design.json`, with the system's rules copied to `.agents/rules/design.md`
  and the checker to `.agents/scripts/design-check.mjs`. It adds a `design:check` script, and a lane where
  the repo keeps `.agents/manifest.json`. `--upgrade` moves the pin to a new tag.
- **`check`** runs the checker and fixes each finding with the system's own tokens and components. A missing
  component is installed from the system, a new look is a variant in the system, and an exception goes in the
  allow file with a reason, on your yes. An allow entry that matches nothing is reported, so the list cannot
  rot.

The checker is one Node file with no dependencies: a repo runs it in CI with no plugin and no network. It
reads text, not syntax: class strings from `class` and `className`, the arguments of `cn`, `clsx`, `cva` and
their kin, and `@apply`. A class assembled at run time from pieces is missed. In a repo with the pin, the
session is told to read the rules first and run the check before calling front-end work done; in a front end
that is not on your system, it is told to ask you once whether to adopt it. It does not build a design
system, handle a native front end, or judge how a page looks: that is the first half of this page.

## Install

```text
/plugin marketplace add NCMcClure/agentic-engineering
/plugin install agentic-engineering@agentic-engineering
```

Requires Node 22 or newer. `ffmpeg` only for what is listed above (`PL_FFMPEG` and `PL_FFPROBE` name it when
it is not on `PATH`). In a project, ask for the task as usual: `define-success` writes what will prove it,
the `shot-harness` route, which you ask for, wires the project's render command into `.agents/perceptual/config.json`, and
`iterate` is the loop.

Four lines of the doctrine stay in the agent's context where the repo has opted in to the agentic-engineering
plugins (it carries `.agents/perceptual/` or another plugin's marker, or you answered the one-time question a
session asks). They come back after a compaction or a `/clear` and reach working subagents, never the blind
critic. The skills and the CLI work in any repo.

### Coming from 0.2.0

A repo that keeps its state in `.perceptual-loop/` is moved to `.agents/perceptual/` by the first session:
one rename, tracked and untracked files together, nothing inside rewritten. The session is told which config
keys still name the old folder (usually `shotsDir`), and the CLI reads that spelling from the new folder until
they are edited. Each `<command>.py` is now `pl.mjs <command>` (`evidence_lint.py` is `pl.mjs lint`,
`review_page.py` is `pl.mjs review`), and `uv` is no longer needed. A render command that relied on a shell
(`cd app && ...`, a pipe, a `$VARIABLE`) is refused with the fix.

## Routes

What was a skill here is a route of the `design` area of `agentic-engineering`. Ask for one in
words, or type `/agentic-engineering:start-here` and say what you want: the slash menu
holds that one entry, and an area cannot be typed. An agent reaches a route as
`/agentic-engineering:design <route>`.

| Route | Use it when |
|---|---|
| the area, with no route | Starting any work judged by eye or ear; it picks the route |
| `define-success` | Before the work: whether it can be measured, the observables, the proving shots |
| `shot-harness` (you start it) | The project cannot yet render a shot on command, or needs a new shot, pass or reference |
| `iterate` | Every change and check |
| `calibrate` | Numbers wobble between identical runs, a gate fails on something untouched, a baseline is about to be accepted |
| `probe` | A colour, brightness, shape or timing differs and the cause is unknown, or a rule is about to be fitted to pictures |
| `judge` | A difference needs a verdict, a finished change needs a blind second look, or taste questions wait for you |
| `motion` | Anything a still cannot show: an animation, a transition, smoothness, latency, a clip against a clip |
| `audio` | A task produces or changes sound, or sound must stay in sync with a picture |
| `journey` | No file says the path a first-time visitor should take, or that path changed |
| `first-use` | A UI must work for a visitor who arrives knowing nothing: where the journey breaks, and what moved since the last run |
| `system` (you start it) | Declaring, changing, or seeing the design system all your front ends follow |
| `adopt` | A web front end is not yet on your design system, or its pin should move to a new tag |
| `check` | Front-end work in a repo with `.agents/design.json` is about to be called done, or its check fails |

Plus the **vision-critic** agent (`agentic-engineering:vision-critic`: it sees only pictures and neutral questions,
never the builder's intent), the **first-timer** agent (`agentic-engineering:first-timer`: one screen and what the
visitor wants, nothing else) and the **perceptual-critique** workflow (a blind critic per comparison, a skeptic
per finding). Where the host has no workflow tool or no subagents, `references/subagent-fallback.md` gives the
same steps by hand. A session handing look work to other agents appends `references/agent-brief.md` to each
brief.

## The CLI

Every command takes `--help` and `--json`. Exit 0 is done or passed, 1 a gate failed or a check found
something, 2 a usage or environment error.

| Command | What it does |
|---|---|
| `init`, `new-shot`, `new-success` | Scaffold `.agents/perceptual/`, add shots, start a task's success file |
| `groups` | List, show, resolve a selection, propose the smallest smoke group |
| `compare` | The numbers, per shot and candidate, into a run folder |
| `baseline` | `check` and `stale` gate a run, `update` accepts it for named shots only, `tolerances` shows or sets them with a note |
| `calibrate` | Tolerances from repeated runs, and bistable entries |
| `iterate` | Render, compare, gate, before and after, a sheet per shot, where the time went |
| `sheet` | `shot`, `triptych`, `crop`, `contact`, `diff`; PNG, or JPEG with `--jpeg` |
| `blind` | Neutral copies `A`, `B`, `R` for a critic, the key kept apart |
| `review` | `add` a question to your queue, `build` the page, `apply` the exported answers |
| `lint` | A report's verdicts beside a bare metric, claims with no artefact, targets set against the reference |
| `timing` | Where the iteration time went, and whether the render budget is kept |
| `video`, `sweep`, `flow` | Clips: probe, frames, contact sheets, clip against clip; jumps, flicker and judder; optical flow per region |
| `audio` | `probe`, `silence`, `pitch`, `onsets`, `compare`, `spectrogram` |
| `journey` | `check` a journey file, draw its `sheet`, write its picture-this `model` |
| `attention` | What pulls the eye on a screen: the order of looks, a target's pull and rank, edge density, a heat sheet |
| `first-use` | `walk` makes neutral copies and prompts for blind readers; `score` writes the scorecard, findings and deltas |
| `semantic`, `keypoints` | Optional extras, below |

### Two optional extras

Two measurements need trained models, which Node does not have, so they stay Python scripts beside the CLI:
`scripts/semantic.py` (CLIP and LPIPS: how alike two pictures are, or a picture and a description, when no
pixel lines up; needs torch) and `scripts/keypoints.py` (MediaPipe landmarks: a character's joints, and
whether two pictures agree about them). `pl.mjs semantic ...` and `pl.mjs keypoints ...` hand the arguments
over, through `PL_PYTHON` when set, else `uv run --no-project` (uv installs what the script lists, which for
`semantic` is around a gigabyte with its models), else `python3` as it is. Without Python, the command exits
2 and says so; nothing else in the plugin needs either file. Both are models with blind spots (counting, text,
occlusion, left and right): their help says so.

## What it does not do

- It does not decide taste. It prepares the comparison and asks once.
- Its numbers are regression signals. None of them says which of two pictures is right.
- It does not run a person through your UI. First use is a model of attention and a model reading a screen:
  both flag, neither replaces watching someone use it.
- It does not coordinate agents. Locks on a renderer only one session may use, the machine's load before a
  timing, and owed work are yours to arrange, or agent-works' if that plugin is installed.
- No JPEG decoder (a JPEG goes in through ffmpeg), no true-peak meter (`audio probe` reports the sample
  peak), and nobody listens: whether a sound is good stays yours, queued with its spectrogram.
