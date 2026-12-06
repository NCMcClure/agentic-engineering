// The studio's dev server. It runs from the plugin's data folder and serves
// figures that live somewhere else: a repo's figures folder, its scratch
// drafts, and the fixtures shipped with the app. Nothing is copied; each
// figure is imported from where it is.
//
// Env, set by `pt studio`:
//   PT_REPO      the repo being worked on (shown, and the lock's owner)
//   PT_FIGURES   that repo's figures folder
//   PT_DRAFTS    that repo's scratch drafts folder; the lock file lives in it
//   PT_LOCK      another place for the lock: a server started for one job keeps its own
//
// Decks are found under the repo's .agents/narrative/<name>/deck.json, and
// what a deck may bring of its own (bespoke slides, an entry, media) under
// <figures>/decks/<name>/. When the repo is on a design system, the token CSS
// files its pin names are served too: only the folders that hold them join
// the allow list, never the repo itself.
import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = import.meta.dirname;
const repo = process.env.PT_REPO ? path.resolve(process.env.PT_REPO) : "";
const figuresDir = process.env.PT_FIGURES ? path.resolve(process.env.PT_FIGURES) : "";
const draftsDir = process.env.PT_DRAFTS ? path.resolve(process.env.PT_DRAFTS) : "";
const fixturesDir = path.join(root, "fixtures");
// A server started for one job says where its own lock goes; the repo's studio keeps the one in the drafts folder.
const lockFile = process.env.PT_LOCK ? path.resolve(process.env.PT_LOCK) : draftsDir ? path.join(draftsDir, ".studio.lock") : "";

const exists = (p) => { try { return fs.statSync(p); } catch { return null; } };
const folders = (dir) => (exists(dir)?.isDirectory() ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort() : []);
/** A browser import URL for a file outside the server's root. */
const fsUrl = (file) => `/@fs/${file.split(path.sep).join("/").replace(/^\//, "")}`;

/** One figure: a folder holding figure.tsx and model.json. */
function figure(dir, id, kind) {
  const file = path.join(dir, "figure.tsx"), modelFile = path.join(dir, "model.json");
  if (!exists(file)) return null;
  let model = null, problem = null;
  try { model = JSON.parse(fs.readFileSync(modelFile, "utf8")); } catch (e) { problem = exists(modelFile) ? `model.json is not JSON: ${e.message}` : "no model.json"; }
  // A draft says what its view is before it is drawn: the sheet shows that beside the picture.
  let view = null;
  try { view = JSON.parse(fs.readFileSync(path.join(dir, "view.json"), "utf8")); } catch { /* a figure that is not a draft has none */ }
  return { id, kind, dir, url: fsUrl(file), model, problem, view };
}

/** Every figure the studio can show: the repo's, its drafts (round/draft), and the shipped fixtures. */
export function listFigures() {
  const found = [];
  for (const name of folders(figuresDir)) if (name !== "kit") found.push(figure(path.join(figuresDir, name), name, "figure"));
  for (const round of folders(draftsDir)) {
    for (const name of folders(path.join(draftsDir, round))) if (name !== "kit") found.push(figure(path.join(draftsDir, round, name), `${round}/${name}`, "draft"));
  }
  for (const name of folders(fixturesDir)) if (name !== "kit") found.push(figure(path.join(fixturesDir, name), `fixture/${name}`, "fixture"));
  return found.filter(Boolean);
}

// Decks: the plan's deck.json, and what <figures>/decks/<name>/ adds to it.
const NARRATIVE = repo ? path.join(repo, ".agents", "narrative") : "";
const DECK_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const LOOK_NAME = /^[a-z0-9][a-z0-9-]*$/i;
const inside = (dir, file) => { const rel = path.relative(dir, file); return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel); };
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const decksHome = (name) => (figuresDir ? path.join(figuresDir, "decks", name) : "");

/**
 * The design pin's token files, read once as the server starts: the files
 * the deck page loads, the folders that join the allow list, and what could
 * not be used, said in words the shots command prints as notes.
 */
