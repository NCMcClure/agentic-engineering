# Choosing a move

A camera move is a claim about where the viewer should look. Chosen because it looks expensive, it pulls attention to the camera and away from the beat. So start from what the beat has to do for the viewer, and only then pick a recipe.

`P` below is the route's `P`. The catalog owns each recipe's facts, so they are not repeated here:

```
P camera list
P camera show <id>
```

`show` prints a recipe's parameters with their ranges, what it expresses, what it pairs with, and its misuse. Read all three sentences before a recipe goes into `shots.json`: the misuse is usually the mistake about to be made.

## Start from the job

Name the beat's job, then look among the recipes beside it.

| The beat must | Look among | Because |
| --- | --- | --- |
| **reveal** what the viewer did not have | `reveal-slide`, `reveal-tilt`, `pull-out`, `crane-up`, `rack-focus` | the move withholds the subject, and its last frame gives it |
| **hold attention** on one thing | `lock-off`, `drift`, `push-in`, `zoom` | the frame stays on the subject, and any motion only narrows toward it |
| **connect** two things | `pan`, `truck`, `rack-focus`, `whip-pan` | one unbroken shot says they belong together; a cut only says one came next |
| show **scale** | `tilt`, `pedestal`, `crane-up`, `crane-down`, `pull-out` | size reads from how far the frame travels to take the thing in |
| travel **with** a subject | `follow`, `lead`, `truck`, `arc` | the viewer shares the journey, or watches a face on it |
| **release**, or end | `pull-out`, `crane-up`, `lock-off` | distance and stillness let the viewer step back |
| **unsettle** | `roll`, `dolly-zoom`, `crash-zoom`, `handheld`, `orbit` | each breaks something the viewer trusts: the horizon, perspective, the tripod |

A beat with no job in this table usually wants `lock-off`. Stillness is a choice, not a missing move: a composed frame that holds lets the subject do the acting, and makes the next move mean something. When every shot moves, no move can say "this one matters".

When two recipes fit, take the plainer one. Then pass the shot's own numbers (`--params distance=0.4`): a default is a typical value, and this subject is not typical.

## Easing: how a move starts and lands

A recipe's layers name an easing from the catalog's `easings`. To change one, copy the recipe under an id of your own, edit it, then `camera save` and `camera pin` it. An edit made straight in a pin shows as `local` in `camera status`, which then fails.

| Easing | Feels like |
| --- | --- |
| `linear` | a machine at constant speed. Right for a move already under way at the cut, wrong for one that starts or ends in shot |
| `ease-in`, `ease-out` | weight at one end: gathering speed out of rest, or arriving and stopping |
| `ease-in-out`, `soft` | a rig with mass, run by a person. The default for a move that starts and ends in shot; `soft` is the gentler |
| `s-curve` | a long settle at both ends and a quick middle: deliberate, a little ceremonial |
| `expo-in`, `expo-out`, `expo-in-out` | a held breath then a rush, or a rush that takes long to die. Graphic, not physical |
| `overshoot` | runs past its mark and comes back, like a head with inertia |
| `anticipate` | backs off before it goes, like a wind-up |
| `whip` | nearly all the travel in the middle: the shape of a whip-pan |
| `hold` | no motion until the next key: a step |

Match the easing to the cut. A move that eases to rest and is cut away from at once reads as hesitation: hold the landing for a beat, or cut while it still moves.

## Layers

`handheld` and `settle` are layers: they add onto a base move and are not shots of their own. Handheld adds seeded shake, so one seed gives the same shake in both tools. Settle runs the last segment past its mark and eases back. `camera resolve` has no flag that lays one recipe onto another, so add the layer to the `layers` of a recipe of your own, as `camera-format.md` beside this file describes, then save and pin it. One settled arrival gives a film weight; a settle on every move makes it rubbery.

## Misuse that holds for every move

- **A move with no destination.** The last frame must be a composition in its own right, so sample the end time and see where the subject lands before rendering.
- **A second dolly-zoom.** A signature move works once a film; the second time it is a trick the viewer has seen. The same holds for `crash-zoom`.
- **A move over text.** Motion or shake under a title, a screen or a label costs the reading. Hold the frame while words are up.
- **Speed that reads as judder.** At 24 frames a second a fast pan strobes. Slow it, shorten its angle, or make it a `whip-pan` with motion blur, and judge it only from a render that has the blur.
- **A move against the cut.** Travel that opposes the screen direction the last shot set up flips the geography; `composition.md` has the rule.
