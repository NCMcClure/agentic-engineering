// The camera recipe library: the shipped catalog, the person's library under the
// data directory, and the pins a repo commits under .agents/camera/ with
// pin.json hashes. Saving, pinning (a style brings its recipes), upgrades, the
// four pin states, and a shot resolving only from the pin. Every folder is a
// temp directory; the recipes and styles are invented here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { tempDir, write } from "./design-fixtures.mjs";
import { resolveRecipe, validateMove } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera.mjs";
import * as lib from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera-library.mjs";

const SOURCE = path.join(import.meta.dirname, "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera-library.mjs");
const catalog = lib.loadCatalog();
const fromCatalog = (id) => structuredClone(catalog.recipes.find((r) => r.id === id));

/** A sound library recipe: the catalog's push-in under a new id and title. */
function slowPush(overrides = {}) {
  return { ...fromCatalog("push-in"), id: "slow-push", title: "Slow push", ...overrides };
}

function style(overrides = {}) {
  return {
    schema: 1, kind: "style", id: "quiet-doc", title: "Quiet documentary",
    recipes: ["slow-push", "lock-off"],
    habits: { shotSeconds: 6.5, cutsPerMinute: 9, transitionShare: 0.1, moveShare: 0.4, handheld: 0, composition: [{ text: "Subjects sit on the left third.", basis: "observed" }] },
    ...overrides,
  };
}

const places = () => ({ data: tempDir("cam-data-"), root: tempDir("cam-repo-") });
const stateOf = (root, data, id) => lib.status({ root, data }).pins.find((p) => p.id === id).state;

test("list shows the 24 catalog recipes with origin catalog", () => {
  const { data, root } = places();
  const all = lib.list({ data, root });
  assert.equal(all.length, 24);
  assert.ok(all.every((e) => e.origin === "catalog" && e.kind === "recipe" && typeof e.title === "string"));
  assert.ok(all.some((e) => e.id === "dolly-zoom"));
});

test("save writes a recipe to the library, and list and show then have it", () => {
  const { data } = places();
  const r = lib.save(slowPush(), { data });
  assert.equal(r.file, path.join(data, "camera", "recipes", "slow-push.json"));
  assert.equal(r.replaced, false);
  const text = fs.readFileSync(r.file, "utf8");
  assert.equal(text, `${JSON.stringify(slowPush(), null, 2)}\n`);
  const mine = lib.list({ data }).filter((e) => e.origin === "library");
  assert.deepEqual(mine, [{ id: "slow-push", kind: "recipe", origin: "library", title: "Slow push" }]);
  assert.equal(lib.show("slow-push", { data }).origin, "library");
  assert.equal(lib.show("push-in", { data }).origin, "catalog");
  assert.throws(() => lib.show("no-such", { data }), /no recipe or style 'no-such'/);
});

test("save takes a file path and an --as id, and keeps a learned block", () => {
  const { data } = places();
  const file = write(tempDir("cam-in-"), "r.json", JSON.stringify(slowPush({ learned: { from: "clip.mp4", method: "flow", recovered: {}, assumed: [], cannot: [], fit: {} } })));
  const r = lib.save(file, { data, as: "studied-push" });
  assert.equal(r.id, "studied-push");
  assert.equal(JSON.parse(fs.readFileSync(r.file, "utf8")).learned.from, "clip.mp4");
});

test("save refuses a catalog id and an unsound recipe, naming the problem", () => {
  const { data } = places();
  assert.throws(() => lib.save(fromCatalog("push-in"), { data }), /'push-in' is a recipe the catalog ships/);
  assert.throws(() => lib.save(slowPush({ misuse: "" }), { data }), /recipe is unsound: slow-push: 'misuse' must be a sentence/);
  assert.throws(() => lib.save(slowPush({ id: "Slow Push" }), { data }), /id must be lowercase words joined by hyphens/);
  assert.equal(fs.existsSync(path.join(data, "camera")), false);
});

test("save refuses to overwrite a library entry without replace", () => {
  const { data } = places();
  lib.save(slowPush(), { data });
  assert.throws(() => lib.save(slowPush({ title: "Slower push" }), { data }), /already holds the recipe 'slow-push'; --replace overwrites it/);
  const r = lib.save(slowPush({ title: "Slower push" }), { data, replace: true });
  assert.equal(r.replaced, true);
  assert.equal(lib.show("slow-push", { data }).content.title, "Slower push");
});

