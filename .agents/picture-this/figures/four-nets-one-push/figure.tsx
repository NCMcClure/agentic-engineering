"use client";
// nets-down-a-shaft: four nets, one under the other, with main at the bottom.
// Each bad change drops down its own column to the first mesh under it. Mesh
// is a check that stops this change. Torn ends are a check that is there and
// doesn't look for it. No net at all, and the words "not there", is a check
// that doesn't run where this change was made: the plugin's guard sees a force
// push and a leaked key too, when it is there to see them.
import type { Model } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 560, height: 482 };
const L = 10, COL = 104, R = L + 4 * COL;
const NET = [146, 226, 306, 386], MESH = 26, MAIN = 462, START = 116;
const CHANGES = [
  { beat: "onmain", name: ["commit", "on main"], who: ["Claude,", "with plugin"], stops: 0 },
  { beat: "force", name: ["force", "push"], who: ["Claude,", "no plugin"], stops: 1 },
  { beat: "key", name: ["leaked", "key"], who: ["you, in a", "terminal"], stops: 2 },
  { beat: "test", name: ["broken", "test"], who: ["Claude,", "with plugin"], stops: 3 },
];
const CHECKS = [["guard", "Plugin", "guard"], ["deny", "Deny", "list"], ["hook", "Commit", "hook"], ["ci", "CI", ""]];
// What each check does about each change, made where its column says it was:
// "stops" it, "looks" elsewhere (it runs, and has no rule for this), or is "away" (it doesn't run there).
// guard: git-guard.mjs, only in a Claude session with the plugin; tests only with requireTestsPass, off by default.
// deny: settings.merge.json, only in Claude Code, and only force-push and --no-verify spellings.
// hook: templates/githooks/pre-commit, every commit in a clone that turned it on, and never a push.
// ci: templates/ci/github.yml, verify-standard and the unit lane; it scans for no credential.
type Does = "stops" | "looks" | "away";
const DOES: Does[][] = [
  ["stops", "away", "away", "looks"],
  ["looks", "stops", "away", "looks"],
  ["stops", "looks", "stops", "looks"],
  ["looks", "looks", "looks", "stops"],
];
const cx = (c: number) => L + COL * (c + 0.5);

/** One column of a net: two ropes and the diamonds between them, sagging by `sag` under a catch. */
function Mesh({ x, y, sag, ink, heavy }: { x: number; y: number; sag: number; ink: string; heavy: number }) {
  const n = 6, w = COL / n;
  const dip = (k: number) => 4 * Math.sin((Math.PI * k) / n) + sag * Math.sin((Math.PI * k) / n) ** 2;
  const at = (k: number, low: boolean) => `${Math.round((x + k * w) * 10) / 10} ${Math.round((y + dip(k) + (low ? MESH * (0.35 + 0.65 * Math.sin((Math.PI * k) / n)) : 0)) * 10) / 10}`;
  const run = (low: boolean, from: number) => Array.from({ length: n + 1 }, (_, k) => `${k ? "L" : "M"} ${at(k, (k + from) % 2 === 1 ? !low : low)}`).join(" ");
  const rope = (low: boolean) => Array.from({ length: n + 1 }, (_, k) => `${k ? "L" : "M"} ${at(k, low)}`).join(" ");
  return <path className="pt-edge" d={[rope(false), rope(true), run(false, 0), run(true, 0)].join(" ")} style={{ stroke: ink, strokeWidth: 1.5 + heavy }} />;
}