export function pinTokens(repoDir = repo) {
  const out = { files: [], dirs: [], notes: [] };
  if (!repoDir) return out;
  const file = path.join(repoDir, ".agents", "design.json");
  if (!exists(file)) return out;
  let pin;
  try { pin = readJson(file); } catch (e) { out.notes.push(`.agents/design.json is not JSON (${e.message}): the deck is drawn without the design system's tokens`); return out; }
  const tokens = pin && typeof pin === "object" && Array.isArray(pin.tokens) ? pin.tokens : null;
  if (!tokens) { out.notes.push(".agents/design.json names no token files: the deck is drawn without the design system's tokens"); return out; }
  for (const rel of tokens) {
    if (typeof rel !== "string" || !rel.endsWith(".css")) { out.notes.push(`the pin's token file ${JSON.stringify(rel)} is not a .css path: left out`); continue; }
    const full = path.resolve(repoDir, rel), dir = path.dirname(full);
    if (!inside(repoDir, full) || !exists(full)?.isFile()) { out.notes.push(`the pin's token file ${rel} is not in the repo: left out`); continue; }
    // The repo itself never joins the allow list: a token file at its root is left out.
    if (path.resolve(dir) === path.resolve(repoDir)) { out.notes.push(`the pin's token file ${rel} sits at the repo's root, which the studio does not serve: move it into a folder`); continue; }
    out.files.push(full);
    if (!out.dirs.includes(dir)) out.dirs.push(dir);
  }
  return out;
}
const tokens = pinTokens();

/** Every deck in the repo: a folder of .agents/narrative holding deck.json. */
export function listDecks() {
  return folders(NARRATIVE).filter((name) => DECK_NAME.test(name) && exists(path.join(NARRATIVE, name, "deck.json"))).map((name) => {
    let problem = null;
    try { readJson(path.join(NARRATIVE, name, "deck.json")); } catch (e) { problem = `deck.json is not JSON: ${e.message}`; }
    return { name, url: `/deck?name=${name}`, problem };
  });
}

/** One deck, as the deck page needs it: the plan, a candidate look, and the URLs of what draws it. */
function deckOf(name, look) {
  if (!DECK_NAME.test(name ?? "")) return { status: 400, body: { error: `'${name ?? ""}' is not a deck's name` } };
  const file = path.join(NARRATIVE, name, "deck.json");
  if (!exists(file)) return { status: 404, body: { error: `no deck '${name}': .agents/narrative/${name}/deck.json is not there` } };
  let deck;
  try { deck = readJson(file); } catch (e) { return { status: 200, body: { name, deck: null, problem: `deck.json is not JSON: ${e.message}` } }; }
  let candidate = null, lookProblem = null;
  if (look) {
    const lookFile = path.join(draftsDir, "decks", name, "looks", `${look}.json`);
    if (!LOOK_NAME.test(look)) lookProblem = `'${look}' is not a look's name`;
    else try { candidate = readJson(lookFile); } catch (e) { lookProblem = exists(lookFile) ? `looks/${look}.json is not JSON: ${e.message}` : `no look '${look}': looks/${look}.json is not in the deck's scratch folder`; }
  }
  const home = decksHome(name);
  const slidesDir = home ? path.join(home, "slides") : "";
  const slides = Object.fromEntries((exists(slidesDir)?.isDirectory() ? fs.readdirSync(slidesDir) : [])
    .filter((f) => f.endsWith(".tsx")).sort().map((f) => [f.slice(0, -4), fsUrl(path.join(slidesDir, f))]));
  const entry = home && exists(path.join(home, "deck.tsx")) ? fsUrl(path.join(home, "deck.tsx")) : null;
  // The repo's own copy of the deck tier, so bespoke slides and figures share its contexts; the shipped one otherwise.
  const repoKit = figuresDir ? path.join(figuresDir, "kit", "deck", "deck.tsx") : "";
  const kit = fsUrl(repoKit && exists(repoKit) ? repoKit : path.join(fixturesDir, "kit", "deck", "deck.tsx"));
  return { status: 200, body: { name, deck, problem: null, look: candidate, lookProblem, slides, entry, kit, tokens: tokens.files.map(fsUrl), notes: tokens.notes } };
}

const MEDIA_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".avif": "image/avif", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime" };

/**
 * A deck's media file: a path in deck.json, read against the deck's media
 * folder, or against the repo when it is written from the repo's root. Only
 * a file inside the deck's own folder, or the figures folder, is served.
 */
function mediaOf(name, src) {
  if (!DECK_NAME.test(name ?? "") || !src || !figuresDir) return null;
  const home = decksHome(name), media = path.join(home, "media");
  for (const candidate of [path.resolve(media, src), path.resolve(repo || media, src), path.resolve(media, path.basename(src))]) {
    if ((inside(home, candidate) || inside(figuresDir, candidate)) && exists(candidate)?.isFile()) return candidate;
  }
  return null;
}

