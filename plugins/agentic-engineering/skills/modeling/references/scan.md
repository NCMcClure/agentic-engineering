# From photos and video to a scan in millimetres

Measured on one object, a steering wheel's hub, with RealityScan 2.2 on Windows. It is Epic Games' program, installed and signed in to by the person; nothing here installs or needs it.

## Frames and photos into one folder

```
ffmpeg -i back.mov -vf "thumbnail=10,setpts=N/TB" -fps_mode vfr -q:v 2 images/%04d.jpg
ffmpeg -noautorotate -i IMG_5199.jpeg -map_metadata -1 -q:v 2 images/P5199.jpg
```

- The first line keeps one good frame of every ten. One side of the object per scan, 150 to 300 frames. Turning the object over between two videos makes two scans.
- **Put the caliper photos in with the frames.** They are lined up together, and that is what gives the scale.
- **Strip the photos' metadata**, as the second line does. A phone writes where it was: RealityScan then places the scan on the globe, by a position good to metres, and writes the person's location into its files.

## The scan, with no window

```
RealityScan.exe -headless -stdConsole -set "appQuitOnError=true" -newScene -addFolder <images> -align -selectMaximalComponent -exportXMP -setReconstructionRegionAuto -calculateNormalModel -selectLargestModelComponent -exportSelectedModel <scan.ply> -quit
```

Run it in the background: about five minutes for 256 pictures on a fast desktop, and the whole machine. Give full paths. It lies in `C:\Program Files\Epic Games\RealityScan_2.2`. `-exportXMP` writes a camera file beside each picture it could line up; a photo without one did not take part.

## Scale from a ruler in two photos

A caliper's own ruler is the best scale there is: long, flat, and sharp. Find the same marks in both photos, 10 mm apart, at full size, and write down their pixels (crop and enlarge until a mark is several pixels wide). Save this and fill in its first lines:

```js
// Scale from a ruler seen in two photos. Fill in the four values, then: node ruler.mjs
import fs from "node:fs";
const size = [4032, 3024];                       // the photos' width and height in pixels
const photos = ["P1.xmp", "P2.xmp"];             // the camera files RealityScan wrote for them
const marks = [0, 10, 20, 30];                   // mm: the marks picked, the same ones in both photos
const pixels = [[[0, 0], [0, 0], [0, 0], [0, 0]], [[0, 0], [0, 0], [0, 0], [0, 0]]]; // where each mark is, photo by photo

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], less = (a, b) => a.map((v, k) => v - b[k]), far = (a, b) => Math.hypot(...less(a, b));
const cameras = photos.map((file) => {
  const x = fs.readFileSync(file, "utf8"), one = (k) => Number(new RegExp(`xcr:${k}="([^"]+)"`).exec(x)[1]), many = (k) => new RegExp(`xcr:${k}(?:>|=")([^<"]+)`).exec(x)?.[1].trim().split(/\s+/).map(Number);
  const R = many("Rotation");
  return { f: one("FocalLength35mm") / 36, u: one("PrincipalPointU"), v: one("PrincipalPointV"), R: [R.slice(0, 3), R.slice(3, 6), R.slice(6)], at: many("Position"), k: many("DistortionCoeficients") ?? [0, 0, 0] };
});
/** The way a pixel looks, in the scan's own axes. */
function ray({ f, u, v, R, k }, [px, py]) {
  const m = Math.max(...size), d = [(px - size[0] / 2 - u * m) / (f * m), (py - size[1] / 2 - v * m) / (f * m)];
  let p = d;
  for (let i = 0; i < 30; i++) { const r2 = p[0] ** 2 + p[1] ** 2, s = 1 + k[0] * r2 + k[1] * r2 ** 2 + k[2] * r2 ** 3; p = d.map((w) => w / s); }
  const c = [...p, 1], w = [0, 1, 2].map((j) => R[0][j] * c[0] + R[1][j] * c[1] + R[2][j] * c[2]);
  return w.map((q) => q / Math.hypot(...w));
}
const [A, B] = cameras, o = less(B.at, A.at), found = marks.map((mm, i) => {
  // The point halfway between the two lines where they pass closest, and how far apart they are there.
  const a = ray(A, pixels[0][i]), b = ray(B, pixels[1][i]), c = dot(a, b), s = (dot(o, a) - c * dot(o, b)) / (1 - c * c), t = (c * dot(o, a) - dot(o, b)) / (1 - c * c);
  const p = a.map((v) => v * s), q = b.map((v, k) => o[k] + v * t);
  return { mm, at: p.map((v, k) => (v + q[k]) / 2), miss: far(p, q) };
});
const last = found.at(-1), scale = (last.mm - found[0].mm) / far(last.at, found[0].at);
console.log(`scale ${scale.toFixed(4)} mm a unit`);
for (const [i, m] of found.entries()) console.log(`${m.mm} mm: the lines miss by ${(m.miss * scale).toFixed(2)} mm${i ? `; step ${(far(m.at, found[i - 1].at) * scale).toFixed(2)} mm, should be ${m.mm - found[i - 1].mm}` : ""}`);
```

Trust it when every step is within 0.1 mm of 10 and the lines miss by under 0.3 mm. A larger miss is a mark picked wrong, or two photos taken from nearly the same place. Then prove it on another reading, as the route says.

## What goes wrong

| What happens | What shows it | Do this |
| --- | --- | --- |
| The scale comes from one short reading, or from a guess at how much a scan swells. Every part was 2.9% too small, and looked right | A size that did not set it, cut with `--at` | The ruler above |
| Huge flat sheets close what the camera never saw: 0.2% of the triangles, 75% of the surface | `scan` leaves them out and says so | Nothing. `--keep-fills` brings them back |
| Down a deep hole the surface curls inward and ends, where no picture saw the bottom. `fit` takes it for something in the way | A cut through the hole | Trust the walls above it, and scan or measure the hole from its other side |
| Gloss black and mirrors scan as lumps or holes. Bare metal and matt plastic come out well | The height map | Measure those by caliper. A person can dust them with something matt |
| A plug hides part of an opening, so its outline is too small there | The outline is not as even as the opening in the photo | Take the clear side, or a convex hull |
| Two sides scanned apart do not share a frame | Nothing: each is right on its own | Line them up by features seen in both, such as a bore through the part, and keep them apart in the report |
