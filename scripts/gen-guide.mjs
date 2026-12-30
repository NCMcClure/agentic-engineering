#!/usr/bin/env node
// What is generated from the one plugin's own files, so none of it can drift
// from the tree: the gate regenerates each and fails a stale copy.
//
// - Each area's frontmatter and "## Route" table, from door.json beside its
//   SKILL.md and each route document's frontmatter. An area is a skill
//   directory that holds routes/.
// - The "## The areas" section of the entry skill, the one a person types: the
//   directory an agent routes any prompt from, each area's lead and every one
//   of its routes with its cue, from door.json.
// - The "## The menu" section of guided.md beside it, read only for a person
//   who came with no task: what each area is picked for, and its few uses with
//   the address an agent then calls. That is protoform.json; whether a use
//   names a route that is there, and whether only a person starts it, is read
//   from the tree. The rest of both files is written by hand and never touched.
// - docs/reference/: the published reference, MDX held to the docs contract
//   and written in the writing profile's Reference shape (both in
//   scripts/docs-lint.mjs). An index (what the reference lists, a map of its
//   pages, a row per area that sends you to its routes), a page of routes per
//   area, the questions Protoform asks, the hooks, the changelog carried
//   over, and the meta.json files that order them.
//
// Usage: node scripts/gen-guide.mjs [--write] [--root <dir>]
//
// Without --write it says whether each file is current and exits 1 if one is
// not.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { tokenize } from "./docs-lint.mjs";
import { AREA_PLUGIN, ENTRY_SKILL as ENTRY, parseFrontmatter, readJson, skillBody } from "./lib.mjs";

// Where the catalog is added from: the repo this plugin ships from.
export const SOURCE = "protospatial/protoform";

const cell = (text) => String(text ?? "").replace(/\s+/g, " ").replaceAll("|", "\\|").trim();

// What MDX reads as code in prose, written as the text it stands for.
const ENTITY = { "<": "&lt;", "{": "&#123;", "}": "&#125;" };

/**
 * Source text as prose the docs contract takes (scripts/docs-lint.mjs): code
 * spans and fenced blocks as they are, and outside them `<`, `{` and `}` as
 * entities, which also leaves no tag, comment, or autolink. An em-dash, which
 * no page may hold even in code, becomes a comma. With `cell`, the text is
 * one table cell: one line, its pipes escaped. Code is found by the lint's
 * own tokenizer, so the two never disagree on where it is.
 */
export function mdxText(text, { cell: inCell = false } = {}) {
  let src = String(text ?? "").replace(/\s*—\s*/g, ", ");
  if (inCell) src = cell(src);
  // A line before the text, so its first line is never read as frontmatter.
  const plain = tokenize(`\n${src}`).prose.split("\n").slice(1);
  return src.split("\n").map((line, i) => (plain[i] === "" ? line : line.replace(/[<{}]/g, (c, at) => (plain[i][at] === c ? ENTITY[c] : c)))).join("\n");
}

// ---- the reference pages ---------------------------------------------------
// docs/reference/ is the published reference: MDX the docs site compiles,
// held to the docs contract like every page under docs/, and written in the
// writing profile's Reference shape (`lintProfile` in scripts/docs-lint.mjs):
// a title, a one-sentence description, tags, an opening paragraph that states
// what holds for every row, tables under H2s each followed by a line for what
// it cannot hold, and last the line that says the page is generated. Every
// file in it is one of these; the gate fails a stale one and any file that is
// not one.
export const REFERENCE = "docs/reference";
const PLUGIN_HOME = `plugins/${AREA_PLUGIN}`;
// A link that leaves docs/ is the file on GitHub: the site publishes docs/ alone.
const BLOB = `https://github.com/${SOURCE}/blob/main`;
// The hand-written page on getting the plugin onto a machine, as the index links it.
const INSTALLING = "../guide/getting-started/installing.mdx";
// Each area's own page under docs/guide/, titled with the area's name; a
// routes page links it from docs/reference/routes/.
const AREA_PAGES = { planning: "build/planning", agents: "build/agents", delivery: "build/delivery", code: "quality/code", design: "quality/design", modeling: "quality/modeling", docs: "explain/docs", writing: "explain/writing", harness: "harness/harness" };

// The pages that are not an area's, each with what its frontmatter says; the
// index's Cards describe each by its own description.
const PAGES = {
  index: { title: "Reference", description: "Every route, what Protoform asks, the hooks, and the changelog.", tags: ["reference", "routes", "protoform", "hooks", "changelog"] },
  "protoform": { title: "What Protoform asks", description: "The questions Protoform asks you, and the route each answer hands off to.", tags: ["protoform", "questions", "areas", "routes", "reference"] },
  hooks: { title: "Hooks", description: "What runs at each session event, which script runs it, and who owns it.", tags: ["hooks", "session-events", "scripts", "guards", "reference"] },
  changelog: { title: "Changelog", description: "Every release of the plugin, newest first, as each one shipped.", tags: ["changelog", "releases", "versions", "reference"] },
};

