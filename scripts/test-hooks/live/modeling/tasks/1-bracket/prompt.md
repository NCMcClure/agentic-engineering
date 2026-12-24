Please model an L-shaped mounting bracket in Plasticity, which is already open on this machine, and save it as `out.step` in the current folder. I will have it machined, so the sizes matter.

All sizes are in millimetres. X runs along the width, Y runs from front to back, and Z is up. Put the lower front left corner of the bracket's outline (where it would be before any rounding) at X 0, Y 0, Z 0.

- **Base plate:** 80 wide (X), 50 deep (Y), 6 thick. It lies flat, with its underside at Z 0.
- **Upright plate:** 80 wide, 6 thick, standing at the back edge, so it takes up Y 44 to 50. The bracket is 60 tall in total.
- **Inside corner:** a radius 8 fillet where the top of the base meets the front of the upright, along the full width.
- **Rounded corners:** radius 10 on the two front corners of the base (seen from above) and radius 10 on the two top corners of the upright (seen from the front). All other edges stay sharp.
- **Two mounting holes in the base:** diameter 6.5, straight through, centred at X 15, Y 18 and X 65, Y 18. Each has a counterbore from the top, diameter 12 and 3 deep.
- **One hole in the upright:** diameter 20, straight through from front to back, centred at X 40, Z 38.

The bracket must be one solid body, and the only thing in the file.
