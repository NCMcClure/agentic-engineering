# Checking a deck

Whoever built a slide sees its meaning whether or not the slide shows it,
and looking harder does not fix that. What does is measuring what can be
measured and handing the rest to readers who were told nothing. `P` and `R`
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

`checks.web.json` and `checks.pptx.json` in the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`, have each finding by slide and
region, and the second what the render did. Fix every one first: a measured
finding is a defect, never a question for the person. A contact sheet is the
wrong place to look for these: at twelve slides a page, a clipped last line
is two pixels.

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
P deck sheet <name> --no-titles
```

The titles-off pictures go to `web.no-titles/` and their sheets to
`sheets/web.no-titles/`, so the titled pictures in `web/` stay as they are
for the next read. For a .pptx alone: `P deck pptx <name> --no-titles`, then
`P deck render <name> --no-titles`, then `P deck sheet <name> --target pptx
--no-titles`, which lays out `sheets/pptx.no-titles/`.

Dispatch `agentic-engineering:cold-reader` with only the path of that
`contact-N.png`, one dispatch per sheet. It answers per slide with what the
slide `says` and a `kind`: `claim`, `label`, `question` or `unclear`. It
also gives the `argument` and the `ask` it took from the whole, and `gaps`
and `repeats`.

Score each slide against its own title:

| The reader says | It means | Fix |
|---|---|---|
| a claim that matches the title | the body proves the title | none |
| a claim that differs | the slide shows one thing and is titled another | change the blocks, or the title if the body is right |
| `label` | the body names a topic and shows no evidence | give it the number, the comparison, or the picture |
| `unclear` | the slide cannot be read without its title | simplify it; a title should not be a caption that rescues the slide |
| a gap or a repeat | a missing step, or two slides doing one job | add, merge, or reorder |

### 3. Defects: is anything wrong on the slide?

Dispatch `agentic-engineering:vision-critic` with the titled slides at full
size (`web/NN.png`, or `render/NN.png`), never the titles-off ones: a critic
asked whether a slide shows what its title says has to see the title. Each
goes as picture `A`, six to a call: more than six and the later slides get a
glance. Give it `G` as the plugin root it crops with, and the same
observables every time, as questions:

- Is every word inside the slide?
- Does any text overlap other text or a picture?
- Can the smallest text be read?
- Does what is under the title show what the title says?
- Is anything cut off, blank, or showing an error or placeholder text?
- Is there one thing the eye goes to first?

Keep the list fixed. A question written for one slide ("is the chart's
legend better now?") tells the critic what you did and what you hope.

## The question page

Fix defects yourself and read again with new dispatches, since a reader that
saw round one remembers it; the route bounds the rounds. Taste is the
person's: queue each question with its pictures, options written as actions,
and the one you would choose.

```
R review add --id trace-density --title "Slide 4" --question "One number, or the number with its chart?" --image "a=<path>" --image "b=<path>" --option "a=Keep the number alone" --option "b=Add the chart" --recommend a
```

## What these reads cannot tell

- **They are simulations:** report what a simulated reader took, as that.
- **Nobody heard the talk:** `said` was counted against the clock, never spoken. Say so in the hand-over.
- **Stills are not motion:** no reader watched a reveal, a figure's loop or a clip.
- **A LibreOffice render is not PowerPoint:** roughly what the file holds, in its own fonts.
- **A pass is not approval:** every check here can pass on a deck that bores its audience.
