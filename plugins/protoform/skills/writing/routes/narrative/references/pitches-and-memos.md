# Pitches and memos

Read this when the plan's `kind` is `pitch`, `memo` or `update`: a pitch for
money or a yes, a strategy memo, a six-page narrative memo, or an update to
people who run the work. What these share is a reader who decides, so the
plan is built for a decision and checked the way a skeptical senior reader
would check it. Final lines go through the area's voice rules; this file is
about what the piece says and in what order.

`L` below is the plugin's `lib` folder and `P` the plan's folder, as the
route declares them.

## Pick the structure

| Piece | `structure` | Why | Typical `limits` |
|---|---|---|---|
| Executive update | `answer-first` | the reader wants the verdict and the ask before the detail | `words`: 200 to 400 |
| Strategy memo | `answer-first` | the recommendation is the point; the support makes it safe to accept | `pages`: 1 to 2 |
| Six-page memo | `answer-first` | the room reads it in silence and argues from it | `pages`: 6, appendix outside |
| Pitch | `contrast`, or `answer-first` for a reader who decides fast | `contrast` moves a reader who has not felt the problem | `slides` or `minutes` |

A held reveal is wrong for a reader who decides: they read the top, judge
whether the rest deserves their time, and resent a twist. So lead with the
conclusion, and put bad news there too, since bad news found on page four
reads as bad news hidden. This is Barbara Minto's pyramid in plan form: the
`answer` beat first, `support` beats under it, `evidence` under the support
it proves. When a pitch takes `contrast`, which opens on `what-is`, name the
ask in that first beat's `telling` anyway; the checker governs the order of
functions, not what a sentence mentions.

## What each owes its reader

- **Update:** the status in the `answer` beat, any slip in the same
  sentence, and one `ask` with an owner and a date.
- **Strategy memo:** the recommendation, the options turned down and why,
  and the cost. Unseen alternatives read as alternatives never weighed.
- **Six-page memo:** the claim, reasoning a reader can attack, and goals
  with numbers, in prose, after Amazon's narrative memo.
- **Pitch:** the problem in the reader's terms, why now, the proof, and the
  ask with its size.

## Bind every proof to a claim

Every number, quote or customer fact is a `claims[]` entry with a source,
and the beat that uses it lists the id. An `evidence` beat with no claim
fails once accepted, because proof that cannot name its origin is opinion. A
fact you cannot source yet is a claim with `needs-source`, never a sentence
that hides the gap.

## The premortem beat

Assume the plan the piece argues for failed a year later. Write the likeliest
reason as a `risk` beat, with what would show it early and what you would do.
Gary Klein's premortem asks for a cause, not a probability, and a reader who
decides trusts a memo that names its own weak point.

## Margin questions, before drafting

Read the beat summaries alone, in order, as the most senior reader. Beside
each, write the question they would put in the margin ("compared to what?",
"who owns this?"). Each question is answered by a beat's `telling` or a
claim, or becomes a beat, or becomes the `risk`. Do this before the person
sees the beat plan; a question found after drafting costs a rewrite.

## Checks

- Shape: `node "L/narrative-plan.mjs" check "P"`, then `cover "P" "P/draft.md"`
  in the same form once drafted.
- Page limit: memo prose runs about 500 words a page. Count the clean draft
  (`clean "P/draft.md"`, then a word count) against `contract.limits`
  `pages` times 500, or render and count pages when it will be printed. Over
  the limit means a beat goes, not a smaller font.
- Ask: does the first beat state the conclusion? Is any bad news below the
  first screen? Does every margin question have a home?
