// A web deck's pictures: pt deck shots, sheet and pdf. The studio, the
// camera and the contact sheet's process are stand-ins here, so what is
// checked is what each command asks of them, the files it writes and the exit
// it gives; the real ones need a browser. What the camera and the studio must
// do for a deck is read off their source.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { SHEET_COLS, SHEET_PER, localUrl, pdf, pinNotes, sheet, shots, stepsOf } from "../../../plugins/agentic-engineering/skills/docs/scripts/commands/deck-shots.mjs";
import { makeContext, run, scratchOf, variantOf } from "../../../plugins/agentic-engineering/skills/docs/scripts/commands/deck.mjs";
import { PtError } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/args.mjs";
import { homeLayout, lockHash, playwrightVersion } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/studio.mjs";
import { REPO, tempDir, tempRepo, write } from "./helpers.mjs";

const DOCS = path.join(REPO, "plugins", "agentic-engineering", "skills", "docs");
const APP = path.join(DOCS, "app");
const LOCKFILE = path.join(APP, "package-lock.json");
const NAME = "q3-pricing";
const SCRATCH = `.agents/picture-this/drafts/decks/${NAME}`;

/** Four slides: a title, points revealed in two steps, a figure held a beat a step, a close. */
function deckJson(edit = () => {}) {
  const deck = {
    schema: 1, plan: NAME, medium: "deck", name: NAME, path: "full", status: "designed", targets: ["web"], delivery: "live", aspect: "16:9", minutes: 10,
    look: { roles: { accent: "#0a7" } },
    slides: [
      { id: "title", beats: [], frame: "title", title: "Why the team tier needs a new price", treatment: "title" },
      { id: "who-stays", beats: ["who-stays"], title: "The teams that stay are the ones on shared billing", treatment: "points", steps: 2, blocks: [{ kind: "points", items: ["Shared billing renews", "Card billing churns"] }] },
      { id: "pipeline", beats: ["support-cost"], title: "Support work queues behind every new seat", treatment: "figure", blocks: [{ kind: "figure", name: "pipeline", beats: ["a", "b", "c"] }] },
      { id: "close", beats: ["the-ask"], title: "Approve the new price at Thursday's review", treatment: "close" },
    ],
  };
  edit(deck);
  return deck;
}

/** A repo holding the deck, a data folder that looks installed, and a stand-in studio and camera. */
function world(t, { installed = true, deck = deckJson() } = {}) {
  const { dir } = tempRepo(t, "pt-deck-shots-");
  const repo = fs.realpathSync.native(dir);
  write(repo, `.agents/narrative/${NAME}/deck.json`, JSON.stringify(deck, null, 2) + "\n");
  const home = tempDir(t, "pt-home-");
  const at = homeLayout(home);
  if (installed) {
    write(at.app, ".install-stamp", lockHash(LOCKFILE) + "\n");
    write(at.browsers, ".install-stamp", playwrightVersion(LOCKFILE) + "\n");
  }
  const w = { repo, home, jobs: [], spawned: [], servers: 0, out: "", err: "" };
  // What the camera measures on a shot, and what it says went wrong: tests set these.
  w.measure = () => ({ slide: "x", step: 0, width: 1280, height: 720, outside: [], clipped: [], overlaps: [], small: [], words: 12 });
  w.fail = () => null;
  w.ctx = {
    ...makeContext({ cwd: repo, env: { PT_HOME: home }, pluginRoot: DOCS, out: (s) => { w.out += s; }, err: (s) => { w.err += s; } }),
    server: async () => { w.servers += 1; return { port: 5180, stop: async () => {} }; },
    capture: async ({ port, shots: asked }) => {
      w.jobs.push({ port, shots: asked });
      const taken = asked.map((s) => {
        const failed = w.fail(s);
        const done = { out: s.out, url: s.url, ok: !failed?.errors?.length, errors: failed?.errors ?? [], console: failed?.console ?? [], width: 1280, height: 720 };
        if (s.measure && done.ok) done.measure = w.measure(s);
        // The picture's bytes are the URL it was taken from, so a test can tell a titled picture from a titles-off one.
        if (done.ok) write(path.dirname(s.out), path.basename(s.out), s.pdf ? "%PDF" : s.url);
        return done;
      });
      return { status: taken.every((d) => d.ok) ? 0 : 1, shots: taken };
    },
    spawn: async (args, options) => { w.spawned.push({ args, options }); write(path.dirname(args[args.indexOf("--out") + 1]), path.basename(args[args.indexOf("--out") + 1]), "png"); return { status: 0, stdout: "{}", stderr: "" }; },
  };
  w.scratch = (rel = "") => path.join(repo, SCRATCH, rel);
  w.json = (rel) => JSON.parse(fs.readFileSync(w.scratch(rel), "utf8"));
  return w;
}
const query = (url) => Object.fromEntries(new URL(url, "http://studio").searchParams);

