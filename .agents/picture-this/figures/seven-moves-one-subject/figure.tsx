"use client";
// seven-moves-one-subject: one set, seen twice. On the left a floor plan with
// the camera on it; on the right the picture that camera takes. Both are drawn
// from the same positions, in metres: a point's place in the picture is the
// projection camera.mjs uses (project and basis), and blur is the lens's own
// circle of confusion, so the picture is what the plan gives and nothing else.
// The moves are the catalog's recipes, each with parameters in its range.
import type { Model } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { arrow } from "../kit/flat/connect";
import { mix } from "../kit/flat/geometry";
import type { P2 } from "../kit/flat/geometry";
import { toneFill } from "../kit/flat/panel";
import type { Tone } from "../kit/flat/panel";
import { clamp, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 700, height: 400 };

type Move = { id: string; y0: number; y1: number; yaw: number; f0: number; f1: number; s0: number; s1: number; n: number; walk: number };
const MOVES = rows(model, "moves") as unknown as Move[];
const SHAKE = model.data?.shake as number[][]; // yaw, pitch, roll, twelve a second
const SHAKE_SECONDS = 3;

// ---- the camera, as camera.mjs has it: x right, y ahead, z up, in metres and degrees -----------
type P3 = readonly [number, number, number];
type Cam = { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; focal: number; focus: number; n: number };
const SENSOR = [36, 20.25] as const;
const D2R = Math.PI / 180;
const HEIGHT = 1.2; // the camera's, and the point on the subject it is aimed at

function basis(yaw: number, pitch: number, roll: number) {
  const cy = Math.cos(yaw * D2R), sy = Math.sin(yaw * D2R), cp = Math.cos(pitch * D2R), sp = Math.sin(pitch * D2R), cr = Math.cos(roll * D2R), sr = Math.sin(roll * D2R);
  const turn = ([x, y, z]: P3): P3 => { const y1 = y * cp - z * sp, z1 = y * sp + z * cp; return [x * cy - y1 * sy, x * sy + y1 * cy, z1]; };
  return { right: turn([cr, 0, sr]), forward: turn([0, 1, 0]), up: turn([-sr, 0, cr]) };
}
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where a point lands in the picture, -1 to 1 across and up, and how far ahead of the camera it is. */
function project(cam: Cam, point: P3): { x: number; y: number; depth: number } {
  const b = basis(cam.yaw, cam.pitch, cam.roll);
  const d: P3 = [point[0] - cam.x, point[1] - cam.y, point[2] - cam.z];
  const depth = dot(d, b.forward);
  return { x: dot(d, b.right) / (depth * SENSOR[0] / (2 * cam.focal)), y: dot(d, b.up) / (depth * SENSOR[1] / (2 * cam.focal)), depth };
}
/** The width of the blur of something at a depth, as a share of the picture's width. */
const blurOf = (cam: Cam, depth: number) => (cam.focal ** 2 / (cam.n * (cam.focus * 1000 - cam.focal))) * (Math.abs(depth - cam.focus) / depth) / SENSOR[0];

const cubic = (s: number, a: number, b: number) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
/** The recipes' "ease-in-out": the cubic bezier 0.42 0 0.58 1. */
function easeInOut(u: number) {
  if (u <= 0 || u >= 1) return clamp(u);
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const s = (lo + hi) / 2; if (cubic(s, 0.42, 0.58) < u) lo = s; else hi = s; }
  return cubic(lo, 0, 1);
}

function cameraAt(move: Move, e: number, seconds: number): Cam {
  const cam: Cam = { x: 0, y: lerp(move.y0, move.y1, e), z: HEIGHT, yaw: move.yaw * e, pitch: 0, roll: 0, focal: lerp(move.f0, move.f1, e), focus: lerp(move.s0, move.s1, e), n: move.n };
  if (move.id !== "handheld") return cam;
  const at = clamp(seconds, 0, SHAKE_SECONDS) * 12, i = Math.min(SHAKE.length - 2, Math.floor(at));
  const [yaw, pitch, roll] = SHAKE[i].map((v, k) => lerp(v, SHAKE[i + 1][k], at - i));
  return { ...cam, yaw, pitch, roll };
}

