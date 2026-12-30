// scripts/docs-lint.mjs against small docs/ trees built in a temp folder: one
// tree that uses every construct the contract allows and yields no finding,
// then that tree with one rule broken at a time, each case asserting the file
// and line of the finding it expects. The contract is in
// .agents/rules/dev-rules.md, "The docs tree".
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { isLive, lintDocs, lintFigureSources, lintProfile } from "../../docs-lint.mjs";
import { DOCS_SITE } from "../../lib.mjs";
import { REPO, runNode, tempDir } from "./helpers.mjs";

const F = "```";
const lines = (...l) => `${l.join("\n")}\n`;
// A page whose body starts on line 6, so a one-line body's finding is on line 6.
const page = (...body) => lines("---", "title: A page", "description: A page that breaks one rule.", "---", "", ...body);

// A page whose frontmatter carries the given tags lines after its description (line 4 on).
const tagged = (...tags) => lines("---", "title: A page", "description: A page that breaks one rule.", ...tags, "---", "", "Text.");

const VALID = {
  "README.md": lines("# x", '<img src="docs/assets/banner.gif">', '<source srcset="docs/assets/banner.dark.gif">',
    `The docs are at ${DOCS_SITE}, the board at ${DOCS_SITE}/guides/board#lanes.`),
  "docs/meta.json": JSON.stringify({
    title: "Agentic Engineering",
    description: "The docs.",
    pages: ["index", "---Guides---", "guides", "[GitHub](https://github.com/protospatial/protoform)",
      "external:[Site](https://example.com)", "...", "z...a", "...guides", "!drafts"],
  }, null, 2),
  "docs/index.mdx": lines(
    "---",
    "title: Agentic Engineering",
    'description: "One plugin, eight areas."',
    "---",
    "",
    "Read [the board](./guides/board.mdx#lanes), [GitHub](https://github.com/protospatial/protoform),",
    "or write to [me](mailto:someone@example.com). Jump to [usage](#usage).",
    "Inline code holds anything: `const a = { b: 1 }`, ``a `{` b``, and `<div>`.",
    "",
    '<Callout type="warn" title="Heads up">',
    "A callout takes a type.",
    "</Callout>",
    '<Callout type="info">A</Callout> <Callout type="warning">B</Callout> <Callout type="error">C</Callout>',
    '<Callout type="success">D</Callout> <Callout type="idea">E</Callout> <Callout>F</Callout>',
    "",
    "<Cards>",
    '  <Card title="Board" description="The shared board" href="./guides/board.mdx" />',
    "  <Card",
    '    title="GitHub"',
    '    href="https://github.com/protospatial/protoform"',
    "  />",
    "</Cards>",
    "",
    "<Steps>",
    "<Step>",
    "Install it.",
    "</Step>",
    "</Steps>",
    "",
    "<Tabs>",
    '  <Tab title="macOS">',
    "    Run it.",
    "  </Tab>",
    "</Tabs>",
    "",
    "<Accordions>",
    '  <Accordion title="Why">Because.</Accordion>',
    "</Accordions>",
    "",
    "<Files>",
    '  <Folder name="docs" defaultOpen>',
    '    <File name="index.mdx" />',
    "  </Folder>",
    "</Files>",
    "",
    '<Figure src="./assets/screens/board.light.png" alt="The board" caption="Light and dark" />',
    '<Figure src="./assets/flow.gif" alt="The flow" />',
    "",
    "## Usage",
    "",
    `${F}js title="example.js"`,
    'import x from "y";',
    "export const a = { b: <div>![x](y)</div> };",
    F,
    "",
    "   ~~~~ text",
    `   ${F}`,
    "   still code { } <img> <!-- -->",
    `   ${F}`,
    "   ~~~~",
    "",
    `${F}${F.slice(1)}md`,
    F,
    "{inside} <https://example.com>",
    F,
    `${F}${F.slice(1)}`,
  ),
  "docs/guides/meta.json": JSON.stringify({ title: "Guides", defaultOpen: true, collapsible: false, pages: ["board", "later"] }, null, 2),
  // A placeholder: a page of the final map with its real title and description, and nothing else yet.
  "docs/guides/later.mdx": lines("---", "title: Later", "description: A page still to come.", "---", "", "This page is being written."),
  "docs/guides/board.mdx": lines(
    "---",
    "title: Board",
    "description: The board.",
    "tags: [board, kanban-pane, v2]",
    "---",
    "",
    "Back to [the start](../index.mdx#usage), [here](./board.mdx), or the [top](#top).",
    "",
    "[ref]: ../index.mdx",
  ),
  "docs/assets/screens/board.light.png": "png",
  "docs/assets/screens/board.dark.png": "png",
  "docs/assets/flow.gif": "gif",
  "docs/assets/flow.dark.gif": "gif",
  "docs/assets/banner.gif": "gif",
  "docs/assets/banner.dark.gif": "gif",
};