test("a style is validated and its recipe ids must resolve", () => {
  const { data } = places();
  assert.throws(() => lib.save(style(), { data }), /recipe 'slow-push' is in neither the library nor the catalog/);
  lib.save(slowPush(), { data });
  assert.throws(() => lib.save(style({ habits: { moveShare: 2 } }), { data }), /moveShare must be a share from 0 to 1/);
  assert.throws(() => lib.save(style({ habits: { composition: [{ text: "x", basis: "guessed" }] } }), { data }), /basis must be "observed" or "measured"/);
  const r = lib.save(style(), { data });
  assert.equal(r.file, path.join(data, "camera", "styles", "quiet-doc.json"));
});

test("pin copies a catalog recipe and a library recipe and writes pin.json", () => {
  const { data, root } = places();
  lib.save(slowPush(), { data });
  const r = lib.pin(["push-in", "slow-push"], { data, root });
  assert.deepEqual(r, { ok: true, results: [{ id: "push-in", kind: "recipe", action: "wrote" }, { id: "slow-push", kind: "recipe", action: "wrote" }] });
  const record = JSON.parse(fs.readFileSync(path.join(root, ".agents/camera/pin.json"), "utf8"));
  assert.deepEqual(record, {
    schema: 1,
    pins: {
      "push-in": { kind: "recipe", origin: "catalog", sha256: lib.contentHash(fromCatalog("push-in")), from: { catalog: catalog.version } },
      "slow-push": { kind: "recipe", origin: "library", sha256: lib.contentHash(slowPush()), from: { library: lib.contentHash(slowPush()) } },
    },
  });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, ".agents/camera/recipes/push-in.json"), "utf8")), fromCatalog("push-in"));
  assert.ok(fs.readFileSync(path.join(root, ".agents/camera/pin.json"), "utf8").endsWith("}\n"));
  const pinned = lib.list({ data, root }).filter((e) => e.origin === "pin");
  assert.deepEqual(pinned.map((e) => [e.id, e.state, e.from]), [["push-in", "current", "catalog"], ["slow-push", "current", "library"]]);
  assert.equal(lib.show("slow-push", { data, root }).origin, "pin");
});

test("pinning a style pins the recipes it names", () => {
  const { data, root } = places();
  lib.save(slowPush(), { data });
  lib.save(style(), { data });
  const r = lib.pin(["quiet-doc"], { data, root });
  assert.equal(r.ok, true);
  assert.deepEqual(r.results.map((x) => [x.id, x.kind, x.action]), [["quiet-doc", "style", "wrote"], ["slow-push", "recipe", "wrote"], ["lock-off", "recipe", "wrote"]]);
  assert.ok(fs.existsSync(path.join(root, ".agents/camera/styles/quiet-doc.json")));
  assert.ok(fs.existsSync(path.join(root, ".agents/camera/recipes/lock-off.json")));
  assert.deepEqual(lib.status({ data, root }).ok, true);
  assert.equal(lib.resolvePinned("quiet-doc", { root }).content.recipes.length, 2);
});

test("pin never overwrites an existing pin without upgrade", () => {
  const { data, root } = places();
  lib.save(slowPush(), { data });
  lib.pin(["slow-push"], { data, root });
  assert.deepEqual(lib.pin(["slow-push"], { data, root }).results, [{ id: "slow-push", kind: "recipe", action: "kept", reason: "already current" }]);
  lib.save(slowPush({ title: "Slower push" }), { data, replace: true });
  const r = lib.pin(["slow-push"], { data, root });
  assert.equal(r.ok, false);
  assert.match(r.results[0].reason, /already pinned \(behind\); --upgrade moves it/);
  assert.equal(lib.resolvePinned("slow-push", { root }).content.title, "Slow push");
});

test("status: current, then behind, local and missing, and not ok in the last three", () => {
  const { data, root } = places();
  lib.save(slowPush(), { data });
  lib.pin(["slow-push"], { data, root });
  assert.deepEqual(lib.status({ data, root }), { ok: true, pins: [{ id: "slow-push", kind: "recipe", origin: "library", state: "current", source: "present" }], problems: [] });

  lib.save(slowPush({ title: "Slower push" }), { data, replace: true });
  assert.equal(stateOf(root, data, "slow-push"), "behind");
  assert.equal(lib.status({ data, root }).ok, false);

  const file = path.join(root, ".agents/camera/recipes/slow-push.json");
  // reformatting is not an edit; changing a value is
  fs.writeFileSync(file, JSON.stringify(slowPush()));
  assert.equal(stateOf(root, data, "slow-push"), "behind");
  fs.writeFileSync(file, `${JSON.stringify(slowPush({ title: "Mine now" }), null, 2)}\n`);
  assert.equal(stateOf(root, data, "slow-push"), "local");
  assert.equal(lib.status({ data, root }).ok, false);

  fs.rmSync(file);
  assert.equal(stateOf(root, data, "slow-push"), "missing");
  assert.equal(lib.status({ data, root }).ok, false);
});

