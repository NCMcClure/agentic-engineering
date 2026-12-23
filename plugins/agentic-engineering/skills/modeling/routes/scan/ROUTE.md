---
name: scan
description: >
  Use when a part has to fit, hold, or copy a real object that is known from photos, a video, a 3D scan, or caliper
  readings: turns them into measured numbers for the brief, and later holds the finished part against the scan.
argument-hint: "<the object, and where its photos or scan are>"
---

# scan

`W` below is `../..` from the directory this file is in: the area's own directory. Write it out as an absolute path wherever a command says `W`.

It ends with a placed scan in mm and a list of sizes, each with where it came from and how far off it may be. `brief` takes that list. After the build, come back for step 6.

## 1. Look at what there is

Open every photo, at full size where it shows a hole, a thread, or a caliper's display. Write down each reading with **what the jaws are on**: a reading put on the wrong feature is worse than none.

- **A hole is not a screw hole.** Look into it. Without a visible thread, call it "thread unknown" and ask.
- **What moves is not the object.** Cables, plugs, and tape will be in the scan too. List them now.
- Missing something? Ask for all of it in one message: a slow video round each side, at an even distance and with even light; each caliper reading photographed twice, from two angles, with the ruler's marks sharp; and a close look into any hole that will carry a load.

## 2. Make the scan

[scan.md](../../references/scan.md) has the commands for RealityScan, run without a window, which take a video and the caliper photos to a mesh in a few minutes. Use what is installed, and install nothing unasked. With no such program, work from the calipers and the photos alone, say that the shapes between the readings are guesses, and print a thin test piece before the part.

## 3. Place it

```
node "W/scripts/mdl.mjs" scan scan.ply --out placed --scale 4.155 --scale-from "ruler marks in two photos"
node "W/scripts/mdl.mjs" scan scan.ply --frame placed/scan.json --out plate --near 85,50,92,25 --origin 52.2,84.3
```

- **The first run finds the largest flat**, which is often the table. Read the point you want off its height map (X and Y from the axes, Z from the colours) and name it with `--near`.
- **Open the height map every time.** Hold it beside a photo from the same side: is the odd feature, a tab or a plug, on the right side? The command never mirrors a scan. A photo of the back read as if it were the front does.
- Put the origin on the axis the part turns or slides on: `--at 5,10` cuts the scan at those heights and lists the circles with their centres.

## 4. Get the scale right

Everything the part has to fit is wrong by as much as the scale is, and a wrong one looks fine.

- Take it from the ruler method in [scan.md](../../references/scan.md), or from one long, sharp size, never from a short one or a soft edge.
- **Prove it on a reading that did not set it.** Cut the scan at that feature with `--at` and compare. Two known sizes that disagree by 2% mean that one of them is on another feature, or the scale is wrong. Find out which; do not average.
- A scan rounds edges off: outer sizes may read a little large and holes a little small.

## 5. Hand over the numbers

For each size the part needs: the value, where it came from (caliper, scan, product drawing, guess), and how far off it may be. The scan's noise is in the report; a height or a circle over many points is better than that, a single edge is worse. Then go to `W/routes/brief/ROUTE.md`. A size that is only a guess goes into the design as something that adjusts.

A shape traced from the scan is not ready to build from: something may have hidden part of it, and noise leaves notches. Straighten it, then draw it over the height map.

## 6. Hold the part against the scan

Model the part in the scan's frame, so that nothing has to be moved. Then:

```
node "W/scripts/mdl.mjs" fit out/01/10_part.glb --against scan.ply --frame plate/scan.json --out fit
```

It lists where the scan runs into each part, deepest first, and draws a cut through each place. **Open the pictures before changing anything.** A line along the part's own edge is metal in the way: fix the part. A blob or a string through the middle of it is a cable: say it has to be moved, and name it with `--allow`, which keeps it in the report and out of the verdict. A ragged skirt that curls across a deep hole and stops is where the camera saw no further: check that hole from its other side, or by caliper. Look at the shallow ones too: a slot half a millimetre to one side is shallow, and binds.

`fit` is as right as the scale and as fine as the noise. For whether the piece can get there at all, put `insertions` in the brief.

*Done when: the scale is proved on a size that did not set it, the height map agrees with a photo, every number has a source and an error, and, once there is a part, every place where the scan runs into it has been seen in a picture and explained.*
