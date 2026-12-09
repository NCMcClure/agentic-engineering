// First use: does a visitor who arrives knowing nothing find their way through
// a UI, against the journey it should take. This holds the thresholds, the
// prompt a blind reader is given for one step, the scoring of a reader's answer
// against the step's target, a step's findings and their ranking, the
// journey's scorecard, and the deltas against an earlier run. Pictures and
// files are the command's business (commands/first-use.mjs); the journey file
// is in lib/journey.mjs and what pulls the eye in lib/attention.mjs.
import { PlError } from "./args.mjs";

export const DEFAULT_THRESHOLDS = Object.freeze({
  strongShare: 0.7,     // a peak counts as strong at 0.7 of the first; calibrated on the repo's 17 real screens (0.5 saturated the 8-look cap on dense pages)
  strongMax: 3,         // more strong looks than this is scattered; flags dense dashboards and equal tiles, leaves docs and forms alone (calibrated)
  edgeDensityMax: 0.085,// edge pixels per pixel at 512 px; real screens span 0.031 to 0.089, dense composites 0.077 to 0.120 (calibrated)
  rankMax: 3,           // the target should be among the first three looks (heuristic)
  strengthMin: 0.18,    // a target reached after look 1 at under this share of look 1's strength is out-shouted; set between two fixtures at 320, 640 and 1440 px: a faint button beside a loud block (0.11 to 0.12) and a quiet tile beside a loud one (0.25 to 0.45). Not checked on real screens (heuristic)
  pullMin: 1,           // the target should hold at least its area's share of saliency: parity (by definition)
  targetMinCss: 24,     // WCAG 2.2 success criterion 2.5.8, target size minimum, in CSS px
  hitPad: 0.04,         // a reader's point within this share of the frame of the target box counts as on it (heuristic)
  readerMiss: 0.5,      // at or under this share of readers on the target (or naming the screen's job) is a finding (heuristic)
});

/**
 * The thresholds in force: the defaults with `config.firstUse.thresholds` over them. A key that is not a
 * threshold, and a value that is not a finite number, is ignored and named in `notes`.
 */
export function thresholdsFor(config) {
  const thresholds = { ...DEFAULT_THRESHOLDS }, notes = [];
  const over = config?.firstUse?.thresholds;
  if (over && typeof over === "object" && !Array.isArray(over)) {
    for (const [key, value] of Object.entries(over)) {
      if (!(key in DEFAULT_THRESHOLDS)) notes.push(`config firstUse.thresholds.${key} is not a threshold (have: ${Object.keys(DEFAULT_THRESHOLDS).join(", ")}): ignored`);
      else if (typeof value !== "number" || !Number.isFinite(value)) notes.push(`config firstUse.thresholds.${key} is ${JSON.stringify(value)}, not a number: the default ${DEFAULT_THRESHOLDS[key]} is used`);
      else thresholds[key] = value;
    }
  }
  return { thresholds, notes };
}

// ---- the prompt -------------------------------------------------------------------------------------------

/**
 * The whole prompt for the blind reader of one step: the picture, what the visitor wants, and what they
 * already know when the step says. Nothing else about the product goes in: no step id, shot, screen,
 * label, action, purpose, value or journey name.
 */
export function walkPrompt(journey, step, imagePath) {
  const lines = [`Open the picture at ${imagePath} and look at the screen.`, "", `What you want: ${journey.goal}`];
  if (typeof step.knows === "string" && step.knows.trim()) lines.push(`What you already know: ${step.knows}`);
  lines.push("", "Say what you would do first to get what you want. Answer with the JSON schema only, and nothing else.");
  return lines.join("\n");
}

// ---- scoring an answer ----------------------------------------------------------------------------------------

const normal = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
const inBox = ([x0, y0, x1, y1], [x, y], pad = 0) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;

