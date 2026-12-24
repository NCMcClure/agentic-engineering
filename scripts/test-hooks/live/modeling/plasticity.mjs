// What the lane needs of the running Plasticity: a look at the open document,
// putting it back after a session, the supplied start.step, and a STEP file
// read for the grader. It shares no code with the plugin's own Plasticity
// adapter, which is part of what the lane tests.
//
// THE DOCUMENT IS A PERSON'S. The app has one document and no command that
// makes, opens or saves one. So the lane works only on an untitled document
// that holds nothing but the cube the app starts with, and it puts that back
// with the app's own undo, one entry at a time. Each undo carries the revision
// just read, so the app refuses it if anything moved in between, and the
// document's own id is compared before each one: a person who opens another
// file is never undone. Whatever cannot be put back stops the lane.
//
// Everything else here is a preview, which the app rolls back.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export const DEFAULT_URL = "http://127.0.0.1:8982";
const SERVER = "plasticity-codemode", PROTOCOL = "2025-06-18";
/** The app drops a task after five idle minutes, so one a killed session left behind is waited out. */
const TASK_WAIT_MS = 6 * 60_000;
const MOST_UNDOS = 1000;

/** The document is not one the lane may use, or could not be put back. The lane stops. */
export class DocumentError extends Error {}
/** The app did not answer: nothing was learned about a file or a document. */
export class AppError extends Error {}

const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** The JSON-RPC message in a reply that is plain JSON or server-sent events; null while it is not whole. */
function messageIn(text, id) {
  for (const candidate of [text, ...text.split(/\r?\n\r?\n/).map((event) => event.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n"))]) {
    try { const m = JSON.parse(candidate); if (m.id === id) return m; } catch { /* a part of one, or a note */ }
  }
  return null;
}

/** node:http, because fetch gives up on a reply's headers after five minutes and a dense tessellation may take longer. */
function post(url, headers, body, id, timeoutMs) {
  return new Promise((resolve, reject) => {
    const fail = (why) => { clearTimeout(timer); req.destroy(); reject(new AppError(why)); };
    const timer = setTimeout(() => fail(`Plasticity did not answer within ${Math.round(timeoutMs / 1000)} s`), timeoutMs);
    const req = http.request(url, { method: "POST", agent: false, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "content-length": Buffer.byteLength(body), ...headers } }, (res) => {
      const events = /event-stream/.test(res.headers["content-type"] ?? ""), chunks = [];
      const finish = (message) => { clearTimeout(timer); resolve({ status: res.statusCode, session: res.headers["mcp-session-id"], message }); req.destroy(); };
      res.on("data", (d) => {
        chunks.push(d);
        // A stream may stay open after the answer; it is only looked at where an event ends, or a big reply is parsed over and over.
        if (events && id !== null && /\n\r?\n$/.test(d.subarray(-4).toString("latin1"))) { const m = messageIn(Buffer.concat(chunks).toString("utf8"), id); if (m) finish(m); }
      });
      res.on("end", () => finish(id === null ? null : messageIn(Buffer.concat(chunks).toString("utf8"), id)));
      res.on("error", (e) => fail(`the connection to Plasticity broke: ${e.message}`));
    });
    req.on("error", (e) => fail(e.code === "ECONNREFUSED" ? `nothing is listening at ${url}; open Plasticity and switch on Preferences, Network, MCP Server` : `the connection to Plasticity broke: ${e.message}`));
    req.end(body);
  });
}

/** Open a session with the app at a loopback address. `call(tool, args)` gives the reply's JSON, `failed` set when the tool said so. */
export async function connect(address = DEFAULT_URL, { timeoutMs = 60_000 } = {}) {
  const url = new URL(address);
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) throw new Error(`${address} is not this machine: Plasticity runs any script it is sent`);
  let session = null, last = 0;
  const send = async (method, params, { notify = false, timeout = timeoutMs } = {}) => {
    const id = notify ? null : ++last;
    const reply = await post(url, { "mcp-protocol-version": PROTOCOL, ...(session ? { "mcp-session-id": session } : {}) }, JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id }), method, params }), id, timeout);
    session = reply.session ?? session;
    if (notify) return null;
    if (!reply.message?.result) throw new AppError(`Plasticity gave no answer to ${method} (HTTP ${reply.status}): ${reply.message?.error?.message ?? "no message"}`);
    return reply.message.result;
  };
  const hello = await send("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "modeling-lane", version: "1" } });
  if (hello.serverInfo?.name !== SERVER) throw new AppError(`the server at ${address} is '${hello.serverInfo?.name}', not Plasticity`);
  await send("notifications/initialized", {}, { notify: true });
  return {
    async call(name, args = {}, timeout) {
      const result = await send("tools/call", { name, arguments: args }, { timeout });
      const text = (result.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
      let reply;
      try { reply = JSON.parse(text); } catch { reply = { error: text.slice(0, 2000) || "an empty reply" }; }
      return { ...reply, failed: result.isError === true || reply.error !== undefined };
    },
  };
}

/** Hold the app's one task while `work({ status, preview, undo })` runs, waiting for a task somebody left behind. */
export async function withTask(address, title, work, { waitMs = TASK_WAIT_MS, pollMs = 5000 } = {}) {
  const app = await connect(address), until = Date.now() + waitMs;
  let begun = await app.call("beginTask", { title });
  while (begun.failed || !begun.taskId) {
    if (Date.now() + pollMs > until) throw new AppError(`Plasticity would not begin a task: ${begun.error ?? "no task id"}`);
    await wait(pollMs);
    begun = await app.call("beginTask", { title });
  }
  const { taskId } = begun;
  try {
    return await work({
      async status() {
        const s = await app.call("status");
        if (s.failed || !s.revision) throw new AppError(`Plasticity did not give its status: ${s.error ?? "no revision"}`);
        return s;
      },
      /** Run code and roll it back. Resolves with its value; a script that throws is an AppError. */
      async preview(code, timeout) {
        const r = await app.call("execute", { taskId, code, preview: true, description: title }, timeout);
        if (r.failed) throw new AppError(`Plasticity refused '${title}': ${r.error}`);
        return r.value;
      },
      undo: (expectedRevision) => app.call("undo", { taskId, expectedRevision }),
    });
  } finally {
    await app.call("endTask", { taskId }, 10_000).catch(() => { /* it ends by itself, and the next task waits for that */ });
  }
}

// ---- the document --------------------------------------------------------------------------------

const LOOK = `
  const list = (v) => Array.from(v ?? []);
  const bodies = ["solids", "sheets", "curves"].flatMap((kind) => list(scene[kind]).map((id) => ({ id, kind })));
  const others = ["groups", "images", "meshes", "instances", "measurements", "planes"].reduce((n, key) => n + list(scene[key]).length, 0);
  if (!bodies.length) return { bodies: [], others };
  const ids = bodies.map((b) => b.id), mass = ev.massProperties(ids, 1), boxes = list(ev.boxes(ids).bboxes), faces = find.faces(ids), centres = list(mass.centroids);
  return { others, bodies: bodies.map((b, i) => ({ kind: b.kind, name: scene.name(b.id) ?? "", amount: mass.amounts[i], area: mass.peripheries[i], centre: centres.slice(3 * i, 3 * i + 3), box: boxes.slice(6 * i, 6 * i + 6), faces: faces.offsets[i + 1] - faces.offsets[i] })) };`;
const CUBE = { kind: "solids", name: "Solid 1", amount: 1, area: 6, centre: [0, 0, 0.5], box: [-0.5, -0.5, 0, 0.5, 0.5, 1], faces: 6 };

const near = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((v, i) => near(v, b[i])) : typeof a === "number" ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)) : a === b);
/** Does the document hold the app's startup cube, as the app made it, and nothing else? */
export const onlyTheCube = (seen) => seen.others === 0 && seen.bodies.length === 1 && Object.keys(CUBE).every((k) => near(CUBE[k], seen.bodies[0][k]));

