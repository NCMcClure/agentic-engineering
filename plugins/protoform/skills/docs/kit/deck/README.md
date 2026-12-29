# The deck tier

What a web deck is drawn with. It draws a deck from its `deck.json`, so a
deck needs no React file of its own: every slide's treatment has a layout,
and every block kind has a renderer. A showcase slide, or a deck mounted in
your own app, can bring bespoke slides beside the plan.

This folder is copied into a repo only when asked for (`kit install --deck`)
and is kept up to date afterwards without the flag, like the 3D tier. It
imports React and the kit's own files, nothing else, and no file outside
`deck/` imports from it.

```tsx
"use client";
import { Deck } from "../kit/deck/deck";
import type { DeckPlan } from "../kit/deck/deck";
import Pipeline from "../pipeline/figure";
import Opening from "./slides/opening";
import data from "../../narrative/q3-review/deck.json";

export default function Q3Review() {
  return <Deck plan={data as DeckPlan} figures={{ pipeline: Pipeline }} slides={{ opening: Opening }} />;
}
```

## Files

| File | What it holds |
|---|---|
| `deck.tsx` | `Deck` and `useDeck`: the fixed stage scaled whole, where the deck is, the keys, the presenter sync, the ready protocol, and the measure handle. The only file in the tier that asks for frames |
| `slide.tsx` | The shape of `deck.json` as the deck reads it, and `Slide`, `Step` and `Notes` for bespoke slides |
| `layouts.tsx` | The house family: `LAYOUTS`, one per treatment (`title`, `section`, `statement`, `number`, `points`, `steps`, `compare`, `table`, `chart`, `figure`, `clip`, `quote`, `code`, `close`), and its chrome. Each box it lays out carries `data-pt-region` |
| `leaderboard.tsx`, `leaderboard.css` | The leaderboard family: the deck as a ranking chart, with a margin the chart stops short of |
| `galley.tsx`, `galley.css` | The galley family: the deck as a manuscript sheet under an editor's pencil |
| `blocks.tsx` | `BLOCKS`, one renderer per block kind: `text`, `points`, `number`, `table`, `chart` (bar, line, pie, with the kit's `Bar` and `Axis`), `quote`, `code`, `image`, `compare`, and `figure` and `clip` through `embed` |
| `embed.tsx` | `Embed`, a picture-this figure on a slide, and `Clip`, a finished film |
| `presenter.tsx` | The speaker's window: this slide, the next, what to say, the time spent against the time there is, and what can be cut |
| `deck.css` | The roles as `--pt-deck-*` properties, the house layouts, the mark, and the `@page` rules for print |
| `fonts/` | Manrope and DM Mono Light (Latin, WOFF2), the house faces, and `OFL.txt`, the licence both are under |

## The props

`Deck`:

| Prop | What it does |
|---|---|
| `plan` | The parsed `deck.json`. Required |
| `slides` | Bespoke slides by slide id. Each replaces its slide's layout and is given `{ slide, index }` |
| `figures` | How a `figure` block's name becomes a figure: a map of names to figure components, or a function from a name to one |
| `asset` | Maps a media path in `deck.json` (an image, a clip, a poster) to a URL the page can load. Left out, paths are used as written |
| `view`, `slide`, `step`, `theme` | Override the query parameters of the same names |
| `className` | Added to the root |

`Embed` takes `name` (found through `figures`) or `figure` (the component
itself), `beat` and `at` (the frame it is held at when not playing; left out,
the figure's hero frame), `beats` (one beat per reveal step: step 0 holds the
first), and `captions`, `controls` and `build`, passed to the figure's stage;
captions and controls are off by default on a slide. It plays its loop live
only when its slide is the one presented and it has no `beats`; in every
other case it passes `still`, so its stage reports ready.

`Clip` takes `src`, `poster`, `label` and `loop`. It is a muted, inline,
autoplaying video when its slide is presented, and its poster everywhere
else. A clip with no poster is an error in a still view.

## Views

The view is the `view` query parameter. Slides are named by id, or by their
number from 1; steps count from 0, where 0 is the slide as it arrives.

| View | Where the deck is | Input |
|---|---|---|
| `present` (the default) | The hash, `#/<slide>/<step>`, written as the deck moves | Arrows, space, Page Up and Down, Home, End; a click on the right half moves on and on the left half goes back; `p` opens the presenter window, `n` shows the notes, `o` the overview, Escape closes both |
| `view=presenter` | The hash, kept level with the audience's window over a `BroadcastChannel` (the `storage` event where there is none) | The same keys; `r` restarts the clock |
| `view=still` | `slide` and `step` from the query. No `step` means the slide fully built | None |
| `view=print` | `slide` and `step` from the query; no `slide` draws every slide fully built, one page each | None |
| `view=notes` | As print, each slide at half size beside what is said with it | None |

`theme=light` or `theme=dark` forces a theme in any view; left out, the deck
follows the page, or is dark when `look.dark` is set. Still, print and notes
mount no key, click or channel handler and never move.

## The ready protocol

The root element carries `data-pt-deck` and never `data-pt-stage`: a camera
that waits for every stage on the page must not wait for the deck as one.
It also carries `data-pt-deck-view`, `data-pt-aspect`, and, when one slide is
shown, `data-pt-deck-slide` and `data-pt-deck-step`. Each slide is a
`section[data-pt-slide="<id>"]`, inside an element carrying
`data-pt-deck-stage` that is exactly 1280x720 (16:9) or 1024x768 (4:3)
before scaling; still and print draw it at scale 1, so a screenshot of
`[data-pt-deck-stage]` is the slide in stage pixels.

The root sets `data-pt-deck-ready` only after the arrival is complete, the
fonts are ready (`document.fonts.ready`), every image in the deck element has
decoded, every `figure` block's wrapper (`data-pt-figure`) holds its stage,
and every nested figure stage has set its own `data-pt-ready` (with any 3D
layer painted). The wrapper is drawn at once and the stage when the figure's
module has loaded, so a deck never says ready over a figure that is not there
yet. In present and presenter, a figure that is playing
live does not hold ready back. The attribute is removed whenever what is
shown changes, and set again when that is painted. Its value is the key
`<slide>:<step>:<view>`: the slide's id, its step, and the view, with `*` for
both slide and step when print or notes draws the whole deck. An image that
fails to decode, a figure the deck cannot find, a slide the query names that
does not exist, a treatment or block kind with no renderer, and a chart with
a value below 0 each draw an element with `data-pt-error`.

`window.__ptDeck` is set while a deck is mounted:

```ts
type DeckHandle = {
  slides: string[];   // slide ids, in order
  current: string;    // the slide shown (the first, when print draws them all)
  step: number;
  view: "present" | "presenter" | "still" | "print" | "notes";
  key: string;        // what data-pt-deck-ready will say once this is painted
  measure(slide?: string): Measure | null;   // the current slide unless one is named
};
type Measure = {
  slide: string; step: number; width: number; height: number;
  outside: Found[];   // boxes past the stage's edge
  clipped: (Found & { scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number })[];
  overlaps: { a: string; b: string; area: number }[];   // data-pt-region boxes that overlap, neither inside the other
  small: (Found & { size: number })[];   // text under MIN_TEXT_PX
  words: number;
};
type Found = { region: string | null; tag: string; text: string; box: { x: number; y: number; width: number; height: number } };
```

`measure()` reads the page as it is when called, so call it once the ready
key is set. Every length is in stage pixels. Clipped means a region or an element holding
text whose scroll width is past its client width by more than a pixel, or
whose scroll height is past its client height by more than a quarter of the
tallest line set in it: a heading set tight overhangs its own line box by a
few pixels with nothing cut off. Each is reported once, as the innermost
element: the heading, not the region round it as well. Overlap
is read from bounding boxes, since scroll sizes miss it. Small text is under
`MIN_TEXT_PX` (16 stage pixels, exported from `deck.tsx`); text in a chart is
sized by how wide the chart is drawn. Words count the slide's visible text,
leaving out nested figures, notes, hidden steps and the slide number. A
nested figure measures itself.

## Steps and arrival

A slide's `steps` is a whole number, the reveals it has after it arrives
(`pt deck check` takes nothing else); a slide with a `figure` block that has
`beats` and no `steps` has one step per beat after the first. A list reveals one item per step, the second side of a comparison
arrives on step 1, and a figure with `beats` holds the beat of the step.
`<Step at={n}>` in a bespoke slide is shown from step `n` on and holds its
place before then, so nothing moves when it arrives.

Arrival is one number, `enter`, from 0 to 1, driven by frame timestamps in
`deck.tsx` and written as an inline style. It is fixed at 1 in still, print
and notes, under reduced motion, and when `look.motion` is `"none"`. There
are no timers, transitions or keyframes anywhere in the tier, and the
presenter's clock is read off the same frame timestamps.

## The look

A look is roles and a kind. Every colour and face a deck is drawn in is a
role, and every layout is structure only, so a look or a design system
dresses any family.

`look.roles` is written on the root as custom properties: a role `ink` with
a literal value becomes `--pt-deck-ink: <value>`, and one written
`{ "token": "--color-fg" }` becomes `--pt-deck-ink: var(--color-fg)`. The
roles: `bg`, `surface`, `ink`, `ink-2`, `ink-3`, `rule`, `line`, `accent`,
`accent-ink`, `accent-soft`, `display`, `body`, `mono`, and `radius`,
`gutter` and `gap`. Each is the house value until a role says otherwise: the
kit's tokens in light and dark (`.pt-deck` sits beside `.pt-stage` in
`kit.css`), and Manrope and DM Mono from `fonts/`. A font file is fetched
only when a role still names its face, so a look that sets `display`, `body`
and `mono` loads neither.

