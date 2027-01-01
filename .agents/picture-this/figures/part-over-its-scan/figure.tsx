"use client";
// collar-lowered-on-post: the object itself, lit. The scan is clay, the part
// is glass, and the near half is taken away to show the cut through the
// deepest place, drawn again larger beside it. A caliper gives the one known
// size. Shapes are built from the measured sizes in the model.
import { useEffect, useMemo } from "react";
import { BufferGeometry, DoubleSide, Float32BufferAttribute, LatheGeometry, Shape, ShapeGeometry, Vector2 } from "three";
import type { Model, Row } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { project } from "../kit/iso/project";
import type { P3 } from "../kit/iso/project";
import { Block as FlatBlock, Cylinder as FlatDrum } from "../kit/iso/shapes";
import { ease, indexOf, outro, span } from "../kit/timeline";
import { Scene3D } from "../kit/three/scene";
import { Slab } from "../kit/three/shapes";
import { layerOf, Surface, useLook } from "../kit/three/materials";
import type { Preset } from "../kit/three/materials";
import data from "./model.json";

const model = data as Model;
const UNIT = 60;
const VIEW = { x: -400, y: -90, width: 734, height: 546 };
const sans = "var(--pt-font-sans, inherit)";
const r = (v: number) => Math.round(v * 100) / 100;
const fact = (id: string) => rows(model, "facts").find((f) => f.id === id) as Row;
const COLLAR = fact("collar"), DEEP = fact("deepest");

// One ground unit is a centimetre. The post stands at the middle of the plate.
const C = 3, PLATE = 6, THICK = 0.5;
const POST = { radius: 1.2, height: 1.6 }, SCREW = { x: 1.8, radius: 0.45, height: 0.34 };
const Ri = Number(COLLAR.bore) / 20, Ro = Number(COLLAR.outer) / 20, Z0 = Number(COLLAR.from) / 10, Z1 = Number(COLLAR.to) / 10;

/** The outline round a set of points on the page, for a shape whose own shading is too quiet to find it by. */
function outline(points: [number, number][]): string {
  const ps = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => list.reduce<[number, number][]>((h, q) => {
    while (h.length > 1) {
      const [a, b] = h.slice(-2);
      if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
      h.pop();
    }
    return [...h, q];
  }, []);
  return `M ${[...half(ps).slice(0, -1), ...half(ps.reverse()).slice(0, -1)].map((q) => q.map(r).join(" ")).join(" L ")} Z`;
}
const SCREW_LINE = outline(Array.from({ length: 13 }, (_, j) => Array.from({ length: 48 }, (_, i): [number, number] => {
  const a = (i / 48) * 2 * Math.PI, b = (j / 12) * (Math.PI / 2);
  const q = project([C + SCREW.x + SCREW.radius * Math.cos(b) * Math.cos(a), C + SCREW.radius * Math.cos(b) * Math.sin(a), SCREW.height * Math.sin(b)], UNIT);
  return [q[0], q[1]];
})).flat());

