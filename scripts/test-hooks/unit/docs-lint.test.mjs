// scripts/docs-lint.mjs against small docs/ trees built in a temp folder: one
// tree that uses every construct the contract allows and yields no finding,
// then that tree with one rule broken at a time, each case asserting the file
// and line of the finding it expects. The contract is in
// .agents/rules/dev-rules.md, "The docs tree".
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { isLive, lintDocs } from "../../docs-lint.mjs";
import { DOCS_SITE } from "../../lib.mjs";
import { runNode, tempDir } from "./helpers.mjs";

const F = "```";
const lines = (...l) => `${l.join("\n")}\n`;
// A page whose body starts on line 6, so a one-line body's finding is on line 6.
const page = (...body) => lines("---", "title: A page", "description: A page that breaks one rule.", "---", "", ...body);

const VALID = {
  "README.md": lines("# x", '<img src="docs/assets/banner.gif">', '<source srcset="docs/assets/banner.dark.gif">',
    `The docs are at ${DOCS_SITE}, the board at ${DOCS_SITE}/guides/board#lanes.`),
  "docs/meta.json": JSON.stringify({
    title: "Agentic Engineering",
    description: "The docs.",
    pages: ["index", "---Guides---", "guides", "[GitHub](https://github.com/NCMcClure/agentic-engineering)",
      "external:[Site](https://example.com)", "...", "z...a", "...guides", "!drafts"],
  }, null, 2),
  "docs/index.mdx": lines(
    "---",
    "title: Agentic Engineering",
    'description: "One plugin, eight areas."',
    "---",
    "",
    "Read [the board](./guides/board.mdx#lanes), [GitHub](https://github.com/NCMcClure/agentic-engineering),",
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
    '    href="https://github.com/NCMcClure/agentic-engineering"',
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
  "docs/guides/meta.json": JSON.stringify({ title: "Guides", pages: ["board", "later"] }, null, 2),
  // A placeholder: a page of the final map with its real title and description, and nothing else yet.
  "docs/guides/later.mdx": lines("---", "title: Later", "description: A page still to come.", "---", "", "This page is being written."),
  "docs/guides/board.mdx": lines(
    "---",
    "title: Board",
    "description: The board.",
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
  ["a link leaving docs/", { [BAD]: page("[r](../README.md)") }, BAD, 6, /https:\/\/github\.com\/NCMcClure\/agentic-engineering\/blob\/main\/README\.md/],
  ["an http: link", { [BAD]: page("[e](http://example.com)") }, BAD, 6, /https:/],
  ["a site-absolute link", { [BAD]: page("[e](/guides/board)") }, BAD, 6, /relative/],
  ["an http: Card href", { [BAD]: page('<Card title="e" href="http://example.com" />') }, BAD, 6, /https:/],
  ["a meta.json with root", { "docs/meta.json": lines("{", '  "title": "T",', '  "root": true,', '  "pages": ["index", "guides"]', "}") }, "docs/meta.json", 3, /root/],
  ["a meta.json with no pages", { "docs/guides/meta.json": lines("{", '  "title": "T"', "}") }, "docs/guides/meta.json", 1, /pages/],
  ["a pages entry with no file", { "docs/guides/meta.json": lines("{", '  "title": "T",', '  "pages": [', '    "board",', '    "missing"', "  ]", "}") }, "docs/guides/meta.json", 5, /missing/],
  ["a stray .md file", { "docs/notes.md": "# Notes\n" }, "docs/notes.md", 1, /\.mdx/],
  ["an em-dash", { [BAD]: page("A dash — here.") }, BAD, 6, /em-dash/],
  ["an emoji", { [BAD]: page("Ship it \u{1F680}.") }, BAD, 6, /emoji/],
  ["a placeholder added to", { [BAD]: page("Some text first.", "", "This page is being written.") }, BAD, 8, /placeholder/],
  ["an em-dash in a generated reference page", { "docs/reference/area.mdx": page("A — B.") }, "docs/reference/area.mdx", 6, /em-dash/],
];

// A link to the site, from a file outside docs/, names a page that exists:
// <base>/<path> is docs/<path>.mdx or docs/<path>/index.mdx, the base docs/index.mdx.
const SITE = DOCS_SITE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MANIFEST = "plugins/agentic-engineering/.claude-plugin/plugin.json";
cases.push(
  ["a site link to no page", { "README.md": lines("# x", '<img src="docs/assets/banner.gif">', "", `Read ${DOCS_SITE}/guides/none.`) }, "README.md", 4, /guides\/none.*docs\/guides\/none\.mdx.*docs\/guides\/none\/index\.mdx/],
  ["a site link with a trailing slash", { "CONTRIBUTING.md": lines("# c", "", `See [the board](${DOCS_SITE}/guides/board/).`) }, "CONTRIBUTING.md", 3, new RegExp(`trailing slash.*write ${SITE}/guides/board(?!/)`)],
  ["the base with a trailing slash", { "CONTRIBUTING.md": lines("# c", `${DOCS_SITE}/`) }, "CONTRIBUTING.md", 2, new RegExp(`write ${SITE}(?!/)`)],
  ["a manifest URL to no page", { [MANIFEST]: lines("{", `  "documentationUrl": "${DOCS_SITE}/gone"`, "}") }, MANIFEST, 2, /docs\/gone\.mdx/],
  ["a site link in the plugin's README", { "plugins/agentic-engineering/README.md": lines("# p", `[x](${DOCS_SITE}/areas/x)`) }, "plugins/agentic-engineering/README.md", 2, /docs\/areas\/x\.mdx/],
);

test("site links to a page, to a folder's index, and to the base pass, a #hash ignored", (t) => {
  const root = docsTree(t, {
    "docs/guides/index.mdx": lines("---", "title: Guides", "description: The guides.", "---", "", "See [the board](./board.mdx)."),
    "docs/guides/meta.json": JSON.stringify({ title: "Guides", pages: ["index", "board", "later"] }, null, 2),
    // The last is a pattern, not a link: a URL that runs into a placeholder.
    "CONTRIBUTING.md": lines("# c", `${DOCS_SITE}/guides, ${DOCS_SITE}/guides/board#top, and ${DOCS_SITE}#start.`, `A page is \`${DOCS_SITE}/<path>\`.`),
    [MANIFEST]: JSON.stringify({ homepage: "https://github.com/NCMcClure/agentic-engineering", documentationUrl: DOCS_SITE }, null, 2),
  });
  assert.deepEqual(lintDocs(root), []);
});

for (const [name, edits, file, line, message] of cases) {
  test(`fails: ${name}`, (t) => {
    expectFinding(lintDocs(docsTree(t, edits)), file, line, message);
  });
}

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