// ---- the set: flat cut-outs standing on the ground, each at its own distance --------------------
const ring = (cx: number, cz: number, rx: number, rz = rx, n = 28): [number, number][] => Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((2 * Math.PI * i) / n), cz + rz * Math.sin((2 * Math.PI * i) / n)]);
const box = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
type Shape = { points: [number, number][]; tone: Tone | "door" };
type Thing = { id: string; x: number; y: number; size: [number, number]; tone: Tone; shapes: Shape[]; round?: boolean };
const PERSON: Shape[] = [
  { tone: "strong", points: [[-0.15, 0], [-0.17, 0.62], [-0.25, 0.72], [-0.27, 1.12], [-0.25, 1.28], [-0.2, 1.37], [-0.12, 1.42], [0.12, 1.42], [0.2, 1.37], [0.25, 1.28], [0.27, 1.12], [0.25, 0.72], [0.17, 0.62], [0.15, 0]] },
  { tone: "strong", points: ring(0, 1.61, 0.14, 0.16) },
];
const tree = (h: number, r: number): Shape[] => [{ tone: "mid", points: box(-0.1, 0, 0.1, h - r) }, { tone: "mid", points: ring(0, h - r, r) }];
const SET: Thing[] = [
  { id: "tree-left", x: -1.1, y: 2.9, size: [1.1, 1.1], tone: "quiet", round: true, shapes: tree(2.7, 0.62) },
  { id: "tree-right", x: 1.75, y: 2.5, size: [1.1, 1.1], tone: "quiet", round: true, shapes: tree(2.4, 0.6) },
  { id: "house", x: -3.25, y: 1.5, size: [2, 1.1], tone: "mid", shapes: [
    { tone: "mid", points: [[-1, 0], [-1, 1.5], [-1.15, 1.5], [0, 2.4], [1.15, 1.5], [1, 1.5], [1, 0]] },
    { tone: "door", points: box(-0.24, 0, 0.24, 1.05) },
  ] },
  { id: "person", x: 0, y: 0, size: [0.5, 0.5], tone: "strong", round: true, shapes: PERSON },
  { id: "lamp", x: -0.2, y: -6, size: [0.34, 0.34], tone: "mid", round: true, shapes: [{ tone: "strong", points: box(-0.018, 0, 0.018, 1.2) }, { tone: "mid", points: [[-0.05, 1.18], [-0.085, 1.33], [0.085, 1.33], [0.05, 1.18]] }, { tone: "strong", points: [[-0.11, 1.33], [0, 1.4], [0.11, 1.33]] }] },
];

// ---- layout, in px -----------------------------------------------------------------------------
const PLAN = { x: 20, y: 40, width: 214, height: 344 };
const PX = 28; // a metre on the plan
const plan = (x: number, y: number): P2 => [PLAN.x + 138 + x * PX, PLAN.y + 98 - y * PX];
const PIC = { x: 258, y: 40, width: 422, height: (422 * 9) / 16 };
const pic = (x: number, y: number): P2 => [PIC.x + (PIC.width * (x + 1)) / 2, PIC.y + (PIC.height * (1 - y)) / 2];
const CHIP = { y: 318, width: 130, height: 60, gap: 16 };

const r = (v: number) => Math.round(v * 10) / 10;
const path = (pts: readonly P2[], close = true) => `M ${pts.map(([x, y]) => `${r(x)} ${r(y)}`).join(" L ")}${close ? " Z" : ""}`;
const sans = (size: number, fill = "var(--pt-ink)", weight = 400) => ({ fontSize: size, fill, fontWeight: weight });
const DOOR = "var(--pt-top)";

/** One thing's outlines in the picture, or null when any of it is not in front of the camera. */
function outlines(cam: Cam, thing: Thing, dx = 0): P2[][] | null {
  const all = thing.shapes.map((s) => s.points.map(([x, z]) => project(cam, [thing.x + dx + x, thing.y, z])));
  if (all.some((pts) => pts.some((q) => q.depth < 0.1))) return null;
  return all.map((pts) => pts.map((q) => pic(q.x, q.y)));
}

