// fit: hold a model against a placed scan of the real thing, and say what of
// the scan is inside each part, how close the rest comes, and show both.
import path from "node:path";
import { emit, MdlError, parseArgs } from "../lib/core/args.mjs";
import { checkRow } from "../lib/core/contract.mjs";
import { readModel } from "../lib/core/read/model.mjs";
import { exitOf, makeResult, sha256, writeResult } from "../lib/core/result.mjs";
import { at, frameOf, mmPer, round } from "../lib/core/units.mjs";
import { allowances, compare, nearestOn, NOISE_TIMES, outline, partsOf, PLANES, ScanPoints } from "../lib/scan/fit.mjs";
import { placed, readFrame } from "../lib/scan/frame.mjs";
import { loadScan } from "../lib/scan/load.mjs";
import { put, startOutput } from "../lib/scan/output.mjs";
import { fitMap } from "../lib/scan/picture.mjs";

const HELP = `usage: mdl.mjs fit <model.glb|.gltf|.stl|.obj|.ply> --against <scan> --frame scan.json --out DIR [options]

Compare a model with a scan that mdl.mjs scan has placed. For each closed part: how many of the scan's points are
inside it and how deep, in how many separate places (clusters, deepest first), and how close the points outside it
come. The model is in the scan's frame, in mm with Z up; a GLB is turned from its own +Y up, so its (x, y, z) is
(x, -z, y) here.

  --against FILE         the scan: a mesh or a point cloud, the same file that was placed
  --frame scan.json      its placement, with a scale (mdl.mjs scan --scale)
  --out DIR              where the pictures and fit.result.json go
  --allow NAME=x0,y0,z0,x1,y1,z1
                         a box where the scan may be inside the part (a cable that will be moved); its points are
                         reported under NAME and do not count for the verdict. Repeat it for more boxes
  --clear MM             also fail a part that any point of the scan comes nearer to than this
  --group MM             points inside a part belong to one cluster when they are this close (default 3)
  --unit U, --up AXIS    what an STL, OBJ or PLY model is in, since none of them says (default mm, +Z)
  --size PX              pixels on the longer side of a picture, 200 to 4000 (default 900)
  --json                 print the result as JSON

A part fails when a cluster is deeper than the scan's noise: ${NOISE_TIMES} times the rms the placement measured on the main flat.
A cluster up to twice that deep still counts as noise when under 1 percent of its points are past it.
A part that is not closed, or has no scan near it, is not measured, and that is never a pass.
The pictures are cuts through the 8 deepest clusters past the noise, one flat and one upright: the part in blue, the
scan in grey, what is inside in red. A part with only noise inside gets its deepest cluster, and a part with nothing
inside gets one cut through the place where the scan comes closest.
This compares with a scan, not with the real thing: it is as right as the scan's scale and as fine as its noise.
Exit codes: 0 passed, 1 failed or incomplete, 2 usage, or a file that is broken.`;

const FLAGS = {
  against: { type: "string" }, frame: { type: "string" }, out: { type: "string" }, allow: { type: "string", multi: true }, clear: { type: "float" }, group: { type: "float", default: 3 },
  unit: { type: "string" }, up: { type: "string" }, size: { type: "int", default: 900 }, json: { type: "bool" },
};
/** How far from a part the scan is looked at, in mm, unless --clear needs more. */
const REACH = 10;
/** At most this many clusters, and this many closest places, are drawn. */
const DRAWN = 8;
/** At most this many clusters of a part are listed in the result; the number there were is always given. */
const LISTED = 50;

