// Plasticity, driven live through its own MCP server on this machine. The app
// has no headless mode, so every verb works on the document that is open, and
// all but one kind of call is a preview, which the app rolls back. `run` alone
// may commit, and only when guard.mjs says so. inside.mjs says how a script is
// written and what it is kept from doing.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { MdlError } from "../core/args.mjs";
import { CONTRACT, DEFAULT_VIEWS, VIEWS } from "../core/contract.mjs";
import { writeGlb, writeStl } from "../core/meshes.mjs";
import { at, round } from "../core/units.mjs";
import { connect, Lost, loopback } from "./client.mjs";
import { decide, pristineCube, sameShape, STARTUP_CUBE_ACCEPTED } from "./guard.mjs";
import { codeOf, LINES_ABOVE, STACK, UNREAD } from "./inside.mjs";
import { readRecord, writeRecord } from "./record.mjs";
import { stitch } from "./stitch.mjs";
import { addressOf, busy, howToStart, withTask } from "./task.mjs";

const TOOL = Object.freeze({ name: "plasticity", version: null, mode: "live" });
const NO_VERSION = "the app reports no version anywhere in its server, so none is given";
/** Set to `accept` when the user has said that a commit beside the app's startup cube is fine. */
export const CUBE_VARIABLE = "MDL_PLASTICITY_STARTUP_CUBE";
const VIEW_MARK = "mdl-view ";
/** Faults of the kernel's check that say surfaces run through each other; the rest are still in solid.faults. */
const CROSSING = ["FaceSelfInt", "GeomSelfInt", "FaceBadFaceFace", "ShellBadShSh"];

const MESH = {
  angle: { type: "float", value: "DEG", default: 6, help: "the most a triangle may turn from its surface (default 6; smaller is finer)" },
  chord: { type: "float", value: "MM", help: "and the most it may stand off from it" },
  "max-triangles": { type: "int", value: "N", default: 500_000, help: "stop rather than fetch a bigger mesh (default 500000)" },
};
const ONLY = { only: { type: "string", value: "BODY", multi: true, help: "only the body of this name, repeatable (default: every solid and sheet, hidden ones too)" } };
const RUN = {
  "preview-only": { type: "bool", help: "never commit; write the files and leave the document as it is" },
  "allow-document": { type: "bool", help: "commit even when the open document holds other work" },
  "accept-startup-cube": { type: "bool", help: `commit beside the app's startup cube (or set ${CUBE_VARIABLE}=accept)` },
  "no-step": { type: "bool", help: "leave out the STEP file" },
  capture: { type: "string", value: "VIEWS", help: "also write pictures: view names as in capture --views, or 'default'" },
  ...MESH,
};

function meshOf(flags, keep = true) {
  if (!(flags.angle > 0 && flags.angle <= 90)) throw new MdlError("--angle must be above 0 and at most 90 degrees");
  if (flags.chord !== undefined && !(flags.chord > 0)) throw new MdlError("--chord must be above 0");
  if (!(flags.maxTriangles > 0)) throw new MdlError("--max-triangles must be above 0");
  return { angle: flags.angle * Math.PI / 180, chord: flags.chord === undefined ? null : flags.chord / 1000, most: flags.maxTriangles, keep };
}

/** A named view as the app's camera: the way from the model to the eye, and which way is up in the picture. */
export function cameraOf(name) {
  const [a, e] = [VIEWS[name].azimuth, VIEWS[name].elevation].map((d) => d * Math.PI / 180), clean = (v) => v.map((x) => Number(x.toFixed(12)) + 0);
  return { name, direction: clean([Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)]), up: clean([-Math.sin(a) * Math.sin(e), Math.cos(a) * Math.sin(e), Math.cos(e)]) };
}

function viewsOf(text) {
  if (text === undefined) return [];
  const names = text === "default" ? [...DEFAULT_VIEWS] : [...new Set(text.split(",").map((s) => s.trim()).filter(Boolean))];
  if (!names.length) throw new MdlError("--capture names no view");
  for (const n of names) if (!Object.hasOwn(VIEWS, n)) throw new MdlError(`no view '${n}'; there is ${Object.keys(VIEWS).join(", ")}`);
  return names.map(cameraOf);
}

