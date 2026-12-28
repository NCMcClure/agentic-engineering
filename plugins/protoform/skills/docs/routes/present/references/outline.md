# The slide plan, in words

A deck fails in its outline before it fails in its design, and fixing it in
words costs a sentence. This is what to write at step 2, before anything is
drawn.

## Titles that state the point

A title is the one line everyone reads, and the only line some will. So it
says what the slide establishes, as a sentence someone could disagree with.

| A label | The point |
|---|---|
| Results | Checkout errors fell by half after the retry change |
| Architecture | Every write goes through one queue, so order is never in doubt |
| Next steps | We need two engineers until March to finish the migration |

To test a title, ask "so what?" of it. If the answer is another sentence,
that sentence is the title. If someone reading only the title would learn
the slide's point, it is done.

The checker holds the countable part: a content title has at least 4 words
and at most 90 characters, is no bare label (`title-label` names the ones it
knows, such as "Agenda", "Results" and "Thank you"), and is used once. It
cannot tell a sentence that states a point from one that does not. You can.

A `title` and a `section` slide are frames, and theirs may be short.

## The ghost deck

Read the titles alone, in order, as one paragraph. They should make the
argument with nothing under them. Where the next title does not follow from
the last, a slide is missing or two are in the wrong order. Where two titles
say the same thing, one slide is spare.

`P deck show <name> --titles` writes exactly that to `titles.txt`: numbered
titles, appendix left out. The route hands the file to a reader who has seen
nothing else and compares the message that reader states with the contract's.
Read it yourself first. You know what the deck means, so you will read the
argument into titles that do not carry it; the reader will not, which is the
reason for the dispatch.

## One idea a slide

A slide that makes two points gets half the room's attention for each, and
its title has to pick one or hedge. Split it. The checker notes a slide that
serves more than two beats (`beats-many`), since that is usually two slides.

The other direction is fine: one beat may take several slides when it is a
build, each slide adding one thing.

## Seen and said

Every content slide carries two notes, and they do different jobs.

| Note | What it is | Wrong when |
|---|---|---|
| `seen` | What is on the slide, described so a designer could draw it without asking: the one chart and what it compares, the three words, the figure and the moment it holds | It restates the title, or lists everything the speaker knows |
| `said` | What the speaker says while it is up, in the words they would use | It reads the slide aloud |

If `seen` and `said` are the same sentences, the slide is a script on a wall
and the speaker is redundant. Move the sentences to `said` and leave on the
slide only what the eye takes in faster than the ear: a number, a shape, a
comparison, a picture.

On a pre-read there is no speaker. `said` may stay empty, and what would
have been said goes on the slide as prose the reader can follow alone.

## Which treatment suits which beat

A beat's function says what the slide has to do, and that narrows how it
should look. `P deck new` picks the first treatment in each row as a stub;
change it when another fits this beat better. A treatment outside the row is
a note (`treatment-fit`), not an error: say why it is right, or change it.

| Function | Treatments that suit it | The slide has to |
|---|---|---|
| `answer` | `statement`, `number`, `chart`, `figure`, `quote` | land the conclusion at once |
| `context` | `points`, `statement`, `figure`, `table` | give only what the answer needs |
| `support` | `points`, `number`, `chart`, `table`, `figure`, `compare`, `steps` | give one reason |
| `evidence` | `number`, `chart`, `table`, `quote`, `figure`, `clip` | show the proof, with its source |
| `risk` | `points`, `compare`, `statement`, `table` | name what could go wrong, and the answer to it |
| `ask` | `close`, `statement`, `points` | say what is wanted, from whom, by when |
| `what-is` | `number`, `chart`, `quote`, `statement`, `figure`, `clip`, `table` | show today as it is, grounded in a fact |
| `what-could-be` | `statement`, `figure`, `clip`, `compare`, `quote` | show the same thing changed |
| `call` | `close`, `statement` | ask for the one action |
| `reward` | `statement`, `figure`, `close`, `quote` | show what acting earns |
| `hook` | `statement`, `number`, `quote`, `clip`, `figure` | raise the question the talk answers |
| `misconception` | `statement`, `compare`, `quote` | state the wrong model fairly |
| `build` | `steps`, `figure`, `points`, `chart`, `code`, `clip` | add one piece to the model |
| `aha` | `statement`, `figure`, `clip`, `number` | show the pieces click into place |
| `apply` | `steps`, `code`, `points`, `figure`, `compare` | use the model on a real case |
| `recap` | `points`, `close`, `statement` | say it once more, shorter |
| `setup` | `statement`, `points`, `figure` | frame the topic |
| `explore` | `points`, `figure`, `chart`, `table`, `steps`, `code` | walk the ground |
| `reveal` | `statement`, `figure`, `number`, `clip` | show what the walk found |
| `proof` | `number`, `chart`, `table`, `quote`, `figure`, `clip`, `code` | back the finding with a claim |
| `status-quo` | `statement`, `number`, `quote`, `chart` | show where the audience stands now |
| `provocation` | `statement`, `quote`, `compare`, `number` | unsettle that position |
| `new-model` | `figure`, `compare`, `steps`, `statement` | offer the other way to see it |
| `agency` | `close`, `steps`, `statement`, `points` | hand the audience their next move |
| `signpost` | `statement`, `quote`, `figure`, `clip`, `points` | mark where a throughline has got to |