const cap = (s) => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : s);
/** An area's routes page's title: "Planning routes". */
export const routesTitle = (area) => `${cap(area)} routes`;
// The profile spells out one to nine in prose and writes digits above that.
const spell = (n) => ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][n] ?? String(n);
const plural = (n, word) => `${spell(n)} ${word}${n === 1 ? "" : "s"}`;
const andList = (items) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`);
const sentence = (text) => (text && !/[.!?]$/.test(text) ? `${text}.` : text);

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
/**
 * A page: quoted frontmatter (a value may hold a colon) with its tags as a
 * one-line flow list, the body, and last the line that says what the page is
 * generated from and that it is never edited by hand.
 */
const mdxPage = ({ title, description, tags }, from, body) => {
  const generatedLine = `This page is generated from ${andList(from)} by \`node scripts/gen-guide.mjs --write\`; change ${from.length > 1 ? "those files" : "that file"}, never this page, since \`npm run validate\` fails a copy that has drifted.`;
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\ntags: [${tags.join(", ")}]\n---\n\n${[...body, "", generatedLine].join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
};
const readOr = (file, fallback) => { try { return readJson(file); } catch { return fallback; } };
const arrayOf = (value) => (Array.isArray(value) ? value : []);

/** What every reference page reads, once: the manifest, protoform's data, the areas in the order a person is asked about them. */
function referenceData(root) {
  const dir = path.join(root, PLUGIN_HOME);
  const manifest = readOr(path.join(dir, ".claude-plugin", "plugin.json"), {});
  let front = null;
  if (hasEntry(root)) try { front = readEntry(root); } catch { /* the gate fails data that does not parse */ }
  const names = areas(root).map((a) => a.area);
  const asked = (front?.groups ?? []).flatMap((g) => g.areas).filter((a, i, all) => names.includes(a) && all.indexOf(a) === i);
  const askedAbout = new Map((front?.areas ?? []).map((a) => [a.name, a]));
  const own = [...asked, ...names.filter((a) => !asked.includes(a))].map((area) => {
    let door = { lead: "", default: "" };
    try { door = readArea(root, AREA_PLUGIN, area); } catch { /* the gate says what is wrong with the data */ }
    const ask = askedAbout.get(area);
    return { area, lead: door.lead, default: door.default, cue: ask?.cue ?? "", how: ask?.how ?? "", routes: routesOf(root, AREA_PLUGIN, area), history: historyOf(dir, area) };
  });
  const start = fs.existsSync(path.join(root, ENTRY_FILE)) ? parseFrontmatter(fs.readFileSync(path.join(root, ENTRY_FILE), "utf8")) ?? {} : null;
  const changelog = path.join(dir, "CHANGELOG.md"), hooks = path.join(dir, "hooks", "hooks.json");
  // The gate fails a manifest or a hook map that does not read; a page here reads what it can.
  return {
    manifest, front, own, start,
    changelog: fs.existsSync(changelog) ? fs.readFileSync(changelog, "utf8").replace(/\r\n?/g, "\n") : null,
    hooks: readOr(hooks, null),
    hooksFigure: fs.existsSync(path.join(root, "docs", "assets", "figures", HOOKS_FIGURE)),
  };
}

const startHere = `\`/${ENTRY}\``;

/** The index: what the reference lists, a map of its other pages, and a row per area that sends you to its routes. */
function indexPage(d) {
  const version = d.manifest.version ? ` ${d.manifest.version}` : "";
  const cards = [...(d.start && d.front ? ["protoform"] : []), ...(d.hooks ? ["hooks"] : []), ...(d.changelog !== null ? ["changelog"] : [])];
  return mdxPage(PAGES.index, ["the plugin's manifest", "`protoform.json`", "each area's `door.json`"], [
    `The reference lists what \`${AREA_PLUGIN}\`${version} ships, read from the plugin's own files: every area's routes, the questions ${startHere} asks you, the hooks that run in a session, and every release. It is for looking a name up once you know the plugin; what an area is for is on that area's page, and getting the plugin onto your machine is on [Installing](${INSTALLING}).`,
    "",
    ...(cards.length ? ["## The map", "", "<Cards>", ...cards.map((slug) => `<Card title="${PAGES[slug].title}" description="${PAGES[slug].description}" href="./${slug}.mdx" />`), "</Cards>", ""] : []),
    "## Find an area's routes",
    "",
    "| If you want to | Read | Routes |",
    "|---|---|---|",
    // What a person picks the area for, as Protoform asks it; the area's lead where protoform has no data.
    ...d.own.map((a) => `| ${mdxText(a.cue || a.lead, { cell: true })} | [${routesTitle(a.area)}](./routes/${a.area}.mdx) | ${a.routes.length} |`),
    "",
    `You never type an area: ask in plain words or type ${startHere}, and the agent calls the area for you.`,
  ]);
}

