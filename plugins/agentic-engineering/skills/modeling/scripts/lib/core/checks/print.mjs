// What decides whether a part prints: walls, overhangs, and how it stands.
import { cross, middle } from "../mesh.mjs";
import { wallSamples } from "../solid.mjs";
import { at, round } from "../units.mjs";

/** The lowest height and a test for points on the bed, in the frame's up direction. */
function bedOf(ctx, reach) {
  const { mesh, frame } = ctx, height = (v) => mesh.P[3 * v + frame.h] * frame.sign, low = ctx.low()[2];
  return { low, on: (v) => height(v) <= low + reach };
}

/** Area lying flat on the bed, and the vertices that stand on it. */
function footprint(ctx, reach) {
  const { mesh, frame } = ctx, { on } = bedOf(ctx, reach), feet = new Set();
  let area = 0;
  for (const t of mesh.live) {
    const v = [0, 1, 2].map((k) => mesh.T[3 * t + k]);
    for (const p of v) if (on(p)) feet.add(p);
    if (v.every(on)) area += Math.max(0, -cross(mesh.P, mesh.T, t)[frame.h] * frame.sign) / 2;
  }
  return { area, points: [...feet].map((v) => [mesh.P[3 * v + frame.w], mesh.P[3 * v + frame.d]]) };
}

/** Convex hull, counter-clockwise (Andrew's monotone chain). */
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (list) => { const out = []; for (const q of list) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
  return p.length < 3 ? p : [...half(p), ...half(p.reverse())];
}

/** How far a point is inside a hull; negative outside it, 0 when the hull is a point or a line. */
export function margin(h, [x, y]) {
  if (h.length < 3) return 0;
  let inner = Infinity, near = Infinity;
  h.forEach((a, i) => {
    const b = h[(i + 1) % h.length], ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey);
    inner = Math.min(inner, (ex * (y - a[1]) - ey * (x - a[0])) / len);
    const t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / len ** 2));
    near = Math.min(near, Math.hypot(a[0] + t * ex - x, a[1] + t * ey - y));
  });
  return inner >= 0 ? inner : -near;
}

export const print = {
  wall: (ctx, spec) => {
    const why = ctx.unsound(), { mesh } = ctx;
    if (why) return [ctx.unmeasured("wall", `${why}, so there is no inside to measure across`)];
    const { samples, buried, unresolved } = wallSamples(mesh, ctx.samples ?? spec.with.samples);
    if (!samples.length) return [ctx.unmeasured("wall", "no sampled line gave a thickness")];
    if (unresolved > samples.length / 20) return [ctx.unmeasured("wall", `${unresolved} of ${samples.length + unresolved} sampled lines crossed the surface in a way that does not add up; the mesh may pass through itself`)];
    const thin = samples.filter((s) => s.thickness < spec.limit * (1 - 1e-6)), share = 100 * thin.reduce((x, s) => x + s.weight, 0), least = samples[0];
    let sum = 0;
    const fifth = samples.find((s) => (sum += s.weight) >= 0.05) ?? least;
    ctx.facts.wall = { least: round(least.thickness), fifthPercentile: round(fifth.thickness), samples: samples.length, thinSharePercent: round(share) };
    // A line near a sharp edge is truly short, so a profile's limit fails on a share of the area; a brief's holds everywhere.
    const allowed = spec.source === "brief" ? 0 : spec.with.failShare;
    return [ctx.stated("wall", !thin.length ? "pass" : share > allowed && spec.firm ? "fail" : "warn", least.thickness, spec, {
      where: `${mesh.partName(least.triangle)}, ${at(least.point)}`,
      method: `${samples.length} lines straight in from points spread by area${buried ? `, ${buried} more left out inside another shell` : ""}; a thin spot between samples can be missed`,
      why: `${thin.length ? `${round(share)}% of the area is thinner than ${round(spec.limit)} mm (past ${allowed}% fails); ` : ""}5% is at or under ${round(fifth.thickness)} mm`,
    })];
  },
  overhang: (ctx, spec) => {
    const why = ctx.unsound(), { mesh, frame } = ctx;
    if (why) return [ctx.unmeasured("overhang", `${why}, so which side faces down is not known`)];
    const { on } = bedOf(ctx, spec.with.bed), steep = Math.sin((spec.with.angle + spec.with.angleTolerance) * Math.PI / 180);
    let area = 0, largest = -1;
    for (const t of mesh.live) {
      const n = cross(mesh.P, mesh.T, t), len = Math.hypot(...n);
      if (!len || -n[frame.h] * frame.sign <= steep * len || [0, 1, 2].every((k) => on(mesh.T[3 * t + k]))) continue;
      area += len / 2;
      if (largest < 0 || mesh.area2[t] > mesh.area2[largest]) largest = t;
    }
    return [ctx.row("overhang", 100 * area / mesh.area, spec, {
      where: largest < 0 ? null : `${mesh.partName(largest)}, ${at(middle(mesh.P, mesh.T, largest))}`,
      method: `area leaning out more than ${spec.with.angle} degrees from vertical (a wall is 0, a ceiling 90), of the whole surface; faces on the bed left out`,
      why: largest < 0 ? null : `${round(area)} mm2; a bridge held at both ends is counted like a ledge`,
    })];
  },
  "bed.contact": (ctx, spec) => {
    const { area } = footprint(ctx, spec.with.bed);
    return [ctx.row("bed.contact", area, spec, { method: `faces turned down within ${spec.with.bed} mm of the lowest point` })];
  },
  stability: (ctx, spec) => {
    const why = ctx.unsound(), { mesh, frame } = ctx;
    if (why) return [ctx.unmeasured("stability", `${why}, so it has no centre of mass`)];
    const volume = ctx.facts.volume;
    if (!(volume > 0)) return [ctx.unmeasured("stability", "its shells hold no volume")];
    const centre = [0, 1, 2].map((k) => mesh.shells.reduce((s, x) => s + x.moment[k], 0) / volume + mesh.centre[k]);
    const h = hull(footprint(ctx, spec.with.bed).points), inside = margin(h, [centre[frame.w], centre[frame.d]]);
    const ok = inside > mesh.weld && inside >= spec.limit;
    return [ctx.stated("stability", ok ? "pass" : spec.firm ? "fail" : "warn", inside, spec, {
      where: `centre of mass ${at(centre)}`, method: "centre of mass, taken as solid, against the outline of what touches the bed",
      why: h.length < 3 ? "it stands on a point or an edge" : inside < 0 ? "it tips over" : null,
    })];
  },
};
