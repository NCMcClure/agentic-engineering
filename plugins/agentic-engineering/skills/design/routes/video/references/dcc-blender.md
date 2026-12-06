# A move in Blender

`W` below is `../..` from the directory this file is in: the area's own directory. `pl.mjs camera` turns a move into Blender's keys in Node (`W/scripts/lib/camera-native.mjs`) and hands them to `W/scripts/dcc/camera_blender.py`, which only applies them and reads values back. Run the script from the plugin by path. Never copy it into a repo: it holds no project state, and a copy goes stale.

## Run it

```text
node "W/scripts/pl.mjs" camera apply move.json --tool blender --blend shots.blend --scene S010 --camera S010Cam
node "W/scripts/pl.mjs" camera render move.json --tool blender --blend shots.blend --scene S010 --camera S010Cam --shot film__s010 --quality preview
```

- Set `PL_BLENDER` when `blender` is not on `PATH`. Without either, the command exits 2 and names the variable.
- Blender starts from an argument array as `blender --background --factory-startup <file.blend> --python-exit-code 1 --python <script> -- --job J --result R`. The flag and the .blend come before `--python`: after it the flag is too late, and the script runs on the empty start-up scene.
- Factory start-up is deliberate: new-key interpolation and handle type are preferences, and a result must not depend on them.
- Trust the result file, not the exit code or stdout. Blender exits 0 when a script raises unless told otherwise. No result file means the run failed.
- `apply` reads every frame back through the evaluated dependency graph and verifies it. Exit 1 means a channel is out of tolerance: read which one before rendering.

## What the script makes

- The scene and camera the job names, reused when they exist, with the sensor set, fit `HORIZONTAL`, and depth of field on. An object of that name that is not a camera is refused, never taken over.
- One action, `<camera>Move`, built through slots: an `OBJECT` slot for the camera and a `CAMERA` slot for its data, one layer, one keyframe strip, a channel bag per slot. The older flat curve list is gone, so the script refuses anything below 5.0.
- Every key with free handles in frame and value units, then the .blend saved. A .blend that does not exist yet is made.
- The camera's earlier move is removed first, so nothing of it plays under the new one.

## Rotation forms

Blender has no Euler mode for the neutral rotation, so the conversion picks a form.

| Form | When | What is keyed | Matrix error |
| --- | --- | --- | --- |
| A | roll is zero throughout | the camera, mode `XYZ`: `(90 deg + pitch, 0, yaw)` | 1.2e-07 |
| C | any roll | an aim empty `<camera>_Aim`, mode `YXZ`: `(pitch, -roll, yaw)` and the location, in its own action `<camera>AimMove`; the camera is its child at `(90 deg, 0, 0)` | 2.4e-07 |

Do not use form A with roll (error 0.08 to 0.98), and do not swap form C for a delta rotation, which is applied on the outside (error 1.94). Both forms keep one curve per neutral channel, so a bezier carries over unchanged and yaw stays unwrapped: 720 degrees reads back as 720.

## Conversion

| Neutral | Blender |
| --- | --- |
| `x`, `y`, `z` (m) | `location`, unchanged |
| `yaw`, `pitch`, `roll` (deg) | radians, in form A or C |
| `focal` (mm), `focus` (m), `aperture` | `lens`, `dof.focus_distance`, `dof.aperture_fstop` |
| time `t` | `frame = frameStart + t x fps / fps_base`; frame 1 is t = 0 |
| fps `[24000, 1001]` | `fps` 24, `fps_base` 1.001, since `fps` is a whole number |
| a bezier `[x1, y1, x2, y2]` | free handles at `(f0 + x1 df, v0 + y1 dv)` and `(f0 + x2 df, v0 + y2 dv)` |
| `hold`, `linear` | `CONSTANT`, `LINEAR` on the key that starts the segment |

Verify tolerances: position 1e-5 m, angles 1e-4 degrees, focal 1e-3 mm, focus 1e-5 m, aperture 1e-6. Values are 32-bit floats, which is where the measured errors come from.

A zero-length handle is stored a thousandth of a frame out, so a segment that starts dead flat, such as `[0, 0, 0.58, 1]`, is off by up to 2.1e-4 mm of focal length on the acceptance move. The result's warnings name any segment that has one.

## Previews and finals

- Preview with Workbench straight to H.264: about 4 seconds for a 4-second move, enough to judge framing and timing. It lands at `<shot>/<source>.mp4`.
- Pass `--dof` or `--motion-blur` when the shot needs either. Workbench draws neither, so the preview moves to EEVEE at one sample.
- Finals are an image sequence written frame by frame to `<shot>/frames/<source>/000000.png` upward: a stopped render keeps its finished frames, and frames compare one by one.
- The job pins engine, samples, device, seed, denoiser and resolution, because each changes the picture and a file's defaults must not.

## Determinism

Workbench and EEVEE repeat bit for bit. So does Cycles on the CPU with a fixed seed and no animated seed, at any thread count. Cycles on a GPU differs by one or two levels of 255 in a few pixels, so compare it with a tolerance. `--deterministic` forces Cycles onto the CPU.

## What it cannot do

- Viewport renders: background mode has no OpenGL context.
- Keyed field of view: only focal length animates, and a linear change of one is not linear in the other.
- The bundled camera rigs add-on: it is not in this build. Rigs compile to plain keys in Node, so no constraint or noise modifier is used.
- Carry a bezier to another tool: FBX, USD and Alembic write one sample per frame.

## Measured on

Blender 5.2.2 LTS on Windows 11. Nothing was measured on macOS or Linux, or on 5.0. The script warns on any other build: read the verify result and look at the first render.
