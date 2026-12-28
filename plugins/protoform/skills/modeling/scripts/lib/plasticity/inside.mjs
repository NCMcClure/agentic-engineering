// What runs inside Plasticity. `inside` is sent as its own source text, so it
// uses only the app's globals (op, ev, q, find, scene, render, capture, io,
// enums) and what it is handed: a job, and the user's script as a function.
//
// HOW A SCRIPT IS WRITTEN. It is the body of a synchronous JavaScript
// function, in metres and radians with Z up, and it returns its parts by name:
//
//   return { base: box.results, pin: pinId };
//
// A value is a body id, a list of them, an operation's report, or a q query.
// Returning one of those alone names the part after the script's file. The
// run's parameters are in `params`, frozen; one the script never reads is
// reported, since it is most often misspelt. Every other body the script leaves
// behind is reported, so construction geometry is deleted with op.delete.
//
// WHAT A SCRIPT IS KEPT FROM. Its `io.export`, `viewport` and `selection` are
// stand-ins, and its `scene` refuses to rename, hide, move or paint anything
// that was in the document. `op` is not fenced: a script may pass any id to
// it, and may reach the real globals through globalThis. So every body that
// was there is measured before and after, and each report is read for one it
// touched. In a commit a difference throws, and an error rolls the whole
// script back: that is the guard inside the app, where no edit can slip in
// between. Not seen: an attribute, or a finish set on an old body through
// globalThis.

/** Lines the wrapper puts above the user's first line, so an error can be given in the script's own line numbers. */
export const LINES_ABOVE = 2;
/** What starts a log line that is the wrapper's and not the script's. */
export const STACK = "mdl-stack ";
/** And what starts the one that lists the parameters a script had not read when it threw. */
export const UNREAD = "mdl-unread ";

/** The text to execute: the job as data, the user's script as a function, then `inside`. */
export function codeOf(job, script = null) {
  return [
    `const JOB = JSON.parse(${JSON.stringify(JSON.stringify(job))});`,
    "const USER = function (params, op, sketch, io, scene, selection, viewport) { return (function () {",
    script ?? "",
    "}).call(undefined); };",
    `return (${inside})(JOB, ${script === null ? "null" : "USER"});`,
  ].join("\n");
}

