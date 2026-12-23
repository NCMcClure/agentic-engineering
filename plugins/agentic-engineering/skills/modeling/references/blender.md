# Blender: a worked script, and what goes wrong

Measured on Blender 5.2.2 LTS, headless, through `mdl.mjs run blender`. The script finds `bpy` and `mdl` ready; the head of `W/scripts/dcc/model_blender.py` lists what `mdl` offers (`W` is the area's directory, one above this file's).

## A case with a port and five vents

```python
import bmesh, math
from mathutils import Matrix

mm = mdl.mm
W, D, H = mm(400), mm(200), mm(300)
bevel = mm(mdl.param("bevel", 4.0))

def box(name, w, d, h, at=(0, 0, 0)):
    """Real size in the mesh, object scale 1, standing on `at`."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((w, d, h, 1)) @ Matrix.Translation((0, 0, 0.5)))
    return mdl.part(name, bm)

def rod(name, r, length, at, sides=48):
    """A cylinder along Y, centred on `at`."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r, depth=length,
                          matrix=Matrix.Translation(at) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    return mdl.part(name, bm)

def boolean(target, tool, how='DIFFERENCE'):
    tool.data.shade_smooth()         # the cut face takes its shading from the tool
    m = target.modifiers.new(tool.name, 'BOOLEAN')
    m.operation, m.object = how, mdl.helper(tool)

case = box("case", W, D, H)
boolean(case, rod("port", mm(60), mm(60), (mm(-90), -D / 2, mm(160))))
for i in range(5):
    boolean(case, box("vent%d" % i, mm(120), mm(20), mm(12), (mm(100), -D / 2, mm(94 + 30 * i))))

case.data.shade_smooth()
b = case.modifiers.new("bevel", 'BEVEL')
b.width, b.segments, b.limit_method, b.angle_limit = bevel, 2, 'ANGLE', math.radians(30)
b.use_clamp_overlap = False      # clamped, one tight spot shrinks every bevel on the object
b.harden_normals = True
```

Its brief holds `size`, `parts`, `pivot`, `"limits": { "mesh.closed": 0 }`, `"requires": ["mesh.self-intersection"]`, and for a first run with `--set bevel=0` the exact volume: 24,000,000 less the port and five vents, 23,589,676 mm3, to 0.01%. One vent is 0.06% of the block, so a missing one fails that and nothing else did. A 48-sided port is not a circle: its area is `n/2 * sin(2*pi/n) * r*r`. A bevel takes away an amount that is awkward to work out, so the volume lives in a brief of its own for the `bevel=0` run, and is not widened to fit both.

## What goes wrong

| What happens | What shows it | Do this |
| --- | --- | --- |
| An object's scale is not 1 (`primitive_cube_add` and then `obj.scale`), so a modifier's width is scaled per axis: a 4 mm bevel came out between 0.8 and 1.6 mm | A warning, `is scaled`; no check fails | Put real sizes in the mesh, as `box` does |
| `use_clamp_overlap` is on by default, and one tight spot halved every bevel on the object, in silence | No check | Turn it off. A bevel too wide for a spot then fails `mesh.self-intersection` |
| `bpy.ops.object.shade_smooth()` acts on the active object, which was the last cutter and not the body | Only a picture | `obj.data.shade_smooth()` |
| A cut face keeps the cutter's flat shading, so a bore looks faceted on a smooth body | Only a picture | Smooth the cutter too |
| Smooth shading and a bevel, and nothing more: normals on the big flat faces lean up to 31 degrees | Only a picture | `harden_normals = True` brings it to 0. A Weighted Normal modifier on top added nothing |
| `Mesh.use_auto_smooth` does not exist (removed in 4.1) | An error | The line above replaces it |
| A cutter with a negative size is inside out, and a difference with it removes nothing | `volume` | Positive sizes, and a volume in the brief |
| The tool of a Boolean is exported as a part of its own | A warning naming it, and `mesh.shells` when the brief has `shells` | `mdl.helper(tool)` for every operand |
| A copy of an object that has a Boolean keeps the original's cutter, where it was: two of three copied walls had no window | Only a picture | Copy from the exported file, where the cut is in the mesh (`--input <the .glb>`) |
| The solver `FLOAT` left 4 open edges where a cutter ended flush with a face | `mesh.closed` | Keep the default, `EXACT` |

Order: cuts, then the bevel, then normals, all as modifiers, so the `.blend` can still be edited.

## Is the shading flat where it should be?

No check compares normals with the flat faces they belong to. Run this on the exported file; it changes nothing and ends in an error on purpose, so that what it printed is shown:

```python
import math
import bpy

for ob in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    me, worst = ob.data, 0.0
    big = max(p.area for p in me.polygons) / 5
    for p in me.polygons:
        if p.area >= big:
            worst = max([worst] + [me.corner_normals[i].vector.angle(p.normal) for i in p.loop_indices])
    print("%s: scale %s, normals lean %.1f degrees on its large faces" % (ob.name, tuple(round(s, 3) for s in ob.scale), math.degrees(worst)))
raise RuntimeError("read the lines above")
```

`node "W/scripts/mdl.mjs" run blender <that file> --input <the .glb> --out <folder>`. Over 2 degrees on a flat face can be seen; a large curved face leans by design.
