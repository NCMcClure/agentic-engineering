// scan: stand a photogrammetry scan in a frame that can be measured in, and
// show what is in it: a height map, cuts with their circles, and the flats.
import fs from "node:fs";
import path from "node:path";
import { emit, MdlError, parseArgs } from "../lib/core/args.mjs";
import { makeResult, writeResult } from "../lib/core/result.mjs";
import { round } from "../lib/core/units.mjs";
import { findPlane, flipped, frameDoc, NOT_MM, placed, readFrame, rescaled, shifted, spun, standOn, unplaced, writeFrame } from "../lib/scan/frame.mjs";
import { circlesIn, cutAt, inWindow, LEVEL_DEGREES, levelsOf } from "../lib/scan/levels.mjs";
import { loadScan } from "../lib/scan/load.mjs";
import { numbers, put, startOutput } from "../lib/scan/output.mjs";
import { heightMap, shown, sliceMap, windowOf } from "../lib/scan/picture.mjs";

const HELP = `usage: mdl.mjs scan <scan.ply|.glb|.gltf|.stl|.obj> --out DIR [options]

Place a scan of a real object in a working frame: millimetres, Z up, its main flat at z = 0. The scan's own file
is never changed or copied; DIR/scan.json holds the placement, and fit reads the scan through it.

  --out DIR              where scan.json, the pictures and scan.result.json go
  --scale S              millimetres in one unit of the scan; without it nothing is in mm, and everything says so
  --scale-from TEXT      how that number was found ("the boss, 24.0 mm by caliper"); kept, and repeated in reports
  --frame scan.json      start from this placement instead of finding one; the options below are applied to it
  --near x,y,z[,r]       look for the flat only within r of this point (r: a twentieth of the scan's size). With
                         --frame it is read off that placement's height map: X and Y from the axes, Z from the
                         colours. Without, it is in the scan's own units
  --plane nx,ny,nz,d     use this plane, n.p = d in the scan's own units
  --flip                 turn it over, half a turn about X. A placement is always a rotation, never a mirror
  --origin x,y           the point that becomes 0,0: read it off the pictures or the circles
  --turn DEG             then turn the scan about Z, counterclockwise seen from above

  --keep-fills           keep the huge flat triangles a scanner closes gaps with. They are left out unless this is
                         said, here and in fit, since they are no part of the object

Up is the side the camera saw. The options apply in that order, whatever order they are written in.

  --at Z[,Z...]          cut the scan at these heights: a picture of each, and the circles in it (centre, diameter,
                         rms, how much of the circle is there, inner for a hole and outer for a boss)
  --range lo,hi          the heights the colours stretch over (default: all but the outer 1 percent at each end)
  --window x0,y0,x1,y1   the part to draw, and to look for flats and circles in (default: all of it but strays)
  --from above|below     the side the height map is seen from; from below, X runs to the left (default above)
  --size PX              pixels on the longer side of a picture, 200 to 4000 (default 1000)
  --json                 print the result as JSON

It also lists the main level flats with their heights, which is how a step or the top of a boss is read. The rms of
the main flat is taken as the scan's noise. Lengths are in mm once --scale is given.
Exit codes: 0 done, 2 usage, or a file that is broken.`;

const FLAGS = {
  out: { type: "string" }, scale: { type: "float" }, "scale-from": { type: "string" }, frame: { type: "string" }, near: { type: "string" }, plane: { type: "string" }, flip: { type: "bool" }, origin: { type: "string" },
  turn: { type: "float" }, "keep-fills": { type: "bool" }, at: { type: "string" }, range: { type: "string" }, window: { type: "string" }, from: { type: "string", default: "above" }, size: { type: "int", default: 1000 }, json: { type: "bool" },
};

/** The flags held to their shapes, before anything is read. */
function asked(opts) {
  if (opts._.length !== 1) throw new MdlError(opts._.length ? `one scan at a time, got ${opts._.join(", ")}` : "name the scan to place (see --help)");
  if (!opts.out) throw new MdlError("name the folder to write to: --out DIR");
  if (opts.scale !== undefined && !(opts.scale > 0)) throw new MdlError("--scale is millimetres in one unit of the scan, above 0");
  if (opts.near && opts.plane) throw new MdlError("--near looks for the flat and --plane gives it: use one of them");
  if (!["above", "below"].includes(opts.from)) throw new MdlError(`--from is above or below, got '${opts.from}'`);
  if (!(opts.size >= 200 && opts.size <= 4000)) throw new MdlError("--size must be from 200 to 4000");
  const near = opts.near && numbers(opts.near, "--near", [3, 4], "x,y,z or x,y,z,r"), plane = opts.plane && numbers(opts.plane, "--plane", [4], "nx,ny,nz,d");
  if (near && near.length === 4 && !(near[3] > 0)) throw new MdlError("--near takes a radius above 0 as its fourth number");
  const length = plane && Math.hypot(...plane.slice(0, 3));
  if (plane && !(length > 0)) throw new MdlError("--plane needs a direction: nx,ny,nz cannot all be 0");
  const range = opts.range && numbers(opts.range, "--range", [2], "lo,hi"), window = opts.window && numbers(opts.window, "--window", [4], "x0,y0,x1,y1");
  if (range && !(range[1] > range[0])) throw new MdlError("--range wants the lower height first");
  if (window && !(window[2] > window[0] && window[3] > window[1])) throw new MdlError("--window wants its low corner first: x0,y0,x1,y1");
  return {
    near, range, window, plane: plane && { n: plane.slice(0, 3).map((v) => v / length), d: plane[3] / length },
    origin: opts.origin ? numbers(opts.origin, "--origin", [2], "x,y") : null, heights: opts.at ? [...new Set(numbers(opts.at, "--at"))] : [],
  };
}

