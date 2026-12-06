# Framing a shot

A render is the costly way to learn that a head is cut off. Each rule below has its reason, and a way to check it from numbers before any frame exists. `P` below is the route's `P`.

## The check

```
P camera sample <move.json> --subject <x,y,z> --t 0 --t <end>
```

Each row says where that point lands, `(u, v)` from the top-left corner with `(0.5, 0.5)` the centre, how far away it is, and whether it is in frame, beside every channel and the `hfov`. Sample more than one point: the eyes, the top of the head, the thing looked at. The frame's width at the subject is `2 x depth x tan(hfov / 2)`, so a subject's share of the frame is its own width over that. Check the first and last instants of every move, since both must be compositions.

## Size: how much the shot carries

`shots.json` takes these sizes, and the jump-cut rule reads them.

| Size | Carries |
| --- | --- |
| `extreme-wide`, `wide` | where we are, and how small or alone the subject is in it |
| `full`, `medium-wide` | the whole body, and what it does in the space |
| `medium` | a person at talking distance: gesture and face together |
| `medium-close`, `close` | the face, and what it gives away |
| `extreme-close`, `insert` | one detail the story turns on: an eye, a dial, a line of a log |

Go closer as a beat matters more, and no closer than it deserves: a close shot spent on nothing teaches the viewer to ignore the next one.

## Angle

`eye` is neutral and is the default. `low` gives the subject weight, `high` takes it away, and `overhead` turns a scene into a diagram. `dutch` tips the horizon and says something is off, so it needs a reason in the beat. `over-shoulder` and `pov` place the viewer with one person. An angle is a statement about power or allegiance, so do not change it by accident between two shots of one subject.

## Lens and compression

The same subject size can come from near on a wide lens or from far on a long one, and the pictures differ. Near and wide (24 mm) stretches depth: the background shrinks away, and a face bulges. Far and long (85 mm and up) stacks the layers: the background looms large and close. Pick the distance for the perspective you want, then the focal length for the size. Sample both versions: the subject's place can match while `hfov` and depth show how much background each takes in.

## Depth of field

A wide aperture on a long lens isolates: the subject is sharp and the rest is not, which tells the viewer where to look. The same softness hides anything else the shot needs read. When a screen, a label or a title must be legible, stop down or put it on the focus plane, and check that `focus` equals the depth `sample` reports for that point. A preview in Blender's Workbench draws no depth of field at all, so judge focus only from a render made with `--dof`.

## Placing the subject

- **Headroom.** In a medium shot, leave a small gap above the head: sample the top of the head, and expect `v` between about 0.05 and 0.15. Less crops the head; much more makes the subject sink.
- **Lead room.** Leave more space on the side a subject faces or moves toward, so `u` sits behind centre along their line. Space behind them reads as something coming.
- **Thirds.** A subject at `u` or `v` near 0.33 or 0.67 leaves the frame something to balance against. Centre is for symmetry, confrontation, and a `dolly-zoom`.
- **Leading lines.** Edges that run toward the subject carry the eye there. Lines that run out of frame carry it out.
- **Depth layers.** Put something in front of and behind the subject. A move over a flat scene shows no parallax, so a truck there looks like a pan.

Hold each of these through the move, not only at its start. A push-in that keeps the eyes on the upper third at both ends is planned; one that lets them drift is not.

## Screen direction and the line

Two subjects that face each other make a line between them. Keep the camera on one side of it across cuts, and the one on the left stays on the left. Cross it, and they appear to swap or to face the same way. The same holds for travel: a subject moving left to right in one shot keeps that direction in the next. To cross on purpose, show the crossing inside a moving shot, or cut to a neutral shot on the line first.

## Cutting between two shots of one subject

Two clips in a row that show one subject at the same size and angle read as a glitch, which is the cut check's `jump-cut` warning. Change the size by at least two steps of the table, or the angle by about 30 degrees, and preferably both. Otherwise put a shot of something else between them.

## Title-safe area

Keep words and anything the viewer must read inside the middle 90 percent of the frame (`u` and `v` from 0.05 to 0.95), and inside 80 percent when the film will be cropped for another shape. Screens and players cover the edges, and a title's reading time is the cut check's `title-unread` warning.
