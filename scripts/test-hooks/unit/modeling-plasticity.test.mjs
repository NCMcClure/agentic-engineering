// The Plasticity adapter, with no Plasticity: the commit guard as a pure
// function, then every verb against a stand-in server that speaks the app's
// protocol and runs the adapter's own in-app code on a small kernel of boxes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { REPO, tempDir } from "./helpers.mjs";

import { validateAdapter, validateReturn, VIEWS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/contract.mjs";
import { readModel } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/read/model.mjs";
import { cameraOf, makeAdapter } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/plasticity/adapter.mjs";
import { connect, loopback } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/plasticity/client.mjs";
import { decide, pristineCube, provenOwn } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/plasticity/guard.mjs";

// ---- the guard ---------------------------------------------------------------------------------

const REV = "untitled:01a2a0e4-b5d4-7614-866d-5312d8c22b53:1:none";
const status = (more = {}) => ({ documentId: null, filePath: null, isDirty: false, revision: REV, contentRevision: "content-1", activeCommand: null, queued: 0, ...more });
const body = (more = {}) => ({ id: 7, kind: "solid", name: "Bracket", parent: null, amount: 2.4e-5, periphery: 5.2e-3, centroid: [0, 0, 0.01], box: [-0.02, -0.015, 0, 0.02, 0.015, 0.02], faces: 6, edges: 12, vertices: 8, ...more });
const cube = (more = {}) => body({ id: 132, name: "Solid 1", amount: 0.9999999999999999, periphery: 6, centroid: [0, 0, 0.5], box: [-0.5, -0.5, 0, 0.5, 0.5, 1], ...more });
const guard = (more = {}) => decide({ before: status(), now: status(), bodies: [], others: 0, touched: [], faults: 0, record: null, ...more });
const mine = (more = {}) => ({ revision: "untitled:01a2a0e4-b5d4-7614-866d-5312d8c22b53:2:none", contentRevision: "content-2", bodies: [body()], others: 0, ...more });
const ownDoc = (more = {}) => { const s = status({ isDirty: true, revision: mine().revision, contentRevision: "content-2" }); return { before: s, now: s, bodies: [body()], record: mine(), ...more }; };

test("guard: an untitled, clean, empty document may be committed to", () => {
  assert.deepEqual([guard().commit, guard().reason], [true, "empty"]);
});

test("guard: --preview-only wins over everything, --allow-document included", () => {
  assert.equal(guard({ previewOnly: true, allowDocument: true }).commit, false);
});

test("guard: what is the user's is preview only, says why, and names the flag", () => {
  const cases = {
    "a saved file": { now: status({ filePath: "C:/work/part.plasticity" }), before: status({ filePath: "C:/work/part.plasticity" }), says: /saved/ },
    "a document with an id": { now: status({ documentId: "d1" }), before: status({ documentId: "d1" }), says: /saved/ },
    "a dirty one": { now: status({ isDirty: true }), before: status({ isDirty: true }), says: /unsaved/ },
    "the user's body": { bodies: [body()], says: /1 .*not this adapter/ },
    "a group or an image": { others: 1, says: /not this adapter/ },
    "an undone edit": { now: status({ revision: REV.replace("none", "12") }), before: status({ revision: REV.replace("none", "12") }), says: /redo/ },
    "a revision it cannot read": { now: status({ revision: "v2/abc" }), before: status({ revision: "v2/abc" }), says: /revision/ },
  };
  for (const [name, { says, ...state }] of Object.entries(cases)) {
    const d = guard(state);
    assert.equal(d.commit, false, name);
    assert.match(d.why, says, name);
    assert.match(d.why, /--allow-document/, name);
    assert.deepEqual([guard({ ...state, allowDocument: true }).commit, guard({ ...state, allowDocument: true }).reason], [true, "allowed"], name);
  }
});

test("guard: the startup cube holds a commit back until the user accepts it", () => {
  const d = guard({ bodies: [cube()] });
  assert.equal(d.commit, false);
  assert.match(d.why, /startup cube/);
  assert.match(d.why, /--accept-startup-cube/);
  assert.deepEqual([guard({ bodies: [cube()], acceptStartupCube: true }).commit, guard({ bodies: [cube()], acceptStartupCube: true }).reason], [true, "cube"]);
});

test("guard: a cube anyone has touched is the user's, accepted or not", () => {
  const s = (more) => status(more);
  for (const [name, state] of Object.entries({
    renamed: { bodies: [cube({ name: "Block" })] }, moved: { bodies: [cube({ centroid: [1, 0, 0.5], box: [0.5, -0.5, 0, 1.5, 0.5, 1] })] }, filleted: { bodies: [cube({ faces: 7 })] },
    "grouped": { bodies: [cube({ parent: "g1" })] }, "with a second body": { bodies: [cube(), body()] }, "with an image": { bodies: [cube()], others: 1 },
    "after an edit": { bodies: [cube()], now: s({ revision: REV.replace(":1:", ":2:") }), before: s({ revision: REV.replace(":1:", ":2:") }) },
    dirty: { bodies: [cube()], now: s({ isDirty: true }), before: s({ isDirty: true }) },
  })) assert.equal(guard({ ...state, acceptStartupCube: true }).commit, false, name);
  assert.equal(pristineCube(status(), [cube()], 0), true);
});

test("guard: its own earlier work counts only when the record proves it", () => {
  assert.deepEqual([guard(ownDoc()).commit, guard(ownDoc()).reason], [true, "own"]);
  for (const [name, more] of Object.entries({
    "no record": { record: null },
    "the content moved on": { record: mine({ contentRevision: "content-1" }) },
    "another document": { record: mine({ revision: "untitled:11111111-b5d4-7614-866d-5312d8c22b53:2:none" }) },
    "a body more than recorded": { bodies: [body(), body({ id: 9 })] },
    "a body that differs": { bodies: [body({ amount: 3e-5 })] },
    "a group more than recorded": { others: 1 },
  })) assert.equal(guard(ownDoc(more)).commit, false, name);
  assert.equal(provenOwn(ownDoc().now, [body()], 0, { nonsense: true }), false, "a broken record proves nothing");
});

test("guard: no flag allows a moved revision, a busy app, a touched body or a faulty solid", () => {
  for (const [name, state, says] of [
    ["revision", { now: status({ revision: REV.replace(":1:", ":2:") }) }, /changed/],
    ["content", { now: status({ contentRevision: "content-9" }) }, /changed/],
    ["command", { now: status({ activeCommand: "fillet" }) }, /fillet/],
    ["queue", { now: status({ queued: 2 }) }, /queued/],
    ["touched", { touched: ["Bracket (moved)"] }, /Bracket \(moved\)/],
    ["faults", { faults: 1 }, /fault/],
  ]) {
    const d = guard({ ...state, allowDocument: true, acceptStartupCube: true });
    assert.equal(d.commit, false, name);
    assert.match(d.why, says, name);
    assert.doesNotMatch(d.why, /--allow-document/, `${name}: no flag helps, so none is named`);
  }
});

// ---- a stand-in for the app --------------------------------------------------------------------

const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const SOLID = 5601, SHEET = 5602, WIRE = 5604, BODY = 5006;
const enums = {
  OperationReportKind: { Change: 0, Copy: 1, Add: 2, Delete: 3, Replace: 4, Split: 5, Merge: 6, Transform: 7 }, BodyType: { Solid: SOLID, SheetBody: SHEET, Wire: WIRE }, Class: { Body: BODY, Null: 500 },
  ClashType: { None: 0, AinB: 1, BinA: 2, Exists: 3, AbutNoClass: 4, AbutBInA: 5, AbutBOutA: 6, Interfere: 7 }, FaultState: { 13804: "FaceSelfInt", 13817: "EdgeOpen" },
};

/** The app's globals over a list of box-shaped bodies: enough of its kernel for the adapter's in-app code to run unchanged. */
function kernel(doc, app) {
  const bodies = doc.bodies, find1 = (id) => bodies.find((b) => b.id === id), I = (a) => Int32Array.from(a), many = (v) => (typeof v === "number" ? [v] : Array.from(v)), log = [], images = [], files = [], renames = [];
  const report = (kind, sources, results) => ({ operationId: 1, kinds: I([kind]), sourceOffsets: I([0, sources.length]), sources: I(sources), resultOffsets: I([0, results.length]), results: I(results), resultRoles: I([]), transforms: [] });
  const add = (type, box) => { const b = { id: app.nextId++, type, name: null, parent: null, box: [...box], faults: [] }; bodies.push(b); return b.id; };
  const size = (b) => [0, 1, 2].map((i) => b.box[i + 3] - b.box[i]);
  const per = (ids, f) => many(ids).flatMap((id) => { const b = find1(id); return b ? f(b) : f(null); });
  const grouped = (n) => (ids) => { const offsets = [0]; for (const id of many(ids)) offsets.push(offsets.at(-1) + (find1(id) ? n : 0)); return { offsets: I(offsets) }; };
  const names = new Map(bodies.map((b) => [b.id, b])), of = (type) => I(bodies.filter((b) => b.type === type).map((b) => b.id));
  const op = {
    makeBoxes: (w, d, h, at) => { const [x, y, z] = at?.origins ?? [0, 0, 0]; return report(2, [], [add(SOLID, [x - w / 2, y - d / 2, z, x + w / 2, y + d / 2, z + h])]); },
    makeCircles: (r) => report(2, [], [add(WIRE, [-r, -r, 0, r, r, 0])]),
    copy: (ids) => report(1, many(ids), many(ids).map((id) => add(find1(id).type, find1(id).box))),
    transform: (ids, m) => { for (const id of many(ids)) [0, 1, 2].forEach((i) => { find1(id).box[i] += m[12 + i]; find1(id).box[i + 3] += m[12 + i]; }); return report(7, many(ids), many(ids)); },
    delete: (ids) => { for (const id of many(ids)) bodies.splice(bodies.findIndex((b) => b.id === id), 1); return report(3, many(ids), []); },
    fillet: () => { const message = "fillet: Unspecified numerical problem with blend"; log.push({ type: "diagnostic", operation: "fillet", message, capture: { label: "fillet", views: ["iso"] } }); images.push(PNG); throw new Error(message); },
    spoil: (ids) => { for (const id of many(ids)) find1(id).faults.push(13804); },
  };
  const ev = {
    massProperties: (ids) => ({
      amounts: Float64Array.from(per(ids, (b) => { if (!b) return [0]; const [x, y, z] = size(b); return [b.type === SOLID ? x * y * z : b.type === SHEET ? x * y : x]; })), peripheries: Float64Array.from(per(ids, (b) => { if (!b) return [0]; const [x, y, z] = size(b); return [2 * (x * y + y * z + z * x)]; })),
      centroids: Float64Array.from(per(ids, (b) => [0, 1, 2].map((i) => (b ? (b.box[i] + b.box[i + 3]) / 2 : 0)))), errors: I(per(ids, (b) => [b ? 0 : -1])),
    }),
    // As in the app: a body from a STEP file can have a box larger than itself, and exact furthest points.
    boxes: (ids) => ({ bboxes: Float64Array.from(per(ids, (b) => (b?.loose ? b.box.map((v, i) => (i === 5 ? v + b.loose : v)) : b?.box) ?? [0, 0, 0, 0, 0, 0])) }),
    extremes: (ids, d) => ({ extremes: Float64Array.from(per(ids, (b) => [0, 1, 2].map((k) => b.box[k + (d[k] + d[k + 3] + d[k + 6] > 0 ? 3 : 0)]))), errors: new Int32Array([ids].flat().length) }),
    types: (ids) => ({ types: I(per(ids, (b) => [b?.type ?? 0])) }), classes: (ids) => ({ classes: I(per(ids, (b) => [b ? BODY : 500])) }),
    faults: (ids) => { const offsets = [0], states = []; for (const id of many(ids)) { states.push(...find1(id).faults); offsets.push(states.length); } return { states: I(states), positions: Float64Array.from(states.flatMap(() => [0.001, 0, 0])), offsets: I(offsets), errors: I(many(ids).map(() => 0)) }; },
    collisions(ids) {
      const out = { clashTypes: [], targetIndices: [], toolIndices: [] }, all = many(ids).map(find1);
      all.forEach((a, i) => all.forEach((b, j) => {
        if (j <= i) return;
        const depth = Math.min(...[0, 1, 2].map((k) => Math.min(a.box[k + 3], b.box[k + 3]) - Math.max(a.box[k], b.box[k])));
        if (depth > -1e-12) { out.clashTypes.push(depth > 1e-12 ? 7 : 4); out.targetIndices.push(i); out.toolIndices.push(j); }
      }));
      return out;
    },
  };
  const facets = (id) => { const [a, b, c, d, e, f] = find1(id).box, mesh = { indices: Uint32Array.from(FACES.flat()), positions: Float32Array.from([a, b, c, d, b, c, d, e, c, a, e, c, a, b, f, d, b, f, d, e, f, a, e, f]), normals: new Float32Array(24).fill(1) }; return app.flat ? { faceIndices: mesh.indices, facePositions: mesh.positions, faceNormals: mesh.normals } : { faces: mesh, edges: {} }; };
  const scene = {
    solids: of(SOLID), sheets: of(SHEET), curves: of(WIRE), groups: Array.from({ length: doc.groups }, (_, i) => `g${i}`), images: [], meshes: [], instances: [], measurements: [], materials: [], planes: [],
    name: (id) => names.get(id)?.name ?? undefined, parent: (id) => names.get(id)?.parent ?? undefined, children: () => [...names.keys()], createGroup: () => { doc.groups++; return `new${doc.groups}`; },
    rename: (id, name) => renames.push([id, name]), hide() {}, unhide() {}, move() {}, material() {}, transform: () => [],
  };
  const io = {
    import: () => ({ report: report(2, [], [add(SOLID, [0, 0, 0, 0.01, 0.01, 0.01])]), metadata: {} }),
    export: (file, ids) => { if (app.noStep) throw new Error("no licence for STEP"); if (fs.existsSync(file) || files.some((f) => f.file === file)) throw new Error("the file exists"); files.push({ file, text: `ISO-10303-21;\nFILE_NAME('C:\\\\Users\\\\someone\\\\Temp\\\\0.step','now');\nbodies ${many(ids).length}` }); },
  };
  const globals = {
    op, ev, scene, io, enums, sketch: () => report(2, [], [add(SHEET, [0, 0, 0, 0.01, 0.01, 0])]), find: { faces: grouped(6), edges: grouped(12), vertices: grouped(8) }, render: { facetFaces: (id) => facets(id) },
    q: { eval: (v) => { if (!v?.ids) throw new Error("not a query"); return I(v.ids); } }, capture: ({ label = "", views = ["custom"] } = {}) => { for (const _ of views) images.push(PNG); log.push({ type: "capture", label, views }); }, selection: {}, viewport() {},
    print: (...v) => log.push({ type: "message", message: v.join(" ") }), csys: { XY: { origins: [0, 0, 0] } }, mat4: () => ({ makeTranslation: (x, y, z) => ({ elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1] }) }),
  };
  return { globals, log, images, files, finish: () => renames.forEach(([id, name]) => { find1(id).name = name; }) };
}

