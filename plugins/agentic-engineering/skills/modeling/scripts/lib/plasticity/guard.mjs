// The commit guard: may this run write into the document that is open in
// Plasticity? Nobody asked the user before a run, so the answer is no unless
// the document holds nothing of theirs, and that is proved, never assumed.
// Pure: it reads no clock, disk or port, so every rule has a test.
//
// The status flags alone do not prove an empty document. A fresh window says
// "untitled, not dirty" and still holds the app's startup cube, so the scene's
// own content is judged too.

/**
 * Does the app's untouched startup cube count as nothing? The user was asked and has not answered, so it does not.
 * This is the only place the rule lives: true here makes every fresh window committable.
 */
export const STARTUP_CUBE_ACCEPTED = false;

const REVISION = /^untitled:([0-9a-f-]{36}):(\d+):(.+)$/i;
/** An untitled document's revision in its parts, or null for any other form: it is read, never guessed at. */
function readRevision(revision) {
  const m = REVISION.exec(revision ?? "");
  return m && { document: m[1].toLowerCase(), position: Number(m[2]), redo: m[3] };
}

const near = (a, b, scale = 1) => Math.abs(a - b) <= 1e-9 * Math.max(scale, Math.abs(a), Math.abs(b));
const nearAll = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => near(v, b[i]));
/** The same geometry, whatever it is called. Ids are left out: nothing promises that they last. */
export const sameShape = (a, b) => a.kind === b.kind && near(a.amount, b.amount, 0) && near(a.periphery, b.periphery, 0) && nearAll(a.centroid, b.centroid) && nearAll(a.box, b.box)
  && a.faces === b.faces && a.edges === b.edges && a.vertices === b.vertices;

/** Is this a fresh window's cube, exactly as the app made it: 1 m, on the floor, alone, in a document nobody has edited? */
export function pristineCube(status, bodies, others) {
  const [b] = bodies;
  return bodies.length === 1 && others === 0 && !status.isDirty && readRevision(status.revision)?.position === 1 && b.name === "Solid 1" && b.parent === null
    && sameShape(b, { kind: "solid", amount: 1, periphery: 6, centroid: [0, 0, 0.5], box: [-0.5, -0.5, 0, 0.5, 0.5, 1], faces: 6, edges: 12, vertices: 8 });
}

/**
 * Is everything here this adapter's own earlier work? Only when the record it wrote after its own commit names this
 * document and this very content revision, which any later edit changes, and the bodies are the ones it recorded.
 */
export function provenOwn(status, bodies, others, record) {
  const here = readRevision(status.revision), there = readRevision(record?.revision);
  if (!here || !there || here.document !== there.document || !status.contentRevision || status.contentRevision !== record.contentRevision) return false;
  if (!Array.isArray(record.bodies) || record.bodies.length !== bodies.length || record.others !== others) return false;
  const left = [...record.bodies];
  return bodies.every((b) => { const i = left.findIndex((r) => sameShape(b, r)); if (i >= 0) left.splice(i, 1); return i >= 0; });
}

/**
 * May the run commit? `before` is the status the preview ran against and `now` the one read just before the commit;
 * `bodies` and `others` (groups, images, meshes and so on) are what the document held before the script; `touched` names
 * the bodies among them that the script changed; `record` is this adapter's own note of its last commit here.
 * Returns { commit, reason } or { commit: false, why, asked? }, `asked` when it was the caller who wanted no commit.
 */
export function decide({ before, now, bodies, others, touched, faults, record, previewOnly = false, allowDocument = false, acceptStartupCube = STARTUP_CUBE_ACCEPTED }) {
  const no = (why) => ({ commit: false, why }), ask = (why) => no(`${why}. --allow-document commits to it all the same`);
  if (previewOnly) return { commit: false, asked: true, why: "--preview-only" };
  // These protect the document whatever was allowed: a flag was given for the document as it was seen.
  if (now.activeCommand) return no(`a command is active in Plasticity (${now.activeCommand})`);
  if (now.queued) return no(`Plasticity has ${now.queued} other request(s) queued`);
  if (now.revision !== before.revision || now.contentRevision !== before.contentRevision) return no("the document or its selection changed while the preview ran; look at it, then run again");
  if (touched.length) return no(`the script changed what was already in the document: ${touched.join(", ")}`);
  if (faults) return no(`${faults} fault(s) were found in what the script made`);
  if (allowDocument) return { commit: true, reason: "allowed" };

  const at = readRevision(now.revision), total = bodies.length + others;
  if (now.filePath || now.documentId) return ask("the open document is a saved file");
  if (!at) return ask("the document's revision is in a form this adapter does not know, so nothing can be proved about it");
  if (at.redo !== "none") return ask("an edit here was undone, and a commit would throw away its redo");
  if (total && provenOwn(now, bodies, others, record)) return { commit: true, reason: "own" };
  if (pristineCube(now, bodies, others)) {
    return acceptStartupCube ? { commit: true, reason: "cube" }
      : no("the document holds the app's startup cube, and nobody has said that a commit beside it is fine. --accept-startup-cube says so; --allow-document commits to any document");
  }
  if (total) return ask(`the document holds ${total} thing(s) that are not this adapter's own work, as far as it can prove`);
  if (now.isDirty) return ask("the document is empty but has unsaved changes, so someone has been working in it");
  return { commit: true, reason: "empty" };
}
