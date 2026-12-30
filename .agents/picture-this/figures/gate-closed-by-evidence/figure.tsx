"use client";
// gate-closed-by-evidence: the board's four lanes. The check nobody ran is a
// card with a hole in it where its evidence goes. Dragged to Done with the hole
// open, it stops at the lane's edge and goes back; with the result written in,
// the edge is open and it goes in.
import type { ReactNode } from "react";
import type { Model } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const ACC = "var(--pt-accent)", ACC_INK = "var(--pt-accent-ink)", INK = "var(--pt-ink)", INK2 = "var(--pt-ink-2)", TOP = "var(--pt-top)", BG = "var(--pt-bg)";
const r2 = (v: number) => Math.round(v * 100) / 100;

/** One line of words, flat and upright, on a halo of what is behind it. */
function T({ x, y, size = 14, anchor = "middle", fill = INK, halo, opacity = 1, strong = false, children }: {
  x: number; y: number; size?: number; anchor?: "start" | "middle" | "end"; fill?: string; halo?: string; opacity?: number; strong?: boolean; children: ReactNode;
}) {
  if (opacity <= 0) return null;
  return (
    <text className="pt-label pt-label-sub" x={r2(x)} y={r2(y)} textAnchor={anchor} opacity={r2(opacity)}
      style={{ fontSize: size, fill, fontWeight: strong ? 600 : 450, ...(halo ? (halo === "none" ? { stroke: "none" } : { stroke: halo }) : {}) }}>{children}</text>
  );
}

const VIEW = { x: 0, y: 0, width: 640, height: 400 };

const LANES = ["Backlog", "In progress", "Review", "Done"];
const LANE_W = 146, laneX = (i: number) => 14 + i * 155;
const TOP_Y = 14, LANE_H = 330;
const CARD_W = 126;
const FIX = { x: laneX(2) + 10, y: 52 };
const GATE_Y = 168, GATE_H = 146;
const HOME = laneX(0) + 10, IN_DONE = laneX(3) + 10, AT_EDGE = laneX(3) - CARD_W - 4;

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const at = (id: string) => (index > indexOf(f.tl, id) ? 1 : index === indexOf(f.tl, id) ? p : 0);
  const owe = at("owe"), drag = at("drag"), run = at("run"), settle = at("settle");
  const go = (v: number, a: number, b: number) => ease.inOut(span(v, a, b));

  const born = go(owe, 0.12, 0.4);
  const tried = go(drag, 0.06, 0.32) * (1 - go(drag, 0.74, 0.94));
  const filled = ease.out(span(run, 0.1, 0.36));
  const into = go(settle, 0.1, 0.42);
  // The gate comes out of the fix it is owed for, then goes where it is dragged.
  const x = into > 0 ? lerp(HOME, IN_DONE, into) : tried > 0 ? lerp(HOME, AT_EDGE, tried) : lerp(FIX.x, HOME, born);
  const y = lerp(FIX.y + 30, GATE_Y, born);
  const refused = tried > 0.985 ? 1 : 0;
  const shut = index >= indexOf(f.tl, "drag") && into === 0 ? 1 - filled : 0;
  // A person drags it; settling it is no drag, so there is no pointer then.
  const held = tried > 0 && drag < 0.74;
  const owed = settle > 0.42 || index < indexOf(f.tl, "owe") ? 0 : born > 0.5 ? 1 : 0;
  const hot = f.on("owe", "drag", "run", "settle");

  return (
    <g opacity={f.present}>
      {LANES.map((lane, i) => (
        <g key={lane}>
          <rect x={laneX(i)} y={TOP_Y} width={LANE_W} height={LANE_H} rx={8} style={{ fill: "var(--pt-left)", stroke: "var(--pt-rule)", strokeWidth: 1 }} />
          <T x={laneX(i) + 10} y={TOP_Y + 24} anchor="start" size={15} halo="none" strong>{lane}</T>
        </g>
      ))}

      {/* The work the check is owed for. */}
      <rect className="pt-panel" x={FIX.x} y={FIX.y} width={CARD_W} height={64} rx={7} />
      <T x={FIX.x + 12} y={FIX.y + 28} anchor="start" size={15} halo="none" strong>Fix sign-in</T>
      <T x={FIX.x + 12} y={FIX.y + 48} anchor="start" size={13} halo="none" fill={INK2}>a task card</T>

      {/* The Done lane's edge: shut to a gate with nothing in it. */}
      <path d={`M ${laneX(3)} ${TOP_Y + 40} L ${laneX(3)} ${TOP_Y + LANE_H - 8}`} opacity={r2(shut)} style={{ stroke: refused ? ACC : INK, strokeWidth: refused ? 6 : 4, strokeLinecap: "round" }} />

      {["Not without", "evidence"].map((word, i) => <T key={word} x={laneX(3) + 18} y={GATE_Y + 62 + i * 19} anchor="start" fill={ACC_INK} halo="none" strong opacity={refused}>{word}</T>)}

      {/* The gate: a card with a hole where its evidence goes. */}
      <g opacity={r2(span(owe, 0.1, 0.16))} transform={`translate(${r2(x)} ${r2(y)})`}>
        <path fillRule="evenodd" d={`M 7 0 L ${CARD_W - 7} 0 Q ${CARD_W} 0 ${CARD_W} 7 L ${CARD_W} ${GATE_H - 7} Q ${CARD_W} ${GATE_H} ${CARD_W - 7} ${GATE_H} L 7 ${GATE_H} Q 0 ${GATE_H} 0 ${GATE_H - 7} L 0 7 Q 0 0 7 0 Z M 10 74 L ${CARD_W - 10} 74 L ${CARD_W - 10} ${GATE_H - 10} L 10 ${GATE_H - 10} Z`}
          style={{ fill: TOP, stroke: mix(ACC, INK, hot), strokeWidth: 1.5 }} />
        <T x={12} y={26} anchor="start" size={15} halo="none" strong>Try it on</T>
        <T x={12} y={44} anchor="start" size={15} halo="none" strong>a phone</T>
        <T x={12} y={64} anchor="start" size={13} halo="none" fill={INK2}>gate for the fix</T>
        <T x={CARD_W / 2} y={109} size={13} fill={INK2} halo="none" opacity={1 - span(run, 0.08, 0.14)}>no evidence</T>
        <g opacity={r2(span(run, 0.08, 0.14))} transform={`translate(0 ${r2((1 - filled) * 44)})`}>
          <rect x={11} y={75} width={CARD_W - 22} height={GATE_H - 86} style={{ fill: mix(ACC_INK, INK2, f.on("run")) }} />
          <T x={CARD_W / 2} y={102} halo="none" fill={BG} strong>5 of 5</T>
          <T x={CARD_W / 2} y={121} halo="none" fill={BG} strong>sign-ins work</T>
        </g>
        {held ? <path d="M 0 0 L 0 19 L 5 14.5 L 8.5 22 L 12 20.3 L 8.6 13.2 L 15 12.6 Z" transform={`translate(${CARD_W - 30} 14)`} style={{ fill: INK, stroke: TOP, strokeWidth: 1 }} /> : null}
      </g>

      {/* The line under the lanes, as the board counts it. */}
      <T x={laneX(0)} y={374} anchor="start" size={15} strong>{`Gates owed: ${owed}`}</T>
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
