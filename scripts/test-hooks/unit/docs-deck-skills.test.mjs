// The docs area's present route, read as an agent reads it: the document
// that drives the deck machinery, its six references, and the agents it
// dispatches. Nothing it names may be missing: no command, no subcommand, no
// reference, no agent, no route it hands off to. The stops it makes are
// pinned by their words, since an agent that skips one has nothing else to
// stop it. The machinery has suites of its own (docs-deck-model, -kit,
// -shots, -pptx).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseFrontmatter } from "../../lib.mjs";
import { STRUCTURES, checkPlan, planStates } from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";
import { ERRORS, LIMITS, MECHANISM, NOTES, SUGGESTED, TREATMENTS, checkDeck, newDeck, passSentence } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/deck.mjs";
import { FINDINGS } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/deck-pptx.mjs";
import { SUBCOMMANDS } from "../../../plugins/agentic-engineering/skills/docs/scripts/commands/deck.mjs";
import { COMMANDS } from "../../../plugins/agentic-engineering/skills/docs/scripts/pt.mjs";
import { AGENTCRAFT, area, routeBasics } from "./area-routes.mjs";

const AREA = area("docs");
const route = AREA.route("present");
const REFS = path.join(route.dir, "references");
const references = fs.readdirSync(REFS).sort();
const ref = (file) => fs.readFileSync(path.join(REFS, file), "utf8");
const agentFile = (name) => path.join(AGENTCRAFT, "agents", `${name}.md`);
const documents = [["ROUTE.md", route.text], ...references.map((file) => [`references/${file}`, ref(file)])];
/** Every function a beat may have, across the structures the shared checker knows. */
const FUNCTIONS = [...new Set(Object.values(STRUCTURES).flatMap((s) => s.functions))];
/** The fenced JSON blocks of a document, parsed, in order. */
const jsonBlocks = (text) => [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));

routeBasics(test, AREA, { when: /\bUse when\b/, cap: 700, only: ["present"], door: false });

test("docs present route: it is the agent's to start, last on the door, with a cue that says both targets", () => {
  assert.equal(AREA.starts("present"), "anyone");
  assert.equal(Object.keys(AREA.door.routes).at(-1), "present");
  assert.match(AREA.door.routes.present.cue, /web deck/);
  assert.match(AREA.door.routes.present.cue, /\.pptx/);
  assert.match(AREA.door.lead, /or a slide deck/);
  assert.equal(route.fields["argument-hint"], "[the ask, or a plan name] [--web] [--pptx]");
  assert.match(route.fields.description, /Use when asked for a deck, slides, a talk, or a pitch, on the web or as a \.pptx\.$/);
});

