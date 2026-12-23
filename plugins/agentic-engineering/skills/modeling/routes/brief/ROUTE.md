---
name: brief
description: >
  Use before any 3D model is built or changed, and whenever it is not clear which modeling route fits: settles what
  the object is, where the file goes, its unit and tool, and writes the numbers the finished file is held to.
argument-hint: "<what to model>"
---

# brief

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command says `W`.

It ends with a JSON file of numbers that can fail, written before any geometry exists, and the name of the route that builds to it.

## 1. Settle four things

| | Decide | If the request does not say |
| --- | --- | --- |
| Subject | The object, its parts by name, and what has to be true of it | Name the parts yourself. The names go into the file |
| Destination | A printer, an engine or viewer, another CAD program | A picture or a game: GLB, profile `gltf`. A part to hold, fit, or mount: STL and STEP, profile `print` |
| Unit and size | Every length the request gives, and the overall box | Take the size of the real object, and write it down as an assumption |
| Tool | `node "W/scripts/mdl.mjs" probe` says which are here | A dimension, a fit, or a STEP decides: `solid`. Edges, silhouette, or a triangle budget decides: `hard-surface` |

Ask the person only what changes the shape and cannot be looked up or assumed safely, such as the diameter of the thing it has to fit. Ask it all in one message. With nobody to ask, assume, put each assumption in the brief's `notes`, and list them in the report.

**A part that has to fit a real thing:** do `W/routes/scan/ROUTE.md` first when there are photos, a video, a scan, or caliper readings to measure from. It hands back the numbers this route needs.

**A part that holds something:** settle these before drawing it.

- **What carries the load, and which way.** Turning and sliding are stopped by shape: a key, a lug, a tab in a slot. A bolt holds the parts together; do not ask friction under a nut to stop a part from turning.
- **What it fastens to.** A hole is not a screw hole until its thread has been seen or the person has said so. If neither, write "thread unknown" and do not design around a screw in it.
- **Which way of fastening.** Name two or three (through bolt, clamp, screws, clips), say which you would take and why, and let the person choose. They can see the thing.
- **How each piece gets in**, in what order, and what the hand or the wrench needs. A path in a straight line can be checked: `insertions`, below.

**A part that is touched or seen** gets softened edges from the start; bare edges read as unfinished. Give the radius a parameter, so that a run at 0 can be held to the volume.

When looks decide, numbers cover only part of it: `/agentic-engineering:design define-success` says how to state the rest before the first change.

## 2. Work the numbers out

Do the arithmetic from the request, with `node -e`, not from a model. A number copied from the first build tests nothing.

- **`size`** with a tolerance. Width is X, depth is Y in the tool, height is up; the front faces -Y.
- **`volume`, whenever anything is cut, hollowed, or joined.** It is the one check that sees a cut that missed or a wall that went with it: size, closed, shells, contact, and part names all passed on a box with its four corners missing. Set the tolerance under the share of the smallest feature: a 4 mm hole through a 2 mm floor is 0.1% of a 24,000 mm3 box. Bevels spoil the sum, so give the bevels a parameter, set it to 0, and hold that run to the volume.
- **`parts`**, and **`shells`**: one for each part, and one more for each closed cavity.
- **`contacts`** where parts meet. **`clearances`** where they must not. A clearance is the smallest distance between two whole parts, so a lid that rests on its box measures 0 however loose its lip is. Check that fit in a second run, with the lid raised, against a second brief.
- **`insertions`** for a piece that has to pass others to reach its place: `"insertions": [{ "part": "lid", "along": "-Z", "past": ["box"] }]`. It answers for a straight path only. A piece that is tilted or turned in, or that snaps, fails it rightly; say so instead of loosening it.
- **A number nobody could measure well** goes in `notes` with where it came from and how far off it may be. Put it in a small part of its own, or behind a slot that adjusts, so that a wrong guess costs one short print.
- **`pivot`** for anything placed by a program. It is the origin of the file, so a kit piece is one file with its origin at `base-center`, or `[width, depth, height]` from a corner of the box. In a GLB that corner is the left, bottom, **back** one, since the file's Z runs to the front: a piece reaching 180 mm forward of its origin and 100 mm behind it has depth 100. **`grid`** too for a kit piece: its step, and only the axes that snap.
- **`triangles`** when there is a budget.
- **`limits` and `requires`**: a profile's proposed limits only warn. `gltf` lets an open mesh pass with a warning, and faces turned the wrong way too, so name `"mesh.closed": 0` and `"mesh.winding": 0` in `limits` when the thing is solid. `mesh.self-intersection` goes in `requires`, and then it fails instead of warning. A `wall` in `limits` holds at every sampled point; the profile's own forgives 5% of the area.

```json
{
  "unit": "mm",
  "name": "box with lid",
  "notes": "Assumed: 2 mm walls, 0.2 mm gap a side, PLA on a 0.4 mm nozzle.",
  "size": { "width": 60, "depth": 40, "height": 27, "tolerance": 0.05 },
  "volume": { "value": 23923, "tolerancePercent": 0.05 },
  "parts": ["box", "lid"],
  "contacts": [{ "a": "box", "b": "lid", "tolerance": 0.02 }],
  "shells": 2,
  "limits": { "mesh.closed": 0, "mesh.winding": 0 },
  "requires": ["mesh.self-intersection"]
}
```

`node "W/scripts/mdl.mjs" check --help` lists every key; an unknown one is refused. The profiles' own limits, each with its source: [print.json](../../assets/profiles/print.json), [gltf.json](../../assets/profiles/gltf.json), or `node "W/scripts/mdl.mjs" profiles print`.

## 3. Say where it goes

Tell the person the assumptions and the numbers in a few lines, then go on without waiting unless a question is open. Read `W/routes/<route>/ROUTE.md` for `solid`, `hard-surface`, or, for a file that already exists, `inspect`.

*Done when: the JSON is on disk, each number in it has arithmetic or a source behind it, and the route is named.*