/** An area's routes: what you reach for it to do and how an agent calls a route, how it works, then a row per route. */
function routesPage(a) {
  const n = a.routes.length;
  const person = a.routes.filter((r) => r.person).map((r) => `\`${r.name}\``);
  const guide = AREA_PAGES[a.area];
  // An area has no changelog and no README of its own: it keeps the history of each plugin it was made from.
  const history = a.history.map((h) => `[${h}](${BLOB}/${PLUGIN_HOME}/skills/${a.area}/history/${h}.md)`);
  const reach = sentence(a.cue ? `You reach for ${a.area} to ${mdxText(cell(a.cue))}` : mdxText(cell(a.lead)));
  return mdxPage({
    title: routesTitle(a.area),
    description: `The ${a.area} area's ${plural(n, "route")}, who starts ${n === 1 ? "it, and what it is for" : "each, and what each is for"}.`,
    tags: [...new Set(["routes", a.area, "arguments", "reference"])],
  }, ["the area's `door.json`", "`protoform.json`", "each route's frontmatter"], [
    `${reach ? `${reach} ` : ""}An agent calls one of its routes as \`/${AREA_PLUGIN}:${a.area} <route>\`: the first word of the arguments is the route and the rest is the task, and with no route it takes the one that fits${a.default ? `, or \`${a.default}\` when none plainly does` : ""}.`,
    "",
    ...(a.how ? [mdxText(cell(a.how)), ""] : []),
    ...(n ? ["## The routes", "", "| Route | What it is for | Who starts it | Arguments |", "|---|---|---|---|",
      ...a.routes.map((r) => `| \`${r.name}\` | ${mdxText(r.cue, { cell: true })} | ${r.person ? "You" : "The agent"} | ${r.hint ? `\`${cell(r.hint)}\`` : "None"} |`), ""] : []),
    ...(person.length ? [`${andList(person)} ${person.length === 1 ? "starts only when you ask for it; the agent never starts it" : "start only when you ask for them; the agent never starts them"} on its own.`, ""] : []),
    ...(guide ? [`What the area is for, and when to reach for it, is on [${cap(a.area)}](../../guide/${guide}.mdx).`, ""] : []),
    ...(history.length ? [`The area keeps the history of the plugin${history.length === 1 ? "" : "s"} it was made from: ${andList(history)}.`] : []),
  ]);
}

/** What Protoform asks: a table per question, each use's hand-off, and a line for what only you start. */
function startHerePage(d) {
  const byName = new Map(d.front.areas.map((a) => [a.name, a]));
  const pages = new Set(d.own.map((a) => a.area));
  const area = (name) => (pages.has(name) ? `[${routesTitle(name)}](./routes/${name}.mdx)` : name);
  const n = d.front.groups.length;
  return mdxPage(PAGES["protoform"], ["`protoform.json`", "each area's `door.json`"], [
    `When you type ${startHere} with nothing after it in a fresh session, it asks you ${plural(n, "question")}, one per section below, and each answer picks areas. For each area you pick it offers up to four uses, and the one you choose hands the work to a route an agent then runs. Type what you want done after it and there is no menu: it picks from every route the plugin has, and runs several in order when the job needs them.`,
    "",
    ...d.front.groups.flatMap((g) => {
      const uses = g.areas.flatMap((name) => (byName.get(name)?.uses ?? []).map((use, i) => ({ name, use, first: i === 0 })));
      const person = [...new Set(uses.filter(({ use }) => use.starts === "person").map(({ use }) => `\`${use.to}\``))];
      // A use that names the area alone leaves the route to the agent.
      const bare = [...new Set(uses.filter(({ name, use }) => use.to === name).map(({ use }) => `\`${use.address}\``))];
      const after = [
        ...(person.length ? [`${andList(person)} ${person.length === 1 ? "starts only when you ask for it." : "start only when you ask for them."}`] : []),
        ...(bare.length ? [`${andList(bare)} with no route ${bare.length === 1 ? "lets" : "let"} the agent pick the route that fits.`] : []),
      ].join(" ");
      return [
        `## ${mdxText(cell(g.title))}`,
        "",
        `${g.areas.length === 1 ? `You find ${g.areas[0]}` : `You choose among ${andList(g.areas)}`} under the **${mdxText(cell(g.header))}** label.`,
        "",
        "| Area | You want to | It hands off to | Who starts it |",
        "|---|---|---|---|",
        ...uses.map(({ name, use, first }) => `| ${first ? area(name) : ""} | ${mdxText(use.want, { cell: true })} | \`${use.address}\` | ${use.starts === "person" ? "You" : "The agent"} |`),
        "",
        ...(after ? [after, ""] : []),
      ];
    }),
  ]);
}

// Who owns a script: the area it sits under, or the plugin itself for hooks/.
const ownerOf = (script) => /^skills\/([^/]+)\//.exec(script)?.[1] ?? "the plugin";

// The hooks page's sections, by the moment their events fire, each with the
// line its table cannot hold. An event no moment names goes under OTHER_EVENTS,
// so a new one is never left off the page.
const HOOK_MOMENTS = [
  { title: "When a session or subagent starts", events: ["SessionStart", "SubagentStart"] },
  { title: "When you send a prompt", events: ["UserPromptSubmit"] },
  { title: "Before and after a tool call", events: ["PreToolUse", "PostToolUse"], after: "A PreToolUse command can refuse the call before it runs; a PostToolUse command sees only what already happened." },
  { title: "When a turn or subagent stops", events: ["Stop", "SubagentStop", "TaskCompleted"], after: "A Stop command can keep the turn going rather than let it end, so the agent reads what it left behind before you get the reply." },
];
const OTHER_EVENTS = "Other events";
// The commands that speak for every area at once, by what each prints.
const SHARED_HOOKS = { "hooks/session-start.mjs": "each area's critical lines", "hooks/briefing.mjs": "the session briefing" };
const LINES_HOOK = "hooks/session-start.mjs", BRIEFING_HOOK = "hooks/briefing.mjs";

// The figure of a session, shown where the repo has it. Its counts are its own model's, held to hooks.json by a unit test.
const HOOKS_FIGURE = "hooks-along-a-session.gif";

/** What a matcher runs on, as a table cell: none is every time, a pure alternation of names their list in code, anything else the matcher as written. */
export function runsOn(matcher) {
  if (!matcher) return "Every time";
  const names = (/^\^\((.*)\)\$$/.exec(matcher)?.[1] ?? matcher).split("|");
  return names.every((name) => /^[\w-]+$/.test(name)) ? names.map((name) => `\`${name}\``).join(", ") : `\`${cell(matcher)}\``;
}