export function run(argv) {
  const opts = parseArgs(argv, FLAGS);
  if (opts.help) { emit(null, false, HELP); return 0; }
  if (opts._.length !== 1) throw new MdlError(opts._.length ? `one model at a time, got ${opts._.join(", ")}` : "name the model to compare (see --help)");
  for (const [flag, what] of [["against", "the scan to compare with: --against FILE"], ["frame", "the scan's placement: --frame scan.json, which mdl.mjs scan writes"], ["out", "the folder to write to: --out DIR"]]) if (!opts[flag]) throw new MdlError(`name ${what}`);
  if (!(opts.group > 0)) throw new MdlError("--group must be above 0");
  if (opts.clear !== undefined && !(opts.clear > 0)) throw new MdlError("--clear must be above 0");
  if (!(opts.size >= 200 && opts.size <= 4000)) throw new MdlError("--size must be from 200 to 4000");
  if (opts.unit) mmPer(opts.unit, "--unit");
  if (opts.up) frameOf(opts.up, "--up");
  const allow = allowances(opts.allow), placement = readFrame(path.resolve(opts.frame));
  if (placement.unit !== "mm") throw new MdlError(`${opts.frame} has no scale, so the scan is not in mm; run mdl.mjs scan with --frame ${opts.frame} --scale S first`);
  const { dir, file: resultFile } = startOutput(opts.out, "fit"), scan = loadScan(opts.against, { longest: placement.longest });
  if (scan.sha256 !== placement.source.sha256) throw new MdlError(`${opts.frame} places another file (${placement.source.file}, with other bytes) and not ${opts.against}; run mdl.mjs scan on this one with --frame ${opts.frame} if both hold the same coordinates`);
  const model = readModel(opts._[0], { unit: opts.unit ?? null, up: opts.up ?? null }), warnings = [...new Set([...model.warnings, ...scan.warnings])];
  if (!model.unitDeclared) warnings.push(`the model does not say its unit; ${model.unit} was assumed (--unit sets it)`);
  const { noise, scaleSource, frame } = placement, band = NOISE_TIMES * noise, reach = Math.max(REACH, 2 * (opts.clear ?? 0));
  const points = new ScanPoints(placed(scan.positions, frame), scan.triangles, opts.group / 2), found = partsOf(model).map((part) => ({ part, ...(part.why ? {} : compare(part, points, { noise, reach, group: opts.group, allow })) }));
  if (points.coarse) warnings.push("some of the scan's triangles are so large that they were filled in more coarsely than --group asks; something thin could be missed there");

  const limit = { limit: round(band), unit: "mm", source: `${NOISE_TIMES} x the scan's noise` }, checks = [];
  for (const f of found) {
    const id = `inside.${f.part.id}`, none = `no point of the scan is within ${reach} mm of it: is it in the scan's frame?`;
    const ids = [id, ...(opts.clear ? [`clearance.${f.part.id}`] : [])], why = f.part.why ?? (f.near ? null : none);
    if (why) { checks.push(...ids.map((i) => checkRow({ id: i, state: "unmeasured", why }))); continue; }
    const bad = f.clusters.filter((c) => !c.withinNoise), first = bad[0] ?? f.clusters[0];
    checks.push(checkRow({ id, state: bad.length ? "fail" : "pass", value: round(first?.deepest ?? 0), ...limit, where: first ? at(first.at) : null, method: "deepest point of the scan inside the part",
      why: bad.length ? `${bad.length} of ${f.clusters.length} cluster(s) are deeper than the noise` : f.clusters.length ? `${f.inside.count} point(s) inside, all within the scan's noise${first.deepest > band ? `: ${first.deeper} of ${first.count} are past the limit, which noise alone does` : ""}` : null }));
    if (opts.clear) {
      const gap = f.inside.count ? 0 : f.clearance.least ?? reach;
      checks.push(checkRow({ id: ids[1], state: gap < opts.clear ? "fail" : "pass", value: round(gap), limit: opts.clear, unit: "mm", source: "--clear", where: f.inside.count ? at(first.at) : f.clearance.at && at(f.clearance.at), method: "nearest point of the scan outside the part, or 0 when one is inside",
        why: f.inside.count ? `${f.inside.count} point(s) of the scan are inside it` : f.clearance.least === null ? `nothing is nearer than ${reach} mm` : null }));
    }
  }
  const required = checks.map((c) => c.id), files = [
    { path: opts._[0], role: "model", sha256: sha256(model.bytes), unit: model.unit, up: model.up }, { path: opts.against, role: "scan", sha256: scan.sha256, unit: `${frame.scale} mm a unit`, up: "as placed" }];
  const left = draw(found, points, { dir, files, allow, size: opts.size, noise, scaleSource });
  if (left) warnings.push(`${left} more cluster(s) or part(s) were not drawn; the deepest were`);
  const short = (c) => ({ count: c.count, deepest: round(c.deepest), typical: round(c.typical), withinNoise: c.withinNoise, at: c.at.map(round), centre: c.centre.map(round), box: { min: c.box.min.map(round), max: c.box.max.map(round) }, pictures: c.pictures ?? [] });
  const rounded = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(round) : round(v)]));
  const facts = {
    what: "a comparison with a scan of the real thing, not a measurement of it", scale: frame.scale, scaleSource, noise: round(noise), noiseLimit: round(band), group: opts.group, reach,
    scanPoints: scan.positions.length / 3, scanTriangles: scan.triangles ? scan.triangles.length / 3 : null, allow,
    parts: found.map((f) => (f.part.why ? { name: f.part.name, id: f.part.id, measured: false, why: f.part.why } : {
      name: f.part.name, id: f.part.id, measured: f.near, tested: f.tested, inside: rounded(f.inside), clusterCount: f.clusters.length, deeperThanNoise: f.clusters.filter((c) => !c.withinNoise).length, clusters: f.clusters.slice(0, LISTED).map(short), clearance: rounded(f.clearance), closest: f.pictures ?? [],
      allowed: Object.fromEntries(Object.entries(f.allowed).map(([k, v]) => [k, rounded(v)])),
    })),
  };
  const made = makeResult({ tool: { name: "mdl-fit", version: null, mode: "file" }, files, checks, required, facts, warnings, source: { script: path.basename(opts._[0]), sha256: sha256(model.bytes) } });
  const result = { ...made, summary: `${made.summary}. A comparison with a scan: scale ${frame.scale} mm a unit (${scaleSource}), noise ${three(noise)} mm rms` };
  writeResult(resultFile, result);
  emit(result, opts.json, report(result, opts));
  return exitOf(result);
}