/** A temp root holding VALID with `edits` laid over it: a string writes a file, null removes one. */
function docsTree(t, edits = {}) {
  const root = tempDir(t, "docs-lint-");
  for (const [rel, content] of Object.entries({ ...VALID, ...edits })) {
    if (content === null) continue;
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

/** Assert one finding at file:line whose message matches; show every finding when none does. */
function expectFinding(findings, file, line, message) {
  const hit = findings.find((f) => f.file === file && f.line === line && message.test(f.message));
  assert.ok(hit, `want ${file}:${line} ${message}, got:\n${findings.map((f) => `${f.file}:${f.line}: ${f.message}`).join("\n") || "(none)"}`);
}

test("a tree that uses every allowed construct yields no finding", (t) => {
  assert.deepEqual(lintDocs(docsTree(t)), []);
});

test("the tree is live only once docs/meta.json exists", (t) => {
  assert.equal(isLive(docsTree(t)), true);
  assert.equal(isLive(docsTree(t, { "docs/meta.json": null })), false);
});

const BAD = "docs/bad.mdx";
const cases = [
  ["frontmatter without a description", { [BAD]: lines("---", "title: X", "---", "", "Text.") }, BAD, 1, /description/],
  ["frontmatter with an empty title", { [BAD]: lines("---", 'title: ""', "description: D", "---", "", "Text.") }, BAD, 2, /title/],
  ["a page with no frontmatter", { [BAD]: lines("Text.") }, BAD, 1, /frontmatter/],
  ["an import line", { [BAD]: page("import X from 'y';") }, BAD, 6, /import/],
  ["an export line", { [BAD]: page("export const a = 1;") }, BAD, 6, /export/],
  ["a brace in prose", { [BAD]: page("Some {thing}.") }, BAD, 6, /brace/],
  ["an escaped brace", { [BAD]: page("Some \\{thing\\}.") }, BAD, 6, /brace/],
  ["an escaped <", { [BAD]: page("a \\< b") }, BAD, 6, /bare </],
  ["an HTML comment", { [BAD]: page("<!-- hidden -->") }, BAD, 6, /comment/],
  ["an autolink", { [BAD]: page("See <https://example.com>.") }, BAD, 6, /autolink/],
  ["a bare <", { [BAD]: page("Text.", "a < b") }, BAD, 7, /bare </],
  ["a lowercase tag", { [BAD]: page("<div>hi</div>") }, BAD, 6, /<div>/],
  ["an unknown component", { [BAD]: page("<Banner />") }, BAD, 6, /Banner/],
  ["tags that do not nest", { [BAD]: page("<Steps>", "<Step>", "x", "</Steps>") }, BAD, 9, /<\/Steps>.*<Step>/],
  ["a tag never closed", { [BAD]: page("<Steps>", "x") }, BAD, 6, /never closed/],
  ["items= on Tabs", { [BAD]: page('<Tabs items={["a", "b"]}>', "</Tabs>") }, BAD, 6, /items/],
  ["a {} attribute", { [BAD]: page("<Callout title={x}>", "x", "</Callout>") }, BAD, 6, /\{/],
  ["an icon attribute", { [BAD]: page('<Card title="a" icon="x" />') }, BAD, 6, /icon/],
  ["Callout type=\"tip\"", { [BAD]: page('<Callout type="tip">x</Callout>') }, BAD, 6, /type="tip"/],
  ["an attribute a component does not take", { [BAD]: page('<Step title="x">y</Step>') }, BAD, 6, /title/],
  ["a markdown image", { [BAD]: page("![flow](./assets/flow.gif)") }, BAD, 6, /Figure/],
  ["a Figure without alt", { [BAD]: page('<Figure src="./assets/flow.gif" />') }, BAD, 6, /alt/],
  ["a Figure whose src is not on disk", { [BAD]: page('<Figure src="./assets/none.png" alt="x" />') }, BAD, 6, /none\.png/],
  ["a Figure outside docs/assets", { [BAD]: page('<Figure src="./index.mdx" alt="x" />'), }, BAD, 6, /docs\/assets/],
  ["a Figure naming the dark sibling", { [BAD]: page('<Figure src="./assets/flow.dark.gif" alt="x" />') }, BAD, 6, /dark/],
  ["an orphan asset", { "docs/assets/stray.png": "png" }, "docs/assets/stray.png", 1, /no Figure/],
  ["a link without .mdx", { [BAD]: page("[b](./guides/board)") }, BAD, 6, /\.\/guides\/board\.mdx/],
  ["a link to no page", { [BAD]: page("[b](./guides/none.mdx)") }, BAD, 6, /no page/],
  ["a link leaving docs/", { [BAD]: page("[r](../README.md)") }, BAD, 6, /https:\/\/github\.com\/protospatial\/protoform\/blob\/main\/README\.md/],
  ["an http: link", { [BAD]: page("[e](http://example.com)") }, BAD, 6, /https:/],
  ["a site-absolute link", { [BAD]: page("[e](/guides/board)") }, BAD, 6, /relative/],
  ["an http: Card href", { [BAD]: page('<Card title="e" href="http://example.com" />') }, BAD, 6, /https:/],
  ["a meta.json with root", { "docs/meta.json": lines("{", '  "title": "T",', '  "root": true,', '  "pages": ["index", "guides"]', "}") }, "docs/meta.json", 3, /root/],
  ["a meta.json with icon", { "docs/meta.json": lines("{", '  "title": "T",', '  "icon": "Book",', '  "pages": ["index", "guides"]', "}") }, "docs/meta.json", 3, /icon/],
  ["a meta.json defaultOpen that is not a boolean", { "docs/guides/meta.json": lines("{", '  "title": "T",', '  "defaultOpen": "yes",', '  "pages": ["board", "later"]', "}") }, "docs/guides/meta.json", 3, /defaultOpen.*true or false/],
  ["a meta.json collapsible that is not a boolean", { "docs/guides/meta.json": lines("{", '  "title": "T",', '  "collapsible": 1,', '  "pages": ["board", "later"]', "}") }, "docs/guides/meta.json", 3, /collapsible.*true or false/],
  ["a meta.json with no pages", { "docs/guides/meta.json": lines("{", '  "title": "T"', "}") }, "docs/guides/meta.json", 1, /pages/],
  ["a pages entry with no file", { "docs/guides/meta.json": lines("{", '  "title": "T",', '  "pages": [', '    "board",', '    "missing"', "  ]", "}") }, "docs/guides/meta.json", 5, /missing/],
  ["a stray .md file", { "docs/notes.md": "# Notes\n" }, "docs/notes.md", 1, /\.mdx/],
  ["tags with two items", { [BAD]: tagged("tags: [one, two]") }, BAD, 4, /three to seven/],
  ["tags with eight items", { [BAD]: tagged("tags: [a, b, c, d, e, f, g, h]") }, BAD, 4, /three to seven/],
  ["an uppercase tag", { [BAD]: tagged("tags: [install, Upgrade, plugin]") }, BAD, 4, /Upgrade/],
  ["a tag with an underscore", { [BAD]: tagged("tags: [install, plugin_directory, upgrade]") }, BAD, 4, /plugin_directory/],
  ["a tag with a space", { [BAD]: tagged("tags: [install, plugin directory, upgrade]") }, BAD, 4, /plugin directory/],
  ["a duplicate tag", { [BAD]: tagged("tags: [install, upgrade, install]") }, BAD, 4, /install.*twice/],
  ["a block-style tags list", { [BAD]: tagged("tags:", "  - install", "  - upgrade", "  - plugin") }, BAD, 4, /flow list/],
  ["an em-dash", { [BAD]: page("A dash — here.") }, BAD, 6, /em-dash/],
  ["an emoji", { [BAD]: page("Ship it \u{1F680}.") }, BAD, 6, /emoji/],
  ["a placeholder added to", { [BAD]: page("Some text first.", "", "This page is being written.") }, BAD, 8, /placeholder/],
  ["a page its folder's meta.json does not list", { "docs/guides/extra.mdx": lines("---", "title: Extra", "description: D.", "---", "", "Text.") }, "docs/guides/extra.mdx", 1, /docs\/guides\/meta\.json does not list this page; add "extra" to its pages/],
  ["a folder of pages with no meta.json", { "docs/more/a.mdx": lines("---", "title: A", "description: D.", "---", "", "Text.") }, "docs/more/a.mdx", 1, /docs\/more\/ holds pages and no meta\.json; add docs\/more\/meta\.json/],
  ["a folder its parent's meta.json does not list", { "docs/guides/sub/meta.json": JSON.stringify({ title: "Sub", pages: ["a"] }), "docs/guides/sub/a.mdx": lines("---", "title: A", "description: D.", "---", "", "Text.") }, "docs/guides/sub/meta.json", 1, /docs\/guides\/meta\.json does not list this folder; add "sub" to its pages/],
  ["an em-dash in a generated reference page", { "docs/reference/area.mdx": page("A — B.") }, "docs/reference/area.mdx", 6, /em-dash/],
];

// A link to the site, from a file outside docs/, names a page that exists:
// <base>/<path> is docs/<path>.mdx or docs/<path>/index.mdx, the base docs/index.mdx.
const SITE = DOCS_SITE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MANIFEST = "plugins/protoform/.claude-plugin/plugin.json";
cases.push(
  ["a site link to no page", { "README.md": lines("# x", '<img src="docs/assets/banner.gif">', "", `Read ${DOCS_SITE}/guides/none.`) }, "README.md", 4, /guides\/none.*docs\/guides\/none\.mdx.*docs\/guides\/none\/index\.mdx/],
  ["a site link with a trailing slash", { "CONTRIBUTING.md": lines("# c", "", `See [the board](${DOCS_SITE}/guides/board/).`) }, "CONTRIBUTING.md", 3, new RegExp(`trailing slash.*write ${SITE}/guides/board(?!/)`)],
  ["the base with a trailing slash", { "CONTRIBUTING.md": lines("# c", `${DOCS_SITE}/`) }, "CONTRIBUTING.md", 2, new RegExp(`write ${SITE}(?!/)`)],
  ["a manifest URL to no page", { [MANIFEST]: lines("{", `  "documentationUrl": "${DOCS_SITE}/gone"`, "}") }, MANIFEST, 2, /docs\/gone\.mdx/],
  ["a site link in the plugin's README", { "plugins/protoform/README.md": lines("# p", `[x](${DOCS_SITE}/guide/x)`) }, "plugins/protoform/README.md", 2, /docs\/guide\/x\.mdx/],
);

test("site links to a page, to a folder's index, and to the base pass, a #hash ignored", (t) => {
  const root = docsTree(t, {
    "docs/guides/index.mdx": lines("---", "title: Guides", "description: The guides.", "---", "", "See [the board](./board.mdx)."),
    "docs/guides/meta.json": JSON.stringify({ title: "Guides", pages: ["index", "board", "later"] }, null, 2),
    // The last is a pattern, not a link: a URL that runs into a placeholder.
    "CONTRIBUTING.md": lines("# c", `${DOCS_SITE}/guides, ${DOCS_SITE}/guides/board#top, and ${DOCS_SITE}#start.`, `A page is \`${DOCS_SITE}/<path>\`.`),
    [MANIFEST]: JSON.stringify({ homepage: "https://github.com/protospatial/protoform", documentationUrl: DOCS_SITE }, null, 2),
  });
  assert.deepEqual(lintDocs(root), []);
});

for (const [name, edits, file, line, message] of cases) {
  test(`fails: ${name}`, (t) => {
    expectFinding(lintDocs(docsTree(t, edits)), file, line, message);
  });
}

test("every page is listed: by name, by a rest entry, or by !name; a generated page under docs/reference/ needs no listing", (t) => {
  const page = lines("---", "title: A", "description: D.", "---", "", "Text.");
  const root = docsTree(t, {
    "docs/guides/meta.json": JSON.stringify({ title: "Guides", pages: ["board", "later", "!hidden", "...deep"] }, null, 2),
    "docs/guides/hidden.mdx": page,
    "docs/guides/deep/meta.json": JSON.stringify({ title: "Deep", pages: ["..."] }, null, 2),
    "docs/guides/deep/a.mdx": page,
    "docs/reference/generated.mdx": page,
  });
  assert.deepEqual(lintDocs(root), []);
});

test("fails: a symlink under docs/", (t) => {
  const root = docsTree(t);
  try { fs.symlinkSync(path.join(root, "docs", "index.mdx"), path.join(root, "docs", "linked.mdx")); } catch (e) {
    t.skip(`this machine cannot make a symlink (${e.code}), so the case cannot be set up`);
    return;
  }
  expectFinding(lintDocs(root), "docs/linked.mdx", 1, /symlink/);
});

test("the command prints file:line: message and fails on a finding", (t) => {
  const bad = runNode("scripts/docs-lint.mjs", ["--root", docsTree(t, { [BAD]: page("Some {thing}.") })]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^docs\/bad\.mdx:6: .*brace/m);
  const good = runNode("scripts/docs-lint.mjs", ["--root", docsTree(t)]);
  assert.equal(good.status, 0, good.stdout);
  const dormant = runNode("scripts/docs-lint.mjs", ["--root", docsTree(t, { "docs/meta.json": null })]);
  assert.equal(dormant.status, 0);
  assert.match(dormant.stdout, /docs\/meta\.json/);
});

// ---- the style profile ------------------------------------------------------
// lintProfile holds a page to the writing profile's mechanical rules. The gate
// runs it on every page and fails a firm finding; a heuristic one is a note.
// One page conforms to everything; each case breaks one rule in it and asserts
// the line and message, and each rule has a passing edge beside it.

const OPENING = "A scheduled report is one message the app sends on a timer: you pick the project, the hour, and who gets it, and the app writes the report from what changed since the last one. A report only ever reads, so it never changes a project, whatever your role. Pick a daily report when a team works fast, or a weekly one when it does not.";
const ALT = "The report list with three rows, each naming a project and its hour";
const CAPTION = "Each row is one schedule.";
const CONFORMS = lines(
  "---",
  "title: Scheduled reports",
  "description: Have the app send a report on a schedule, and review what it sends.",
  "tags: [reports, schedules, automation, email]",
  "---",
  "",
  OPENING,
  "",
  "## What a report holds",
  "",
  "A report lists what changed, who changed it, and what is still open, with `Code Spans Like This Stay Out` and \"Quoted text, please, keeps its marks!\" of the reader's own.",
  "",
  "| You see | Why |",
  "|---|---|",
  "| A blank report | Nothing changed since the last one. |",
  "",
  `<Figure src="../assets/board.gif" alt="${ALT}" caption="${CAPTION}" />`,
  "",
  "### The Export dialog",
  "",
  "The dialog sends one report now. See [Scheduled reports](./reports.mdx) for the timer.",
  "",
  '<Callout type="warn" title="A sent report cannot be recalled">',
  "Once it leaves, it is in the reader's inbox.",
  "</Callout>",
  "",
  "## Setting it up",
  "",
  `${F}bash`,
  "Note: please simply run it! It is easy – here.",
  F,
  "",
  "<Steps>",
  "<Step>",
  "",
  "**Pick the project.** Open it from the sidebar, so the report knows what to read.",
  "",
  "</Step>",
  "</Steps>",
  "",
  "1. The project exists.",
  "2. You can read it.",
  "3. The hour is set.",
);
const PAGE = "docs/guide/reports.mdx";
const DIALOG = "The dialog sends one report now. See [Scheduled reports](./reports.mdx) for the timer.";

/** A temp root whose docs/ holds the given files; lintProfile on the named files (default: every page). */
function profileOf(t, files, only) {
  const root = tempDir(t, "docs-profile-");
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return lintProfile(root, only);
}
const swap = (from, to, text = CONFORMS) => { assert.ok(text.includes(from), `the page holds ${JSON.stringify(from)}`); return text.replace(from, to); };
const show = (findings) => findings.map((f) => `${f.file}:${f.line}: ${f.message}`).join("\n") || "(none)";
const words = (n, w = "word") => Array.from({ length: n }, () => w).join(" ");

test("profile: a page that conforms to everything yields no finding", (t) => {
  assert.deepEqual(profileOf(t, { [PAGE]: CONFORMS }), []);
});

const WRAPPED = `${OPENING.slice(0, 60)}\n${OPENING.slice(61)}`;
const LONG = Array.from({ length: 125 }, (_, i) => `word${i}`).join(" ");
const LIST = "1. The project exists.\n2. You can read it.\n3. The hour is set.";
const profileCases = [
  // 1. description
  ["a description under 55 characters", swap("review what it sends.", "go."), 3, /description is 49 characters.*55 to 75/],
  ["a description over 75 characters", swap("review what it sends.", "review what it sends to every member of the team."), 3, /description is 95 characters/],
  ["a description without a period", swap("review what it sends.", "review what it sends to you"), 3, /period/],
  ["a description of two sentences", swap("review what it sends.", "review it. Then send it."), 3, /one sentence/],
  // 2. title
  ["a title of six words", swap("title: Scheduled reports", "title: The reports the app sends you"), 2, /6 words.*one to five/],
  // 3. tags
  ["a page without tags", swap("tags: [reports, schedules, automation, email]\n", ""), 1, /no tags/],
  ["tags of two items", swap("tags: [reports, schedules, automation, email]", "tags: [reports, email]"), 4, /three to seven/],
  // 4. opening
  ["an opening that is a heading", swap(`${OPENING}\n\n## What`, "## What"), 7, /opening.*heading/],
  ["an opening that is a component", swap(OPENING, '<Callout title="A tip">Hi.</Callout>'), 7, /opening.*component/],
  ["an opening that is a list", swap(OPENING, "- One thing."), 7, /opening.*list/],
  ["an opening of 20 words", swap(OPENING, "A scheduled report is one message the app sends on a timer, to the people you pick, at the hour."), 7, /opening is 20 words.*40 to 110/],
  ["an opening of 125 words", swap(OPENING, LONG), 7, /opening is 125 words/],
  ["an opening that starts This page", swap(OPENING, `This page ${OPENING}`), 7, /"This page"/],
  ["an opening that starts In this", swap(OPENING, `In this ${OPENING}`), 7, /"In this"/],
  // 5. headings
  ["an H1 in the body", swap("## Setting it up", "# Setting it up"), 27, /H1/],
  ["an H4", swap("### The Export dialog", "#### The Export dialog"), 19, /H4.*H3/],
  ["a long page with no H2", swap("## Setting it up", "Setting it up.", swap("## What a report holds", `${words(100)}.`)), 1, /no H2/],
  ["a heading in title case", swap("## Setting it up", "## Setting It Up Now"), 27, /check.*sentence case/],
  // 6. banned heading names
  ["an Overview heading", swap("## Setting it up", "## Overview"), 27, /"Overview"/],
  ["a See also heading", swap("## Setting it up", "## See also"), 27, /"See also"/],
  ["How it works as an H2", swap("## Setting it up", "## How it works"), 27, /"How it works"/],
  // 7. length
  ["a page of more than 120 non-blank lines", CONFORMS + Array.from({ length: 100 }, (_, i) => `${i + 4}. The item.`).join("\n") + "\n", 1, /129 non-blank lines.*120/],
  ["a paragraph of 125 words", swap(DIALOG, LONG), 21, /125 words.*120/],
  ["a list item of 125 words", swap("2. You can read it.", `2. ${LONG}`), 42, /list item of 125 words.*120/],
  // 8. one paragraph per line
  ["a hard-wrapped paragraph", swap(OPENING, WRAPPED), 7, /hard-wrapped.*join/],
  ["a hard-wrapped list item", swap("2. You can read it.", "2. You can\n   read it."), 42, /hard-wrapped/],
  // 9. fence language
  ["a fence without a language", swap(`${F}bash`, F), 29, /language/],
  // 10. figures
  ["a Figure without a caption", swap(` caption="${CAPTION}"`, ""), 17, /caption/],
  ["a Figure with a short alt", swap(ALT, "The report list"), 17, /alt is 3 words.*eight/],
  ["a Figure whose alt is its caption", swap(CAPTION, ALT), 17, /alt.*caption/],
  // 11. callouts
  ["a callout titled Note", swap('title="A sent report cannot be recalled"', 'title="Note"'), 23, /titled "Note"/],
  ["a callout titled tip in lowercase", swap('title="A sent report cannot be recalled"', 'title="tip"'), 23, /titled "tip"/],
  ["a callout without a title", swap(' title="A sent report cannot be recalled"', ""), 23, /no title/],
  ["two callouts in a row", swap("</Callout>\n", '</Callout>\n\n<Callout title="Another one">Again.</Callout>\n'), 27, /two callouts in a row/],
  ["three callouts on a page", swap(LIST, `${LIST}\n\n<Callout title="One">A.</Callout>\n\nText.\n\n<Callout title="Two">B.</Callout>`), 49, /3 callouts.*two/],
  // 12. cards
  ["Cards on a page that is not an index", swap("## Setting it up", '<Cards>\n<Card title="A" href="./a.mdx" />\n</Cards>\n\n## Setting it up'), 27, /Cards.*index/],
  // 13. words and marks
  ["an en-dash", swap("what is still open", "what is still open – today"), 11, /en-dash/],
  ["please", swap("what is still open", "what is still open, please"), 11, /"please"/],
  ["a line starting Note:", swap("The dialog sends one report now.", "Note: the dialog sends one report now."), 21, /Note:/],
  ["simply", swap("The dialog sends one report now.", "The dialog simply sends one report now."), 21, /"simply"/],
  ["easy", swap("The dialog sends one report now.", "The dialog is easy to use."), 21, /"easy"/],
  ["an exclamation mark", swap("The dialog sends one report now.", "The dialog sends one report now!"), 21, /exclamation/],
  ["link text here", swap("See [Scheduled reports](./reports.mdx)", "See [here](./reports.mdx)"), 21, /link text "here"/],
  ["link text this page", swap("See [Scheduled reports](./reports.mdx)", "See [this page](./reports.mdx)"), 21, /link text "this page"/],
  ["link text that is a file name", swap("See [Scheduled reports](./reports.mdx)", "See [reports.mdx](./reports.mdx)"), 21, /link text "reports\.mdx"/],
  // 14. a numbered list that reads as a procedure
  ["a numbered list of bold imperative leads", swap(LIST, "1. **Open the project.** From the sidebar.\n2. **Pick the hour.** Any hour.\n3. **Save it.** Done."), 41, /check.*procedure.*Steps/],
];

for (const [name, text, line, message] of profileCases) {
  test(`profile fails: ${name}`, (t) => {
    const findings = profileOf(t, { [PAGE]: text });
    assert.ok(findings.some((f) => f.file === PAGE && f.line === line && message.test(f.message)), `want ${PAGE}:${line} ${message}, got:\n${show(findings)}`);
  });
}

const DESCRIPTION = "Have the app send a report on a schedule, and review what it sends.";
const profilePasses = [
  ["a description of exactly 55 characters", swap(DESCRIPTION, `${"x".repeat(54)}.`)],
  ["a description of exactly 75 characters", swap(DESCRIPTION, `${"x".repeat(74)}.`)],
  ["a quoted description holding a colon", swap(`description: ${DESCRIPTION}`, 'description: "Reports: have the app send one on a schedule, and review it."')],
  ["a title of five words", swap("title: Scheduled reports", "title: The reports the app sends")],
  ["seven tags", swap("tags: [reports, schedules, automation, email]", "tags: [a, b, c, d, e, f, g]")],
  ["an opening of exactly 40 words", swap(OPENING, words(40))],
  ["an opening of exactly 110 words", swap(OPENING, words(110))],
  ["a heading whose capitals are in code", swap("## Setting it up", "## Setting `Foo Bar Baz` up")],
  ["a heading with acronyms and one product noun", swap("## Setting it up", "## Setting the CI and API up in Miro")],
  ["How it works as an H3", swap("## Setting it up", "## Setting it up\n\n### How it works")],
  ["a hard break inside a code fence", swap("Note: please simply run it! It is easy – here.", "one\ntwo")],
  ["two callouts apart", `${CONFORMS}\n<Callout title="A last aside">A.</Callout>\n`],
  ["a numbered list of plain items", CONFORMS],
  ["a numbered list of bold labels", swap(LIST, "1. **Verdict**\n2. **Table**\n3. **Counts**")],
  ["a paragraph of exactly 120 words", swap(DIALOG, words(120))],
  ["a list item of exactly 120 words", swap("2. You can read it.", `2. ${words(120)}`)],
];
for (const [name, text] of profilePasses) {
  test(`profile passes: ${name}`, (t) => {
    assert.deepEqual(profileOf(t, { [PAGE]: text }), []);
  });
}

test("profile passes: How it works as an H2 on the page titled How it works", (t) => {
  assert.deepEqual(profileOf(t, { [PAGE]: swap("## Setting it up", "## How it works", swap("title: Scheduled reports", "title: How it works")) }), []);
});

test("profile passes: Cards on an index page", (t) => {
  assert.deepEqual(profileOf(t, { "docs/guide/index.mdx": swap("## Setting it up", '<Cards>\n<Card title="A" href="./reports.mdx" />\n</Cards>\n\n## Setting it up') }), []);
});

test("profile: the changelog page keeps what it says (no length, words, H2 or heading-case rule)", (t) => {
  const text = lines("---", "title: Changelog", "description: Every release of the plugin, newest first, as the changelog says.", "tags: [changelog, releases, versions]", "---", "",
    OPENING, "", "### Simply Renamed It All", "", "- **2.0.0**: Simply Renamed It All! Please Upgrade – Now.", "", LONG, "", ...Array.from({ length: 130 }, (_, i) => `- **0.${i}.0**: a release.`));
  assert.deepEqual(profileOf(t, { "docs/reference/changelog.mdx": text }), []);
  assert.ok(profileOf(t, { "docs/guide/log.mdx": text }).length > 0, "the same page elsewhere has findings");
});

// A measured finding is one numbered item that opens on its claim in bold and
// holds the run that showed it, so on a known-limits findings page it is not a
// procedure and may run past the word cap; the same list anywhere else is held.
const FINDINGS = swap(LIST, `1. **The host refuses it.** ${LONG}\n2. **The hook sees it.** Once.\n3. **The data is deleted.** Twice.`);
test("profile: a known-limits findings list is neither a procedure nor held to the word cap, and only there", (t) => {
  assert.deepEqual(profileOf(t, { "docs/known-limits/plan-gate.mdx": FINDINGS }), []);
  const elsewhere = profileOf(t, { "docs/known-limits/directory-install.mdx": FINDINGS }).map((f) => f.check).sort();
  assert.deepEqual(elsewhere, ["length", "procedure"], "another page in the folder is held");
});

test("profile: the heading-case and procedure checks are heuristics, so their findings are notes; the rest fail", (t) => {
  const findings = profileOf(t, { [PAGE]: swap("## Setting it up", "## Setting It Up Now", swap(LIST, "1. **Open it.** A.\n2. **Pick it.** B.\n3. **Save it.** C.")) });
  assert.deepEqual(findings.map((f) => [f.check, f.severity]), [["headings", "note"], ["procedure", "note"]], show(findings));
  const firm = profileOf(t, { [PAGE]: swap(`${F}bash`, F) });
  assert.deepEqual(firm.map((f) => [f.check, f.severity]), [["fence-language", "fail"]], show(firm));
});

test("profile: files name the pages to check, and omitted means every page", (t) => {
  const files = { [PAGE]: CONFORMS, "docs/guide/bad.mdx": swap("title: Scheduled reports", "title: One two three four five six") };
  assert.deepEqual(profileOf(t, files, [PAGE]), []);
  assert.deepEqual(profileOf(t, files).map((f) => f.file), ["docs/guide/bad.mdx"]);
});

test("profile: a placeholder fails the opening rule", (t) => {
  const findings = profileOf(t, { [PAGE]: lines("---", "title: Later", "description: A page still to come, with a description long enough.", "tags: [a, b, c]", "---", "", "This page is being written.") });
  assert.ok(findings.some((f) => f.line === 7 && /opening/.test(f.message)), show(findings));
});

test("the command takes --profile with files and folders, prints findings, and fails on any firm one", (t) => {
  const root = tempDir(t, "docs-profile-cli-");
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("docs/meta.json", JSON.stringify({ title: "T", pages: ["guide"] }));
  write(PAGE, CONFORMS);
  write("docs/admin/bad.mdx", swap("title: Scheduled reports", "title: One two three four five six"));
  write("README.md", "# r\n");
  const good = runNode("scripts/docs-lint.mjs", ["--root", root, "--profile", path.join(root, "docs/guide")]);
  assert.equal(good.status, 0, good.stdout);
  const bad = runNode("scripts/docs-lint.mjs", ["--root", root, "--profile", path.join(root, "docs/guide"), path.join(root, "docs/admin/bad.mdx")]);
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stdout, /^docs\/admin\/bad\.mdx:2: .*one to five/m);
  // A heuristic finding alone is printed as a note and does not fail the run.
  write("docs/notes/case.mdx", swap("## Setting it up", "## Setting It Up Now"));
  const noted = runNode("scripts/docs-lint.mjs", ["--root", root, "--profile", path.join(root, "docs/notes")]);
  assert.equal(noted.status, 0, noted.stdout);
  assert.match(noted.stdout, /^note: docs\/notes\/case\.mdx:27: check "Setting It Up Now" is in sentence case/m);
  const outside = runNode("scripts/docs-lint.mjs", ["--root", root, "--profile", path.join(root, "README.md")]);
  assert.equal(outside.status, 1);
  assert.match(outside.stdout, /under docs\//);
});

// ---- figure sources ---------------------------------------------------------
// The site renders a figure live from its source where this repo has one, so
// three things about the sources are part of the contract: a GIF a page shows
// has a folder of its own name, a source imports only `react`, the packages the
// kit's 3D tier is drawn with, and files in the figures folder, and nothing in one reads a timer, a random number, or the
// wall clock.
const FIGURES = ".agents/picture-this/figures";
const FIGURE_TREE = {
  ".agents/picture-this.json": JSON.stringify({ version: 1, figuresDir: FIGURES, stillsDir: "docs/assets/figures" }),
  "docs/assets/figures/one-window.gif": "gif",
  "docs/assets/figures/one-window.dark.gif": "gif",
  // The worked example's GIF is drawn from the plugin's own study: it has no folder here, by name.
  "docs/assets/iso-flow.gif": "gif",
  "docs/assets/iso-flow.dark.gif": "gif",
  [`${FIGURES}/one-window/figure.tsx`]: lines(
    '"use client";',
    'import type { ReactNode } from "react";',
    "import {",
    "  Stage,",
    "  useFigure,",
    '} from "../kit/stage";',
    'import data from "./model.json";',
    "export default function Figure() { return null; }",
  ),
  [`${FIGURES}/one-window/model.json`]: "{}\n",
  [`${FIGURES}/kit/stage.tsx`]: lines(
    '"use client";',
    'import { useEffect } from "react";',
    'import "./kit.css";',
    "// A comment may say setTimeout or Math.random: it runs nothing.",
    "export const Stage = () => { requestAnimationFrame(() => {}); return null; };",
    "export const useFigure = () => 0;",
  ),
  [`${FIGURES}/kit/kit.css`]: ".pt-stage {}\n",
};

function figureFindings(t, edits = {}) {
  const root = tempDir(t, "docs-figures-");
  for (const [rel, content] of Object.entries({ ...FIGURE_TREE, ...edits })) {
    if (content === null) continue;
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return lintFigureSources(root);
}
const figureFinding = (found, file, line, message) => assert.ok(
  found.some((f) => f.file === file && f.line === line && message.test(f.message)),
  `no finding at ${file}:${line} matching ${message}; got ${JSON.stringify(found, null, 2)}`,
);

test("figure sources: a tree that keeps the three rules yields nothing, and so does this checkout", (t) => {
  assert.deepEqual(figureFindings(t), []);
  assert.deepEqual(lintFigureSources(REPO), []);
  // A repo that draws no figure has nothing to hold.
  assert.deepEqual(figureFindings(t, Object.fromEntries(Object.keys(FIGURE_TREE).map((k) => [k, null]))), []);
});

test("figure sources: a GIF a page can show has a source folder of its own name", (t) => {
  const found = figureFindings(t, { "docs/assets/figures/lost.gif": "gif", "docs/assets/figures/lost.dark.gif": "gif" });
  figureFinding(found, "docs/assets/figures/lost.gif", 1, /has no source: the site draws a figure from \.agents\/picture-this\/figures\/lost\/figure\.tsx/);
  assert.equal(found.length, 1, "the dark sibling is the same figure, and the worked example is exempt by name");
  // A folder with no figure.tsx in it is not a source.
  figureFinding(figureFindings(t, { [`${FIGURES}/one-window/figure.tsx`]: null }), "docs/assets/figures/one-window.gif", 1, /has no source/);
});

test("figure sources: the config names the figures folder, where there is a GIF to find a source for", (t) => {
  figureFinding(figureFindings(t, { ".agents/picture-this.json": JSON.stringify({ version: 1 }) }), ".agents/picture-this.json", 1, /has no figuresDir/);
  figureFinding(figureFindings(t, { ".agents/picture-this.json": null }), ".agents/picture-this.json", 1, /is missing/);
  figureFinding(figureFindings(t, { ".agents/picture-this.json": JSON.stringify({ figuresDir: "figures/nowhere" }) }), ".agents/picture-this.json", 1, /figuresDir names figures\/nowhere, which is no folder/);
});

test("figure sources: a 3D figure imports exactly the packages the kit's 3D tier is drawn with", (t) => {
  const figure = `${FIGURES}/one-window/figure.tsx`, scene = `${FIGURES}/kit/three/scene.tsx`;
  const drawn = lines(
    '"use client";',
    'import { LatheGeometry } from "three";',
    'import type { Shape } from "three";',
    'import { SVGLoader } from "three/addons/loaders/SVGLoader.js";',
    'import { Canvas } from "@react-three/fiber";',
    'import { RoundedBox } from "@react-three/drei";',
    "export default function Figure() { return null; }",
  );
  const portal = lines('import { createPortal } from "react-dom";', "export const Scene3D = () => null;");
  assert.deepEqual(figureFindings(t, { [figure]: drawn, [scene]: portal }), []);
  // The kit's 3D tier hands its canvas to the stage through react-dom; a figure has no use for it.
  figureFinding(figureFindings(t, { [figure]: portal }), figure, 1, /imports "react-dom"/);
  figureFinding(figureFindings(t, { [`${FIGURES}/kit/stage.tsx`]: portal }), `${FIGURES}/kit/stage.tsx`, 1, /imports "react-dom"/);
  // A neighbour of an allowed package is not allowed with it.
  const near = ["three/webgpu", "three/examples/jsm/loaders/SVGLoader.js", "three/addons/loaders/HDRLoader.js", "three-stdlib", "@react-three/postprocessing", "@react-three/drei/native", "@react-three/fiber/native"];
  const found = figureFindings(t, { [figure]: lines(...near.map((spec) => `import "${spec}";`)) });
  near.forEach((spec, i) => figureFinding(found, figure, i + 1, new RegExp(`imports "${spec.replace(/[.]/g, "\\.")}"`)));
  assert.equal(found.length, near.length);
});

test("figure sources: a source imports react and files in the figures folder, and nothing else", (t) => {
  const figure = `${FIGURES}/one-window/figure.tsx`;
  const withLines = (...extra) => figureFindings(t, { [figure]: lines('"use client";', ...extra, "export default function Figure() { return null; }") });
  const found = withLines(
    'import * as PIXI from "pixi.js";',
    'import { motion } from "framer-motion";',
    'import { readJson } from "../../../../scripts/lib.mjs";',
    'import gone from "./gone";',
    'export { thing } from "lodash";',
    'const later = () => import("d3");',
    'const fs = require("node:fs");',
    'import "react-dom";',
  );
  figureFinding(found, figure, 2, /imports "pixi\.js": a figure source imports only react, the packages the kit's 3D tier uses, and files in the figures folder/);
  figureFinding(found, figure, 3, /imports "framer-motion"/);
  figureFinding(found, figure, 4, /imports "\.\.\/\.\.\/\.\.\/\.\.\/scripts\/lib\.mjs", which leaves the figures folder/);
  figureFinding(found, figure, 5, /imports "\.\/gone", which names no file/);
  figureFinding(found, figure, 6, /imports "lodash"/);
  figureFinding(found, figure, 7, /imports "d3"/);
  figureFinding(found, figure, 8, /imports "node:fs"/);
  figureFinding(found, figure, 9, /imports "react-dom"/);
  assert.equal(found.length, 8);
  // A specifier is reported on its own line, however the statement is laid out.
  figureFinding(withLines("import {", "  a,", '} from "pixi.js";'), figure, 4, /imports "pixi\.js"/);
});

test("figure sources: a figure draws from its clock, so no timer, random number, or wall clock", (t) => {
  const figure = `${FIGURES}/one-window/figure.tsx`;
  const found = figureFindings(t, { [figure]: lines(
    '"use client";',
    "const a = setTimeout(() => {}, 10);",
    "const b = setInterval(() => {}, 10);",
    "const c = Math.random();",
    "const d = Date.now();",
    "const e = new Date();",
    "const f = crypto.randomUUID();",
    "const g = performance.now();",
    "/* setInterval in a block comment",
    "   and Math.random on its second line */",
    "const h = 1; // Date.now in a line comment",
    "export default function Figure() { return null; }",
  ) });
  figureFinding(found, figure, 2, /calls setTimeout: a figure is drawn as a function of its clock/);
  figureFinding(found, figure, 3, /calls setInterval/);
  figureFinding(found, figure, 4, /calls Math\.random/);
  figureFinding(found, figure, 5, /calls Date\.now/);
  figureFinding(found, figure, 6, /calls new Date/);
  figureFinding(found, figure, 7, /calls crypto\.randomUUID/);
  figureFinding(found, figure, 8, /calls performance\.now/);
  assert.equal(found.length, 7, "a name in a comment runs nothing");
});

test("figure sources: --figures prints each finding and fails, and passes a clean tree", (t) => {
  const root = tempDir(t, "docs-figures-cli-");
  const write = (rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };
  for (const [rel, content] of Object.entries(FIGURE_TREE)) write(rel, content);
  const clean = runNode("scripts/docs-lint.mjs", ["--root", root, "--figures"]);
  assert.equal(clean.status, 0, clean.stdout);
  assert.match(clean.stdout, /^docs-lint --figures: the figure sources meet the contract$/m);
  write(`${FIGURES}/one-window/figure.tsx`, 'import x from "d3";\n');
  const bad = runNode("scripts/docs-lint.mjs", ["--root", root, "--figures"]);
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stdout, /^\.agents\/picture-this\/figures\/one-window\/figure\.tsx:1: imports "d3"/m);
});
