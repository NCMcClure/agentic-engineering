---
name: hard-surface
description: >
  Use when edges, silhouette, or a triangle budget decide: props, machines, panels, furniture, multi-part objects,
  and modular kit pieces, for an engine, a viewer, or a render. Builds in Blender with bevels, booleans, and normals.
argument-hint: "<the object, or its brief>"
---

# hard-surface

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command says `W`.

No brief yet: do `W/routes/brief/ROUTE.md` first.

Blender is the tool. Take Plasticity, through `W/routes/solid/ROUTE.md`, for a form made of large blends and fillets that run into each other, and accept that its mesh is dense.

## 1. Build

Read [blender.md](../../references/blender.md) before the first line of code: a script to start from, and the ways to get a wrong model with a green report. Then:

```
node "W/scripts/mdl.mjs" run blender 10_case.py --set bevel=0 --out out/01 --profile gltf --brief cut.json
node "W/scripts/mdl.mjs" run blender 10_case.py --out out/02 --profile gltf --brief case.json
```

1. **The cut block, with `bevel=0`**, held to the volume.
2. **The bevel, last of the shape**, with clamping off, `limit_method='ANGLE'`, and hardened normals. Width by what is seen: about 2 mm shows at 1 m from a 1080p camera, 6 mm at 3 m (derived, not tested). Two or three widths by the size of the part, not one for everything. Every wall, slot, and gap stays wider than twice the bevel beside it.
3. **Segments on round things by size on screen**, 16 for a bolt head, 32 to 48 for what fills a hand, 64 and up for what fills the view. A bore and the rod in it get the same count.

## 2. Parts and kit pieces

- One `mdl.part` for each thing that moves, repeats, or has its own material. `mdl.helper` for everything that only cuts, joins, or guides.
- Parts that meet: put them in `contacts`. Parts sunk into each other pass under `gltf`, since nothing there judges it. Add `"mesh.shell-overlap": 0.01` to `limits` when they should not be.
- A kit piece is one file, standing at the origin it snaps by, with `grid` on the axes that tile. Trim may stand proud of the wall in depth, never past the footprint on a tiling side. Then prove it: a second script, run with `--input` on the exported GLB, that places it three times at its step, and a picture of the joints.

## 3. Check what the report cannot see

Run the shading script from [blender.md](../../references/blender.md) on the exported GLB, then capture that GLB and look at every bore and every flat face. Bevel width, flat shading, and leaning normals fail no check.

Expected, and not worth a change: `uv.present` when nothing is textured, `uv.flipped` on a primitive's own UVs after a boolean, one or two `faces.degenerate` where bevels meet, and a `normals.agree` far under 1%. Not to be waved through: `mesh.self-intersection`, `mesh.closed` on something solid, and any line about `parts`.

*Done when: every number in the brief passes on the exported file, the shading script is under 2 degrees on flat faces, each feature has been seen in a picture, and what was not measured has been told.*
