# The look

The look is settled the way the words were: real candidates that differ in
kind, shown on this deck's own slides, and the person picks. `P` and `W` below are
the route's; `<name>` is the deck.

## What a look sets

A deck's `look` names roles and a kind. The roles are its colours and faces;
the kind is its bones. The kit and the .pptx builder both draw from the
roles, so one set of choices dresses both targets.

| Key | What it sets |
|---|---|
| `roles` | `bg`, `surface`, `ink`, `ink-2`, `ink-3`, `rule`, `line`, `accent`, `accent-ink`, `accent-soft` (colours); `display`, `body`, `mono` (fonts); `radius`, `gutter`, `gap` (lengths) |
| `family` | the whole set of layouts: `house` (when left out), `leaderboard` or `galley` |
| `ground` | what the slides sit on: `grid` (column rules), `plain`, or `bands` (row rules) |
| `titling` | how a content slide's title is set: `display` (the title is the type on the slide) or `small` (the body carries it) |
| `mark` | what the one accent draws: `point`, `rule` or `bar` |
| `scale` | a number that multiplies every type size |
| `shape` | `square`, `soft` or `round`: the web deck's corners |
| `titleSlide` | `center`, `left` or `band`, in place of the family's own title slide |
| `motion` | `arrive` or `none` |
| `dark` | true draws the deck dark unless told otherwise |
| `pick` | the id of the candidate the person chose |

A role is a literal (`"#0b6e4f"`, `"Georgia, serif"`) or a token of the
repo's design system, `{ "token": "--color-accent" }`.

The three families:

- **`house`** is the kit's figures and banner as slides: a grid of thin
  column rules under a ruled strip, the heading as the type on the slide, a
  neighbour's title ghosted beside a slide that is only its sentence, a
  number as the picture, a sequence as isometric slabs, one accent point.
- **`leaderboard`** is the deck as a ranking chart: heavy tabular numerals,
  ruled bands, and a margin the chart stops short of, where the accent marks
  what the chart cannot see. For a deck about rankings, scores, or what a
  metric misses.
- **`galley`** is the deck as a manuscript sheet under an editor's pencil:
  typescript in the mono face, a ruled margin, the accent as the pencil's one
  mark, a stamp on the title sheet. For a deck about writing, editing or
  review.

**A .pptx gets** the roles: its colours, and its fonts by name. `family`,
`ground`, `titling`, `mark` and `shape` are the web deck's, and the build
says so in a note. The kit's own faces (Manrope and DM Mono, shipped in
`kit/deck/fonts/`) cannot be carried by a file, so where a look names no
font the .pptx names Arial and Courier New.

## Whose look it is

**No design system pinned:** the default is the house, and it is the first
candidate. A deck from this plugin looks like its figures and its banner
unless someone chose otherwise.

**A design system pinned** (`.agents/design.json` is there): the default is
the system's, with nobody mapping it. The deck's roles are read off the
pin's token files by name (`--brand-paper` or `--background` is `bg`,
`--font-sans` is `body`), a role the tokens do not name is mixed from the
ones they do, and `deck check` and `deck shots` print which is which as
`system-look` notes. Read them: a role that fell back wrongly is fixed by
naming the token in `roles`. Colour roles you write are tokens, always: a
raw colour in `look` fails the check (`look-colour`). Choose the token whose
job matches the role, not the one whose value looks nearest. The studio
draws with the system's tokens and fonts, not its React components, which
need the person's own toolchain (the app-hosted mode with `--url`).

## Candidates that differ in kind