/** The script's own lines out of the app's stack, in the script's own numbering; the rest names folders of the user's. */
function whereIn(log, script) {
  const stack = (log ?? []).filter((l) => l.type === "message" && l.message.startsWith(STACK)).map((l) => l.message).join("\n");
  const last = script.text.split("\n").length;
  return [...stack.matchAll(/script\.js:(\d+):(\d+)/g)].map((m) => [Number(m[1]) - 1 - LINES_ABOVE, m[2]]).filter(([line]) => line >= 1 && line <= last).map(([line, column]) => `${path.basename(script.path)}:${line}:${column}`);
}
const logText = (log) => (log ?? []).map((l) => (l.type === "message" ? (l.message.startsWith(STACK) || l.message.startsWith(UNREAD) ? null : l.message) : l.type === "diagnostic" ? `${l.operation} failed: ${l.message}` : null)).filter(Boolean).join("\n").slice(-4000) || null;

/** Write the pictures of one reply. They come in the order of the log: ours by view, the script's own, and the app's of a failure. */
function savePictures(reply, outDir, stem, warnings) {
  const named = [];
  let own = 0, failed = 0;
  for (const entry of reply.log ?? []) {
    const shot = entry.type === "capture" ? entry : entry.type === "diagnostic" ? entry.capture : null;
    for (let i = 0; i < (shot?.views?.length ?? 0); i++) {
      const view = entry.type === "capture" && shot.label?.startsWith(VIEW_MARK) ? shot.label.slice(VIEW_MARK.length) : null;
      named.push(view ? { file: `${stem}-${view}.png`, view } : entry.type === "diagnostic" ? { file: `${stem}-problem-${++failed}.png` } : { file: `${stem}-script-${++own}.png` });
    }
  }
  if (named.length !== reply.images.length) {
    if (reply.images.length) warnings.push(`the app sent ${reply.images.length} picture(s) and its log names ${named.length}, so none could be told apart and none was kept`);
    return [];
  }
  return named.map(({ file, view }, i) => { fs.writeFileSync(path.join(outDir, file), reply.images[i]); return { path: file, unit: null, up: null, role: "picture", ...(view ? { view } : {}) }; });
}