const three = (v) => String(Number(v.toPrecision(3)));

// ---- the pictures ----------------------------------------------------------------------------------

const AXES = ["X", "Y", "Z"], SEEN = ["seen from +X", "seen from -Y", "seen from above"];
const slug = (name) => name.replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "part";

/** Draw the deepest clusters, and the closest place of each part that has none. Returns how many were left out. */
function draw(found, points, { dir, files, allow, size, noise, scaleSource }) {
  const measured = found.filter((f) => f.near), names = new Map(), basis = `scan noise ${three(noise)} mm rms; scale: ${scaleSource}`;
  for (const f of measured) { let s = slug(f.part.id), k = 2; while ([...names.values()].includes(s.toLowerCase())) s = `${slug(f.part.id)}-${k++}`; names.set(f, s.toLowerCase()); }
  const save = (name, bytes) => { files.push(put(dir, name, bytes, "picture")); return name; };
  const cut = (f, axis, value, middle, half, title, mark, notes) => {
    const [u, v] = PLANES[axis], { part } = f, window = [middle[u] - half, middle[v] - half, middle[u] + half, middle[v] + half];
    let slab = 0.5, shown = [];
    // A sparse scan may have little within half a millimetre of the cut; the slab grows until there is something to read.
    for (;; slab *= 2) {
      const lo = [], hi = [];
      lo[axis] = value - slab; hi[axis] = value + slab; lo[u] = window[0]; hi[u] = window[2]; lo[v] = window[1]; hi[v] = window[3];
      shown = [];
      points.each(lo, hi, (...p) => { const inside = part.isIn(...p); shown.push([p[u], p[v], !inside ? 0 : allow.some((a) => p.every((x, k) => x >= a.lo[k] && x <= a.hi[k])) ? 2 : 1]); });
      if (shown.length >= 300 || slab >= 2) break;
    }
    return fitMap({ outline: outline(part, axis, value), points: shown, mark: mark && Math.abs(mark.p[axis] - value) <= Math.max(slab, 1) ? { u: mark.p[u], v: mark.p[v], text: mark.text } : null },
      { window, size, axes: [AXES[u], AXES[v]], title: [title, `cut at ${AXES[axis]} = ${value.toFixed(2)} mm, ${SEEN[axis]}, the scan within ${slab} mm of it`, basis], notes });
  };
  // Specks of noise are not worth a picture each: where a part has nothing worse, its deepest one stands for them.
  const all = measured.flatMap((f) => f.clusters.map((c, i) => ({ f, c, n: i + 1 })).filter(({ c, n }) => !c.withinNoise || (n === 1 && f.clusters.every((x) => x.withinNoise)))).sort((a, b) => a.c.withinNoise - b.c.withinNoise || b.c.deepest - a.c.deepest);
  for (const { f, c, n } of all.slice(0, DRAWN)) {
    const size3 = c.box.max.map((v, k) => v - c.box.min[k]), mid = c.box.max.map((v, k) => (v + c.box.min[k]) / 2);
    // Across its longer way a cable is a dot and a wall is a line; the flat cut shows how long either is.
    const upright = size3[0] >= size3[1] ? 0 : 1;
    c.pictures = [2, upright].map((axis) => {
      // Through the centre, which cuts a wall or a ring squarely; through the deepest point when a bent cluster has nothing at its centre.
      const through = c.points.reduce((s, p) => s + (Math.abs(p[axis] - c.centre[axis]) <= 0.5), 0), value = through >= Math.min(20, c.count / 10) ? c.centre[axis] : c.at[axis];
      const [u, v] = PLANES[axis], half = Math.max(12, 0.5 * Math.max(size3[u], size3[v]) + 8), what = c.withinNoise ? ", within the scan's noise" : "";
      return save(`${names.get(f)}-cluster-${n}-${axis === 2 ? "flat" : "upright"}.png`, cut(f, axis, value, mid, half, `${f.part.id}, cluster ${n} of ${f.clusters.length}: ${c.count} points inside, ${c.deepest.toFixed(2)} mm at the deepest${what}`, { p: c.at, text: `${c.deepest.toFixed(2)} mm` }, []));
    });
  }
  const free = measured.filter((f) => !f.clusters.length && f.clearance.at).sort((a, b) => a.clearance.least - b.clearance.least);
  for (const f of free.slice(0, DRAWN)) {
    const p = f.clearance.at, on = nearestOn(f.part, p), way = on.map((v, k) => Math.abs(v - p[k]));
    // The cut has to hold the shortest way between the two: a flat one when they are side by side, else an upright one.
    const axis = way[2] <= Math.max(way[0], way[1]) ? 2 : way[0] >= way[1] ? 1 : 0;
    f.pictures = [save(`${names.get(f)}-closest.png`, cut(f, axis, p[axis], p, 15, `${f.part.id}: nothing of the scan is inside; here it comes closest, ${f.clearance.least.toFixed(2)} mm`, { p, text: `${f.clearance.least.toFixed(2)} mm` }, []))];
  }
  return Math.max(0, all.length - DRAWN) + Math.max(0, free.length - DRAWN);
}