/** The placement: an earlier one or a new one, with the options applied. Returns { frame, scaleSource, plane, noise } and adds to `warnings`. */
function place(scan, opts, want, before, warnings) {
  let frame, noise, plane, scaleSource = before?.scaleSource ?? null;
  if (before && before.source.sha256 !== scan.sha256) warnings.push(`that placement was made for another file (${before.source.file}); it is right here only if both hold the same coordinates`);
  if (opts.scale !== undefined) scaleSource = opts.scaleFrom ?? "given with --scale, and nobody said how it was found";
  else if (opts.scaleFrom !== undefined) { if (scaleSource === null) throw new MdlError("--scale-from says how --scale was found: give --scale too"); scaleSource = opts.scaleFrom; }
  const scale = opts.scale ?? before?.frame.scale ?? 1;
  if (!before || want.near || want.plane) {
    const reach = want.near && (before ? { point: unplaced(want.near.slice(0, 3), before.frame), r: want.near[3] ? want.near[3] / before.frame.scale : 0.05 * boxOf(scan.positions) } : { point: want.near.slice(0, 3), r: want.near[3] ?? 0.05 * boxOf(scan.positions) }), found = findPlane(scan, { plane: want.plane, near: reach });
    let up;
    if (before) up = Math.sign(found.n[0] * before.frame.R[2][0] + found.n[1] * before.frame.R[2][1] + found.n[2] * before.frame.R[2][2]) || 1;
    else if (found.facing !== null) {
      up = found.facing < 0 ? -1 : 1;
      if (Math.abs(found.facing) < 0.3) warnings.push("the flat's triangles face both ways, so which side is up is a guess: look at the height map, and --flip turns it over");
    } else {
      // More of the object stands on its base than hangs under it, which is only a guess.
      let above = 0;
      for (let i = 0; i < scan.positions.length; i += 3) above += Math.sign(found.n[0] * scan.positions[i] + found.n[1] * scan.positions[i + 1] + found.n[2] * scan.positions[i + 2] - found.d);
      up = want.plane || above >= 0 ? 1 : -1;
      warnings.push(`the file states no way its points face, so which side is up ${want.plane ? "was taken from --plane" : "is a guess"}: look at the height map, and --flip turns it over`);
    }
    const old = before?.frame, origin = old ? old.R[0].map((_, k) => -(old.R[0][k] * old.t[0] + old.R[1][k] * old.t[1] + old.R[2][k] * old.t[2]) / old.scale) : found.centre;
    frame = standOn(found, up, scale, origin, old?.R[0]);
    noise = found.rms * scale;
    plane = { how: found.how, normal: found.n.map((v) => v * up), d: found.d * up, share: round(found.share), rms: noise };
  } else {
    frame = rescaled(before.frame, scale);
    noise = before.noise * scale / before.frame.scale;
    plane = before.plane && { ...before.plane, rms: noise };
  }
  if (opts.flip) { frame = flipped(frame); if (plane) plane = { ...plane, normal: plane.normal?.map((v) => -v), d: -plane.d }; }
  if (want.origin) frame = shifted(frame, want.origin);
  if (opts.turn) frame = spun(frame, opts.turn);
  return { frame, scaleSource, plane, noise };
}
const boxOf = (P) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; } return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); };

const plain = (v) => String(Number(v.toPrecision(6)) + 0);