/** The volume a part's triangles hold, in m3, measured from its own middle so that 32-bit positions far from the origin do not swamp it. */
function meshVolume({ indices, positions }, [cx, cy, cz]) {
  let six = 0;
  const p = (i) => [positions[3 * i] - cx, positions[3 * i + 1] - cy, positions[3 * i + 2] - cz];
  for (let i = 0; i < indices.length; i += 3) {
    const a = p(indices[i]), b = p(indices[i + 1]), c = p(indices[i + 2]);
    six += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return six / 6;
}

/** Close the cracks between each part's faces, before anything is written. Returns the report as facts, in millimetres; what is still open is said, never filled. */
function stitchParts(parts, warnings) {
  return parts.map((p) => {
    const { report, ...mesh } = stitch(p.mesh), { left, over, border } = report;
    p.mesh = mesh;
    if (left.length || over) warnings.push(`the mesh of '${p.name}' is not closed: ${left.length} side(s) have nothing against them${left.length ? `, the first at ${mm(left[0].where)}` : ""}, and ${over} edge(s) have more than two triangles. They were left as they are`);
    return { name: p.name, triangles: mesh.indices.length / 3, cracked: report.cracked, stitched: report.stitched, added: report.added, widest: round(report.widest * 1000), border, open: left.length, over };
  });
}

const mm = (p) => at(p.map((v) => v * 1000));

/** What only the kernel can say about the parts, as check rows. */
export function rowsOf(seen) {
  if (!seen.parts.length) return [];
  const rows = [], unchecked = seen.parts.filter((p) => !p.checked).map((p) => p.name), faults = seen.parts.flatMap((p) => p.faults.map((f) => ({ ...f, part: p.name })));
  const add = (id, found, what) => rows.push(unchecked.length && !found.length ? { id, state: "unmeasured", why: `Plasticity could not check ${unchecked.join(", ")}` }
    : { id, state: found.length ? "fail" : "pass", value: found.length, limit: 0, unit: "", ...(found[0]?.at.length === 3 ? { where: mm(found[0].at) } : {}), method: `Plasticity's ev.faults on the exact bodies, not on the exported triangles: ${what}`,
      ...(found.length ? { why: found.slice(0, 5).map((f) => `${f.part}: ${f.state}`).join(", ") } : {}) });
  add("mesh.self-intersection", faults.filter((f) => CROSSING.includes(f.state)), "surfaces that run through each other");
  add("solid.faults", faults, "every fault its kernel knows");
  if (seen.parts.length > 1) rows.push({ id: "solid.clash", state: seen.clashes.length ? "warn" : "pass", value: seen.clashes.length, limit: 0, unit: "", source: "proposed", method: "Plasticity's ev.collisions between the exact bodies; parts that only touch are not counted",
    ...(seen.clashes.length ? { why: `these run into each other: ${seen.clashes.map((c) => c.join(" and ")).join("; ")}` } : {}) });
  const solids = seen.parts.filter((p) => p.kind === "solid" && p.mesh);
  if (solids.length) {
    const off = solids.map((p) => ({ name: p.name, share: Math.abs(meshVolume(p.mesh, p.centroid) / p.amount - 1) * 100 })).sort((a, b) => b.share - a.share)[0];
    rows.push({ id: "solid.volume-error", state: off.share > 1 ? "warn" : "pass", value: round(off.share), limit: 1, unit: "%", source: "proposed", method: "the volume the exported triangles hold against the exact volume from ev.massProperties, the worst part",
      ...(off.share > 1 ? { why: `${off.name}; a smaller --angle brings it closer` } : {}) });
  }
  return rows;
}

const boxSize = (b) => ({ width: round((b[3] - b[0]) * 1000), depth: round((b[4] - b[1]) * 1000), height: round((b[5] - b[2]) * 1000) });
/** The parts with exact numbers, in millimetres. */
const exact = (parts) => parts.map((p) => ({ name: p.name, kind: p.kind, ...(p.kind === "solid" ? { volume: Number((p.amount * 1e9).toPrecision(10)), area: round(p.periphery * 1e6) } : { area: round(p.amount * 1e6) }), size: boxSize(p.extent),
  centre: p.centroid.map((v) => round(v * 1000)), faces: p.faces, edges: p.edges, faults: p.faults.length }));

const forWriter = (parts) => parts.map((p) => ({ name: p.name, positions: p.mesh.positions, indices: p.mesh.indices, ...(p.mesh.normals.length === p.mesh.positions.length ? { normals: p.mesh.normals } : {}) }));
/** The app writes a STEP file to a name nobody has, since it never overwrites and a repeated name fails the script; then it takes its place. */
const freshStep = (outDir) => path.join(outDir, `.mdl-${crypto.randomBytes(8).toString("hex")}.step`);
function placeStep(temp, outDir, stem) {
  // The app writes its own temp path into the header, account name and all; a file that is handed on keeps the name only.
  const text = fs.readFileSync(temp, "latin1"), clean = text.replace(/(FILE_NAME\s*\(\s*)'(?:[^']|'')*'/, (_, head) => `${head}'${stem.replaceAll("'", "''")}.step'`);
  if (clean !== text) fs.writeFileSync(temp, clean, "latin1");
  fs.renameSync(temp, path.join(outDir, `${stem}.step`));
  return { path: `${stem}.step`, unit: "mm", up: "+Z", role: "source" };
}
const stepNames = (parts) => (parts.length > 1 ? ["the STEP file does not hold the parts' names: the app gives a body its name only when a script has ended"] : []);
const appPath = (file) => file.split(path.sep).join("/");
const baseJob = (more) => ({ name: "part", params: {}, stackMark: STACK, unreadMark: UNREAD, viewMark: VIEW_MARK, ...more });

/** Make the adapter. A test gives its own server and its own folder for the record; the shipped one takes neither. */
export function makeAdapter({ url = null, records } = {}) {
  /** Read or draw the open document: always a preview, never a commit. */
  const look = (ctx, title, job, use) => withTask({ url, timeoutMs: ctx.timeoutMs, tool: TOOL }, title, async (task) => {
    const reply = await task.execute(codeOf(baseJob({ only: ctx.flags.only, ...job })), { preview: true, expectedRevision: task.first.revision, description: title });
    if (reply.failed) return { ran: false, error: String(reply.error), log: logText(reply.log) };
    if (!reply.value.parts.length) throw new MdlError("the open document holds no solid or sheet");
    if (pristineCube(task.first, reply.value.start, reply.value.others)) task.warnings.push("all the document holds is the app's own startup cube, 1 m a side");
    return use(reply.value, reply, task);
  });

  async function probe({ timeoutMs }) {
    const address = addressOf(url), none = (why) => ({ found: false, version: null, mode: null, why });
    loopback(address);
    let app = null;
    try {
      // Status only. A task would show in the app's title bar, and one is not needed to look.
      app = await connect(address, { timeoutMs });
      const s = await app.call("status", {}, { timeoutMs });
      if (s.failed) return none(`Plasticity is there and did not give its status: ${s.error}`);
      const state = s.filePath || s.documentId ? "a saved file is open" : "an untitled document is open";
      return { found: true, version: null, mode: "live", path: address, notes: [NO_VERSION, `${state}${s.isDirty ? ", with unsaved changes" : ""}; what it holds is read by 'stats', not here`, ...(busy(s) ? [`busy: ${busy(s)}`] : [])],
        details: { server: app.server, busy: Boolean(busy(s)), document: { id: s.documentId, file: s.filePath, dirty: s.isDirty, revision: s.revision, contentRevision: s.contentRevision, units: s.units, activeCommand: s.activeCommand, queued: s.queued, visibility: s.visibility } } };
    } catch (e) {
      if (e instanceof Lost) return none(e.why === "refused" ? howToStart(address) : e.message);
      if (e instanceof MdlError) return none(e.message);
      throw e;
    } finally { await app?.close(); }
  }

  async function run(ctx) {
    const { script, params, outDir, flags } = ctx, stem = path.basename(script.path, path.extname(script.path)).replace(/[^\w .-]/g, "-") || "model";
    const mesh = meshOf(flags), views = viewsOf(flags.capture);
    // Compiled here and never run here: a slip in the script is found before the app is asked, and text that would close the wrapper early is no function body.
    try { vm.compileFunction(script.text, [], { filename: path.basename(script.path) }); } catch (e) {
      return { tool: TOOL, ran: false, error: `the script is not a synchronous JavaScript function body: ${e.message}`, log: String(e.stack).split("\n").slice(0, 3).join("\n") };
    }
    return withTask({ url, timeoutMs: ctx.timeoutMs, tool: TOOL }, `Model ${stem}`, async (task) => {
      const before = task.first, { warnings } = task, temp = flags.noStep ? null : freshStep(outDir);
      const reply = await task.execute(codeOf(baseJob({ name: stem, params, mesh, views, size: [1024, 1024], step: temp && appPath(temp) }), script.text), { preview: true, expectedRevision: before.revision, description: `Preview ${stem}` });
      const pictures = savePictures(reply, outDir, stem, warnings), log = logText(reply.log);
      const unread = reply.failed ? (reply.log ?? []).find((l) => l.type === "message" && l.message.startsWith(UNREAD))?.message.slice(UNREAD.length) : reply.value.unread.join(", ");
      if (unread) warnings.push(`the script ${reply.failed ? "had not" : "never"} read the parameter(s) ${unread}; is one misspelt?`);
      if (reply.failed) {
        const where = whereIn(reply.log, script);
        return { ran: false, error: `${reply.error}${where.length ? ` (at ${where.join(", from ")})` : ""}`, log, files: pictures, preview: true };
      }
      const seen = reply.value, meshes = stitchParts(seen.parts, warnings), files = [{ path: `${stem}.glb`, unit: "m", up: "+Y", role: "model" }];
      fs.writeFileSync(path.join(outDir, `${stem}.glb`), writeGlb(forWriter(seen.parts), { unit: "m", up: "+Z" }));
      if (seen.step && fs.existsSync(temp)) { files.push(placeStep(temp, outDir, stem)); warnings.push(...stepNames(seen.parts)); }
      else if (temp) warnings.push(`no STEP file was written: ${seen.stepError ?? "the app said it wrote one, and it is not there"}`);
      if (seen.leftover.length) warnings.push(`the script leaves ${seen.leftover.length} body(ies) it did not return; they are in no file, and a commit would keep them. Delete construction geometry with op.delete`);
      if (seen.ignored.length) warnings.push(`${seen.ignored.join(", ")} did nothing: the user's camera and selection are left as they are`);
      const made = { files: [...files, ...pictures], changed: seen.parts.map((p) => p.name), checks: rowsOf(seen), facts: { solids: exact(seen.parts), meshes }, log };

      const now = await task.status();
      if (now.failed) { warnings.push(`not committed: Plasticity did not give its status again (${now.error})`); return { ...made, preview: true }; }
      const state = { before, now, bodies: seen.start, others: seen.others, touched: seen.touched, faults: seen.parts.reduce((n, p) => n + p.faults.length, 0), record: readRecord(now.contentRevision, records),
        acceptStartupCube: STARTUP_CUBE_ACCEPTED || flags.acceptStartupCube || process.env[CUBE_VARIABLE] === "accept" };
      const verdict = decide({ ...state, previewOnly: flags.previewOnly, allowDocument: flags.allowDocument });
      if (seen.touched.length) warnings.push(`the script changed what was already in the document: ${seen.touched.join(", ")}. The preview was rolled back`);
      if (!verdict.commit) {
        if (!verdict.asked) warnings.push(`preview only, not committed: ${verdict.why}`);
        return { ...made, preview: true };
      }
      // Whether the document is still nothing but ours after this, whatever flag let it through.
      return { ...made, ...await commit(task, { stem, script, params, seen, before, pure: decide(state).commit }) };
    });
  }

  /**
   * The one place that commits. The same script runs again, told what the preview saw; inside.mjs throws when the
   * document or the parts differ, and the app rolls a script that throws back. It is sent once and never again.
   */
  async function commit(task, { stem, script, params, seen, before, pure }) {
    const expect = { start: seen.start, others: seen.others, parts: seen.parts.map(({ mesh, faults, ...p }) => p) };
    let done;
    try { done = await task.execute(codeOf(baseJob({ name: stem, params, expect }), script.text), { preview: false, expectedRevision: before.revision, description: `Commit ${stem}` }); } catch (e) {
      if (!(e instanceof Lost)) throw e;
      const s = await task.statusAgain();
      const clue = !s ? "the app does not answer now" : s.revision !== before.revision ? "its revision has moved since, so the commit probably went in" : "its revision has not moved, so the commit probably did not go in, unless the app is still working on it";
      return { ran: false, error: `${e.message}. The commit had been sent, so whether it went into the document is unknown: ${clue}. Look at the document before running this again` };
    }
    if (done.failed) {
      const same = done.revision === before.revision;
      return { ran: false, preview: same, error: `the commit did not go in: ${done.error}. ${same ? "The document's revision is what it was" : "The document's revision is not what it was: look at it before running this again"}`, log: logText(done.log) };
    }
    // The commit is in. What follows only reads, so losing the app here takes nothing back.
    try {
      const read = await task.execute(codeOf(baseJob({})), { preview: true, expectedRevision: done.revision, description: "Read back the document" }), after = await task.status();
      const lost = read.failed ? [] : seen.start.filter((b) => !read.value.start.some((r) => r.id === b.id && r.name === b.name && sameShape(r, b)));
      if (lost.length) return { ran: false, error: `the commit went in and changed what was already in the document: ${lost.map((b) => b.name || b.id).join(", ")}. Undo it in Plasticity` };
      if (read.failed || after.failed || after.revision !== done.revision) task.warnings.push("committed, but the document moved on before it could be read back, so a later run will not take it for this adapter's own work");
      else if (pure) writeRecord({ revision: after.revision, contentRevision: after.contentRevision, bodies: read.value.start, others: read.value.others }, records);
    } catch (e) {
      task.warnings.push(`committed, but the document could not be read back or noted (${e.message}), so a later run will not take it for this adapter's own work`);
    }
    return { preview: false };
  }

  const stats = (ctx) => look(ctx, "Measure the document", { mesh: meshOf({ angle: 6, maxTriangles: 1 }, false) }, (seen, reply, { first }) => {
    const boxes = seen.parts.map((p) => p.extent), all = [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? Math.min : Math.max)(...boxes.map((b) => b[i]))), sum = (key) => seen.parts.reduce((n, p) => n + p[key], 0), curves = seen.start.filter((b) => b.kind === "curve").length;
    return { facts: { parts: exact(seen.parts), size: boxSize(all), vertices: sum("points"), triangles: sum("triangles"), document: { file: first.filePath, dirty: first.isDirty, revision: first.revision, bodies: seen.start.length, curves, others: seen.others } }, checks: rowsOf(seen),
      warnings: ["triangles and vertices are what a 6 degree mesh of these bodies has; the document itself holds exact surfaces"],
      skipped: ["quads, valence, creases, modifiers: a document of exact solids has none", "which bodies are hidden: the app does not say, so hidden ones are measured too", ...(curves ? [`${curves} curve(s): only solids and sheets are measured`] : [])] };
  });

  const exportIt = (ctx) => {
    const { format, name, outDir } = ctx, temp = format === "step" ? freshStep(outDir) : null;
    return look(ctx, `Export ${format}`, temp ? { step: appPath(temp), stepNeeded: true } : { mesh: meshOf(ctx.flags) }, (seen, reply, task) => {
      if (temp) {
        if (!fs.existsSync(temp)) return { ran: false, error: "the app said it wrote the STEP file, and it is not there" };
        return { files: [placeStep(temp, outDir, name)], checks: rowsOf(seen), warnings: stepNames(seen.parts) };
      }
      stitchParts(seen.parts, task.warnings);
      fs.writeFileSync(path.join(outDir, `${name}.${format}`), format === "glb" ? writeGlb(forWriter(seen.parts), { unit: "m", up: "+Z" }) : writeStl(forWriter(seen.parts), { unit: "m", up: "+Z" }));
      return { files: [{ path: `${name}.${format}`, role: "model", ...(format === "glb" ? { unit: "m", up: "+Y" } : { unit: "mm", up: "+Z" }) }], checks: rowsOf(seen) };
    });
  };

  const capture = (ctx) => {
    if (ctx.size.some((n) => n > 4096)) throw new MdlError("Plasticity draws at most 4096 pixels a side");
    return look(ctx, "Draw the document", { views: ctx.views.map(cameraOf), size: ctx.size }, (seen, reply, task) => ({ files: savePictures(reply, ctx.outDir, "view", task.warnings) }));
  };

  return {
    contract: CONTRACT, name: "plasticity", title: "Plasticity",
    verbs: { probe: { call: probe }, run: { call: run, flags: RUN }, stats: { call: stats, flags: ONLY }, export: { call: exportIt, formats: ["glb", "step", "stl"], flags: { ...ONLY, ...MESH } }, capture: { call: capture, flags: ONLY } },
  };
}

export const adapter = makeAdapter();
