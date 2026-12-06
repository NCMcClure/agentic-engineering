# Checking a deck

Whoever built a slide knows what it means, so they see the meaning whether
or not the slide shows it. They also tend to see their own layout as fine.
Looking harder does not fix either. What fixes them is measuring what can be
measured, and handing the rest to readers who were told nothing. `P` and `R`
below are the route's commands, `G` its design area directory, and `<name>`
the deck.

## Measured first

Run these before any reader sees a slide. A reader's attention spent on
clipped text is attention not spent on the argument.

| Command | It measures |
|---|---|
| `P deck check <name>` | the plan: coverage both ways, titles, words per slide, the clock, claims, media |
| `P deck shots <name>` | each web slide as drawn: text past the stage's edge (`outside`), `clipped` text, `overlaps` between regions, text under 16 stage pixels (`small`), and anything the page logged as an error |
| `P deck pptx <name>` | the file read back: slide count and order, native tables and charts, notes, placeholder text, and an overflow estimate |
| `P deck render <name>` | nothing by itself: it makes the pages a reader looks at |

`checks.json` in the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`, has each finding by slide and
region. Fix every one first. A measured finding is a defect, never a
question for the person.

A contact sheet is the wrong place to look for these: at twelve slides a
page, a clipped last line is two pixels.

## The three reads

Each read gives a reader one reduced thing and nothing else, because a
reader told what the deck means will find that meaning. Dispatch each agent
with a path and, for the critic, its questions. Never send the plan, the
contract, the title of a slide being tested, or what you changed.

### 1. The ghost deck: do the titles argue?

`P deck show <name> --titles` writes `titles.txt`. Dispatch
`agentic-engineering:fresh-reader` with that path alone. It answers with the
`message` it took, where it was `lost` between two titles, and what it
`doubted`.

Score it against the plan's contract:

- Its `message` says what `contract.message` says, in other words: pass.
- It says something narrower or something else: the titles do not carry the
  argument. Rewrite titles or reorder slides. If no ordering of these beats
  carries it, the fault is in the plan, and that goes back to the narrative
  route.
- `lost` between two titles: a slide is missing there, or the later title
  leans on something only the speaker says.

### 2. The evidence read: does each slide show what its title claims?

The titles come off, so only the evidence is left.

```
P deck shots <name> --no-titles
P deck sheet <name>
```

Dispatch `agentic-engineering:cold-reader` with only the path of
`sheets/web/contact-N.png`, one dispatch per sheet. It answers per slide
with what the slide `says` and a `kind`: `claim`, `label`, `question` or
`unclear`. It also gives the `argument` and the `ask` it took from the
whole, and `gaps` and `repeats`.

Score each slide against its own title:

| The reader says | It means | Fix |
|---|---|---|
| a claim that matches the title | the body proves the title | none |
| a claim that differs | the slide shows one thing and is titled another | change the blocks, or the title if the body is right |
| `label` | the body names a topic and shows no evidence | give it the number, the comparison, or the picture |
| `unclear` | the slide cannot be read without its title | simplify it; a title should not be a caption that rescues the slide |
| a gap or a repeat | a missing step, or two slides doing one job | add, merge, or reorder |

The no-titles run writes the same `web/NN.png` files as the titled one. Copy
its sheet aside, then shoot the titled slides again before the next read.

For a .pptx alone: `P deck pptx <name> --no-titles`, then `P deck render
<name> --file <the no-titles file>`, then `P deck sheet <name> --target pptx`.

### 3. Defects: is anything wrong on the slide?

Dispatch `agentic-engineering:vision-critic` with titled slides at full
size (`web/NN.png`, or `render/NN.png`), each as picture `A`, six to a call:
more than six and the later slides get a glance. Give it `G` as the plugin
root it crops with, and the same observables every time, as questions:

- Is every word inside the slide?
- Does any text overlap other text or a picture?
- Can the smallest text be read?
- Does what is under the title show what the title says?
- Is anything cut off, blank, or showing an error or placeholder text?
- Is there one thing the eye goes to first?

Keep the list fixed. A question written for one slide ("is the chart's
legend better now?") tells the critic what you did and what you hope.

## The bounded loop

1. Fix what the measurements and the reads found.
2. Re-render only the slides that changed: `P deck shots <name> --slide
   <id>`, or the build and render again for a .pptx.
3. Read again with new dispatches. A reader that saw round one remembers it.

Two rounds, then stop and write down what is still open. A third round
starts tuning the deck to one simulated reader's habits, and each fix by
then is as likely to break a neighbour as to help.

With no subagents available, do the reads yourself, say in the report that
they were not independent, and show the person the contact sheet. Your own
read of your own deck is the weakest evidence here, so do not present it as
more.

## What goes to the person

A defect is yours to fix: clipped text, a wrong number, a slide that does
not show what its title says. Taste is theirs: how dense, how bold, which of
two honest versions of a slide. Do not settle taste by picking, and do not
interrupt them once per question. Queue each one, with pictures, options
written as actions, and the one you would choose:

```
R review add --id trace-density --title "Slide 4" --question "One number, or the number with its chart?" --image "a=<path>" --image "b=<path>" --option "a=Keep the number alone" --option "b=Add the chart" --recommend a
R review build
```

`build` writes one page with every queued question. The design area's judge
route has the rest: the page's export, and applying the rulings.

## What these reads cannot tell

- **They are simulations.** A model reading titles is a stand-in for the
  audience, and it is more patient and better read than most rooms. Report
  what it took from the deck as what a simulated reader took.
- **Nobody heard the talk.** `said` was counted against the clock and never
  spoken. Whether the speaker can say it, and whether seen and said land
  together, is found only by rehearsing aloud. Say so in the hand-over.
- **Stills are not motion.** The reads see each slide fully built. A reveal
  in steps, a figure's loop and a clip were not watched by any reader.
- **A LibreOffice render is not PowerPoint.** It shows roughly what the file
  holds, with its own fonts.
- **A pass is not approval.** Every check here can pass on a deck that
  bores its audience. The report says what was checked and what was not run,
  and leaves whether the deck is good to the person.