/** The id an untitled document keeps while it is open, or null for a saved one or a form this does not know. */
const untitled = (s) => (s.filePath || s.documentId ? null : /^untitled:([0-9a-f-]+):/i.exec(s.revision)?.[1] ?? null);
const busy = (s) => (s.activeCommand ? `the command ${s.activeCommand} is active` : s.queued ? `${s.queued} request(s) are queued` : null);

/** Hold the open document to what the lane may use, and return its id. Throws DocumentError with the reason. */
export const claimDocument = (address, options) => withTask(address, "Check the document", async (task) => {
  const s = await task.status(), id = untitled(s), why = busy(s);
  if (!id) throw new DocumentError(`the document open in Plasticity is a saved one${s.filePath ? "" : " or one this does not know"}; open a new, untitled one`);
  if (why) throw new DocumentError(`Plasticity is in use: ${why}`);
  const seen = await task.preview(LOOK);
  if (!onlyTheCube(seen)) throw new DocumentError(`the document open in Plasticity holds ${seen.bodies.length} body(ies) and ${seen.others} other thing(s), not only the app's startup cube; open a new one`);
  return id;
}, options);

/** Undo whatever a session committed until only the cube is left. Resolves with how many entries it took back. */
export const restoreDocument = (address, id, options) => withTask(address, "Put the document back", async (task) => {
  for (let undone = 0; undone <= MOST_UNDOS; undone++) {
    const s = await task.status(), why = busy(s);
    if (untitled(s) !== id) throw new DocumentError("another document is open in Plasticity now; nothing was undone in it");
    if (why) throw new DocumentError(`Plasticity is in use: ${why}; nothing more was undone`);
    if (onlyTheCube(await task.preview(LOOK))) return undone;
    const r = await task.undo(s.revision);
    if (r.failed) throw new DocumentError(`Plasticity would not undo: ${r.error}. ${undone} step(s) were undone`);
    if (!r.revision || r.revision === s.revision) throw new DocumentError(`there is nothing left to undo, and the document is still not the startup cube alone. ${undone} step(s) were undone`);
  }
  throw new DocumentError(`${MOST_UNDOS} undos did not bring the startup cube back`);
}, options);