/** The hooks: the counted opening, a table per moment with the line it cannot hold, and the modules. */
function hooksPage(map, figure) {
  const rows = [];
  for (const [event, groups] of Object.entries(map.hooks ?? {})) {
    for (const g of arrayOf(groups)) {
      for (const h of arrayOf(g?.hooks)) {
        const command = String(h?.command ?? "");
        rows.push({ event, matcher: g?.matcher, command, script: /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/.exec(command)?.[1] });
      }
    }
  }
  const modules = arrayOf(map.modules).map((m) => path.posix.normalize(path.posix.join("hooks", String(m))));
  const events = new Set(rows.map((r) => r.event));
  const on = (event, script) => rows.some((r) => r.event === event && r.script === script);
  const shared = Object.keys(SHARED_HOOKS).filter((s) => rows.some((r) => r.script === s));
  // A guard is quiet when Node is missing unless its command prints a systemMessage.
  const speaking = rows.filter((r) => /systemMessage/.test(r.command));
  const speaks = (said) => {
    const who = said.map((r) => `the ${r.event} run of ${r.script ? `\`${r.script}\`` : "its command"}`);
    if (said.length > 1) return `${cap(andList(who))} speak when Node is missing; every other command stays silent.`;
    const message = /"systemMessage"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(said[0].command)?.[1];
    return `Only ${who[0]} speaks when Node is missing${message ? `: it shows "${mdxText(message)}"${/[.!?]$/.test(message) ? "" : "."}` : "."}`;
  };
  const briefingMainOnly = on("SessionStart", BRIEFING_HOOK) && !on("SubagentStart", BRIEFING_HOOK) && on("SubagentStart", LINES_HOOK);
  const moments = [
    ...HOOK_MOMENTS.map((m) => ({ ...m, rows: m.events.flatMap((e) => rows.filter((r) => r.event === e)) })),
    { title: OTHER_EVENTS, rows: rows.filter((r) => !HOOK_MOMENTS.some((m) => m.events.includes(r.event))) },
  ].filter((m) => m.rows.length);
  const counts = andList(moments.flatMap((m) => [...new Set(m.rows.map((r) => r.event))]).map((e) => `${spell(rows.filter((r) => r.event === e).length)} at ${e}`));
  const row = (r) => `| ${r.event} | ${runsOn(r.matcher)} | ${r.script ? `\`${r.script}\`` : mdxText(r.command, { cell: true })} | ${r.script ? ownerOf(r.script) : "the plugin"} |`;
  return mdxPage(PAGES.hooks, ["the plugin's `hooks/hooks.json`"], [
    [
      `The plugin runs ${plural(rows.length, "command")} across ${plural(events.size, "session event")}${modules.length ? ` and loads ${plural(modules.length, "module")} into the host` : ""}.`,
      "Every command runs `node` on one of the plugin's scripts behind a guard, so a machine without Node loses the hooks rather than the session.",
      ...(shared.length ? [`${cap(spell(shared.length))} command${shared.length === 1 ? " speaks" : "s speak"} for every area at once: ${shared.map((s, i) => `\`${s}\` ${i === 0 ? "prints " : ""}${SHARED_HOOKS[s]}`).join(" and ")}. The rest are an area's own guards and checks.`] : []),
      "Scripts are named from the plugin's root.",
    ].join(" "),
    "",
    ...(figure ? [`<Figure src="../assets/figures/${HOOKS_FIGURE}" alt="A session drawn as a line from its start to its stop, with a column of squares over each event, one per command: ${counts}. A dot travels the line and each column fills as it is reached, dipping onto a lower lane for a subagent." caption="A taller column is more commands set for that event; one that names tools runs only for those." />`, ""] : []),
    ...moments.flatMap((m) => {
      const said = speaking.filter((r) => m.rows.includes(r));
      const after = [
        ...(said.length ? [speaks(said)] : []),
        ...(briefingMainOnly && m.rows.some((r) => r.event === "SessionStart") ? ["The briefing runs on SessionStart only, so a subagent gets the critical lines and not the briefing."] : []),
        ...(m.after ? [m.after] : []),
      ].join(" ");
      return [`## ${m.title}`, "", "| Event | Runs on | Script | Owner |", "|---|---|---|---|", ...m.rows.map(row), "", ...(after ? [after, ""] : [])];
    }),
    ...(modules.length ? ["## Modules loaded into the host", "", "The host loads each module below into its own process instead of running it as a command; paths are from the plugin's root.", "", "| Module | Owner |", "|---|---|", ...modules.map((m) => `| \`${m}\` | ${ownerOf(m)} |`)] : []),
  ]);
}

/**
 * The changelog, entry for entry: an H2 per major version and under it each
 * `- **<version>**: <text>` an H3 and its text, converted and never rewritten.
 */
