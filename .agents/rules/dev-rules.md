# Protoform dev rules

The contract for maintaining this plugin's repository, for humans and agents alike.
`scripts/validate.mjs` enforces the checkable rules; CI runs it on every push
and PR. When a rule changes, change the check in the same commit.

## Stack

- Node 22, stdlib only, `.mjs`: no dependencies, no lockfile, no build step.
- No Python or shell in the plugin. A non-Node file that has to stay is listed
  by exact path in `NON_NODE_ALLOWLIST` in validate, with the reason.
- Set `process.exitCode` and let Node unwind; never call `process.exit()`. A
  hook's stdout is its whole contract, and an early exit can cut it short or
  crash Node 24. Validate fails a call in any Node file under `plugins/` or
  `scripts/`, a test's `node -e` line included.

## Layout invariants

- The repo ships one plugin, `plugins/protoform/`, and `plugins/`
  holds no other directory. What is new goes in as an area.
- The plugin holds `.claude-plugin/` (`plugin.json` and `icon.png`), `README.md`, `CHANGELOG.md`,
  `LICENSE`, `hooks/`, `lib/`, `agents/`, `bin/`, `.mcp.json`, and `skills/`: the entry
  skill and the areas, nothing else.
- What several areas use sits once, in `lib/`, with a suite of its own name.
  A file a route copies into a user's repo is the one exception, held
  hash-equal to the one in `lib/` (`HASH_PAIRS` in `scripts/lib.mjs`).
- The plugin never references a file outside its own directory: an install is
  a cached copy. `${CLAUDE_PLUGIN_ROOT}` is replaced on update, so state that
  has to last goes under `${CLAUDE_PLUGIN_DATA}/<area>/` (`lib/data-home.mjs`).
- The plugin does not assume its install origin: it installs from this
  catalog and from Anthropic's plugin directory, under a different id and
  data directory for each. The origins it knows are `KNOWN_ORIGINS` in
  `lib/data-home.mjs`, and validate fails plugin code that names one anywhere
  else. Under an origin it does not know, it reads no other install's data
  (`docs/known-limits/directory-install.mdx` has what is not yet measured).
- No absolute machine path, `.DS_Store`, `node_modules/`, build artifact, or
  cache in the tree. LF line endings.
- The catalog is named `protospatial` and has exactly one entry, `protoform`,
  with `source` `./plugins/protoform`, and never a `version` key; installs key on
  both names. Its `renames` takes each earlier name of the plugin
  (`OLD_PLUGIN_NAMES` in `scripts/lib.mjs`: `agentcraft`, 1.x, and
  `agentic-engineering`, 2.x) to `protoform`: without the entry an installed copy
  fails to load, so an entry is never removed, and the gate fails a name that has
  none. An area's name, or the name its plugin had before it moved in
  (`OLD_NAMES`), is not a plugin: nothing tells a reader to install one. An area
  retired in a regroup is in `OLD_NAMES` too, mapped to the area it went into,
  and a route renamed on the way is in `OLD_ROUTES`: an address that still
  carries either fails with the address to write. The same holds for an earlier
  name of the plugin: an install line, an address, or an MCP tool name that
  carries it fails with what to write.

## Areas

- An area is `skills/<area>/`: a skill directory that holds `routes/`. A route
  is a document, `routes/<route>/ROUTE.md`, read by path; no `SKILL.md` sits
  below an area.
- `door.json` beside the area's `SKILL.md` is its data: a one-line `lead`, a
  `default` route, and per route a `cue` of at most 60 characters and, where
  only a person starts it, `"starts": "person"`.
- The area's frontmatter and `## Route` table are generated from that and each
  route's frontmatter; the text around the table is written by hand.
  Description at most 1,536 characters, body 8,000.
- An area carries `user-invocable: false` and never `disable-model-invocation`:
  a model calls it, and a hidden skill is refused with an order to stop.
