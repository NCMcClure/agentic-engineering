---
name: solid
description: >
  Use when a dimension or a fit decides whether the model is right, or a STEP file is wanted: brackets, enclosures,
  mounts, knobs, adapters, mating parts, most printed parts. Builds exact solids in Plasticity.
argument-hint: "<the part, or its brief>"
---

# solid

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command says `W`.

No brief yet: do `W/routes/brief/ROUTE.md` first.

## 1. Is Plasticity here?

`node "W/scripts/mdl.mjs" probe plasticity`. In this release it is the only tool here for exact solids: build123d, OpenSCAD, and FreeCAD are not covered. When it does not answer, tell the person what the probe said and that the app has to be open. If they cannot open it, or nobody is there, offer Blender through `hard-surface` for a shape that needs no STEP, and say what is lost: no STEP, and curves made of flat pieces. Never hand over a mesh as if it were a solid.

## 2. Build

Read [plasticity.md](../../references/plasticity.md): a script to start from, and calls that fail or, worse, do not. Then:

```
node "W/scripts/mdl.mjs" run plasticity 10_box.js --out out/01 --preview-only --profile gltf --brief box.json --capture default
```

- **Order:** the outer body, its upright corner fillets, the hollow, holes and bosses, then small edge fillets. The inside corners of a hollow follow the outer fillets only when those come first.
- **Pick edges and faces by where they are**, from their bounds, never by position in a list. When a count matters, throw if it is not the one you expect.
- **Assembled and printed are two layouts of one script.** Check contacts and clearance assembled, under `gltf`. Then `--set print=lid` turns one part the way it will stand on the bed, alone, under `print`. Two parts that touch, saved in one STL, fuse where they touch and fail `mesh.manifold`; and an assembled lid is all overhang.
- **A part for a real thing:** model what it attaches to as well, as far as the two touch, and check the assembly: `contacts`, `clearances`, `insertions`, and the bolts and nuts as parts of their own. Then look inside it: `capture blender --cut`, in step 4 below.
- **Print the fit first.** Before the whole part, one thin slice or one small piece that carries the uncertain sizes.
- **The STEP comes from the assembled run.** One from a `--set print=...` run is turned over for the bed: say so if it is handed over.
- **Fits:** give the gap a parameter. Printed, 0.2 mm a side slides and 0.1 is snug on a typical FDM printer. Those are rules of thumb: say so, and suggest a small test piece when the fit matters.

## 3. Read the report

| Line | Meaning here |
| --- | --- |
| `solid.faults` above 0 | The solid itself is broken. Fix the operation; nothing downstream will |
| `solid.faults` 0, `mesh.closed` fails | The solid is sound and its mesh is not: a warning says where. The adapter closes the cracks the app leaves between faces, so what is left is unusual. Hand over the STEP, try another `--angle`, and say so |
| `solid.clash` warns | Two parts run into each other. Touching is not counted |
| `volume` fails | A feature is missing, doubled, or on the wrong face. Look from below before changing a number |
| `overhang` fails | Turn the part first. A bridge held at both ends is counted like a ledge |

## 4. Look inside

Two parts that fit show nothing from outside. `node "W/scripts/mdl.mjs" capture blender --input out/01/10_box.glb --out look --style parts --cut x=0` closes each cut flat, says which colour is which part, and names the views that look into the cut: open those. `--cut wedge:z:0:90` takes a wedge out, so that one picture can show two features no single plane meets. `--only a,b` leaves a housing out, `--whole bolt` keeps a bolt round, and `--explode +Z` spreads the parts in the order they come apart.

## 5. Hand over

- The `.step` from `run` is the exact part, in mm. Prefer it where the next program reads STEP.
- An STL, one for each part: `node "W/scripts/mdl.mjs" export blender --input out/lid/10_box.glb --format stl --name lid --out out/stl --profile print`. An STL says neither its unit nor its up axis: tell the person mm and Z.
- The part is in no document, because every run was a preview. If the person wants it in Plasticity, the STEP can be opened there, or they say yes to a commit.

*Done when: every number in the brief passes on the exported file, every feature in the request has been seen in a picture, and what was not measured has been told.*