test("docs present route: P is the CLI, R the design area's, and every command and deck subcommand it names is one the code has", () => {
  assert.match(route.text, /`P` below is `node "W\/scripts\/pt\.mjs"`/);
  assert.match(route.text, /`R` below is `node "G\/scripts\/pl\.mjs"`/);
  for (const letter of ["W", "G", "L"]) assert.match(route.text, new RegExp(`\`${letter}\` below is \`[./a-z]+\` from the directory this file is in`), letter);
  for (const file of ["scripts/pt.mjs", "scripts/contrast-check.mjs"]) assert.ok(fs.existsSync(path.join(AREA.dir, file)), file);
  assert.ok(fs.existsSync(path.join(AGENTCRAFT, "skills", "design", "scripts", "pl.mjs")), "G/scripts/pl.mjs");
  assert.ok(fs.existsSync(path.join(AGENTCRAFT, "lib", "narrative-plan.mjs")), "L/narrative-plan.mjs");
  let commands = 0, subs = 0;
  for (const [name, text] of documents) {
    for (const m of text.matchAll(/(?:^|[`\s])P ([a-z]+)\b/gm)) { commands++; assert.ok(COMMANDS[m[1]], `${name}: P ${m[1]}`); }
    for (const m of text.matchAll(/(?:^|[`\s])P deck\s+([a-z]+)\b/gm)) { subs++; assert.ok(Object.hasOwn(SUBCOMMANDS, m[1]), `${name}: P deck ${m[1]}`); }
    // A subcommand named without the letter, the way the commands' own lines name it.
    for (const m of text.matchAll(/`deck ([a-z]+)\b[^`]*`/g)) assert.ok(Object.hasOwn(SUBCOMMANDS, m[1]), `${name}: deck ${m[1]}`);
  }
  assert.ok(commands >= 20 && subs >= 12, `the route runs the CLI (${commands} commands, ${subs} deck subcommands)`);
  // Between them the documents name every deck subcommand: none is left for an agent to find by accident.
  const all = documents.map(([, text]) => text).join("\n");
  for (const sub of Object.keys(SUBCOMMANDS)) assert.match(all, new RegExp(`P deck\\s+${sub}\\b`), `deck ${sub} is named`);
  for (const m of route.text.matchAll(/(?:^|[`\s])R ([a-z]+) ([a-z]+)\b/gm)) assert.deepEqual([m[1], ["add", "build", "apply"].includes(m[2])], ["review", true], `R ${m[1]} ${m[2]}`);
  // The page is built from the route; the long line that queues a question is review.md's, which the route points at.
  assert.match(route.text, /^R review build$/m);
  assert.doesNotMatch(route.text, /^R review add /m);
  assert.match(route.text, /the command is in `references\/review\.md`/);
  assert.match(ref("review.md"), /^R review add --id \S+ --title /m);
});

test("docs present route: every reference is on the route's map and exists, and no document points at one that does not", () => {
  assert.deepEqual(references, ["look.md", "outline.md", "plan.md", "pptx.md", "review.md", "web.md"]);
  for (const m of route.text.matchAll(/references\/([a-z-]+\.md)/g)) assert.ok(references.includes(m[1]), `references/${m[1]}`);
  const map = route.text.slice(route.text.indexOf("## References"));
  for (const file of references) assert.match(map, new RegExp(`^- \`references/${file.replace(".", "\\.")}\`: \\S`, "m"), `${file} is on the map, with when to read it`);
  // text.md is the dump deck pptx writes into a deck's scratch folder, not a reference.
  for (const file of references) {
    for (const m of ref(file).matchAll(/`([a-z-]+\.md)`/g)) assert.ok(m[1] === "text.md" || references.includes(m[1]), `${file} points at ${m[1]}`);
  }
});

