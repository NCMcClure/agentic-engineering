// Copying the kit into a repo, and bringing a copy up to date later, without
// ever writing over something the repo's people changed. The copy's kit.json
// records the hash of each file as it was written: a file that still has that
// hash is untouched and may be replaced; one that does not is theirs.
//
// The kit's 3D tier (three/) is copied only when it is asked for: its figures
// need three.js where they are shown, and a repo that draws in 2D should not
// be handed files it cannot build. Once a copy has it, it is kept up to date
// with the rest. The deck tier (deck/) is the same: copied when asked for,
// since a repo that draws figures and no decks has no use for it, and kept up
// to date once it is there.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MARKER = "kit.json";
const hashOf = (buffer) => createHash("sha256").update(buffer).digest("hex");
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

/** The folder of the kit that draws in 3D, and the packages its files import. */
export const THREE_DIR = "three/";
export const THREE_PACKAGES = ["three", "@react-three/fiber", "@react-three/drei"];
export const isThree = (rel) => rel.startsWith(THREE_DIR);

/** The folder of the kit a web deck is drawn with. Its files import React and the kit alone. */
export const DECK_DIR = "deck/";
export const isDeck = (rel) => rel.startsWith(DECK_DIR);

/**
 * Every file of a kit folder, relative, with forward slashes, the marker left
 * out; `three: false` leaves the 3D tier out too. The deck tier is left out
 * unless `deck: true`: a figure never draws with it, so a count of the kit a
 * figure (or a draft round) needs does not include it.
 */
export function kitFiles(dir, { three = true, deck = false } = {}) {
  return fs.readdirSync(dir, { recursive: true }).map(String)
    .filter((rel) => fs.statSync(path.join(dir, rel)).isFile())
    .map((rel) => rel.split(path.sep).join("/"))
    .filter((rel) => rel !== MARKER && !rel.split("/").some((part) => part.startsWith(".")))
    .filter((rel) => three || !isThree(rel))
    .filter((rel) => deck || !isDeck(rel))
    .sort();
}

/** Does a kit folder hold the 3D tier? */
export const hasThree = (dir) => fs.existsSync(path.join(dir, THREE_DIR, "scene.tsx"));

/** Does a kit folder hold the deck tier? */
export const hasDeck = (dir) => fs.existsSync(path.join(dir, DECK_DIR, "deck.tsx"));

/** Does a figure draw in 3D? It says so by what it imports from the kit. */
export const drawsIn3d = (figureFile) => { try { return /from\s+["']\.\.\/kit\/three\//.test(fs.readFileSync(figureFile, "utf8")); } catch { return false; } };

/** The kit files a figure imports that a kit folder does not hold, as `three/scene`: what will not resolve where it lands. */
export function kitLacks(figureFile, dir) {
  const source = fs.readFileSync(figureFile, "utf8");
  const wanted = [...source.matchAll(/(?:from|import)\s+["']\.\.\/kit\/([^"']+)["']/g)].map((m) => m[1]);
  return [...new Set(wanted)].filter((rel) => !["", ".ts", ".tsx", "/index.ts", "/index.tsx"].some((ext) => {
    try { return fs.statSync(path.join(dir, rel + ext)).isFile(); } catch { return false; }
  })).sort();
}

export const kitVersion = (dir) => readJson(path.join(dir, MARKER))?.version ?? null;

/**
 * What installing `source` over `target` would do, file by file:
 *   add      not there yet
 *   same     already what the plugin ships
 *   update   untouched since it was written, and the plugin's has changed
 *   kept     changed by the repo's people (or never written by the plugin): left alone
 * and `gone`: files an earlier kit wrote, untouched, that the plugin no longer ships.
 * `three` says whether the 3D tier is part of it: true to add it, false to
 * leave it out (and take an untouched copy of it away), left out to keep
 * whatever the copy already has. `deck` says the same of the deck tier.
 */
export function plan(source, target, { three, deck } = {}) {
  const marker = readJson(path.join(target, MARKER));
  const owned = marker?.owned ?? {};
  // The 3D tier goes in when it is asked for, and stays in a copy that was given it.
  const withThree = three ?? Object.keys(owned).some(isThree);
  const withDeck = deck ?? Object.keys(owned).some(isDeck);
  const files = kitFiles(source, { three: withThree, deck: withDeck }).map((rel) => {
    const next = hashOf(fs.readFileSync(path.join(source, rel)));
    const at = path.join(target, rel);
    if (!fs.existsSync(at)) return { rel, action: "add", hash: next };
    const now = hashOf(fs.readFileSync(at));
    if (now === next) return { rel, action: "same", hash: next };
    return { rel, action: owned[rel] === now ? "update" : "kept", hash: next };
  });
  const shipped = new Set(files.map((f) => f.rel));
  const gone = Object.keys(owned).filter((rel) => !shipped.has(rel) && fs.existsSync(path.join(target, rel)) && hashOf(fs.readFileSync(path.join(target, rel))) === owned[rel]).sort();
  return { installed: marker?.version ?? null, version: kitVersion(source), three: withThree, deck: withDeck, files, gone };
}

/** Is a planned install a no-op? */
export const current = (p) => p.installed === p.version && p.gone.length === 0 && p.files.every((f) => f.action === "same" || f.action === "kept");

/** Carry a plan out. Files marked `kept` are never written. Returns the plan. */
export function apply(source, target, p = plan(source, target)) {
  const before = readJson(path.join(target, MARKER))?.owned ?? {};
  const owned = {};
  for (const file of p.files) {
    const to = path.join(target, file.rel);
    if (file.action === "add" || file.action === "update") {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(source, file.rel), to);
    }
    // An edited file stays on record under the hash it was written with, so it stays "kept".
    if (file.action === "kept") { if (before[file.rel]) owned[file.rel] = before[file.rel]; } else owned[file.rel] = file.hash;
  }
  for (const rel of p.gone) fs.rmSync(path.join(target, rel), { force: true });
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, MARKER), JSON.stringify({ version: p.version, owned }, null, 2) + "\n");
  return p;
}
