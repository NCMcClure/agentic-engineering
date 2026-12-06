# The look

Asked what a deck should look like, most people cannot say, and an agent
left to choose reaches for the same handful of defaults every time. Neither
is a decision. So the look is settled the way the words were: by showing two
or three real candidates on this deck's own slides and letting the person
pick. `P` and `W` below are the route's; `<name>` is the deck.

The look is chosen after the words on purpose. A look picked first bends the
outline to fit its layouts.

## Roles, not colours

A deck's `look` names roles, and the kit and the .pptx builder both draw
from them, so one set of choices dresses both targets.

| Key | What it sets |
|---|---|
| `roles` | `bg`, `surface`, `ink`, `ink-2`, `ink-3`, `rule`, `line`, `accent`, `accent-ink`, `accent-soft` (colours); `display`, `body`, `mono` (fonts); `radius`, `gutter`, `gap` (lengths) |
| `scale` | a number that multiplies every type size |
| `shape` | `square`, `soft` or `round` |
| `titleSlide` | `center`, `left` or `band` |
| `motion` | `arrive` or `none` |
| `dark` | true draws the deck dark unless told otherwise |
| `pick` | the id of the candidate the person chose |

A role is a literal (`"#0b6e4f"`, `"Georgia, serif"`) or a token of the
repo's design system, `{ "token": "--color-accent" }`. A role left out takes
the kit's own.

**In a repo pinned to a design system** (`.agents/design.json` is there),
colour roles are tokens, always. A raw colour in `look` fails the check
(`look-colour`), because a deck in an off-system green is the drift the pin
exists to stop. Read the token files the pin names and choose the token whose
job matches the role, not the one whose value looks nearest. The design
area's `system` and `adopt` routes own the pin; this route only reads it.

## Candidates that differ on one variable

Write each candidate as `looks/<id>.json` in the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`. It holds the same keys as
`look`, and is merged over the deck's own when a command is given
`--look <id>`.

Two candidates that differ in five ways teach the person nothing: they like
one better and cannot say why, so the next deck starts from zero. Change ONE
real variable and hold the rest:

- the accent, with ground and type the same;
- the type pairing (one family against a display face over a text face);
- the ground: light against dark;
- the title slide and shape together, as one variable of temperament: `band`
  and `square` against `left` and `soft`.

Name each for what it changes (`serif-display`, `dark-ground`), not `a` and
`b`: the name is how the person will ask for it again.

Then render this deck's title slide and one content slide in each, the
content slide being the densest ordinary one. A title alone says little
about how forty words and a chart will sit.

```
P deck shots <name> --look serif-display --slide 1 --slide trace
```

Each run writes the same `web/NN.png` files, so copy the two pictures into a
folder named for the look before the next run. Show them side by side with
no label drawn on them: the person compares slides, and a caption reading
"modern" tells them what to think.

In a pinned repo there is often one honest look, the system's. Then show
that one, say there is one, and ask for the yes. Inventing a second so there
is a choice is noise.

## The swap test

Put this look on a different deck: a quarterly review, a conference talk on
databases. If it fits unchanged, it says nothing about this deck, and it is a
template. Something in the look should come from the subject or the
audience: the product's own colour, the typeface the team's documents are
set in, a dark ground because the room will be dark.

A pinned system passes the test by being the organization's own, which is
enough.

## Defaults to avoid

Each of these is what appears when nobody decided:

- a violet-to-blue gradient behind white type;
- every content slide as three equal cards, each with an icon on top;
- the accent on titles, bullets, borders and numbers at once, so nothing is
  accented;
- a soft shadow and a large radius on every box;
- a stock photograph dimmed behind the text of a title slide;
- a short coloured bar under each title;
- centred body text in a list;
- small pictures standing in for bullets.

None is banned where the subject calls for it. Each has to be a choice you
can give a reason for.

## Type floors

The stage is 1280x720 or 1024x768 pixels and is scaled whole, so a size is
the same share of the screen in every room. Nothing on a slide goes under 16
stage pixels: the kit measures it when a slide is photographed and reports
smaller text. At `scale` 1 the smallest text the kit sets is exactly 16, so
a `scale` under 1 takes it below the floor. Raise the scale for a large room;
do not lower it to make a slide fit. A slide that does not fit has too much
on it, and the fix is in the outline.

## Figures and clips in a look

A figure on a slide is drawn in the deck's theme, with captions and
controls off unless asked for: the title is its caption now. Check that the
figure's own labels clear the floor at the size the layout gives it.

A clip is somebody's finished film and brings its own colours. Its poster
frame is what a still, a PDF and a .pptx show, so choose a poster that reads
on the look's ground.

## Both themes

A deck is presented in one theme and often exported in the other: dark on a
stage, light in the PDF someone prints. Shoot both and look at both.

```
P deck shots <name> --dark
```

The usual failures are an accent tuned on one ground that vanishes on the
other, and a picture with a white background on a dark slide.

## Contrast

Whether two colours can be read together is arithmetic, and the script does
it; do not judge it by eye. Give it each foreground and background pair you
introduced, as resolved values:

```
node "W/scripts/contrast-check.mjs" '#0b6e4f:#f5f5f3' '#5c5c58:#f5f5f3'
```

It prints each ratio against two thresholds: 4.5 to 1 for body text, 3 to 1
for large text and marks. On a slide, titles and big numbers are large;
points, labels and notes are body. It exits 1 when a pair fails 3 to 1
outright. Check the accent used as text, the second and third ink on the
ground, and anything set on `surface` or `accent-soft`, in both themes.