function changelogPage(text, manifestVersion) {
  const before = [], entries = [];
  for (const line of text.split("\n")) {
    if (/^#\s/.test(line)) continue;
    const m = /^- \*\*([^*]+)\*\*:?\s*(.*)$/.exec(line);
    if (m) entries.push({ version: m[1].trim(), lines: [m[2]] });
    else if (line.trim()) (entries.at(-1)?.lines ?? before).push(line.trim());
  }
  const majors = [];
  for (const e of entries) {
    const major = /^v?(\d+)(?:\.|$)/.exec(e.version)?.[1];
    const title = major === undefined ? "Other releases" : `Version ${major}`;
    if (majors.at(-1)?.title !== title) majors.push({ title, entries: [] });
    majors.at(-1).entries.push(e);
  }
  const current = entries[0]?.version ?? manifestVersion;
  return mdxPage(PAGES.changelog, ["the plugin's `CHANGELOG.md`"], [
    `Each release of the plugin has one entry, newest first${current ? `; the current version is ${mdxText(current)}` : ""}. A patch release fixes or rewords, a minor one adds a route or a behavior, and a major one breaks something you relied on. An entry keeps what it said when it shipped, so an old one can name a route, an area, or a plugin name that has since moved.`,
    "",
    ...(before.length ? [mdxText(before.join("\n")), ""] : []),
    ...majors.flatMap((m) => [`## ${m.title}`, "", ...m.entries.flatMap((e) => [`### ${mdxText(e.version)}`, "", mdxText(e.lines.join(" ")), ""])]),
  ]);
}

/**
 * Every file under docs/reference/, as `{ label, rel, render }`: the index, a
 * page of routes per area, the entry skill's questions, the hooks, the
 * changelog, and the two meta.json files that order them. A page whose source
 * is not in the tree is not written.
 */
export function docsTargets(root) {
  const d = referenceData(root);
  const ref = (rel) => `${REFERENCE}/${rel}`;
  const hasStart = Boolean(d.start && d.front);
  const hasLog = d.changelog !== null;
  return [
    { label: "the reference index", rel: ref("index.mdx"), render: () => indexPage(d) },
    ...d.own.map((a) => ({ label: `the ${a.area} routes page`, rel: ref(`routes/${a.area}.mdx`), render: () => routesPage(a) })),
    ...(hasStart ? [{ label: "the protoform page", rel: ref("protoform.mdx"), render: () => startHerePage(d) }] : []),
    ...(hasLog ? [{ label: "the changelog page", rel: ref("changelog.mdx"), render: () => changelogPage(d.changelog, d.manifest.version) }] : []),
    ...(d.hooks ? [{ label: "the hooks page", rel: ref("hooks.mdx"), render: () => hooksPage(d.hooks, d.hooksFigure) }] : []),
    { label: "the routes menu", rel: ref("routes/meta.json"), render: () => json({ title: "Routes", pages: d.own.map((a) => a.area) }) },
    { label: "the reference menu", rel: ref("meta.json"), render: () => json({ title: "Reference", pages: ["index", ...(hasStart ? ["protoform"] : []), "routes", ...(d.hooks ? ["hooks"] : []), ...(hasLog ? ["changelog"] : [])] }) },
  ];
}

/** The plugins an area was made from that left a history, by name: `skills/<area>/history/<name>.md`. */
function historyOf(pluginDir, area) {
  try { return fs.readdirSync(path.join(pluginDir, "skills", area, "history")).filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3)).sort(); } catch { return []; }
}

// ---- an area's routes ----------------------------------------------------
// An area's data is door.json beside its SKILL.md:
//
//   { "lead": "<what the area is for, one sentence>",
//     "default": "<the route a bare invocation falls to>",
//     "routes": { "<route>": { "cue": "<60 characters at most>", "starts": "person" } } }
//
// Routes print in the file's order, each with its cue as the row's "In short"
// cell, and `starts` is "agent" unless it says "person". The data sits beside
// the skill because no host parses it: a cue in a SKILL.md's frontmatter would
// be a key the host has to tolerate.
//
// In the SKILL.md the generated block runs from the `## Route` heading through
// ROUTE_END. Text on either side of it is the author's and is never touched.
export const ROUTE_END = "<!-- end of the generated Route section -->";
export const ROUTE_TABLE_HEAD = "| Route | In short | Use when | Arguments | Starts it |";

// Sentences end where a full stop, question mark, or exclamation mark meets a
// space or the end of the text, and not after `e.g` or `i.e`: the dot in
// `.agents` or `CLAUDE.md` ends nothing.
const sentences = (text) => String(text ?? "").replace(/\s+/g, " ").trim().match(/.+?(?<!\b(?:e\.g|i\.e))[.!?](?=\s|$)|.+$/g)?.map((s) => s.trim()) ?? [];

// An area's data joined to its route documents: `names` is what is there to
// route, and `fileOf` where a name's frontmatter is read. A route's key is
// the name of one of the area's route directories; any other key names no
// route and its `fm` is null. A lead or a cue that is missing, blank, or not
// a string reads as "", which validate fails.
function readRoutes(dataFile, names, fileOf) {
  const data = readJson(dataFile);
  const routes = Object.entries(data.routes ?? {}).map(([name, route]) => ({
    name,
    cue: typeof route?.cue === "string" ? route.cue.trim() : "",
    starts: route?.starts ?? "agent",
    fm: names.includes(name) ? parseFrontmatter(fs.readFileSync(fileOf(name), "utf8")) ?? {} : null,
  }));
  const routed = new Set(routes.map((r) => r.name));
  return {
    lead: typeof data.lead === "string" ? data.lead.trim() : "",
    default: typeof data.default === "string" ? data.default : "",
    routes,
    unrouted: names.filter((s) => !routed.has(s)),
  };
}

// When to take a route: the description's first sentence that starts with
// "Use", or all of it when none does.
const useWhen = (description) => {
  const all = sentences(description);
  return all.find((s) => /^Use /.test(s)) ?? all.join(" ");
};
const pipes = (text) => String(text ?? "").replace(/\|/g, "\\|");