test("one shot per slide, at the deck's design size, numbered in slide order", async (t) => {
  const w = world(t);
  assert.equal(await shots([NAME], w.ctx), 0, w.out);
  assert.equal(w.jobs.length, 1);
  const asked = w.jobs[0].shots;
  assert.deepEqual(asked.map((s) => path.basename(s.out)), ["01.png", "02.png", "03.png", "04.png"]);
  assert.ok(asked.every((s) => path.dirname(s.out) === w.scratch("web")), "into the scratch folder's web/");
  assert.ok(asked.every((s) => s.selector === "[data-pt-deck-stage]" && s.measure === true));
  assert.deepEqual(asked[0].viewport, { width: 1280, height: 720 });
  assert.deepEqual(asked.map((s) => query(s.url)), ["title", "who-stays", "pipeline", "close"].map((slide) => ({ name: NAME, view: "still", slide, theme: "light" })));
  assert.ok(asked.every((s) => s.url.startsWith("/deck?")));
  const manifest = w.json("shots.json");
  assert.deepEqual([manifest.width, manifest.height, manifest.scale], [1280, 720, 2]);
  assert.deepEqual(manifest.shots.map((s) => [s.n, s.slide, s.file, s.step, s.theme, s.titles]), [
    [1, "title", "web/01.png", 0, "light", true], [2, "who-stays", "web/02.png", 2, "light", true],
    [3, "pipeline", "web/03.png", 2, "light", true], [4, "close", "web/04.png", 0, "light", true],
  ]);
  assert.deepEqual(w.json("checks.web.json").slides.map((c) => [c.file, c.ok, c.words]), [["web/01.png", true, 12], ["web/02.png", true, 12], ["web/03.png", true, 12], ["web/04.png", true, 12]]);
  assert.equal(fs.existsSync(w.scratch("checks.json")), false, "the web's checks have a name of their own, so the .pptx build never writes over them");
  assert.match(w.out, /wrote \.agents\/picture-this\/drafts\/decks\/q3-pricing\/web\/01\.png/);
  assert.match(w.out, /4 shots of q3-pricing, nothing measured out of place/);
});

test("a 4:3 deck is photographed at 1024x768", async (t) => {
  const w = world(t, { deck: deckJson((d) => { d.aspect = "4:3"; }) });
  assert.equal(await shots([NAME], w.ctx), 0);
  assert.deepEqual(w.jobs[0].shots[0].viewport, { width: 1024, height: 768 });
});

test("--slide re-shoots a subset, by id or number, and merges into both files", async (t) => {
  const w = world(t);
  await shots([NAME], w.ctx);
  w.measure = (s) => ({ outside: [], clipped: [], overlaps: [], small: [], words: s.out.endsWith("03.png") ? 30 : 5 });
  assert.equal(await shots([NAME, "--slide", "pipeline", "--slide=1", "--dark"], w.ctx), 0);
  assert.deepEqual(w.jobs[1].shots.map((s) => path.basename(s.out)), ["01.png", "03.png"]);
  const manifest = w.json("shots.json").shots;
  assert.deepEqual(manifest.map((s) => [s.file, s.theme]), [["web/01.png", "dark"], ["web/02.png", "light"], ["web/03.png", "dark"], ["web/04.png", "light"]]);
  assert.deepEqual(w.json("checks.web.json").slides.map((c) => c.words), [5, 12, 30, 12]);
  await assert.rejects(shots([NAME, "--slide", "nope"], w.ctx), (e) => e instanceof PtError && e.code === 2 && /no slide 'nope'.*title, who-stays, pipeline, close/.test(e.message));
});

test("--steps takes one shot per reveal step, the last being the slide fully built", async (t) => {
  const w = world(t);
  assert.equal(stepsOf(deckJson().slides[1]), 2);
  assert.equal(stepsOf(deckJson().slides[2]), 2, "a figure held a beat a step");
  assert.equal(await shots([NAME, "--steps", "--slide", "who-stays"], w.ctx), 0);
  const asked = w.jobs[0].shots;
  assert.deepEqual(asked.map((s) => path.basename(s.out)), ["02-0.png", "02-1.png", "02.png"]);
  assert.deepEqual(asked.map((s) => query(s.url).step), ["0", "1", "2"]);
  assert.deepEqual(w.json("shots.json").shots.map((s) => [s.file, s.step]), [["web/02-0.png", 0], ["web/02-1.png", 1], ["web/02.png", 2]]);
});

test("--dark sets the theme, and a dark look is photographed dark unless told", async (t) => {
  const w = world(t);
  await shots([NAME, "--dark"], w.ctx);
  assert.ok(w.jobs[0].shots.every((s) => query(s.url).theme === "dark" && s.colorScheme === "dark"));
  const v = world(t, { deck: deckJson((d) => { d.look.dark = true; }) });
  await shots([NAME], v.ctx);
  assert.ok(v.jobs[0].shots.every((s) => query(s.url).theme === "dark"));
});