- A route's frontmatter carries only `name` (its directory's), `description`
  (which says when to take it), and `argument-hint`.
- A route never writes `${CLAUDE_PLUGIN_ROOT}` or `${CLAUDE_PLUGIN_DATA}`:
  read by path, neither is filled in. It names a directory from its own file
  ("`W` below is `../..` from the directory this file is in") and writes each
  path under it, quoted in a command and in a code span in prose. A directory
  of the repo the route works in, which differs from run to run, is named the
  same way by what it is ("`P` below is the workspace this run works in"):
  declared, and resolved by nothing here. The area's
  `SKILL.md`, which the host does fill in, names the data directory for its
  routes.
- An area has no README and ships no figure or screenshot: what a person
  reads about it is its Guide page and its Admin pages under `docs/`, with
  their pictures under `docs/assets/`. Validate fails `skills/<area>/README.md`, and the
  reference generator links an area's history alone.

## The entry skill

- `skills/protoform/` is the one skill a person can type. A person cannot
  type an area: the host refuses it. So nothing written for a person (a
  README, a doc, a message a hook shows them) tells them to. It says
  `/protoform`, or to ask in plain words.
- `SKILL.md` routes any prompt: a task to one route or a short ordered chain,
  and no task to the work under way. Its `## The areas` is the directory,
  generated from each area's `door.json`: the lead, and every route with its
  cue and who starts it. The body is at most 16,500 characters
  (`ENTRY_BODY_CAP` in validate), so what only the menu needs goes in
  `guided.md`.
- `guided.md` beside it is the menu, read only for a person with no task in a
  fresh session. Its `## The menu` is generated from `protoform.json`.
- `protoform.json` holds what the menu asks: one to four groups, each a
  question of two to four options, every area in exactly one group, and per
  area a cue, a one-line how, and one to four uses that each hand off to a
  route. The text around both generated sections is written by hand, and
  validate fails a stale copy of either.

## Addresses

- An agent reaches a route as `/protoform:<area> <route>`, an agent as
  `protoform:<name>`, a tool of the plugin's mod as `mcp__protoform__<tool>`.
  Every address in a tracked file resolves to something the plugin ships; an
  old plugin's name, or a route named as a skill, fails with what to write.
- A changelog (and its generated page, `docs/reference/changelog.mdx`), an
  area's history, a recording, and a template copy keep what they say. A test
  that needs an address nothing ships at builds it from its parts.
- A `${CLAUDE_PLUGIN_ROOT}` path in the plugin's markdown names a file in it.

## The session hooks

- One map, `hooks/hooks.json`: known events, and commands that are a guard,
  then `node "${CLAUDE_PLUGIN_ROOT}/<file>"` (`hookCommand()` in
  `scripts/lib.mjs`). One SessionStart command takes the guard that tells the
  person Node is missing; every other takes the quiet one. A SessionStart
  command has a `statusMessage`.
- The plugin speaks through two commands, and no area has a session hook of
  its own. `hooks/session-start.mjs` prints every area's critical lines, on
  SessionStart (`startup|resume|clear|compact`) and SubagentStart.
  `hooks/briefing.mjs` runs each area's migration, then its briefing, on
  SessionStart only.
- An area's lines are data, `skills/<area>/hooks/critical.json`: each has
  `text`, `for` (`main` or `all`), `mode` (`full`, `portable`, or `any`), and
  an optional `when` (a repo path that must exist). The area is in `AREAS` in
  `hooks/critical-context.mjs` and has a cap in `CRITICAL_CAPS` in validate:
  every request pays for them, so 7,500 characters across the areas and
  10,000 for either command's worst case. An agent type in `DENYLIST` gets
  none.
- The lines command also prints the route index in the main session: each
  area's routes by name, read from its `door.json` as the hook runs, and how
  a route is taken. At a 200k window the listing shows ten names and no
  route, so this is the only place a route's own name ("ship") is seen. It
  counts toward the 7,500.
