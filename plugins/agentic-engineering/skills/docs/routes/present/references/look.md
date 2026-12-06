# The look

The look is settled the way the words were: two or three real candidates,
shown on this deck's own slides, and the person picks. `P` and `W` below are
the route's; `<name>` is the deck.

## Roles, not colours

A deck's `look` names roles, and the kit and the .pptx builder both draw
from them, so one set of choices dresses both targets.

| Key | What it sets |
|---|---|
| `roles` | `bg`, `surface`, `ink`, `ink-2`, `ink-3`, `rule`, `line`, `accent`, `accent-ink`, `accent-soft` (colours); `display`, `body`, `mono` (fonts); `radius`, `gutter`, `gap` (lengths) |
| `scale` | a number that multiplies every type size |
| `shape` | `square`, `soft` or `round`: the web deck's corners. A .pptx has square ones, and its build says so in a note |
| `titleSlide` | `center` (when left out, in both targets), `left` or `band` |
| `motion` | `arrive` or `none` |
| `dark` | true draws the deck dark unless told otherwise |
| `pick` | the id of the candidate the person chose |

A role is a literal (`"#0b6e4f"`, `"Georgia, serif"`) or a token of the
repo's design system, `{ "token": "--color-accent" }`. A role left out takes
the kit's own.

**In a repo pinned to a design system** (`.agents/design.json` is there),
colour roles are tokens, always: a raw colour in `look` fails the check
(`look-colour`). Read the token files the pin names and choose the token
whose job matches the role, not the one whose value looks nearest.

## Candidates that differ on one variable

Write each candidate as `looks/<id>.json` in the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`. It holds the same keys as
`look`, and is merged over the deck's own when a command is given
`--look <id>`.

Two candidates that differ in five ways teach the person nothing: they like
one better and cannot say why. Change ONE real variable and hold the rest:

- the accent, with ground and type the same;
- the type pairing (one family against a display face over a text face);
- the ground: light against dark;
- the title slide: `band` against `center`.

`shape` is not one of them when a .pptx is a target: only the web deck draws
it, so two candidates that differ in shape are one look in the file.

Name each for what it changes (`serif-display`, `dark-ground`), not `a` and
`b`: the name is how the person will ask for it again.

Then render this deck's title slide and one content slide in each, the
content slide being the densest ordinary one. A title alone says little
about how forty words and a chart will sit.

**A web deck, or both targets:**

```
P deck shots <name> --look serif-display --slide 1 --slide trace
```

Each look's pictures go to a folder of its own, `web.<id>/`, so nothing is
written over and the deck's own `web/` is left alone.

**A .pptx alone:** build each look to scratch and render it.

```
P deck pptx <name> --look serif-display
P deck render <name> --look serif-display
```

The first writes `looks/<id>.pptx`, never the deliverable; the second writes
`render.<id>/NN.png`. Show the title page and one content page of each. With
`pdftoppm` missing there is one PDF a look in `render.<id>/`: show those
pages. With LibreOffice missing no picture can be made. Then say so in those
words, describe each look by its roles (the ground, the ink, the accent, the
two typefaces, how the title slide is set), and ask for the pick on that
basis, stating that nobody has seen either one.

Show pictures side by side with no label drawn on them: the person compares
slides, and a caption reading "modern" tells them what to think.

In a pinned repo there is often one honest look, the system's: show it, say
there is one, and do not invent a second.

## The swap test

Put this look on a different deck: a quarterly review, a conference talk on
databases. If it fits unchanged, it says nothing about this deck, and it is a
template. Something in the look should come from the subject or the
audience: the product's own colour, the typeface the team's documents are
set in, a dark ground because the room will be dark. A pinned system passes
by being the organization's own.

## Defaults to avoid

Each of these is what appears when nobody decided, and has to be a choice
you can give a reason for:

- a violet-to-blue gradient behind white type;
- every content slide as three equal cards, each with an icon on top;
- the accent on titles, bullets, borders and numbers at once;
- a soft shadow and a large radius on every box;
- a stock photograph dimmed behind a title;
- a short coloured bar under each title;
- centred body text in a list, or small pictures for bullets.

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
