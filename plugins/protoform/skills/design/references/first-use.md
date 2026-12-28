# First use: what the numbers mean

For an agent that has to understand or defend a first-use report. The routes say what to do (`journey`, `first-use`); this says what each number is, where each threshold came from, and what none of them can claim. The code is `scripts/lib/saliency.mjs`, `scripts/lib/attention.mjs`, `scripts/lib/journey.mjs` and `scripts/lib/first-use.mjs`, and where this page and the code disagree, the code is right and this page is a bug.

## The doctrine

Every UI is built for a visitor who arrives blind: no onboarding, no docs, nobody to ask. It gives them what they came for in the fewest steps, and it is never visually overstimulating, noisy, contradictory, or scattered. Each word of that sentence is a kind of finding:

| The doctrine says | The finding | What raised it |
| --- | --- | --- |
| overstimulating, scattered | `scattered` | too many strong looks: nothing clearly leads |
| noisy | `noisy` | too many edges for the screen's size |
| contradictory | `misled`, with `outcompeted` | readers chose another control, and the pixels show it louder: two things claiming the one job |
| the fewest steps | `detour` | the journey takes more steps than its budget |
| the thing to use, seen | `unnoticed` | no look reaches the target, and it holds less than its share of the map |
| the thing to use, not out-shouted | `outcompeted` | the target is reached late, faintly, or not at all though it holds its share |
| the screen's job, understood | `misread` | readers could not say what the screen is for |
| a target a person can hit | `small` | its smaller side is under the size minimum |

## The words

- **journey**: the path a first-time visitor should take, agreed with the person and kept in `.agents/perceptual/journeys/<name>.json`: who arrives, what they want, the moment they have the value, a budget of steps, and the steps.
- **step**: one thing the visitor must do, on one screen, with one thing. A scroll is a step.
- **target**: the thing a step uses, as a region of the shot or a box in 0..1 of the frame.
- **look**: a peak of the saliency model's attention order, numbered from 1. Look 1 is the map's maximum.
- **strong look**: a look at or above `strongShare` of look 1's strength.
- **reader**: a blind reader of one step's screen, the `agentic-engineering:first-timer` agent or a person who has never seen the product, told only what the visitor wants and knows.
- **walk**: the readers' pass over every step, from neutral copies of the pictures.
- **reach**: how many steps, from the first and without a break, more than `readerMiss` of readers found the target on.
- **looks to value**: the sum over the steps of the target's look number.
- **weakest step**: the step the scorecard names as the one to look at first.

## What pulls the eye

The model is Itti, Koch and Niebur (1998), "A model of saliency-based visual attention for rapid scene analysis" (IEEE PAMI 20(11)): feature maps of intensity, colour and orientation, centre-surround differences across a pyramid, a normalisation that rewards a map with one peak over a map with many, and winner-take-all with inhibition of return for the order of looks. Its tag is `ikn1998-lab-octave1/1`, recorded in every report. The adaptations, each for UI screenshots:

- **Working size.** The screenshot is brought to a long side of 512 px by area mean, never upscaled, so a retina capture and a 1x capture read alike.
- **Features.** Intensity is CIELAB L* / 100, and colour is CIELAB's two opponent axes, a* / 100 and b* / 100, in place of the paper's broadly tuned R, G, B, Y channels. Orientation is the Sobel gradient of L* steered to 0, 45, 90 and 135 degrees, `|gx cos t + gy sin t| / 8`, in place of Gabor filters.
- **Pyramid.** Seven levels; each is a Gaussian blur (sigma 1) then a 2 x 2 mean, which keeps the pyramid mirror symmetric where taking every other sample would not.
- **One octave finer.** Centres are levels 1 to 3 and surrounds 2 or 3 levels coarser, and the map is read at level 2 (the paper: centres 2 to 4, surrounds 3 or 4 coarser, map at level 4), because UI targets are small. The **map** is the working image over 4: 128 x 80 cells for a 16:10 screen.
- **Noise floor.** A centre-surround map whose raw maximum is under 0.02 is zeroed before N(), so noise on a flat screen is not stretched into a peak. When every map falls under it the screen is `flat`: no looks, every share 0, and no pixel finding.
- **N().** The map scaled to 0..1, times `(1 - m)^2`, where `m` is the mean of its local maxima other than the global one, at or above 0.1 of the range. Local maxima are a strict 3 x 3 comparison with ties broken by index, so a plateau counts once.
- **Smoothing.** The summed map is smoothed by one cell (sigma 1) and scaled to 0..1 before the order is read.
- **Inhibition of return, object-wide.** After each look the model zeroes a disc of radius 1/12 of the map's short side, and the attended proto-object: the connected cells at or above half the winner, and the skirt below them as far as it keeps falling. This follows Walther and Koch (2006), "Modeling attention to salient proto-objects" (Neural Networks 19), in place of the paper's disc alone, so a button wider than the disc is one look and its halo is not the next.
- **Order.** At most 8 looks; it stops at a peak under 0.1 of look 1.

