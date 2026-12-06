// pt setup: install the studio into the plugin's data folder, once.
import { PtError, emit, parseArgs } from "../lib/args.mjs";
import { PLUGIN_ROOT, dataHome } from "../lib/home.mjs";
import { homeLayout, install, installState, prerequisites } from "../lib/studio.mjs";
import { installPptx, pptxDownload, pptxLayout, pptxState } from "../lib/pptx-home.mjs";
import { findPdftoppm, findSoffice } from "../lib/office.mjs";

const HELP = `usage: node pt.mjs setup [--yes] [--check] [--no-browser] [--pptx] [--json]

Installs the studio figures are rendered in: a Vite app and its packages, and
the headless browser stills are taken with. Both go into the plugin's data
folder, never into your project, and are downloaded once.

  --check        say what is installed and change nothing
  --yes          download and install; without it, setup only says what it would do
  --no-browser   skip the browser: figures still preview, stills cannot be taken
  --pptx         the .pptx builder instead (pt deck pptx): one npm library, pptxgenjs.
                 With --check it also says whether LibreOffice and pdftoppm are
                 there, which deck render looks at a .pptx with. setup installs
                 neither, and neither changes the exit code.

Exit codes: 0 installed, 1 not installed (or an install step failed), 2 usage or environment.`;

/** `deps` stands in for the outside world in tests: env, pluginRoot, npm, node, log, warn, findSoffice, findPdftoppm. */
export async function run(argv, deps = {}) {
  const { env = process.env, pluginRoot = PLUGIN_ROOT, log = console.log, warn = console.error } = deps;
  const opts = parseArgs(argv, { yes: "bool", check: "bool", "no-browser": "bool", pptx: "bool" });
  if (opts.help) { process.stdout.write(HELP + "\n"); return 0; }
  if (opts._.length || (opts.pptx && opts.noBrowser)) throw new PtError(HELP);
  const home = dataHome(env);
  if (opts.pptx) return pptxSetup(opts, home, deps);
  const at = homeLayout(home);
  const wantBrowser = !opts.noBrowser;
  const state = installState(home, pluginRoot);
  const ready = state.app === "ready" && (!wantBrowser || state.browser === "ready");
  const doc = { home, app: state.app, browser: state.browser, ready };

  if (opts.check || ready) {
    emit(doc, opts.json, [
      `studio:  ${state.app}${state.app === "stale" ? " (the plugin was updated: its packages changed)" : ""}`,
      `browser: ${state.browser}`,
      ready ? `ok: installed in ${home}` : "not installed: run `setup --yes`",
    ].join("\n"));
    return ready ? 0 : 1;
  }

  const missing = prerequisites(deps);
  if (missing) throw new PtError(missing.join("\n"));

  if (!opts.yes) {
    emit({ ...doc, wouldInstall: true }, opts.json, [
      `picture-this renders figures in a studio it installs once, into its own data folder:`,
      `  ${at.app}`,
      ...(state.app === "ready" ? [] : ["  - npm packages: Vite, React, Playwright, three.js for 3D figures, sharp for GIFs, two fonts (about 200 packages, from the npm registry)"]),
      ...(wantBrowser && state.browser !== "ready" ? ["  - a headless Chromium, for stills (about 100 MB to download, 200 MB on disk)"] : []),
      "Nothing is added to your project. It needs network access this once.",
      "To install: run this command again with --yes.",
    ].join("\n"));
    return 1;
  }

  const status = await install({ home, pluginRoot, env, browser: wantBrowser, npm: deps.npm, node: deps.node, log, warn });
  if (status !== 0) return status === 2 ? 1 : status;
  const after = installState(home, pluginRoot);
  emit({ home, app: after.app, browser: after.browser, ready: true }, opts.json, `ok: installed in ${home}`);
  return 0;
}

/** setup --pptx: the same consent flow for the .pptx builder, with a state of its own. */
async function pptxSetup(opts, home, deps) {
  const { env = process.env, pluginRoot = PLUGIN_ROOT, log = console.log, warn = console.error } = deps;
  const at = pptxLayout(home);
  const state = pptxState(home, pluginRoot);
  const ready = state === "ready";
  const doc = { home, pptx: state, dir: at.dir, ready };

  if (opts.check || ready) {
    // What a render needs, said now: setup installs neither, so missing is told to the person before a deck is built on it.
    const soffice = (deps.findSoffice ?? findSoffice)({ env });
    const pdftoppm = (deps.findPdftoppm ?? findPdftoppm)({ env });
    emit({ ...doc, soffice: soffice.path, pdftoppm: pdftoppm ?? null }, opts.json, [
      `pptx builder: ${state}${state === "stale" ? " (the plugin was updated: its packages changed)" : ""}`,
      soffice.path
        ? `libreoffice: found at ${soffice.path}`
        : `libreoffice: not found (${soffice.looked.join(", ")}; PT_SOFFICE names another place). The .pptx will be built and its text checked, and nobody will have looked at a slide: deck render reports the visual check as not run`,
      pdftoppm
        ? `pdftoppm: found at ${pdftoppm}`
        : "pdftoppm: not found on PATH. A render gives a PDF to read page by page, with no page pictures and no contact sheet",
      ready ? `ok: the .pptx builder is installed in ${at.dir}` : "not installed: run `setup --pptx --yes`",
    ].join("\n"));
    return ready ? 0 : 1;
  }

  const missing = prerequisites(deps);
  if (missing) throw new PtError(missing.join("\n"));

  if (!opts.yes) {
    const d = pptxDownload(pluginRoot);
    emit({ ...doc, wouldInstall: true, download: d }, opts.json, [
      "deck pptx writes PowerPoint files with a builder it installs once, into the plugin's data folder:",
      `  ${at.dir}`,
      `  - npm packages: ${d.library} ${d.version} and what it needs (${d.packages} packages${d.diskMB ? `, about ${d.diskMB} MB on disk` : ""}, from ${d.hosts.join(", ")})`,
      "  - installed with npm ci --ignore-scripts, so no package runs a script of its own",
      "Nothing is added to your project. It needs network access this once.",
      "To install: run this command again with --yes.",
    ].join("\n"));
    return 1;
  }

  const status = await installPptx({ home, pluginRoot, env, npm: deps.npm, log, warn });
  if (status !== 0) return status === 2 ? 1 : status;
  emit({ home, pptx: pptxState(home, pluginRoot), dir: at.dir, ready: true }, opts.json, `ok: the .pptx builder is installed in ${at.dir}`);
  return 0;
}