// ---- STEP files ----------------------------------------------------------------------------------

const appPath = (file) => path.resolve(file).split(path.sep).join("/");

/**
 * What README.md of the tasks asks of a STEP file, in the app's metres. Only a failed import is the file's fault and is
 * returned; anything else that throws is the app's or this script's, and is thrown.
 */
const READ = (file) => `
  const list = (v) => Array.from(v ?? []);
  let ids;
  try { ids = list(io.import(${JSON.stringify(appPath(file))}).report.results); } catch (e) { return { unreadable: String(e && e.message || e) }; }
  if (!ids.length) return { bodies: [] };
  const kinds = { [enums.BodyType.Solid]: "solid", [enums.BodyType.SheetBody]: "sheet" };
  const types = ev.types(ids).types, mass = ev.massProperties(ids, 1), faults = ev.faults(ids);
  const ends = [-1, 1].flatMap((sign) => [[1,0,0, 0,1,0, 0,0,1], [0,1,0, 0,0,1, 1,0,0], [0,0,1, 1,0,0, 0,1,0]].map((way, axis) => {
    const found = ev.extremes(ids, way.map((v) => v * sign));
    return ids.map((_, i) => (found.errors[i] === 0 ? found.extremes[3 * i + axis] : null));
  }));
  return { bodies: ids.map((id, i) => {
    const kind = kinds[types[i]] ?? "other", box = ends.map((end) => end[i]);
    let r = null;
    // A body the app cannot mesh has no surface to test: the checks that need one fail, and the rest still count.
    if (kind !== "other") try { r = render.facetFaces(id, { surfacePlaneAngle: 0.1, curveChordAngle: 0.1, surfacePlaneTolerance: 1e-5, curveChordTolerance: 1e-5 }); } catch (e) { print("no mesh: " + e); }
    const mesh = r === null ? { indices: [], positions: [] } : r.faces ?? { indices: r.faceIndices, positions: r.facePositions };
    return { kind, volume: kind === "solid" && mass.errors[i] === 0 ? mass.amounts[i] : null, checked: faults.errors[i] === 0, faults: list(faults.states).slice(faults.offsets[i], faults.offsets[i + 1]),
      box: box.includes(null) ? null : box, positions: list(mesh.positions), indices: list(mesh.indices) };
  }) };`;

/** A STEP file as grade.py reads it: each body in millimetres. A file that does not import is `{ unreadable }`. */
export async function readStep(address, file, { timeoutMs = 600_000, ...options } = {}) {
  const seen = await withTask(address, "Read a STEP file", (task) => task.preview(READ(file), timeoutMs), options);
  if (seen.unreadable !== undefined) return { unreadable: `Plasticity does not import it: ${seen.unreadable}` };
  return { bodies: seen.bodies.map(({ box, ...b }) => ({
    ...b, volume: b.volume === null ? null : b.volume * 1e9, bounds: box && [box.slice(0, 3).map((v) => v * 1000), box.slice(3).map((v) => v * 1000)],
    positions: b.positions.map((v) => v * 1000),
  })) };
}

/**
 * Write a task's supplied STEP file by its generator, and check it is the part its header describes. The app writes the
 * path it was given into the file, and an agent reads that file, so the header keeps the plain name only.
 */
export async function makeStartStep(address, generator, out, options) {
  const text = fs.readFileSync(generator, "utf8"), temp = path.join(path.dirname(out), `.${process.pid}-${Date.now()}.step`);
  const report = await withTask(address, "Write the supplied part", (task) => task.preview(text.replaceAll("__OUT_PATH__", appPath(temp)), 120_000), options);
  const volume = /volume ([\d.]+)/.exec(text)?.[1];
  const sound = report.bodies === 1 && !report.faults.length && (!volume || Math.abs(report.volume_mm3[0] - Number(volume)) < 0.5);
  if (!sound || !fs.existsSync(temp)) throw new AppError(`the supplied part came out wrong: ${JSON.stringify(report)}`);
  const step = fs.readFileSync(temp, "latin1").replace(/(FILE_NAME\s*\(\s*)'(?:[^']|'')*'/, (_, head) => `${head}'${path.basename(out)}'`);
  fs.writeFileSync(out, step, "latin1");
  fs.rmSync(temp);
}
