# deck.json

A deck that lives only in its slides cannot be checked against what it was
meant to say. So the deck is a file first: `.agents/narrative/<name>/deck.json`,
beside the `plan.json` it cites. Every slide names the beats it serves, and a
checker reads both files and says which beats no slide serves and which slides
serve nothing. `P` below is the route's command, and `<name>` the plan's
folder.

The shape is closed: a key the checker does not know is an error, so a typo
never passes as a field.

## A worked example

A light plan, accepted, for a five-minute update. Only `accept` wrote its
seals.

```json
{
  "schema": 1,
  "name": "cold-start",
  "title": "Cold start, from 4.1 seconds to 1.6",
  "kind": "update",
  "scale": "light",
  "structure": "answer-first",
  "status": "accepted",
  "seal": "2026-12-05:8b1d96ebc90b",
  "contract": {
    "audience": "The mobile team at Thursday's demo, who all felt the slow launch and have not seen the trace",
    "change": "They stop treating launch time as a device problem and agree to keep the lazy-loading rule",
    "message": "Loading three modules on first use cut cold start from 4.1 seconds to 1.6.",
    "context": "presented-live",
    "limits": { "minutes": 5 },
    "state": "accepted",
    "seal": "2026-12-05:208897ecef57"
  },
  "beats": [
    { "id": "faster", "function": "answer", "summary": "Cold start fell from 4.1 seconds to 1.6 once three modules loaded on first use.", "state": "accepted", "seal": "2026-12-05:2277b742aec2" },
    { "id": "lazy-modules", "function": "support", "summary": "Maps, the editor and analytics were loading at launch and are needed by few sessions.", "state": "accepted", "seal": "2026-12-05:68431d10ee0d" },
    { "id": "trace", "function": "evidence", "summary": "The launch trace shows the three modules took 2.3 of the 4.1 seconds.", "claims": ["launch-trace"], "state": "accepted", "seal": "2026-12-05:23b0dbf71518" },
    { "id": "keep-the-rule", "function": "ask", "summary": "Keep the rule: a module that is not on the first screen loads on first use.", "state": "accepted", "seal": "2026-12-05:108ab3a32ccb" }
  ],
  "claims": [
    { "id": "launch-trace", "text": "Maps, the editor and analytics took 2.3 of 4.1 seconds in the launch trace of build 812.", "source": "stated: Priya, mobile lead, 2026-12-01" }
  ],
  "retired": []
}
```

Its deck, which passes `P deck check cold-start` at both stages:

```json
{
  "schema": 1,
  "plan": "cold-start",
  "medium": "deck",
  "name": "cold-start",
  "path": "light",
  "status": "planned",
  "targets": ["web"],
  "delivery": "live",
  "aspect": "16:9",
  "minutes": 5,
  "look": { "roles": { "accent": "#0b6e4f" }, "shape": "soft", "titleSlide": "left" },
  "omits": [],
  "bound": { "faster": "2277b742aec2", "lazy-modules": "68431d10ee0d", "trace": "23b0dbf71518", "keep-the-rule": "108ab3a32ccb" },
  "slides": [
    { "id": "title", "beats": [], "frame": "title", "title": "Cold start, from 4.1 seconds to 1.6", "treatment": "title", "tier": "standard", "seconds": 20 },
    {
      "id": "faster", "beats": ["faster"], "title": "The app now opens in 1.6 seconds, down from 4.1",
      "treatment": "statement", "tier": "enhanced", "seconds": 50,
      "notes": {
        "seen": "The title alone, large, with the two times set apart from the words.",
        "said": "Two weeks ago a cold launch took just over four seconds. Today it takes one point six, and the fix is one rule."
      },
      "blocks": []
    },
    {
      "id": "lazy-modules", "beats": ["lazy-modules"], "title": "Three modules loaded at launch that few sessions use",
      "treatment": "points", "tier": "standard", "seconds": 70, "steps": 3,
      "notes": {
        "seen": "Three short lines, one per module, each arriving as it is named.",
        "said": "Maps, the editor and analytics all loaded before the first screen drew. Most sessions never open two of them."
      },
      "blocks": [{ "kind": "points", "items": ["Maps", "The editor", "Analytics"] }]
    },
    {
      "id": "trace", "beats": ["trace"], "title": "Those three took 2.3 of the 4.1 seconds",
      "treatment": "number", "tier": "standard", "seconds": 70,
      "notes": {
        "seen": "One number, 2.3, with its unit and what it is a share of.",
        "said": "This is from Priya's launch trace of build 812. More than half the wait was code the first screen never ran."
      },
      "blocks": [{ "kind": "number", "value": 2.3, "unit": "seconds", "label": "of 4.1, spent loading three modules", "claim": "launch-trace" }]
    },
    {
      "id": "close", "beats": ["keep-the-rule"], "title": "Keep the rule: off the first screen, load on first use",
      "treatment": "close", "tier": "standard", "seconds": 50,
      "notes": {
        "seen": "The rule as one sentence, and nothing else.",
        "said": "So the ask is small. When you add a module that is not on the first screen, load it on first use."
      },
      "blocks": []
    }
  ]
}
```

