# Repairing a mesh: two scripts

Both run on a file: `node "W/scripts/mdl.mjs" run blender <script> --input <file> --out <folder> --profile print` (`W` is the area's directory, one above this file's). The original is only read. An STL or OBJ needs `--input-unit` and `--input-up` when it is not mm and Z up. Neither script moves a point that was there.

## Close cracks and small holes, and make the winding agree

For `mesh.closed`, `mesh.winding`, and `mesh.outward`.

```python
import bmesh
import bpy

for ob in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-7)   # an STL and a GLB store split points
    rim = [e for e in bm.edges if e.is_boundary]
    bmesh.ops.holes_fill(bm, edges=rim, sides=0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data)
    bm.free()
```

**A closed cavity on purpose?** Take the `recalc_face_normals` line out: it turns the cavity's walls outward, and the inside then counts as solid twice.

On a knob with 3,377 open edges the volume stayed within 0.06% of the solid's. It leaves slivers, so `faces.degenerate` warns: expected, and harmless in a slicer. Hard edges lose their stored normals, so use the result to print and the original to show. A hole that was meant to be there, or a large one over a curved surface, gets a flat lid: look before and after.

**Any clean-up of your own can open a closed mesh.** Merging points and dropping thin faces both do. Check `mesh.closed` after it: a measurement of an open mesh comes back as not measured at best.

## Join shells that run into each other

For `mesh.shell-overlap`, and for a `mesh.self-intersection` whose reason says "separate pieces". Close the shells first; the Boolean needs each to be a solid.

```python
import bpy

ob = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
name = ob.name
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.mesh.separate(type='LOOSE')
shells = sorted((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o: -len(o.data.polygons))
for shell in shells[1:]:
    m = shells[0].modifiers.new("join", 'BOOLEAN')
    m.operation, m.object = 'UNION', mdl.helper(shell)
ob.name = name + ".old" if ob is not shells[0] else name
shells[0].name = name
```

It takes a file with one object. A closed cavity is a shell too, and joining that one leaves an empty mesh, so count the shells that are meant to be there first. The size must not change, and the volume changes only by what the shells shared.
