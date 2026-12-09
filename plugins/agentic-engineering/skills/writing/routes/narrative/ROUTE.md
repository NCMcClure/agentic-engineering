---
name: narrative
description: "Plan what a piece says before it is drafted: an audience contract read back to a yes, a structure picked with the person, and beats with stable ids that a draft, a deck, or a film then cites. Use when a pitch, memo, talk, data story, launch page, script, storyboard, or piece of fiction needs its argument or arc worked out, or when a deck or a video needs a plan to cite. Sentences stay with the area: every final line goes through its voice rules."
argument-hint: "[the piece and who it is for, or a plan name]"
---

# narrative: agree what a piece says before anyone writes it

`L` below is `../../../../lib` from the directory this file is in: the plugin's `lib` folder. Write it out as an absolute path wherever a command says `L`.

`P` below is the plan's folder in the repo this run works in, `.agents/narrative/<name>/`. Write it out wherever a command or a path says `P`.

A piece drafted before anyone agreed what it says gets rewritten until it does, argument and sentences at once. This route settles the argument first, as a `plan.json` whose beats a draft, a deck, or a film then cites by id. Read `references/plan-format.md` before writing one. The checker is `node "L/narrative-plan.mjs"`, and every command takes `--help`.

**Three stops, and only the person passes them:** the contract, the storyline pick, the beat plan. Only `accept` writes `accepted`, and it runs only in the turn after the person's own yes: never in a subagent or a headless run, because a seal on a yes nobody gave is worse than none. Each seal covers what its stop agreed: the contract's fields, the pick, the beats and their order (`references/plan-format.md` has the fields). With no person to ask, stop at the first stop you reach: write what it needs as proposed, never run `accept`, draft nothing at length, and return what it would have asked.

## Step 1: Name the plan and pick its size

Name the plan in kebab-case. If `P/plan.json` exists, resume: run `check` and go on from the first record still proposed.

```
node "L/narrative-plan.mjs" check "P"
```

Otherwise save what `node "L/narrative-plan.mjs" skeleton` prints as `P/plan.json` (`--light` for the light path) and set its `kind`, which picks a reference below.

**The light path.** Take it when the piece fits one screen, five slides, or half a minute, its message is already stated, and nothing outside the team rides on it. One message carries the contract in a sentence, the beats (one to six), each with your recommendation, and any fact it asserts as a claim. **Wait for one yes**, run `node "L/narrative-plan.mjs" accept "P" contract plan`, and go straight to step 6. Otherwise the plan is full.

*Done when: `P/plan.json` has a name, a scale, and a kind.*

## Step 2: The contract

Interview by the method of `/agentic-engineering:planning grill`: read first, then one question at a time, each with the answer you would pick. Stop when the contract holds its `audience`, `intent`, `change`, `afterlife`, one-sentence `message`, `context`, and `limits`.

Run `check` and clear every contract error, which `accept` refuses. Then read the contract back as plain lines, no JSON, since the person agrees to words, not to a file. **Wait for a yes.** Then:

```
node "L/narrative-plan.mjs" accept "P" contract
```

*Done when: the person said yes to the lines read back, and the contract is sealed.*

## Step 3: Claims

List every fact the piece will assert under `claims`, each with a source: a `path:line`, an `https://` URL, or `stated: <who>, <when>`. One with no source yet is marked `needs-source`, never left unmarked, because an unmarked guess reads exactly like a checked fact. `references/honesty.md` has what to refuse.

*Done when: every fact is a claim, and every claim has a source or the marker.*

## Step 4: Structure, with the person

Read `references/structures.md`. Strike each structure this piece cannot support, with the reason. From what is left, write one to three `storylines` that differ on a real variable from its list. Two that differ only in wording are one offered twice, so when only one is real, offer it alone and say so. Show each premise and spine, say which you would pick and why, and **wait for the pick**. Then:

```
node "L/narrative-plan.mjs" accept "P" storyline:<id>
```

It marks that one picked and the others dropped, sets the plan's `structure`, and moves a candidate plan to draft. A full plan is not accepted without the pick. A throughline structure takes its `storyform` before any beat.