/** Whether two labels are the same words, or one holds the other and the shorter is at least 3 characters. */
function sameLabel(a, b) {
  const x = normal(a), y = normal(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 3 && long.includes(short);
}

/**
 * One reader's answer against a step: `where` is "hit" when the reader named the target's words or pointed
 * inside its box grown by `hitPad`, "none" when they found no way forward, else "miss"; `on` is the first
 * region that holds the point.
 */
export function scoreAnswer(step, answer, box, regions, thresholds = DEFAULT_THRESHOLDS) {
  const act = answer?.act ?? {};
  const label = typeof act.label === "string" && act.label.trim() ? act.label : null;
  const point = Array.isArray(act.point) ? act.point : null;
  const out = { where: "miss", label: act.label ?? null, point, on: null, purpose: answer?.purpose ?? null, purposeMatch: answer?.purposeMatch ?? null, sure: act.sure ?? null, unclear: Array.isArray(answer?.unclear) ? answer.unclear : [] };
  if (normal(act.what) === "nothing" || (label === null && point === null)) { out.where = "none"; return out; }
  if (point) out.on = Object.entries(regions ?? {}).find(([, b]) => Array.isArray(b) && inBox(b, point))?.[0] ?? null;
  if ((label && sameLabel(label, step.label)) || (point && box && inBox(box, point, thresholds.hitPad))) out.where = "hit";
  return out;
}

/** `{ n, hits, hitRate, purposeShare, answers }` of a step's scored answers; null when it has none. */
export function summariseReaders(answers) {
  if (!answers?.length) return null;
  const n = answers.length, hits = answers.filter((a) => a.where === "hit").length;
  const purpose = answers.reduce((sum, a) => sum + (a.purposeMatch === "yes" ? 1 : a.purposeMatch === "partly" ? 0.5 : 0), 0);
  return { n, hits, hitRate: hits / n, purposeShare: purpose / n, answers };
}

const MATCHES = ["yes", "partly", "no"];
const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1);

/** The answers file checked against the journey; a PlError names the step and the field. Returns its `answers` map. */
export function checkAnswers(doc, journey) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new PlError("the answers file is not a JSON object: write { \"journey\": ..., \"by\": ..., \"answers\": { \"<step id>\": [...] } }");
  if (doc.journey !== undefined && doc.journey !== journey.name) throw new PlError(`the answers are for journey '${doc.journey}', not '${journey.name}'`);
  if (!doc.answers || typeof doc.answers !== "object" || Array.isArray(doc.answers)) throw new PlError("answers is missing: write { \"<step id>\": [one answer per reader] }");
  const ids = new Set(journey.steps.map((s) => s.id));
  for (const [id, list] of Object.entries(doc.answers)) {
    if (!ids.has(id)) throw new PlError(`answers for step '${id}', which is not in journey '${journey.name}' (it has: ${[...ids].join(", ")})`);
    if (!Array.isArray(list)) throw new PlError(`step '${id}': answers must be a list, one per reader`);
    list.forEach((a, i) => {
      const at = `step '${id}', answer ${i + 1}`;
      if (!a || typeof a !== "object" || !a.act || typeof a.act !== "object") throw new PlError(`${at}: act is missing (the reader's what, label, point and sure)`);
      if (a.act.point !== undefined && a.act.point !== null && !isPoint(a.act.point)) throw new PlError(`${at}: act.point must be [x, y], two numbers in 0..1, or null`);
      if (!MATCHES.includes(a.purposeMatch)) throw new PlError(`${at}: purposeMatch is ${JSON.stringify(a.purposeMatch)}: write ${MATCHES.map((m) => `"${m}"`).join(", ")}`);
    });
  }
  return doc.answers;
}

// ---- findings -----------------------------------------------------------------------------------------------------

export const PIXEL_KINDS = Object.freeze(["unnoticed", "outcompeted", "scattered", "noisy", "small"]);
export const READER_KINDS = Object.freeze(["misled", "misread"]);
const KIND_ORDER = Object.freeze(["misled", "misread", "unnoticed", "outcompeted", "scattered", "noisy", "small", "detour"]);

/**
 * The kinds of finding one step raises. `stepDoc` is the step as the report holds it: `flat`, `strong`,
 * `edgeDensity`, `target` ({ rank, pull, cssSize }) and `readers`. A flat screen raises none of the
 * pixel findings: there is nothing to measure.
 */
