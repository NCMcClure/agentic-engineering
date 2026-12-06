# A move in Unreal

`W` below is `../..` from the directory this file is in: the area's own directory. `pl.mjs camera` turns a move into Sequencer keys in Node (`W/scripts/lib/camera-native.mjs`) and hands them to `W/scripts/dcc/camera_unreal.py`, which only applies them and reads values back. Run the script from the plugin by path and never copy it into a project. It is the only route to exact curves: weighted tangents are set in editor Python, and no MCP tool sets them.

## Which situation you are in

Ask whether the editor is open on the project, then read your own tool list.

| Situation | How to tell | What to do |
| --- | --- | --- |
| Editor closed | no editor is running on the project | `camera apply ... --uproject FILE`. Exact, about 10 s a step. The default. |
| Open, with a tool that runs an editor Python file | the MCP server lists one (a project's own: no engine toolset has one) | `camera apply ... --print-job`, make the call it prints, then `camera verify`. Fastest. |
| Open, stock toolsets only | no such tool | Offer in order: close the editor; the console box, on the person's yes; auto-tangent keys, with the loss stated. |

**Closed.** Set `PL_UNREAL` to `UnrealEditor-Cmd` when it is not on `PATH`. Node runs `<uproject> -run=pythonscript -script="<file> --job J --result R" -unattended -nosplash -nullrdr -stdout -FullStdOutLogOutput`. The script's path may hold a space; an argument may not, because the engine splits on spaces with no quote handling. So Node percent-encodes both paths and the script decodes them. Ignore the exit code: success returned 1 in the probe, and a script's own code is not passed on. The result file is the truth, and no file means failure.

**Open, with a file-running tool.** Node never speaks MCP, so you make the call: pass the printed `file_path` and `args_json`, which the script's `run(args)` takes. The tool reports success even when the script failed, so read the result file. This job leaves the open level alone and does not save the map.

**Open, stock only.** No stock tool runs a console command or a Python file, and the sandboxed scripting toolset cannot import `unreal`. The console route: snapshot the interface with the UI-automation toolset, find the status bar's `Cmd` text box, and type `py "<file>" --job <J> --result <R>` with the paths percent-encoded. It drives the person's window, so ask first. The stock keyframing tool takes `linear`, `cubic` (auto tangents), `constant` and `break`, with no tangents, weights or sub-frames: use it only after saying the curve will be close, not exact.

## Binding

- `spawnable` (the default): the sequence owns the camera and nothing goes into the map. Use it for a shot's own camera. Never delete its spawn track: the render then shows the wrong view and exits 0, so the script refuses to finish without one.
- `possessable`: the camera is an actor in the level, and the map is saved so a command-line render finds it. Use it when the camera must exist in the level.

## Traps

- A possessable is bound to one actor object. Re-creating that actor silently breaks every earlier sequence that possesses it: exit 0, every frame the default view. So the script reuses a camera it finds by label and never respawns one. Do not delete a camera another sequence uses.
- Exit 0 is not the right picture. Always look at the first preview's frames. `verify` also fails a binding that resolves to no actor.
- An existing sequence is refused unless you pass `--replace`, which deletes and rebuilds it. Say so before using it on a sequence the person made.
- Run a command line by hand from PowerShell, not Git Bash, which rewrites `/Game/...` arguments into file paths: the engine exits 0 having done nothing.

## Conversion

| Neutral | Unreal |
| --- | --- |
| `x`, `y`, `z` (m) | `Location.Y`, `Location.X`, `Location.Z` x 100 (cm); swapping x and y changes the handedness |
| `yaw`, `pitch`, `roll` | `Rotation.Z = -yaw`, `Rotation.Y = pitch`, `Rotation.X = -roll` |
| `focal`, `aperture` | `CurrentFocalLength`, `CurrentAperture` on the camera component |
| `focus` (m) | `FocusSettings.ManualFocusDistance` x 100 (cm), focus method Manual |
| time `t` | display frame `t x fps` plus a sub-frame; 24000 ticks a second by default |
| duration | playback `0` to `round(duration x fps) + 1`: the end is exclusive |
| a bezier | break tangents: tangent = handle slope in value per tick; weight = `hypot(dt x tickResolution / 60000, dv)` |
| `hold`, `linear` | constant, linear on the key that starts the segment |

The weight's time part is not seconds: with plain seconds the acceptance move was off by 0.098 m. A key that starts a bezier is weighted on its leave side, one that ends it on its arrive side, one that does both on both. Keep yaw unwrapped: 540 degrees is stored as -540 and turns one and a half times with no flip. Only an actor's rotator wraps when read, so the read-back samples the channels.

Verify tolerances: position 1e-5 m, angles 1e-4 degrees, focal 1e-3 mm, focus 1e-5 m, aperture 1e-6.

## Rendering

- `camera render` writes a render preset asset beside the sequence, then renders from the command line: `<uproject> <map> -game -LevelSequence=<sequence> -MoviePipelineConfig=<preset> -windowed -ResX=W -ResY=H -RenderOffscreen -Unattended -NoSplash -nosound -stdout -FullStdOutLogOutput`. Here the exit code is good: 0 rendered, 3 no such sequence.
- Preview is a 640 x 360 MP4 at one sample; final is a PNG sequence at 4 spatial by 8 temporal samples. Files are staged under the run folder, then moved to `<shot>/<source>.mp4` or `<shot>/frames/<source>/000000.png` upward.
- With the editor open, `render --print-job` starts the render in a queue object of the script's own, so the person's queue is never read, emptied or changed. Poll with the status call it prints, then run `render --collect`.
- `--deterministic` turns Lumen off (`r.Lumen.DiffuseIndirect.Allow 0`, `r.Lumen.Reflections.Allow 0`). Lumen was the only source of run-to-run differences measured, up to 5 levels of 255. It changes the look, so use it for a gate, not a final.
- Hold the repo's GPU lock for every Unreal step: a render beside an open editor ran 40 percent slower.

## What it cannot do

- Camera cut blends: not reachable from Python.
- Bake rail or crane rigs: the bake writes zeros. Rigs compile to keys in Node instead.
- Tracking focus was set up and never measured. Shake lives in the view, not the transform, so it is not keys.
- Exact curves through stock MCP tools alone.
- USD, Movie Render Graph, and quaternion interpolation on the section: not tested.

## Measured on

Unreal Engine 5.8.3 on Windows 11. Nothing was measured on macOS or Linux. The script warns on any other build: read the verify result and look at the first render.
