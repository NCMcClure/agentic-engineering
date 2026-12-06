# Fiction

This file takes a story as far as its structure and its scenes. This route
keeps no story bible, no per-chapter state, and no continuity check; say so
when a person asks for one rather than improvising it.

## One problem, four points of view

Plan a story as one problem looked at from four places at once. Each is a
throughline, and each gets its own beats:

- `overall`: the problem everyone in the story shares, seen from outside, the
  way a reader watching the whole board would see it.
- `main`: the character whose shoes the reader stands in. The reader feels the
  problem from here, as their own.
- `influence`: the character who keeps pushing the main character toward
  another way of dealing with it.
- `relationship`: what happens between those two, the bond that the pushing
  strains or grows.

Develop all four, since a story that drops one argues with a side missing and
readers feel the gap. Pick the main character by point of view alone: it need
not be the one who drives the plot.

The idea of these four points of view comes from Dramatica, the theory of
story by Melanie Anne Phillips and Chris Huntley; this route borrows the idea
and keeps its own format.

## The choices in `storyform`

Record the story's decisions in the plan's `storyform` before the beats, since
every signpost leans on them. Each is free text: the choice, then what it means
in this story.

| Field | The question to answer | Write |
|---|---|---|
| `throughlines` | whose problem is each of the four, in a sentence? | `id`, `summary`, and `who` where a person carries it |
| `resolve` | does the main character change, or hold to what they began with? | `change` or `hold` |
| `outcome` | is the goal everyone was chasing reached? | `reached` or `missed` |
| `judgment` | at the end, is the main character at peace? | `at peace` or `not at peace` |
| `driver` | optional: do the big turns start with a deed or a choice? | `action` or `decision` |
| `limit` | optional: does the story end because time runs out, or because the options do? | `time` or `options` |

Outcome and judgment are separate on purpose, and together they give four
endings:

- Reached and at peace: the win the reader hoped for.
- Missed and not at peace: a loss on both counts.
- Reached and not at peace: the goal won, at a price the main character pays.
- Missed and at peace: the goal lost, and the main character settled anyway.
  It does not call the loss good; it says the person came through it.

## Sixteen signposts

At full scale the checker wants four signposts on each throughline, sixteen
beats in all, each written as `"function": "signpost"` with its `throughline`
and a `signpost` from 1 to 4. A signpost is a stage the throughline passes
through. Name each throughline's four stages, then order them so each makes
the next possible: the number is the stage's place in its throughline, and the
beat's place in the list is when the reader meets it. Weave the four lines so
each quarter of the story moves every throughline one stage. The skeleton starts
that way (`L` is the plugin's `lib` folder and `P` the plan's folder
throughout):

```bash
node "L/narrative-plan.mjs" skeleton --structure four-throughline
```

The light form, `--light`, is one beat per throughline with the main one
given its first and last signpost: five beats, for a short story or a first pass.

## Scenes

Scenes go in `scenes.json`, beside `plan.json`. It is a medium file:
`"schema": 1`, `"plan"`, and a `scenes` list, each scene with a unique `id`
and the `beats` it serves. A scene's own fields:

- `pov`: whose eyes the scene is told through.
- `where`: the place, concrete enough to picture.
- `goal`: what the point-of-view character wants by the end of the scene.
- `turn`: how it comes out, decided before any prose: yes, no, yes but, or no
  and, then what changed. A scene written toward a known outcome holds its
  line; one left open drifts.
- `summary`: what happens, in one or two sentences.

A light plan's scenes, one scene serving two beats:

```json
{
  "schema": 1,
  "plan": "the-lighthouse",
  "scenes": [
    { "id": "sc1", "beats": ["overall-1", "main-1"], "pov": "Mara", "where": "the harbour, then the lamp room", "goal": "light the lamp before the boats come in", "turn": "yes, but: she lights it, and finds the vote notice in her pocket", "summary": "Mara reads the notice, says nothing, and climbs." },
    { "id": "sc2", "beats": ["influence-1"], "pov": "Mara", "where": "the jetty", "goal": "send Tom back on the same boat", "turn": "no, and: the boat leaves without him and the storm shuts the crossing", "summary": "Tom lands with his crate and will not leave." },
    { "id": "sc3", "beats": ["relationship-1"], "pov": "Mara", "where": "the keeper's cottage", "goal": "keep Tom out of the lamp room", "turn": "no: he has a key from the council", "summary": "Over a smoking stove each tells the other what a waste looks like." },
    { "id": "sc4", "beats": ["main-4"], "pov": "Mara", "where": "the lamp room, power cut", "goal": "show one last light", "turn": "yes: the lamp burns by hand until dawn", "summary": "With the wires gone she lights the wick herself." }
  ]
}
```

```bash
node "L/narrative-plan.mjs" cover "P" "P/scenes.json"
```

## Drafting a scene

Draft each scene from its beat's `telling`, under the writing area's voice
rules, which this file does not restate. Write the turn the scene was given;
if the prose wants another, change `scenes.json` first, because a scene that
quietly turns another way breaks the signpost it serves.

## What the checker can tell

It checks that all four throughlines are there with the signposts the scale
asks for. It does not check their order inside a throughline, whether the
choices in `storyform` fit together, or whether the story is any good, and
nothing in this route can. A pass says the shape is there. The rest is the
author's.

## Terms

| Term | Common misreading | What it means here |
|---|---|---|
| main character | the hero | whoever the reader experiences the story through, heroic or not |
| influence character | the villain | the one who presses the main character toward another way; can be a friend |
| overall throughline | the plot | the shared problem seen from outside; plot runs through all four |
| relationship throughline | a love story | the bond between main and influence, of any kind |
| outcome against judgment | one happy-or-sad switch | two separate answers: was the goal reached, and is the main character at peace |
| resolve | whether the character grows | whether they change their approach or hold it; holding can be the right answer |
| signpost | any plot point | one of the four stages a throughline passes through, in the author's order |
| scene | a chapter | one unit of action with a point of view, a goal and a turn |
| storyform | a summary of the story | the plan's record of its four throughlines and the choices above |

## When two throughlines serve better

The lighter `two-throughline` structure runs a topic line (`setup`,
`explore`, `reveal`, `proof`) against an audience line (`status-quo`,
`provocation`, `new-model`, `agency`). Prefer it for a fable, a parable, or a
very short piece whose job is to bring the reader round to one idea, where
there is no second character pressing the first and the reader is the one who
changes. Use the four throughlines when two people's ways of seeing collide
and the story is about which one holds.
