"use client";
// what-the-seal-covers: a plan as the sheets it is. The plan holds the
// contract and a beat; each of the three carries a wax seal over the fields a
// yes covered, and what the seal does not cover sits below it, dashed. The
// marks on the seals are the first four characters of real ones: the checker
// was run on this plan through each edit drawn here.
import type { ReactNode } from "react";
import type { Model } from "../kit/model";
import { flow, rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { Elbow } from "../kit/flat/connect";
import { mix } from "../kit/flat/geometry";
import type { Box } from "../kit/flat/geometry";
import { ease, indexOf, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 680, height: 412 };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ACC = "var(--pt-accent)", ACC_INK = "var(--pt-accent-ink)";
const HASH = Object.fromEntries(rows(model, "seals").map((s) => [String(s.id), String(s.hash)]));
const HELD = flow(model, "held").label ?? "";

function Say({ x, y, size = 15, weight = 500, fill = "var(--pt-ink)", anchor = "start", mono = false, children }: { x: number; y: number; size?: number; weight?: number; fill?: string; anchor?: "start" | "middle" | "end"; mono?: boolean; children: ReactNode }) {
  return <text className="pt-label-sub" x={x} y={y} textAnchor={anchor} style={{ fontSize: size, fontWeight: weight, fill, ...(mono ? { fontFamily: "var(--pt-font-mono, ui-monospace, monospace)" } : {}) }}>{children}</text>;
}

// Wax: a round with a pressed, uneven rim.
const RIM = Array.from({ length: 96 }, (_, i) => { const a = (i / 96) * Math.PI * 2, r = 29 + 2 * Math.cos(a * 12); return [Math.cos(a) * r, Math.sin(a) * r]; });
const WAX = `M ${RIM.map(([x, y]) => `${r3(x)} ${r3(y)}`).join(" L ")} Z`;
const CRACK = [[5, -32], [-5, -15], [6, -3], [-6, 10], [3, 32]];
const half = (side: 1 | -1) => {
  // Round the rim from the top to the bottom, down this side.
  const turn = ([x, y]: number[]) => (((Math.atan2(y, x * side) + Math.PI / 2 + 0.5) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const rim = RIM.filter(([x, y]) => { // the rim's points this side of the crack
    let i = 0; while (i < CRACK.length - 2 && y > CRACK[i + 1][1]) i += 1;
    const [x1, y1] = CRACK[i], [x2, y2] = CRACK[i + 1];
    return side * (x - (x1 + ((x2 - x1) * (y - y1)) / (y2 - y1))) > 0;
  }).sort((a, b) => turn(a) - turn(b));
  const inside = CRACK.slice(1, -1).slice().reverse();
  return `M ${[...rim, ...inside].map(([x, y]) => `${r3(x)} ${r3(y)}`).join(" L ")} Z`;
};
const LEFT = half(-1), RIGHT = half(1);

/** A seal: whole with its mark pressed in, or cracked in two. `broken` and `told` are 0 to 1. */
function Seal({ x, y, mark, broken, told, here = 1 }: { x: number; y: number; mark: string; broken: number; told: number; here?: number }) {
  const wax = mix(mix(ACC, "var(--pt-ink-2)", Math.max(0.35, told)), "var(--pt-ink)", broken);
  const s = 1 + 0.35 * (1 - here);
  return (
    <g transform={`translate(${x} ${y}) scale(${r3(s)})`} opacity={r3(here)}>
      {broken > 0 ? (
        <>
          <path d={LEFT} transform={`translate(${r3(-5 * broken)} ${r3(1.5 * broken)}) rotate(${r3(-7 * broken)})`} style={{ fill: wax }} />
          <path d={RIGHT} transform={`translate(${r3(5 * broken)} ${r3(-1.5 * broken)}) rotate(${r3(7 * broken)})`} style={{ fill: wax }} />
        </>
      ) : (
        <>
          <path d={WAX} style={{ fill: wax }} />
          <circle r={23} style={{ fill: "none", stroke: "var(--pt-bg)", strokeWidth: 1 }} />
          <Say x={0} y={5} size={14} weight={600} anchor="middle" mono fill="var(--pt-bg)">{mark}</Say>
        </>
      )}
    </g>
  );
}

type Line = { name: string; was: string; now?: string; turned?: number; told?: number };
/** A field: its name over its value, and the value written over when it is edited. */
function Field({ x, y, w, line: l }: { x: number; y: number; w: number; line: Line }) {
  const turned = l.turned ?? 0, told = l.told ?? 0;
  return (
    <g>
      {told > 0 ? <rect x={x - 8} y={y - 15} width={w} height={43} rx={5} opacity={r3(told)} style={{ fill: "var(--pt-accent-soft)", stroke: ACC, strokeWidth: 1.5 }} /> : null}
      <Say x={x} y={y} size={13.5} fill="var(--pt-ink-2)">{l.name}</Say>
      <Say x={x} y={y + 19} size={16} weight={600} fill={told > 0.5 && turned > 0.5 ? ACC_INK : "var(--pt-ink)"}>{turned > 0.5 && l.now ? l.now : l.was}</Say>
    </g>
  );
}

/** A sheet: what the seal covers in a solid frame, what it does not in a dashed one under it. */
function Sheet({ at, name, covered, free }: { at: Box; name: string; covered: Line[]; free: Line }) {
  const top = at.y + 30, h = 108;
  return (
    <g>
      <Say x={at.x} y={at.y + 16} size={18} weight={700}>{name}</Say>
      <rect className="pt-panel" x={at.x} y={top} width={at.width} height={h} rx={7} style={{ stroke: "var(--pt-line)" }} />
      {covered.map((l, i) => <Field key={l.name} x={at.x + 18} y={top + 24 + i * 50} w={at.width - 104} line={l} />)}
      <rect className="pt-guide" x={at.x} y={top + h + 10} width={at.width} height={58} rx={7} />
      <Field x={at.x + 18} y={top + h + 32} w={at.width - 104} line={free} />
      {["free to", "change"].map((w, i) => <Say key={w} x={at.x + at.width - 44} y={top + h + 36 + i * 16} size={13.5} anchor="middle" fill="var(--pt-ink-2)">{w}</Say>)}
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const i = (id: string) => indexOf(f.tl, id);
  /** 0 before a moment of a beat, 1 after it, easing between. */
  const past = (id: string, a: number, b: number) => (index > i(id) ? 1 : index < i(id) ? 0 : ease.out(span(p, a, b)));

  const beatEdit = past("summary", 0.1, 0.16), beatBreak = past("summary", 0.24, 0.36), beatAgain = past("message", 0.02, 0.12);
  const conEdit = past("message", 0.2, 0.26), conBreak = past("message", 0.32, 0.43), conAgain = past("again", 0.04, 0.14);
  const planBreak = past("again", 0.32, 0.43), chipAgain = past("whole", 0.06, 0.14), planAgain = past("whole", 0.2, 0.32);

  const CON: Box = { x: 34, y: 176, width: 296, height: 206 }, BEAT: Box = { x: 350, y: 176, width: 296, height: 206 };
  const sealAt = (b: Box) => ({ x: b.x + b.width - 44, y: b.y + 84 });
  const con = sealAt(CON), beat = sealAt(BEAT), plan = { x: 602, y: 94 };
  const chip = chipAgain > 0.5 ? HASH["contract-2"] : HASH["contract-1"];
  const link = f.on("again");

  return (
    <g opacity={f.present}>
      {/* the plan: the outer sheet, and what its own seal covers */}
      <rect className="pt-panel" x={10} y={10} width={660} height={392} rx={12} style={{ fill: "var(--pt-bg)" }} />
      <Say x={34} y={40} size={18} weight={700}>Plan</Say>
      <rect className="pt-panel" x={34} y={54} width={612} height={80} rx={7} style={{ stroke: "var(--pt-line)" }} />
      <Field x={360} y={84} w={100} line={{ name: "order of beats", was: "1, 2" }} />
      <rect x={44} y={64} width={256} height={50} rx={5} style={{ fill: mix("var(--pt-accent-soft)", "var(--pt-top)", link), stroke: mix(ACC, "var(--pt-line-2)", link), strokeWidth: 1 + link / 2 }} />
      <Say x={52} y={84} size={13.5} fill="var(--pt-ink-2)">{HELD}</Say>
      <Say x={52} y={104} size={16} weight={600} mono>{chip}</Say>

      <Sheet at={CON} name="Contract"
        covered={[{ name: "audience", was: "the two owners" }, { name: "message", was: "Cut to 12 dishes", now: "Cut to 10 dishes", turned: conEdit, told: f.on("message") * conEdit }]}
        free={{ name: "setting", was: "read over coffee" }} />
      <Sheet at={BEAT} name="Beat"
        covered={[{ name: "what it establishes", was: "It cuts waste", now: "It speeds service", turned: beatEdit, told: f.on("summary") * beatEdit }, { name: "function", was: "support" }]}
        free={{ name: "how it is told", was: "one short line", now: "start with the bin", turned: past("telling", 0.18, 0.24), told: f.on("telling") * past("telling", 0.12, 0.18) }} />

      {/* the plan's seal covers the contract's: the mark it holds is the one it was sealed over */}
      <Elbow from={[con.x, con.y - 33]} to={[con.x, 115]} first="v" accent={link} quiet={link < 0.5} pulse={link > 0 ? span(p, 0.14, 0.32) : undefined} />

      <Seal x={con.x} y={con.y} mark={conAgain > 0 ? HASH["contract-2"] : HASH["contract-1"]} broken={conAgain > 0 ? 0 : conBreak} told={f.on("message")} here={conAgain > 0 ? conAgain : 1} />
      <Seal x={beat.x} y={beat.y} mark={beatAgain > 0 ? HASH["beat-2"] : HASH["beat-1"]} broken={beatAgain > 0 ? 0 : beatBreak} told={f.on("summary")} here={beatAgain > 0 ? beatAgain : 1} />
      <Seal x={plan.x} y={plan.y} mark={planAgain > 0 ? HASH["plan-2"] : HASH["plan-1"]} broken={planAgain > 0 ? 0 : planBreak} told={f.on("again")} here={planAgain > 0 ? planAgain : 1} />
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