export function run(argv) {
  const opts = parseArgs(argv, FLAGS);
  if (opts.help) { emit(null, false, HELP); return 0; }
  const want = asked(opts), file = opts._[0], before = opts.frame ? readFrame(path.resolve(opts.frame)) : null;
  const { dir, file: resultFile } = startOutput(opts.out, "scan"), frameFile = path.join(dir, "scan.json");
  if (fs.existsSync(frameFile)) readFrame(frameFile);
  const scan = loadScan(file, { longest: opts.keepFills ? null : "auto" }), warnings = [...scan.warnings], { frame, scaleSource, plane, noise } = place(scan, opts, want, before, warnings);
  const mm = scaleSource !== null, unit = mm ? "mm" : NOT_MM;
  if (!mm) warnings.unshift(`no --scale was given: every length here is in ${NOT_MM}`);
  const P = placed(scan.positions, frame), surface = { positions: P, triangles: scan.triangles, normals: scan.normals && placed(scan.normals, { ...frame, scale: 1, t: [0, 0, 0] }) };
  const looked = want.window ? inWindow(surface, want.window) : surface, levels = levelsOf(looked, noise), window = want.window ?? windowOf(P), name = path.basename(file), files = [], says = mm ? `scale ${plain(frame.scale)} mm a scan unit: ${scaleSource}` : `NO SCALE: ${NOT_MM}`;
  if (windowIsEmpty(P, window)) warnings.push("nothing of the scan lies in that --window");
  const map = heightMap(surface, { window, size: opts.size, range: want.range, below: opts.from === "below", unit, title: [`${name} seen from ${opts.from === "below" ? "BELOW (-Z), so X runs to the left" : "above (+Z)"}, coloured by height`, says] });
  files.push(put(dir, "height-map.png", map.png, "picture"));
  const slab = Math.max(3 * noise, 0.002 * Math.max(window[2] - window[0], window[3] - window[1])), slices = want.heights.map((z) => {
    const cut = cutAt(looked, z, slab), circles = circlesIn(cut, noise), picture = `slice-z${plain(z)}.png`;
    files.push(put(dir, picture, sliceMap(cut, circles, { window, size: opts.size, unit, title: [`${name} cut at z = ${plain(z)}, seen from above`, says] }), "picture"));
    return { z, picture, points: cut.X.length, circles: circles.map((c) => ({ ...c, ...Object.fromEntries(["x", "y", "diameter", "rms", "covered"].map((k) => [k, round(c[k])])) })) };
  });
  const source = { file: name, sha256: scan.sha256, format: scan.format, points: P.length / 3, triangles: scan.triangles ? scan.triangles.length / 3 : null };
  const doc = frameDoc({ frame, source, scaleSource, plane, noise, longest: scan.longest });
  writeFrame(frameFile, doc);
  files.unshift({ path: "scan.json", role: "placement", sha256: null, unit: null, up: null });
  const facts = { unit, scale: frame.scale, scaleSource, noise: round(noise), plane, points: source.points, triangles: source.triangles, colourRange: map.range.map(round), levels: levels.map((l) => ({ ...l, z: round(l.z), area: round(l.area), rms: round(l.rms) })), slices };
  const result = makeResult({ tool: { name: "mdl-scan", version: null, mode: "file" }, files, facts, warnings, source: { script: name, sha256: scan.sha256 }, summary: "the scan was placed; nothing was judged" });
  writeResult(resultFile, result);
  emit(result, opts.json, report(result, opts, name));
  return 0;
}
const windowIsEmpty = (P, [x0, y0, x1, y1]) => { for (let i = 0; i < P.length; i += 3) if (P[i] >= x0 && P[i] <= x1 && P[i + 1] >= y0 && P[i + 1] <= y1) return false; return true; };

/** The placement as a person reads it. */
function report({ facts: f, files, warnings }, opts, name) {
  const u = f.unit === "mm" ? "mm" : "units", n = (v) => shown(v, u === "mm").padStart(9), rms = (v) => shown(v, u === "mm", 3).padStart(9), lines = [
    `${name}: ${f.points} points, ${f.triangles === null ? "no faces (a point cloud)" : `${f.triangles} triangles`}`,
    f.unit === "mm" ? `scale: ${f.scale} mm a scan unit; ${f.scaleSource}` : `scale: none. EVERY LENGTH BELOW IS IN ${NOT_MM.toUpperCase()}`,
    `z = 0 is ${f.plane ? `${f.plane.how}; it holds ${(100 * f.plane.share).toFixed(1)}% of the surface looked at` : "as the placement had it"}`,
    `noise: ${f.noise} ${u} (rms of that flat)`,
    "", `level flats, largest first (faces within ${LEVEL_DEGREES} degrees of level):`, `        z  ${f.triangles === null ? "   points" : `    area ${u}2`}        rms  faces`,
    ...f.levels.map((l) => `${n(l.z)}  ${(l.area === null ? String(l.points) : shown(l.area, u === "mm", 1)).padStart(f.triangles === null ? 9 : 10 + u.length)}  ${rms(l.rms)}  ${l.faces}`),
  ];
  for (const s of f.slices) {
    lines.push("", `cut at z = ${plain(s.z)}: ${s.points ? `${s.circles.length} circle(s)` : "nothing of the scan is there"}, ${s.picture}`);
    if (s.circles.length) lines.push("   #  diameter         x         y        rms  covered  side", ...s.circles.map((c, i) => `${String(i + 1).padStart(4)} ${n(c.diameter)} ${n(c.x)} ${n(c.y)}  ${rms(c.rms)}  ${`${Math.round(100 * c.covered)}%`.padStart(7)}  ${c.side}`));
  }
  lines.push("", ...warnings.map((w) => `warning: ${w}`), `wrote to ${opts.out}: ${files.map((x) => x.path).join(", ")}, scan.result.json`);
  return lines.join("\n");
}
