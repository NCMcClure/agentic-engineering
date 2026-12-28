// The checker: one file, one profile, perhaps a brief, and a row for every
// check they set a limit for. A check that has a limit and cannot be measured
// is a row that says so; one with no limit is listed as skipped. Nothing is
// dropped in silence.
import { MdlError } from "./args.mjs";
import { CHECKS } from "./catalogue.mjs";
import { detail } from "./checks/detail.mjs";
import { insertion } from "./checks/insertion.mjs";
import { measure, volumeOf } from "./checks/measure.mjs";
import { parts } from "./checks/parts.mjs";
import { print } from "./checks/print.mjs";
import { faces, polygonFacts, surface } from "./checks/surface.mjs";
import { checkRow } from "./contract.mjs";
import { Mesh } from "./mesh.mjs";
import { loadProfile, profileNames, PROPOSED } from "./profile.mjs";
import { readModel } from "./read/model.mjs";
import { sha256 } from "./result.mjs";
import { solidsOf } from "./solid.mjs";
import { frameOf, round } from "./units.mjs";

const RUN = { ...surface, ...faces, ...measure, ...print, ...detail, ...parts, ...insertion };

/** The numbers a check needs beside its limit; a brief can ask for one its profile leaves out, so another profile's are borrowed. */
function extras(id, profile) {
  const from = profile.limits[id]?.with ?? profileNames().map((n) => loadProfile(n).limits[id]?.with).find(Boolean) ?? {};
  return Object.fromEntries(Object.entries(from).map(([k, w]) => [k, w.value]));
}

/** What a check is held to: { limit, source, firm, warn?, with, brief? }, or null when nobody set anything. */
export function specFor(id, profile, brief) {
  const check = CHECKS[id], own = profile.limits[id], more = { with: extras(id, profile), unit: check.unit };
  if (brief && Object.hasOwn(brief.limits, id)) return { ...more, limit: brief.limits[id], source: "brief", firm: true };
  if (check.brief) {
    const said = brief?.[check.brief];
    if (said === null || said === undefined || (Array.isArray(said) && !said.length)) return null;
    const limit = id === "parts.names" ? 0 : ["pivot", "grid"].includes(id) ? said.limit : said;
    return { ...more, limit, brief: said, source: "brief", firm: true };
  }
  if (!own) return CHECKS[id].hold === "none" && brief?.requires.includes(id) ? { ...more, limit: 0, source: PROPOSED, firm: false } : null;
  return { ...more, limit: own.limit, warn: own.warn, source: own.source, firm: own.source !== PROPOSED && own.level !== "warn" };
}

const near = (limit) => 1e-9 * Math.abs(limit) + 1e-12;
const HOLDS = {
  max: (v, limit) => v <= limit + near(limit), min: (v, limit) => v >= limit - near(limit), same: (v, limit) => v === limit,
  range: (v, [lo, hi]) => (lo === null || v >= lo - near(lo)) && (hi === null || v <= hi + near(hi)),
};

/** The ids a check answers with, known before anything is measured. */
const idsOf = (id, spec) => (id === "size" ? Object.keys(spec.brief).map((s) => `size.${s}`) : ["contact", "clearance", "insertion"].includes(id) ? spec.brief.map((p) => `${id}.${p.id}`) : [id]);

/**
 * Measure a file. Returns { file, checks, required, skipped, facts, warnings }, ready for makeResult.
 * `profile` and `brief` are loaded ones; unit, up, weld (mm) and samples are the command's flags.
 */