The kind is four keys, each an attribute on the root:

| Key | Values | What it chooses |
|---|---|---|
| `family` | `house`, `leaderboard`, `galley` | The whole set of layouts and their chrome. A treatment a family has no layout for is the house's |
| `ground` | `grid`, `plain`, `bands` | Column rules, nothing, or row rules under the slides |
| `titling` | `display`, `small` | A content slide's title as the type on the slide, or small with the body carrying it |
| `mark` | `point`, `rule`, `bar` | What the one accent draws. It ends a slide that is only its sentence, and stands beside the thing a content slide is about |

Left out, the family is the house, and the rest are the family's own (the
house is `grid`, `display`, `point`). `look.scale` multiplies every type
size, `look.shape` is `square`, `soft` or `round`, `look.titleSlide`
(`center`, `left` or `band`) replaces the family's title slide, and
`look.dark` draws the deck dark unless the page or the `theme` says
otherwise. A dark deck's root also carries `data-theme="dark"` and the class
`dark`, so a design system's dark tokens apply to it. A figure on a slide is
drawn in the deck's theme.

In a repo pinned to a design system, the studio's deck page reads the roles
off the pin's token files and lays them under the deck's own look, so the
deck is the system's with nobody mapping it. A deck mounted in your own app
is given its roles by you: name the system's tokens in `look.roles`.