const UUID = "01a2a0e4-b5d4-7614-866d-5312d8c22b53";
const CUBE = { id: 132, type: SOLID, name: "Solid 1", parent: null, box: [-0.5, -0.5, 0, 0.5, 0.5, 1], faults: [] };
const THEIRS = { id: 140, type: SOLID, name: "Housing", parent: null, box: [0, 0, 0, 0.1, 0.1, 0.05], faults: [] };

/**
 * A server that speaks the app's protocol. `app.doc` is the open document, `app.calls` every tool call, `app.on(name,
 * args, n)` may return "hang", "drop", "drop-after" or a reply of its own, and `app.commits` counts what went in.
 */
async function plasticity(t, { bodies = [], ...more } = {}) {
  const app = { doc: { bodies: structuredClone(bodies), groups: 0, position: 1, content: 1, dirty: false, file: null }, calls: [], nextId: 3000, task: null, begun: 0, ended: 0, commits: 0, sse: false, on: () => null, command: null, queued: 0, name: "plasticity-codemode", ...more };
  const revision = () => `untitled:${UUID}:${app.doc.position}:none`;
  const status = () => ({ documentId: null, filePath: app.doc.file, isDirty: app.doc.dirty, revision: revision(), contentRevision: `content-${app.doc.content}`, units: {}, activeCommand: app.command, queued: app.queued, visibility: "hidden" });
  /** What the user does in the app: an edit that moves every counter. */
  app.edit = (change = () => {}) => { change(app.doc); app.doc.position++; app.doc.content++; app.doc.dirty = true; };
  const tools = {
    status, beginTask: () => (app.task ? { revision: revision(), error: "Plasticity is busy with another task." } : (app.begun++, { revision: revision(), taskId: (app.task = `task-${app.begun}`) })),
    endTask: ({ taskId }) => { if (taskId !== app.task) return { error: "no such task" }; app.task = null; app.ended++; return { revision: revision() }; },
    execute({ taskId, code, preview, expectedRevision }) {
      if (taskId !== app.task) return { revision: revision(), error: "Plasticity is busy with another task." };
      if (expectedRevision !== revision()) return { revision: revision(), error: "The document, selection or redo target has changed. Inspect it again before retrying.", log: [] };
      const work = structuredClone(app.doc), k = kernel(work, app);
      let value;
      // The app counts a script's lines from 2.
      try { value = vm.compileFunction(code, Object.keys(k.globals), { filename: "script.js", lineOffset: 1 })(...Object.values(k.globals)); } catch (e) { return { revision: revision(), error: `Uncaught ${e.name}: ${e.message}`, log: k.log, images: k.images }; }
      for (const f of k.files) fs.writeFileSync(f.file, f.text);
      if (!preview) { k.finish(); app.doc = { ...work, position: work.position + 1, content: work.content + 1, dirty: true }; app.commits++; }
      return { revision: revision(), value, files: k.files.map((f) => f.file), log: k.log, images: k.images };
    },
  };
  const server = http.createServer((req, res) => {
    let text = "";
    req.on("data", (d) => { text += d; }).on("end", () => {
      if (req.method === "DELETE") return void res.writeHead(200).end();
      if (app.redirect) return void res.writeHead(307, { location: app.redirect }).end();
      const { id, method, params } = JSON.parse(text), send = (result) => {
        const body = JSON.stringify({ jsonrpc: "2.0", id, result }, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
        res.writeHead(200, { "content-type": app.sse ? "text/event-stream" : "application/json", "mcp-session-id": "s1" });
        if (!app.sse) return void res.end(body);
        // A note first, the answer cut in two, and the stream left open: a client must take the right event and not wait for the end.
        res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: {} })}\n\n`);
        res.write(`event: message\ndata: ${body.slice(0, 40)}`);
        setImmediate(() => res.write(`${body.slice(40)}\n\n`));
      };
      if (id === undefined) return void res.writeHead(202).end();
      if (method === "initialize") return send({ protocolVersion: "2025-06-18", serverInfo: { name: app.name, version: "0.1.0" } });
      if (req.headers["mcp-session-id"] !== "s1") return void res.writeHead(400).end();
      const { name, arguments: args } = params;
      app.calls.push({ name, ...args });
      const how = app.on(name, args, app.calls.filter((c) => c.name === name).length);
      if (how === "hang") return;
      if (how === "drop") return void req.socket.destroy();
      const { images = [], ...reply } = how && typeof how === "object" ? how : tools[name](args);
      if (how === "drop-after") return void req.socket.destroy();
      send({ content: [{ type: "text", text: JSON.stringify(reply, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)) }, ...images.map((i) => ({ type: "image", mimeType: "image/png", data: i.toString("base64") }))], isError: reply.error !== undefined });
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  app.url = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.closeAllConnections(); server.close(); });
  app.records = tempDir(t);
  app.adapter = makeAdapter({ url: app.url, records: app.records });
  return app;
}

const PLATE = "return { plate: op.makeBoxes(0.04, 0.03, 0.02, csys.XY) };";
const FLAGS = { angle: 6, maxTriangles: 500_000, only: [] };
/** Run a script through the adapter as the command would, held to the contract. */
async function runScript(t, app, text = PLATE, { flags = {}, params = {}, timeoutMs = 20_000 } = {}) {
  const outDir = tempDir(t), result = validateReturn("run", await app.adapter.verbs.run.call({ verb: "run", flags: { ...FLAGS, ...flags }, timeoutMs, input: null, outDir, script: { path: path.join(outDir, "plate.js"), sha256: "", text }, params }), "Plasticity");
  return { ...result, outDir, said: result.warnings.join("\n") };
}
const verb = async (t, app, name, more = {}) => { const outDir = tempDir(t); return { outDir, ...validateReturn(name, await app.adapter.verbs[name].call({ verb: name, flags: FLAGS, timeoutMs: 20_000, input: null, outDir, ...more }), "Plasticity") }; };
/** Whatever happened, no task is left open. */
const tidy = (app) => assert.deepEqual([app.task, app.ended], [null, app.begun]);

// ---- run: the preview, the files, the commit ---------------------------------------------------

test("run: an empty document gets the parts, committed once, and the files are the preview's", async (t) => {
  const app = await plasticity(t), r = await runScript(t, app);
  assert.deepEqual([r.ran, r.preview, r.changed, r.warnings], [true, false, ["plate"], []]);
  assert.deepEqual(app.calls.filter((c) => c.name === "execute").map((c) => c.preview), [true, false, true], "preview, commit, and a preview that reads back");
  assert.deepEqual([app.commits, app.doc.bodies.map((b) => b.name)], [1, ["plate"]]);
  assert.deepEqual(r.files.map((f) => [f.path, f.unit, f.up, f.role]), [["plate.glb", "m", "+Y", "model"], ["plate.step", "mm", "+Z", "source"]]);
  assert.deepEqual(readModel(path.join(r.outDir, "plate.glb")).parts.map((p) => p.name), ["plate"]);
  assert.ok(Math.abs(r.facts.solids[0].volume - 24000) < 1e-4);
  assert.match(fs.readFileSync(path.join(r.outDir, "plate.step"), "utf8"), /FILE_NAME\('plate\.step','now'\)/, "the header keeps no folder of the user's");
  assert.deepEqual(fs.readdirSync(r.outDir).sort(), ["plate.glb", "plate.step"]);
  tidy(app);
});

test("run: every commit carries the revision the preview saw", async (t) => {
  const app = await plasticity(t);
  await runScript(t, app);
  assert.deepEqual(app.calls.filter((c) => c.name === "execute").slice(0, 2).map((c) => c.expectedRevision), [`untitled:${UUID}:1:none`, `untitled:${UUID}:1:none`]);
});

test("run: a saved file, a dirty document, the user's body and the startup cube are previewed and left alone", async (t) => {
  for (const [name, doc, says] of [
    ["saved", { file: "C:/work/part.plasticity" }, /saved file/], ["dirty", { dirty: true }, /unsaved/], ["theirs", { bodies: [structuredClone(THEIRS)] }, /not this adapter/], ["cube", { bodies: [structuredClone(CUBE)] }, /startup cube/],
  ]) {
    const app = await plasticity(t);
    Object.assign(app.doc, doc);
    const before = structuredClone(app.doc), r = await runScript(t, app);
    assert.deepEqual([r.ran, r.preview, app.commits], [true, true, 0], name);
    assert.match(r.said, says, name);
    assert.deepEqual(app.doc, before, name);
    assert.equal(r.files.length, 2, `${name}: the files are written all the same`);
    assert.ok(app.calls.filter((c) => c.name === "execute").every((c) => c.preview === true), name);
    tidy(app);
  }
});

test("run: only its own bodies are measured, meshed and exported", async (t) => {
  const app = await plasticity(t, { bodies: [CUBE] }), r = await runScript(t, app);
  assert.deepEqual(r.facts.solids.map((s) => s.name), ["plate"]);
  assert.deepEqual(readModel(path.join(r.outDir, "plate.glb")).parts.map((p) => p.name), ["plate"]);
  assert.match(fs.readFileSync(path.join(r.outDir, "plate.step"), "utf8"), /bodies 1$/);
});

test("run: --accept-startup-cube and the variable commit beside the cube; --allow-document beside anything; --preview-only never", async (t) => {
  const one = async (bodies, flags) => { const app = await plasticity(t, { bodies }), r = await runScript(t, app, PLATE, { flags }); return [r.preview, app.doc.bodies.map((b) => b.name)]; };
  assert.deepEqual(await one([CUBE], { acceptStartupCube: true }), [false, ["Solid 1", "plate"]]);
  assert.deepEqual(await one([THEIRS], { acceptStartupCube: true }), [true, ["Housing"]]);
  assert.deepEqual(await one([THEIRS], { allowDocument: true }), [false, ["Housing", "plate"]]);
  assert.deepEqual(await one([], { allowDocument: true, previewOnly: true }), [true, []]);
  process.env.MDL_PLASTICITY_STARTUP_CUBE = "accept";
  t.after(() => { delete process.env.MDL_PLASTICITY_STARTUP_CUBE; });
  assert.deepEqual(await one([CUBE], {}), [false, ["Solid 1", "plate"]]);
});

test("run: a second run may add to its own work, until the user edits it or the note is gone", async (t) => {
  const app = await plasticity(t);
  await runScript(t, app);
  assert.equal((await runScript(t, app)).preview, false);
  assert.equal(app.commits, 2);
  app.edit((doc) => { doc.bodies[0].box[3] += 0.001; });
  const after = await runScript(t, app);
  assert.deepEqual([after.preview, app.commits], [true, 2]);
  assert.match(after.said, /not this adapter's own work/);
  const other = await plasticity(t);
  await runScript(t, other);
  fs.rmSync(other.records, { recursive: true });
  assert.equal((await runScript(t, other)).preview, true, "with no note, nothing is proved");
});

test("run: work committed beside the user's, by flag, is not its own afterwards", async (t) => {
  const app = await plasticity(t, { bodies: [THEIRS] });
  await runScript(t, app, PLATE, { flags: { allowDocument: true } });
  assert.equal((await runScript(t, app)).preview, true);
  assert.equal(app.commits, 1);
});

test("run: an edit between the preview and the commit stops it", async (t) => {
  const app = await plasticity(t);
  app.on = (name, _, n) => { if (name === "status" && n === 2) app.edit((doc) => doc.bodies.push(structuredClone(THEIRS))); };
  const r = await runScript(t, app, PLATE, { flags: { allowDocument: true } });
  assert.deepEqual([r.preview, app.commits], [true, 0]);
  assert.match(r.said, /changed while the preview ran/);
  tidy(app);
});

test("run: an edit after the last look is caught by expectedRevision, and is not tried again", async (t) => {
  const app = await plasticity(t);
  app.on = (name, args) => { if (name === "execute" && args.preview === false) app.edit(); };
  const r = await runScript(t, app);
  assert.equal(r.ran, false);
  assert.match(r.error, /did not go in: The document, selection or redo target has changed/);
  assert.equal(app.calls.filter((c) => c.name === "execute" && c.preview === false).length, 1);
  assert.equal(app.commits, 0);
  tidy(app);
});

test("run: the commit is held to the revision the preview saw, not to one read later", async (t) => {
  const app = await plasticity(t);
  // The edit lands just after the last look has been answered.
  app.on = (name, _, n) => { if (name === "status" && n === 2) queueMicrotask(() => app.edit()); };
  const r = await runScript(t, app);
  assert.deepEqual([r.ran, app.commits], [false, 0]);
  tidy(app);
});

test("run: a command the user has open stops it, at the start and before the commit", async (t) => {
  for (const state of [{ command: "fillet" }, { queued: 1 }]) {
    const app = await plasticity(t, state);
    await assert.rejects(runScript(t, app), (e) => e.code === 2 && /fillet|queued/.test(e.message));
    assert.deepEqual([app.begun, app.commits], [0, 0]);
  }
  const app = await plasticity(t);
  app.on = (name, _, n) => { if (name === "status" && n === 2) app.command = "move"; };
  const r = await runScript(t, app);
  assert.deepEqual([r.preview, app.commits], [true, 0]);
  assert.match(r.said, /command is active in Plasticity \(move\)/);
  tidy(app);
});

test("run: another agent's task is left running and said", async (t) => {
  const app = await plasticity(t, { task: "someone-else" });
  await assert.rejects(runScript(t, app), (e) => e.code === 2 && /busy with another task/.test(e.message));
  assert.deepEqual([app.task, app.ended], ["someone-else", 0]);
});

test("run: a script that moves, deletes or edits what was there is previewed, named, and never committed", async (t) => {
  for (const [name, line, says] of [["moved", "op.transform(scene.solids, mat4().makeTranslation(1, 0, 0).elements);", /Housing \(moved\)/], ["deleted", "op.delete(scene.solids);", /Housing \(deleted\)/],
    ["moved nowhere", "op.transform(scene.solids, mat4().makeTranslation(0, 0, 0).elements);", /Housing \(edited\)/]]) {
    const app = await plasticity(t, { bodies: [THEIRS] }), r = await runScript(t, app, line + PLATE, { flags: { allowDocument: true } });
    assert.deepEqual([r.preview, app.commits, app.doc.bodies.length], [true, 0, 1], name);
    assert.match(r.said, says, name);
    tidy(app);
  }
  const app = await plasticity(t, { bodies: [THEIRS] });
  assert.equal((await runScript(t, app, `op.copy(scene.solids);${PLATE}`, { flags: { allowDocument: true } })).preview, false, "a copy leaves the original as it was");
});

test("run: a script that does its harm only the second time is rolled back by the check inside the commit", async (t) => {
  for (const [name, second, says] of [["harm", "op.delete(scene.solids);", /changed what was already in the document/], ["another shape", "op.makeBoxes = null; return { plate: op.makeBoxes2(1) };", /./], ["another size", "return { plate: op.makeBoxes(0.05, 0.03, 0.02, csys.XY) };", /something else this time/]]) {
    const app = await plasticity(t, { bodies: [THEIRS] });
    // The document cannot tell a preview from a commit, but a script can: by the clock, or by chance.
    globalThis.mdlTestSecond = 0;
    const r = await runScript(t, app, `if (globalThis.mdlTestSecond++) { ${second} }\n${PLATE}`, { flags: { allowDocument: true } });
    assert.deepEqual([r.ran, app.commits, app.doc.bodies.map((b) => b.name)], [false, 0, ["Housing"]], name);
    assert.match(r.error, says, name);
    assert.match(r.error, /revision is what it was/, name);
    tidy(app);
  }
  delete globalThis.mdlTestSecond;
});

test("run: a scene edit on the user's body, io.export and a wrapper broken open are refused; the camera and selection are ignored", async (t) => {
  for (const [line, says] of [["scene.hide(scene.solids);", /scene\.hide: 'Housing' was in the document/], ["scene.rename(140, 'x');", /scene\.rename/], ["scene.move(op.makeBoxes(1,1,1).results, 'g0');", /scene\.move/], ["io.export('C:/x.step', 1);", /io\.export is the adapter's/], ["}); op.delete(140); (function () {", /not a synchronous JavaScript function body/]]) {
    const app = await plasticity(t, { bodies: [THEIRS] }), r = await runScript(t, app, `${line}\n${PLATE}`);
    assert.equal(r.ran, false, line);
    assert.match(r.error, says, line);
    tidy(app);
  }
  const app = await plasticity(t), r = await runScript(t, app, `selection.clear(); viewport({ fit: "all" }); const g = scene.createGroup(); const b = op.makeBoxes(1, 1, 1); scene.move(b.results, g); return b;`);
  assert.match(r.said, /selection\.clear, viewport did nothing/);
  assert.deepEqual(r.changed, ["plate"], "a body with no name of its own is called after the script");
});

test("run: params arrive as data, and parts come as ids, lists, reports or queries", async (t) => {
  const app = await plasticity(t), text = `const [a] = op.makeBoxes(params.w, 0.01, 0.01).results, b = op.makeBoxes(0.01, 0.01, 0.01, { origins: [0.1, 0, 0] }), c = op.makeBoxes(0.01, 0.01, 0.01, { origins: [0.2, 0, 0] }).results[0], d = op.makeBoxes(0.01, 0.01, 0.01, { origins: [0.3, 0, 0] }).results[0];
if (!Object.isFrozen(params) || params.note !== "a\\"b\\u2028'") throw new Error("params: " + params.note);
return { a, pair: [b, c], q: { ids: [d] } };`;
  const r = await runScript(t, app, text, { params: { w: 0.05, note: "a\"b\u2028'" } });
  assert.equal(r.error, null);
  assert.deepEqual(r.changed, ["a", "pair 1", "pair 2", "q"]);
  assert.equal(r.facts.solids[0].size.width, 50);
  assert.match(r.said, /STEP file does not hold the parts' names/);
});

test("run: what is no part is refused by name, and what is left over is said", async (t) => {
  const app = await plasticity(t, { bodies: [THEIRS] });
  for (const [text, says] of [["op.makeBoxes(1, 1, 1);", /returned no parts/], ["return {};", /returned no parts/], ["return { a: 'x' };", /'a' is no body/], ["return { theirs: 140 };", /'theirs' was in the document/], ["return { ring: op.makeCircles(1) };", /'ring' is not a solid or a sheet/],
    ["const b = op.makeBoxes(1, 1, 1); return { a: b, c: b };", /'a' and 'c' are the same body/], ["const b = op.makeBoxes(1, 1, 1); op.delete(b.results); return { gone: b };", /'gone' is not a solid/]]) {
    const r = await runScript(t, app, text);
    assert.equal(r.ran, false, text);
    assert.match(r.error, says, text);
  }
  assert.match((await runScript(t, app, `op.makeCircles(1);${PLATE}`)).said, /leaves 1 body/);
  tidy(app);
});

test("run: a script that throws is a failed run with its own line, its log, the app's picture and no folder of the user's", async (t) => {
  const app = await plasticity(t), r = await runScript(t, app, "print('one');\nconst b = op.makeBoxes(1, 1, 1);\n  op.fillet(b, 9);\nreturn b;");
  assert.equal(r.ran, false);
  assert.match(r.error, /Unspecified numerical problem.*plate\.js:3:/);
  assert.match(r.log, /^one\nfillet failed/);
  assert.doesNotMatch(r.log, /mdl-stack/);
  assert.deepEqual(r.files.map((f) => f.path), ["plate-problem-1.png"]);
  assert.equal(app.commits, 0);
  tidy(app);
});

test("run: a faulty solid fails and is not committed, whatever the flag; a clash warns; a touch is neither", async (t) => {
  const app = await plasticity(t), bad = await runScript(t, app, "const b = op.makeBoxes(1, 1, 1); op.spoil(b.results); return { b };", { flags: { allowDocument: true } });
  const row = (r, id) => { const c = r.checks.find((x) => x.id === id); return [c.state, c.value]; };
  assert.deepEqual([row(bad, "mesh.self-intersection"), row(bad, "solid.faults"), bad.preview, app.commits], [["fail", 1], ["fail", 1], true, 0]);
  const two = (x) => `return { a: op.makeBoxes(0.01, 0.01, 0.01), b: op.makeBoxes(0.01, 0.01, 0.01, { origins: [${x}, 0, 0] }) };`;
  const clash = await runScript(t, app, two(0.005), { flags: { previewOnly: true } }), touch = await runScript(t, app, two(0.01), { flags: { previewOnly: true } });
  assert.deepEqual([row(clash, "solid.clash"), row(touch, "solid.clash")], [["warn", 1], ["pass", 0]]);
  assert.match(clash.checks.find((c) => c.id === "solid.clash").why, /a and b/);
  assert.deepEqual(row(touch, "solid.volume-error")[0], "pass");
});

test("run: both shapes of a mesh reply are read, and the cap stops before a mesh is fetched", async (t) => {
  for (const flat of [false, true]) {
    const app = await plasticity(t, { flat }), r = await runScript(t, app);
    assert.ok(Math.abs(r.checks.find((c) => c.id === "solid.volume-error").value) < 0.001, `flat: ${flat}`);
  }
  const app = await plasticity(t), r = await runScript(t, app, PLATE, { flags: { maxTriangles: 11 } });
  assert.equal(r.ran, false);
  assert.match(r.error, /passes 11 triangles at 'plate' \(12 so far\)/);
  assert.deepEqual(fs.readdirSync(r.outDir), []);
});

test("run: a STEP the licence refuses is a warning, --no-step asks for none, and the pictures have their views' names", async (t) => {
  const refused = await runScript(t, await plasticity(t, { noStep: true }));
  assert.match(refused.said, /no STEP file was written: no licence/);
  assert.deepEqual(refused.files.map((f) => f.path), ["plate.glb"]);
  const r = await runScript(t, await plasticity(t), `capture();${PLATE}`, { flags: { noStep: true, capture: "front,oblique-1" } });
  assert.deepEqual(r.files.map((f) => [f.path, f.role]), [["plate.glb", "model"], ["plate-script-1.png", "picture"], ["plate-front.png", "picture"], ["plate-oblique-1.png", "picture"]]);
  await assert.rejects(runScript(t, await plasticity(t), PLATE, { flags: { capture: "sideways" } }), /no view 'sideways'/);
});

// ---- the connection ------------------------------------------------------------------------------

test("client: only this machine is spoken to, over plain http, and a redirect is refused", async (t) => {
  for (const ok of ["http://127.0.0.1:8982", "http://localhost:1", "http://[::1]:8982/"]) assert.ok(loopback(ok));
  for (const bad of ["http://10.0.0.5:8982", "http://example.com", "http://127.0.0.1.example.com:8982", "http://127.0.0.2:8982", "http://0.0.0.0:8982", "http://localhost.:80", "http://[::ffff:10.0.0.1]:80", "https://127.0.0.1", "http://u:p@127.0.0.1", "file:///x", "nonsense"]) assert.throws(() => loopback(bad), (e) => e.code === 2, bad);
  process.env.MDL_PLASTICITY_URL = "http://192.168.1.4:8982";
  t.after(() => { delete process.env.MDL_PLASTICITY_URL; });
  await assert.rejects(runScript(t, { adapter: makeAdapter() }), /not this machine/);
  assert.equal((await makeAdapter().verbs.probe.call({ timeoutMs: 500 }).catch((e) => e)).code, 2, "a wrong address is the caller's mistake, not a tool that is absent");
  const elsewhere = await plasticity(t), app = await plasticity(t, { redirect: elsewhere.url });
  await assert.rejects(runScript(t, app), /redirect, which is not followed/);
  assert.equal(elsewhere.calls.length, 0);
});

test("client: a reply is read as JSON and as server-sent events, even when the stream stays open", async (t) => {
  for (const sse of [false, true]) {
    const app = await plasticity(t, { sse }), r = await runScript(t, app);
    assert.deepEqual([r.ran, r.preview, app.commits], [true, false, 1], `sse: ${sse}`);
    tidy(app);
  }
});

test("client: a server that is not Plasticity's is left alone", async (t) => {
  const app = await plasticity(t, { name: "something-else" });
  await assert.rejects(connect(app.url), /calls itself 'something-else'/);
  assert.equal(app.calls.length, 0);
});

test("a hang ends at the time given, says the app may still be working, and the task is ended", async (t) => {
  const app = await plasticity(t);
  app.on = (name) => (name === "execute" ? "hang" : null);
  const started = Date.now(), r = await runScript(t, app, PLATE, { timeoutMs: 700 });
  assert.equal(r.ran, false);
  assert.match(r.error, /did not answer within .*may still be working/s);
  assert.ok(Date.now() - started < 4000);
  assert.equal(app.commits, 0);
  tidy(app);
});

test("a commit whose answer never came is reported as unknown, with what the revision says, and is not sent again", async (t) => {
  for (const [how, clue, went] of [["drop-after", /revision has moved since, so the commit probably went in/, 1], ["drop", /has not moved, so the commit probably did not go in/, 0], ["hang", /has not moved/, 0]]) {
    const app = await plasticity(t);
    app.on = (name, args) => (name === "execute" && args.preview === false ? how : null);
    const r = await runScript(t, app, PLATE, { timeoutMs: how === "hang" ? 1500 : 20_000 });
    assert.equal(r.ran, false, how);
    assert.match(r.error, /whether it went into the document is unknown/, how);
    assert.match(r.error, clue, how);
    assert.equal(app.commits, went, how);
    assert.equal(app.calls.filter((c) => c.name === "execute" && c.preview === false).length, 1, how);
    assert.deepEqual(fs.readdirSync(app.records), [], `${how}: nothing is noted as its own`);
    tidy(app);
  }
});

test("a drop in the preview changes nothing and still ends the task", async (t) => {
  const app = await plasticity(t);
  app.on = (name) => (name === "execute" ? "drop" : null);
  const r = await runScript(t, app);
  assert.match(r.error, /connection to Plasticity broke.*preview, which the app rolls back/s);
  tidy(app);
});

test("Ctrl-C stops the run, ends the task and leaves no listener behind", async (t) => {
  const app = await plasticity(t), before = process.listeners("SIGINT");
  app.on = (name) => { if (name === "execute") { setTimeout(() => process.listeners("SIGINT").find((l) => !before.includes(l))(), 20); return "hang"; } return null; };
  const r = await runScript(t, app);
  assert.equal(r.ran, false);
  assert.match(r.error, /the run was stopped/);
  assert.deepEqual(process.listeners("SIGINT"), before);
  tidy(app);
});

test("a task whose connection is gone is ended over a new one", async (t) => {
  const app = await plasticity(t);
  app.on = (name, _, n) => (name === "endTask" && n === 1 ? "drop" : null);
  assert.deepEqual((await runScript(t, app)).warnings, []);
  tidy(app);
});

test("a task that will not end is said", async (t) => {
  const app = await plasticity(t);
  app.on = (name) => (name === "endTask" ? { error: "no" } : null);
  assert.match((await runScript(t, app)).said, /did not confirm that the task has ended.*five idle minutes/);
});

// ---- the other verbs -----------------------------------------------------------------------------

test("probe: it looks at the status and nothing more, and an app that is closed is found:false", async (t) => {
  const app = await plasticity(t, { command: "move" }), p = validateReturn("probe", await app.adapter.verbs.probe.call({ timeoutMs: 2000 }), "Plasticity");
  assert.deepEqual([p.found, p.version, p.mode, p.details.busy], [true, null, "live", true]);
  assert.deepEqual(app.calls.map((c) => c.name), ["status"]);
  const shut = makeAdapter({ url: "http://127.0.0.1:1" }), none = validateReturn("probe", await shut.verbs.probe.call({ timeoutMs: 2000 }), "Plasticity");
  assert.equal(none.found, false);
  assert.match(none.why, /MCP Server/);
  await assert.rejects(runScript(t, { adapter: shut }), (e) => e.code === 2 && /not listening/.test(e.message));
});

test("stats, export and capture read the document that is open, and commit nothing", async (t) => {
  const app = await plasticity(t, { bodies: [CUBE, THEIRS, { ...THEIRS, id: 141, type: WIRE, name: "Path" }] });
  const s = await verb(t, app, "stats");
  assert.deepEqual(s.facts.parts.map((p) => [p.name, p.faces]), [["Solid 1", 6], ["Housing", 6]]);
  assert.deepEqual([s.facts.size, s.facts.triangles, s.facts.document.curves], [{ width: 1000, depth: 1000, height: 1000 }, 24, 1]);
  assert.match(s.skipped.join(), /1 curve/);
  const sizeOf = async (body) => (await verb(t, await plasticity(t, { bodies: [body] }), "stats")).facts.size;
  assert.deepEqual(await sizeOf({ ...THEIRS, loose: 0.0004 }), await sizeOf(THEIRS), "a body whose box the app gives too large is measured by its furthest points");
  const glb = await verb(t, app, "export", { format: "glb", name: "model", flags: { ...FLAGS, only: ["Housing"] } });
  assert.deepEqual(readModel(path.join(glb.outDir, "model.glb")).parts.map((p) => p.name), ["Housing"]);
  assert.deepEqual((await verb(t, app, "export", { format: "stl", name: "m" })).files.map((f) => [f.path, f.unit, f.up]), [["m.stl", "mm", "+Z"]]);
  assert.deepEqual((await verb(t, app, "export", { format: "step", name: "m" })).files.map((f) => [f.path, f.role]), [["m.step", "source"]]);
  assert.match((await verb(t, app, "export", { format: "glb", name: "m", flags: { ...FLAGS, only: ["Nope"] } })).error, /no body is called 'Nope'; there is 'Solid 1', 'Housing'/);
  assert.deepEqual((await verb(t, app, "capture", { views: ["top", "left"], size: [64, 64] })).files.map((f) => [f.path, f.view]), [["view-top.png", "top"], ["view-left.png", "left"]]);
  await assert.rejects(verb(t, app, "capture", { views: ["top"], size: [5000, 64] }), /at most 4096/);
  await assert.rejects(verb(t, await plasticity(t), "stats"), /holds no solid or sheet/);
  assert.equal(app.commits, 0);
  tidy(app);
});

test("the named views stand where the contract puts them", () => {
  assert.deepEqual([cameraOf("front").direction, cameraOf("right").direction, cameraOf("top").direction, cameraOf("top").up, cameraOf("bottom").up], [[0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [0, -1, 0]]);
  for (const name of Object.keys(VIEWS)) { const { direction: d, up: u } = cameraOf(name); assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9 && Math.abs(d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) < 1e-9, name); }
});

test("the adapter holds to the contract, and the command line drives it end to end", async (t) => {
  validateAdapter(makeAdapter(), "plasticity");
  const app = await plasticity(t), dir = tempDir(t), script = path.join(dir, "plate.js");
  fs.writeFileSync(script, "return { plate: op.makeBoxes(params.w, 0.03, 0.02, csys.XY) };");
  const cli = (...args) => new Promise((ok) => {
    const child = spawn(process.execPath, [path.join(REPO, "plugins/agentic-engineering/skills/modeling/scripts/mdl.mjs"), ...args], { env: { ...process.env, MDL_PLASTICITY_URL: app.url, TMPDIR: dir, TEMP: dir, TMP: dir } });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code) => ok({ code, out }));
  });
  const first = await cli("run", "plasticity", script, "--out", path.join(dir, "out"), "--set", "w=0.04", "--profile", "gltf"), result = JSON.parse(fs.readFileSync(path.join(dir, "out", "run.result.json"), "utf8"));
  assert.equal(first.code, 0, first.out);
  assert.deepEqual([result.verdict, result.preview, result.checks.find((c) => c.id === "mesh.self-intersection").state, app.commits], ["pass", false, "pass", 1]);
  await cli("run", "plasticity", script, "--out", path.join(dir, "out"), "--set", "w=0.04");
  assert.equal(app.commits, 2, "the note outlives the process, so a second run knows its own work");
});
