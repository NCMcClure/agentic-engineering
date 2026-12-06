# The web deck

A web deck is a React page that draws slides on a fixed stage and scales the
stage whole, so a slide looks the same on a laptop and a projector. Most
decks need no React written at all, and writing one anyway is where the time
goes. This says when a deck needs code of its own, how it is presented, and
how it is photographed. `P` below is the route's command and `<name>` the
deck.

## Drawn from data, or with a file of its own

The studio draws a deck straight from `deck.json`: every treatment has a
layout and every block kind a renderer. A deck of `standard` and `enhanced`
slides needs nothing else. Prefer that, because a slide drawn from data is
also a slide the .pptx builder can write and the checker can count.

A deck gets files of its own, under the repo's figures folder at
`<figures>/decks/<name>/`, for exactly three reasons:

| Need | File |
|---|---|
| A `showcase` slide the layouts cannot draw | `slides/<slide id>.tsx`: its default export replaces that slide's layout and is given `{ slide, index }` |
| An image, a clip or a poster | `media/`: copy the file in, and name it in the block by its path from the repo's root |
| The deck mounted in the person's own app, or figures the studio cannot find by name | `deck.tsx`: its named `slides` and `figures` exports join what the studio found; a file with only a default export is drawn itself |

`<figures>` is the folder `P init` recorded, `.agents/picture-this/figures`
unless the repo says otherwise.

A bespoke slide imports the deck tier, so put the tier in the repo first:

```
P kit install --deck
```

It copies `kit/deck/` beside the figure kit and keeps it current afterwards.
Read its `README.md` there before writing a slide: it has every prop.

## The kit's parts

- `Deck` takes the parsed plan, and optionally `slides`, `figures` and
  `asset` (a function from a media path to a URL the page can load).
- `Slide`, `Step` and `Notes` are for bespoke slides. Give each box a
  `data-pt-region` name, as the layouts do: the measured checks report by
  region, and an unnamed box is reported by its tag.
- `Embed` puts a figure on a slide; `Clip` a finished film.

A bespoke slide keeps the deck's rules: no timers, no CSS transitions or
keyframes, and nothing under 16 stage pixels. Motion that is not a function
of the frame clock cannot be held still, and a slide that cannot be held
still cannot be photographed the same way twice.

## Steps and figure beats

A slide's `steps` is how many reveals it has after it arrives. A list shows
one item per step (the items past the last step arrive with it), and the
second side of a comparison arrives on step 1. Use steps when the speaker builds an
idea in order; a slide revealed all at once is read ahead of the speaker.

A `figure` block is a figure on a slide:

```json
{ "kind": "figure", "name": "queue", "beats": ["arrive", "wait", "drain"] }
```

With `beats`, the slide has one step per beat after the first, and each step
holds the figure at that beat: the speaker walks the mechanism. With `beat`
and `at` it is held at one moment. With neither, it plays its loop while its
slide is the one presented and holds its hero frame everywhere else. The
figure itself comes from the area's `figure` route; a slide never redraws a
mechanism by hand.

A `clip` plays muted while its slide is presented and shows its poster in
every still, PDF and .pptx, so a clip with no poster is an error.

## Presenting

```
P studio
```

Run it in the background, read the URL from its `Local:` line, and open
`/deck?name=<name>` on it. Tell the person the keys:

| Key | Does |
|---|---|
| Right, Down, Space, Page Down, or a click on the right half | next step, then next slide |
| Left, Up, Page Up, or a click on the left half | back |
| Home, End | first, last |
| `p` | opens the presenter window: this slide, the next, what to say, time spent against the slot, and what can be cut |
| `n` | shows the notes |
| `o` | the overview |
| Escape | closes notes and overview |

The presenter window stays level with the audience's window, so one goes on
the laptop and the other on the projector. `r` there restarts the clock.

## In the person's own app

A studio-drawn deck gets the pinned design system's tokens and fonts, loaded
from the token files the pin names. It does not get components that need the
person's own toolchain: their bundler, their providers, their data. A deck
that needs those is mounted in their app, with `deck.tsx` rendering `Deck`
on a route of theirs, and photographed there:

```
P deck shots <name> --url http://localhost:3000/deck
```

Only a local host is photographed. The camera adds `view`, `slide`, `step`
and `theme` to that URL, which `Deck` reads itself. `--look` and
`--no-titles` are honoured by the studio's page, so a mounted deck's page
has to read `look` and `titles=0` from the query for them to work. Say so
if it does not: a blind read of slides that still show their titles is not
blind.

## Shots, sheets, PDF

```
P deck shots <name>
P deck sheet <name>
P deck pdf <name>
```

- `shots` photographs each slide at twice its size and measures it as it is
  taken. It writes `web/NN.png`, `shots.json` (which slide each file is, its
  step, theme, look and titles) and `checks.json` in the deck's scratch
  folder, `.agents/picture-this/drafts/decks/<name>/`. `--slide <id>` takes
  one slide and merges into both files, `--steps` every reveal step,
  `--dark` the dark theme. It exits 1 on a measured finding.
- `sheet` lays the pictures out twelve to a page as
  `sheets/web/contact-N.png`. A sheet is for order and rhythm. It hides
  clipped text, which is why the measurements come first.
- `pdf` prints one vector page per slide to `.agents/narrative/<name>/out/`,
  and with `--notes` each slide beside what is said with it.

If a command says the studio is not installed, the fix is `P setup`, on the
person's yes, as the route's step 3 has it.
