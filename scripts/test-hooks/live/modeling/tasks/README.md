# Modeling tasks

Eight frozen modeling tasks. An agent gets `prompt.md` in an empty folder, plus the supplied files, and leaves one 3D file there. A grader the agent never sees measures that file against `hidden.json`.

Never copy `hidden.json`, `task.json`, this README, or a generator script into the agent's folder. Once a run has been scored, change no prompt and no check: a changed task is a new task, and its earlier scores no longer compare.

`node validate-tasks.mjs` checks the folder's shape: the files, their fields, and every parameter against the type tables below.

## A task folder

| File | Holds |
|---|---|
| `prompt.md` | Exactly what the agent reads |
| `task.json` | `id`, `title`, `tool` (`plasticity` or `blender`), `deliverable`, `unit`, `supplied`, `hint` (`minutes` and `turns`, a guide for the runner's caps and not a target), `tags` |
| `hidden.json` | The checks, and what the grader needs to read the file |
| `make-start.*` | Writes the supplied file, where there is one |

`supplied` lists `{ path, generator }`. Run the generator before the session and put the result in the agent's folder as `path`.

- `4-edit-part/make-start.plasticity.js` is the body of one Plasticity `execute` call. Its header says what to replace and which volume and bounds to expect.
- `8-repair/make-start.mjs <out.glb>` writes the damaged file. With `--intended` in front it writes the undamaged one, which only the grader may have.

## Reading the file

**Missing or unreadable.** If the deliverable is missing, empty, cannot be parsed or imported, or holds no surface, every check fails. If one check throws, that check fails. A part that cannot be found fails every check that names it. A run's score is the weight passed divided by the weight of all checks; every weight is 1.

**STEP** (`unit: "mm"`). Import into Plasticity, which works in metres, and multiply lengths by 1000. Each imported body is one part. Read its exact volume, whether it is a solid, and its list of faults. Take its bounds from its furthest points (`ev.extremes`, once each way along each axis) or from the tessellation, never from `ev.boxes`: on a body read from STEP that box can be loose, and it gave the start part of task 4 a height of 35.38 where the surface ends at 35. Tessellate it with an angle of 0.1 radian and a surface tolerance of 0.01 mm. Ignore any body that was in the document before the import. Body names are not used.

**GLB** (`unit: "m"`). Apply every node's world transform, then turn glTF's Y up into Blender's Z up: `(x, y, z)` becomes `(x, -z, y)`. A node whose transform mirrors (a negative determinant) has its triangles' corner order reversed. Only triangle primitives count. Cameras, lights and empties are ignored. Compressed geometry may be decoded or treated as unreadable, but the same way in every arm.

All coordinates in `hidden.json` are in this frame: Z up, in the task's unit.

**Welding.** Exporters split corners, so first merge every group of vertices linked by steps no longer than `weld`. Merge by distance, not by rounding, which can split two close points. A triangle that has two corners in one group has *collapsed*. It is counted by `clean` and `triangles` and dropped everywhere else.

## Finding parts

- **GLB:** `names` lists the wanted parts. A part is the node with that name (surrounding spaces and letter case ignored, otherwise exact, so `Lid.001` is not `Lid`). It holds the meshes of that node and of its descendants, except those under another wanted name. Any mesh under no wanted node is an *extra* part, named by its node. One exception: where `names` lists a single part and the file holds a single part, that is the part, whatever its name, so a wrong name fails the `parts` check and nothing else.
- **STEP:** `bodies` gives each part id its expected bounds, `[min, max]`. The cost of pairing a part with a body is the sum of the six absolute differences between expected and actual bounds. Choose the one-to-one pairing with the lowest total cost, over all bodies in the file. With fewer bodies than parts, some parts are not found. A body left over that lies wholly inside a part's expected bounds, grown by 1 mm on every side, is then added to that part (the first such part in the order of `bodies`), so a part left in two pieces fails the count and little else. `count` always counts the bodies in the file.
- `"all"` means every part in the file, extras included.
- Where a parameter takes a part, it takes one id, a list of ids, or `"all"`.

## Three measures everything rests on

**Inside.** A point is inside a part when the absolute generalized winding number of the part's triangles there is above 0.5: the signed solid angles of all triangles, summed, over 4 pi. This needs no rays, copes with overlapping shells, and gives the same answer for a part that is inside out. For several parts, a point is inside when it is inside any of them.

**Samples.** A fixed set of points on a part's surface that includes every vertex and leaves no surface point further than `spacing` from a sample. Where 1/100 of the diagonal of the part's own box is larger than `spacing`, use that instead, so a file at the wrong scale cannot ask for billions of points. No random numbers.

**Signed gap** of parts A and B. Take the samples of A that are inside B, and the samples of B that are inside A. If there are any, the gap is minus the largest distance from such a point to the other part's surface. If there are none, it is the smallest distance from a sample of either part to the other's surface. So 0 is touching, positive is apart, and negative is how deep they cut into each other.

## Checks

Each check has `id`, `description`, `type`, `params`, `expect`, `tol`, `tol_reason` and `weight`. `tol` is in the task's unit unless the table says otherwise. All limits are inclusive.

| Type | `params` | Passes when |
|---|---|---|
| `parts` | none | `expect.count`: the file has that many parts. `expect.names`: the parts are exactly these, each name once, with no extras |
| `bounds` | `parts`, `each` (optional) | The box around the parts together has each `expect.min` and `expect.max` value within `tol`. `null` skips a value. With `each: true`, every part's own box has to pass |
| `volume` | `part` | The volume is within `tol` (a fraction) of `expect`. Exact volume for STEP; the signed sum over triangles for GLB, so an inside-out part is negative |
| `closed` | `parts` | GLB: every edge of the welded mesh is used by an even number of triangles. STEP: the body is a solid, not a sheet, and has no faults |
| `outward` | `parts` | See below |
| `clean` | `parts` | No collapsed triangle, no triangle of area at or below `weld` squared / 100, and no two triangles on the same three welded corners |
| `shells` | `parts` | Each part has `expect` connected pieces. Triangles that share a welded corner are connected |
| `triangles` | `parts` | The number of triangles in the file for these parts, collapsed ones included, is from `expect.min` to `expect.max` |
| `probe` | `part`, `solid`, `empty` | Every `solid` point is inside and every `empty` point is not. `tol` is the margin already built into the points: do not apply it |
| `cylinder` | `part`, `axis`, `center`, `radius`, `from`, `to`, `inside`, `outside`, `arc` (optional) | See below |
| `gap` | `a`, `b`, `move_b` (optional) | For every pair of a part from `a` and a part from `b`, the signed gap is from `expect.min - tol` to `expect.max + tol`. `move_b` first shifts a copy of `b`; `b` may be the same part as `a` |
| `move` | `part`, `against`, `poses` | In each pose, a copy of `part` is moved and its signed gap to `against` is taken. `"clear"`: every gap is at least `tol`. `"blocked"`: every gap is at most `-tol` |
| `seam` | `part`, `axis`, `a`, `b`, `region`, `step` | See below |
| `sharp_edges` | `parts`, `angle` | See below |
| `transform` | `part` | The node's world transform, in the Z-up frame, has its origin within `tol` of `expect.origin` on each axis, and its 3 x 3 part is the identity to 0.001 per entry, so no rotation and a scale of 1 |
| `matches` | `part`, `ignore` (optional) | Every sample of the part is within `tol` of the reference part's surface, and the other way round. Samples in a box of `ignore`, `[min, max]`, are skipped. |

**`outward`.** Two things hold. Wherever exactly two triangles share a welded edge, they run along it in opposite directions. And every connected piece has a positive signed volume, measured about its own centre, unless it is a cavity: a piece whose first triangle's centre is inside the rest of the part may be negative. An open mesh can pass, since `closed` covers that.

**`cylinder`.** Tests a round hole, a round pin, a fillet or a rounded corner. `axis` is `x`, `y` or `z`. `center` is any point on the axis line; its coordinate along the axis is ignored. Probe two rings of radius `radius - tol` (the `inside` side) and `radius + tol` (the `outside` side). Each side is `solid`, `empty` or `any`, and `any` is not tested. Each ring has 24 angles, at `a0 + (a1 - a0) * (i + 0.5) / 24` for `arc: [a0, a1]` in degrees, or a full turn without `arc`. Repeat at five heights: 5, 25, 50, 75 and 95 percent of the way from `from` to `to`. Every probe has to agree. Angles run from the next axis toward the one after it: for `z` from +X to +Y, for `x` from +Y to +Z, for `y` from +Z to +X.

**`move`.** A pose is `{ "rotate": { "point", "axis", "degrees" } }`, right-handed about a line, or `{ "translate": [x, y, z] }`.

**`seam`.** Tests that two ends have the same outline. On the planes `axis = a` and `axis = b`, probe the same grid over `region`, `[[u0, v0], [u1, v1]]`, where u and v are the next two axes in the order used for angles above. Grid points sit at `u0 + step / 2`, then every `step`. Passes when the number of points inside on both planes, over the number inside on either, is at least `expect - tol`. It fails when both planes are empty.

**`sharp_edges`.** Adds up the length of the welded edges that are shared by exactly two triangles, are convex (the second triangle's centre lies behind the first one's plane) and turn by more than `angle` degrees between the two normals. Triangles with an area below `weld` squared are skipped. Passes when the total is at most `expect + tol`. An edge inside a corner, such as under a handle, is concave and does not count.

**Reference.** `matches` compares with the file in `reference`: `file` is a supplied file, and `generator` with `args` writes one. Read it and find its parts exactly as for the deliverable.

## What a score means

Tasks 4 and 8 start from a file, so handing it back untouched already passes the checks on what should not change. Compare a task with itself across arms, not with another task.