Write each candidate as `looks/<id>.json` in the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`. It holds the same keys as
`look`, and is merged over the deck's own when a command is given
`--look <id>`.

Two tints of one layout are one candidate shown twice. Candidates differ in
kind: a different family, ground or titling, so the person is choosing a
direction and not a hue.

1. The first is the default: the house, or in a pinned repo the system's
   look in the house family.
2. Each further one changes the bones for a reason found in this deck: a
   family whose subject is this deck's subject, a ground or a titling that
   fits how it will be shown.
3. In a pinned repo further candidates vary `family`, `ground`, `titling`
   and `mark` only. The system's colours and type are not yours to vary.

Name each for its direction (`leaderboard`, `house-small-titles`), not `a`
and `b`: the name is how the person will ask for it again.

## The swap test is a gate

For each candidate, write one sentence in `looks/<id>.md` that answers:
**what in this look comes from this deck's subject or audience?** Then put
the look on a different deck in your head, a quarterly review, a talk on
databases. If it fits there unchanged and the sentence is still true, the
answer was not an answer.

A candidate with no answer is not shown. One honest candidate is better than
three, so show one and say there is one. The default passes by being whose
it is: the house is this plugin's own, and a pinned system the
organization's. Say each answer to the person beside its pictures.

## Showing them

Render this deck's title slide and two content slides in each, the content
slides being the densest ordinary one and the one a number or a picture
leads. A title alone says little about how forty words will sit.

**A web deck, or both targets:**

```
P deck shots <name> --look leaderboard --slide 1 --slide trace --slide cost
```

Each look's pictures go to a folder of its own, `web.<id>/`, so nothing is
written over and the deck's own `web/` is left alone. A candidate whose
`dark` is true is photographed dark.

**A .pptx alone:** build each look to scratch and render it.

```
P deck pptx <name> --look leaderboard
P deck render <name> --look leaderboard
```

The first writes `looks/<id>.pptx`, never the deliverable; the second writes
`render.<id>/NN.png`. A .pptx draws no family, so candidates for a .pptx
alone differ in roles and `titleSlide`. With `pdftoppm` missing there is one
PDF a look in `render.<id>/`: show those pages.
With LibreOffice missing no picture can be made. Then say so in those
words, describe each look by its roles, and ask for the pick on that basis,
stating that nobody has seen either one.

Open every picture before showing it. Show them side by side with no label
drawn on them: the person compares slides, and a caption reading "modern"
tells them what to think.

## Defaults to avoid

Each of these is what appears when nobody decided. Not one is in a
candidate without a reason from the deck:

- a left-aligned title over two or three rounded cards of bullets;
- identical cards with a soft shadow and a large radius, an icon on each;
- one word of the headline in the accent colour;
- tracked-out capitals over every heading. A small mono label that names a
  thing, with a leader to it, is a label; the same capitals above a title
  are decoration;
- a line of facts joined by middle dots;
- a cream ground, a serif and a terracotta accent; or near-black with one
  acid accent;
- hairline rules laid on to look like a newspaper, encoding nothing;
- a violet-to-blue gradient behind white type, or a stock photograph dimmed
  behind a title;
- the accent on titles, bullets, borders and numbers at once. It marks the
  one thing the slide is about;
- a number on anything that is not a sequence.

## Type floors

The stage is scaled whole, so a size is the same share of the screen in
every room. Nothing on a slide goes under 16 stage pixels: the kit reports
smaller text when a slide is photographed, and at `scale` 1 its smallest
text is exactly 16. Raise the scale for a large room; never lower it to make
a slide fit. A slide that does not fit has too much on it.

## Figures, clips and both themes

A figure on a slide is drawn in the deck's theme with captions and controls
off: check that its own labels clear the floor at the size the layout gives
it. A clip brings its own colours, and its poster is what a still, a PDF and
a .pptx show, so choose one that reads on the look's ground.

A deck is often presented in one theme and exported in the other. Shoot both
(`P deck shots <name> --dark`) and look at both: the usual failures are an
accent that vanishes on the other ground, and a white-backed picture on a
dark slide.

## Contrast

Whether two colours can be read together is arithmetic: the script does it,
so do not judge it by eye. Give it each foreground and background pair you
introduced, as resolved values:

```
node "W/scripts/contrast-check.mjs" '#0b6e4f:#f5f5f3' '#5c5c58:#f5f5f3'
```

It prints each ratio against 4.5 to 1 for body text and 3 to 1 for large
text and marks (titles and big numbers are large; points, labels and notes
are body), and exits 1 when a pair fails 3 to 1 outright. Check the accent
used as text, the second and third ink, and anything set on `surface` or
`accent-soft`, in both themes.

The house look holds itself to this already: its third ink and its accent pass
3 to 1, so they are for marks and for text 24 stage pixels or larger, and the
accent as text is `accent-ink`. A look that sets labels, chrome or notes in
its third ink fails small text, so set them in the second.