function Picture({ cam, start, walk, hot }: { cam: Cam; start: Cam; walk: number; hot: number }) {
  // The ground runs to the horizon: a level line far off, tilted and lifted as the camera is.
  const far = (a: number) => { const q = project(cam, [cam.x - Math.sin((cam.yaw + a) * D2R) * 1e6, cam.y + Math.cos((cam.yaw + a) * D2R) * 1e6, 0]); return pic(q.x, q.y); };
  const [a, b] = [far(60), far(-60)];
  const person = SET.find((t) => t.id === "person") as Thing;
  const before = outlines(start, person);
  return (
    <g>
      <clipPath id="seven-moves-picture"><rect x={PIC.x} y={PIC.y} width={PIC.width} height={PIC.height} rx={6} /></clipPath>
      <g clipPath="url(#seven-moves-picture)">
        <rect x={PIC.x} y={PIC.y} width={PIC.width} height={PIC.height} style={{ fill: "var(--pt-top)" }} />
        <path d={path([a, b, [b[0], PIC.y + PIC.height + 900], [a[0], PIC.y + PIC.height + 900]])} style={{ fill: "var(--pt-right)" }} />
        {SET.map((thing) => {
          const subject = thing.id === "person", drawn = outlines(cam, thing, subject ? walk : 0);
          if (!drawn) return null;
          const depth = project(cam, [thing.x, thing.y, HEIGHT]).depth;
          const sigma = (blurOf(cam, depth) * PIC.width) / 4; // a disc's spread is a quarter of its width
          return (
            <g key={thing.id} style={sigma > 0.4 ? { filter: `blur(${sigma.toFixed(2)}px)` } : undefined}>
              {drawn.map((pts, i) => {
                const tone = thing.shapes[i].tone, fill = tone === "door" ? DOOR : toneFill(thing.id.startsWith("tree") ? "quiet" : tone);
                return <path key={i} d={path(pts)} style={{ fill: subject && hot > 0 ? mix("var(--pt-accent)", fill, hot) : fill }} />;
              })}
            </g>
          );
        })}
        {before ? before.map((pts, i) => (
          <g key={i}>
            <path d={path(pts)} style={{ fill: "none", stroke: "var(--pt-top)", strokeWidth: 3.5 }} />
            <path className="pt-guide" d={path(pts)} style={{ stroke: "var(--pt-ink)", strokeWidth: 1.5 }} />
          </g>
        )) : null}
      </g>
      <rect className="pt-edge" x={PIC.x} y={PIC.y} width={PIC.width} height={PIC.height} rx={6} style={{ strokeWidth: 1.5 }} />
    </g>
  );
}