A `table` or `chart` is for comparing values the audience will read, a
`number` for the one value they should remember. A mechanism is a `figure`,
which moves. A list is `points` only when the items are parallel; steps in an
order are `steps`.

## What should move

Ask this of every slide while the plan is still words, because a figure
nobody planned is never built: the stub's treatment stands, and a mechanism
ends up as a numbered list.

A slide earns a figure of its own when its beat is one of five things, and
seeing it move would do what a sentence cannot:

- a **mechanism**: how a thing works, part acting on part;
- a **process**: what a piece of work passes through, in order;
- a **change over time**: a level that rises, a queue that drains;
- a **flow** between parts: what travels, and where it goes;
- a **structure** the audience must hold in their head for the slides after.

It does not earn one when the beat is a fact, a number, an ask, or a list of
parallel points. Those are read faster than they are watched, and a figure
there is decoration with a build time.

The test belongs to the route that will build it, `/agentic-engineering:docs
figure`. Answer the four questions that open its
`../../figure/references/lenses.md` (from this file's folder) for the beat.
If "what happens?" has a verb and "why can the reader not already see it?"
has an answer, the slide is a figure. If neither comes, it is not.

Plan the figure in words here, so the person's yes covers it:

| Field | What to write | Why |
|---|---|---|
| its `treatment` | `figure` | the plan names which slides move before anything is built |
| its `notes.seen` | what the figure shows, and what moves in it | it is the figure route's brief |
| its `steps` | one fewer than the figure's beats: it arrives on its first beat and each reveal holds the next | the speaker drives it, and `figure-steps` notes a count that does not match |
| its `tier` | `showcase`, so at most three in a deck, spent on the beats the next section names | a bespoke figure is the most designed slide a deck has |
| the model's `claim` | the slide's title, or its beat's `summary` | the figure and the slide then argue one point |

A fourth mechanism is a `steps` slide, or a figure already in the repo held
at one beat, which is `enhanced`.

A figure for a live talk differs from one for a README in three ways. Say
each in `seen`, because the figure route plans for them from its model on:

- **The speaker drives it.** Each beat is held until the next reveal, so
  each has to stand as a frame. A loop running under a speaker pulls the
  room's eyes off what is being said.
- **Its labels are read from the back of a room.** They clear the deck's
  type floor (`look.md`) at the size the layout gives the figure, which
  means fewer and larger labels than a page takes.
- **Captions and controls are off.** The slide's title and the speaker carry
  the words, and a caption under them says it a third time.

A pre-read has nobody talking, so it wants the opposite: the loop, and the
figure's captions. Leave `beats` off and the figure plays while its slide is
open. A `figure` block draws no captions, so put what each beat says on the
slide as prose, or make the slide a bespoke one that passes `captions` to
`Embed`. In a PDF or a .pptx nothing moves: there the page shows one still.

`P deck check` notes a deck of five content slides or more that serves a
`what-could-be`, `build`, `aha`, `explore`, `reveal` or `new-model` beat
and holds no figure and no clip (`figure-none`). It is a question, never a
quota: a deck with no mechanism in it needs no figure.

## Tiers

Design effort is not spread evenly, because attention is not. A tier says how
much a slide gets.

- `standard`: a kit layout drawn from the blocks. Most slides.
- `enhanced`: the same layout with one deliberate touch: a figure held at a
  beat, a number given the whole slide, a reveal in steps.
- `showcase`: a slide designed on its own, as a bespoke component. Three at
  most, and the checker fails a fourth.

Two beats earn a showcase: the turn (the `aha`, the `reveal`, the
`what-could-be`, the answer itself in an answer-first deck) and the primary
evidence, the one proof the argument rests on. A showcase spent on a title
slide or an agenda is decoration. The checker notes a mix far from about 60
percent standard, 30 enhanced and 10 showcase (`tier-mix`), from five content
slides up; a deck that is all showcase has no emphasis left.

## Live against pre-read

The same argument is two different decks, which is why `delivery` is settled
at the first stop.

| | Live | Pre-read |
|---|---|---|
| Who carries the argument | the speaker; the slide supports | the slide; nobody is there to explain |
| Points in one list | at most 4 | at most 6 |
| Words in one point | at most 12 | at most 28 |
| Words on the slide, title included | at most 40 | at most 150 |
| `said` | required on every content slide | optional |

The checker holds each limit at the final stage (`words-points`,
`words-point`, `words-total`, `said-missing`). A live slide past 40 words is
being read by the audience while the speaker talks over it, and they hear
neither.

## Time

A talk that runs over loses its close, which is the part that asks for
something. So plan under the slot.

- **Ninety percent.** A live deck's seconds sum to at most 90 percent of
  `minutes` (`time-over`). The rest is the late start and the question in
  the middle.
- **About 150 spoken words a minute.** `said` longer than its slide's seconds
  at that rate is a note (`said-long`): cut the words, or give the slide the
  time.
- **Cuttable marks.** Mark the slides the argument survives without as
  `cuttable`, and decide that now, not at the lectern. The presenter window
  shows what can be cut when time runs short.
- **The appendix.** Backup for questions sits after the close with
  `appendix: true`: outside the clock, outside the ghost deck, there when
  asked for.

No transition is chosen by how two beats relate in this release. A section
boundary is a `section` slide, and motion lives in figures and clips.
