# The web deck

A web deck is a React page that draws slides on a fixed stage and scales the
stage whole, so a slide looks the same on a laptop and a projector. Most
decks need no React written at all. `P` below is the route's command and
`<name>` the deck.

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
| An image, a clip or a poster | `media/`: copy the file in, and name it in the block by its path from the repo's root. It is the one folder the studio serves a deck's media from, and `P deck check <name>` notes a path outside it (`media-unserved`) |
| The deck mounted in the person's own app, or figures the studio cannot find by name | `deck.tsx`: its named `slides` and `figures` exports join what the studio found; a file with only a default export is drawn itself |

`<figures>` is the folder `P init` recorded, `.agents/picture-this/figures`
unless the repo says otherwise.

A bespoke slide imports the deck tier, so put the tier in the repo first:

```
P kit install --deck
```

It copies `kit/deck/` beside the figure kit and keeps it current afterwards.
Read its `README.md` there before writing a slide: it has every part, prop
and key. A bespoke slide keeps the deck's rules: a `data-pt-region` name on
each box (the measured checks report by region), no timers, no CSS
transitions or keyframes, and nothing under 16 stage pixels. Motion that is
not a function of the frame clock cannot be held still, and a slide that
cannot be held still cannot be photographed the same way twice.

## Steps and figure beats

A slide's `steps` is a whole number: how many reveals it has after it
arrives. A list shows one item per step (the items past the last step arrive
with it), and the second side of a comparison arrives on step 1. Use steps
when the speaker builds an idea in order; a slide revealed all at once is
read ahead of the speaker.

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
`/deck?name=<name>` on it. Tell the person the keys: the arrows, space, or a
click on the right or left half move on and back; `p` opens the presenter
window (this slide, the next, what to say, time spent against the slot, what
can be cut); `n` shows the notes, `o` the overview, and Escape closes both.
The presenter window stays level with the audience's, so one goes on the
laptop and the other on the projector, and `r` there restarts the clock.

## In the person's own app

A studio-drawn deck gets the pinned design system's tokens and fonts, loaded
from the token files the pin names. It does not get components that need the
person's own toolchain: their bundler, their providers, their data. A deck
that needs those is mounted in their app, with `deck.tsx` rendering `Deck`
on a route of theirs, and photographed there:

```
P deck shots <name> --url http://localhost:3000/deck
```

Only a local host is photographed. The first slide is taken alone first, and
the run stops there with one message when no deck answers at that URL. The
camera adds `view`, `slide`, `step` and `theme`, which `Deck` reads itself.
`--look` and `--no-titles` are honoured by the studio's page, so a mounted
page has to read `look` and `titles=0` from the query for them to work:
`shots.json` records them as asked, never as applied. Say so if the page
does not: a blind read of slides that still show their titles is not blind.
