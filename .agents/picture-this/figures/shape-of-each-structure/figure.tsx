"use client";
// shape-of-each-structure: five pieces on one reading line, first beat at the
// left and last at the right, one block a beat. A structure that runs in more
// than one line is drawn in that many. The marks (the point, the tension, the
// ask) sit on the beats structures.md gives those jobs to; each row is one
// order the file allows, and the four-view row is its full sixteen.
import type { ReactNode } from "react";
import type { Model, Row } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 680, height: 480 };
const STEPS = rows(model, "steps");
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ACC = "var(--pt-accent)";
const READ = mix("var(--pt-ink-3)", "var(--pt-top)", 0.4); // a beat that has been read: a shade both themes can show

const X0 = 146, STEP = 65, W = 58, ROW = 84, TOP = 12;
const midOf = (i: number) => TOP + ROW * i + 47;
// What a marked beat is called on the page: the function's own name, in plain words.
const NAME: Record<string, string> = { answer: "answer", ask: "ask", "what-could-be": "could be", "what-is": "as it is", call: "call to act", misconception: "wrong idea", aha: "it clicks", reveal: "new approach", provocation: "unsettled", agency: "what to do" };
const BEAT_OF: Record<string, string> = { "answer-first": "first", contrast: "gap", explainer: "click", two: "lines", four: "views" };
const SAID_ONCE = new Set(["contrast-2"]); // of three like beats, the one that carries the name

function Say({ x, y, size = 15, weight = 500, fill = "var(--pt-ink)", anchor = "middle", children }: { x: number; y: number; size?: number; weight?: number; fill?: string; anchor?: "start" | "middle" | "end"; children: ReactNode }) {
  return <text className="pt-label-sub" x={x} y={y} textAnchor={anchor} style={{ fontSize: size, fontWeight: weight, fill }}>{children}</text>;
}

/** One beat. A plain one is a box; the point is solid, the tension is striped, the ask points on past the page. */
function Beat({ x, y, w, h, role, full, now }: { x: number; y: number; w: number; h: number; role?: string; full: number; now: number }) {
  const edge = mix("var(--pt-ink-2)", "var(--pt-ink-3)", full);
  if (role === "ask") return <path d={`M ${x} ${y} H ${x + w - 13} L ${x + w} ${y + h / 2} L ${x + w - 13} ${y + h} H ${x} Z`} style={{ fill: mix("var(--pt-ink)", "var(--pt-top)", full), stroke: mix("var(--pt-ink)", "var(--pt-ink-3)", full), strokeWidth: 1, strokeLinejoin: "round" }} />;
  if (role === "point") return <rect x={x} y={y - 4} width={w} height={h + 8} rx={4} style={{ fill: mix(mix(ACC, "var(--pt-accent-soft)", now), "var(--pt-top)", full), stroke: mix(ACC, "var(--pt-ink-3)", full), strokeWidth: 1.5 }} />;
  const stripes: string[] = [];
  if (role === "tension") for (let s = x + 9; s < x + w + h; s += 9) {
    const x1 = Math.min(s, x + w), y1 = y + (s - x1), x2 = Math.max(s - h, x), y2 = y + (s - x2);
    if (y1 <= y + h && y2 >= y) stripes.push(`M ${r3(x1)} ${r3(y1)} L ${r3(x2)} ${r3(y2)}`);
  }
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={4} style={{ fill: role ? "var(--pt-top)" : mix(READ, "var(--pt-top)", full), stroke: edge, strokeWidth: 1 }} />
      {stripes.length ? <path d={stripes.join(" ")} opacity={r3(full)} style={{ fill: "none", stroke: "var(--pt-ink-2)", strokeWidth: 2 }} /> : null}
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const resting = f.frame.beat.rest === true;
  return (
    <g opacity={f.present}>
      {model.entities.map((e, i) => {
        const id = String(e.id), beat = BEAT_OF[id], b = indexOf(f.tl, beat);
        const told = f.on(beat), mid = midOf(i);
        const mine = STEPS.filter((s) => s.of === id);
        const lanes = id === "four" ? 4 : mine.some((s) => s.lane === 1) ? 2 : 1;
        // The piece is read from its first beat to its last, and is through by the middle of its beat.
        const read = resting || index > b ? 1 : index < b ? 0 : span(p, 0.04, 0.42);
        const full = (k: number, n: number) => ease.out(span(read * n, k, k + 1));
        const now = resting ? 1 : told;
        const h = lanes === 2 ? 18 : 24, gap = 23;
        const yOf = (lane: number) => (lanes === 2 ? mid - 5 - h / 2 + (lane ? gap / 2 : -gap / 2) : mid - h / 2);
        return (
          <g key={id}>
            {told > 0 ? <rect x={4} y={TOP + ROW * i + 1} width={672} height={ROW - 2} rx={8} opacity={r3(told)} style={{ fill: "var(--pt-top)" }} /> : null}
            {i ? <path className="pt-rule" d={`M 8 ${TOP + ROW * i} H 672`} /> : null}
            <Say x={14} y={mid + 6} size={17} weight={told > 0.5 ? 700 : 600} anchor="start">{e.label}</Say>
            {lanes === 4 ? Array.from({ length: 16 }, (_, k) => (
              <rect key={k} x={X0 + k * (STEP / 2)} y={mid - 25 + (k % 4) * 13} width={W / 2} height={10} rx={2.5}
                style={{ fill: mix(READ, "var(--pt-top)", full(k, 16)), stroke: mix("var(--pt-ink-2)", "var(--pt-ink-3)", full(k, 16)), strokeWidth: 1 }} />
            )) : mine.map((s: Row, k) => {
              const x = X0 + k * STEP, y = yOf(Number(s.lane)), role = s.role as string | undefined;
              const name = role ? NAME[String(s.fn)] : undefined;
              const said = name && (s.fn !== "what-could-be" || SAID_ONCE.has(String(s.id)));
              const seen = full(k, mine.length);
              return (
                <g key={String(s.id)}>
                  <Beat x={x} y={y} w={W} h={h} role={role} full={seen} now={now} />
                  {said ? <Say x={x + W / 2} y={s.lane === 1 ? y + h + 14 : y - (role === "point" ? 8 : 6)} size={14.5} weight={role === "point" ? 700 : 500} fill={role === "point" && now > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)"}>{name}</Say> : null}
                </g>
              );
            })}
            {id === "two" ? <><Say x={X0 + W / 2} y={yOf(0) - 6} size={14.5}>topic</Say><Say x={X0 + STEP + W / 2} y={yOf(1) + h + 14} size={14.5}>reader</Say></> : null}
            {id === "contrast" ? <Say x={X0 + W / 2} y={yOf(1) + h + 14} size={14.5}>as it is</Say> : null}
          </g>
        );
      })}

      {/* what the three marks are */}
      <path className="pt-rule" d={`M 8 ${TOP + ROW * 5} H 672`} />
      {([["point", "the point", 146], ["tension", "the tension", 296], ["ask", "the ask", 462]] as const).map(([role, word, x]) => (
        <g key={role}>
          <Beat x={x} y={TOP + ROW * 5 + 17} w={34} h={18} role={role} full={1} now={1} />
          <Say x={x + 43} y={TOP + ROW * 5 + 31} anchor="start">{word}</Say>
        </g>
      ))}
      <Say x={14} y={TOP + ROW * 5 + 31} anchor="start" fill="var(--pt-ink-2)">start to end</Say>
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