test("a source that is gone leaves the pin current and usable", () => {
  const { data, root } = places();
  lib.save(slowPush(), { data });
  lib.pin(["slow-push"], { data, root });
  fs.rmSync(path.join(data, "camera", "recipes", "slow-push.json"));
  assert.deepEqual(lib.status({ data, root }).pins[0], { id: "slow-push", kind: "recipe", origin: "library", state: "current", source: "gone" });
  assert.equal(lib.resolvePinned("slow-push", { root }).id, "slow-push");
});

test("upgrade moves a behind pin and refuses a local one unless forced", () => {
  const { data, root } = places();
  lib.save(slowPush(), { data });
  lib.pin(["slow-push"], { data, root });
  lib.save(slowPush({ title: "Slower push" }), { data, replace: true });
  assert.deepEqual(lib.pin(["slow-push"], { data, root, upgrade: true }).results, [{ id: "slow-push", kind: "recipe", action: "moved" }]);
  assert.equal(stateOf(root, data, "slow-push"), "current");
  assert.equal(lib.resolvePinned("slow-push", { root }).content.title, "Slower push");

  const file = path.join(root, ".agents/camera/recipes/slow-push.json");
  fs.writeFileSync(file, `${JSON.stringify(slowPush({ title: "Mine now" }), null, 2)}\n`);
  const r = lib.pin(["slow-push"], { data, root, upgrade: true });
  assert.equal(r.ok, false);
  assert.match(r.results[0].reason, /edited since it was pinned \(local\); --force discards the edit/);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).title, "Mine now");
  assert.equal(lib.pin(["slow-push"], { data, root, upgrade: true, force: true }).results[0].action, "moved");
  assert.equal(stateOf(root, data, "slow-push"), "current");
});

test("resolvePinned returns the pinned content, and an unpinned id fails with the pin-it sentence", () => {
  const { data, root } = places();
  assert.throws(() => lib.resolvePinned("push-in", { root }), { message: lib.notPinned("push-in") });
  assert.match(lib.notPinned("push-in"), /not pinned in this repo.*pin it with `pl\.mjs camera pin push-in`/);
  lib.pin(["push-in"], { data, root });
  const got = lib.resolvePinned("push-in", { root });
  assert.deepEqual(got.content, fromCatalog("push-in"));
  assert.equal(got.origin, "catalog");
  assert.equal(got.sha256, lib.contentHash(fromCatalog("push-in")));
  assert.equal(got.local, false, "the file is the one that was pinned");
  // a pin edited by hand is still what a shot uses, and says that it no longer matches pin.json
  const file = path.join(root, ".agents/camera/recipes/push-in.json");
  const edited = fromCatalog("push-in"); edited.params.distance.default = 2;
  fs.writeFileSync(file, JSON.stringify(edited));
  const local = lib.resolvePinned("push-in", { root });
  assert.deepEqual([local.local, local.recipe.params.distance.default, local.recorded], [true, 2, lib.contentHash(fromCatalog("push-in"))]);
  fs.rmSync(path.join(root, ".agents/camera/recipes/push-in.json"));
  assert.throws(() => lib.resolvePinned("push-in", { root }), /records 'push-in' but .* is gone/);
});

test("a pinned recipe, learned block and all, still resolves through resolveRecipe and validates", () => {
  const { data, root } = places();
  lib.save(slowPush({ learned: { from: "clip.mp4", method: "flow", recovered: {}, assumed: [], cannot: [], fit: {} } }), { data });
  lib.pin(["slow-push", "orbit"], { data, root });
  for (const id of ["slow-push", "orbit"]) {
    const { recipe } = lib.resolvePinned(id, { root });
    assert.equal(Object.hasOwn(recipe, "learned"), false);
    const move = resolveRecipe(recipe, {}, { fps: [24, 1] });
    assert.deepEqual(validateMove(move), [], id);
    assert.equal(move.source.recipe, id);
  }
});

test("the source holds no process.exit, no clock and no randomness", () => {
  const text = fs.readFileSync(SOURCE, "utf8");
  for (const banned of ["process." + "exit(", "Date.now", "new Date", "Math.random", "performance.now", "randomUUID", "randomBytes"]) {
    assert.equal(text.includes(banned), false, banned);
  }
});
