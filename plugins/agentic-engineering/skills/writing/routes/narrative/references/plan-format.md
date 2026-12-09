# The plan format

`L` below is the plugin's `lib` folder and `P` the plan's folder,
`.agents/narrative/<name>/`, as the route declares them. The checker is
`node "L/narrative-plan.mjs"`, and `check "P"` holds a plan to these rules.

## A worked example

A full answer-first memo, accepted and ready to draft. The storylines stay in
the file after the pick, one `picked` and the others `dropped`, so a later
session can see what was weighed.

```json
{
  "schema": 1,
  "name": "hosted-ci",
  "title": "Move CI to hosted runners",
  "kind": "memo",
  "scale": "full",
  "structure": "answer-first",
  "status": "accepted",
  "seal": "2026-12-05:cffcfb330729",
  "contract": {
    "audience": "Dana, the engineering director who owns the infrastructure budget and reads memos the evening before her Thursday review",
    "intent": "Get the spend approved, or turned down for a stated reason, at this week's review",
    "change": "She stops treating the slow builds as a scheduling nuisance and sees them as a cost she can buy back",
    "afterlife": "Forwarded to finance as the justification for the new line item",
    "message": "Moving CI to hosted runners costs about $900 a month more and gives back eleven engineer-hours a week.",
    "context": "read-alone",
    "limits": {
      "words": 600
    },
    "state": "accepted",
    "seal": "2026-12-05:d2408da262ad"
  },
  "storylines": [
    {
      "id": "lead-with-ask",
      "structure": "answer-first",
      "premise": "Open on the recommendation and its price, then the two reasons, each with its number, then the one risk and the date.",
      "spine": [
        "Recommend the move and state the cost and the hours saved",
        "Why the runners no longer fit the team",
        "Queue time is now most of a build's wait",
        "Upkeep has become an unowned part-time job",
        "The database tunnel is the one real risk",
        "Approve by December 15"
      ],
      "differs": "The recommendation and its price come first; the reasons follow as support.",
      "state": "picked"
    },
    {
      "id": "show-the-wait",
      "structure": "contrast",
      "premise": "Open on a day of waiting for builds, then show the same day with hosted runners, then call for the change.",
      "spine": [
        "A Tuesday: fourteen minutes of waiting for every six of building",
        "The same Tuesday on hosted runners",
        "What the hours buy back",
        "Approve the spend"
      ],
      "differs": "The cost of the wait leads, and the recommendation arrives only at the call.",
      "state": "dropped"
    }
  ],
  "beats": [
    {
      "id": "recommend",
      "function": "answer",
      "summary": "Move CI to hosted runners this quarter, for about $900 a month more and eleven engineer-hours a week back.",
      "telling": "Open on the recommendation, the monthly difference and the hours, so the memo is decided by its first line.",
      "claims": [
        "hosted-price"
      ],
      "state": "accepted",
      "seal": "2026-12-05:59020376ff75"
    },
    {
      "id": "outgrown",
      "function": "context",
      "summary": "The four runners were sized in 2023 for a team of six, and nineteen people now push to them.",
      "telling": "One sentence of history and no blame: the setup was right for the team it was built for.",
      "state": "accepted",
      "seal": "2026-12-05:842064f4f60a"
    },
    {
      "id": "queue-not-tests",
      "function": "support",
      "summary": "Most of a build's wait is now queue time, not test time.",
      "telling": "State the reason before its number, so the number reads as proof and not as a puzzle.",
      "state": "accepted",
      "seal": "2026-12-05:454b31aa6011"
    },
    {
      "id": "queue-number",
      "function": "evidence",
      "summary": "In October a median build waited fourteen minutes for a runner and ran for six.",
      "telling": "Both numbers in one sentence, and let the ratio speak; no chart in a memo this short.",
      "claims": [
        "queue-wait"
      ],
      "state": "accepted",
      "seal": "2026-12-05:5e65d2ddc7bb"
    },
    {
      "id": "unowned-upkeep",
      "function": "support",
      "summary": "Keeping the runners alive has become a part-time job that nobody owns.",
      "telling": "Name it as a cost to the platform team, not a complaint from it.",
      "state": "accepted",
      "seal": "2026-12-05:50c0b532911d"
    },
    {
      "id": "upkeep-number",
      "function": "evidence",
      "summary": "Runner fixes took 46 engineer-hours in October, about eleven a week.",
      "telling": "Credit the figure to the platform lead by name and month.",
      "claims": [
        "upkeep-hours"
      ],
      "state": "accepted",
      "seal": "2026-12-05:8c5a15d9cedd"
    },
    {
      "id": "tunnel-risk",
      "function": "risk",
      "summary": "Two integration suites need a tunnel to staging before they can run on hosted runners.",
      "telling": "The risk, the fix, and that the fix is a week of work, before she has to ask.",
      "claims": [
        "staging-access"
      ],
      "state": "accepted",
      "seal": "2026-12-05:44ead2c76a26"
    },
    {
      "id": "the-ask",
      "function": "ask",
      "summary": "Approve the spend by December 15 so the move lands before the January freeze.",
      "telling": "One dated ask, and what a slip costs: the move waits until February.",
      "state": "accepted",
      "seal": "2026-12-05:e548f143685e"
    }
  ],
  "claims": [
    {
      "id": "queue-wait",
      "text": "In October the median CI build waited 14 minutes for a runner and then ran for 6.",
      "source": "docs/ci/october-2026.md:12"
    },
    {
      "id": "upkeep-hours",
      "text": "Fixing the runners took 46 engineer-hours across the four weeks of October.",
      "source": "stated: Priya Shah (platform lead), 2026-11-20"
    },
    {
      "id": "hosted-price",
      "text": "Hosted runners at October's volume would cost about $1,400 a month, against $500 for the current machines.",
      "source": "https://vendor.example/pricing"
    },
    {
      "id": "staging-access",
      "text": "Two integration suites read the staging database directly over the office network.",
      "source": "needs-source"
    }
  ],
  "retired": []
}
```

