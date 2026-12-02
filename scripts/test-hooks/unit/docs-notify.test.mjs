// The docs-notify workflow, read as text: it tells the docs site that docs/
// changed on main, and nothing else. It runs on a push to main that touches
// docs/, never for a pull request or by hand, never in a fork, holds no
// token of the repo's own, checks nothing out, and keeps the response out of
// this repo's public logs. The site's own repo is never named here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { REPO } from "./helpers.mjs";

const FILE = path.join(REPO, ".github", "workflows", "docs-notify.yml");
const text = fs.readFileSync(FILE, "utf8");
const onBlock = /^on:\n((?:[ \t]+.*\n)+)/m.exec(text)?.[1] ?? "";

test("it runs on a push to main that touches docs/, and on nothing else", () => {
  assert.match(onBlock, /^ {2}push:$/m);
  assert.deepEqual([...onBlock.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]), ["push"]);
  assert.match(onBlock, /branches: \[main\]/);
  assert.match(onBlock, /paths: \["docs\/\*\*"\]/);
  assert.doesNotMatch(text, /pull_request/);
  assert.doesNotMatch(text, /workflow_dispatch/);
});

test("it holds no permission, checks nothing out, and runs only in this repo", () => {
  assert.match(text, /^permissions: \{\}$/m);
  assert.doesNotMatch(text, /actions\/checkout/);
  assert.match(text, /^ {4}if: github\.repository == 'NCMcClure\/agentic-engineering'$/m);
  assert.match(text, /^ {4}runs-on: ubuntu-latest$/m);
});

test("the one step runs only when both secrets are set, and discards the response", () => {
  assert.match(text, /DOCS_NOTIFY_URL: \$\{\{ secrets\.DOCS_NOTIFY_URL \}\}/);
  assert.match(text, /DOCS_NOTIFY_TOKEN: \$\{\{ secrets\.DOCS_NOTIFY_TOKEN \}\}/);
  assert.match(text, /if: env\.DOCS_NOTIFY_URL != '' && env\.DOCS_NOTIFY_TOKEN != ''/);
  assert.equal(text.match(/\bcurl\b/g)?.length, 1, "exactly one curl");
  assert.match(text, /curl --fail --silent --show-error -o \/dev\/null -X POST "\$DOCS_NOTIFY_URL"/);
  assert.match(text, /-d '\{"ref":"main","inputs":\{"project":"agentic-engineering"\}\}'/);
  // Nothing from the event reaches the shell: the only expressions are the guard and the two secrets.
  const expressions = [...text.matchAll(/\$\{\{([^}]*)\}\}/g)].map((m) => m[1].trim());
  assert.deepEqual(expressions.filter((e) => !/^secrets\.DOCS_NOTIFY_(URL|TOKEN)$/.test(e) && e !== "github.workflow"), []);
});

test("two quick pushes do not race", () => {
  assert.match(text, /^concurrency:\n {2}group: .*\$\{\{ github\.workflow \}\}.*\n {2}cancel-in-progress: true$/m);
});

test("the site's own repo is never named", () => {
  assert.doesNotMatch(text.toLowerCase(), /portfolio/);
});