function routeSection(door) {
  const rows = door.routes.map((r) =>
    `| \`${r.name}\` | ${pipes(r.cue)} | ${pipes(useWhen(r.fm?.description))} | ${r.fm?.["argument-hint"] ? `\`${pipes(r.fm["argument-hint"])}\`` : ""} | ${r.starts === "person" ? "person" : "agent"} |`);
  const fallback = `Take the route whose row fits the task${door.default ? `, and when none plainly does, the default, \`${door.default}\`` : ""}.`;
  const table = [ROUTE_TABLE_HEAD, "| --- | --- | --- | --- | --- |", ...rows].join("\n");
  const person = door.routes.some((r) => r.starts === "person") ? [`A \`person\` route runs when the person asks for it, by name or by what it does; never start one on your own. That holds when its name is the first word of the arguments too: read it only where the person in this session asked, or the arguments say they did (\`${ENTRY}\` says so when it hands one over). In a child session, a headless run, or a subagent, say that it needs a person, name it, and do not do its work another way.`] : [];
  // An area's routes sit below its own file, so it names no plugin root, and
  // a route is a document no host lists as a skill, so nothing is refused.
  return [
    "## Route",
    "A route is `routes/<route>/ROUTE.md` under the directory this file is in, which the host names when it loads this skill.",
    `The arguments are the text this skill was invoked with. Their first word is the route: read that route's \`ROUTE.md\` and follow it, with the rest as its arguments. If the first word is not a route, the arguments are the task; with no arguments, the task is the one at hand. ${fallback}`,
    "A route is a document to read, never a skill to call: no skill is named after one.",
    table,
    ...person,
    "After a compaction, read your route's `ROUTE.md` again before going on: the host re-attaches this skill, not a file read by path.",
    ROUTE_END,
  ].join("\n\n") + "\n";
}

// Where the generated block sits in a skill's body, as [start, end) offsets:
// from the last `## Route` heading before the end marker through that marker,
// neither of them inside a code fence. The last heading, because one above it
// is the author's own, or sits in a comment. A heading with no marker after
// it opens a section someone wrote by hand, so the heading line alone is the
// block and what follows it is kept, below the generated one.
//
// A fence that never closes hides the rest of the body, the block included,
// and a block would be appended on every run. That file is refused: the
// error carries the line of the body the fence opens on.
function routeBlock(body, heading = "## Route", end = ROUTE_END) {
  let fence = "", fenceLine = 0, start = -1, headingEnd = -1, at = 0, n = 0;
  for (const line of body.split("\n")) {
    n++;
    const next = at + line.length + 1;
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    if (fence) { if (mark.startsWith(fence)) fence = ""; }
    else if (mark) { fence = mark; fenceLine = n; }
    else if (line.replace(/[ \t]+$/, "") === heading) { start = at; headingEnd = next; }
    else if (start !== -1 && line.trim() === end) return [start, next];
    at = next;
  }
  if (fence) throw Object.assign(new Error("a code fence is never closed"), { fenceLine });
  return start === -1 ? null : [start, headingEnd];
}

// The body with its generated block replaced; a body without one gets it at
// the end. No line outside the block is dropped.
function withRoute(body, section, heading, end) {
  const block = routeBlock(body, heading, end);
  return block ? body.slice(0, block[0]) + section + body.slice(block[1]) : `${body.trimEnd()}\n\n${section}`;
}

// The same, for a file's whole text, with the refusal of an unclosed fence
// naming the file and the line of it the fence opens on.
function inPlace(rel, have, body, section, heading, end) {
  try { return withRoute(body, section, heading, end); } catch (e) {
    if (!e.fenceLine) throw e;
    const line = (have ?? "").slice(0, (have ?? body).length - body.length).split("\n").length - 1 + e.fenceLine;
    throw new Error(`${rel} has a code fence, opened on line ${line}, that is never closed; close it, then run node scripts/gen-guide.mjs --write`);
  }
}

// ---- areas ---------------------------------------------------------------
// An area is a skill directory that holds `routes/`. Each route is a
// document, `routes/<route>/ROUTE.md`, which no host lists or refuses, and
// whose frontmatter is the table's data. Of the area's SKILL.md the generator
// writes the frontmatter and the `## Route` block: the description is the
// lead and then the routes as the area's arguments, and
// `user-invocable: false` keeps the area out of the slash menu while a model
// can still call it.
const areaDir = (plugin, area) => `plugins/${plugin}/skills/${area}`;
export const areaFile = (plugin, area) => `${areaDir(plugin, area)}/SKILL.md`;
export const areaData = (plugin, area) => `${areaDir(plugin, area)}/door.json`;
export const routeFile = (plugin, area, route) => `${areaDir(plugin, area)}/routes/${route}/ROUTE.md`;
const dirsIn = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(); } catch { return []; } };
const isArea = (root, plugin, skill) => dirsIn(path.join(root, areaDir(plugin, skill))).includes("routes");

/** The areas in the tree, `{ plugin, area }` each, by name: the skills of the one plugin that hold `routes/`. */
export const areas = (root) =>
  dirsIn(path.join(root, "plugins", AREA_PLUGIN, "skills")).filter((skill) => isArea(root, AREA_PLUGIN, skill)).map((area) => ({ plugin: AREA_PLUGIN, area }));

/** The route documents an area holds, by name: each directory under `routes/` with a ROUTE.md. */
export const routeNames = (root, plugin, area) =>
  dirsIn(path.join(root, areaDir(plugin, area), "routes")).filter((route) => fs.existsSync(path.join(root, routeFile(plugin, area, route))));

