# The reader test

A writer cannot read their own piece cold: they know what each line meant,
so they read the meaning in whether or not the words carry it. And one read
of a finished draft cannot say what failed, since structure, order and
sentences arrive as one impression. So test a reduced artifact at each stage,
and give the last read to a reader who has seen nothing but the text.

`L` below is the plugin's `lib` folder and `P` the plan's folder, as the
route declares them.

## One reduced artifact per stage

| Stage | Artifact | The question |
|---|---|---|
| Beats | the beat summaries, read alone in order | does the argument hold on these sentences alone? |
| Skim | `node "L/narrative-plan.mjs" clean "P/draft.md" --skim` | do the headings and first sentences carry the message and the ask? |
| Draft | `node "L/narrative-plan.mjs" clean "P/draft.md" --out "P/clean.md"` | does a cold reader take from it what the contract says? |

Read the first two yourself, against the contract. A gap at the beats is
fixed in the plan; a gap only in the skim is fixed by moving the point to the
front of its paragraph.

## Dispatch the fresh reader

Write three to five questions this audience would ask, and the answer you
expect to each, and keep the answers to yourself. Dispatch the
`agentic-engineering:fresh-reader` agent with the clean copy's path and the
questions, nothing else: never the plan, the contract, the expected answers,
or what the piece is for. A reader told what to find finds it. Its
definition is the plugin's `agents/fresh-reader.md`: it reads the one file
and answers as JSON (`message`, `next`, `for`, `answers`, `lost`, `doubted`,
`skipped`, `unclear`), with no scores and no advice.

## Score it against the contract

| Check | Compare | A hit |
|---|---|---|
| Message | its `message` with `contract.message` | the same claim, unprompted, in its own words |
| Reader | its `for` with `contract.audience` | the right person, or close enough that the register fits |
| Next step | its `next` with `contract.change` and the ask | it would do or decide what the piece asks |
| Questions | its `answers` with yours | the text answered each; a `null` is a miss |

## What a miss means

- **A missed message is a structure fault.** The beats do not carry it, or
  the answer is buried. Go back to the beats, change the plan (the changed
  beats return to proposed), and stop for the person's yes. A louder sentence
  does not fix it.
- **A wrong next step or an unanswered question** is a structure fault when
  no beat covers it, and a sentence fault when a beat does and the prose
  buries it.
- **A wrong reader** usually means the examples or the register point at
  someone else: a sentence fault, unless the contract named the wrong
  audience, which goes back to the person.
- **Lost, unclear or skipped passages** are sentence faults: rewrite them
  under the area's voice rules and leave the plan alone.
- **A doubted claim** sends you to its source: add one, or mark it in the text.

## Two rounds at most

Fix, then test once more with a new dispatch, never the same agent, which
remembers the first draft. After the second round, report what is still
missed to the person instead of looping: a third round tunes the draft to one
simulated reader.

## A simulation, not a reader

The fresh reader is a model reading text, not the audience. Call it a
simulated read in every report, never "readers found". It shows what is
missing from the page; it cannot say how a real director, customer or room
will take it. Where the stakes are real, suggest that someone from the
audience reads it before it ships.