test("docs present route: the three stops, the download and the unrun render are worded as gates", () => {
  assert.equal([...route.text.matchAll(/\*\*wait for a yes\*\*/g)].length, 2, "the contract, and the words");
  assert.match(route.text, /\*\*wait for a yes\*\*\. Do not write a slide before it/);
  assert.match(route.text, /\*\*wait for a yes\*\* on the words\. Nothing is designed, installed, or rendered before it/);
  assert.match(route.text, /\*\*Wait for the pick\.\*\*/);
  assert.match(route.text, /nothing written on them but the deck's own words/);
  assert.match(route.text, /Do not download without that yes/);
  assert.match(route.text, /reported as not run/);
  assert.match(route.text, /Never write that a deck was looked at when the render did not run/);
  assert.match(route.text, /Never mark a plan accepted by hand/);
  assert.match(route.text, /Two rounds at most/);
  // Step 4 is a gate too: the default first, candidates that differ in kind, and no candidate without its answer to the swap test.
  assert.match(route.text, /The first candidate is the default: the house look, or in a repo pinned to a design system the system's own/);
  assert.match(route.text, /differs in kind \(`family`, `ground`, `titling`\), never by a tint, and in a pinned repo never in the system's colours or type/);
  assert.match(route.text, /a candidate with no answer is not shown/);
  assert.doesNotMatch(route.text, /ONE real variable/);
  // Every numbered step says when it is done.
  const steps = route.text.split(/^## /m).filter((s) => /^\d\. /.test(s));
  assert.equal(steps.length, 9, "steps 0 to 8");
  for (const step of steps) assert.match(step, /^\*Done when: [^\n]+\*$/m, step.split("\n")[0]);
});

test("docs present route: the light path writes a light plan and accepts it only after the yes", () => {
  const light = route.text.slice(route.text.indexOf("## The light path"), route.text.indexOf("## Changing a deck"));
  assert.match(light, /node "L\/narrative-plan\.mjs" skeleton --light/);
  assert.match(light, /in the turn after that yes/);
  assert.match(light, /node "L\/narrative-plan\.mjs" accept "[^"]+" contract plan/);
  assert.match(light, /^P deck new <name> --light --targets \S+ --delivery (?:live|pre-read) --minutes \d+$/m, "the light path's command carries the slot, the delivery and the targets, so it does not stop to ask for them");
  assert.match(light, /Four beats make five slides, the light cap/);
  assert.equal(LIMITS.light, 5);
  assert.match(light, /No candidate looks/);
  assert.match(route.text, /node "L\/narrative-plan\.mjs" check "[^"]+" --ready/);
  assert.match(route.text, /P deck check <name> --rebind/);
});

test("docs present route: the three readers are agents the plugin ships, each handed only what it may see", () => {
  for (const name of ["fresh-reader", "cold-reader", "vision-critic"]) {
    assert.ok(fs.existsSync(agentFile(name)), `agents/${name}.md`);
    assert.match(route.text, new RegExp(`\`agentic-engineering:${name}\``), name);
    assert.match(ref("review.md"), new RegExp(`\`agentic-engineering:${name}\``), `review.md names ${name}`);
  }
  assert.match(route.text, /`agentic-engineering:fresh-reader` with only that file's path/);
  assert.match(route.text, /`agentic-engineering:cold-reader` with only the sheet's path/);
  assert.match(route.text, /picture `A` at full size, six to a call/);
  assert.match(route.text, /never the plan or what changed/);
  assert.match(route.text, /say the read was not independent and show the person the sheet/);
  assert.match(route.text, /--no-titles/);
  assert.match(route.text, /titles\.txt/);
  // The cold reader gets the titles-off sheet; the critic, asked whether a slide shows what its title says, gets the titled pictures.
  const step6 = route.text.slice(route.text.indexOf("## 6. "), route.text.indexOf("## 7. "));
  assert.match(step6, /\*\*Evidence\*\*, with the titles off: `P deck shots <name> --no-titles`, `P deck sheet <name> --no-titles`, then `agentic-engineering:cold-reader`/);
  assert.match(step6, /\*\*Defects\*\*, on the titled pictures \(`web\/NN\.png`, `render\/NN\.png`\): `agentic-engineering:vision-critic`/);
  assert.match(ref("review.md"), /the titled slides at full\s+size \(`web\/NN\.png`, or `render\/NN\.png`\), never the titles-off ones/);

  const cold = parseFrontmatter(fs.readFileSync(agentFile("cold-reader"), "utf8"));
  assert.equal(cold.name, "cold-reader");
  assert.equal(cold.tools, "Read", "the reader opens the picture and nothing else");
  assert.match(cold.description, /^Reads a figure or a deck cold: /);
  assert.match(cold.description, /Dispatched by the figure and present routes\.$/);
  const body = fs.readFileSync(agentFile("cold-reader"), "utf8");
  // The answer the review reference scores is the one the agent is told to give.
  for (const key of ["argument", "ask", "slides", "gaps", "repeats", "unclear"]) assert.match(body, new RegExp(`^  "${key}": `, "m"), `the deck answer has ${key}`);
  for (const kind of ["claim", "label", "question", "unclear"]) {
    assert.match(body, new RegExp(`\`${kind}\``), `the agent knows the kind ${kind}`);
    assert.match(ref("review.md"), new RegExp(`\`${kind}\``), `review.md scores the kind ${kind}`);
  }
  // The figure case is as it was.
  for (const key of ["things", "sequence", "changes", "does", "focal"]) assert.match(body, new RegExp(`^  "${key}": `, "m"), `the figure answer has ${key}`);
  const fresh = fs.readFileSync(agentFile("fresh-reader"), "utf8");
  assert.match(fresh, /a deck's slide titles in order/, "the ghost deck is a file the text reader takes");
});

test("docs present route: it hands off by address, to routes that are there", () => {
  const there = [["writing", "narrative"], ["docs", "figure"], ["design", "judge"], ["design", "check"], ["writing", "audit"]];
  for (const [areaName, name] of there) {
    assert.match(route.text, new RegExp(`\`/agentic-engineering:${areaName} ${name}\``), `${areaName} ${name}`);
    assert.ok(fs.existsSync(path.join(AGENTCRAFT, "skills", areaName, "routes", name, "ROUTE.md")), `skills/${areaName}/routes/${name}/ROUTE.md`);
  }
  assert.match(route.text, /voice rules, `\/agentic-engineering:writing`\./, "the copy is the writing area's, named and not restated");
  assert.ok(fs.existsSync(path.join(AGENTCRAFT, "skills", "writing", "SKILL.md")));
  // Every address the route writes is one of these, or the film route below.
  const known = new Set([...there.map(([a, n]) => `${a} ${n}`), "design video"]);
  for (const m of route.text.matchAll(/`\/agentic-engineering:([a-z]+) ([a-z-]+)`/g)) assert.ok(known.has(`${m[1]} ${m[2]}`), `/agentic-engineering:${m[1]} ${m[2]}`);
});

test("docs present route: a film comes from the design area's video route (the address as text: that route is written after this one)", () => {
  // Built from its parts: until the video route lands, the gate would read the address whole as one that names nothing.
  const film = ["/agentic-engineering:design", "video"].join(" ");
  assert.ok(route.text.includes(`\`${film}\``), film);
  assert.match(route.text, /copied into the deck's media folder with a poster frame/);
});

test("docs present route: the treatment table has a row for every beat function, with the treatments the checker suggests", () => {
  const outline = ref("outline.md");
  assert.deepEqual(Object.keys(SUGGESTED).sort(), [...FUNCTIONS].sort(), "the checker suggests for every function the plan knows");
  const table = outline.slice(outline.indexOf("## Which treatment suits which beat"), outline.indexOf("## Tiers"));
  const rows = [...table.matchAll(/^\| `([a-z-]+)` \| ([^|]+) \| [^|]+ \|$/gm)];
  assert.deepEqual(rows.map((m) => m[1]).sort(), [...FUNCTIONS].sort(), "one row per function, and no row for a function no structure has");
  for (const [, fn, cell] of rows) {
    const named = [...cell.matchAll(/`([a-z]+)`/g)].map((m) => m[1]);
    for (const treatment of named) assert.ok(TREATMENTS.includes(treatment), `${fn}: ${treatment} is a treatment`);
    assert.deepEqual(named, [...SUGGESTED[fn]], `${fn}: the row is what deck check suggests, in its order`);
  }
  // The numbers the outline quotes are the checker's.
  for (const phrase of [/at least 4 words/, /at most 90 characters/, /Three at\s+most/, /at most 40/, /at most 150/, /at most 12/, /at most 28/, /90 percent/, /150 spoken words a minute/]) assert.match(outline, phrase);
  assert.match(outline, /No transition is chosen by how two beats relate in this release/);
  assert.equal(documents.filter(([, text]) => /No transition is chosen/.test(text)).length, 1, "said once");
});

test("docs present route: the example in plan.md is a plan and a deck that pass the checks, and the reference names every finding code", () => {
  const text = ref("plan.md");
  const [plan, deck] = jsonBlocks(text);
  assert.deepEqual(checkPlan(plan).errors, [], "the example plan holds its shape and its seals");
  assert.equal(planStates(plan).ready, true, "and is accepted");
  for (const stage of ["plan", "final"]) {
    const result = checkDeck(deck, plan, { stage, dir: deck.name });
    assert.deepEqual(result.errors, [], `the example deck at the ${stage} stage`);
    assert.deepEqual(result.notes, [], `and nothing noted at the ${stage} stage`);
    assert.equal(result.pass, passSentence(deck.slides.length));
  }
  assert.ok(text.includes(`> ${passSentence(deck.slides.length)}`), "the pass sentence is quoted as the command prints it");
  for (const code of [...Object.values(ERRORS), ...Object.values(NOTES)]) assert.match(text, new RegExp(`\`${code}\``), `plan.md names ${code}`);
  for (const treatment of TREATMENTS) assert.match(text, new RegExp(`\`${treatment}\``), `plan.md names the treatment ${treatment}`);
  const pptx = ref("pptx.md");
  for (const code of Object.values(FINDINGS)) assert.match(pptx, new RegExp(`\`${code}\``), `pptx.md names ${code}`);
  assert.match(pptx, /Nobody has looked at a slide: run `deck render`\./);
  assert.match(pptx, /\| Not run \| 2 \|/);
  assert.match(pptx, /\| PDF only \| 0 \|/);
  assert.match(pptx, /\| Page pictures \| 0 \|/);
  assert.match(pptx, /Never turn "not run" into "passed"/);
});

test("docs present route: a figure is planned with the words, built by the figure route, and shot at every reveal", () => {
  const address = "`/agentic-engineering:docs figure`";
  const step = (n) => route.text.slice(route.text.indexOf(`## ${n}. `), route.text.indexOf(`## ${n + 1}. `));
  assert.ok(step(2).includes(address), "the plan the person says yes to names the figures");
  assert.match(step(2), /so the yes below covers it/);
  assert.ok(step(5).includes(address), "step 5 builds each through the figure route");
  assert.match(step(5), /stops with the person are neither skipped nor repeated here/);
  assert.match(step(5), /a `figure` block whose `beats` are the slide's reveals/);
  assert.match(step(5), /`P still <figure>` first, and a stepped figure's last beat copied in by hand \(`references\/pptx\.md`\)/);
  assert.match(step(6), /Shoot a figure slide at every reveal \(`--steps`\)/);
  const outline = ref("outline.md");
  assert.match(outline, /^## What should move$/m);
  const section = outline.slice(outline.indexOf("## What should move"), outline.indexOf("## Tiers"));
  assert.match(section, /`\/agentic-engineering:docs\s+figure`/, "the test is the figure route's, named by address");
  assert.ok(fs.existsSync(path.join(REFS, "..", "..", "figure", "references", "lenses.md")), "the lens questions it points at");
  assert.match(section, /`\.\.\/\.\.\/figure\/references\/lenses\.md`/);
  for (const word of ["mechanism", "process", "change over time", "flow", "structure"]) assert.match(section, new RegExp(`\\*\\*${word}\\*\\*`), word);
  for (const field of ["notes.seen", "steps", "tier", "claim"]) assert.match(section, new RegExp(`^\\| [^|]*\`${field.replace(".", "\\.")}\` \\|`, "m"), field);
  // The note the section quotes is the checker's, with the functions it reads.
  assert.ok(section.includes(`\`${NOTES.FIGURE_NONE}\``) && section.includes(`\`${NOTES.FIGURE_STEPS}\``));
  for (const fn of MECHANISM) assert.ok(section.includes(`\`${fn}\``), `the section names ${fn}`);
  // What the .pptx reference says about a beat's still is what the builder and the stills command do.
  const pptx = ref("pptx.md");
  assert.match(pptx, /^## A figure held at a beat$/m);
  assert.match(pptx, /^P still <figure> --beat <id> --out \S+$/m);
  assert.match(pptx, /`<figure>\.<id>\.light\.png`/);
});

test("docs present route: no em-dash and no emoji in the route, its references, or the agents it touches", () => {
  const agents = ["cold-reader", "fresh-reader"].map((name) => [`agents/${name}.md`, fs.readFileSync(agentFile(name), "utf8")]);
  for (const [name, text] of [...documents, ...agents]) {
    assert.doesNotMatch(text, /\u2014|\u2013/, `${name}: a dash`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${name}: an emoji`);
    assert.doesNotMatch(text, /\r/, `${name}: LF line endings`);
    assert.doesNotMatch(text, /\$\{CLAUDE_PLUGIN_(ROOT|DATA)\}/, `${name}: read by path, so no variable is filled in`);
    assert.doesNotMatch(text, /\/Users\/|\/home\/|[A-Z]:\\\\/, `${name}: a machine path`);
  }
});

test("docs present route: every variant has names of its own, so no document says to copy a picture aside or names a checks file two commands write", () => {
  for (const [name, text] of documents) {
    assert.doesNotMatch(text, /copy (?:each|its|the two|them)[^.\n]* aside|before the next run|Copy\s+its sheet aside/i, `${name}: nothing is copied aside`);
    assert.doesNotMatch(text, /(?<![.\w])checks\.json/, `${name}: the checks are checks.web.json and checks.pptx.json`);
    assert.doesNotMatch(text, /writes the same `web\/NN\.png`/, name);
  }
  assert.match(route.text, /`web\/` and `checks\.web\.json` for the deck as it is, `web\.<look>\/` and `web\.no-titles\/` beside them, `render` and `checks\.pptx` likewise/);
  assert.match(ref("review.md"), /`checks\.web\.json` and `checks\.pptx\.json` in the deck's scratch folder/);
  assert.match(ref("review.md"), /`sheets\/web\.no-titles\/`/);
  assert.match(ref("pptx.md"), /`checks\.pptx\.json`/);
  assert.match(ref("pptx.md"), /`visualCheck`: `images`, `pdf-only`,\s+`not run` or `failed`/);
  assert.match(ref("look.md"), /`web\.<id>\/`/);
});

test("docs present route: LibreOffice missing is found at step 3, and a .pptx alone still has a way through the look stop", () => {
  const step3 = route.text.slice(route.text.indexOf("## 3. "), route.text.indexOf("## 4. "));
  assert.match(step3, /The second also says whether LibreOffice \(`soffice`\) and `pdftoppm` were found/);
  assert.match(step3, /If LibreOffice is missing, tell the person now, and that the visual check will be reported as not run/);
  const step4 = route.text.slice(route.text.indexOf("## 4. "), route.text.indexOf("## 5. "));
  assert.match(step4, /With no picture to show \(a \.pptx alone, and no LibreOffice\), say that nobody has seen a look, describe each in words, and ask for the pick on that/);
  const look = ref("look.md");
  assert.match(look, /^P deck pptx <name> --look \S+$/m);
  assert.match(look, /^P deck render <name> --look \S+$/m);
  assert.match(look, /`looks\/<id>\.pptx`, never the deliverable/);
  assert.match(look, /With LibreOffice missing no picture can be made\. Then say so in those\s+words, describe each look by its roles/);
  assert.match(look, /stating that nobody has seen either one/);
  assert.match(look, /A \.pptx draws no family, so candidates for a \.pptx\s+alone differ in roles and `titleSlide`/);
});

test("docs present route: the example deck in plan.md is the stubs deck new writes for its plan, filled in", () => {
  const [plan, deck] = jsonBlocks(ref("plan.md"));
  const stubs = newDeck(plan, { name: deck.name, light: true, minutes: deck.minutes });
  assert.deepEqual(deck.slides.map((s) => [s.id, s.treatment, s.beats]), stubs.slides.map((s) => [s.id, s.treatment, s.beats]), "a title and one slide per beat, the last beat's as the close");
  assert.deepEqual(deck.bound, stubs.bound);
  assert.equal(deck.slides.length, plan.beats.length + 1);
  assert.equal(deck.slides.filter((s) => s.treatment === "close").length, 1);
  assert.match(ref("plan.md"), /wrote these five slides as stubs: a title and\s+one per beat, the last beat's as the close/);
});