/** The torn ends of a net that is there and has nothing for this change. */
const torn = (x: number, y: number) => [`M ${x} ${y}`, `M ${x + COL} ${y}`].map((from, side) => {
  const s = side ? -1 : 1;
  return `${from} q ${15 * s} 2 ${22 * s} 16 ${from} q ${8 * s} 6 ${9 * s} 19`;
}).join(" ");

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const fall = CHANGES.map((c) => (index < indexOf(f.tl, c.beat) ? 0 : index === indexOf(f.tl, c.beat) ? span(p, 0.08, 0.2 + 0.08 * c.stops) : 1));
  const word = { fontFamily: "var(--pt-font-sans, inherit)", textTransform: "none", letterSpacing: 0, fontSize: 21, fontWeight: 650 } as const;
  return (
    <g opacity={f.present}>
      <path className="pt-edge" d={`M ${L} ${START} V ${MAIN - 12} M ${R} ${START} V ${MAIN - 12}`} style={{ stroke: "var(--pt-line-2)" }} />
      {/* The way each change has fallen: under the nets and the words. */}
      {CHANGES.map((c, i) => {
        const y = lerp(START, NET[c.stops] + 5, ease.in(fall[i]) * 0.35 + fall[i] * 0.65);
        return fall[i] > 0 ? <path key={c.beat} d={`M ${cx(i)} ${START} V ${y}`} style={{ stroke: mix("var(--pt-accent)", "var(--pt-ink-3)", f.on(c.beat)), strokeWidth: 2, strokeDasharray: "2 6", strokeLinecap: "round", fill: "none" }} /> : null;
      })}
      {NET.map((y, n) => {
        const [id, one, two] = CHECKS[n];
        const hot = f.on(CHANGES[n].beat), ink = hot > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)";
        const held = [0, 1, 2, 3, 4].filter((c) => [DOES[n][c - 1], DOES[n][c]].some((d) => d && d !== "away"));
        return (
          <g key={id}>
            {DOES[n].map((does, c) => {
              const x = L + c * COL;
              if (does === "away") return <text key={c} className="pt-label" x={cx(c)} y={y + 13} textAnchor="middle" style={{ ...word, fontSize: 18, fontWeight: 400, strokeWidth: 7, fill: "var(--pt-ink-2)" }}>not there</text>;
              if (does === "looks") return <path key={c} className="pt-edge" d={torn(x, y)} style={{ stroke: "var(--pt-ink-2)", strokeWidth: 1.5 }} />;
              const mine = CHANGES[c].stops === n;
              return <Mesh key={c} x={x} y={y} sag={mine ? 11 * span(fall[c], 0.85, 1) : 0} heavy={mine ? hot : 0} ink={mix("var(--pt-accent)", "var(--pt-line)", mine ? hot : 0)} />;
            })}
            {held.map((c) => <circle key={c} cx={L + c * COL} cy={y} r={3.5} style={{ fill: "var(--pt-line)" }} />)}
            <text className="pt-label" x={R + 16} y={two ? y + 4 : y + 16} style={{ ...word, fill: ink }}>{one}</text>
            {two ? <text className="pt-label" x={R + 16} y={y + 28} style={{ ...word, fill: ink }}>{two}</text> : null}
          </g>
        );
      })}
      <path d={`M ${L} ${MAIN} H ${R}`} style={{ stroke: "var(--pt-ink)", strokeWidth: 4 }} />
      <text className="pt-label" x={R + 16} y={MAIN + 7} style={word}>main</text>
      {CHANGES.map((c, i) => {
        const hot = f.on(c.beat), t = ease.in(fall[i]) * 0.35 + fall[i] * 0.65;
        const y = lerp(START, NET[c.stops] + 5, t) + 11 * span(fall[i], 0.85, 1);
        const ink = hot > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)";
        return (
          <g key={c.beat}>
            {c.name.map((w, k) => <text key={w} className="pt-label" x={cx(i)} y={24 + k * 22} textAnchor="middle" style={{ ...word, fill: ink }}>{w}</text>)}
            {c.who.map((w, k) => <text key={w} className="pt-label" x={cx(i)} y={69 + k * 20} textAnchor="middle" style={{ ...word, fontSize: 18, fontWeight: 400, fill: hot > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink-2)" }}>{w}</text>)}
            <circle cx={cx(i)} cy={y} r={10} style={{ fill: mix("var(--pt-accent)", "var(--pt-ink)", hot) }} />
          </g>
        );
      })}
    </g>
  );
}

export default function Figure(props: StageProps) {
  return (
    <Stage model={model} viewBox={VIEW} {...props}>
      <Scene />
    </Stage>
  );
}