/** A shape lying level with the top of the plate, from its corners in centimetres. */
const lying = (corners: [number, number][]) => `M ${corners.map(([x, y]) => { const q = project([x, y, 0], UNIT); return `${r(q[0])} ${r(q[1])}`; }).join(" L ")} Z`;
const plank = (x0: number, y0: number, x1: number, y1: number) => lying([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);

/** The caliper: a ruled beam, and two jaws closed on the sides of the plate. */
function Caliper({ here, now }: { here: number; now: number }) {
  if (here <= 0) return null;
  const line = mix("var(--pt-accent)", "var(--pt-ink-2)", now), body = { fill: "var(--pt-top)", stroke: line, strokeWidth: 1.75 + now * 0.5, strokeLinejoin: "round" } as const;
  const [dx, dy] = project([0, (1 - here) * 0.9, 0], UNIT), y = PLATE + 0.78;
  const ticks = Array.from({ length: 13 }, (_, i) => { const a = project([i / 2, y, 0], UNIT), b = project([i / 2, y + (i % 2 ? 0.14 : 0.24), 0], UNIT); return `M ${r(a[0])} ${r(a[1])} L ${r(b[0])} ${r(b[1])}`; });
  return (
    <g opacity={r(here)} transform={`translate(${r(dx)} ${r(dy)})`}>
      <path d={plank(-0.2, y, PLATE + 0.75, y + 0.36)} style={body} />
      <path d={ticks.join(" ")} fill="none" style={{ stroke: line, strokeWidth: 1.5 }} />
      <path d={lying([[-0.22, PLATE - 0.8], [0, PLATE - 0.95], [0, y + 0.36], [-0.22, y + 0.36]])} style={body} />
      <path d={lying([[PLATE, PLATE - 0.95], [PLATE + 0.22, PLATE - 0.8], [PLATE + 0.22, y - 0.1], [PLATE + 0.6, y - 0.1], [PLATE + 0.6, y + 0.46], [PLATE, y + 0.46]])} style={body} />
    </g>
  );
}

/** The cut again, larger and face on: how far up into the collar the screw head reaches. */
const LENS = { x: 243, y: 358, r: 82, scale: 158 };
function Closer({ here }: { here: number }) {
  if (here <= 0) return null;
  const X = (x: number) => r(LENS.x + (x - 1.78) * LENS.scale), Y = (z: number) => r(LENS.y - (z - 0.2) * LENS.scale);
  const head = (from: number, to: number) => domeLine(from, to).map(([x, z]) => `${X(x)} ${Y(z)}`).join(" L ");
  const left = SCREW.x - SCREW.radius, x = X(Number(DEEP.x) / 10), low = Y(Z0), high = Y(Number(DEEP.z) / 10);
  return (
    <g opacity={r(here)}>
      <clipPath id="pt-scan-lens"><circle cx={LENS.x} cy={LENS.y} r={LENS.r} /></clipPath>
      <g clipPath="url(#pt-scan-lens)">
        <rect x={LENS.x - LENS.r} y={LENS.y - LENS.r} width={LENS.r * 2} height={LENS.r * 2} style={{ fill: "var(--pt-bg)" }} />
        <rect x={X(0)} y={Y(0)} width={600} height={90} style={{ fill: "var(--pt-clay)", stroke: "var(--pt-ink-2)", strokeWidth: 1.5 }} />
        <rect x={X(Ri)} y={Y(Z1)} width={(Ro - Ri) * LENS.scale} height={low - Y(Z1)} style={{ fill: "var(--pt-matte)" }} />
        <path d={`M ${head(left, SCREW.x + SCREW.radius)} Z`} style={{ fill: "var(--pt-clay)", stroke: "var(--pt-ink-2)", strokeWidth: 1.5 }} />
        <path d={`M ${X(left)} ${low} L ${head(left + 0.004, Ro)} L ${X(Ro)} ${low} Z`} style={{ fill: "var(--pt-accent)" }} />
        <text x={X((Ri + Ro) / 2)} y={LENS.y - 40} textAnchor="middle" style={{ fontFamily: sans, fontSize: 24, fontWeight: 600, fill: "var(--pt-bg)" }}>collar</text>
      </g>
      <circle cx={LENS.x} cy={LENS.y} r={LENS.r} fill="none" style={{ stroke: "var(--pt-accent)", strokeWidth: 2.5 }} />
      {/* From the collar's underside up to the top of the screw head, as a dimension: a tick and a point at each end. */}
      <path d={`M ${x} ${low} V ${high} M ${x - 7} ${high + 9} L ${x} ${high} L ${x + 7} ${high + 9} M ${x - 7} ${low - 9} L ${x} ${low} L ${x + 7} ${low - 9} M ${x - 11} ${high} h 22 M ${x - 11} ${low} h 22`} fill="none" style={{ stroke: "var(--pt-bg)", strokeWidth: 3.25, strokeLinecap: "round", strokeLinejoin: "round" }} />
    </g>
  );
}

type Half = "far" | "near";
/** Half of a turned shape, cut on the plane through the post and the screw. */
function turned(profile: [number, number][], half: Half) {
  return new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 72, half === "far" ? Math.PI / 2 : -Math.PI / 2, Math.PI);
}
/** An outline standing on the cut, facing the reader. */
function face(points: [number, number][]) {
  return new ShapeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))));
}
/** The screw's dome from one angle to another, only what is inside the collar or only what is not. */
function dome(half: Half, inside: boolean) {
  const at: number[] = [], n = 120, m = 28, from = half === "far" ? Math.PI : 0;
  const point = (i: number, j: number) => {
    const a = from + (i / n) * Math.PI, b = (j / m) * (Math.PI / 2);
    return [SCREW.x + SCREW.radius * Math.cos(b) * Math.cos(a), SCREW.height * Math.sin(b), SCREW.radius * Math.cos(b) * Math.sin(a)] as const;
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const q = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
    const mx = (q[0][0] + q[2][0]) / 2, my = (q[0][1] + q[2][1]) / 2, mz = (q[0][2] + q[2][2]) / 2, away = Math.hypot(mx, mz);
    if ((away > Ri && away < Ro && my > Z0) !== inside) continue;
    for (const k of [0, 2, 1, 0, 3, 2]) at.push(...q[k]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return g;
}
const domeLine = (from: number, to: number): [number, number][] => Array.from({ length: 33 }, (_, i) => {
  const x = from + ((to - from) * i) / 32;
  return [x, SCREW.height * Math.sqrt(Math.max(0, 1 - ((x - SCREW.x) / SCREW.radius) ** 2))];
});

function Piece({ make, preset, accent = 0, flat = false }: { make: () => BufferGeometry; preset: Preset; accent?: number; flat?: boolean }) {
  const look = useLook();
  const geometry = useMemo(make, []); // eslint-disable-line
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow={!flat && preset !== "glass"} receiveShadow={!flat && preset !== "glass"} layers={layerOf(preset)}>
      {flat && preset === "accent" ? <meshBasicMaterial color={look.accent} side={DoubleSide} /> : <Surface preset={preset} accent={accent} />}
    </mesh>
  );
}

const POST_LINE: [number, number][] = [[POST.radius, 0], [POST.radius, POST.height - 0.05], [POST.radius - 0.05, POST.height], [0, POST.height]];
const COLLAR_LINE: [number, number][] = [[Ri, Z0], [Ro, Z0], [Ro, Z1], [Ri, Z1], [Ri, Z0]];
const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const through = (id: string) => { const i = indexOf(f.tl, id); return index < i ? 0 : index > i ? 1 : p; };
  // The solid scene cannot fade by itself, so the page colour is drawn over it as the loop ends.
  const leaving = outro(f.tl, f.frame, 400);
  const come = ease.inOut(span(through("lay"), 0.06, 0.32)), has = index >= indexOf(f.tl, "lay");
  const inside = span(through("inside"), 0.08, 0.32);
  const away = ease.inOut(span(through("cut"), 0.02, 0.24)), read = span(through("cut"), 0.24, 0.38);
  const sized = span(through("size"), 0.1, 0.36);
  const lift = (1 - come) * 1.2;
  const near = away < 0.98, open = away > 0.02;
  const at = (x: number, y: number, z: number) => project([C + x, C + y, z], UNIT);
  const word = { fontFamily: sans, fontSize: 26, fontWeight: 600, paintOrder: "stroke", stroke: "var(--pt-bg)", strokeWidth: 5, strokeLinejoin: "round" } as const;
  const ink = (on: number) => mix("var(--pt-accent-ink)", "var(--pt-ink)", on);

  const fallback = (
    <>
      <FlatBlock at={[0, 0, -THICK]} size={[PLATE, PLATE, THICK]} />
      <FlatDrum at={[C, C, 0]} radius={POST.radius} height={POST.height} />
      <FlatDrum at={[C + SCREW.x, C, 0]} radius={SCREW.radius} height={SCREW.height} accent={inside} />
    </>
  );
  const half = (side: Half) => (
    <>
      <Piece make={() => turned(POST_LINE, side)} preset="clay" />
      <Piece make={() => dome(side, false)} preset="clay" />
      <Piece make={() => dome(side, true)} preset="clay" accent={inside} />
      {has ? <group position={[0, lift, 0]}><Piece make={() => turned(COLLAR_LINE, side)} preset="glass" /></group> : null}
    </>
  );
  // The width of the plate, along its near edge, until the caliper is on it.
  const a = project([0, PLATE + 0.42, -THICK], UNIT), b = project([PLATE, PLATE + 0.42, -THICK], UNIT);
  const deep = at(Number(DEEP.x) / 10, 0, Number(DEEP.z) / 10);
  const screw = at(SCREW.x + 0.3, 0.1, SCREW.height * 0.7), ring = project([C, C - Ro, Z1 + lift], UNIT);

  return (
    <g>
      <Scene3D fallback={fallback}>
        <Slab at={[0, 0, -THICK]} size={[PLATE, PLATE]} thickness={THICK} />
        <group position={[C, 0, C]}>
          {half("far")}
          {near ? <group position={[0, 0, away * 2.2]} scale={Math.max(0.001, 1 - away)}>{half("near")}</group> : null}
          {open ? (
            <group>
              <Piece flat make={() => face(box(-POST.radius, 0, POST.radius, POST.height))} preset="clay" />
              <Piece flat make={() => face(domeLine(SCREW.x - SCREW.radius, SCREW.x + SCREW.radius))} preset="clay" />
              <group position={[0, 0, 0.004]}>
                <Piece flat make={() => face(box(-Ro, Z0, -Ri, Z1))} preset="matte" />
                <Piece flat make={() => face(box(Ri, Z0, Ro, Z1))} preset="matte" />
              </group>
              <group position={[0, 0, 0.008]}>
                <Piece flat make={() => face([[SCREW.x - SCREW.radius, Z0] as [number, number], ...domeLine(SCREW.x - SCREW.radius + 0.004, Ro), [Ro, Z0]])} preset="accent" />
              </group>
            </group>
          ) : null}
        </group>
      </Scene3D>
      {/* The one known size: a question until the caliper answers it. The loop ends on the answer, so the two never share a frame. */}
      <g opacity={r(1 - span(through("size"), 0, 0.08))}>
        <path d={`M ${a[0]} ${a[1] - 9} v 18 M ${a[0]} ${a[1]} L ${b[0]} ${b[1]} M ${b[0]} ${b[1] - 9} v 18`} fill="none" style={{ stroke: "var(--pt-ink-2)", strokeWidth: 1.75 }} />
        <text x={-384} y={398} style={{ ...word, fill: "var(--pt-ink-2)" }}>how wide?</text>
      </g>
      <Caliper here={ease.out(sized)} now={f.on("size")} />
      <g opacity={r(span(sized, 0.4, 1))}>
        <text x={-384} y={384} style={{ ...word, fill: ink(f.on("size")) }}>caliper reads</text>
        <text x={-384} y={424} style={{ ...word, fontSize: 38, fontWeight: 700, fill: ink(f.on("size")) }}>60 mm</text>
      </g>
      {/* The names */}
      <g opacity={r(1 - givesWay(Math.max(read, away)))}>
        <path d={SCREW_LINE} fill="none" style={{ stroke: ink(f.on("inside")), strokeWidth: 2 }} />
        <path className="pt-leader" d={`M ${screw[0]} ${screw[1]} L 226 334`} style={{ stroke: "var(--pt-ink-2)", strokeWidth: 1.5 }} />
        <text x={246} y={362} textAnchor="middle" style={{ ...word, fill: ink(f.on("inside")) }}>screw head</text>
      </g>
      {has ? <text x={ring[0] - 92} y={ring[1] - 34} textAnchor="end" opacity={r(span(come, 0.6, 1))} style={{ ...word, fill: ink(f.on("lay")) }}>new part, a collar</text> : null}
      <text x={-384} y={-52} style={{ ...word, fill: "var(--pt-ink-2)", fontWeight: 400 }} opacity={r(1 - span(come, 0, 0.3))}>scan of the real thing</text>
      {read > 0 ? (
        <g opacity={r(read)}>
          <path d={`M ${deep[0]} ${deep[1] + 6} L ${LENS.x - 28} ${LENS.y - LENS.r + 5}`} fill="none" style={{ stroke: "var(--pt-accent)", strokeWidth: 2.25 }} />
          <text x={154} y={412} textAnchor="end" style={{ ...word, fontSize: 34, fontWeight: 700, fill: "var(--pt-accent-ink)" }}>{`${DEEP.mm} mm`}</text>
          <text x={154} y={441} textAnchor="end" style={{ ...word, fill: "var(--pt-ink)" }}>overlap</text>
        </g>
      ) : null}
      <Closer here={read} />
      <rect x={VIEW.x} y={VIEW.y} width={VIEW.width} height={VIEW.height} opacity={r(1 - leaving)} style={{ fill: "var(--pt-bg)" }} />
    </g>
  );
}
/** The plain name gives way to the measurement. */
const givesWay = (read: number) => Math.min(1, read * 2);

export default function Figure(props: StageProps) {
  return (
    <Stage model={model} unit={UNIT} viewBox={VIEW} {...props}>
      <Scene />
    </Stage>
  );
}