export function checkFile(file, { profile, brief = null, unit = null, up = null, weld = null, samples = null }) {
  const model = readModel(file, { unit, up, assume: { unit: profile.unit, up: profile.up } });
  const frame = frameOf(model.up), warnings = [...new Set(model.warnings)], checks = [], skipped = [];
  if (!model.unitDeclared) warnings.push(`the file does not say its unit; ${model.unit} was assumed (--unit sets it)`);
  const ctx = { model, frame, profile, brief, samples, facts: { parts: [] }, mesh: null };
  ctx.stated = (id, state, value, spec, extra) => checkRow({ id, state, value: round(value), limit: Array.isArray(spec.limit) ? spec.limit.map(round) : round(spec.limit), unit: spec.unit || null, source: spec.source, ...extra });
  ctx.row = (id, value, spec, extra) => {
    const { hold } = CHECKS[["size.", "contact.", "clearance.", "insertion."].some((s) => id.startsWith(s)) ? id.slice(0, id.indexOf(".")) : id];
    const state = !HOLDS[hold](value, spec.limit) ? (spec.firm ? "fail" : "warn") : spec.warn !== undefined && !HOLDS[hold](value, spec.warn) ? "warn" : "pass";
    return ctx.stated(id, state, value, spec, extra);
  };
  ctx.unmeasured = (id, why) => checkRow({ id, state: "unmeasured", why });

  if (!model.unreadable.length) {
    const mesh = ctx.mesh = new Mesh(model, { weldMm: weld }), { w, d, h, sign } = frame, solids = solidsOf(mesh);
    if (mesh.degenerate.length === mesh.count) throw new MdlError(`${file}: not one of its ${mesh.count} triangles has an area`);
    ctx.size = { width: mesh.hi[w] - mesh.lo[w], depth: mesh.hi[d] - mesh.lo[d], height: mesh.hi[h] - mesh.lo[h] };
    /** The box's low corner as [width, depth, height], height counted upwards. */
    ctx.low = () => [mesh.lo[w], mesh.lo[d], sign > 0 ? mesh.lo[h] : -mesh.hi[h]];
    /** Why the mesh bounds no solid, or null. */
    ctx.unsound = () => {
      if (solids.open.length) return mesh.open.length ? `the mesh has ${mesh.open.length} open edge(s)` : "the mesh is wound both ways";
      return solids.inverted.length ? `${solids.inverted.length} shell(s) are inside out` : null;
    };
    ctx.facts = {
      size: Object.fromEntries(Object.entries(ctx.size).map(([k, v]) => [k, round(v)])), bounds: { min: mesh.lo.map(round), max: mesh.hi.map(round) },
      triangles: mesh.count, vertices: model.parts.reduce((n, p) => n + p.vertices, 0), points: mesh.V, weld: round(mesh.weld),
      area: round(mesh.area), volume: volumeOf(mesh), shells: mesh.shells.length, cavities: solids.cavities.size, openEdges: mesh.open.length,
      parts: model.parts.map((p, i) => ({ name: p.name, triangles: mesh.ranges[i].triangles, vertices: p.vertices, origin: p.origin?.map(round) ?? null })),
      ...(model.parts.every((p) => p.polygons) ? polygonFacts(mesh) : {}),
    };
  } else for (const u of model.unreadable) warnings.push(`'${u.part}' was not read: ${u.why}`);

  const blocked = model.unreadable.length ? `${model.unreadable.length} part(s) could not be read ('${model.unreadable[0].part}': ${model.unreadable[0].why}); export without compression to measure it` : null;
  for (const id of Object.keys(CHECKS)) {
    const spec = specFor(id, profile, brief);
    if (!spec) {
      const why = CHECKS[id].brief ? `the brief sets no ${CHECKS[id].brief}` : `neither the ${profile.name} profile nor the brief sets a limit`;
      if (brief?.requires.includes(id)) checks.push(ctx.unmeasured(id, why)); else skipped.push({ id, why });
    } else if (blocked && CHECKS[id].mesh !== false && CHECKS[id].hold !== "none") checks.push(...idsOf(id, spec).map((i) => ctx.unmeasured(i, blocked)));
    else checks.push(...RUN[id](ctx, spec));
    const own = profile.limits[id];
    if (spec?.source === "brief" && own && own.source !== PROPOSED && Number.isFinite(own.limit) && Number.isFinite(spec.limit) && (CHECKS[id].hold === "min" ? spec.limit < own.limit : spec.limit > own.limit)) warnings.push(`the brief loosens ${id} from ${own.limit} to ${round(spec.limit)}; the profile's limit comes from ${own.source}`);
  }
  if (typeof ctx.facts.volume === "number") ctx.facts.volume = round(ctx.facts.volume);
  return {
    file: { path: file, sha256: sha256(model.bytes), unit: model.unit, up: model.up }, checks, skipped, facts: ctx.facts, warnings,
    required: [...new Set([...(profile.required ?? []), ...(brief?.requires ?? [])])],
  };
}