*Done when: the person picked one storyline, and the plan carries its structure.*

## Step 5: Beats, in words

Expand the picked spine into `beats`: each an `id` that never changes, a `function` from the structure's list, a one-sentence `summary` (what it establishes), a `telling` (how it is put across), and the claims it cites. Run `check` and fix what it finds. Then read the summaries alone, in order: if the argument does not hold on those sentences, no draft rescues it.

Show the person the numbered plan, each beat's function and summary, and **wait for a yes**. Nothing is drafted at length, drawn, or built before it, since work on an unagreed plan goes out with the plan. Then:

```
node "L/narrative-plan.mjs" accept "P" plan
```

A refusal writes nothing and says why.

*Done when: `node "L/narrative-plan.mjs" check "P" --ready` passes.*

## Step 6: Draft, or hand off

- **Prose:** write `P/draft.md` with one beat marker above each section (`<!-- beat: the-ask -->`, or `<!-- frame: sign-off -->` for a section that serves no beat). Write each section from its beat's `telling`, under this area's voice rules.
- **A deck:** `/agentic-engineering:docs present`.
- **A film:** `/agentic-engineering:design video`.
- **A beat that is a mechanism to show:** `/agentic-engineering:docs figure`, with the beat's `summary` as the claim.
- **A script or a board:** `references/storyboards.md`. **Fiction:** `references/fiction.md`.

Then check coverage both ways:

```
node "L/narrative-plan.mjs" cover "P" "P/draft.md"
```

`--cited-only` is for a partial file: unserved beats become a note, and the run ends on the shape sentence.

*Done when: `cover` ends on the coverage sentence, or the piece is with the route that builds it.*

## Step 7: The reader test

This step is for prose: a deck or a film is read cold by its own route. Follow `references/reader-test.md`. Write three to five questions this audience would ask, keep your expected answers to yourself, and write the clean copy:

```
node "L/narrative-plan.mjs" clean "P/draft.md" --out "P/clean.md"
```

Dispatch `agentic-engineering:fresh-reader` with the clean copy's path and the questions, never the plan, the contract, or the answers, because a reader told what to find finds it. Score what comes back against the contract. A missed message is a structure fault: back to the beats and the person. An unclear passage is a sentence fault: the plan stays. Two rounds at most, each a new dispatch: a third tunes the draft to one simulated reader.

On the light path, read `node "L/narrative-plan.mjs" clean "P/draft.md" --skim` yourself, with no subagent.

*Done when: the reader's message matches the contract's, or two rounds have run and what is still missed is listed.*

## Step 8: One report

Send one message: the piece and its path; every claim still marked `needs-source`; what the reader took from it, called a simulation; and the taste questions in one list, each with your recommendation. Say what was checked, never that the story works.

*Done when: the person has the report.*

## Changing a plan that exists

- Edit only the fields that change, and never rewrite the file whole: a rewrite drops what the person accepted.
- A changed accepted record fails `check` with "changed since accepted", and nothing resets it. Show the person the change; after their yes, run `accept` on that record again (a contract takes the plan with it: `accept "P" contract plan`), or set it back to `proposed` and go back through its stop.
- Ids are never renumbered or reused. A cut beat's id moves to `retired`, so a file still citing it fails.
- A deck or a film never edits accepted structure. A change to what the piece says comes back here.

## Rules

- No manufactured tension: an invented crisis is a false claim.
- No claim without a source or the marker.
- No withheld answer for a reader who decides: a held reveal reads to them as hiding something.
- A pass says shape, never that the piece is good.

## References

- `references/plan-format.md`: before writing or changing `plan.json`, a draft's markers, or a medium file
- `references/structures.md`: step 4
- `references/honesty.md`: step 3, and when a stronger piece would be less true
- `references/reader-test.md`: step 7
- `references/pitches-and-memos.md`: `kind` is `pitch`, `memo`, or `update`
- `references/talks.md`: `kind` is `talk`
- `references/data-stories.md`: `kind` is `data-story`
- `references/marketing-copy.md`: `kind` is `copy`
- `references/storyboards.md`: `kind` is `script`, or the piece will be watched or presented
- `references/fiction.md`: `kind` is `fiction`
