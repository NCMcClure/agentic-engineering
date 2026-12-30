"use client";
// columns-and-slabs: one system, drawn twice as a block of three layers by
// three behaviours. On the left each issue is a column cut down through every
// layer; on the right each issue is a slab, one whole layer. Glass is not
// built yet. The accent is the slice an issue just built, which works; the
// layers on the right are matte black. A column that is whole gets a tick.
import type { Model } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { fitBox, project } from "../kit/iso/project";
import type { P3 } from "../kit/iso/project";
import { Block as Flat } from "../kit/iso/shapes";
import { Scene3D } from "../kit/three/scene";
import { Block } from "../kit/three/shapes";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const UNIT = 42;
const W = 1.12, DEEP = 1.7, H = 0.62, GX = 0.1, GZ = 0.1;
const PULL = 0.55; // how far the piece just built stands out of the block
const TURNS = ["first", "second", "third"];
const LAYERS = ["storage", "logic", "interface"]; // bottom up
// Where each block stands: level with each other on the page.
const LEFT: P3 = [0, 0, 0], RIGHT: P3 = [3.55, -3.55, 0];
const TOP = 3 * H + 2 * GZ;
const WIDE = 3 * W + 2 * GX;
const VIEW = fitBox([[0, 0, TOP], [0, DEEP, TOP], [WIDE, DEEP + PULL, 0], [RIGHT[0] + WIDE, RIGHT[1], 0], [RIGHT[0], RIGHT[1], TOP]], UNIT, [48, 40, 74, 130]);

type Cell = { key: string; at: P3; built: number; accent: number };

/** The nine pieces of one block, far ones first. */
function pieces(origin: P3, turn: (column: number, layer: number) => number, done: number[], now: number[]): Cell[] {
  const out: Cell[] = [];
  for (let layer = 0; layer < 3; layer++) for (let column = 0; column < 3; column++) {
    const t = turn(column, layer);
    out.push({
      key: `${column}-${layer}`,
      at: [origin[0] + column * (W + GX), origin[1] + now[t] * PULL, layer * (H + GZ)],
      built: done[t], accent: now[t],
    });
  }
  return out;
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const told = TURNS.map((id) => (index < indexOf(f.tl, id) ? 0 : index === indexOf(f.tl, id) ? ease.out(span(p, 0.04, 0.26)) : 1));
  const now = TURNS.map((id) => f.on(id));
  const left = pieces(LEFT, (column) => column, told, now);
  const right = pieces(RIGHT, (_, layer) => layer, told, now);
  const all = [...left.map((c) => ({ ...c, key: `l${c.key}` })), ...right.map((c) => ({ ...c, key: `r${c.key}` }))];
  const word = { fontFamily: "var(--pt-font-sans, inherit)", fontSize: 22, fontWeight: 650, letterSpacing: 0, textTransform: "none" } as const;
  // A slice counts when its own column is whole. By layer nothing counts until the last layer is in, and then all three do.
  const sliced = told.filter((t) => t > 0.6).length, layered = told[2] > 0.6 ? 3 : 0;
  const foot = (o: P3) => project([o[0] + WIDE, o[1] + DEEP, 0], UNIT);

  const size = [W, DEEP, H] as const;
  const flat = [...all].map((c) => <Flat key={c.key} at={c.at} size={size} lit={c.built} accent={c.key[0] === "l" ? c.accent : 0} />);
  // Over a column: a tick once every layer of it is there.
  const mark = (o: P3, column: number, on: number, accent: number) => {
    if (on <= 0) return null;
    const [x, y] = project([o[0] + column * (W + GX) + W / 2, o[1] + DEEP / 2 + accent * PULL, TOP], UNIT);
    const ink = accent > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)";
    return (
      <g key={`${o[0]}-${column}`} opacity={on}>
        <path className="pt-leader" d={`M ${x} ${y} L ${x} ${y - 22}`} />
        <circle cx={x} cy={y - 36} r={14} style={{ fill: "var(--pt-bg)", stroke: ink, strokeWidth: 2 }} />
        <path d={`M ${x - 6.4} ${y - 36} l 4.6 5 l 8.2 -10`} style={{ fill: "none", stroke: ink, strokeWidth: 2.8, strokeLinecap: "round", strokeLinejoin: "round" }} />
      </g>
    );
  };
  const under = (o: P3, title: string, n: number, hot: number) => {
    const [x, y] = foot(o);
    const cx = x - (WIDE + DEEP) * 0.866 * UNIT * 0.5 + 44;
    return (
      <g>
        <text className="pt-label" x={cx} y={y + 32} textAnchor="middle" style={word}>{title}</text>
        <text className="pt-label" x={cx} y={y + 58} textAnchor="middle" style={{ ...word, fontWeight: 400, fill: hot > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink-2)" }}>{n === 0 ? "nothing works yet" : `${n} of 3 working`}</text>
      </g>
    );
  };
  const ready = lerp(0, 1, told[2]);
  return (
    <>
      <Scene3D fallback={flat}>
        {all.map((c) => ({ ...c, made: c.built <= 0.02 ? "glass" as const : c.key[0] === "l" ? "clay" as const : "matte" as const })).map((c) => (
          // Keyed by its material too: a block that goes from glass to matte in place keeps what the glass was drawn with, and shows as a hole.
          <Block key={`${c.key}-${c.made}`} at={c.at} size={size} material={c.made} accent={c.key[0] === "l" ? c.accent * c.built : 0} lit={c.built > 0.02 ? 1 : 0.7} />
        ))}
      </Scene3D>
      {LAYERS.map((id, layer) => {
        const [x, y] = project([0, DEEP, layer * (H + GZ) + H / 2], UNIT);
        return <text key={id} className="pt-label" x={x - 34} y={y + 7} textAnchor="end" style={{ ...word, fontSize: 21, fontWeight: 400 }}>{id}</text>;
      })}
      {[0, 1, 2].map((c) => mark(LEFT, c, span(told[c], 0.6, 1), now[c]))}
      {[0, 1, 2].map((c) => mark(RIGHT, c, span(ready, 0.6, 1), 0))}
      {under(LEFT, "a slice per issue", sliced, Math.max(now[0], now[1], now[2]))}
      {under(RIGHT, "a layer per issue", layered, 0)}
    </>
  );
}

export default function Figure(props: StageProps) {
  return (
    <Stage model={model} unit={UNIT} viewBox={VIEW} {...props}>
      <Scene />
    </Stage>
  );
}