test("--no-titles and --look reach the deck page's query, and each variant has a folder and files of its own", async (t) => {
  const w = world(t);
  write(w.repo, `${SCRATCH}/looks/warm.json`, JSON.stringify({ roles: { accent: "#c60" } }));
  assert.equal(await shots([NAME], w.ctx), 0);
  assert.equal(await shots([NAME, "--no-titles", "--look", "warm"], w.ctx), 0);
  assert.ok(w.jobs[1].shots.every((s) => query(s.url).titles === "0" && query(s.url).look === "warm"));
  assert.ok(w.jobs[1].shots.every((s) => path.dirname(s.out) === w.scratch("web.warm.no-titles")));
  assert.ok(w.json("shots.warm.no-titles.json").shots.every((s) => s.titles === false && s.look === "warm" && s.file.startsWith("web.warm.no-titles/")));
  assert.equal(w.json("checks.web.warm.no-titles.json").slides.length, 4);
  assert.equal(await shots([NAME, "--look", "warm", "--slide", "1"], w.ctx), 0);
  assert.deepEqual(w.json("shots.warm.json").shots.map((s) => [s.file, s.look, s.titles]), [["web.warm/01.png", "warm", true]]);
  assert.equal(await shots([NAME, "--no-titles"], w.ctx), 0);
  assert.deepEqual(fs.readdirSync(w.scratch("web.no-titles")).sort(), ["01.png", "02.png", "03.png", "04.png"]);
  // The deck as it is was not touched by any of them.
  assert.ok(w.json("shots.json").shots.every((s) => s.titles === true && s.look === null && s.file.startsWith("web/")));
  assert.doesNotMatch(fs.readFileSync(w.scratch("web/01.png"), "utf8"), /titles=0|look=/);
  assert.deepEqual([variantOf(), variantOf({ look: "warm" }), variantOf({ titles: false }), variantOf({ look: "warm", titles: false })], ["", ".warm", ".no-titles", ".warm.no-titles"]);
  assert.equal(path.basename(scratchOf({ scratch: "/s" }, ".warm").web), "web.warm");
  await assert.rejects(shots([NAME, "--look", "cold"], w.ctx), (e) => e.code === 2 && /no look 'cold'/.test(e.message));
  await assert.rejects(shots([NAME, "--look", "../x"], w.ctx), (e) => e.code === 2 && /not a look's name/.test(e.message));
  write(w.repo, `${SCRATCH}/looks/no-titles.json`, "{}");
  await assert.rejects(shots([NAME, "--look", "no-titles"], w.ctx), (e) => e.code === 2 && /'no-titles' is the titles-off run's own name/.test(e.message));
});

test("a deck that shrinks between shoots: a full run replaces the whole set, pictures and both files", async (t) => {
  const w = world(t);
  assert.equal(await shots([NAME, "--steps"], w.ctx), 0);
  assert.ok(fs.existsSync(w.scratch("web/02-0.png")) && fs.existsSync(w.scratch("web/04.png")));
  write(w.repo, `${SCRATCH}/web/keep.txt`, "not a slide picture");
  // The figure slide is deleted, so the close moves up to slide 3.
  write(w.repo, `.agents/narrative/${NAME}/deck.json`, JSON.stringify(deckJson((d) => { d.slides.splice(2, 1); })));
  assert.equal(await shots([NAME], w.ctx), 0);
  assert.deepEqual(fs.readdirSync(w.scratch("web")).sort(), ["01.png", "02.png", "03.png", "keep.txt"], "the fourth picture and the old step pictures are gone, and nothing else is");
  assert.deepEqual(w.json("shots.json").shots.map((s) => [s.file, s.slide]), [["web/01.png", "title"], ["web/02.png", "who-stays"], ["web/03.png", "close"]]);
  assert.deepEqual(w.json("checks.web.json").slides.map((c) => c.file), ["web/01.png", "web/02.png", "web/03.png"]);
  assert.equal(await sheet([NAME], w.ctx), 0);
  const laid = w.spawned[0].args;
  assert.deepEqual(laid.slice(3, laid.indexOf("--cols")).map((f) => path.basename(f)), ["01.png", "02.png", "03.png"], "the sheet lays out three panels, not four");
  // A --slide run still merges into what is there.
  assert.equal(await shots([NAME, "--slide", "2", "--steps"], w.ctx), 0);
  assert.deepEqual(w.json("shots.json").shots.map((s) => s.file), ["web/01.png", "web/02-0.png", "web/02-1.png", "web/02.png", "web/03.png"]);
});

test("a titled re-shoot after a titles-off run: neither run's pictures or entries read as the other's", async (t) => {
  const w = world(t);
  assert.equal(await shots([NAME, "--no-titles"], w.ctx), 0);
  assert.equal(fs.existsSync(w.scratch("web")), false, "a titles-off run writes nothing where the titled pictures go");
  assert.equal(fs.existsSync(w.scratch("shots.json")), false);
  assert.equal(await shots([NAME, "--slide", "2"], w.ctx), 0);
  assert.deepEqual(w.json("shots.json").shots.map((s) => [s.file, s.titles]), [["web/02.png", true]], "no stale titles-off entry is merged into the titled set");
  assert.equal(await shots([NAME], w.ctx), 0);
  assert.ok(w.json("shots.json").shots.every((s) => s.titles === true));
  for (const f of fs.readdirSync(w.scratch("web"))) assert.doesNotMatch(fs.readFileSync(w.scratch(`web/${f}`), "utf8"), /titles=0/, `web/${f} is a titled picture`);
  for (const f of fs.readdirSync(w.scratch("web.no-titles"))) assert.match(fs.readFileSync(w.scratch(`web.no-titles/${f}`), "utf8"), /titles=0/, `web.no-titles/${f}`);
  assert.ok(w.json("shots.no-titles.json").shots.every((s) => s.titles === false));
});

test("a slide that fails to draw leaves no old picture of itself behind", async (t) => {
  const w = world(t);
  assert.equal(await shots([NAME], w.ctx), 0);
  w.fail = (s) => (s.out.endsWith("03.png") ? { errors: ["no figure 'pipeline'"] } : null);
  assert.equal(await shots([NAME, "--slide", "3"], w.ctx), 1);
  assert.equal(fs.existsSync(w.scratch("web/03.png")), false, "the picture from before is not left to pass as this run's");
  assert.deepEqual(w.json("shots.json").shots.map((s) => s.file), ["web/01.png", "web/02.png", "web/04.png"]);
});

test("a measured finding is exit 1 and is written to checks.json", async (t) => {
  const w = world(t);
  w.measure = (s) => (s.out.endsWith("02.png")
    ? { outside: [{ region: "points", tag: "li", text: "Card billing churns", box: { x: 0, y: 700, width: 600, height: 60 } }], clipped: [], overlaps: [{ a: "title", b: "points", area: 1200 }], small: [{ region: "points", tag: "li", text: "tiny", size: 12, box: {} }], words: 20 }
    : { outside: [], clipped: [], overlaps: [], small: [], words: 8 });
  assert.equal(await shots([NAME], w.ctx), 1);
  const slide = w.json("checks.web.json").slides.find((c) => c.slide === "who-stays");
  assert.equal(slide.ok, false);
  assert.equal(slide.outside.length, 1);
  assert.deepEqual(slide.overlaps, [{ a: "title", b: "points", area: 1200 }]);
  assert.equal(slide.small[0].size, 12);
  assert.match(w.out, /finding: web\/02\.png \(who-stays\): 1 past the stage's edge: points "Card billing churns"/);
  assert.match(w.out, /finding: web\/02\.png \(who-stays\): 1 overlapping regions: title and points/);
  assert.match(w.out, /finding: web\/02\.png \(who-stays\): 1 text under the size floor: points "tiny" at 12px/);
  assert.match(w.out, /1 of 4 shots of q3-pricing need a look: checks\.web\.json has each/);
});

test("a draw error or a console error is exit 1, and the failed shot leaves the manifest", async (t) => {
  const w = world(t);
  w.fail = (s) => (s.out.endsWith("03.png") ? { errors: ["no figure 'pipeline': the deck's figures do not name it"] } : null);
  assert.equal(await shots([NAME], w.ctx), 1);
  assert.match(w.out, /error: web\/03\.png \(pipeline\): no figure 'pipeline'/);
  assert.deepEqual(w.json("shots.json").shots.map((s) => s.file), ["web/01.png", "web/02.png", "web/04.png"]);
  assert.deepEqual(w.json("checks.web.json").slides.find((c) => c.slide === "pipeline").errors, ["no figure 'pipeline': the deck's figures do not name it"]);
  const v = world(t);
  v.fail = (s) => (s.out.endsWith("01.png") ? { console: ["Warning: something broke"] } : null);
  // The camera took the picture but the page complained: still a failure.
  v.ctx.capture = async ({ shots: asked }) => ({ status: 0, shots: asked.map((s) => ({ out: s.out, ok: true, errors: [], console: s.out.endsWith("01.png") ? ["boom"] : [], measure: v.measure(s) })) });
  assert.equal(await shots([NAME], v.ctx), 1);
  assert.match(v.out, /console: web\/01\.png \(title\): boom/);
});

test("--url photographs a deck in a person's own app on this machine, and refuses any other host", async (t) => {
  const w = world(t);
  assert.equal(await shots([NAME, "--url", "http://localhost:3000/talk?x=1", "--slide", "close"], w.ctx), 0);
  assert.equal(w.servers, 0, "no studio server is started for it");
  const [shot] = w.jobs[0].shots;
  const u = new URL(shot.url);
  assert.deepEqual([u.host, u.pathname, u.searchParams.get("x"), u.searchParams.get("view"), u.searchParams.get("slide"), u.searchParams.has("name")], ["localhost:3000", "/talk", "1", "still", "close", false]);
  for (const ok of ["http://127.0.0.1:5173/", "http://[::1]:8080/deck"]) assert.equal(localUrl(ok).protocol, "http:");
  for (const bad of ["https://example.com/deck", "http://192.168.1.4:3000/", "file:///tmp/deck.html", "localhost:3000"]) {
    await assert.rejects(shots([NAME, "--url", bad], w.ctx), (e) => e instanceof PtError && e.code === 2, bad);
  }
  assert.equal(w.jobs.length, 1, "nothing photographed for a refused URL");
});

test("--url shoots the first slide alone first, and stops with one clear message when no deck answers there", async (t) => {
  const w = world(t);
  w.fail = () => ({ errors: ["page.waitForFunction: Timeout 90000ms exceeded."] });
  await assert.rejects(shots([NAME, "--url", "http://localhost:3000/talk"], w.ctx), (e) => e instanceof PtError && e.code === 1
    && /--url http:\/\/localhost:3000\/talk: no deck said it was ready there/.test(e.message) && /The other 3 slides were not tried/.test(e.message));
  assert.deepEqual(w.jobs.map((j) => j.shots.length), [1], "one slide's wait, not one for every slide");
  assert.equal(fs.existsSync(w.scratch("shots.json")), false, "nothing is recorded of a run that photographed nothing");
  // A deck that answers: the first slide, then the rest, and one set of files.
  const v = world(t);
  assert.equal(await shots([NAME, "--url", "http://localhost:3000/talk"], v.ctx), 0, v.out);
  assert.deepEqual(v.jobs.map((j) => j.shots.length), [1, 3]);
  assert.deepEqual(v.json("shots.json").shots.map((s) => s.file), ["web/01.png", "web/02.png", "web/03.png", "web/04.png"]);
  // An error that is not a wait running out is a finding of that slide, and the rest are still tried.
  const u = world(t);
  u.fail = (s) => (s.out.endsWith("01.png") ? { errors: ["no slide 'title': name one by its id"] } : null);
  assert.equal(await shots([NAME, "--url", "http://localhost:3000/talk"], u.ctx), 1);
  assert.deepEqual(u.jobs.map((j) => j.shots.length), [1, 3]);
});

test("--url with --look or --no-titles records what was asked, and says the mounted page must honour it", async (t) => {
  const w = world(t);
  write(w.repo, `${SCRATCH}/looks/warm.json`, "{}");
  assert.equal(await shots([NAME, "--url", "http://localhost:3000/talk", "--look", "warm", "--no-titles", "--slide", "close"], w.ctx), 0, w.out);
  assert.match(w.out, /^note: --look and --no-titles are honoured by the studio's page: the page at http:\/\/localhost:3000\/talk has to read look and titles=0 from its query itself/m);
  const [entry] = w.json("shots.warm.no-titles.json").shots;
  assert.deepEqual(entry.asked, { look: "warm", titles: false });
  assert.equal(Object.hasOwn(entry, "titles") || Object.hasOwn(entry, "look"), false, "asked, never asserted: nothing here saw the page apply them");
  assert.equal(entry.url, "http://localhost:3000/talk");
  const v = world(t);
  assert.equal(await shots([NAME, "--url", "http://localhost:3000/talk", "--slide", "close"], v.ctx), 0);
  assert.doesNotMatch(v.out, /^note: --look/m);
});

test("not installed is exit 2, and the message says to show what setup downloads before any yes", async (t) => {
  const w = world(t, { installed: false });
  for (const fn of [shots, pdf]) {
    await assert.rejects(fn([NAME], w.ctx), (e) => e instanceof PtError && e.code === 2 && e.message === "the studio is not installed: run `pt setup` to see what it downloads, then `pt setup --yes` only on the person's yes");
  }
  assert.equal(w.jobs.length, 0);
});

test("a camera that cannot run is exit 2", async (t) => {
  const w = world(t);
  w.ctx.capture = async () => ({ status: 2, shots: [] });
  await assert.rejects(shots([NAME], w.ctx), (e) => e.code === 2 && /the camera could not run/.test(e.message));
});

test("sheet spawns the design area's contact sheet twelve slides at a time", async (t) => {
  const w = world(t);
  for (let n = 1; n <= 14; n++) write(w.scratch("web"), `${String(n).padStart(2, "0")}.png`, "png");
  write(w.scratch("web"), "02-0.png", "a step, not a slide");
  assert.equal(await sheet([NAME], w.ctx), 0);
  assert.equal(w.spawned.length, 2);
  const [first, second] = w.spawned.map((s) => s.args);
  assert.equal(path.relative(DOCS, first[0]), path.join("..", "design", "scripts", "pl.mjs"));
  assert.deepEqual(first.slice(1, 3), ["sheet", "contact"]);
  const files = (args) => args.slice(3, args.indexOf("--cols")).map((f) => path.basename(f));
  assert.deepEqual(files(first), Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(2, "0")}.png`));
  assert.deepEqual(files(second), ["13.png", "14.png"]);
  assert.deepEqual(first.slice(first.indexOf("--cols"), first.indexOf("--cols") + 2), ["--cols", String(SHEET_COLS)]);
  assert.deepEqual([first[first.indexOf("--out") + 1], second[second.indexOf("--out") + 1]], [w.scratch("sheets/web/contact-1.png"), w.scratch("sheets/web/contact-2.png")]);
  assert.equal(SHEET_PER, 12);
  assert.match(w.out, /14 slides on 2 sheets, 12 to a page/);
});

test("sheet --target pptx reads render/, takes --per and --cols, and says when there is nothing to lay out", async (t) => {
  const w = world(t);
  await assert.rejects(sheet([NAME], w.ctx), (e) => e.code === 2 && /no slide pictures in .*web: run deck shots q3-pricing first/.test(e.message));
  for (const f of ["page-1.png", "page-2.png", "page-3.png"]) write(w.scratch("render"), f, "png");
  assert.equal(await sheet([NAME, "--target", "pptx", "--per", "2", "--cols", "2"], w.ctx), 0);
  assert.equal(w.spawned.length, 2);
  assert.ok(w.spawned.every((s) => s.args.includes("--cols") && s.args[s.args.indexOf("--cols") + 1] === "2"));
  assert.equal(w.spawned[1].args[w.spawned[1].args.indexOf("--out") + 1], w.scratch("sheets/pptx/contact-2.png"));
  await assert.rejects(sheet([NAME, "--target", "keynote"], w.ctx), (e) => e.code === 2);
});

test("sheet takes --look and --no-titles, reads the matching folder, and writes a folder of sheets of its own", async (t) => {
  const w = world(t);
  for (const n of ["01", "02"]) { write(w.scratch("web"), `${n}.png`, "titled"); write(w.scratch("web.no-titles"), `${n}.png`, "bare"); write(w.scratch("render.warm"), `${n}.png`, "warm"); }
  assert.equal(await sheet([NAME, "--no-titles"], w.ctx), 0);
  const args = w.spawned[0].args;
  assert.deepEqual(args.slice(3, args.indexOf("--cols")), [w.scratch("web.no-titles/01.png"), w.scratch("web.no-titles/02.png")]);
  assert.equal(args[args.indexOf("--out") + 1], w.scratch("sheets/web.no-titles/contact-1.png"));
  assert.match(w.out, /wrote \.agents\/picture-this\/drafts\/decks\/q3-pricing\/sheets\/web\.no-titles\/contact-1\.png/);
  assert.equal(await sheet([NAME, "--target", "pptx", "--look", "warm"], w.ctx), 0);
  assert.equal(w.spawned[1].args[w.spawned[1].args.indexOf("--out") + 1], w.scratch("sheets/pptx.warm/contact-1.png"));
  await assert.rejects(sheet([NAME, "--look", "warm"], w.ctx), (e) => e.code === 2 && /no slide pictures in .*web\.warm: run deck shots q3-pricing --look warm first/.test(e.message));
  await assert.rejects(sheet([NAME, "--target", "pptx", "--no-titles"], w.ctx), (e) => e.code === 2 && /render\.no-titles: run deck render q3-pricing --no-titles first/.test(e.message));
});

test("pdf sends one pdf shot of the print view, into the deck's out/ folder", async (t) => {
  const w = world(t);
  assert.equal(await pdf([NAME], w.ctx), 0, w.out);
  assert.equal(w.jobs.length, 1);
  const [shot] = w.jobs[0].shots;
  assert.equal(w.jobs[0].shots.length, 1);
  assert.deepEqual(query(shot.url), { name: NAME, view: "print", theme: "light" });
  assert.deepEqual(shot.pdf, { width: 1280, height: 720 });
  assert.equal(shot.out, path.join(w.repo, ".agents", "narrative", NAME, "out", `${NAME}.pdf`));
  assert.equal(shot.selector, "[data-pt-deck]");
  assert.match(w.out, /wrote \.agents\/narrative\/q3-pricing\/out\/q3-pricing\.pdf: 4 slides, one a page/);
  assert.equal(await pdf([NAME, "--notes", "--out", "talk.pdf"], w.ctx), 0);
  const notes = w.jobs[1].shots[0];
  assert.equal(query(notes.url).view, "notes");
  assert.equal(notes.out, path.join(w.repo, "talk.pdf"));
});

test("the dispatcher reaches the three subcommands", async (t) => {
  const w = world(t);
  for (const sub of ["shots", "sheet", "pdf"]) {
    let out = "";
    assert.equal(await run([sub, "--help"], { cwd: w.repo, out: (s) => { out += s; } }), 0);
    assert.match(out, new RegExp(`deck ${sub} <name>`));
  }
});

// What a browser run relies on, read off the source: there is no browser here.
const source = (rel) => fs.readFileSync(path.join(APP, rel), "utf8");

test("the camera waits for every deck, settles a deck-only page, and still handles a figure-only page as before", () => {
  const capture = source("capture.mjs");
  const settled = capture.slice(capture.indexOf("const settled"), capture.indexOf("};", capture.indexOf("const settled")) + 2);
  assert.match(settled, /\[data-pt-deck\]/);
  assert.match(settled, /data-pt-deck-ready/);
  // Run the clause against stand-in pages: the same function the camera hands the browser.
  const settle = new Function("document", `${settled}; return settled();`);
  const el = (attrs, children = []) => ({ hasAttribute: (a) => Object.hasOwn(attrs, a), getAttribute: (a) => attrs[a] ?? null, querySelectorAll: () => children, querySelector: () => children[0] ?? null });
  const page = ({ error = false, stages = [], decks = [], figures = [] }) => ({
    querySelector: () => (error ? {} : null),
    querySelectorAll: (sel) => (sel === "[data-pt-stage]" ? stages : sel === "[data-pt-deck]" ? decks : sel === "[data-pt-figure]" ? figures : []),
  });
  const ready = el({ "data-pt-ready": "1" }), waiting = el({});
  const painted = el({ "data-pt-ready": "2" }, [el({ "data-pt-paints": "2" })]), unpainted = el({ "data-pt-ready": "2" }, [el({ "data-pt-paints": "1" })]);
  // A figure-only page, exactly as before.
  assert.equal(settle(page({})), false, "nothing on the page yet");
  assert.equal(settle(page({ stages: [ready, painted] })), true);
  assert.equal(settle(page({ stages: [ready, waiting] })), false);
  assert.equal(settle(page({ stages: [unpainted] })), false);
  assert.equal(settle(page({ error: true })), true);
  // A deck.
  const deckReady = el({ "data-pt-deck-ready": "title:0:still" }), deckWaiting = el({});
  assert.equal(settle(page({ decks: [deckReady] })), true, "a deck with no figure and no stage settles on the deck");
  // A figure block's wrapper is drawn at once and its stage arrives when the figure's module has loaded.
  assert.equal(settle(page({ decks: [deckReady], figures: [el({ "data-pt-figure": "pipeline" })] })), false, "a figure wrapper with no stage yet holds the camera, whatever the deck says");
  assert.equal(settle(page({ decks: [deckReady], figures: [el({ "data-pt-figure": "pipeline" }, [ready])], stages: [ready] })), true);
  assert.equal(settle(page({ decks: [deckReady], figures: [el({ "data-pt-figure": "pipeline" }, [waiting])], stages: [waiting] })), false);
  assert.equal(settle(page({ error: true, decks: [deckWaiting], figures: [el({ "data-pt-figure": "pipeline" })] })), true, "a figure that failed to load is an error, reported at once");
  assert.equal(settle(page({ decks: [deckWaiting] })), false);
  assert.equal(settle(page({ decks: [deckWaiting], stages: [ready] })), false, "a ready figure does not settle a deck that is not");
  assert.equal(settle(page({ decks: [deckReady], stages: [waiting] })), false);
  assert.equal(settle(page({ decks: [deckReady], stages: [ready] })), true);
  assert.match(capture, /shot\.measure\)[^\n]*__ptDeck\?\.measure\(\)/);
  assert.match(capture, /page\.pdf\(\{[^}]*printBackground: true[^}]*preferCSSPageSize: true/);
});

test("the studio lists decks from .agents/narrative and never serves the repo's root", () => {
  const vite = source("vite.config.mjs");
  assert.match(vite, /path\.join\(repo, "\.agents", "narrative"\)/);
  assert.match(vite, /"deck\.json"/);
  assert.match(vite, /url\.pathname === "\/decks"/);
  const allow = vite.match(/allow: \[([^\]]*)\]/)[1];
  assert.deepEqual(allow.split(",").map((s) => s.trim()), ["root", "figuresDir", "draftsDir", "...tokens.dirs"]);
  assert.doesNotMatch(allow, /\brepo\b/, "the repo itself never joins the allow list");
  // A token file at the repo's root is left out, so its folder (the repo) is never pushed.
  assert.match(vite, /path\.resolve\(dir\) === path\.resolve\(repoDir\)\) \{ out\.notes\.push/);
  const main = fs.readFileSync(path.join(APP, "src", "main.tsx"), "utf8");
  assert.match(main, /page === "deck"/);
  assert.match(main, /Decks/);
  const page = fs.readFileSync(path.join(APP, "src", "deck.tsx"), "utf8");
  for (const param of ['query.get("name")', 'query.get("look")', 'query.get("titles")']) assert.ok(page.includes(param), param);
  // A media path the studio will not serve is refused with the folder it does serve from.
  assert.match(vite, /send\(404, \{ error: `no media file[^`]*the studio serves a deck's media from \$\{[^}]+\}\/ only/);
  // A bespoke slide or figure named like a property every object has is not looked up on the prototype.
  assert.match(page, /Object\.hasOwn\(loaded\.figures, figureName\)/);
});

test("the notes a pin gives: what the studio cannot serve, said in words, and nothing when the repo is not pinned", (t) => {
  const { dir } = tempRepo(t, "pin-notes-");
  const repo = fs.realpathSync.native(dir);
  assert.deepEqual(pinNotes(repo), []);
  write(repo, ".agents/design.json", "{ not json");
  assert.match(pinNotes(repo)[0], /\.agents\/design\.json is not JSON: .*: the deck is drawn without the design system's tokens/);
  write(repo, ".agents/design.json", JSON.stringify({ system: "house" }));
  assert.deepEqual(pinNotes(repo), [".agents/design.json names no token files: the deck is drawn without the design system's tokens"]);
  write(repo, "src/tokens.css", ":root{}");
  write(repo, "root.css", ":root{}");
  write(repo, ".agents/design.json", JSON.stringify({ tokens: ["src/tokens.css", "root.css", "src/missing.css", "../out.css", "tokens.json", 3] }));
  assert.deepEqual(pinNotes(repo), [
    "the pin's token file root.css sits at the repo's root, which the studio does not serve: move it into a folder",
    "the pin's token file src/missing.css is not in the repo: left out",
    "the pin's token file ../out.css is not in the repo: left out",
    "the pin's token file \"tokens.json\" is not a .css path: left out",
    "the pin's token file 3 is not a .css path: left out",
  ]);
});

test("a deck whose aspect is a name every object inherits is photographed at 16:9, not crashed on", async (t) => {
  const w = world(t, { deck: deckJson((d) => { d.aspect = "toString"; }) });
  assert.equal(await shots([NAME, "--slide", "1"], w.ctx), 0);
  assert.deepEqual(w.jobs[0].shots[0].viewport, { width: 1280, height: 720 });
});

test("a candidate look's dark is the theme it is photographed in: the look is merged before the theme is chosen", async (t) => {
  const w = world(t);
  write(w.repo, `${SCRATCH}/looks/night.json`, JSON.stringify({ dark: true }));
  assert.equal(await shots([NAME, "--look", "night"], w.ctx), 0, w.out);
  assert.ok(w.jobs[0].shots.every((s) => query(s.url).theme === "dark" && s.colorScheme === "dark"), "a dark candidate over a light deck is taken dark");
  assert.ok(w.json("shots.night.json").shots.every((s) => s.theme === "dark"));
  const v = world(t, { deck: deckJson((d) => { d.look.dark = true; }) });
  write(v.repo, `${SCRATCH}/looks/day.json`, JSON.stringify({ dark: false }));
  write(v.repo, `${SCRATCH}/looks/warm.json`, JSON.stringify({ roles: { accent: "#c60" } }));
  await shots([NAME, "--look", "day"], v.ctx);
  assert.ok(v.jobs[0].shots.every((s) => query(s.url).theme === "light"), "a light candidate over a dark deck is taken light");
  await shots([NAME, "--look", "warm"], v.ctx);
  assert.ok(v.jobs[1].shots.every((s) => query(s.url).theme === "dark"), "a candidate that says nothing keeps the deck's own");
  await shots([NAME, "--look", "day", "--dark"], v.ctx);
  assert.ok(v.jobs[2].shots.every((s) => query(s.url).theme === "dark"), "--dark still wins");
});

test("in a pinned repo deck shots says what the system gives the look and what fell back, and the studio page lays the system under the deck's own look", async (t) => {
  const w = world(t);
  write(w.repo, ".agents/design.json", JSON.stringify({ schema: 1, system: "tidewater", tokens: ["src/styles/tokens.css"] }));
  write(w.repo, "src/styles/tokens.css", ":root { --tide-paper: #e9f1ee; --tide-ink: #0f2a3d; --tide-accent: #0a7d6c; --tide-font-sans: \"Avenir Next\", sans-serif; }\n");
  assert.equal(await shots([NAME, "--slide", "1"], w.ctx), 0, w.out);
  assert.match(w.out, /^note: the deck's look is tidewater's: bg from --tide-paper, ink from --tide-ink, accent from --tide-accent, body from --tide-font-sans$/m);
  assert.match(w.out, /^note: tidewater's tokens name no surface, ink-2, ink-3, rule, line, accent-ink, accent-soft: each is mixed from the roles they do name/m);
  assert.match(w.out, /^note: tidewater's tokens name no mono, display: mono is ui-monospace, .*display is the body role, not the kit's own/m);
  assert.ok(w.json("shots.json").notes.some((n) => /the deck's look is tidewater's/.test(n)), "and shots.json keeps the notes");
  const unpinned = world(t);
  await shots([NAME, "--slide", "1"], unpinned.ctx);
  assert.doesNotMatch(unpinned.out, /the deck's look is/);
  // The page: the system's roles first, the deck's own look over them, the candidate over that.
  const page = fs.readFileSync(path.join(APP, "src", "deck.tsx"), "utf8");
  assert.match(page, /import \{ fontFacesIn, systemRoles, tokensIn \} from "\.\/system-look\.mjs";/);
  assert.match(page, /roles: \{ \.\.\.system, \.\.\.\(merged\?\.roles \?\? \{\}\) \}/);
  assert.match(page, /if \(!Object\.keys\(tokenText\)\.length\) return merged;/, "no pin, no system: the kit's own look");
  assert.match(page, /import\(\/\* @vite-ignore \*\/ `\$\{css\}\?raw`\)/, "the roles are read from the same token files the page loads");
});
