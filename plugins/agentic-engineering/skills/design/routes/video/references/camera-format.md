# The neutral camera-move format

One move format feeds Blender, Unreal and the frame checks, so a move is written once and judged before it renders. `W` below is `../..` from the directory this file is in: the area's own directory. The math is `W/scripts/lib/camera.mjs`, pure functions with no I/O, so every number here can be checked with neither tool installed. The shipped recipes are `W/assets/camera/catalog.json`.

## Convention

Right-handed, Z up, metres, degrees, seconds from 0. At zero rotation the camera looks along +Y with +Z up and +X to its right. World rotation is `R = Rz(yaw) . Rx(pitch) . Ry(-roll)`, and its columns are the camera's right, forward and up. `basis(yaw, pitch, roll)` returns them.

Read the signs from vectors, not sentences, because the probes found that a sentence about roll can be read two ways:

| Rotation, +10 from zero | Result |
| --- | --- |
| yaw | forward (-0.1736, 0.9848, 0): turns to its left, counter-clockwise seen from above |
| pitch | forward (0, 0.9848, 0.1736): looks up |
| roll | up (-0.1736, 0, 0.9848), right (0.9848, 0, 0.1736) |

For roll, both sentences are true at once. The body: the camera's right side rises. The picture: a level horizon appears turned clockwise, higher on the left. Both probes rendered this reading.

Keep yaw unwrapped. A move may run past 180 and past a full turn, and both tools keep the keyed value; wrapping it would send the camera the short way round.

## A move

```json
{ "schema": 1, "kind": "move", "name": "acceptance", "fps": [24, 1], "duration": 4, "sensor": [36, 20.25],
  "channels": {
    "x": 0, "z": 1.6, "pitch": -2, "roll": 0, "aperture": 2.8,
    "y":     { "keys": [{ "t": 0, "v": -6, "out": { "bezier": [0.42, 0, 0.58, 1] } }, { "t": 4, "v": -2.5 }] },
    "yaw":   { "keys": [{ "t": 0, "v": 0, "out": "linear" }, { "t": 4, "v": 8 }] },
    "focal": { "keys": [{ "t": 0, "v": 35, "out": "linear" }, { "t": 2, "v": 35, "out": { "bezier": [0, 0, 0.58, 1] } }, { "t": 4, "v": 50 }] },
    "focus": { "keys": [{ "t": 0, "v": 6, "out": "ease-in-out" }, { "t": 4, "v": 2.5 }] } } }
```

Blender 5.2.2 and Unreal 5.8.3 both reproduced this acceptance move: at t = 1 s, y is -5.5479332413343805; at 3 s, focal is 45.26964781141191.

- **Fields.** `fps` is `[numerator, denominator]` so 23.976 stays exact as `[24000, 1001]`. `duration` is positive seconds; the move renders `round(duration x fps) + 1` frames, both ends included. `sensor` is `[width, height]` in mm and static in schema 1. Optional: `motionBlur`, `rig`, and `source` (the recipe and parameters that made it). Any other field is an error, so a typo cannot pass silently.
- **Channels.** `x y z` in metres, `yaw pitch roll` in degrees, `focal` in mm, `focus` in metres, `aperture` as an f-stop. Give all nine, unless a rig writes one.
- **A channel** is a number, `{ "keys": [...] }`, or `{ "samples": { "step", "v" } }`: values at 0, step, 2 step and so on, read as linear keys. Samples are what a rig compiles to.
- **Keys** run in strictly rising time within 0..duration. Before the first key and after the last the value holds.
- **`out`** shapes the segment that starts at its key: `"hold"`, `"linear"` (the default), an easing name, or `{ "bezier": [x1, y1, x2, y2] }` in normalised time and value. Keep x1 and x2 within 0..1, because both tools refuse or bend a handle outside its segment; y is free, so overshoot works. The easing names and their control points are the catalog's `easings`; `expandEasing(name)` turns one into a bezier.
- **`hfov`** is `2 atan(sensorWidth / (2 focal))`; `sample(move, t)` returns it with every channel. The picture is taken to have the sensor's aspect.

## Rigs

A move's `rig` is a list of entries, each `{ "type": ... }`. `compileRigs(move)` runs them in list order over the move's own channels at every sample (one frame, or a quarter frame with `motionBlur`) and returns the move with each written channel as samples and no `rig`. Compile in Node, because the tools' own rails, shakes and noise modifiers were found broken or partial.

| Type | Fields | Writes |
| --- | --- | --- |
| `orbit` | `target`, `radius`, `height` (above target), `start` and `sweep` (deg), `ease` | x y z yaw pitch; looks at the target |
| `path` | `points`, `u` (a channel, 0..1 of the length, even in distance; default linear), `aim` (`"tangent"` or a point) | x y z, and yaw pitch when aimed |
| `crane` | `base`, and channels `arm`, `swing` (deg), `boom` (deg, positive raises), `aim` (a point) | x y z, and yaw pitch when aimed |
| `follow` | `subject` (a point or a track `{ x, y, z }`), `offset`, `lag` (s), `aim: "subject"` | x y z, and yaw pitch when aimed |
| `lookAt` | `target` (a point or a track) | yaw pitch |
| `handheld` | `seed`, `amplitude` (deg; roll gets half), `frequency` (Hz), `octaves`, `position` (m) | adds onto yaw pitch roll, and x y z when `position` is set |

Orbit angle 0 puts the camera on the target's -Y side, and a positive sweep turns it counter-clockwise from above. An aimed yaw is taken nearest the previous sample's, so it never jumps a turn. Handheld is seeded noise centred on zero, so a seed gives the same shake everywhere.

## Recipes

A recipe is `kind: "recipe"` with `id`, `title`, and one plain sentence each for `expresses`, `pairs` and `misuse`. `params` maps a name to `default`, `min`, `max`, `unit` and `doc` (or `options`, a list of words). Every recipe declares `duration`. Values are numbers or `{ "param": "<name>" }`; there is no expression language, so a recipe reads the same to a person and a script.

`start: { distance, azimuth, elevation, lookAt: "subject" }` places the camera round the subject (defaults 4, 0, 0). `lens: { focal, aperture, focus }` sets the lens; focus `"subject"` (the default) keeps the subject sharp as the camera moves.

Each layer names a `form`: `static`, `translate` (camera `axis` forward, right or up with `distance` and a `direction` of 1 or -1, or `world` with `by`), `rotate` (yaw, pitch, roll deltas), `zoom` and `focus` (`from`, `to`), `dollyZoom`, `settle` (`amount`), or a rig form (`follow` takes `distance`, `height` and `side` relative to the subject's travel). Keyed forms take `ease` and an optional `span: [start, end]`.

`resolveRecipe(recipe, params, { fps, subject, sensor, onto })` returns a move. Keyed forms run first, in order, and give exact per-channel beziers; rig forms then run in order and give samples. Dolly-zoom moves along the line to the subject and scales focal with distance, so the subject keeps its width. Given `onto`, the layers add onto that move instead, which is how the two `layer: true` recipes, `handheld` and `settle`, are used; a layer marked `"when": "alone"` is skipped there.

Check framing before rendering: `project(move, t, point)` says where a world point lands (-1..1 across, 0..1 from the top left), its depth, and whether it is in front and in frame.

## Native conversions

The tables that turn this format into Unreal and Blender keys are in `dcc-unreal.md` and `dcc-blender.md` beside this file.