`P deck new` wrote six slides for this plan: a title, one per beat, and a
close that cites the last beat. A light deck holds five, so the last beat's
stub was folded into the close. Expect to merge and split stubs: they are a
start, never the outline.

## The deck's fields

| Field | What it holds |
|---|---|
| `schema`, `plan`, `medium` | `1`, the plan's name, `"deck"` |
| `name` | kebab-case, at most 40 characters, the folder's name |
| `path` | `full`, or `light`: at most 5 slides before the appendix |
| `status` | `outline`, `planned` (the words agreed), `designed` (the look picked), `checked`. Write `checked` only after a render was looked at |
| `targets` | `web`, `pptx`, or both |
| `delivery` | `live` or `pre-read`: it sets the word limits |
| `aspect` | `16:9` (a 1280x720 stage) or `4:3` (1024x768) |
| `minutes` | the slot. A live deck needs it |
| `look` | `roles`, `scale`, `shape`, `titleSlide`, `motion`, `dark`, `pick`: `look.md` |
| `omits` | `[{ "beat": "<id>", "why": "<reason>" }]`: a beat this deck leaves out on purpose. A beat is served or omitted, never silently dropped |
| `bound` | each beat's seal when the slides were last read against it. `deck new` and `check --rebind` write it; never by hand |
| `slides` | in presenting order |

## A slide's fields

| Field | What it holds |
|---|---|
| `id` | kebab-case, at most 32, unique, stable across edits |
| `beats` | the beat ids it serves. Empty only with `frame` |
| `frame` | `title` or `section`, on a slide of that treatment and no other: the two slides that may serve no beat |
| `title` | the slide's point as a sentence: at least 4 words on a content slide, at most 90 characters, never a bare label, never used twice |
| `treatment` | `title`, `section`, `statement`, `number`, `points`, `steps`, `compare`, `table`, `chart`, `figure`, `clip`, `quote`, `code`, `close` |
| `tier` | `standard`, `enhanced`, `showcase` (three at most) |
| `seconds` | how long it is up. Required unless `appendix` |
| `cuttable`, `appendix` | true or false: may be skipped when time runs short; sits after the close, outside the clock |
| `notes` | `seen` (required on a content slide) and `said` (required on a live content slide by the final stage) |
| `blocks`, `claims`, `steps` | read at the final stage only |
| `state` | `planned`, `drafted`, `rendered`, `accepted` |

The first slide is a `title`. The last before the appendix is a `close`, and
it cites a beat: a deck ends on its ask or its point, not on a sign-off.

## Blocks

Each block has a `kind`, and may carry `claim` (a claim id) and `step` (a
reveal step, from 0 to the slide's `steps`). The kit's layouts reveal a list
item by item and a comparison side by side; a block's own `step` is for a
bespoke slide to read.

| Kind | Needs | Takes |
|---|---|---|
| `text`, `quote`, `code` | `text` | `by` on a quote, `lang` on code |
| `points` | `items` | |
| `number` | `value` | `label`, `unit` |
| `compare` | `left`, `right`, each of `title`, `items`, `text` | |
| `table` | `columns`, `rows` | |
| `chart` | `categories`, `series` of `{ name, values }` | `type` (`bar`, `line`, `pie`), `unit` |
| `image` | `src` | `alt` |
| `figure` | `name` | `beat`, `at`, `beats` |
| `clip` | `src`, `poster` | `seconds` |

A `number`, `table`, `chart` or `quote` states a fact, so it names a claim of
the plan (its own `claim`, or the slide's `claims`). A media path is written
from the repo's root and the file is in the repo: a URL or an absolute path
fails, because the deck would break on another machine.

## What check prints

One line per finding, `error: <code>: ...` or `note: <code>: ...`, then one
last line. Errors exit 1; notes never fail. `--stage plan` reads titles,
beats, treatment, tier, seconds and `seen`; the default, `final`, reads
everything. A pass is one fixed sentence:

> ok: 5 slides, every beat served or left out with a reason, every slide bound to a beat, budgets kept. This checks shape and coverage, not whether the deck is good.

Repeat it as it is. It never says the deck is good, and neither do you on its
strength.

**Errors**

- Shape and the plan: `shape`, `units`, `plan-shape`
- Coverage: `beat-unserved`, `slide-idle`, `beat-unknown`, `beat-retired`, `omit-bad`, `frame`
- Titles: `title-words`, `title-length`, `title-label`, `title-twice`
- Order and caps: `first-title`, `last-close`, `close-beat`, `showcase-cap`, `light-over`
- The clock: `minutes-missing`, `time-over`
- Words on a slide: `words-points`, `words-point`, `words-total`, `said-missing`
- Claims: `claim-missing`, `claim-unknown`
- Media and the look: `media-outside`, `media-missing`, `look-colour`

**Notes**

- The plan: `plan-not-accepted`, `beat-proposed`, `plan-limit`
- Drift since the deck was bound: `bound-changed`, `bound-gone`, `bound-new`, `unbound`
- Judgment calls: `tier-mix`, `beats-many`, `treatment-fit`, `said-long`, `lead-missing`
- Sources and the pin: `claim-needs-source`, `pin-unread`

A drift note means a beat changed under the slides: read those slides against
the beat again, and only then run `P deck check <name> --rebind`. Rebinding
first hides the change the note exists to show.