/** An area's data joined to its route documents. Throws only when door.json is missing or does not parse. */
export const readArea = (root, plugin, area) =>
  readRoutes(path.join(root, areaData(plugin, area)), routeNames(root, plugin, area), (route) => path.join(root, routeFile(plugin, area, route)));

/** An area's routes for the reference, in its data's order where that reads, else by name: `{ name, hint, person, cue }`. */
function routesOf(root, plugin, area) {
  const names = routeNames(root, plugin, area);
  let door = null;
  try { door = readArea(root, plugin, area); } catch { /* the gate says what is wrong with the data */ }
  const order = door ? [...door.routes.filter((r) => r.fm).map((r) => r.name), ...door.unrouted] : names;
  const person = new Set((door?.routes ?? []).filter((r) => r.starts === "person").map((r) => r.name));
  const cues = new Map((door?.routes ?? []).map((r) => [r.name, r.cue]));
  return order.map((name) => {
    const fm = parseFrontmatter(fs.readFileSync(path.join(root, routeFile(plugin, area, name)), "utf8")) ?? {};
    return { name, hint: fm["argument-hint"] ?? "", person: person.has(name), cue: cues.get(name) ?? "" };
  });
}

/** The area's SKILL.md as it should read: generated frontmatter and Route block around the text already there. */
export function renderArea(root, plugin, area) {
  const door = readArea(root, plugin, area);
  const rel = areaFile(plugin, area);
  const have = fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), "utf8") : null;
  const body = have === null ? `\n# ${area}\n\n${door.lead}\n` : skillBody(have);
  // The lead, then each route as an argument of the area, `<route> (<cue>)`,
  // and the sentence says so. Where descriptions show, this is the only place
  // a task's own word ("ship", "readme") can be seen. `<route>: <cue>` is the
  // skill listing's own shape, and a model that reads it there calls
  // `<plugin>:<route>` as a skill, which names nothing.
  const routes = door.routes.map((r) => `${r.name} (${r.cue})`).join("; ");
  const description = [door.lead, routes ? `Routes are its arguments, not skills: ${routes}.` : ""].filter(Boolean).join(" ");
  return `---
name: ${area}
description: ${JSON.stringify(description)}
user-invocable: false
argument-hint: "[route] [the route's arguments]"
---
${inPlace(rel, have, body, routeSection(door))}`;
}

// ---- the entry skill -----------------------------------------------------
export const ENTRY_PLUGIN = AREA_PLUGIN;
export const ENTRY_SKILL = ENTRY;
export const ENTRY_FILE = `plugins/${ENTRY_PLUGIN}/skills/${ENTRY_SKILL}/SKILL.md`;
export const ENTRY_DATA = `plugins/${ENTRY_PLUGIN}/skills/${ENTRY_SKILL}/${ENTRY_SKILL}.json`;
export const AREAS_HEADING = "## The areas";
export const AREAS_END = "<!-- end of the generated areas section -->";
export const GUIDED_FILE = `plugins/${ENTRY_PLUGIN}/skills/${ENTRY_SKILL}/guided.md`;
export const MENU_HEADING = "## The menu";
export const MENU_END = "<!-- end of the generated menu section -->";
export const MENU_TABLE_HEAD = "| Ask under | Area | A person picks it to |";

/**
 * The entry skill's data joined to the tree: its groups (the questions a
 * person is asked, in order), and every area they name, with its door's
 * `lead` and `routes` (`{ name, cue, person }`), and with each use's address, whether it names a skill that is there (`found`), who the data
 * says starts it (`starts`), and whether only a person can (`person`).
 * `listed` is false for an area a group names and the data has no entry for;
 * `unknown` is the data's entries no group names. A missing or non-string
 * field reads as "", which the gate fails. Throws only when the data does not
 * parse.
 */
export function readEntry(root) {
  const data = readJson(path.join(root, ENTRY_DATA));
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const groups = (Array.isArray(data?.groups) ? data.groups : []).map((g) => ({ title: text(g?.title), header: text(g?.header), areas: (Array.isArray(g?.areas) ? g.areas : []).map(String) }));
  const order = groups.flatMap((g) => g.areas);
  const ownAreas = new Set(areas(root).filter((a) => a.plugin === ENTRY_PLUGIN).map((a) => a.area));
  const listed = order.map((name) => {
    const own = data?.areas?.[name];
    // What a use may name, with whether only a person starts it, and the
    // address that reaches it: the area's routes, and the area itself, named
    // alone, which then picks its own route. A name that is no area reaches
    // nothing, and the gate fails it.
    let way = { lead: "", routes: [] };
    if (ownAreas.has(name)) try { way = readArea(root, ENTRY_PLUGIN, name); } catch { /* the gate fails the area's data */ }
    const routes = way.routes.filter((r) => r.fm).map((r) => ({ name: r.name, cue: r.cue, person: r.starts === "person" }));
    const reach = ownAreas.has(name) ? new Map([[name, false], ...routes.map((r) => [r.name, r.person])]) : new Map();
    const address = (to) => `/${ENTRY_PLUGIN}:${name}${to === name ? "" : ` ${to}`}`;
    return {
      name,
      listed: own !== null && typeof own === "object",
      cue: text(own?.cue),
      how: text(own?.how),
      lead: way.lead,
      routes,
      uses: (Array.isArray(own?.uses) ? own.uses : []).map((use) => {
        const to = text(use?.to);
        return { want: text(use?.want), to, starts: use?.starts ?? "agent", found: reach.has(to), person: reach.get(to) === true, address: address(to) };
      }),
    };
  });
  return { groups, areas: listed, unknown: Object.keys(data?.areas ?? {}).filter((name) => !order.includes(name)) };
}

