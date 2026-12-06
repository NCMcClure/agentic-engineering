# Marketing copy

Read this when the plan's `kind` is `copy`: a landing page, a launch
announcement, a case study. Copy fails in a particular way: every line sounds
plausible and none of it could only be about this product. So the plan names
what each part of the page must make the reader believe, and every line is
tested against the product's real evidence. Final lines go through the area's
voice rules; this file is about the plan and the line test.

`L` below is the plugin's `lib` folder and `P` the plan's folder, as the
route declares them.

## Diagnose first

Before planning, say in one line which of three cases this is, with the
evidence:

- **Blank page:** nothing exists, or only generic filler. Plan in full.
- **A real voice already present:** some lines work. Plan only the units
  that fail the line test, and leave a passing line alone unless you can
  say why it should change; a change with no reason is a taste edit nobody
  asked for.
- **A point edit:** one headline or section. A light plan, or none.

Saying the diagnosis lets the person correct it before work starts.

## Map it onto the plan

| Piece | `structure` | Units as beats | Typical `limits` |
|---|---|---|---|
| Landing page | `contrast` | the reader's problem as `what-is`, the product's answer as `what-could-be`, the button as `call`, what they get as `reward` | `words`: 300 to 900 |
| Launch announcement | `answer-first` | what shipped and for whom as `answer`, then `support`, `evidence`, one `ask` | `words`: 400 to 700 |
| Case study | `answer-first` when the result leads, `contrast` when the reader must first see their own situation | the customer's before, the change, the result with numbers | `words`: 600 to 1,200 |

Split the page into named units (hero, problem, how it works, proof,
objections, call to action) and give each a beat whose `summary` says what
the unit must make the reader believe. Draft each unit under its
`<!-- beat: id -->` marker, so `cover` can show that every unit serves a beat
and every beat has a unit.

## The line test

Ask three questions of every line:

1. Can the reader picture it?
2. Could it be shown true or false?
3. Could a competitor print the same sentence?

Failing the first means abstract, the second puffery, the third category
filler: rewrite or cut. Most first headlines fail the third. The test is
Harry Dry's, from his three rules for copy.

## Decline what cannot be supported

When a line needs a claim the product cannot back ("the fastest", "trusted
by thousands"), do not write it and do not soften it into something vaguer.
Name the evidence that would unlock it ("a benchmark against the two named
competitors, with the method published", "the customer count from billing,
dated") and record the claim with `needs-source`. The person can supply the
evidence or drop the line; either way nothing invented ships. Dean Peters'
message house marks unsupported proof the same way.

## Write the announcement as if it shipped

Write the launch announcement first, dated the launch day, from the
customer's side: what they can now do, and why it matters to them. Amazon's
working-backwards press release does this to test the product before it is
built; here it tests the plan before the page is drafted. Then list five
questions a customer would ask on reading it ("does it work with what I
already use?", "what does it cost?", "what happens to my data?") and make
sure a beat answers each. An unanswered question is a missing unit.

## Checks

- `node "L/narrative-plan.mjs" check "P"`, then `cover "P" "P/draft.md"` in
  the same form once drafted.
- Before anything is published, `check "P" --require-sources`: a claim still
  marked `needs-source` is then an error, not a note.
- Ask: is the diagnosis stated? Does every customer question have a beat?