export function stepFindings(stepDoc, t = DEFAULT_THRESHOLDS) {
  const kinds = [];
  const r = stepDoc.readers;
  if (r && r.hitRate <= t.readerMiss) kinds.push("misled");
  if (r && r.purposeShare <= t.readerMiss) kinds.push("misread");
  if (!stepDoc.flat) {
    const target = stepDoc.target;
    if (target) {
      if (target.rank == null && target.pull < t.pullMin) kinds.push("unnoticed");
      const faint = target.rank != null && target.rank > 1 && typeof target.strength === "number" && target.strength < t.strengthMin;
      if ((target.rank != null && target.rank > t.rankMax) || (target.rank == null && target.pull >= t.pullMin) || faint) kinds.push("outcompeted");
    }
    if (stepDoc.strong > t.strongMax) kinds.push("scattered");
    if (stepDoc.edgeDensity > t.edgeDensityMax) kinds.push("noisy");
    const size = target?.cssSize;
    if (Array.isArray(size) && Math.min(size[0], size[1]) < t.targetMinCss) kinds.push("small");
  }
  return kinds.sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));
}

const num = (v) => (typeof v === "number" ? Number(v.toFixed(2)) : v);

/** The plain sentence, with the numbers, that backs one finding. */
function evidence(kind, s, t, journey) {
  const target = s.target ?? {}, looks = s.looks ?? 0;
  const lead = looks ? (s.leader ? ` ${s.leader} is look 1.` : " Look 1 lands on no named region.") : "";
  const share = `holds ${num(target.pull)} of its area's share`;
  switch (kind) {
    case "unnoticed": return `No look reaches the target, and it ${share}.${lead}`;
    case "outcompeted":
      return target.rank == null
        ? `No look reaches the target, though it ${share}; ${looks} looks went elsewhere.${lead}`
        : target.rank <= t.rankMax && typeof target.strength === "number" && target.strength < t.strengthMin
          ? `The target is look ${target.rank} of ${looks}, but at ${num(target.strength)} of look 1's strength (under ${t.strengthMin}): something louder out-shouts it.${lead}`
          : `The target is look ${target.rank} of ${looks} and ${share}.${lead}`;
    case "scattered": return `${s.strong} looks are strong (more than ${t.strongMax} is scattered): nothing clearly leads.`;
    case "noisy": return `Edge density is ${s.edgeDensity.toFixed(3)} against a limit of ${t.edgeDensityMax}: the screen is busy.`;
    case "small": return `The target is ${target.cssSize[0]} x ${target.cssSize[1]} CSS px; its smaller side is under the ${t.targetMinCss} px minimum.`;
    case "misled": {
      const r = s.readers, wrong = new Map();
      for (const a of r.answers.filter((x) => x.where !== "hit" && x.label)) {
        const key = normal(a.label), seen = wrong.get(key) ?? { label: a.label, count: 0 };
        seen.count++;
        wrong.set(key, seen);
      }
      const top = [...wrong.values()].sort((a, b) => b.count - a.count)[0];
      const missed = r.n - r.hits;
      if (!top) return `${missed} of ${r.n} readers did not use the target.`;
      return `${top.count} of ${r.n} readers would use '${top.label}' instead.${missed > top.count ? ` ${missed} of ${r.n} missed the target.` : ""}`;
    }
    case "misread": return `Readers got the screen's job right at a share of ${num(s.readers.purposeShare)} across ${s.readers.n} reader${s.readers.n === 1 ? "" : "s"}.`;
    default: return `The journey takes ${journey.steps.length} steps against a budget of ${journey.budget?.steps}.`;
  }
}

/**
 * Every finding in one list, worst first. Tier 1: a reader finding on a step that also has a pixel finding.
 * Tier 2: a reader finding alone, and a detour. Tier 3: a pixel finding. Within a tier, step order, then a
 * fixed order of kinds. `look` is the step's sheet.
 */
