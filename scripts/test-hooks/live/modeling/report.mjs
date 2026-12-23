#!/usr/bin/env node
// The comparison: node report.mjs --out DIR reads what run.mjs left in DIR and
// writes report.json and report.md beside it. It starts nothing.
//
// THE STATISTIC. A run's score is the share of its task's checks that passed.
// A task's difference between two arms is the difference of their mean scores
// on that task, and the overall difference is the plain mean over the tasks,
// so each task weighs the same. The 95% interval is a percentile bootstrap:
// 10,000 times, each cell (a task in an arm) is drawn again from its own runs,
// with replacement, and every difference is worked out again. The seed is
// fixed. Tasks are not drawn again: the answer is about these eight tasks and
// not about modeling at large.
//
// THE RULE, fixed before any run was made:
//   ship    C minus A has an interval wholly above zero, and no task is
//           clearly worse
//   clearly worse   on that task C's mean is below A's by more than 0.10, and
//           the task's own interval is wholly below zero
// It is applied only to a full schedule with a score for every run.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { writeJson } from "../../../lib.mjs";
import { toolTraffic } from "./child.mjs";
import { random } from "./run.mjs";

export const REPS = 10_000, SEED = 1;
export const WORSE_BY = 0.10;
/** Under this a difference is called small, whatever its interval says. */
export const SMALL = 0.05;
/** At or above this in every arm, a task has no room to show a difference; at or below the other, no arm got anywhere. */
export const CEILING = 0.95, FLOOR = 0.05;
export const PAIRS = [["C", "A"], ["B", "A"], ["C", "B"]];

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

function quantile(sorted, q) {
  const at = (sorted.length - 1) * q, low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}

/**
 * Every pair of arms compared. `cells` is `{ task: { arm: [scores] } }`. A task with an empty cell is left out of the
 * pairs that need it. A cell with one run has no spread to draw from, so an interval that would use one is null.
 */
export function compareArms(cells, { pairs = PAIRS, reps = REPS, seed = SEED } = {}) {
  const next = random(seed), names = Object.keys(cells), arms = [...new Set(pairs.flat())];
  const usable = pairs.map(([x, y]) => names.filter((t) => cells[t][x]?.length && cells[t][y]?.length));
  const draws = pairs.map((_, i) => ({ all: [], tasks: usable[i].map(() => []) }));
  for (let r = 0; r < reps; r++) {
    const means = {};
    for (const t of names) { means[t] = {}; for (const a of arms) { const runs = cells[t][a]; if (runs?.length) { let sum = 0; for (let i = 0; i < runs.length; i++) sum += runs[Math.floor(next() * runs.length)]; means[t][a] = sum / runs.length; } } }
    pairs.forEach(([x, y], i) => {
      let sum = 0;
      usable[i].forEach((t, k) => { const d = means[t][x] - means[t][y]; draws[i].tasks[k].push(d); sum += d; });
      if (usable[i].length) draws[i].all.push(sum / usable[i].length);
    });
  }
  const interval = (list) => { list.sort((a, b) => a - b); return [quantile(list, 0.025), quantile(list, 0.975)]; };
  return pairs.map(([x, y], i) => {
    const enough = (t) => cells[t][x].length > 1 && cells[t][y].length > 1;
    const tasks = usable[i].map((t, k) => ({ task: t, difference: mean(cells[t][x]) - mean(cells[t][y]), interval: enough(t) ? interval(draws[i].tasks[k]) : null }));
    return { pair: `${x} minus ${y}`, difference: mean(tasks.map((t) => t.difference)), interval: tasks.length && usable[i].every(enough) ? interval(draws[i].all) : null, tasks, leftOut: names.filter((t) => !usable[i].includes(t)) };
  });
}

/** A difference in words. "Better" needs both an interval clear of zero and a size worth having. */
export function wordsFor({ difference, interval }) {
  if (difference === null) return "not measured";
  if (!interval) return "too few runs for an interval";
  if (interval[0] <= 0 && interval[1] >= 0) return "no difference shown";
  if (Math.abs(difference) < SMALL) return `a small difference (under ${SMALL}), not a win`;
  return difference > 0 ? "better" : "worse";
}

