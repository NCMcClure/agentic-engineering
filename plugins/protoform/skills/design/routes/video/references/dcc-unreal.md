# A move in Unreal

`P` and `W` below are the route's. `P camera` turns a move into Sequencer keys in Node and hands them to the Unreal script under `W/scripts/dcc/`, which only applies them and reads values back. It runs from the plugin by path, never copied into a project, and is the only route to exact curves: no MCP tool sets weighted tangents.

## Which situation you are in

Ask whether the editor is open on the project, then read your own tool list.

| Situation | How to tell | What to do |
| --- | --- | --- |
| Editor closed | no editor is running on the project | `P camera apply ... --uproject FILE`. Exact, about 10 s a step. The default. |
| Open, with a tool that runs an editor Python file | the MCP server lists one (a project's own: no engine toolset has one) | `P camera apply ... --print-job`, make the call it prints, then `P camera verify`. Fastest. |
| Open, stock toolsets only | no such tool | Offer in order: close the editor; the console box, on the person's yes; auto-tangent keys, with the loss stated. |

**Closed.** Set `PL_UNREAL` to `UnrealEditor-Cmd` when it is not on `PATH`. Ignore the exit code (success returned 1 in the probe): the result file is the truth, and no file means failure.

**Open, with a file-running tool.** Ask the person once before the first call: it creates assets in their open project, and a render blocks the editor until it ends. Node never speaks MCP, so you make the call with the printed `file_path` and `args_json`. The tool reports success even when the script failed, so read the result file. The job does not save the map, and is built for the open editor: for the closed one, run the command again without `--print-job`.

**Open, stock only.** No stock tool runs a console command or a Python file. The console route: snapshot the interface with the UI-automation toolset, find the status bar's `Cmd` text box, and type `py "<file>" --job <J> --result <R>` with the paths percent-encoded. It drives the person's window, so ask first. The stock keyframing tool takes an interpolation name and no tangents, weights or sub-frames: use it only after saying the curve will be close, not exact.

## What apply writes into the project

A Level Sequence at `--sequence`, and with `camera render` a render preset beside it. A possessable also puts a Cine Camera actor in the level, and with the editor closed the map is saved. Say so before the first apply in a project the person made.

## Binding

- `spawnable` (the default with the editor closed): the sequence owns the camera and nothing goes into the map. Never delete its spawn track: the render then shows the wrong view and exits 0. It is built through a sequence player, measured only with the editor closed.
- `possessable` (the default with `--print-job`): the camera is an actor in the level. It is the binding the probes measured in an open editor, so that job uses it unless you pass `--binding spawnable`, and the output says which it used.

## Traps

- A possessable is bound to one actor object. Re-creating that actor silently breaks every earlier sequence that possesses it: exit 0, every frame the default view. So the script reuses a camera it finds by label and never respawns one. Do not delete a camera another sequence uses.
- Exit 0 is not the right picture. Always look at the first preview's frames. `verify` also fails a binding that resolves to no actor.
- An existing sequence is refused unless you pass `--replace`, which deletes and rebuilds it. Ask before using it on a sequence the person made.
- Run a command line by hand from PowerShell, not Git Bash, which rewrites `/Game/...` arguments into file paths: the engine exits 0 having done nothing.

## What Node decides for you

- **Units and axes.** Metres become centimetres, x and y swap, and yaw and roll change sign. Yaw stays unwrapped: 540 degrees turns one and a half times with no flip.
- **Curves.** A bezier is stored exactly, as break tangents with weights.
- **Tolerances.** `verify` allows the larger of an absolute tolerance (position and focus 1e-5 m, angles 1e-4 degrees, focal 1e-3 mm, aperture 1e-6) and eight steps of single precision at the channel's size.

## Rendering

- `P camera render` writes the preset, then renders from the command line, where the exit code is good: 0 rendered, 3 no such sequence.
- Preview is a 640 x 360 MP4 at one sample; final is a PNG sequence at 4 spatial by 8 temporal samples.
- With the editor open, `render --print-job` starts the render in a queue of the script's own, so the person's queue is never touched. Poll with the status call it prints, then run `render --collect`, which is for this case only.
- `--deterministic` turns Lumen off, the only source of run-to-run differences measured (up to 5 levels of 255). It changes the look, so use it for a gate, not a final.
- Hold the repo's GPU lock for every Unreal step: a render beside an open editor ran 40 percent slower.

## What it cannot do

- Camera cut blends: not reachable from Python.
- Bake rail or crane rigs: the bake writes zeros. Rigs compile to keys in Node instead.
- Tracking focus was set up and never measured. Shake lives in the view, not the transform, so it is not keys.
- Exact curves through stock MCP tools alone.
- USD, Movie Render Graph, and quaternion interpolation on the section: not tested.

## Measured on

The calls this script makes were measured on Unreal Engine 5.8.3 on Windows 11 by two probes. Nothing was measured on macOS or Linux, and the script warns on any other build. The script itself has not yet run in the editor, so treat the first apply as a test, and report a failure with its trace instead of working around it.

What no probe measured, each named in the result's warnings when it matters:

- The sequence player that builds a spawnable, in an open editor: measured only with the editor closed.
- A key that ends a bezier and starts a linear or held segment: the probes keyed linear before a bezier, never after. `verify` compares a frame inside both segments beside it, and fails when there is none.
- The render preset written with the editor closed: the probe wrote one from the open editor.
- Three reads: the engine version, the playback range, and a key's arrive weight. One that fails is reported by name, with the check it skipped.

The spawnable's binding is named after every key is in, as the probe did it.