The open claim, `staging-access`, prints a note and does not fail the plan:
an unsourced fact may be planned around, but it is reported, and
`check --require-sources` makes it an error before anything ships.

## The fields

Schema 1 is closed: a key it does not name is an error that lists the keys
it does. Lengths are characters.

| Field | Holds |
|---|---|
| `schema` | `1` |
| `name` | kebab-case, at most 40, the same as the plan's folder |
| `title` | at most 80 |
| `kind` | optional: `pitch`, `memo`, `update`, `talk`, `data-story`, `copy`, `script`, `fiction`, `other` |
| `scale` | `light` or `full` |
| `structure` | one of the five in `structures.md`; only a `candidate` plan may lack it |
| `status` | `candidate` (storylines offered, none picked), `draft`, `accepted` |
| `seal` | written by `accept`, never by hand; what it covers is under States and seals |
| `contract.audience`, `.intent`, `.change`, `.afterlife` | at most 240 each; full needs all four, light needs `audience` and `change` |
| `contract.message` | one sentence, at most 160 |
| `contract.context` | `read-alone`, `presented-live`, `watched`, `heard` |
| `contract.setting` | optional, at most 240; where and when the piece meets its reader |
| `contract.limits` | any of `words`, `pages`, `slides`, `minutes`, `seconds` (numbers above 0) and `note` (240); full needs one number |
| `contract.state`, `.seal` | `proposed` or `accepted`, and its seal |
| `storylines[]` | one to three, and a full plan is accepted on exactly one `picked`: `id`, `structure`, `premise` (300), `spine` (3 to 9 lines of 140), `differs` (160, unlike any other's), `state` (`proposed`, `picked`, `dropped`) |
| `storyform` | the two throughline structures only; its keys are in `structures.md` |
| `beats[]` | in telling order: light 1 to 6, full 3 to 32 |
| `beats[].id` | kebab-case, at most 32, unique, never renumbered |
| `beats[].function` | from the structure's list; `throughline` and `signpost` only in the throughline structures |
| `beats[].summary` | one sentence, at most 140: what the beat establishes |
| `beats[].telling` | at most 400: how it is told; every beat has one before a full plan is accepted |
| `beats[].claims` | ids from `claims[]` |
| `beats[].share` | optional, above 0 and at most 1: the beat's share of a runtime |
| `beats[].state`, `.seal` | as the contract's |
| `claims[]` | `id`, `text` (240), `source`: `path:line`, an `https://` URL, `stated: <who>, <when>`, or `needs-source` |
| `retired` | ids of cut beats, never used again |

A claim no beat cites is a warning: it is in the plan and in nothing the
piece says. A `path:line` source is only resolved when `check` is given
`--repo`, so run it that way before handing off.

## The light shape

A small ask (one screen, five slides, half a minute) takes the same file with
less in it, and starts from `skeleton --light`:

```json
{
  "schema": 1,
  "name": "staging-freeze",
  "title": "Staging freezes Friday at noon",
  "scale": "light",
  "structure": "answer-first",
  "status": "draft",
  "contract": {
    "audience": "The twelve engineers in the platform channel",
    "change": "They merge what they need tested before Friday noon",
    "message": "Staging freezes this Friday at noon for the database upgrade, so merge anything you need tested before then.",
    "context": "read-alone",
    "state": "proposed"
  },
  "beats": [
    { "id": "freeze", "function": "answer", "summary": "Staging freezes Friday at noon for the database upgrade.", "claims": ["freeze-window"], "state": "proposed" },
    { "id": "merge-first", "function": "support", "summary": "Merge anything you need tested before then; staging reopens Monday morning.", "claims": ["freeze-window"], "state": "proposed" }
  ],
  "claims": [
    { "id": "freeze-window", "text": "Staging freezes Friday at noon for the database upgrade and reopens Monday morning.", "source": "stated: Priya Shah (platform lead), 2026-12-02" }
  ],
  "retired": []
}
```

No limits, no storylines, no telling required. A fact the message asserts is
still a claim, because a short piece is believed as readily as a long one. One
yes accepts both records:
`node "L/narrative-plan.mjs" accept "P" contract plan`.

## Prose markers in draft.md

A prose draft cites beats with one comment line above each section:
`<!-- beat: queue-number -->`, `<!-- beat: queue-not-tests, queue-number -->`,
or `<!-- frame: sign-off -->` for a section that serves no beat. A section
runs to the next marker. Frontmatter and the H1 need none, and a comment
inside a code fence is not a marker. Text above the first marker cites
nothing, so `cover` fails it. Write a marker in lowercase, alone on its line: `cover`
fails any other comment that opens on beat or frame, with its line number,
because a marker that is not read serves no beat. `clean` prints the draft
without its markers, malformed ones included; run it before the text goes
anywhere a reader sees it, since MDX refuses HTML comments. `clean --out`
never writes over the marked draft.

## What every medium file owes the checker

`deck.json`, `shots.json`, `cut.json`, `storyboard.json` and `scenes.json`
each carry `"schema": 1`, `"plan": "<the plan's name>"`, and one top-level
list of units, each with a unique `id` and `beats` (a list of beat ids). A
unit that serves no beat carries `frame`, one word such as `title`,
`divider` or `end-card`. `seconds` on a unit is summed against
`contract.limits`. `omits`, a list of `{ "beat": ..., "why": ... }`, leaves a
beat out on purpose, and an omit with no reason fails. Everything else is the
medium's own. When two lists could be the units, name one with `--key`. Run
`node "L/narrative-plan.mjs" cover "P" "P/deck.json"` (or the draft).

`--cited-only` is for a partial file: a beat nothing serves yet becomes a
note, and the run ends on the shape sentence, because a part has not shown
coverage. A citation of no beat still fails.

## States and seals

A model writes `candidate`, `draft` and `proposed`, and nothing else. Only
`accept`, run in the turn after the person's yes, writes `accepted`, and it
stamps a seal: the date and a hash of what that yes covered.

| Stop | Command | What the seal covers |
|---|---|---|
| The contract | `accept "P" contract` | every contract key but `state`, `seal` and `setting`. Refused while `check` has an error in the contract |
| The storyline pick | `accept "P" storyline:<id>` | no seal of its own: the picked id goes into the plan's seal |
| The beat plan | `accept "P" plan` | each beat's `id`, `function`, `throughline`, `signpost`, `summary`, `claims` and the text of each claim it cites; and for the plan, `scale`, `structure`, `storyform`, the order of the beat ids, `retired`, the picked storyline's id, and the contract's seal |

So `telling`, `setting`, a claim's `source`, a beat's `share` and a
storyline's own words change freely under a seal. `accept plan` runs the
check and is refused while it finds an error, the contract is proposed, or a
full plan has no picked storyline; a refusal writes nothing. A structure's
rules about order and count are warnings in a draft and errors once the plan
is accepted. A seal shows a change; it does not prove anyone said yes.

## Changing a plan

Write only the fields you mean to change, and never rewrite the file whole: a
rewrite drops what the person accepted. To cut a beat, remove it and add its
id to `retired`, so no later beat reuses it and no file citing it passes.
Never renumber.

`check` fails an accepted record with no seal (it was marked by hand) and one
that changed since its seal, with "changed since accepted", and nothing sets
it back for you. Show the person the change, and after their yes run `accept`
on that record again; it prints "accepted again: changed since <date>". Or
set it to `proposed` (the plan to `draft`) and go back through its stop. A
contract accepted again, a different pick, or a pick removed breaks the
plan's seal too, so the plan is accepted again after the same yes:
`accept "P" contract plan`.

## What a pass means

A passing `check` ends on `Narrative plan shape check passed.`, and a `cover`
in which every beat is served, or left out with a reason, on `Narrative plan
shape and beat coverage checks passed.` Neither says the piece is good:
`honesty.md` has what a pass does not cover.