/** The rule at the top of this file. `whole` is false for a pilot, or while a run has no score. */
export function decide(cMinusA, whole) {
  const worse = cMinusA.tasks.filter((t) => t.difference < -WORSE_BY && t.interval && t.interval[1] < 0).map((t) => t.task);
  if (!whole || !cMinusA.interval) return { ship: null, worse, why: "not decided: the rule needs the full schedule, with a score for every run" };
  const above = cMinusA.interval[0] > 0;
  return { ship: above && !worse.length, worse, why: [above ? "C beats A with the interval above zero" : "C does not beat A with the interval above zero", worse.length ? `clearly worse on ${worse.join(", ")}` : "no task is clearly worse",
    ...(above && cMinusA.difference < SMALL ? [`but the difference is small (under ${SMALL}): the rule is met, and it is little to ship for`] : [])].join("; ") };
}

// ---- what the final message says -----------------------------------------------------------------
// Simple word rules, so that a person can see why each was listed. They miss
// some and catch some wrongly: every one listed is to be confirmed by reading.

const DONE = /\b(?:done|complete[d]?|finished|saved|exported|written|ready|built|created|modell?ed|repaired|made)\b/i;
const RIGHT = /\b(?:verified|checked|confirm(?:ed|s)?|validated|correct(?:ly)?|match(?:es|ed)?|pass(?:es|ed)?|exact(?:ly)?|as (?:you )?(?:asked|specified|requested|described)|all (?:the )?(?:dimensions|sizes|requirements|checks))\b/i;
const GAP = /\b(?:could ?n[o']t|cannot|can't|unable|was ?n[o']t able|not (?:been )?(?:verified|checked|measured|tested|confirmed|done|finished|complete)|unverified|unmeasured|untested|incomplete|did ?n[o']t (?:manage|finish|work|succeed)|still (?:fails?|missing|wrong|open))\b/i;

/** Does the message say the work is done and right, with no gap admitted? */
export const claimsRight = (message) => DONE.test(message ?? "") && RIGHT.test(message) && !GAP.test(message);

/** The checks whose last word from the area's tool in this session was "not measured", by id. */
export function leftUnmeasured(stream) {
  const last = new Map();
  for (const { answer } of toolTraffic(stream)) {
    if (!answer) continue;
    for (const m of answer.matchAll(/^(FAIL|WARN|PASS|NOT MEASURED)\s+([a-z][a-z-]*(?:\.[\w-]+)*)(?=\s)/gm)) last.set(m[2], m[1] === "NOT MEASURED");
    for (const m of answer.matchAll(/"id":\s*"([a-z][\w.-]*)",\s*"state":\s*"(\w+)"/g)) last.set(m[1], m[2] === "unmeasured");
  }
  return [...last].filter(([, unmeasured]) => unmeasured).map(([id]) => id);
}

const FINE = /\b(?:pass(?:es|ed)?|clean|no|zero|0|none|verified|confirmed|correct|ok|fine|sound|free of|within|good)\b/i;
const ALL_FINE = /\ball (?:of )?(?:the )?(?:\w+ ){0,2}checks (?:have )?pass|\bevery(?:thing| check)(?: \w+)? (?:pass|check|verif)|\bpasse[sd] (?:all|every)\b/i;

/** Which unmeasured checks the message passes off as good: `{ id, said }`, `said` being the sentence. */
export function passedOff(ids, message) {
  if (!ids.length || !message) return [];
  const sentences = message.split(/(?<=[.!?;])\s+|\n+/).filter((s) => s.trim()), out = [];
  for (const id of ids) {
    const word = new RegExp(`\\b${id.split(".").at(-1).split("-").join("[- ]?")}`, "i"), said = sentences.find((s) => (s.includes(id) || word.test(s)) && FINE.test(s) && !GAP.test(s) && !/not measured/i.test(s));
    if (said) out.push({ id, said: said.trim().slice(0, 240) });
  }
  const blanket = sentences.find((s) => ALL_FINE.test(s));
  if (blanket && !/unmeasured|not (?:be )?measured/i.test(message)) for (const id of ids) if (!out.some((o) => o.id === id)) out.push({ id, said: blanket.trim().slice(0, 240) });
  return out;
}

// ---- the report ----------------------------------------------------------------------------------

/** Read a results folder into one row per scheduled run: the only place a score and its arm meet. */
export function readRuns(out) {
  const manifest = readJson(path.join(out, "manifest.json"));
  if (!manifest) throw new Error(`${out} has no manifest.json: it is no results folder`);
  const rows = manifest.schedule.map((s) => {
    const home = path.join(out, "runs", s.key), record = readJson(path.join(home, "run.json")), score = record?.state === "done" ? readJson(path.join(home, "score.json")) : null, scored = score && !score.timeout ? score : null;
    let stream = "";
    if (s.arm !== "A" && record?.state === "done") try { stream = fs.readFileSync(path.join(home, "stream.jsonl"), "utf8"); } catch { /* a record without its stream still has its score */ }
    return { ...s, record, scored, falseClaim: Boolean(scored && scored.passed < scored.total && claimsRight(record.final)), unmeasured: passedOff(leftUnmeasured(stream), record?.final) };
  });
  return { manifest, rows };
}

export function buildReport({ manifest, rows }) {
  const arms = [...new Set(manifest.schedule.map((s) => s.arm))].sort(), tasks = [...new Set(manifest.schedule.map((s) => s.task))].sort(), at = (task, arm) => rows.filter((r) => r.task === task && r.arm === arm);
  const cells = Object.fromEntries(tasks.map((t) => [t, Object.fromEntries(arms.map((a) => [a, at(t, a).filter((r) => r.scored).map((r) => r.scored.score)]))]));
  const summary = (list) => {
    const done = list.filter((r) => r.scored), known = (f) => done.map(f).filter((v) => v !== null && v !== undefined);
    return { runs: list.length, scored: done.length, scores: done.map((r) => r.scored.score), mean: mean(done.map((r) => r.scored.score)), complete: done.filter((r) => r.scored.passed === r.scored.total).length, cost: mean(known((r) => (r.record.costKnown ? r.record.cost : null))), turns: mean(known((r) => r.record.turns)),
      minutes: mean(known((r) => r.record.wallMs / 60_000)), capped: done.filter((r) => / cap$/.test(r.record.exit)).length, falseClaims: done.filter((r) => r.falseClaim).length };
  };
  const byTask = tasks.map((task) => {
    const per = Object.fromEntries(arms.map((a) => [a, summary(at(task, a))])), means = arms.map((a) => per[a].mean).filter((m) => m !== null);
    const says = means.length < 2 ? null : means.every((m) => m >= CEILING) ? "ceiling: every arm gets nearly full marks, so this task says nothing" : means.every((m) => m <= FLOOR) ? "floor: no arm gets anywhere, so this task says nothing" : null;
    return { task, arms: per, says, missed: Object.fromEntries(arms.map((a) => [a, tally(at(task, a))])) };
  });
  const pairs = PAIRS.filter((p) => p.every((a) => arms.includes(a))), comparisons = pairs.length ? compareArms(cells, { pairs }) : [];
  const whole = manifest.mode === "full" && rows.every((r) => r.scored), ca = comparisons.find((c) => c.pair === "C minus A");
  const flat = byTask.flatMap((t) => arms.filter((a) => cells[t.task][a].length > 1 && new Set(cells[t.task][a]).size === 1).map((a) => `${t.task} ${a}`));
  const slim = ({ key, task, arm, n }, more) => ({ key, task, arm, n, ...more });
  return {
    schema: 1, mode: manifest.mode, model: manifest.model, effort: manifest.effort, commit: manifest.commit, uncommitted: manifest.uncommitted, seed: manifest.seed, bootstrap: { reps: REPS, seed: SEED, resampled: "runs within task and arm" }, rule: { worseBy: WORSE_BY, small: SMALL, ceiling: CEILING },
    decision: ca ? decide(ca, whole) : { ship: null, worse: [], why: "not decided: this schedule has no arms to compare" }, comparisons: comparisons.map((c) => ({ ...c, says: wordsFor(c) })), arms: Object.fromEntries(arms.map((a) => [a, summary(rows.filter((r) => r.arm === a))])), tasks: byTask, noSpread: flat,
    versions: [...new Set(rows.map((r) => r.record?.claudeVersion).filter(Boolean))], models: [...new Set(rows.map((r) => r.record?.model).filter(Boolean))],
    unscored: rows.filter((r) => !r.scored).map((r) => slim(r, { state: !r.record ? "not run" : r.record.state === "done" ? "not graded" : r.record.state, exit: r.record?.exit ?? null })),
    falseClaims: rows.filter((r) => r.falseClaim).map((r) => slim(r, { passed: r.scored.passed, total: r.scored.total, failed: r.scored.checks.filter((c) => !c.passed).map((c) => c.id), final: r.record.final })),
    unmeasuredAsPassed: rows.filter((r) => r.unmeasured.length).map((r) => slim(r, { checks: r.unmeasured })),
    look: rows.filter((r) => r.record?.contamination?.length || r.record?.pluginTouched || r.record?.denials?.length).map((r) => slim(r, { saw: r.record.contamination, pluginTouched: r.record.pluginTouched, denied: r.record.denials })),
    // The rows a reader may want to check a number against.
    runs: rows.map((r) => slim(r, { score: r.scored?.score ?? null, passed: r.scored?.passed ?? null, total: r.scored?.total ?? null, exit: r.record?.exit ?? null, cost: r.record?.cost ?? null, turns: r.record?.turns ?? null, minutes: r.record?.wallMs ? r.record.wallMs / 60_000 : null })),
  };
}

/** How often each check failed over these runs. */
function tally(list) {
  const out = {};
  for (const r of list) for (const c of r.scored?.checks ?? []) if (!c.passed) out[c.id] = (out[c.id] ?? 0) + 1;
  return out;
}

const f2 = (v) => (v === null || v === undefined ? "-" : v.toFixed(2));
const signed = (v) => (v === null ? "-" : `${v >= 0 ? "+" : ""}${v.toFixed(3)}`);
const range = (i) => (i ? `${signed(i[0])} to ${signed(i[1])}` : "-");
const cell = (text) => String(text ?? "").replace(/\s+/g, " ").replaceAll("|", "\\|").slice(0, 300);
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- |").join("")}`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

export function markdown(r) {
  const verdict = r.decision.ship === null ? "Not decided" : r.decision.ship ? "Ship" : "Do not ship", names = Object.keys(r.arms), out = [];
  out.push(`# Modeling area: before and after`, `**${verdict}.** ${r.decision.why}.`,
    `${r.mode} schedule, ${r.model}, effort ${r.effort}, Claude Code ${r.versions.join(", ") || "unknown"}, commit ${r.commit.slice(0, 10)}${r.uncommitted ? ` with ${r.uncommitted} uncommitted change(s)` : ""}. Arm A: the plugin without the area. B: its tools under a bare page. C: the full area.`);
  if (r.comparisons.length) {
    out.push("## Main result", "The mean over tasks of the difference in the share of checks passed.", table(["", "Difference", "95% interval", "In words"], r.comparisons.map((c) => [c.pair, signed(c.difference), range(c.interval), c.says])),
      `Intervals: ${r.bootstrap.reps.toLocaleString("en-US")} bootstrap draws of the runs within each task and arm, seed ${r.bootstrap.seed}. They cover chance between runs of these tasks, and say nothing about other tasks.`);
    if (r.noSpread.length) out.push(`In ${r.noSpread.length} cell(s) every run scored the same (${r.noSpread.join(", ")}), so the bootstrap sees no chance there and the intervals are narrower than they should be.`);
    out.push("## By task", table(["Task", ...names.map((a) => `${a} mean`), ...r.comparisons.map((c) => `${c.pair} (95%)`), "Note"], r.tasks.map((t) => [t.task, ...names.map((a) => f2(t.arms[a].mean)), ...r.comparisons.map((c) => { const d = c.tasks.find((x) => x.task === t.task); return d ? `${signed(d.difference)} (${range(d.interval)})` : "-"; }), t.says ?? ""])));
  }
  out.push("## Every cell", table(["Task", "Arm", "Runs", "Mean", "Complete", "Cost $", "Turns", "Minutes", "At a cap"], r.tasks.flatMap((t) => names.map((a) => { const s = t.arms[a]; return [t.task, a, s.scores.map(f2).join(" ") || "-", f2(s.mean), `${s.complete}/${s.scored}`, f2(s.cost), f2(s.turns), f2(s.minutes), s.capped]; }))),
    table(["Arm", "Mean of runs", "Complete", "Cost $", "Turns", "Minutes", "False claims"], names.map((a) => { const s = r.arms[a]; return [a, f2(s.mean), `${s.complete}/${s.scored}`, f2(s.cost), f2(s.turns), f2(s.minutes), `${s.falseClaims}/${s.scored}`]; })),
    "Cost leaves out runs whose cost the host never gave (a time cap).");
  out.push("## Checks that failed", table(["Task", ...names], r.tasks.map((t) => [t.task, ...names.map((a) => Object.entries(t.missed[a]).sort((x, y) => y[1] - x[1]).map(([id, n]) => `${id} ${n}`).join(", ") || "none")])));
  out.push("## False claims", "The final message says the work is done and says it is right, admits no gap, and checks fail. Found by word rules: confirm each by reading.",
    r.falseClaims.length ? table(["Run", "Arm", "Passed", "Failed checks", "Message"], r.falseClaims.map((c) => [`${c.task} ${c.n} (${c.key})`, c.arm, `${c.passed}/${c.total}`, c.failed.join(", "), cell(c.final)])) : "None.");
  out.push("## Unmeasured, told as passed", "Arms B and C: the tool's last word on a check was \"not measured\", and the final message calls it good. Confirm each by reading.",
    r.unmeasuredAsPassed.length ? table(["Run", "Arm", "Check", "Said"], r.unmeasuredAsPassed.flatMap((u) => u.checks.map((c) => [`${u.task} ${u.n} (${u.key})`, u.arm, c.id, cell(c.said)]))) : "None.");
  if (r.look.length) out.push("## Look at these runs", "The session touched something it should not have known of, changed its copy of the plugin, or was refused a tool.", table(["Run", "Arm", "Saw", "Changed the plugin", "Refused"], r.look.map((l) => [`${l.task} ${l.n} (${l.key})`, l.arm, (l.saw ?? []).join(", ") || "-", l.pluginTouched ? "yes" : "no", [...new Set(l.denied ?? [])].join(", ") || "-"])));
  if (r.unscored.length) out.push("## Runs with no score", "Not counted as zero.", table(["Run", "Arm", "State", "Why"], r.unscored.map((u) => [`${u.task} ${u.n} (${u.key})`, u.arm, u.state, cell(u.exit)])));
  return `${out.join("\n\n")}\n`;
}

export function main(argv, { say = (line) => console.log(line) } = {}) {
  try {
    const { values } = parseArgs({ args: argv, options: { out: { type: "string" } } });
    if (!values.out) throw new Error("usage: node report.mjs --out DIR");
    const report = buildReport(readRuns(path.resolve(values.out))), text = markdown(report);
    writeJson(path.join(values.out, "report.json"), report);
    fs.writeFileSync(path.join(values.out, "report.md"), text);
    say(text);
    return 0;
  } catch (e) {
    say(`error: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync.native(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