/** The one folder a deck's media is served from, as a path from the repo's root: what a refusal names. */
function mediaFolder(name) {
  const safe = DECK_NAME.test(name ?? "") ? name : "<name>";
  if (!figuresDir) return `<figures>/decks/${safe}/media`;
  const full = path.join(figuresDir, "decks", safe, "media");
  return (repo && inside(repo, full) ? path.relative(repo, full) : full).split(path.sep).join("/");
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function api() {
  return {
    name: "picture-this-api",
    configureServer(server) {
      server.middlewares.use("/api", (req, res) => {
        const send = (status, body) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); };
        // The studio serves source files; only a page on this machine may ask for them.
        if (!LOCAL.test(req.headers.host ?? "")) return send(403, { error: "local requests only" });
        const url = new URL(req.url, "http://localhost");
        if (url.pathname === "/health") return send(200, { ok: true, app: "picture-this", repo });
        if (url.pathname === "/figures") return send(200, { repo, figures: listFigures(), decks: listDecks() });
        if (url.pathname === "/decks") return send(200, { repo, decks: listDecks() });
        if (url.pathname === "/deck") { const { status, body } = deckOf(url.searchParams.get("name"), url.searchParams.get("look")); return send(status, body); }
        if (url.pathname === "/deck-media") {
          const file = mediaOf(url.searchParams.get("name"), url.searchParams.get("src"));
          if (!file) return send(404, { error: `no media file '${url.searchParams.get("src") ?? ""}' for the deck '${url.searchParams.get("name") ?? ""}': the studio serves a deck's media from ${mediaFolder(url.searchParams.get("name"))}/ only. Copy the file there and name it in deck.json by its path from the repo's root` });
          res.statusCode = 200;
          res.setHeader("content-type", MEDIA_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
          return fs.createReadStream(file).pipe(res);
        }
        return send(404, { error: "no such endpoint" });
      });

      for (const dir of [figuresDir, draftsDir, NARRATIVE]) if (dir && exists(dir)) server.watcher.add(dir);
      const changed = (file) => {
        if (/(^|[\\/])(figure\.tsx|model\.json|view\.json|deck\.json)$/.test(file)) server.ws.send({ type: "custom", event: "pt:changed" });
      };
      server.watcher.on("add", changed).on("unlink", changed).on("change", (file) => { if (/(model|view|deck)\.json$/.test(file)) changed(file); });

      // The lock names the port actually bound, so a second `pt studio` hands
      // back this server's URL instead of starting another.
      const release = () => { try { if (lockFile && JSON.parse(fs.readFileSync(lockFile, "utf8")).pid === process.pid) fs.rmSync(lockFile, { force: true }); } catch { /* gone already */ } };
      server.httpServer?.once("listening", () => {
        const address = server.httpServer.address();
        if (!lockFile || !address || typeof address === "string") return;
        fs.mkdirSync(path.dirname(lockFile), { recursive: true });
        fs.writeFileSync(lockFile, JSON.stringify({ port: address.port, pid: process.pid }) + "\n");
      });
      server.httpServer?.once("close", release);
      process.once("exit", release);
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => { release(); process.exit(0); });
    },
  };
}

export default defineConfig({
  root,
  plugins: [react(), api()],
  // A figure outside this folder would otherwise be compiled under whatever
  // tsconfig.json sits above it, and a config that cannot be read stops the
  // server. Stated here, no tsconfig is looked up at all.
  esbuild: { tsconfigRaw: JSON.stringify({ compilerOptions: { jsx: "react-jsx", target: "es2022", useDefineForClassFields: true } }) },
  // Figures live outside this folder and have no node_modules of their own:
  // React is always this app's copy, and there is only one of it. The same
  // goes for the three packages a 3D figure draws with.
  resolve: { dedupe: ["react", "react-dom", "three", "@react-three/fiber", "@react-three/drei"] },
  // Named here so they are bundled before the first figure asks: a package
  // found late makes Vite reload the page, in the middle of a photograph.
  optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "three", "three/addons/loaders/SVGLoader.js", "@react-three/fiber", "@react-three/drei"] },
  server: {
    host: "127.0.0.1",
    // The token files' own folders join, and only when a pin names them: never the repo's root.
    fs: { strict: true, allow: [root, figuresDir, draftsDir, ...tokens.dirs].filter(Boolean) },
  },
  clearScreen: false,
});