- An area's briefing is `skills/<area>/hooks/briefing.mjs`, within its
  allowance in `BRIEFING_CHARS`. Its `migrate` changes a repo only through the
  `move` and `write` it is given, which refuse a path that exists.
- The mode decides who speaks. `full`: the repo has `.agents/manifest.json`,
  or the person answered `team`. `portable`: an area's marker is committed, or
  the person answered `on`. Otherwise nothing prints and the question is asked
  once per clone; the answer is `git config --local protoform.plugins`, and a
  committed marker outranks an `off`.
- What the plugin keeps in a person's git config is spelled with its name:
  `protoform.plugins`, `protoform.design`, and `branch.<branch>.protoform-push`.
  It writes those and still reads the 2.x spellings (`agentic-engineering` for
  `protoform`), which are in clones nobody can reach.
- A hook judges the work tree of the payload's `cwd`, falling back to
  `CLAUDE_PROJECT_DIR`: a worktree session's project dir is the main checkout.

## Versioning

- One version, in `plugins/protoform/.claude-plugin/plugin.json`. Bump it on
  every user-visible change (patch: fixes and wording; minor: a new route or
  behavior; major: a breaking change). No bump, and installed users never
  receive the change.
- One line at the top of `plugins/protoform/CHANGELOG.md`, newest first:
  validate fails a top entry that is not the `plugin.json` version.
- An area has no version and no changelog. What it keeps is the history of
  each plugin it was made from, `skills/<area>/history/<old-name>.md`, which
  takes no new line and, like a changelog, keeps what it says (`isHistory` in
  `scripts/lib.mjs`).

## Adding or changing an area or a route

1. A route: write `skills/<area>/routes/<route>/ROUTE.md` and give it a cue in
   the area's `door.json`. An area: `skills/<area>/` with a `door.json` and a
   route, and a place in a group of `protoform.json`.
2. `npm run guide` writes each area's frontmatter and table, the entry skill's
   directory and its menu (`guided.md`), and every file under `docs/reference/` (`docsTargets()` in
   `scripts/gen-guide.mjs`). Validate fails a stale or missing copy of any,
   and a file under `docs/reference/` the generator does not write.
3. Pin the route in `scripts/test-hooks/unit/<area>-skills.test.mjs`, and a
   new area in `areas.test.mjs`.
4. Bump the version, add the changelog line, and sync the catalog entry if
   the pitch changed. A new area also takes a row in the areas tables of the
   root README and the plugin's README (the same one-line use in both, linked
   to its Guide page on the site); a Guide page, `docs/guide/<section>/<area>.mdx`
   in the section named for its group in `protoform.json` and listed in that
   section's `meta.json`; and an Admin page under `docs/admin/` for each
   command line, config, or guard it adds, linked both ways with the Guide page.

## Tests

- `npm test` is the unit lane; CI runs it on Linux, macOS and Windows, Node 22
  and 24. Every Node hook ships three cases in
  `scripts/test-hooks/cases/<owner>/`: a real payload, empty stdin, and
  malformed JSON.
- `npm run test:live` is the live lane: real sessions against
  `plugins/protoform`, read back from their transcripts. Opt-in, never in CI.
  Run it after changing a hook, a description, a cue, or anything else an
  agent sees, and record the new baseline in the same change.
- `scripts/test-hooks/README.md` has the case format and the baseline ratchet.

## Testing locally

- `node scripts/refresh.mjs` validates the tree, runs `claude plugin validate
  --strict` on the plugin when `claude` is on PATH, then installs `protoform`
  for your user; start a new session to load it.
  `node scripts/install.mjs --uninstall` takes it back off.

## Releases and tags

- `npm run validate && npm test` before every commit, then one tag form,
  `protoform/v<version>`, on the commit that bumps the version. CI fails a
  tag whose version is not the one in `plugin.json`, and a tag that names
  anything else.
- Users get updates from `main` through `/plugin marketplace update`. Tags are
  for history and diffing, not distribution.