/* global op, sketch, io, scene, ev, q, find, render, capture, enums, print */
export function inside(job, user) {
  const list = (v) => Array.from(v ?? []);
  const KINDS = { solid: "solids", sheet: "sheets", curve: "curves" };
  const count = (found, i) => found.offsets[i + 1] - found.offsets[i];

  /** Measure bodies so that a later look can tell whether one changed. A body that is gone has `gone`. */
  function sign(bodies) {
    if (!bodies.length) return [];
    const ids = bodies.map((b) => b.id), mass = ev.massProperties(ids, 1), boxes = ev.boxes(ids).bboxes, faces = find.faces(ids), edges = find.edges(ids), vertices = find.vertices(ids);
    return bodies.map((b, i) => (mass.errors[i] !== 0 ? { ...b, gone: true } : {
      ...b, amount: mass.amounts[i], periphery: mass.peripheries[i], centroid: list(mass.centroids).slice(3 * i, 3 * i + 3), box: list(boxes).slice(6 * i, 6 * i + 6),
      faces: count(faces, i), edges: count(edges, i), vertices: count(vertices, i),
    }));
  }
  const near = (a, b, scale) => Math.abs(a - b) <= 1e-9 * Math.max(scale, Math.abs(a), Math.abs(b));
  function difference(a, b) {
    if (b.gone) return "deleted";
    if (!near(a.amount, b.amount, 0) || !near(a.periphery, b.periphery, 0) || a.faces !== b.faces || a.edges !== b.edges || a.vertices !== b.vertices) return "reshaped";
    return [...a.centroid, ...a.box].every((v, i) => near(v, [...b.centroid, ...b.box][i], 1)) ? null : "moved";
  }

  // The scene is a snapshot from the start of the script and stays one, whatever the script does.
  const there = Object.entries(KINDS).flatMap(([kind, key]) => list(scene[key]).map((id) => ({ id, kind, name: scene.name(id) ?? "", parent: scene.parent(id) ?? null })));
  const others = ["groups", "images", "meshes", "instances", "measurements", "materials", "planes"].reduce((n, key) => n + list(scene[key]).length, 0);
  const start = sign(there), old = new Map(there.map((b) => [b.id, b])), out = { start, others, touched: [], ignored: [], unread: [], leftover: [], parts: [], clashes: [] };

  if (job.expect) {
    const same = others === job.expect.others && start.length === job.expect.start.length && start.every((b, i) => b.id === job.expect.start[i].id && b.name === job.expect.start[i].name && difference(job.expect.start[i], b) === null);
    if (!same) throw new Error("the document is not the one the preview saw; nothing was changed");
  }

  let parts = there.filter((b) => b.kind !== "curve").map((b) => ({ id: b.id, name: b.name || `Body ${b.id}` }));
  if (user) {
    const made = new Set(), touched = new Map(), ignored = new Set(), groups = new Set();
    /** An id, a list of them, a report or a query, as ids; null for anything else. `plain` leaves queries out: to q, a map of parts looks like one. */
    const idsOf = (v, plain = false) => {
      if (typeof v === "number") return [v];
      if (Array.isArray(v) || ArrayBuffer.isView(v)) { const all = list(v).map((x) => idsOf(x)); return all.includes(null) ? null : all.flat(); }
      if (v === null || typeof v !== "object") return null;
      const results = v.results ?? v.report?.results;
      if (Array.isArray(results) || ArrayBuffer.isView(results)) return list(results);
      if (plain) return null;
      try { return list(q.eval(v)); } catch { return null; }
    };
    /** Read an operation's report: what it made, and whether it did anything but copy a body that was here. */
    const note = (r) => {
      const report = r?.report ?? r;
      if (!report?.results || !report.kinds) return r;
      for (const id of list(report.results)) if (!old.has(id)) made.add(id);
      const { Copy, Add } = enums.OperationReportKind;
      list(report.kinds).forEach((kind, i) => {
        if (kind === Copy || kind === Add) return;
        for (const id of [...list(report.sources).slice(report.sourceOffsets[i], report.sourceOffsets[i + 1]), ...list(report.results).slice(report.resultOffsets[i], report.resultOffsets[i + 1])]) if (old.has(id)) touched.set(id, "edited");
      });
      return r;
    };
    const watched = (from) => Object.fromEntries(Object.keys(from).map((k) => [k, typeof from[k] === "function" ? (...args) => note(from[k](...args)) : from[k]]));
    const own = (what, refs) => {
      const all = typeof refs === "string" ? [refs] : Array.isArray(refs) && refs.some((r) => typeof r === "string") ? refs : idsOf(refs) ?? [];
      for (const ref of all) if (typeof ref === "string" ? !groups.has(ref) : old.has(ref)) throw new Error(`scene.${what}: '${old.get(ref)?.name ?? ref}' was in the document before this script, which may not change it`);
      return refs;
    };
    const ignore = (name) => () => { ignored.add(name); };
    const fenced = {
      ...Object.fromEntries(Object.keys(scene).filter((k) => typeof scene[k] !== "function").map((k) => [k, scene[k]])),
      name: (ref) => scene.name(ref), parent: (ref) => scene.parent(ref), children: (...a) => scene.children(...a),
      createGroup: () => { const key = scene.createGroup(); groups.add(key); return key; },
      rename: (refs, name) => scene.rename(own("rename", refs), name), hide: (refs) => scene.hide(own("hide", refs)), unhide: (refs) => scene.unhide(own("unhide", refs)),
      move: (refs, group) => scene.move(own("move", refs), group === undefined ? group : own("move", group)), material: (refs, ...a) => scene.material(own("material", refs), ...a),
      transform: (key, ...matrix) => (matrix.length ? scene.transform(own("transform", key), ...matrix) : scene.transform(key)),
    };
    const files = { import: (...a) => note(io.import(...a)), export: () => { throw new Error("io.export is the adapter's: it writes the GLB and the STEP itself, once. Return the parts instead"); } };
    const picked = { ...Object.fromEntries(["solids", "sheets", "curves", "faces", "edges"].map((k) => [k, []])), add: ignore("selection.add"), remove: ignore("selection.remove"), clear: ignore("selection.clear") };

    const unread = new Set(Object.keys(job.params)), saw = (key) => unread.delete(key);
    const params = new Proxy(Object.freeze(job.params), { get: (all, key) => { saw(key); return all[key]; }, has: (all, key) => { saw(key); return key in all; } });
    let given;
    try { given = user(params, watched(op), (...a) => note(sketch(...a)), files, fenced, picked, ignore("viewport")); } catch (e) {
      print(job.stackMark + (e?.stack ?? ""));
      if (unread.size) print(job.unreadMark + [...unread].join(", "));
      throw e;
    }

    sign(there).forEach((b, i) => { const how = difference(start[i], b); if (how) touched.set(b.id, how); });
    out.touched = [...touched].map(([id, how]) => `${old.get(id).name || id} (${how})`);
    out.ignored = [...ignored];
    out.unread = [...unread];
    if (job.expect && out.touched.length) throw new Error(`the script changed what was already in the document: ${out.touched.join(", ")}`);

    // The parts, by the names the script gave them.
    const alone = idsOf(given, true), wanted = alone ? { [job.name]: alone } : given;
    if (wanted === null || typeof wanted !== "object" || !Object.keys(wanted).length) throw new Error("the script returned no parts. End it with: return { name: body }, where body is an id, a list of ids, a report or a query");
    const seen = new Map(), names = new Set();
    parts = [];
    for (const [key, value] of Object.entries(wanted)) {
      const ids = idsOf(value), name = key.trim();
      if (!ids?.length) throw new Error(`the part '${key}' is no body: give an id, a list of ids, a report or a query that finds one`);
      ids.forEach((id, i) => {
        const full = ids.length > 1 ? `${name} ${i + 1}` : name;
        if (old.has(id)) throw new Error(`the part '${key}' was in the document before this script; copy it with op.copy and return the copy`);
        if (seen.has(id)) throw new Error(`the parts '${seen.get(id)}' and '${full}' are the same body`);
        if (!name || names.has(full)) throw new Error(`two parts are called '${full}'`);
        seen.set(id, full);
        names.add(full);
        parts.push({ id, name: full });
      });
    }
    const left = [...made].filter((id) => !seen.has(id));
    if (left.length) { const alive = ev.classes(left).classes; out.leftover = left.filter((_, i) => alive[i] === enums.Class.Body); }
  } else if (job.only?.length) {
    const missing = job.only.filter((name) => !parts.some((p) => p.name === name));
    if (missing.length) throw new Error(`no body is called ${missing.map((n) => `'${n}'`).join(", ")}; there is ${parts.map((p) => `'${p.name}'`).join(", ") || "nothing"}`);
    parts = parts.filter((p) => job.only.includes(p.name));
  }
  if (!parts.length) return out;

  // Exact numbers from the solids themselves.
  const ids = parts.map((p) => p.id), types = ev.types(ids);
  parts.forEach((p, i) => {
    const kind = { [enums.BodyType.Solid]: "solid", [enums.BodyType.SheetBody]: "sheet" }[types.types[i]];
    if (!kind) throw new Error(`the part '${p.name}' is not a solid or a sheet, or it no longer exists: a boolean deletes its tools`);
    p.kind = kind;
  });
  out.parts = sign(parts);
  if (job.expect) {
    const was = job.expect.parts, same = was.length === out.parts.length && was.every((p, i) => p.name === out.parts[i].name && p.kind === out.parts[i].kind && difference(p, out.parts[i]) === null);
    if (!same) throw new Error("the script made something else this time than it did in the preview");
    for (const p of out.parts) scene.rename(p.id, p.name);
    return out;
  }
  // The app's own box is loose on a body read from STEP: a part 35 mm tall was given 35.38. Its furthest points are exact.
  const ends = [-1, 1].flatMap((sign) => [[1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 1, 0, 0, 0, 1, 1, 0, 0], [0, 0, 1, 1, 0, 0, 0, 1, 0]].map((axes3, axis) => {
    const found = ev.extremes(ids, axes3.map((v) => v * sign));
    return ids.map((_, i) => (found.errors[i] === 0 ? found.extremes[3 * i + axis] : null));
  }));
  out.parts.forEach((p, i) => { const box = ends.map((end) => end[i]); p.extent = box.includes(null) ? p.box : box; });
  const faults = ev.faults(ids);
  out.parts.forEach((p, i) => {
    p.checked = faults.errors[i] === 0;
    p.faults = list(faults.states).slice(faults.offsets[i], faults.offsets[i + 1]).map((s, k) => ({ state: enums.FaultState[s] ?? String(s), at: list(faults.positions).slice(3 * (faults.offsets[i] + k), 3 * (faults.offsets[i] + k) + 3) }));
  });
  if (ids.length > 1) {
    // Bodies that only touch are a fit, not a clash.
    const found = ev.collisions(ids), T = enums.ClashType, touching = [T.None, T.AbutNoClass, T.AbutBInA, T.AbutBOutA], pairs = new Set();
    list(found.clashTypes).forEach((type, i) => { if (!touching.includes(type)) pairs.add([found.targetIndices[i], found.toolIndices[i]].sort((a, b) => a - b).join()); });
    out.clashes = [...pairs].map((pair) => pair.split(",").map((i) => parts[i].name));
  }

  if (job.mesh) {
    const options = { surfacePlaneAngle: job.mesh.angle, curveChordAngle: job.mesh.angle, ...(job.mesh.chord ? { surfacePlaneTolerance: job.mesh.chord, curveChordTolerance: job.mesh.chord } : {}) };
    let total = 0;
    for (const p of out.parts) {
      const r = render.facetFaces(p.id, options);
      // This build nests them under `faces`; the website's reference has them flat.
      const mesh = r.faces ?? { indices: r.faceIndices, positions: r.facePositions, normals: r.faceNormals, ids: r.faceIds, groups: r.faceGroups }, lines = r.edges ?? { ids: r.edgeIds, groups: r.edgeGroups, positions: r.edgePositions };
      p.triangles = mesh.indices.length / 3;
      p.points = mesh.positions.length / 3;
      total += p.triangles;
      if (job.mesh.keep && total > job.mesh.most) throw new Error(`the mesh passes ${job.mesh.most} triangles at '${p.name}' (${total} so far). A larger --angle or --chord makes fewer; --max-triangles lifts the cap`);
      if (!job.mesh.keep) continue;
      // Each face is meshed by itself, so stitch.mjs is told which triangles are whose, and which edge lies between which faces.
      const own = lines.ids.length ? find.faces(lines.ids) : null, beside = list(own?.faces), along = list(lines.positions);
      p.mesh = {
        indices: list(mesh.indices), positions: list(mesh.positions), normals: list(mesh.normals), faces: list(mesh.ids).map((id, i) => ({ id, start: mesh.groups[2 * i], count: mesh.groups[2 * i + 1] })),
        edges: list(lines.ids).map((id, i) => ({ id, faces: beside.slice(own.offsets[i], own.offsets[i + 1]), positions: along.slice(lines.groups[2 * i], lines.groups[2 * i] + lines.groups[2 * i + 1]) })),
      };
    }
  }
  for (const view of job.views ?? []) capture({ label: job.viewMark + view.name, bodies: ids, camera: { direction: view.direction, up: view.up }, width: job.size[0], height: job.size[1], background: "#EBECEF" });
  // Last, since an error before it throws the file away and one after it would too.
  if (job.step) try { io.export(job.step, ids); out.step = true; } catch (e) {
    if (job.stepNeeded) throw e;
    out.stepError = e.message;
  }
  return out;
}