// ---- the report --------------------------------------------------------------------------------------

const TOLD = 8;
function report({ facts: f, checks, warnings, files, summary }, opts) {
  const mm = (v) => v.toFixed(2), state = (id) => checks.find((c) => c.id === id), lines = [
    `${opts._[0]} against ${opts.against}`, "a comparison with a scan, not with the real thing:",
    `  scale   ${f.scale} mm a scan unit; ${f.scaleSource}`, `  noise   ${three(f.noise)} mm rms on its main flat; up to ${three(f.noiseLimit)} mm deep is taken for noise`,
    `  points  ${f.scanPoints}; two inside a part and within ${f.group} mm of each other are one cluster`];
  for (const p of f.parts) {
    lines.push("");
    if (!p.measured) { lines.push(`NOT MEASURED  ${p.id}: ${p.why ?? state(`inside.${p.id}`).why}`); continue; }
    const row = state(`inside.${p.id}`), gap = state(`clearance.${p.id}`), bad = [row, gap].some((r) => r?.state === "fail");
    lines.push(`${bad ? "FAIL" : "PASS"}  ${p.id}: ${p.inside.count ? `${p.inside.count} points inside (${(100 * p.inside.share).toFixed(2)}% of those in its box), deepest ${mm(p.inside.deepest)} mm, typically ${mm(p.inside.typical)}` : "nothing of the scan is inside"}`);
    lines.push(`      outside: ${p.clearance.least === null ? `nothing within ${p.clearance.within} mm` : `closest ${mm(p.clearance.least)} mm at ${at(p.clearance.at)}; the nearest 1% of the points within ${p.clearance.within} mm are under ${mm(p.clearance.nearest1Percent)}${p.clearance.measured < p.clearance.points ? ` (that figure from ${p.clearance.measured} of ${p.clearance.points} points)` : ""}`}${gap ? `; --clear asks for ${gap.limit}: ${gap.state}` : ""}`);
    lines.push(`      tested: all ${p.tested.own} points near it${p.tested.filled ? `, and ${p.tested.filled} filled in on large triangles` : ""}`);
    const real = p.clusters.filter((c) => !c.withinNoise), quiet = p.clusters.filter((c) => c.withinNoise), told = [...real, ...quiet.slice(0, real.length ? 0 : 1)].slice(0, TOLD);
    for (const c of told) lines.push(`      cluster ${p.clusters.indexOf(c) + 1}: ${c.count} points, deepest ${mm(c.deepest)} mm at ${at(c.at)}, box ${c.box.min.map((v, k) => mm(c.box.max[k] - v)).join(" x ")} mm, centre ${at(c.centre)}${c.withinNoise ? ", within the scan's noise" : ""}`);
    if (p.clusterCount > told.length) lines.push(`      and ${p.clusterCount - told.length} more: ${p.deeperThanNoise - real.slice(0, TOLD).length} deeper than the noise, the rest within it`);
    for (const [name, a] of Object.entries(p.allowed)) lines.push(`      allowed, ${name}: ${a.count ? `${a.count} points inside, deepest ${mm(a.deepest)} mm` : "nothing inside"}${a.least === null ? "" : `, closest outside ${mm(a.least)} mm`}`);
  }
  const drawn = files.filter((x) => x.role === "picture").map((x) => x.path);
  lines.push("", ...warnings.map((w) => `warning: ${w}`), `wrote to ${opts.out}: ${[...drawn, "fit.result.json"].join(", ")}`, summary);
  return lines.join("\n");
}
