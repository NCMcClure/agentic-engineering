# Data stories

Read this when the plan's `kind` is `data-story`: an analysis written up, a
metrics review, a dashboard with a narrative, a report built on numbers. The
risk in these is not dullness but distortion, since a story pulls the data
toward a cleaner shape than it has. Final lines go through the area's voice
rules; this file is about what the numbers are allowed to say.

`L` below is the plugin's `lib` folder and `P` the plan's folder, as the
route declares them.

## Map it onto the plan

- `structure`: `answer-first` for a reader who decides. The `answer` beat is
  the finding; `support` beats are the reasons it holds; `evidence` beats
  carry the numbers; a `risk` beat says what the data cannot show; one `ask`
  when the finding calls for a decision. Take `explainer` instead when the
  finding overturns a belief the reader holds, so the belief is the
  `misconception` and the finding is the `aha`.
- `contract.limits`: `pages` for a report, `slides` for a review deck,
  `words` for a written summary.

## The finding first

Put the finding in the first beat, with its size and direction, and leave
the method to a `context` beat or an appendix. A write-up told in the order
the analysis was done asks the reader to redo the work.

## Titles state the insight

A chart or section title says what to conclude ("Churn halved after the
onboarding change"), not what is plotted ("Churn by month"). Write each beat's
`summary` that way and it doubles as the title. Give each chart one accent
color, on the finding, and grey for the rest: a second accent is a second
claim the beat has not made. Cole Nussbaumer Knaflic's storytelling-with-data
method teaches this: start in grey, and spend color only on the point.

## Never smooth the data into an arc

When the trend is noisy, the result mixed, or the effect small, the plan says
so. Do not reach for `contrast` and its before-and-after shape on numbers
that did not move cleanly, and do not cut the quarter that breaks the line.
A reader who later finds the dropped point stops trusting every other
number.

## State what the data cannot show

Every data story has a `risk` beat: what the numbers do not establish
(cause, a population outside the sample, missing periods, a metric that
changed definition). A finding with stated limits can be acted on; one
without them gets discounted.

## One number, one claim

Each number is one `claims[]` entry, its `source` a `path:line` in the query
output or dataset, or a URL. Every beat that uses the number cites that id,
so a number appears in the piece only by way of its claim. Anthropic's
investment-banking deck check flags a figure that differs from one slide to
the next as a critical finding, and the same rule applies here: 41.8% in the chart and 42%
in the summary are two numbers unless the claim states the rounding.

## Checks

- `node "L/narrative-plan.mjs" check "P" --repo <repo>` resolves each
  `path:line` source: the file exists and holds that line.
- Search the clean draft for every number and match each against its claim's
  `text`. A number with no claim is either a new claim or a cut.
- Ask: does each title state an insight? Did any messy stretch get left out?