## The directory

- `plugins/protoform/` is what Anthropic's plugin directory lists and
  scans, so the gate holds the directory's blocking rules and a change cannot
  break the listing.
- It fails: a manifest without `author.name` or `license`; a `homepage`,
  `repository`, or `*Url` field that is not an `https:` URL; a `LICENSE` in the
  plugin that is missing or not byte-equal to the root one; a README under 40
  words outside code fences; a symlink under `plugins/`, a `.gitmodules`, or
  `filter=lfs` in `.gitattributes`; a plugin file over 5 MiB; more than 10,000
  tracked files or 50 MiB of tracked bytes; a NUL byte in a plugin file that is
  not an image or a font; a `.mcp.json` server that is remote without
  `https://` or `wss://`, or local without `node` on a `${CLAUDE_PLUGIN_ROOT}/`
  file that exists; a hook or MCP command holding any `$` but
  `${CLAUDE_PLUGIN_ROOT}`, a `$(`, or a backtick, or a hook command that is not
  a guard and `node` on a plugin file; a credential shape (`SECRET_PATTERNS`)
  in a plugin file.
- The listing's icon is `.claude-plugin/icon.png`: a square PNG, 512 to 2048
  px a side and under 2 MiB, and the gate fails one that is missing or is not.
  The directory takes it once, when the plugin is first submitted. Its source
  is `.agents/icon/icon.html` (AGENTS.md has the command that redraws it).
- `network.hosts` in `plugin.json` lists the hosts the plugin reaches. The
  host prints the list and enforces nothing, so it is disclosure: each entry a
  bare host (`example.com`, `*.example.com`), written once, and added in the
  same change as the code that first reaches it. A host that cannot be known
  ahead, such as a self-hosted forge, is described in the README instead.
- It only notes what holds a version for a human reviewer: the plugin's file
  count past 512, a non-image file over 256 KiB, a `package-lock.json`, and
  hooks and an MCP server written in Node.
- The plugin README's `## What it runs` says everything the plugin runs,
  sends, or fetches, and names every event in `hooks/hooks.json`.
- Before a release, `claude plugin validate --strict` runs on
  `plugins/protoform` and on the repo root (CONTRIBUTING has the
  commands).

## The docs tree

- `docs/` is published: a separate site pulls it from this repo and compiles
  it with fumadocs. The gate runs both halves of `scripts/docs-lint.mjs` on
  every page: the contract (`lintDocs`, what the site compiles) and the
  writing profile (`lintProfile`, how a page reads). A firm finding of
  either fails; the profile's two guesses, heading case and a numbered list
  that reads as a procedure, print as notes. `node scripts/docs-lint.mjs`
  and `node scripts/docs-lint.mjs --profile <page or folder>` run them by
  hand. (Without `docs/meta.json` the lint is dormant: one note, nothing
  checked.)
- The tree is split by reader, and the reader sets the words a page may use.
  `guide/` is for anyone who uses the plugin: plain words, the one command
  (`/protoform`, an install line), pictures, and
  contractions; no script, config key, variable, CI step, or source path.
  Its sections are Getting started and the four group headers in `protoform.json`.
  `admin/` is for people who run the command lines and set a repo or CI up:
  commands, config keys, variables, and paths in the repo and the home
  directory, with contractions used lightly. `reference/` is generated.
  `known-limits/` is for maintainers: measured host behavior, each with its
  build, almost no contractions.
- One page owns each subject; another page states the one fact it needs and
  links to the owner, with the owner's `title` as the link text. A subject
  with a plain side and a technical side gets two pages, a Guide page and an
  Admin page, each linking the other.
