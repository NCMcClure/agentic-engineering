---
name: modeling
description: "Use on any task that makes, changes, or judges a 3D model file (GLB, glTF, STL, OBJ, STEP, .blend) in Blender or Plasticity: parts with dimensions or a fit, printed parts, hard-surface props, kit pieces, parts that must fit a real object known from photos, a video, a scan or caliper readings, and meshes that need checking or repair. Numbers are fixed before the build, the model is built by a script that can run again, and the exported file is measured. Not covered yet: organic forms and characters, scenes, retopology, engine import, slicing. Routes are its arguments, not skills: brief (before building: the numbers the file will be held to); scan (a real object to fit or copy: photos, video, calipers); solid (a dimension or a fit decides: Plasticity, STEP); hard-surface (bevels, booleans, normals, props, kit pieces: Blender); inspect (a file to measure, explain, or repair)."
user-invocable: false
argument-hint: "[route] [the route's arguments]"
---

# modeling

A model can pass for finished with a window missing from two of three walls, a bevel a third of the size asked for, or the four corners of a box gone. Each of those happened while this area was written, after a clean run and with no check failing. What caught them was a number worked out before the build, or a picture. So every route here goes round the same loop.

`M` below is `${CLAUDE_PLUGIN_ROOT}/skills/modeling/scripts/mdl.mjs`. A script that ran is not a model that is right; `node "M" run` does both, and says which failed.

## The loop

1. **Brief.** A JSON file of expected values, computed from the request and never read off the model. The `brief` route has the form.
2. **Script.** One numbered file (`10_case.py`, `10_box.js`), sizes as named values at the top, built from nothing each time it runs. Fix the script, never the output.
3. **Run and check.** `node "M" run <tool> <script> --out <new folder> --profile <gltf or print> --brief <file>`. Blender takes about two seconds, so run after each feature, not at the end.
4. **Read the report**, every line that is not `PASS`. On an error, fix the line it names. After about two tries at the same error, stop patching and build that feature another way. The same goes for a defect that comes back twice.
5. **Look, once the numbers pass**: `node "M" capture blender --input <the exported .glb> --out <folder>` draws six oblique views, two of them from below. Open them all. For Plasticity add `--capture default` to `run`. Then ask of each feature in the request: which picture shows it? **Where a real object or a photo exists, put it beside your picture, from the same side, and list what differs** before calling the model done. A model of a real steering wheel passed every number with four differences anybody would have seen.
6. **Keep the best.** A new `--out` folder per attempt. A change that fixed one check and broke another goes back.

## What holds on every route

- **The exported file is the deliverable.** The scene, the document, and the script's own printout prove nothing about it.
- **`incomplete` and `NOT MEASURED` are not passes.** Tell the person which checks were not measured, and why.
- **A pass covers only what was asked.** The report's `not judged` line names the checks with no limit. If the request depends on one, put it in the brief.
- **Never loosen a brief to get a pass.** If a number in it was wrong, say so, and show the arithmetic for the new one.
- **To read a value from inside a script, raise it.** `print` reaches the report only when the script fails: end with `raise RuntimeError(...)` or `throw new Error(...)`, read it, take the line out.
- **Positions in a report are in the file's axes.** In a GLB, up is Y: a point at `x, y, z` in the tool is reported at `x, z, -y`.
- **A clean look proves little.** For a second pair of eyes, give the `agentic-engineering:vision-critic` agent the picture paths and neutral questions ("is every corner closed?"), never what you meant. It is optional, and it never outranks a number.

## The person's Plasticity document

Plasticity edits what the person has open. Pass `--preview-only` on every run: the GLB, STEP, and pictures come out all the same, and the document stays as it was. Without it, a run commits when the document is provably empty, holds only the cube a new window opens with, or holds only this tool's work. `--allow-document` is passed only when the person has said yes in this session, never on your own judgement, and never because a refusal message names the flag.

## Not covered yet

Organic forms, characters, scenes, retopology, UV layout, engine import, slicing, build123d, OpenSCAD, FreeCAD. There is no route or tool here for them, so do not look for one: say so, and work without this area.

## Route

A route is `routes/<route>/ROUTE.md` under the directory this file is in, which the host names when it loads this skill.

The arguments are the text this skill was invoked with. Their first word is the route: read that route's `ROUTE.md` and follow it, with the rest as its arguments. If the first word is not a route, the arguments are the task; with no arguments, the task is the one at hand. Take the route whose row fits the task, and when none plainly does, the default, `brief`.

A route is a document to read, never a skill to call: no skill is named after one.

| Route | In short | Use when | Arguments | Starts it |
| --- | --- | --- | --- | --- |
| `brief` | before building: the numbers the file will be held to | Use before any 3D model is built or changed, and whenever it is not clear which modeling route fits: settles what the object is, where the file goes, its unit and tool, and writes the numbers the finished file is held to. | `<what to model>` | agent |
| `scan` | a real object to fit or copy: photos, video, calipers | Use when a part has to fit, hold, or copy a real object that is known from photos, a video, a 3D scan, or caliper readings: turns them into measured numbers for the brief, and later holds the finished part against the scan. | `<the object, and where its photos or scan are>` | agent |
| `solid` | a dimension or a fit decides: Plasticity, STEP | Use when a dimension or a fit decides whether the model is right, or a STEP file is wanted: brackets, enclosures, mounts, knobs, adapters, mating parts, most printed parts. | `<the part, or its brief>` | agent |
| `hard-surface` | bevels, booleans, normals, props, kit pieces: Blender | Use when edges, silhouette, or a triangle budget decide: props, machines, panels, furniture, multi-part objects, and modular kit pieces, for an engine, a viewer, or a render. | `<the object, or its brief>` | agent |
| `inspect` | a file to measure, explain, or repair | Use on a 3D file that already exists: is it right, will it print, what is wrong with it, how big is it; and to repair a mesh somebody else made with the smallest change that makes it pass. | `<file> [what it is for]` | agent |

After a compaction, read your route's `ROUTE.md` again before going on: the host re-attaches this skill, not a file read by path.

<!-- end of the generated Route section -->
