Please model a wooden chair in Blender, and save it as `out.glb` in the current folder. Blender's path is in the `PL_BLENDER` environment variable.

Work at real size in metres, in Blender's own axes: Z is up, the floor is Z 0, and the seat is centred on X 0, Y 0. Someone sitting on the chair faces -Y, so the backrest is on the +Y side. In the names below, `L` is the -X side, `R` is the +X side, `F` is front and `B` is back. Use a normal, uncompressed GLB export (Y up in the file, as Blender does by default).

Make each piece of wood its own object, with exactly these thirteen names:

- `Seat`: a flat board 0.45 x 0.45 and 0.04 thick, with its top at Z 0.46.
- `Leg_FL`, `Leg_FR`, `Leg_BL`, `Leg_BR`: four straight legs that splay outward. Cut level at any height, each leg is a 0.04 x 0.04 square. At the top, where it meets the underside of the seat, a leg is centred 0.18 from the middle of the chair in both X and Y. At the floor it is centred 0.22 from the middle in both X and Y. The legs are cut level at the top and at the floor.
- `Stretcher_L`, `Stretcher_R`: a horizontal rail on each side, joining that side's front leg to its back leg, 0.025 x 0.025 in section, centred at Z 0.15. Seen from above, each rail lies on the line between the centres of its two legs at that height.
- `Stretcher_Mid`: a horizontal rail across the middle at Y 0, joining the two side rails, 0.025 x 0.025 in section, centred at Z 0.15.
- `Post_L`, `Post_R`: two straight back posts that stand on top of the seat and lean backward. Cut level at any height, each post is a 0.03 x 0.03 square. They are centred on X -0.195 and X 0.195. At the seat they are centred on Y 0.195, and at their top, Z 0.90, on Y 0.275.
- `Slat_1`, `Slat_2`, `Slat_3`: three flat boards that join the two posts, 0.05 high and 0.015 thick, centred at Z 0.60, Z 0.72 and Z 0.84 from the bottom up. They follow the lean of the posts and sit in the middle of the posts' thickness.

Every joint must really meet: pieces that join have to touch, or go a little way into each other as a real joint does, with no visible gap. No rail or slat may stick out through the far side of the leg, rail or post it joins. The chair stands level on its four legs. Every object must be a closed solid with its faces pointing outward, and there must be no other objects in the file.