- Every page holds to the profile: frontmatter with a `title` of one to five
  words, a `description` of one sentence of 55 to 75 characters ending in a
  period, and three to seven `tags`; an opening paragraph of 40 to 110 words
  straight under the frontmatter that answers the page's question and never
  describes the page; H2 sections, H3 at most; a table for a set of like
  things, `Steps` for a procedure; at most two callouts, each titled with its
  point; a `Figure` with an alt of eight words or more that describes what is
  shown and a short caption saying what to notice; `Cards` only on an index;
  at most 120 non-blank lines, one paragraph or list item per line and 120
  words; a language on every fence; no "please", "simply", "easy", "Note:",
  en-dash, or exclamation mark. Each threshold is a named constant in
  `scripts/docs-lint.mjs`. The changelog page (`KEEPS_WHAT_IT_SAYS`) and the
  numbered findings on two known-limits pages (`MEASURED_FINDINGS`) are the
  only exemptions, each from the rules its content cannot meet.
- A page's slug is its title kebab-cased with a leading article dropped
  (`The kanban board` is `kanban-board.mdx`). A section holds two to six
  pages in reading order. Every folder of pages has a `meta.json`, and every
  page and folder is listed in its parent's `pages`; the lint fails one that
  is not, naming the entry to add. `docs/reference/` is the generator's.
- `docs/reference/` is generated by `npm run guide` from the plugin's own
  files and never edited by hand: the gate fails a page there that is stale
  or missing, and any file there the generator does not write. Every page
  is in the writing profile's Reference shape, tags included, and ends on
  the line that says what it is generated from; the profile holds it like
  any page, the changelog by its own exemptions. Its changelog
  page is the plugin's `CHANGELOG.md` carried over, and keeps what it says
  like the changelog (`CHANGELOG_PAGE` in `scripts/lib.mjs`). Text the
  generator carries into a page goes through `mdxText()`, which escapes `<`,
  `{` and `}` outside code and turns an em-dash into a comma.
- A page whose whole body is "This page is being written." is a placeholder
  for a page of the final map, with its real title and description. It is
  written over in place, never added to and never joined by a page beside
  it, so that each page has one owner. The lint fails a page that holds the
  sentence and anything else (`PLACEHOLDER` in `scripts/docs-lint.mjs`).
- `docs/` holds `.mdx` pages, `meta.json` files, and `assets/**`,
  and no symlink. A `meta.json` holds `title` and `pages` (strings), and
  optionally `description` (a string) and `defaultOpen` and `collapsible`
  (booleans); never `root` or `icon`. Each plain `pages` entry
  is a `<name>.mdx` or a folder beside it; fumadocs' special forms (`...`,
  `z...a`, `---Label---`, `[Text](url)`, `external:[Text](url)`, `...folder`,
  `!name`) are recognized.
- A page opens with frontmatter of plain `key: value` lines, `title` and
  `description` non-empty. `tags` is optional, and when present is a YAML
  flow list on its one line, `tags: [install, upgrade, plugin-directory]`,
  of three to seven tags, each lowercase letters and digits joined by single
  hyphens, none twice: the site's schema refuses anything else and fails its
  build (`tagsProblem` in `scripts/docs-lint.mjs`). Outside code fences and inline code it has no
  `import` or `export` line, no brace, no HTML comment, no autolink, no bare
  `<`, and no lowercase tag. Its components are used without import:
  `Callout` (`type` info, warn, warning, error, success or idea; `title`),
  `Cards`, `Card` (`title`, `description`, `href`), `Steps`, `Step`, `Tabs`,
  `Tab` (`title`), `Accordions`, `Accordion` (`title`), `Files`, `Folder`
  (`name`, bare `defaultOpen`), `File` (`name`), `Figure` (`src` and `alt`
  required, `caption`). Attributes are string literals or bare booleans, never
  braces; no `icon`, no `items=` on `Tabs`. Tags balance and nest.
- Every image is a `Figure` whose `src` is a relative path to the light file
  under `docs/assets/`. Its dark sibling replaces `.light.` with `.dark.`, or
  else inserts `.dark` before the extension; a `src` naming the dark file
  fails, a missing one is fine. Every file under `docs/assets/` is some
  Figure's `src` or its dark sibling, or is named by the root `README.md`.