// The directory: every area with what it is for, and every route of it with
// its cue, so a task is routed from one page and no route is out of sight. The
// lead and the cues are door.json's; an area whose data has no lead says its
// `how`. A use that names the area alone is a job the area does with no route.
function directorySection(entry) {
  return [
    AREAS_HEADING,
    `Generated by \`scripts/gen-guide.mjs\` from each area's \`door.json\` and \`${ENTRY_SKILL}.json\`. Change those, never this section.`,
    ...entry.areas.flatMap((a) => [
      `### ${a.name}`,
      ...(a.lead || a.how ? [a.lead || a.how] : []),
      [
        ...a.uses.filter((u) => u.to === a.name).map((u) => `- no route: ${u.want}`),
        ...a.routes.map((r) => `- \`${r.name}\`${r.person ? " (person)" : ""}: ${r.cue}`),
      ].join("\n"),
    ]),
    AREAS_END,
  ].join("\n\n") + "\n";
}

// The menu: what a person with no task is asked, and where each answer goes.
function menuSection(entry) {
  const byName = new Map(entry.areas.map((a) => [a.name, a]));
  const rows = entry.groups.flatMap((g) => g.areas.map((name) => `| ${cell(g.title)} (\`${cell(g.header)}\`) | \`${name}\` | ${cell(byName.get(name).cue)} |`));
  return [
    MENU_HEADING,
    `Generated by \`scripts/gen-guide.mjs\` from \`${ENTRY_SKILL}.json\` beside this file. Change that, never this section.`,
    [MENU_TABLE_HEAD, "| --- | --- | --- |", ...rows].join("\n"),
    ...entry.areas.flatMap((a) => [
      `### ${a.name}`,
      ...(a.how ? [a.how] : []),
      ["| They want to | Hand off to | Starts it |", "| --- | --- | --- |", ...a.uses.map((u) => `| ${cell(u.want)} | \`${u.address}\` | ${u.starts === "person" ? "person" : "agent"} |`)].join("\n"),
    ]),
    MENU_END,
  ].join("\n\n") + "\n";
}

// A file's hand-written text as it is, then its generated section, which is
// the last thing in it.
function withSection(root, rel, heading, section) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) throw new Error(`${rel} is missing: ${ENTRY_SKILL}.json is there, and the text around its generated section is written by hand`);
  const have = fs.readFileSync(file, "utf8");
  const at = have.indexOf(`\n${heading}\n`);
  return (at === -1 ? `${have.trimEnd()}\n\n` : have.slice(0, at + 1)) + section(readEntry(root));
}

/** The entry skill as it should read, its directory last. Throws when the data does not parse, and when the file is not there to write into. */
export const renderEntry = (root) => withSection(root, ENTRY_FILE, AREAS_HEADING, directorySection);

/** The guided menu beside it, read only for a person who came with no task. Throws as `renderEntry` does. */
export const renderGuided = (root) => withSection(root, GUIDED_FILE, MENU_HEADING, menuSection);

/** Whether this checkout has an entry skill to generate for. */
export const hasEntry = (root) => fs.existsSync(path.join(root, ENTRY_DATA));

/**
 * Every generated file held against what it should be: one
 * `{ label, rel, state, message }` each, `state` being "current", "stale",
 * "missing", or "failed" (the generator refuses it, and `message` says why).
 * With `write`, a file that is not current is written and its state is
 * "wrote". The areas first, then the entry skill and its menu, which read their data,
 * then the reference pages, which read what both now say.
 */
export function generate(root, { write = false } = {}) {
  const targets = [
    ...areas(root).map(({ plugin, area }) => ({ label: `area ${plugin}/${area}`, rel: areaFile(plugin, area), render: () => renderArea(root, plugin, area) })),
    ...(hasEntry(root) ? [{ label: "the entry skill", rel: ENTRY_FILE, render: () => renderEntry(root) }, { label: "the guided menu", rel: GUIDED_FILE, render: () => renderGuided(root) }] : []),
    ...docsTargets(root),
  ];
  return targets.map(({ label, rel, render }) => {
    const file = path.join(root, rel);
    let want;
    try { want = render(); } catch (e) { return { label, rel, state: "failed", message: e.message }; }
    const have = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (have === want) return { label, rel, state: "current" };
    if (!write) return { label, rel, state: have === null ? "missing" : "stale" };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, want);
    return { label, rel, state: "wrote" };
  });
}

/** What a run of the generator did with one file, as the command prints it. */
export const generated = ({ rel, state, message }) =>
  state === "failed" ? `${rel} could not be generated: ${message}`
    : state === "wrote" ? `wrote ${rel}`
      : state === "current" ? `${rel} is current` : `${rel} is ${state}: node scripts/gen-guide.mjs --write`;

function main(argv) {
  const root = path.resolve(argv.includes("--root") ? argv[argv.indexOf("--root") + 1] : path.join(import.meta.dirname, ".."));
  const results = generate(root, { write: argv.includes("--write") });
  for (const result of results) console.log(generated(result));
  return results.some((r) => r.state === "failed" || r.state === "stale" || r.state === "missing") ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync.native(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