/** The camera on the plan: its body, its lens, and the wedge of the set it sees. */
function PlanCamera({ cam, ghost = false, accent = 0, wedge = 0 }: { cam: Cam; ghost?: boolean; accent?: number; wedge?: number }) {
  const [cx, cy] = plan(cam.x, cam.y), half = Math.atan(SENSOR[0] / (2 * cam.focal));
  const ray = (side: number): P2 => { const a = cam.yaw * D2R - side * half; return plan(cam.x - Math.sin(a) * 16, cam.y + Math.cos(a) * 16); };
  const [left, right] = [ray(-1), ray(1)];
  const ink = accent > 0 ? mix("var(--pt-accent)", "var(--pt-ink)", accent) : "var(--pt-ink)";
  const edge = wedge > 0 ? mix("var(--pt-accent)", "var(--pt-ink-2)", wedge) : "var(--pt-ink-2)";
  if (ghost) return <path className="pt-guide" d={path([left, [cx, cy], right], false)} />;
  return (
    <g>
      <path d={path([left, [cx, cy], right])} style={{ fill: "var(--pt-top)", opacity: 0.75 }} />
      <path d={path([left, [cx, cy], right], false)} style={{ fill: "none", stroke: edge, strokeWidth: 1.75 }} />
      <g transform={`rotate(${r(-cam.yaw * 10) / 10} ${r(cx)} ${r(cy)})`}>
        <path d={path([[cx - 6, cy - 4], [cx + 6, cy - 4], [cx + 3.5, cy + 3], [cx - 3.5, cy + 3]])} style={{ fill: ink }} />
        <rect x={r(cx - 8)} y={r(cy + 2)} width={16} height={15} rx={3} style={{ fill: ink }} />
      </g>
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p, beat, ms } = f.frame;
  const resting = Boolean(beat.rest);
  const move = MOVES[Math.min(index, MOVES.length - 1)];
  const e = resting ? 1 : easeInOut(span(p, 0.1, 0.5));
  const cam = cameraAt(move, e, resting ? SHAKE_SECONDS : ms / 1000), start = cameraAt(move, 0, 0);
  const walk = move.walk * e;

  const place = move.y0 !== move.y1, aim = move.yaw !== 0 || move.id === "handheld", zoom = move.f0 !== move.f1, focus = move.id === "rack-focus";
  const chips: [string, boolean, string][] = [
    ["Place", place, place ? `${-move.y0} m to ${-move.y1} m` : "stays"],
    ["Aim", aim, move.yaw ? `turns ${move.yaw}°` : aim ? "sways" : "stays"],
    ["Lens", zoom || focus, zoom ? "gets wider" : focus ? "refocuses" : "stays"],
  ];
  const on = resting ? 0 : 1;
  const [px, py] = plan(cam.x, cam.y), [sx, sy] = plan(start.x, start.y);
  const focusY = plan(0, cam.y + cam.focus)[1], focusHalf = (cam.focus * SENSOR[0] * PX) / (2 * cam.focal);

  return (
    <g opacity={f.present}>
      <text className="pt-label" x={PLAN.x} y={26} style={{ fontSize: 13 }}>From above</text>
      <text className="pt-label" x={PIC.x} y={26} style={{ fontSize: 13 }}>What the camera sees</text>

      {/* The plan */}
      <clipPath id="seven-moves-plan"><rect x={PLAN.x} y={PLAN.y} width={PLAN.width} height={PLAN.height} rx={6} /></clipPath>
      <g clipPath="url(#seven-moves-plan)">
        <rect x={PLAN.x} y={PLAN.y} width={PLAN.width} height={PLAN.height} style={{ fill: "var(--pt-right)" }} />
        <PlanCamera cam={cam} accent={on * (place || aim ? 1 : 0)} wedge={on * (zoom ? 1 : 0)} />
        {place || move.yaw ? <PlanCamera cam={start} ghost /> : null}
        {SET.map((t) => {
          const [x, y] = plan(t.x + (t.id === "person" ? walk : 0), t.y), w = t.size[0] * PX, h = t.size[1] * PX;
          const fill = t.id === "person" && move.walk && on ? "var(--pt-accent)" : toneFill(t.id.startsWith("tree") ? "quiet" : t.tone);
          return t.round
            ? <ellipse key={t.id} cx={r(x)} cy={r(y)} rx={w / 2} ry={h / 2} style={{ fill, stroke: "var(--pt-bg)", strokeWidth: 1 }} />
            : <rect key={t.id} x={r(x - w / 2)} y={r(y - h / 2)} width={w} height={h} style={{ fill, stroke: "var(--pt-bg)", strokeWidth: 1 }} />;
        })}
        {focus ? <line x1={r(px - focusHalf)} x2={r(px + focusHalf)} y1={r(focusY)} y2={r(focusY)} style={{ stroke: on ? "var(--pt-accent)" : "var(--pt-ink)", strokeWidth: 3 }} /> : null}
        {place && Math.abs(sy - py) > 12 ? (
          <g style={{ opacity: on }}>
            <line x1={sx + 18} x2={sx + 18} y1={r(sy)} y2={r(py)} style={{ stroke: "var(--pt-accent)", strokeWidth: 2 }} />
            <path d={arrow([sx + 18, r(py)], sy > py ? -90 : 90, 8)} style={{ fill: "var(--pt-accent)" }} />
          </g>
        ) : null}
      </g>
      <rect className="pt-edge" x={PLAN.x} y={PLAN.y} width={PLAN.width} height={PLAN.height} rx={6} style={{ stroke: "var(--pt-line-2)" }} />

      <Picture cam={cam} start={start} walk={walk} hot={on * (move.walk ? 1 : 0)} />

      {/* Which of the three the move changes */}
      <text className="pt-label" x={PIC.x} y={CHIP.y - 12} style={{ fontSize: 13 }}>The camera&apos;s</text>
      {chips.map(([name, changes, how], i) => {
        const x = PIC.x + i * (CHIP.width + CHIP.gap), lit = changes && on;
        return (
          <g key={name}>
            <rect x={x} y={CHIP.y} width={CHIP.width} height={CHIP.height} rx={6}
              style={{ fill: lit ? "var(--pt-accent-soft)" : "var(--pt-bg)", stroke: lit ? "var(--pt-accent)" : "var(--pt-line-2)", strokeWidth: lit ? 1.75 : 1 }} />
            <text className="pt-label-sub" x={x + 12} y={CHIP.y + 25} style={sans(18, changes ? "var(--pt-ink)" : "var(--pt-ink-2)", changes ? 600 : 400)}>{name}</text>
            <text className="pt-label-sub" x={x + 12} y={CHIP.y + 46} style={sans(15, changes ? "var(--pt-ink)" : "var(--pt-ink-2)")}>{how}</text>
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
