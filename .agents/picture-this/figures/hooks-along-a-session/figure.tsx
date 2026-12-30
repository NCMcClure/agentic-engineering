"use client";
// hooks-along-a-session: one session as a line, read left to right. Over each
// event stands one square per command hooks.json runs there, to the real
// counts, and they fill as the session reaches it. A subagent's two events
// hang on a lane of their own, inside the tool call that started it.
import type { ReactNode } from "react";
import type { Model } from "../kit/model";
import { entity, rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 680, height: 392 };
const EVENTS = rows(model, "events");
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ACC = "var(--pt-accent)";

const X = EVENTS.map((_, i) => 46 + i * 84);
const MAIN = 224, SUB = 336, SQ = 17, PITCH = 20.5;
const IN = [X[2] + 40, X[2] + 58], OUT = [X[5] - 58, X[5] - 40]; // where the subagent's lane leaves the line and comes back
const lineY = (e: (typeof EVENTS)[number]) => (e.lane ? SUB : MAIN);

function Say({ x, y, size = 15, weight = 500, fill = "var(--pt-ink)", anchor = "middle", children }: { x: number; y: number; size?: number; weight?: number; fill?: string; anchor?: "start" | "middle" | "end"; children: ReactNode }) {
  return <text className="pt-label-sub" x={x} y={y} textAnchor={anchor} style={{ fontSize: size, fontWeight: weight, fill }}>{children}</text>;
}

/** A stretch of the line that comes round again, bracketed over it. */
function Again({ from, to, y, children }: { from: number; to: number; y: number; children: ReactNode }) {
  return (
    <g>
      <path className="pt-edge" d={`M ${from} ${y + 7} V ${y} H ${to} V ${y + 7}`} style={{ stroke: "var(--pt-ink-3)" }} />
      <Say x={(from + to) / 2} y={y - 7} fill="var(--pt-ink-2)">{children}</Say>
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const resting = f.frame.beat.rest === true;
  // Where the session has got to: it reaches a beat's event early in the beat. The subagent's two are reached one after the other.
  const at = (k: number) => {
    const e = EVENTS[k], b = indexOf(f.tl, String(e.at));
    const mates = EVENTS.filter((o) => o.at === e.at), m = mates.indexOf(e);
    return { b, from: mates.length > 1 ? 0.04 + m * 0.18 : 0.04, to: mates.length > 1 ? 0.14 + m * 0.18 : 0.18 };
  };
  const reached = (k: number) => { const a = at(k); return index > a.b ? 1 : index < a.b ? 0 : span(p, a.from, a.to); };
  let head = 0;
  EVENTS.forEach((_, k) => { if (k > 0) head += ease.inOut(reached(k)); });
  const k0 = Math.min(EVENTS.length - 1, Math.floor(head)), k1 = Math.min(EVENTS.length - 1, k0 + 1), t = head - k0;
  const hx = lerp(X[k0], X[k1], t);
  const drop = (x: number) => (x <= IN[0] || x >= OUT[1] ? 0 : x < IN[1] ? ease.inOut(span(x, IN[0], IN[1])) : x > OUT[0] ? 1 - ease.inOut(span(x, OUT[0], OUT[1])) : 1);
  const hy = lerp(MAIN, SUB, drop(hx));

  return (
    <g opacity={f.present}>
      <Again from={X[1]} to={X[7]} y={28}>every turn</Again>
      <Again from={X[2]} to={X[5]} y={68}>every tool call</Again>

      {/* what one square is */}
      <rect x={14} y={54} width={SQ} height={SQ} rx={3} style={{ fill: "var(--pt-top)", stroke: "var(--pt-ink-3)", strokeWidth: 1 }} />
      <Say x={37} y={68} anchor="start" fill="var(--pt-ink-2)">one command</Say>

      {/* the session, and the lane a subagent has to itself */}
      <path className="pt-edge" d={`M 14 ${MAIN} H 666`} style={{ strokeWidth: 1.5 }} />
      <path className="pt-guide" d={`M ${IN[0]} ${MAIN} C ${IN[1]} ${MAIN} ${IN[0]} ${SUB} ${IN[1]} ${SUB} H ${OUT[0]} C ${OUT[1]} ${SUB} ${OUT[0]} ${MAIN} ${OUT[1]} ${MAIN}`} />

      {EVENTS.map((e, k) => {
        const n = e.scripts as number, y = lineY(e), a = at(k);
        const told = resting ? 0 : f.on(String(e.at));
        const fired = resting ? 1 : reached(k);
        const now = index === a.b ? told * (fired >= 1 ? 1 : 0) : 0;
        const words = entity(model, String(e.of)).label.split(" ");
        const top = y - 14 - (n - 1) * PITCH - SQ;
        return (
          <g key={String(e.id)}>
            {Array.from({ length: n }, (_, i) => {
              // One after another from the line up, all lit before the beat's middle.
              const lit = index === a.b && !resting ? ease.out(span(p, a.to + i * 0.025, a.to + i * 0.025 + 0.04)) : fired;
              const ink = mix(ACC, "var(--pt-ink-2)", told);
              return <rect key={i} x={X[k] - SQ / 2} y={r3(y - 14 - SQ - i * PITCH)} width={SQ} height={SQ} rx={3}
                style={{ fill: mix(ink, "var(--pt-top)", lit), stroke: mix(ink, "var(--pt-ink-3)", lit), strokeWidth: 1 }} />;
            })}
            <Say x={X[k]} y={top - 8} size={20} weight={700} fill={now > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)"}>{n}</Say>
            <circle cx={X[k]} cy={y} r={4} style={{ fill: "var(--pt-bg)", stroke: "var(--pt-line)", strokeWidth: 1.5 }} />
            {words.map((w, i) => <Say key={w} x={X[k]} y={y + 23 + i * 16.5} size={14.5} weight={now > 0.5 ? 700 : 500}>{w}</Say>)}
          </g>
        );
      })}

      {resting ? null : <circle cx={r3(hx)} cy={r3(hy)} r={6.5} style={{ fill: ACC, stroke: "var(--pt-bg)", strokeWidth: 2 }} />}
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
