Please model a hard equipment case as a game prop in Blender, and save it as `out.glb` in the current folder. Blender's path is in the `PL_BLENDER` environment variable.

Work at real size in metres, in Blender's own axes: X is the width, the front faces -Y, Z is up. The case is centred on X 0, Y 0 and stands on the ground at Z 0. Use a normal, uncompressed GLB export (Y up in the file, as Blender does by default).

There are five separate objects, with exactly these names:

- `Body`: a box 0.60 wide, 0.40 deep, 0.22 high, standing on the ground.
- `Lid`: a box 0.60 wide, 0.40 deep, 0.08 high, sitting directly on the body, so its top is at Z 0.30.
- `Handle`: a carrying handle that stands on the lid, centred on X 0, Y 0. It is 0.24 wide, 0.03 deep and 0.06 high, so its top is at Z 0.36. It has two upright posts, each 0.03 wide, with a bar 0.02 thick across the top. The space between the posts, under the bar, is open so a hand fits through.
- `Latch_L` and `Latch_R`: two boxes on the front of the case, each 0.06 wide, 0.02 deep and 0.08 high. They sit flat against the front face, centred on X -0.18 (`Latch_L`) and X 0.18 (`Latch_R`), from Z 0.18 to Z 0.26, so they bridge the joint between body and lid.

All sizes are the finished outside sizes. Round every outside edge with a three-segment bevel: 10 mm wide on the body and lid, 3 mm wide on the handle and latches. There should be no sharp outside edge left anywhere.

The whole prop may use at most 2,500 triangles. Every object must be a closed solid with its faces pointing outward. Put no other objects in the file.
