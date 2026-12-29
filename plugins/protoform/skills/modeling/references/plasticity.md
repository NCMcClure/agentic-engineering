# Plasticity: a worked script, and what goes wrong

Measured on build 27.1.0-beta6, in previews. A script is the body of a JavaScript function, in metres and radians with Z up, and it returns its parts by name. The app has to be open; `node "W/scripts/mdl.mjs" probe plasticity` says whether it answers (`W` is the area's directory, one above this file's). The full list of functions is the app's own [scripting reference](https://share.plasticity.xyz/scripting/api/); where it and the installed app differ, the app is right.

## A box and a lid with a 0.2 mm fit

```js
const mm = v => v / 1000, { Union, Difference } = enums.OperationType;
const gap = params.gap ?? 0.2, lift = params.lift ?? 0;          // a side, and how far the lid is raised
const frame = (...at) => ({ origins: at.map(mm), zAxes: [0, 0, 1], xAxes: [1, 0, 0] });
const bounds = id => ev.boxes([id]).bboxes;                       // [x0,y0,z0,x1,y1,z1] in metres
const uprights = b => find.edges(b).edges.filter(e => { const k = bounds(e); return k[3] - k[0] < 1e-6 && k[4] - k[1] < 1e-6; });
const facesAt = (b, z) => find.faces(b).faces.filter(f => { const k = bounds(f); return Math.abs(k[2] - mm(z)) < 1e-6 && Math.abs(k[5] - mm(z)) < 1e-6; });
const slab = (w, d, h, r, z) => {
  const b = op.makeBoxes(mm(w), mm(d), mm(h), frame(0, 0, z)).results;
  return op.fillet(uprights(b), mm(r)).results;
};

let box = slab(60, 40, 25, 5, 0);
box = op.hollow(facesAt(box, 25), mm(-2)).results;                // the faces given are left open; negative goes inward
const bolt = op.makeCylinders(mm(2), mm(10), frame(0, 0, -5)).results;
box = op.boolean(box, bolt, { operations: Difference }).results;  // the tool is gone after this
const lid = op.boolean(slab(60, 40, 2, 5, 25), slab(56 - 2 * gap, 36 - 2 * gap, 3, 3 - gap, 22), { operations: Union }).results;
if (lift) op.transform(lid, mat4().makeTranslation(0, 0, mm(lift)).elements);

if (params.print === "box") return { box };
if (params.print === "lid") { op.transform(lid, mat4().makeRotationX(Math.PI).elements); return { lid }; }
return { box, lid };
```

Its brief: size 60 x 40 x 27, volume 23,923 mm3 to 0.05% (worked out by hand; the bolt hole alone is 0.1%), both part names, `shells` 2, and a contact between `box` and `lid`. The fit is a second run and a second brief: `--set lift=1` and `"clearances": [{ "a": "box", "b": "lid", "min": 0.18, "max": 0.22 }]`.

## Calls that are easy to get wrong

- Every `make` call needs its coordinate system: `op.makeBoxes(w, d, h, csys.XY)`, or `{ origins, zAxes, xAxes }` as flat arrays. A box stands on its origin, centred in X and Y.
- An operation returns a report. The next one wants ids: pass `report.results`.
- Booleans take `enums.OperationType` (`Union`, `Difference`, `Intersection`). There is no `BooleanOperation`.
- A profile: `op.makePolylines([x, y, z, ...])`, with the first point repeated at the end, gives a wire. `sketch(coordinateSystem, wire).results` makes a face of it. `op.extrude(face, [0, 1, 0], { distances: d })` and `op.revolve(face, origin, axis, 2 * Math.PI, 0)` make solids.
- A closed curved outline: `op.makeSplines([x, y, z, ...], { closedFlags: 1 })`, then `sketch` as above. Unlike `makePolylines`, its first point must not be given again at the end.
- Inside corners: `find.edgesByConvexity(ids, [enums.EdgeConvexity.Concave]).edges`.
- `op.fillet(edges, radius, { continuities: enums.FilletContinuity.G2 })` for a curvature-continuous one.

## What goes wrong

| What happens | What shows it | Do this |
| --- | --- | --- |
| `find.facesParallelToDirection(body, axes.Z, false)` returns the top and also every rounded corner standing along Z. Hollowing with it took the four corners off a box | `volume`, or a picture from below. Size, closed, shells, contact, and faults all passed | Pick faces and edges by their bounds, as above |
| Extruding a wire gives a sheet, not a solid | `mesh.closed` | `sketch` first |
| A boolean deletes its tool; `sketch`, `extrude`, and `revolve` keep their wires and faces | A warning about bodies not returned | `op.delete` what is left before the end |
| "Can't fix blends in body": the radius does not fit. 8 mm was refused on a box 10 mm high | An error | Less than half the thinnest side, or fewer edges at once |
| `mesh.closed` fails while `solid.faults` passes. The app meshes each face apart, and the adapter stitches the cracks between them; a sheet, or a face that is truly missing, stays open on purpose | The two checks side by side, and a warning with the place | Look for a face the script deleted, or a sheet where a solid was meant |
| `stats`, `export`, and `capture` read the open document, where a preview left nothing | Somebody else's bodies in the result | `--capture` on `run`; for an STL, `export blender --input <the .glb> --format stl` |
| A pocket or a key drawn from a traced outline has notches and thin fins, where the trace followed noise or something in the way | `wall`, or a cut picture | Straighten the outline first (a convex hull, or a few points by hand), then offset it by the gap |
| The STEP holds no part names | A warning | One part per run where names matter |
