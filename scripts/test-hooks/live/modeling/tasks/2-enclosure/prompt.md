Please model a small electronics enclosure with a separate screw-on lid in Plasticity, which is already open on this machine. Save both parts in one file called `out.step` in the current folder, with the lid in its closed position on the base.

All sizes are in millimetres. X is the length, Y is the depth, Z is up. The closed box takes up X 0 to 100, Y 0 to 70, Z 0 to 33.

**Base** (Z 0 to 30)
- 100 x 70 x 30 outside, open at the top. Walls and floor are 2.5 thick.
- The four upright corners have radius 5 outside and radius 2.5 inside. Other edges stay sharp.
- Four round screw bosses, diameter 8, centred at (10, 10), (90, 10), (10, 60) and (90, 60) in X and Y. They stand on the floor, are joined to it, and reach the top of the base at Z 30.
- Each boss has a blind pilot hole, diameter 2.5, going 15 deep from its top.
- One cable hole, diameter 10, through the wall at X 100, centred at Y 35, Z 15. No other wall has a hole.

**Lid** (top plate Z 30 to 33)
- A flat plate 100 x 70 x 3 with the same radius 5 corners, resting on the rim of the base.
- Under the plate, a lip in the form of a closed ring reaches 4 down into the base, to Z 26. The lip is 1.5 thick, and there is a 0.25 gap between it and the inside of the base walls all the way round, corners included. The space inside the ring is open.
- Four screw clearance holes, diameter 3.4, straight through the plate, in line with the bosses.

The base and the lid must be two separate solid bodies that do not cut into each other, and nothing else may be in the file.
