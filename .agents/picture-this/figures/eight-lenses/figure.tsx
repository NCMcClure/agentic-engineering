"use client";
// eight-lenses: one small real picture per lens, all eight always on the page.
// The pair being told takes the room; the other six step back to thumbnails.
// The subjects are the ones the Figures page names, each drawn from its own
// numbers: the edit distances of flaw and lawn, a six-item list, the planets'
// distances from the Sun.
import type { ReactNode } from "react";
import type { Model } from "../kit/model";
import { entity, rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { along } from "../kit/iso/project";
import type { P2 } from "../kit/iso/project";
import { clamp, ease, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 680, height: 430 };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ACC = "var(--pt-accent)", INK = "var(--pt-ink-2)", LINE = "var(--pt-line)", FACE = "var(--pt-top)", SHADE = "var(--pt-right)";

// Each picture is drawn in a box 200 by 110. `m` is how far it has got (0 to 1; a finished
// picture is 1) and `on` how much the story is on it, which is what its accent is worth.
type Art = { m: number; on: number };
const hot = (on: number, else_ = INK) => mix(ACC, else_, on);
const edge = { stroke: LINE, strokeWidth: 1 } as const;

/** Structure: a floppy disk's shell, liner and platter, pulled apart along one axis. */
function Structure({ m, on }: Art) {
  const gap = lerp(3, 40, ease.inOut(span(m, 0, 0.8)));
  const ring = (r: number, hole: number) => `M ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 Z M ${-hole} 0 A ${hole} ${hole} 0 1 1 ${hole} 0 A ${hole} ${hole} 0 1 1 ${-hole} 0 Z`;
  const part = (i: number): ReactNode => {
    if (i === 2) return <path d={ring(34, 9)} fillRule="evenodd" style={{ fill: hot(on), ...edge }} />;
    if (i === 1 || i === 3) return <path d={ring(36, 12)} fillRule="evenodd" style={{ fill: FACE, ...edge, strokeDasharray: "3 2" }} />;
    return (
      <g>
        <path d={`M -40 -40 H 32 L 40 -32 V 40 H -40 Z ${ring(11, 0)} M -7 16 H 7 V 36 H -7 Z`} fillRule="evenodd" style={{ fill: i ? SHADE : FACE, ...edge }} />
      </g>
    );
  };
  return (
    <g>
      <path className="pt-guide" d="M 2 55 H 198" />
      {[4, 3, 2, 1, 0].map((i) => <g key={i} transform={`matrix(0.42 -0.16 0 1.06 ${r3(100 + (i - 2) * gap)} 55)`}>{part(i)}</g>)}
    </g>
  );
}

/** Difference: the same app and API twice; on the left the slow work sits inside the API and the reply waits for it. */
function Difference({ m, on }: Art) {
  const work = span(m, 0.1, 0.75);
  const side = (x: number, queued: boolean) => {
    const reply = queued ? span(m, 0.1, 0.3) : span(m, 0.78, 0.95);
    return (
      <g transform={`translate(${x} 0)`}>
        <rect x={16} y={6} width={50} height={13} rx={3} style={{ fill: FACE, ...edge }} />
        <rect x={12} y={54} width={58} height={42} rx={4} style={{ fill: SHADE, ...edge }} />
        <path d="M 30 22 V 49 M 26.5 44.5 L 30 50 L 33.5 44.5" style={{ fill: "none", ...edge }} />
        {reply > 0 ? <path d={`M 52 50 V ${r3(lerp(50, 24, reply))} M 48.5 29.5 L 52 24 L 55.5 29.5`} style={{ fill: "none", stroke: hot(on, LINE), strokeWidth: 2 }} /> : null}
        <rect x={queued ? 78 : 20} y={65} width={queued ? 13 : 42} height={20} rx={2} style={{ fill: FACE, ...edge, strokeDasharray: "2 2" }} />
        <rect x={queued ? 78 : 20} y={65} width={r3((queued ? 13 : 42) * (queued ? 1 : work))} height={20} rx={2} style={{ fill: INK }} />
      </g>
    );
  };
  return <g>{side(0, false)}<path className="pt-rule" d="M 98 4 V 104" style={{ stroke: "var(--pt-line-2)" }} />{side(104, true)}</g>;
}

/** Path: an upload goes from the app to the API, waits in a stack, and comes out of the worker small. */
const ROAD: P2[] = [[18, 28], [128, 28], [128, 84], [184, 84]];
function Path({ m, on }: Art) {
  const [x, y] = along(ROAD, lerp(0.02, 1, m)), small = x > 129;
  const s = small ? 9 : 17;
  return (
    <g>
      <path d="M 18 28 H 128 V 84 H 184" style={{ fill: "none", ...edge }} />
      <rect x={4} y={16} width={28} height={24} rx={3} style={{ fill: FACE, ...edge }} />
      <rect x={56} y={12} width={32} height={32} rx={3} style={{ fill: SHADE, ...edge }} />
      {[0, 1, 2].map((i) => <rect key={i} x={112} y={14 + i * 11} width={32} height={7} rx={2} style={{ fill: FACE, ...edge }} />)}
      <rect x={112} y={68} width={32} height={32} rx={3} style={{ fill: SHADE, ...edge }} />
      <path d="M 170 74 V 95 A 14 5 0 0 0 198 95 V 74" style={{ fill: SHADE, ...edge }} />
      <ellipse cx={184} cy={74} rx={14} ry={5} style={{ fill: FACE, ...edge }} />
      <rect x={r3(x - s / 2)} y={r3(y - s / 2)} width={s} height={s} rx={1.5} style={{ fill: hot(on), stroke: FACE, strokeWidth: 1.5 }} />
    </g>
  );
}

/** Transformation: six numbers as bars, out of order on the left; each is copied into its place on the right. */
const LIST = model.data!.list as number[];
const SORTED = [...LIST].sort((a, b) => a - b);
function Transformation({ m, on }: Art) {
  const n = SORTED.length, k = Math.min(n - 1, Math.floor(m * n)), done = m >= 1;
  const bar = (v: number, i: number, x: number, fill: string) => <rect key={i} x={x + i * 14} y={100 - v * 15} width={11} height={v * 15} rx={1.5} style={{ fill, stroke: LINE, strokeWidth: 1 }} />;
  return (
    <g>
      {LIST.map((v, i) => bar(v, i, 2, !done && SORTED[k] === v ? hot(on, SHADE) : FACE))}
      <path d="M 92 56 H 106 M 101 51 L 107 56 L 101 61" style={{ fill: "none", ...edge, strokeWidth: 1.5 }} />
      {SORTED.map((v, i) => (i <= k ? bar(v, i, 115, !done && i === k ? hot(on, INK) : INK) : <path key={i} className="pt-guide" d={`M ${115 + i * 14} 100 H ${126 + i * 14}`} />))}
    </g>
  );
}

/** Time: four servers against the clock. Each leaves, takes the new version and is back before the next one goes. */
function Time({ m, on }: Art) {
  const X = 6, W = 188, now = X + W * m;
  return (
    <g>
      {[0, 1, 2, 3].map((i) => {
        const y = 10 + i * 24, a = X + 22 + i * 38, b = a + 30, cut = (v: number) => r3(clamp(v, X, now));
        const out = now > a && now < b;
        return (
          <g key={i}>
            <rect x={X} y={y} width={W} height={15} rx={2} style={{ fill: "none", stroke: "var(--pt-rule)", strokeWidth: 1 }} />
            <rect x={X} y={y} width={cut(a) - X} height={15} rx={2} style={{ fill: SHADE, ...edge }} />
            {now > a ? <rect x={a} y={y + 3} width={cut(b) - a} height={9} style={{ fill: out ? hot(on, FACE) : FACE, stroke: "var(--pt-ink-3)", strokeWidth: 1, strokeDasharray: out ? undefined : "2 2" }} /> : null}
            {now > b ? <rect x={b} y={y} width={r3(now - b)} height={15} rx={2} style={{ fill: INK, ...edge }} /> : null}
          </g>
        );
      })}
      {m < 1 ? <path d={`M ${r3(now)} 2 V 106`} style={{ stroke: LINE, strokeWidth: 1.5 }} /> : null}
    </g>
  );
}

/** Cases: one tile per way the decision can go, the same tree with a different branch taken. */
function Cases({ m, on }: Art) {
  const told = Math.min(2, Math.floor(m * 3));
  return (
    <g>
      {[0, 1, 2].map((c) => {
        const mine = m < 1 && c === told, taken = mine ? hot(on, LINE) : LINE;
        return (
          <g key={c} transform={`translate(${c * 68 + 1} 8)`}>
            <rect width={62} height={94} rx={5} style={{ fill: FACE, stroke: mine ? hot(on, "var(--pt-line-2)") : "var(--pt-line-2)", strokeWidth: 1 }} />
            {[0, 1, 2].map((i) => <path key={i} d={`M 31 24 L ${12 + i * 19} 72`} style={{ fill: "none", stroke: i === c ? taken : "var(--pt-line-2)", strokeWidth: i === c ? 2.5 : 1 }} />)}
            <circle cx={31} cy={22} r={7} style={{ fill: SHADE, ...edge }} />
            {[0, 1, 2].map((i) => <circle key={i} cx={12 + i * 19} cy={74} r={6.5} style={{ fill: i === c ? (mine ? hot(on) : INK) : FACE, stroke: i === c ? taken : "var(--pt-line-2)", strokeWidth: 1 }} />)}
          </g>
        );
      })}
    </g>
  );
}

/** Field: the edits between two words as a grid, each cell worked out from the three before it. */
const [DOWN, ACROSS] = rows(model, "words").map((w) => String(w.text));
const EDITS = (() => {
  const g = Array.from({ length: DOWN.length + 1 }, (_, r) => Array.from({ length: ACROSS.length + 1 }, (_, c) => (r ? r : c)));
  for (let r = 1; r <= DOWN.length; r++) for (let c = 1; c <= ACROSS.length; c++) g[r][c] = Math.min(g[r - 1][c] + 1, g[r][c - 1] + 1, g[r - 1][c - 1] + (DOWN[r - 1] === ACROSS[c - 1] ? 0 : 1));
  return g;
})();
function Field({ m, on }: Art) {
  const S = 21, n = 5, X = 48, last = n * n - 1, k = Math.min(last, Math.floor(m * n * n));
  return (
    <g>
      {EDITS.flatMap((row, r) => row.map((v, c) => {
        const i = r * n + c, seen = i <= k, at = i === k;
        return (
          <g key={i}>
            <rect x={X + c * S} y={2 + r * S} width={S - 2} height={S - 2} rx={2} style={{ fill: at ? hot(on, mix(INK, FACE, 0.1 + v * 0.2)) : seen ? mix(INK, FACE, 0.1 + v * 0.2) : "none", stroke: seen ? "none" : "var(--pt-line-2)", strokeWidth: 1 }} />
            {seen ? <text className="pt-label-sub" x={X + c * S + (S - 2) / 2} y={2 + r * S + 14} textAnchor="middle" opacity={r3(on)} style={{ fontSize: 12, fontWeight: 600, fill: at || v >= 2 ? "var(--pt-bg)" : "var(--pt-ink)" }}>{v}</text> : null}
          </g>
        );
      }))}
    </g>
  );
}

/** Scale: the planets at their real distances from the Sun, and the same eight spread out, joined one to one. */
const PLANETS = rows(model, "planets").map((r) => ({ id: String(r.id), au: Number(r.au) }));
const FAR = PLANETS[PLANETS.length - 1].au;
function Scale({ m, on }: Art) {
  return (
    <g>
      <path d="M 10 28 H 196" style={{ fill: "none", ...edge }} />
      {PLANETS.map((b, i) => {
        const x = 10 + (b.au / FAR) * 180, to = 28 + i * 23.2, g = ease.inOut(span(m, i * 0.02, i * 0.02 + 0.3)), mine = b.id === "earth";
        const ink = mine ? hot(on) : INK;
        return (
          <g key={b.id}>
            <path d={`M ${r3(x)} 28 L ${r3(lerp(x, to, g))} ${r3(lerp(28, 84, g))}`} style={{ fill: "none", stroke: mine ? hot(on, "var(--pt-ink-3)") : "var(--pt-ink-3)", strokeWidth: mine ? 1 + on : 1 }} />
            <circle cx={r3(x)} cy={28} r={mine ? 3.5 : 3} style={{ fill: ink, stroke: FACE, strokeWidth: 1 }} />
            <circle cx={r3(lerp(x, to, g))} cy={r3(lerp(28, 84, g))} r={r3(3 + 4 * g)} style={{ fill: ink }} />
          </g>
        );
      })}
      <circle cx={10} cy={28} r={8} style={{ fill: FACE, ...edge }} />
    </g>
  );
}

const ART: Record<string, (a: Art) => ReactNode> = { structure: Structure, difference: Difference, path: Path, transformation: Transformation, time: Time, cases: Cases, field: Field, scale: Scale };
// Four columns, one per beat, two lenses in each.
const PAIRS = model.beats.filter((b) => !b.rest).map((b) => b.focus);
const LEFT = 10, GAP = 8, WIDE = VIEW.width - LEFT * 2 - GAP * (PAIRS.length - 1), TOLD = 0.485, H = 201;

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  // A column's share of the page: even at rest, and most of it to the pair being told.
  const share = (beat: number, col: number) => (beat >= PAIRS.length || beat < 0 ? 1 / PAIRS.length : col === beat ? TOLD : (1 - TOLD) / (PAIRS.length - 1));
  const before = index === 0 ? PAIRS.length : index - 1, t = ease.inOut(span(f.frame.ms, 0, 400));
  const wide = PAIRS.map((_, c) => WIDE * lerp(share(before, c), share(index, c), t));
  let x = LEFT;
  return (
    <g opacity={f.present}>
      {PAIRS.flatMap((pair, c) => {
        const at = x, w = wide[c];
        x += w + GAP;
        const told = index === c;
        // The column's own size says how much the story is on it.
        const on = clamp((w / WIDE - (1 - TOLD) / 3) / (TOLD - (1 - TOLD) / 3));
        return pair.map((id, row) => {
          const y = 10 + row * (H + GAP), Draw = ART[id];
          const s = Math.min((w - 18) / 200, 1.3), size = lerp(12.5, 21, clamp((w - 100) / 200));
          const artH = 110 * s, mid = lerp(86, 80, on);
          return (
            <g key={id}>
              <rect className="pt-panel" x={r3(at)} y={y} width={r3(w)} height={H} rx={8} style={{ fill: "var(--pt-top)", stroke: told ? "var(--pt-line)" : "var(--pt-rule)" }} />
              <g transform={`translate(${r3(at + (w - 200 * s) / 2)} ${r3(y + mid - artH / 2)}) scale(${r3(s)})`}>
                <Draw m={told ? span(p, 0.12, 0.92) : 1} on={told ? on : 0} />
              </g>
              <text className="pt-label-sub" x={r3(at + w / 2)} y={r3(y + Math.max(lerp(153, 169, on), mid + artH / 2 + size * 0.75 + 2))} textAnchor="middle" style={{ fontSize: r3(size), fontWeight: 700, fill: "var(--pt-ink)" }}>{entity(model, id).label}</text>
              {told ? <text className="pt-label-sub" x={r3(at + w / 2)} y={y + 190} textAnchor="middle" opacity={r3(span(on, 0.7, 1))} style={{ fontSize: 15.5, fontWeight: 500, fill: "var(--pt-ink-2)" }}>{entity(model, id).note}</text> : null}
            </g>
          );
        });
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
