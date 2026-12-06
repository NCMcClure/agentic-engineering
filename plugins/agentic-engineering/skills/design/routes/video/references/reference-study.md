# The reference study

A study turns a clip you admire into a camera move you can reuse: it measures what the camera did, fits eased curves, and writes a recipe in the neutral format. It also says what it could not recover, because a recipe that hides a guess moves a shot for a reason nobody can find later. `W` below is `../..` from the directory this file is in: the area's own directory. `P` is `node "W/scripts/pl.mjs"`.

## Run it on one shot at a time

```bash
P study "<clip>" --cuts-only
P study "<clip>" --segment 2 --hfov 40 --subject-distance 3 --name slow-push
```

- **Find the cuts first.** `--cuts-only` prints the cuts, the shot lengths, cuts a minute, and the mean and median shot, then stops. A move lives between two cuts.
- **Study one shot.** `--segment N` picks it. Without it every shot is studied, which is slow: the flow is pure JavaScript, and a minute of video takes minutes.
- **Start small.** The defaults analyse at 480 px, every second frame. Lower `--size` or raise `--every` for a first look. Use `--every 1` when the shot shakes or whips, because motion between analysed frames is never seen.
- **Give the lens and the distance only when you know them.** `--hfov` (or `--focal` with `--sensor`) and `--subject-distance` are the only way degrees and metres enter. A wrong assumption reads as a measurement later.
- **A clip** is a video file (needs ffmpeg), a folder of PNG frames (needs nothing; give `--rate`), or a shot's clip with `--shot`.

It writes `study.json`, a sheet `study.png`, and `segments/<n>.recipe.json` under `runs/study/<clip>/` in the state folder. Exit 0 is done, 1 means no shot gave a recipe, 2 is usage or environment.

## The method, in plain words

1. **Cuts.** The brightness of a 4 by 4 grid jumps at a cut. A jump is kept only when no camera motion explains the new frame, so a whip is not a cut. A dissolve or fade is a soft cut, and its blended frames belong to neither shot.
2. **Motion.** Per pair of frames, the shift, turn and growth of the picture that most of the frame agrees on. Whatever moves its own way is weighted out, so a walking subject does not drag the camera with it.
3. **Parallax.** What is left over, on a 3 by 3 grid. A part of the frame that keeps moving at its own multiple of the camera's motion is at another depth.
4. **Curves.** The rates add up to pan, tilt, roll and zoom over time. Each gets one cubic bezier, split into at most four pieces when one misses by more than 4 percent, and named when a catalog easing fits as well.
5. **Kind.** Lock-off, pan, tilt, roll, zoom, push or pull, truck or pedestal, handheld, whip, or several at once.

## What it recovers, and what it cannot

| Recovered | Not recovered |
| --- | --- |
| Roll in degrees | Absolute distance |
| Zoom ratio | Focal length |
| Timing and easing shape | Speed in metres a second |
| The kind of move | Zoom versus dolly, pan versus truck, with no parallax |
| Shake amplitude and frequency | Anything faster than the flow follows |
| Cut rhythm | Composition |
| Pan and tilt in frame-widths; degrees only with a field of view | |

A flat, distant or untextured scene has no parallax, so a zoom looks like a dolly and a pan like a truck. The recipe is then written as the zoom or the turn, and says it chose. A frame with too little texture is "not measured" and gives no recipe; it is never reported as still.

## Read the uncertainty before the numbers

Open the recipe's `learned` block first.

- **`recovered`**: one entry per component, each with a `confidence` from 0 to 1. `ambiguous: true` means the kind was a choice, not a finding. `underestimated: true` means part of the move outran the flow, so the true extent is larger.
- **`assumed`**: the field of view and subject distance you gave. When one is `null`, the recipe's degrees or metres are for its own 35 mm lens and 4 m subject: they reproduce the picture's motion, not the reference camera.
- **`cannot`**: what this study could not tell, in sentences. Read every line, and do not build on a number it names.
- **`fit`**: `rmse` and `maxError` as shares of the move, and how many pieces the curve took. A large error means the easing is a sketch.

Then open `study.png`: arrows show the fitted motion, and each curve is drawn measured in ink and fitted in yellow. A metric is not a verdict, so when the arrows disagree with the clip, trust the clip.

## Keep it

`P camera save <recipe file>` puts a learned recipe in your personal library, `learned` block and all. `P camera pin <id>` copies it into the repo, so a shot resolves from the pinned copy and no later study can move it. Rewrite `expresses`, `pairs` and `misuse` before saving: the study fills them with "not judged", because it measures motion and cannot know what a move is for.

## A shooting style

A style groups learned recipes from one source with its composition habits: where the subject sits, headroom, how a move starts and lands. The study does not produce habits. A person or an agent looks at the contact sheets and writes them down, each recorded as `observed`, never `measured`, so nobody later mistakes a way of seeing for a number.
