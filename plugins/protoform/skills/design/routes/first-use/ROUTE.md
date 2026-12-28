---
name: first-use
description: "Use to measure whether a visitor who arrives knowing nothing finds the way through a UI, and where the journey breaks. Measures what pulls the eye on each screen, has blind readers say what each screen is for and where they would act, scores both against the journey, and reports ranked findings with deltas. Nothing fails automatically."
argument-hint: "<journey> [--against <run>]"
---

# first-use

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command or an argument says `W`.

The people who built a UI cannot see it as a first visit does: they know where to click. This route gets two readings that do not know. A saliency model says what each screen's pixels pull the eye to, and blind readers say what they think each screen is for and where they would act. Both are scored against the journey the person agreed. Nothing gates: the command exits 0 whenever it scored, and what it reports is a ranked list of places to look, plus what moved since the last run.

`P` below is `node "W/scripts/pl.mjs"`. What each number and finding means, and what it cannot claim, is `W/references/first-use.md`; the files are in `W/references/contract.md`.

## Step 1: The journey and its pictures

```
P journey check <name>
```

No journey means `/agentic-engineering:design journey` first. An error is fixed in the journey file. A picture not rendered yet is rendered before anything else (the project's render command, which `/agentic-engineering:design iterate` runs): `walk` and `score` refuse a step without its picture.

*Done when: the check exits 0 and names no missing picture.*

## Step 2: The cold walk

```
P first-use walk <name> --json
```

It copies each step's picture to `screen.png` in a folder of its own under the OS temp directory and prints, per step, the picture's path and the whole prompt: the picture, the journey's `goal`, and the step's `knows`. Which picture is which step goes to `.agents/perceptual/runs/first-use/<name>.walk.json`, apart from the pictures.

Dispatch one `agentic-engineering:first-timer` per step, all in one message, each given exactly its printed prompt and nothing else: no intent, no step name, no screen name, no `model` override, and never the key file or the journey file. One reader per step by default. Three per step when a finding will drive a redesign, decided before you dispatch, and never re-run until they agree.

Write the answers file (its shape: `P first-use score --help`). Keep each reader's JSON as it came back and add `purposeMatch`: `yes` only when the reader's `purpose` sentence names the same job as the step's `purpose` in its own words, `partly` when it names part of it, `no` otherwise. The reader's sentence stays in the file, so the person can check your call. Set `"by": "agentic-engineering:first-timer"`.

With no subagents, the builder is the only reader left, and the builder cannot be blind. The walk is owed, not faked: score without `--answers`, report the findings as from pixels only, and owe the walk. A person who has never seen the product may answer the same prompts instead (`"by": "person"`).

*Done when: the answers file holds every reader's answer with a `purposeMatch`, or the walk is recorded as owed.*

## Step 3: Score

```
P first-use score <name> --answers <file>
```

It writes `.agents/perceptual/runs/<run>/first-use.<name>.json` (the run is named by the clock unless `--run` names it), each step's attention numbers and sheet, and the journey's strip, and prints the scorecard, the findings worst first, and each step's line. Open the run's `journey.<name>.png` and each flagged step's `<step>/attention.<source>.png` with the Read tool before you believe a number.

Say what the scorecard means in one line each:

- **looks to value**: the looks the eye takes to reach every target in turn, a target never reached counting one more than the looks taken. It cannot be lower than the number of steps.
- **reach**: how many steps, from the first and without a break, most readers found the target on. Unknown without readers.
- **weakest**: the step with the most reader findings, else the most findings of any kind.

*Done when: you have opened the strip and every flagged step's sheet, and can say in a sentence what each shows.*

## Step 4: Sort the findings

Take the findings in rank order and put each in one of three places:

- **Mine to fix**: a defect. Readers were misled and the pixels agree; a target under the size minimum; two controls that claim the same job.
- **The owner's to judge**: taste. How loud, what to remove, which step to cut. Queue it with a recommendation, the attention sheet as its picture:

  ```
  P review add --id <name>-<step>-<kind> --title "<step>: <kind>" --question "<one question the owner answers by looking>" \
    --context "<what the finding says and why, in two sentences>" --image "attention=<sheet path>" \
    --option "keep=Keep it as it is" --option "change=<the change>" --recommend <option>
  ```

  The page is built by `/agentic-engineering:design judge`.
- **Not a finding**, with the reason the measure is wrong here: saliency cannot read meaning; the visitor already knows the convention (a search box at the top, a cart icon).

Use the doctrine's verdict words (`W/references/doctrine.md` rule 2) only where you give a verdict. A metric that moved is not a verdict.

*Done when: every finding sits in one of the three places, each with its reason.*

## Step 5: Fix and measure again

Fix what is yours, render, walk again, then score again. New pixels earn new readers: never reuse old answers on a changed screen. The score compares itself with the newest other run of this journey, by when its report was made, or with `--against <run>`. Say which findings resolved, which are new, and which remain. A delta across a changed journey, model, or threshold set carries a note saying so: read it before the numbers.

*Done when: the second run's deltas are read, and each finding you fixed is resolved or explained.*

## Step 6: Report

The scorecard, the findings with their sheet paths, what was not run (readers, the number per step, viewport sizes, a screen without a viewport, so no size check), and what is queued for the owner. Lint it before sending: `P lint <report>`.
