// The design area's routes, read as an agent reads them: the look routes and
// the three that hold a front end to a design system. Each has a name that
// matches its folder, a route's keys only, and a description that says when;
// the design-system routes reach design.mjs from the area's directory, pass
// the data directory the area names, and send no one to a command that the
// script does not have. The video route drives pl.mjs camera, cut and study,
// and is held to the commands those have, its seven references, and its
// three stops; every camera and cut command the route and its references
// write out is run as written, in a repo made here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { area, routeBasics } from "./area-routes.mjs";
import { PL, runNode, tempDir, write } from "./design-fixtures.mjs";
import { accept, skeleton } from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";

const AREA = area("design");
const SYSTEM = ["adopt", "check", "system"];
const SCRIPT = fs.readFileSync(path.join(AREA.dir, "scripts", "design.mjs"), "utf8");
const COMMANDS = ["profile", "manifest", "rules", "catalog", "pin", "status"];

test("design routes: the look routes and the three for a design system, and who starts each", () => {
  assert.deepEqual(AREA.routes.map((r) => r.name), ["adopt", "audio", "calibrate", "check", "define-success", "first-use", "iterate", "journey", "judge", "motion", "probe", "shot-harness", "system", "video"]);
  assert.deepEqual(Object.keys(AREA.door.routes).slice(-3), ["system", "adopt", "check"]);
  assert.deepEqual(AREA.routes.map((r) => r.name).filter((name) => AREA.starts(name) === "person"), ["shot-harness", "system"], "the person picks their system and sets up shots; an agent adopts and checks");
  assert.equal(AREA.door.default, "define-success");
  assert.match(AREA.door.lead, /a web front end held to the person's design system/);
});

routeBasics(test, AREA, { only: [...SYSTEM, "journey", "first-use"], cap: 400 });

for (const name of SYSTEM) {
  const route = AREA.route(name);
  test(`design routes: ${name} runs design.mjs from the area's directory, with the area's data directory, and only commands it has`, () => {
    assert.match(route.text, /`W` below is `\.\.\/\.\.` from the directory this file is in/);
    assert.match(route.text, /`D` below is the data directory the design area names when it loads/);
    const calls = [...route.text.matchAll(/node "W\/scripts\/design\.mjs" ([a-z]+)([^`\n]*)/g)];
    assert.ok(calls.length > 0, "it runs the script");
    for (const [, command, rest] of calls) {
      assert.ok(COMMANDS.includes(command), command);
      assert.match(SCRIPT, new RegExp(`command === "${command}"`), command);
      assert.match(rest, /--data "D"/, `${command}${rest}`);
    }
  });
}

test("design routes: adopt asks before it installs, records a no, and reports findings as a list to fix", () => {
  const text = AREA.route("adopt").text;
  assert.match(text, /\*\*ask first\*\*: it writes files into the repo and may need their login/);
  assert.match(text, /git config --local agentic-engineering\.design off/);
  assert.match(text, /not a failure of adoption/);
  assert.match(text, /\/agentic-engineering:design check/);
});

test("design routes: check installs a missing component from the system, sends a new look to the system, and allows only on a yes", () => {
  const text = AREA.route("check").text;
  assert.match(text, /install it with the manifest's `install\.item`[\s\S]*Never hand-roll one/);
  assert.match(text, /a new variant in the system, not a restyle where it is used/);
  assert.match(text, /## Step 4: Allow only on a yes/);
});

// ---- the video route --------------------------------------------------------------------------

const VIDEO = AREA.route("video");
const VIDEO_REFS = fs.readdirSync(path.join(VIDEO.dir, "references")).sort();
const scriptsDir = path.join(AREA.dir, "scripts");
const source = (...parts) => fs.readFileSync(path.join(scriptsDir, ...parts), "utf8");
/** The keys of the object literal a line of source assigns to `name`. */
const keysOf = (text, name) => [...text.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n?\\};`))[1].matchAll(/(?:^|[,{\n])\s*"?([a-z][a-z-]*)"?\s*:/g)].map((m) => m[1]);

test("design routes: video names its directories, its data directory and its command the way the area's routes do", () => {
  assert.equal(VIDEO.fields.name, "video");
  assert.match(VIDEO.fields.description, /^Use to make a video or a clip: /);
  assert.ok(VIDEO.fields.description.length <= 400, `${VIDEO.fields.description.length} characters`);
  assert.equal(VIDEO.fields["argument-hint"], "[<plan> | study <clip>]");
  assert.match(VIDEO.text, /`W` below is `\.\.\/\.\.` from the directory this file is in/);
  assert.match(VIDEO.text, /`L` below is `\.\.\/\.\.\/\.\.\/\.\.\/lib` from the directory this file is in/);
  assert.match(VIDEO.text, /`D` below is the data directory the design area names when it loads/);
  assert.match(VIDEO.text, /`P` below is `node "W\/scripts\/pl\.mjs"`/);
  assert.ok(fs.existsSync(path.join(VIDEO.dir, "..", "..", "..", "..", "lib", "narrative-plan.mjs")), "L holds the plan checker");
  assert.equal(AREA.door.routes.video.cue, "a film or clip to plan, shoot, and cut, or a move to study");
  assert.equal(AREA.starts("video"), "anyone", "an agent takes it when a video is asked for");
  for (const [, rest] of VIDEO.text.matchAll(/camera (?:save|pin) ([^`\n]*)/g)) if (/--(?:data|root)/.test(rest)) assert.match(rest, /--data "D"/, rest);
});

test("design routes: every pl.mjs command the video route names is one the CLI has, and every camera and cut subcommand too", () => {
  const commands = keysOf(source("pl.mjs"), "COMMANDS");
  const camera = keysOf(source("commands", "camera.mjs"), "SUBCOMMANDS"), cut = keysOf(source("commands", "cut.mjs"), "SUB");
  assert.ok(commands.length > 15 && camera.length === 11 && cut.length === 4, "the lists were read from the source");
  const named = new Set([...VIDEO.text.matchAll(/(?<![\w"/])P ([a-z][a-z-]*)/g)].map((m) => m[1]));
  for (const name of ["camera", "cut", "study", "video", "review", "lint"]) assert.ok(named.has(name), `the route runs P ${name}`);
  for (const name of named) assert.ok(commands.includes(name), `pl.mjs has no command '${name}'`);
  // `camera <sub>` and `cut <sub>` in a command or a code span, with or without the P in front
  const subs = (word) => new Set([...VIDEO.text.matchAll(new RegExp(`(?:P |\`)${word} ([a-z][a-z-]*)`, "g"))].map((m) => m[1]));
  for (const sub of subs("camera")) assert.ok(camera.includes(sub), `camera has no subcommand '${sub}'`);
  for (const sub of subs("cut")) assert.ok(cut.includes(sub), `cut has no subcommand '${sub}'`);
  for (const sub of ["doctor", "list", "pin", "save", "resolve", "sample", "apply", "verify", "render"]) assert.ok(subs("camera").has(sub), `the route names camera ${sub}`);
  for (const sub of ["check", "assemble", "sheet", "handoff"]) assert.ok(subs("cut").has(sub), `the route names cut ${sub}`);
  for (const [, sub] of VIDEO.text.matchAll(/P (?:video|review) ([a-z]+)/g)) assert.ok(["probe", "contact", "add", "build"].includes(sub), sub);
  for (const [, sub] of VIDEO.text.matchAll(/narrative-plan\.mjs" ([a-z]+)/g)) assert.ok(["skeleton", "accept", "check"].includes(sub), sub);
  assert.match(VIDEO.text, /PL_RUN="verify: \.\.\."` or `PL_RUN="full: \.\.\."/);
});

/** A repo a film could be made in: an accepted light plan, a shot list and a cut beside it, a perceptual config, a move and a recipe to save. */
function filmRepo() {
  const root = tempDir("pl-video-doc-");
  fs.mkdirSync(path.join(root, ".git"));
  const plan = skeleton({ light: true });
  Object.assign(plan, { name: "demo", title: "Demo clip", beats: plan.beats.slice(0, 1) });
  Object.assign(plan.contract, { audience: "People new to the tool", change: "They try it once", message: "The tool saves an hour a day.", context: "watched" });
  plan.beats[0].summary = "The tool saves an hour a day.";
  const dir = path.join(root, ".agents", "narrative", "demo");
  write(dir, "plan.json", JSON.stringify(accept(plan, ["contract", "plan"], { on: "2026-12-01" }).plan));
  write(dir, "shots.json", JSON.stringify({ schema: 1, plan: "demo", film: "demo", status: "draft", format: { fps: [24, 1], size: [320, 180], target: 4 },
    shots: [{ id: "s010", beats: [plan.beats[0].id], says: "A hand turns the dial", size: "close", angle: "high", subject: "dial", duration: 4, source: { type: "blender" }, state: "draft" }] }));
  write(dir, "cut.json", JSON.stringify({ schema: 1, plan: "demo", shots: "shots.json", film: "demo", status: "draft", format: { fps: [24, 1], size: [320, 180], audioRate: 48000 },
    clips: [{ id: "c1", shot: "s010", beats: [plan.beats[0].id], in: 0, out: 4 }], titles: [], audio: [], sync: [], keep: [] }));
  write(root, ".agents/perceptual/config.json", "{}");
  const catalog = JSON.parse(fs.readFileSync(path.join(AREA.dir, "assets", "camera", "catalog.json"), "utf8"));
  write(root, "my-push.recipe.json", JSON.stringify({ ...catalog.recipes.find((r) => r.id === "push-in"), id: "my-push", title: "My push" }));
  return { root, cut: path.join(dir, "cut.json"), recipe: path.join(root, "my-push.recipe.json"), move: path.join(root, "move.json") };
}

/** A documented command line as the words a shell would hand over, its placeholders filled for the repo made above. */
function filled(line, repo, data) {
  const fill = [
    [/<recipe id>(?:\.\.\.)?|<id>/g, "push-in"], [/<k>=<v>/g, "distance=1"], [/<x,y,z>/g, "0,0,1.5"], [/"?<recipe file>"?/g, `"${repo.recipe}"`], [/<move\.json>|\bmove\.json\b/g, `"${repo.move}"`],
    [/<tool>/g, "blender"], [/<its target flags>/g, "--blend shots.blend"], [/<film>__<shot id>/g, "film__s010"], [/<a>/g, "a"], [/<end>/g, "4"],
    [/"\.agents\/narrative\/<name>\/cut\.json"|<cut\.json>/g, `"${repo.cut}"`], [/"D"/g, `"${data}"`], [/"R"/g, `"${repo.root}"`],
  ];
  let text = line;
  for (const [rx, value] of fill) text = text.replace(rx, value);
  assert.doesNotMatch(text, /<[^>]*>/, `a placeholder this test cannot fill, in: ${line}`);
  return [...text.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
}

test("design routes: every camera and cut command the video route and its references write out runs as written", () => {
  const docs = [["ROUTE.md", VIDEO.text], ...VIDEO_REFS.map((file) => [`references/${file}`, fs.readFileSync(path.join(VIDEO.dir, "references", file), "utf8")])];
  const commands = [];
  for (const [name, text] of docs) {
    // a line of a fenced block is a command to copy; so is a code span that gives a command its arguments
    for (const [, block] of text.matchAll(/^```[a-z]*\n([\s\S]*?)^```$/gm)) for (const line of block.split("\n")) if (/^P (?:camera|cut) /.test(line)) commands.push([name, line.trim()]);
    for (const [, span] of text.replace(/^```[\s\S]*?^```$/gm, "").matchAll(/`(P (?:camera|cut) [a-z]+ [^`]+)`/g)) if (!/\.\.\.|\||FILE\b/.test(span)) commands.push([name, span]);
  }
  const named = (sub) => commands.filter(([, line]) => line.startsWith(`P ${sub} `)).length;
  assert.ok(commands.length >= 18, `${commands.length} commands were found`);
  for (const sub of ["camera list", "camera show", "camera pin", "camera save", "camera resolve", "camera sample", "camera apply", "camera render", "cut check", "cut assemble", "cut handoff", "cut sheet"]) assert.ok(named(sub) >= 1, `no ${sub} command is written out`);
  // the flags the review found missing: without them list and show see no learned recipe or pin, and save and pin exit 2
  for (const [name, line] of commands) {
    if (/^P camera (?:list|show)\b/.test(line)) assert.match(line, /--data "D".*--root "R"|--root "R".*--data "D"/, `${name}: ${line}`);
    if (/^P camera save\b/.test(line)) assert.match(line, /--data "D"/, `${name}: ${line}`);
    if (/^P camera pin\b/.test(line)) assert.match(line, /--root "R" --data "D"/, `${name}: ${line}`);
    if (/^P camera resolve\b/.test(line)) assert.match(line, /--root "R".*--out /, `${name}: ${line}`);
    if (/^P camera (?:apply|render)\b/.test(line)) assert.match(line, /--tool /, `${name}: ${line}`);
    if (/^P camera render\b/.test(line)) assert.match(line, /--shot .*--quality /, `${name}: ${line}`);
    if (/^P cut handoff\b/.test(line)) assert.match(line, /--for resolve/, `${name}: ${line}`);
  }
  // then each is run for real. No Blender is here by design, so an apply or a render stops at the missing tool,
  // which is after every flag was read; nothing else may exit 2.
  const repo = filmRepo();
  const env = { PL_DIR: "", PL_SHOTS_DIR: "", PL_BLENDER: path.join(repo.root, "no-blender"), PL_UNREAL: path.join(repo.root, "no-unreal") };
  const ran = (line, data) => runNode(PL, filled(line, repo, data).slice(1), { cwd: repo.root, env });
  const setUp = tempDir("pl-video-data-");
  assert.equal(ran('P camera pin push-in --root "R" --data "D"', setUp).status, 0);
  assert.equal(ran('P camera resolve push-in --root "R" --out <move.json>', setUp).status, 0);
  for (const [name, line] of commands) {
    const r = ran(line, tempDir("pl-video-data-")); // a library of its own, so a second save is not refused as a duplicate
    const toolMissing = r.status === 2 && /no file is there|ffmpeg(?:, which)? was not found/.test(r.stderr);
    const needsTool = /^P camera (?:apply|render) |^P cut (?:assemble|sheet) /.test(line);
    assert.ok(r.status === 0 || r.status === 1 || (needsTool && toolMissing) || (/^P cut sheet/.test(line) && /no assembled film/.test(r.stderr)),
      `${name}: \`${line}\` exits ${r.status}: ${r.stderr.trim().split("\n")[0]}`);
  }
  // and the two forms the review found do fail, so this test would have caught them
  assert.equal(ran("P camera save <recipe file>", setUp).status, 2);
  assert.equal(ran("P camera pin <id>", setUp).status, 2);
});

test("design routes: every file in the video route's references is on its map and exists, and it names no other", () => {
  assert.deepEqual(VIDEO_REFS, ["camera-catalog.md", "camera-format.md", "composition.md", "cut-and-assembly.md", "dcc-blender.md", "dcc-unreal.md", "reference-study.md"]);
  for (const m of VIDEO.text.matchAll(/references\/([a-z-]+\.md)/g)) assert.ok(VIDEO_REFS.includes(m[1]) || fs.existsSync(path.join(AREA.dir, "references", m[1])), `references/${m[1]}`);
  const map = VIDEO.body.slice(VIDEO.body.indexOf("\n## References\n"));
  for (const file of VIDEO_REFS) assert.match(map, new RegExp(`^- \`references/${file.replace(".", "\\.")}\`: \\S`, "m"), `${file} is on the map, with when to read it`);
  // the two this change adds point at the catalog by id, and every id they name is a recipe or an easing the catalog has
  const catalog = JSON.parse(fs.readFileSync(path.join(AREA.dir, "assets", "camera", "catalog.json"), "utf8"));
  const ids = new Set([...catalog.recipes.map((r) => r.id), ...Object.keys(catalog.easings)]);
  const guide = fs.readFileSync(path.join(VIDEO.dir, "references", "camera-catalog.md"), "utf8");
  const tables = guide.split("\n").filter((line) => line.startsWith("| "));
  for (const line of tables) for (const [, id] of line.matchAll(/`([a-z]+(?:-[a-z]+)*)`/g)) assert.ok(ids.has(id), `camera-catalog.md names '${id}', which the catalog does not have`);
  for (const easing of Object.keys(catalog.easings)) assert.ok(guide.includes(`\`${easing}\``), `camera-catalog.md says nothing of the easing ${easing}`);
  const sizes = fs.readFileSync(path.join(VIDEO.dir, "references", "composition.md"), "utf8");
  const [, list] = source("lib", "cut.mjs").match(/SHOT_SIZES = Object\.freeze\(\[([^\]]+)\]/);
  for (const [, size] of list.matchAll(/"([a-z-]+)"/g)) assert.ok(sizes.includes(`\`${size}\``), `composition.md leaves out the size ${size}`);
});

test("design routes: video stops three times for the person, renders nothing before the second, and generates no media", () => {
  assert.equal(VIDEO.text.split("**wait for a yes**").length - 1, 2, "the contract and the shots in words");
  assert.equal(VIDEO.text.split("**Wait for the pick.**").length - 1, 1, "the opening shot");
  assert.ok(VIDEO.text.indexOf("**wait for a yes**. Nothing renders before it.") < VIDEO.text.indexOf("P camera render"), "the words stop comes before the first render");
  assert.match(VIDEO.text, /There is no generated footage, image or voice in this route\. Material made elsewhere enters as a `supplied` source\./);
  assert.match(VIDEO.text, /Never mark a plan accepted by hand/);
  assert.match(VIDEO.text, /Never drive the person's editor window without their yes/);
  assert.match(VIDEO.text, /Never write that a film was watched when no frame was opened\./);
  assert.match(VIDEO.text, /Three candidates is exactly the default free budget/);
  const steps = VIDEO.body.split(/^## /m).filter((s) => /^\d\. /.test(s));
  assert.equal(steps.length, 8, "steps 0 to 7");
  for (const step of steps) assert.match(step, /\*Done when: [^*]+\*\s*$/, step.split("\n")[0]);
});

test("design routes: video hands on to routes that exist, names the blind critic, and carries no file name of a script a tool runs", () => {
  for (const [area, route] of [["writing", "narrative"], ["docs", "present"], ["docs", "figure"], ["design", "motion"], ["design", "audio"], ["design", "judge"], ["design", "define-success"], ["agents", "locks"]]) {
    assert.ok(VIDEO.text.includes(`/agentic-engineering:${area} ${route}`), `${area} ${route}`);
    assert.ok(fs.existsSync(path.join(AREA.dir, "..", area, "routes", route, "ROUTE.md")), `${area}/routes/${route}/ROUTE.md`);
  }
  assert.match(VIDEO.text, /Dispatch `agentic-engineering:vision-critic` with only the sheets/);
  assert.match(VIDEO.text, /`W` as the design area's directory it crops with/);
  assert.ok(fs.existsSync(path.join(AREA.dir, "scripts", "pl.mjs")), "which is where the critic's one command is");
  // the critic is handed the design area's directory under that name, by this route, by judge, and by judge's workflow
  const critic = fs.readFileSync(path.join(AREA.dir, "..", "..", "agents", "vision-critic.md"), "utf8");
  assert.match(critic, /The design area's directory, for the one command you may run: the folder that holds `scripts\/pl\.mjs`\./);
  assert.match(critic, /node "<the design area's directory>\/scripts\/pl\.mjs" sheet triptych/);
  const judge = AREA.route("judge").text, workflow = fs.readFileSync(path.join(AREA.dir, "routes", "judge", "workflows", "critique.js"), "utf8");
  assert.match(judge, /and `W`, the design area's directory, which it crops with/);
  assert.match(judge, /args: \{ pluginRoot: "W",/);
  for (const [name, text] of [["vision-critic.md", critic], ["judge", judge], ["critique.js", workflow], ["video", VIDEO.text]]) assert.doesNotMatch(text, /plugin root|skills\/design\/scripts/, `${name} names no plugin root`);
  assert.doesNotMatch(VIDEO.text, /\.py\b|uv run/);
  assert.match(VIDEO.text, /samuelgursky\/davinci-resolve-mcp/);
});

test("design routes: the video route and its seven references carry no em-dash and no emoji", () => {
  for (const [name, text] of [["ROUTE.md", VIDEO.text], ...VIDEO_REFS.map((file) => [`references/${file}`, fs.readFileSync(path.join(VIDEO.dir, "references", file), "utf8")])]) {
    assert.doesNotMatch(text, /\u2014|\u2013/, `${name} holds a dash`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${name} holds an emoji`);
    assert.doesNotMatch(text, /\r/, `${name} has CRLF line endings`);
  }
});

test("design area: its page names the data directory for the routes, and both halves", () => {
  assert.match(AREA.skill.body, /The data directory for this area is `\$\{CLAUDE_PLUGIN_DATA\}\/design`/);
  assert.match(AREA.skill.body, /^## A design system$/m);
});
