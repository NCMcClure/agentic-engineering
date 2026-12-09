# Talks

Read this when the plan's `kind` is `talk`: a conference talk, an internal
presentation, a keynote, a recorded walkthrough with a speaker. A talk is
heard once, at the speaker's pace, with no going back a page, so the plan
carries less and repeats its one idea more than a memo would. Final lines go
through the area's voice rules; this file is about the shape.

`L` below is the plugin's `lib` folder and `P` the plan's folder, as the
route declares them.

## Map it onto the plan

- `kind`: `talk`; `contract.context`: `presented-live` (or `watched` for a
  recording).
- `contract.limits`: `minutes` is the slot, and `slides` when the organizer
  sets one. Keep a buffer of a tenth of the slot for a late start and
  questions.
- `contract.message`: the one sentence a listener should leave with, after
  Tristan de Montebello. If two people from the room would
  repeat different sentences, the talk has no message yet. Write it before
  any beat, since every beat is judged by whether it moves the room there.

## Slot length to beat count

A beat in a talk needs two to four minutes to land. So a 10-minute slot
holds about four beats, 20 minutes six to eight, 45 minutes ten to fourteen.
More than that and the speaker rushes or cuts live. Give long beats a
`share` (a fraction of the runtime) so the timing is planned, not discovered
on stage.

## What the room sees and what the speaker says

Split them. A beat's `summary` is the point; its `telling` is what the
speaker says. The room sees one thing per beat: a picture, a number, a
single line. A slide that holds the spoken paragraph competes with the
speaker. When the talk will
have a storyboard or a deck, its frames carry `sees` and `says` apart
(`storyboards.md`).

## The moment the talk turns on

Pick one moment where the listener's view changes, and build toward it.
Matthew Dicks frames a story around the instant something changes; a talk
works the same way. In `two-throughline` it is where the topic's `reveal`
meets the audience's `new-model`; in `explainer` it is the `aha`. One per
talk: two turning points split the room's memory between them.

## Which structure

`two-throughline` usually fits, because a talk carries two lines at once:
the topic's argument (`setup`, `explore`, `reveal`, `proof`) and the room's
change of mind (`status-quo`, `provocation`, `new-model`, `agency`). Writing
both keeps the talk from becoming a lecture with no reason to care, or a
call to action with nothing behind it. Its `storyform` needs `outcome` and
`resolve`; add `voice` when the speaker tells it as their own story.

Take `explainer` when the room came to learn how something works and holds a
wrong idea of it: the `misconception` comes before the first `build`, and
the `aha` is the turn. Take `answer-first` for a briefing to people who
decide, a slot under ten minutes, or a review where the room wants the
verdict before the reasoning.

## Gates

- **Shape:** `node "L/narrative-plan.mjs" check "P"`.
- **Say-it-back:** write the beat summaries to `P/summaries.txt`, numbered,
  in order and alone: no contract, no functions, no ids, since the reader
  never sees the plan. Dispatch `agentic-engineering:fresh-reader` with that
  file's path and nothing else, and compare the `message` it returns with
  `contract.message`. A different sentence back is a structure fault: fix
  the beats, not the wording.
- **Timed runs:** two timed runs in a row, both inside the slot minus the
  buffer. Only the speaker can do this, so ask for the two times and report
  the gate as not run until you have them. The `telling` word count at about
  130 words a minute is a first estimate, not a pass.
- Ask: is there exactly one turning moment? Does each slide show one thing?
