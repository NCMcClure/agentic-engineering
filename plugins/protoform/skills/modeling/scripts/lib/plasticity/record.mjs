// The adapter's own note of what it committed, so that a later run can prove a
// document holds nothing but its earlier work. It is kept in the system's temp
// folder: an untitled document lives no longer than the app's window, and a
// note that is lost only makes the next run a preview.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const KEPT = 20;
const folder = (dir) => dir ?? path.join(os.tmpdir(), "agentic-engineering-modeling", "plasticity");
// Named by a hash: a content revision is the app's text, and text from elsewhere makes no file name.
const fileOf = (dir, contentRevision) => path.join(folder(dir), `${crypto.createHash("sha256").update(String(contentRevision)).digest("hex").slice(0, 32)}.json`);

/** The note for this content revision, or null: nothing found, unreadable and broken all prove nothing. */
export function readRecord(contentRevision, dir) {
  try { return JSON.parse(fs.readFileSync(fileOf(dir, contentRevision), "utf8")); } catch { return null; }
}

/** Keep a note whole, and drop the oldest past the newest twenty. */
export function writeRecord(note, dir) {
  const home = folder(dir), file = fileOf(dir, note.contentRevision), temp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  fs.writeFileSync(temp, JSON.stringify(note), { mode: 0o600 });
  fs.renameSync(temp, file);
  const all = fs.readdirSync(home).filter((n) => /^[0-9a-f]{32}\.json$/.test(n)).map((n) => ({ n, at: fs.statSync(path.join(home, n)).mtimeMs })).sort((a, b) => b.at - a.at);
  for (const { n } of all.slice(KEPT)) fs.rmSync(path.join(home, n), { force: true });
}