export function rankFindings(steps, journey, t = DEFAULT_THRESHOLDS) {
  const list = [];
  steps.forEach((s, at) => {
    const kinds = s.findings ?? [];
    const pixel = kinds.some((k) => PIXEL_KINDS.includes(k));
    for (const kind of kinds) {
      const tier = READER_KINDS.includes(kind) ? (pixel ? 1 : 2) : 3;
      list.push({ tier, at, kind, step: s.id, evidence: evidence(kind, s, t, journey), look: s.sheet ?? null });
    }
  });
  const budget = journey.budget?.steps;
  if (Number.isInteger(budget) && journey.steps.length > budget) {
    list.push({ tier: 2, at: Infinity, kind: "detour", step: null, evidence: evidence("detour", {}, t, journey), look: null });
  }
  list.sort((a, b) => a.tier - b.tier || a.at - b.at || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return list.map(({ at, ...f }, i) => ({ rank: i + 1, tier: f.tier, step: f.step, kind: f.kind, evidence: f.evidence, look: f.look }));
}

// ---- the scorecard ---------------------------------------------------------------------------------------------------

/**
 * The journey in numbers: its steps against the budget, the most readers on any step, `reach` (the leading
 * steps where more than `readerMiss` of readers found the target; null with no readers), `looksToValue`
 * (the sum of the target's look number, an unreached target counting as the peak count + 1), the weakest
 * step, and a count of findings by kind. The weakest has the most reader findings (tier 1 and 2); with
 * none, the most findings of any kind; ties go to the worse rank, an unreached target worst, then the earlier step.
 */
export function scorecard(steps, journey, t = DEFAULT_THRESHOLDS) {
  const readers = Math.max(0, ...steps.map((s) => s.readers?.n ?? 0));
  let reach = null;
  if (readers > 0) {
    reach = 0;
    for (const s of steps) { if (s.readers && s.readers.hitRate > t.readerMiss) reach++; else break; }
  }
  const looksToValue = steps.reduce((sum, s) => sum + (s.target?.rank ?? (s.looks ?? 0) + 1), 0);

  const ranked = rankFindings(steps, journey, t);
  const count = (pick) => new Map(steps.map((s) => [s.id, ranked.filter((f) => f.step === s.id && pick(f)).length]));
  let counts = count((f) => f.tier <= 2);
  if (![...counts.values()].some((n) => n > 0)) counts = count(() => true);
  const worst = (s) => s.target?.rank ?? Infinity;
  let weakest = null;
  steps.forEach((s, i) => {
    const n = counts.get(s.id);
    if (!n) return;
    const best = weakest === null ? null : steps.find((x) => x.id === weakest);
    if (best === null || n > counts.get(best.id) || (n === counts.get(best.id) && worst(s) > worst(best))) weakest = s.id;
  });

  const findings = {};
  for (const f of ranked) findings[f.kind] = (findings[f.kind] ?? 0) + 1;
  return { steps: steps.length, budget: journey.budget?.steps ?? null, readers, reach, looksToValue, weakest, findings: Object.fromEntries(KIND_ORDER.filter((k) => k in findings).map((k) => [k, findings[k]])) };
}

// ---- against an earlier run ------------------------------------------------------------------------------------------

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const findingKeys = (report) => new Set((report.findings ?? []).map((f) => `${f.step ?? "journey"}:${f.kind}`));
const stepValues = (s) => ({ rank: s.target?.rank, pull: s.target?.pull, strong: s.strong, edgeDensity: s.edgeDensity, hitRate: s.readers?.hitRate });

/** What moved since `before`: scorecard numbers and each step's numbers that changed, findings resolved, new and still, and what makes the comparison unlike. */
export function deltas(now, before) {
  const card = {};
  for (const key of ["steps", "budget", "readers", "reach", "looksToValue", "weakest"]) {
    if (!same(now.scorecard?.[key], before.scorecard?.[key])) card[key] = [before.scorecard?.[key] ?? null, now.scorecard?.[key] ?? null];
  }
  const steps = {};
  for (const s of now.steps ?? []) {
    const old = (before.steps ?? []).find((x) => x.id === s.id);
    if (!old) continue;
    const a = stepValues(old), b = stepValues(s), moved = {};
    for (const key of Object.keys(b)) if (!same(a[key], b[key])) moved[key] = [a[key] ?? null, b[key] ?? null];
    if (Object.keys(moved).length) steps[s.id] = moved;
  }
  const was = findingKeys(before), is = findingKeys(now);
  const findings = { resolved: [...was].filter((k) => !is.has(k)), new: [...is].filter((k) => !was.has(k)), still: [...is].filter((k) => was.has(k)) };
  const notes = [];
  if (now.journeyHash !== before.journeyHash) notes.push("The journey file changed between the two runs, so the delta may compare unlike things.");
  if (now.model !== before.model) notes.push(`The saliency model changed (${before.model} to ${now.model}), so the delta may compare unlike things.`);
  if (!same(now.thresholds, before.thresholds)) notes.push("The thresholds changed between the two runs, so the delta may compare unlike things.");
  return { scorecard: card, steps, findings, notes };
}