**Clutter** is edge density: the share of pixels at the working size that are thin edges of L* / 100 (Sobel on a 1 px blur, a gradient over 0.015 kept where it peaks along its axis). Mack and Oliva (2004) used edge density as a measure of visual complexity, and it is among the clutter measures Rosenholtz, Li and Nakano (2007), "Measuring visual clutter" (Journal of Vision 7(2)), evaluate against people's rankings.

**The upgrades not taken.** Feature congestion and subband entropy, the other two measures of Rosenholtz, Li and Nakano, need a multi-scale decomposition of colour, contrast and orientation and a calibration this repo has not done; edge density is one pass and already separates the calibration screens. Spectral residual (Hou and Zhang 2007) is fast, but in its published form it reads a greyscale image some 64 px across: it throws away colour, the thing that most often makes a button stand out on a UI, and at that size a small target is a few pixels. A model trained on eye-tracking data would predict looks better, and needs weights and a runtime this plugin does not ship.

## The metrics

Per step, from `attention.<source>.json` and the report:

- **look strength**: a look's map value over look 1's. `strong` counts the looks with strength at or above `strongShare`.
- **edgeDensity**: edge pixels over all pixels at the working size.
- **target areaShare**: the box's area, `(x1 - x0)(y1 - y0)`, in 0..1 of the frame.
- **target share**: the map's sum inside the box (whole cells, rounded to the nearest cell edge) over the map's sum.
- **target pull**: `share / areaShare`. 1 is parity: the target holds exactly its area's part of what pulls the eye.
- **target rank**: the number of the first look that lands in the box grown on each side by half the inhibition radius (the slack of a look that lands on a control's edge); null when none does.
- **target strength**: the map's maximum inside the box over the map's maximum.
- **competitors**: the looks before the target's rank, each with the region that holds it; every look when the target is not reached.
- **cssSize**: the box times the shot's `meta.viewport`, rounded, in CSS px; absent, with a note, when the shot has no viewport, and always for a step given as an `image`.

Per reader, against the step:

- **hit**: the reader's `label` is the step's `label` (lowercased, punctuation and extra spaces dropped; equal, or one holds the other and the shorter is 3 characters or more), or their `point` is inside the target box grown by `hitPad` of the frame. **none**: they said `nothing`, or gave neither a label nor a point. Else **miss**, with the region their point is on.
- **hitRate**: hits over readers.
- **purposeShare**: over readers, 1 for a `purposeMatch` of `yes`, 0.5 for `partly`, 0 for `no`. One reader who is `partly` right is a share of 0.5, which is a `misread`.

Per journey, the scorecard:

- **steps**, **budget**, and **readers** (the most readers on any step).
- **reach**: the leading steps whose `hitRate` is over `readerMiss`; null with no readers.
- **looksToValue**: the sum of each target's rank, an unreached target counting as the step's number of looks plus 1. Its floor is the number of steps: every target look 1.
- **weakest**: the step with the most reader findings (tiers 1 and 2); with none anywhere, the most findings of any kind. A tie goes to the worse target rank, an unreached target worst, then the earlier step.
- **findings**: a count by kind.

## The findings

| Kind | Raised when | From |
| --- | --- | --- |
| `misled` | `hitRate <= readerMiss` | readers |
| `misread` | `purposeShare <= readerMiss` | readers |
| `unnoticed` | no look reaches the target, and `pull < pullMin` | pixels |
| `outcompeted` | `rank > rankMax`; or no look reaches it though `pull >= pullMin`; or `rank > 1` with `strength < strengthMin` | pixels |
| `scattered` | `strong > strongMax` | pixels |
| `noisy` | `edgeDensity > edgeDensityMax` | pixels |
| `small` | the smaller side of `cssSize` is under `targetMinCss` | pixels |
| `detour` | the journey's steps are more than `budget.steps` | the journey |

A flat screen raises no pixel finding. Each finding carries one sentence of evidence with its numbers, and the step's attention sheet.

**Ranking.** Tier 1 is a reader finding on a step that also has a pixel finding: the readers and the pixels agree. Tier 2 is a reader finding alone, and a detour. Tier 3 is a pixel finding alone. Within a tier, step order, then the order of the table above.

## The thresholds

| Key | Default | Provenance |
| --- | --- | --- |
| `strongShare` | 0.7 | calibrated on the repo's 17 real screens: 0.5 filled the 8-look cap on dense pages |
| `strongMax` | 3 | calibrated: flags dense dashboards and equal tiles, leaves docs and forms alone |
| `edgeDensityMax` | 0.085 | calibrated: real screens span 0.031 to 0.089, dense composites 0.077 to 0.120 |
| `rankMax` | 3 | heuristic: the target among the first three looks |
| `strengthMin` | 0.18 | heuristic, set between two fixtures at 320, 640 and 1440 px: a faint button beside a loud block (0.11 to 0.12) and a quiet tile beside a loud one (0.25 to 0.45). Not checked on real screens |
| `pullMin` | 1 | by definition: parity, the target's area's share of the map |
| `targetMinCss` | 24 | WCAG 2.2 SC 2.5.8, Target Size (Minimum), in CSS px |
| `hitPad` | 0.04 | heuristic: a reader's point this share of the frame off the box still counts |
| `readerMiss` | 0.5 | heuristic: at or under half the readers is a finding |

A project overrides any of them in `.agents/perceptual/config.json` under `firstUse.thresholds`, as `"firstUse": { "thresholds": { "strongMax": 4 } }`. A key that is not a threshold, or a value that is not a finite number, is ignored and named in the report's notes. The `attention` command reads `strongShare` from the same place, so a screen's `strong` is the same count in either command.

Every report records the thresholds in force, the model tag and the journey's hash (sha256 of its canonical JSON). The deltas against an earlier run note a change in any of the three, because the two runs may then compare unlike things.

## What the numbers can claim, and what they cannot

They can say:

- whether the target is among the strongest low-level contrasts on its screen, and how strong beside look 1;
- what out-shouts it, by look and by region;
- how busy the screen is by its edges, and how many things compete to lead;
- whether a blind reader, told only the goal, went for it and said what the screen is for;
- how each of those moved between two runs of the same screen.

They cannot say:

- where people actually look. The model is bottom-up contrast; nobody's eyes were tracked.
- anything about meaning: words, faces, icons, a convention the visitor already knows (a search box at the top), or the goal-driven search a person with a task does.
- what a naive person thinks. The reader is a model that has read the internet, knows how most apps work, and is one noisy sample per step; three readers are a smaller noise, not a crowd.

So a finding is a prompt to look, not a verdict: open the sheet and decide. The defensible quantity is the delta between runs of the same screen under the same model, thresholds and journey.

## Why there is no single score

An intuitiveness score would add rank, pull, clutter, reach and purpose into one number, and every weight in that sum would be invented. The report keeps them apart: the scorecard's few numbers, each with its meaning, and a ranked list of findings, each with its evidence and its picture.