- The site renders a figure live from its source where this repo has one,
  fetched at the same commit, and shows the GIF otherwise. So the gate holds
  the sources to what the site relies on (`lintFigureSources` in
  `scripts/docs-lint.mjs`; `node scripts/docs-lint.mjs --figures` by hand).
  `.agents/picture-this.json` keeps `figuresDir`. A GIF under `docs/assets/`
  has `<figuresDir>/<its stem>/figure.tsx`, a folder named exactly for it,
  unless its stem is in `STILL_ONLY`, the pictures with no source here. A
  source under `figuresDir`, the kit included, imports only `react`, what the
  kit's 3D tier is drawn with (`three`, `three/addons/loaders/SVGLoader.js`,
  `@react-three/fiber`, `@react-three/drei`: the whole list is
  `FIGURE_PACKAGES`), and files inside that folder, since the site bundles
  nothing else; `react-dom` is the 3D tier's alone (`THREE_TIER_PACKAGES`,
  files under `kit/three/`). The site keeps the same list, so change both
  together. And none calls `setTimeout`, `setInterval`, `Math.random`,
  `Date.now`, `new Date`, `performance.now`, or `crypto`'s random functions:
  a figure is drawn as a function of its clock, so a frame is the same
  picture every time it is drawn.
- A link (markdown or `Card href`) is a relative path to an existing `.mdx`
  page under `docs/` that keeps its extension, a `#hash`, an `https:` URL, or
  a `mailto:`. A link that leaves `docs/` is written as the absolute GitHub
  URL. No em-dash and no emoji in a page, generated ones under
  `docs/reference/` included.
- The site's base URL is `DOCS_SITE` in `scripts/lib.mjs`,
  `https://www.nmcclure.com/docs/protoform`, written once; what is
  generated and names the site reads it. A page `docs/<path>.mdx` is served at
  `<base>/<path>`, `docs/<folder>/index.mdx` at `<base>/<folder>`, and
  `docs/index.mdx` at the base. Outside `docs/` a page is linked by that URL,
  and the lint fails one that names no page, saying which files it looked for,
  and one with a trailing slash, saying the form to write; a `#hash` is not
  checked, and a URL that runs into a placeholder (`/<path>`) is a pattern,
  not a link. It reads the root `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, the
  plugin's `plugin.json`, and every `.md` in the plugin but its history and
  changelog (`lintSiteLinks` in `scripts/docs-lint.mjs`).
- `.github/workflows/docs-notify.yml` tells the site when `docs/` changes:
  on a push to `main` touching `docs/**` only, never a pull request or by
  hand, in this repo only (never a fork), with `permissions: {}` and no
  checkout. It sends one request when both `DOCS_NOTIFY_URL` and
  `DOCS_NOTIFY_TOKEN` are set, and discards the response. The site's repo is
  named only in the URL secret.

## Voice and quality bar

- READMEs, descriptions, and cues: concise, declarative, a little wit. State
  the problem, then the mechanism. Specifics over adjectives, no hype words,
  no em-dashes, no emoji.
- Validate holds the plugin's README to the README check the plugin ships
  (`skills/docs/scripts/readme-check.mjs`): at most 800 words, a title
  that is the name, a one-line description, a why, standard-readme's section
  order (Install, Usage, the plugin's own sections, Contributing), and no
  agent plumbing (`.agents`, `AGENTS.md`, `CLAUDE.md`, `.claude`).
- The root README is the repo's front page on GitHub: the banner, the pitch,
  how to install, the two whole-plugin figures, one table of the areas that
  links each to its page on the site, and links to the docs. The long form is
  the site, not the README. Being GitHub markdown, not MDX, it keeps its
  `<picture>` blocks; it is exempt from the length and section rules and held
  to the voice rules: validate fails an em-dash or an emoji in it.
- A description says when to reach for the thing, not only what it is.
