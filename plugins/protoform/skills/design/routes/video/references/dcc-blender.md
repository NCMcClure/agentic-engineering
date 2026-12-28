# A move in Blender

`P` and `W` below are the route's. `P camera` turns a move into Blender's keys in Node and hands them to the Blender script under `W/scripts/dcc/`, which only applies them and reads values back. The script runs from the plugin by path. Never copy it into a repo: it holds no project state, and a copy goes stale.

## Run it

```text
P camera apply move.json --tool blender --blend shots.blend --scene S010 --camera S010Cam
P camera render move.json --tool blender --blend shots.blend --scene S010 --camera S010Cam --shot film__s010 --quality preview
```

- Set `PL_BLENDER` when `blender` is not on `PATH`. Without either, the command exits 2 and names the variable.
- Blender starts in the background with factory start-up, on purpose: new-key interpolation and handle type are preferences, and a result must not depend on them.
- Trust the result file, not the exit code or stdout. No result file means the run failed.
- `apply` reads every frame back through the evaluated dependency graph and verifies it. Exit 1 means a channel is out of tolerance: read which one before rendering.

## What apply changes in the file

`apply` writes into the person's .blend and saves it. A .blend that does not exist yet is made. In a file that already holds the names you give, a reuse changes exactly this:

- **The scene** (`--scene`): its frame rate, its frame range, and its active camera, which becomes this camera. The result warns when the active camera was another one.
- **The camera** (`--camera`): its animation is cleared and its parent removed, its rotation mode and delta rotation are reset, and its projection (perspective), sensor size, sensor fit and depth-of-field switch are set.
- **Actions** named `<camera>Move` and `<camera>AimMove` are removed and built again. A move with roll also makes or reuses an empty, `<camera>_Aim`.

Without `--replace`, `apply` refuses, and changes and saves nothing, when the camera already has animation or a parent, or when the scene's frame rate or frame range would change. The result's error says which. A camera an earlier `apply` keyed counts too, so re-applying to your own shot camera needs `--replace`. Before using `--replace` on a scene or camera the person made, ask them, or give `--scene` and `--camera` names of their own. An object of the camera's name that is not a camera is refused whatever the flag.

## What Node decides for you

- **Rotation.** A move with no roll keys the camera itself; a move with any roll keys an aim empty and makes the camera its child. Both keep one curve per neutral channel, so a bezier carries over unchanged and yaw stays unwrapped.
- **Units and time.** Metres stay metres, degrees become radians, and frame 1 is t = 0. A rate such as 23.976 is stored as a whole `fps` with an `fps_base`.
- **Tolerances.** `verify` allows the larger of an absolute tolerance (position and focus 1e-5 m, angles 1e-4 degrees, focal 1e-3 mm, aperture 1e-6) and eight steps of single precision at the channel's size, since Blender stores every value as a 32-bit float.
- **A zero-length handle** is stored a thousandth of a frame out, so a segment that starts dead flat is off by a few ten-thousandths of a millimetre of focal length. The result's warnings name any segment that has one.

## Previews and finals

- Preview with Workbench straight to H.264: about 4 seconds for a 4-second move, enough to judge framing and timing. It lands at `<shot>/<source>.mp4`.
- Pass `--dof` or `--motion-blur` when the shot needs either. Workbench draws neither, so the preview moves to EEVEE at one sample.
- Finals are an image sequence written frame by frame to `<shot>/frames/<source>/000000.png` upward: a stopped render keeps its finished frames.
- The job pins engine, samples, device, seed, denoiser and resolution, so a file's defaults never change the picture. Workbench, EEVEE and Cycles on the CPU repeat bit for bit; Cycles on a GPU differs by a level or two of 255, and `--deterministic` forces it onto the CPU.
- `--engine cycles --device gpu` picks the GPU type by platform: OptiX on Windows and Linux, which is what was measured, and Metal on macOS, which was not.

## What it cannot do

- Viewport renders: background mode has no OpenGL context.
- Keyed field of view: only focal length animates, and a linear change of one is not linear in the other.
- The bundled camera rigs add-on: it is not in this build. Rigs compile to plain keys in Node, so no constraint or noise modifier is used.
- Carry a bezier to another tool: FBX, USD and Alembic write one sample per frame.

## Measured on

The calls this script makes were measured on Blender 5.2.2 LTS on Windows 11, one by one, by a probe. Nothing was measured on macOS or Linux, or on 5.0, and the script warns on any other build. The script itself has not yet run in Blender, so treat the first apply as a test, and report a failure with its trace instead of working around it.
