# Storyboards

A storyboard is the piece told as frames, in words, before anything is drawn
or shot. Write one for a piece that will be watched or presented, since a frame
costs a line to change here and an afternoon on screen.

## The file

The board is `storyboard.json`, beside `plan.json` in the plan's folder. It
follows the contract every medium file owes the checker:

- `"schema": 1` and `"plan"`, the plan's name.
- `frames`, the one list of units, in showing order. Each frame has a unique
  `id` and `beats`, the beat ids it serves. A frame that serves no beat
  carries `frame` instead, a word such as `title` or `end-card`, so the
  checker knows it is meant to stand alone.
- `seconds` on a frame, optional. The checker adds them up against the
  contract's `seconds` or `minutes`.
- `omits`, optional: `{ "beat", "why" }` for a beat left out on purpose. One
  left out with no reason fails, since a choice and a slip look the same.

The fields that are the board's own:

- `sees`: what is on screen. Name the thing, not a style.
- `says`: what is spoken or narrated over it.
- `reads`: the words shown on screen. Keep them few; a viewer cannot read and
  listen at once.
- `tier`: optional, `standard`, `enhanced` or `showcase` (below).

A film about bread, from a light explainer plan:

```json
{
  "schema": 1,
  "plan": "why-dough-rises",
  "frames": [
    { "id": "f1", "beats": ["flat-loaf"], "sees": "Two loaves side by side, one tall, one flat.", "says": "Same recipe. Same oven.", "seconds": 3 },
    { "id": "f2", "beats": ["air-myth"], "sees": "Hands kneading hard, flour flying.", "says": "Kneading does not put the air in.", "seconds": 4 },
    { "id": "f3", "beats": ["yeast-breathes"], "sees": "A cut-away bubble swelling as yeast cells feed.", "says": "Yeast eats sugar and breathes out gas.", "reads": "sugar in, gas out", "seconds": 7, "tier": "enhanced" },
    { "id": "f4", "beats": ["yeast-breathes"], "sees": "Gluten strands stretching round the bubble like a balloon.", "says": "Gluten stretches round every breath.", "seconds": 5 },
    { "id": "f5", "beats": ["trapped-breath"], "sees": "The flat loaf's dough rising in a warm spot, held still at its peak.", "says": "The rise is trapped breath.", "seconds": 7, "tier": "showcase" },
    { "id": "f6", "frame": "end-card", "reads": "Keep it warm. Let it stretch.", "seconds": 3 }
  ]
}
```

Check it after every change. `L` below is the plugin's `lib` folder and `P`
the plan's folder:

```bash
node "L/narrative-plan.mjs" cover "P" "P/storyboard.json"
```

```text
note: 4 cited beats are still proposed: flat-loaf, air-myth, yeast-breathes, trapped-breath
Narrative plan shape and beat coverage checks passed.
```

The note is not a fault: the beats wait for the person's yes on the plan.

## Who takes it over

`/agentic-engineering:docs present`
turns its frames into slides in `deck.json`, and
`/agentic-engineering:design video` turns them into shots in `shots.json`, then
clips in `cut.json`. From then on the medium's file wins and the board is
history: never edit both, because two files that disagree leave nobody sure
which is the piece. A change to what a frame is for goes back to the plan.

## What carries each function

Pick a treatment from what the beat does, not from what looks good. These are
starting points, not rules.

| Functions | Usually carried by |
|---|---|
| `answer`, `aha`, `reveal`, `new-model` | the turn: one statement or image given the most room, held still long enough to land |
| `evidence`, `proof`, `what-is` | a number large on screen, a chart, or the real thing shown; its source in `reads` |
| `build`, `explore`, `support` | the mechanism: a figure, or a shot of the thing working, one step per frame |
| `hook`, `setup`, `status-quo`, `context` | a picture the audience already knows, so they place themselves at once |
| `misconception`, `provocation`, `risk` | the old belief or the cost shown failing, not described |
| `what-could-be`, `reward` | the picture from `what-is` again, changed, so the difference is the point |
| `apply`, `agency` | the audience's own case: their screen, their data, their hands |
| `call`, `ask` | one line, the same in `says` and `reads`, held long enough to read twice |
| `recap` | the earlier pictures again, quickly, in their order |

A board for fiction follows its scenes instead; `fiction.md` has them.

## Effort tiers

Spend effort where the argument turns. Make most frames `standard`, built
from parts that exist. Make a few `enhanced`, where a mechanism needs drawing
or a move needs timing. Allow at most three
`showcase` frames, and give them to the turn and to the primary evidence,
since those are the moments a viewer remembers and repeats. A board with
showcase everywhere has none.

## Runtime shares

For a short film, start from these shares of the running time, then adjust:

| Part | Share | What it does |
|---|---|---|
| Hook | 0.10 | the need, or the result already working |
| Tension | 0.10 | the old way failing |
| Reveal | 0.10 | the idea named |
| Proof | 0.35 | the real thing done, step by step |
| Payoff | 0.20 | the result arrives, the biggest moment, once |
| Claim | 0.05 | the one line to remember |
| End card | 0.10 | the name and what to do next, held |

Record each share on the beat that carries the part, as `beats[].share` in
`plan.json` (above 0, at most 1). A share is a target, not structure, so it
changes freely after acceptance. The end card has no beat, so its time is its
`seconds` and the shares add to what is left: 0.9 in the bread film.

## Two tests before handing over

Cover `says` and `reads` and read only the `sees` lines, in order. If they
still tell the piece, the pictures work; if not, the narration is carrying a
film that shows nothing, so fix the pictures. For a
talk, run the opposite test: read only `says`. A talk the room can follow with
its eyes shut survives a projector that fails.
