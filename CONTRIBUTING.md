# Contributing to Protoform

Read `AGENTS.md` for the map and `.agents/rules/dev-rules.md` for the
maintenance contract: the stack, the layout invariants, versioning, and what
`scripts/validate.mjs` enforces. You need Node 22 and git, nothing else.

Before every commit:

```bash
npm run validate
npm test
```

CI runs both on every push and pull request: the gate once, the tests on Linux,
macOS and Windows under Node 22 and 24.

## The dev loop

Everything that ships is in `plugins/protoform/`. Edit it in this checkout,
then:

```bash
node scripts/refresh.mjs             # validate, then install protoform for your user
node scripts/install.mjs --dry-run   # print every write, touch nothing
```

`refresh.mjs` installs nothing on a red gate. With `claude` on PATH it also
runs `claude plugin validate --strict` on the plugin, under a throwaway config
folder, and installs nothing when that is red. Claude Code loads plugins at
session start, so start a new session to see the change.

The installer copies `protoform`, the one plugin. If an earlier run left one
of the old plugins installed under the name an area had as a plugin of its
own, the installer retires that copy first (its cache folder, its install
record, its enable flag), so no hook runs twice. It leaves the old plugin's
data folder where it is. `--plugins <name>` still takes a list, and an old
name there is refused with where it moved.

If you already installed this plugin from GitHub, the installer stops and
says so: Claude Code allows one source per marketplace name. `--force` repoints
the name at your checkout and parks the old entry; `--uninstall` puts it back.
It also stops for a copy installed under the catalog's name before 3.0,
`agentic-engineering`. There `--force` takes that copy off and leaves its data
and its marketplace, so `/plugin install` brings it back.

```bash
node scripts/install.mjs --uninstall
```

## What is generated

Three things are written from the tree and never by hand:

- `docs/reference/`, the published reference: the index, a page of routes per
  area, the entry skill's questions, the hooks, the changelog carried over,
  and their `meta.json` menus. Nothing else lives in that folder.
- Each area's `SKILL.md` frontmatter and `## Route` table, from the
  `door.json` beside it and each route's own frontmatter.
- The entry skill's two sections: the directory of every route in its
  `SKILL.md`, from each area's `door.json`, and the menu in `guided.md`, from
  `protoform.json`.

After a version bump, a new or renamed route, or a reworded description or cue:

```bash
npm run guide
```

The gate fails a stale copy of any of them.

## One copy of a shared file

What several areas use lives once, in `plugins/protoform/lib/`, and each area
imports it from there. There is nothing to sync.

One file is still held as a copy, because a user's repo gets it:
`skills/planning/routes/spec-init/assets/provider.mjs` has to equal
`lib/provider.mjs`. Edit the one in `lib/`, copy it over, and the gate fails a
copy that has drifted.

## Writing a docs page

`docs/` is published to the docs site as MDX and split by reader, so first
decide who the page is for:

| Part | Reader | What goes there |
|---|---|---|
| `docs/guide/` | Anyone who uses the plugin | What an area does for you, in plain words and pictures, and the one command to type. No scripts, config keys, or CI. |
| `docs/admin/` | People who run its command lines and set a repo or CI up | Commands, config, guards, and where state lives. |
| `docs/known-limits/` | Maintainers | A host behavior the plugin leans on, measured on a named build. |
| `docs/reference/` | Anyone looking up a route | Nothing by hand: `npm run guide` writes it. |

A subject with a plain side and a technical side gets one page in each of
the Guide and Admin, linked both ways; anything else has one owner, and other
pages link to it. List the page in its folder's `meta.json`, in reading
order. `.agents/rules/dev-rules.md` ("The docs tree") has the full rules.
Check the contract (what the site compiles) and the writing profile (how a
page reads) before you commit; the gate runs both:

```bash
node scripts/docs-lint.mjs
node scripts/docs-lint.mjs --profile docs/guide/<section>/<your-page>.mdx
```

A `note:` line from the profile is a guess (heading case, a list that reads
as a procedure): look, and change the page only if the guess is right.

The site serves a page `docs/<path>.mdx` at
`https://www.nmcclure.com/docs/protoform/<path>`, and a folder's
`index.mdx` at the folder. Outside `docs/` (the READMEs, this file, the
manifest, a route) a page is linked by that URL, and the lint fails one that
names no page. Pictures live under `docs/assets/`: a figure's stills and GIFs
in `figures/`, screenshots in `screens/`. Nothing about an area is kept in the
plugin for a person to read; an area has no README.

## When a change alters what an agent sees

A hook, an area's description, a route's cue, a rule a hook injects: run the
live lane. It starts real sessions against this checkout's plugin and reports
what reached the model, and whether a plainly worded prompt still ends in the
right area and route. It spends model quota and never runs in CI.

```bash
npm run test:live
npm run test:live -- --write-baseline          # record the new numbers in the same change
npm run test:live -- --write-baseline=skills   # record only what each prompt reached
```

`scripts/test-hooks/README.md` covers both lanes.

## Releasing

There is one version, in `plugins/protoform/.claude-plugin/plugin.json`, and
`plugins/protoform/CHANGELOG.md` has it as its top entry. An area has no
version and no changelog of its own: `history/<old-name>.md` beside it holds
the changelog of each plugin it was made from, and takes no new line.

`plugins/protoform/` is also what Anthropic's plugin directory
lists, and the gate fails what the directory refuses. CI has no `claude`, so
before a release run the host's own validator on the plugin and on the
catalog, each under a throwaway config folder:

```bash
CLAUDE_CONFIG_DIR="$(mktemp -d)" claude plugin validate --strict plugins/protoform
CLAUDE_CONFIG_DIR="$(mktemp -d)" claude plugin validate --strict .
```

Both pass. `--profile directory` adds the directory's own subset; today it
warns only that the plugin has no icon.

A change is released the moment it reaches `main` with a version bump:
`/plugin marketplace update` picks it up. Tags are the history, and there is
one form, on the commit that carries the version:

```bash
git tag protoform/v1.0.1 main
git push origin protoform/v1.0.1
```

CI checks the tag against that `plugin.json` and fails on a mismatch, and on a
tag that names anything but `protoform`.
