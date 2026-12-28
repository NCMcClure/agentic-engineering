---
name: inspect
description: >
  Use on a 3D file that already exists: is it right, will it print, what is wrong with it, how big is it; and to
  repair a mesh somebody else made with the smallest change that makes it pass.
argument-hint: "<file> [what it is for]"
---

# inspect

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command says `W`.

## 1. Measure

```
node "W/scripts/mdl.mjs" check part.stl --profile print
node "W/scripts/mdl.mjs" stats blender --input part.stl
node "W/scripts/mdl.mjs" capture blender --input part.stl --out look
```

- `check` reads GLB, glTF, STL, OBJ, and a PLY that has faces. A `.blend` goes through `export blender` first. A STEP, FBX, or 3MF is not read by anything here: say so rather than judge it by its name.
- `check` never tests a surface against itself. `stats` does; that is where `mesh.self-intersection` comes from.
- Take `print` for a part to be printed and `gltf` for the rest.
- **An STL, OBJ, or PLY does not say its unit.** `check` takes it as the profile's: mm under `print`, metres under `gltf`. Judge the size it prints against the real object, and set `--unit` (`mm`, `cm`, `m`, `in`, `ft`) when it is absurd. If two are believable, ask; do not pick.
- If anybody has stated a size, a part name, or a fit, write a small brief with it. Without one, nothing says that the file is the right object, only that it is a sound one.

## 2. Explain

For each line that is not `PASS`: what it is, where, what it does to this file's purpose, and whether it needs a repair. Then name what was not measured. One cause often hides several checks: while a mesh is open, `mesh.outward`, `wall`, `overhang`, and `stability` cannot be measured, and the verdict on those waits until it is closed.

| Finding | Usually | Smallest repair |
| --- | --- | --- |
| `mesh.closed` | A missing face, or cracks between surfaces that were meshed apart | Close cracks, in [repair.md](../../references/repair.md) |
| `mesh.winding`, `mesh.outward` | Faces turned the wrong way | The same script |
| `mesh.manifold` with `faces.duplicate` | Two touching parts saved in one STL and fused | Export the parts apart. If only the STL is left, ask what it was |
| `mesh.shell-overlap`, or "separate pieces" on `mesh.self-intersection` | Bodies pushed into each other and never joined. Fine for a picture | Join shells, in [repair.md](../../references/repair.md), for a print only |
| "one surface" on `mesh.self-intersection` | A bevel or an offset too wide for its place | Rebuild that feature. No small repair is safe |
| `unit` | An export in another unit | Scale nothing: read it again with the right `--unit`, or in Blender `--input-unit` |
| `wall`, `overhang`, `bed.contact` | The design, or the way it stands | Turn it first. Thickening is a design change: ask |
| `parts.floating` | A piece left behind, or a part that was meant to be joined | Ask which. Never delete it unasked |

## 3. Repair, only when asked to

1. Keep the original. Every repair writes a new file.
2. One finding at a time, in this order: close, winding, join. Check after each.
3. Compare with the original: put its size, and its volume where that could be measured, in a brief with a tight tolerance, and hold the repaired file to it. Joining changes the volume by the overlap and nothing else.
4. Do not remesh, decimate, or smooth to get a pass. That replaces every surface to mend one edge.
5. Hand back the format that came in: `export blender --input <the repaired .blend> --format stl`.

*Done when: every finding has been explained, the repaired file passes what the original failed with the same size, and the person knows what was changed and what nobody measured.*
