Please model one piece of a modular building kit in Blender, a wall section with a window opening, and save it as `out.glb` in the current folder. Blender's path is in the `PL_BLENDER` environment variable. Copies of the piece get snapped side by side on a 2 metre grid in a game level, so they have to line up with no gap, overlap or step.

Work at real size in metres, in Blender's own axes: X runs along the wall, the front faces -Y, Z is up. Use a normal, uncompressed GLB export (Y up in the file, as Blender does by default).

- One object, named `Wall_Window_2m`.
- Its origin (pivot) is at the bottom left of the wall seen from the front, in the middle of the wall's thickness. Place the object with its origin at the world origin, with no rotation and a scale of 1.
- **Wall:** exactly 2.00 long (X 0 to 2), 3.00 high (Z 0 to 3) and 0.20 thick (Y -0.10 to 0.10).
- **Window opening:** a rectangle 1.00 wide and 1.20 high, straight through the wall, from X 0.50 to 1.50 and Z 0.90 to 2.10. Leave it empty, with no glass.
- **Window trim:** a flat border 0.05 wide around the opening on the front only, on all four sides, standing 0.02 out from the wall. It surrounds the opening and does not make it smaller.
- **Skirting:** a strip along the bottom of the front, 0.12 high and standing 0.02 out from the wall, running the full 2.00 length.
- The back is flat. The left and right ends are flat and square, exactly at X 0 and X 2. Do not bevel or round any edges.

The piece must be one continuous, closed mesh with its faces pointing outward: the trim and skirting are part of the wall's surface, not separate pieces pushed into it. Use at most 300 triangles, and put no other objects in the file.
