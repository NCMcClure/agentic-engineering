Please model a print-in-place hinge in Plasticity, which is already open on this machine, and save it as `out.step` in the current folder. It gets printed already assembled, so the two halves must never touch, must turn freely, and must not be able to come apart.

All sizes are in millimetres. Model it lying open and flat. The hinge axis runs along X, at Y 0 and Z 4. Z is up. The hinge is 60 long, X 0 to 60, and the whole thing takes up Y -30 to 30 and Z 0 to 8.

**Leaf A** (the -Y side), one solid body
- A plate 3 thick, Z 0 to 3, covering X 0 to 60 and Y -30 to -4.5.
- Two knuckles, 8 in diameter around the hinge axis: one from X 0 to 20, one from X 40 to 60.
- At each knuckle the plate carries on at its full 3 thickness as far as Y 0, so that it joins the knuckle.
- A pin, 4 in diameter on the hinge axis, that runs between the two knuckles and is joined to both.

**Leaf B** (the +Y side), one solid body
- A plate 3 thick, Z 0 to 3, covering X 0 to 60 and Y 4.5 to 30.
- One knuckle, 8 in diameter around the hinge axis, from X 20.4 to 39.6, with a 4.8 diameter hole all the way through it for the pin.
- At this knuckle the plate carries on at its full 3 thickness as far as Y 0 to join it, without closing up the pin hole.

That leaves a 0.4 gap around the pin and at each end of the middle knuckle.

**Screw holes:** two in each leaf, diameter 4.5, straight down through the plate, at X 15 and X 45, on Y -18 for leaf A and Y 18 for leaf B.

Leaf B has to be able to swing up and over, from flat (0 degrees) to folded on top of leaf A (180 degrees), without hitting it. The file must hold these two bodies and nothing else.
