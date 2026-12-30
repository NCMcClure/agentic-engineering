"use client";
// lid-past-the-box: two open boxes and the same lid, in the same millimetres.
// In both the lid ends in the same free place; it gets there along one straight
// line, and a catch on one rim stands in that line. The sizes are a model the
// check was run on: 0 mm for the plain box, 8 mm for the other.
import { useId } from "react";
import type { ReactNode } from "react";
import type { Model } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { arrow } from "../kit/flat/connect";
import { mix } from "../kit/flat/geometry";
import { block, disc, line, plate, project } from "../kit/iso/project";
import type { P2, P3 } from "../kit/iso/project";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const U = 3.55; // px per millimetre
const VIEW = { x: 0, y: 0, width: 700, height: 452 };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ACC = "var(--pt-accent)";
const MM = Object.fromEntries(rows(model, "millimetres").map((r) => [String(r.id), r as unknown as { x: number; y: number; z: number; w: number; d: number; h: number }]));
const VALUE = Object.fromEntries(rows(model, "results").map((r) => [String(r.id), Number(r.value)]));
const { box: BOX, opening: OPEN, lid: LID, catch: CATCH } = MM;
const RIM = BOX.h, HIGH = 52, TOUCH = CATCH.z + CATCH.h;
// The patch where the lid and the catch meet, seen along the path: the two outlines' overlap.
const PATCH = { x: Math.max(LID.x, CATCH.x), y: Math.max(LID.y, CATCH.y), x2: Math.min(LID.x + LID.w, CATCH.x + CATCH.w), y2: Math.min(LID.y + LID.d, CATCH.y + CATCH.d) };

function Say({ x, y, size = 16, weight = 500, fill = "var(--pt-ink)", anchor = "middle", children }: { x: number; y: number; size?: number; weight?: number; fill?: string; anchor?: "start" | "middle" | "end"; children: ReactNode }) {
  return <text className="pt-label" x={x} y={y} textAnchor={anchor} style={{ fontFamily: "var(--pt-font-sans, inherit)", letterSpacing: 0, textTransform: "none", fontSize: size, fontWeight: weight, fill, ["--pt-halo" as string]: "transparent" }}>{children}</text>;
}
const shape = (ps: readonly P2[]) => `${line(ps)} Z`;
const at = (p: P3) => project(p, U);

function Solid({ s, z = s.z, h = s.h, top = "var(--pt-top)", left = "var(--pt-left)", right = "var(--pt-right)", stroke = "var(--pt-line)" }: { s: { x: number; y: number; z: number; w: number; d: number; h: number }; z?: number; h?: number; top?: string; left?: string; right?: string; stroke?: string }) {
  const b = block(s.x, s.y, z, s.w, s.d, h, U);
  return (
    <g>
      <path className="pt-edge" d={shape(b.left)} style={{ fill: left, stroke }} />
      <path className="pt-edge" d={shape(b.right)} style={{ fill: right, stroke }} />
      <path className="pt-edge" d={shape(b.top)} style={{ fill: top, stroke }} />
    </g>
  );
}

/** The lid, a shade darker than the box so that it never reads as the box's floor. */
function Lid({ z, h = LID.h }: { z: number; h?: number }) {
  return <Solid s={LID} z={z} h={h} top={mix("var(--pt-ink-3)", "var(--pt-top)", 0.42)} left={mix("var(--pt-ink-3)", "var(--pt-left)", 0.55)} right={mix("var(--pt-ink-3)", "var(--pt-right)", 0.7)} />;
}

/** One box with its lid. `z` is where the lid's underside is; `way` how much of its straight line is shown. */
function Case({ x, held, z, way, told, patch, shown }: { x: number; held: boolean; z: number; way: number; told: number; patch: number; shown: number }) {
  const clip = useId();
  const mouth = plate(OPEN.x, OPEN.y, RIM, OPEN.w, OPEN.d, U);
  const wall = (a: P3, b: P3): P2[] => [at(a), at(b), at([b[0], b[1], OPEN.z]), at([a[0], a[1], OPEN.z])];
  const x2 = OPEN.x + OPEN.w, y2 = OPEN.y + OPEN.d;
  const outer = block(BOX.x, BOX.y, BOX.z, BOX.w, BOX.d, BOX.h, U);
  const seat = plate(LID.x, LID.y, LID.z + LID.h, LID.w, LID.d, U);
  const rail = mix(ACC, "var(--pt-ink-3)", told);
  const lidTop = z + LID.h;
  const over = z >= RIM;
  const [cx, cy] = at([(PATCH.x + PATCH.x2) / 2, (PATCH.y + PATCH.y2) / 2, lidTop]);
  const ring = disc((PATCH.x + PATCH.x2) / 2, (PATCH.y + PATCH.y2) / 2, lidTop, VALUE.held / 2, U);
  const corners: [number, number][] = [[LID.x, LID.y], [LID.x + LID.w, LID.y], [LID.x + LID.w, LID.y + LID.d], [LID.x, LID.y + LID.d]];
  const lid = over ? <Lid z={z} /> : (
    <g>
      <g clipPath={`url(#${clip})`}><Lid z={z} /></g>
      {lidTop > RIM ? <Lid z={RIM} h={lidTop - RIM} /> : null}
    </g>
  );
  const [catchX, catchY] = at([CATCH.x + CATCH.w / 2, CATCH.y + CATCH.d / 2, TOUCH]);
  const [tabX, tabY] = at([CATCH.x + CATCH.w, CATCH.y, TOUCH]);
  const [railX] = at([LID.x + LID.w, LID.y, 0]);
  const [lidX, lidY] = at([LID.x + LID.w * 0.42, LID.y + LID.d * 0.68, lidTop]);
  return (
    <g transform={`translate(${x} 214)`}>
      <clipPath id={clip}><path d={shape(mouth)} /></clipPath>
      <path className="pt-edge" d={shape(outer.left)} style={{ fill: "var(--pt-left)" }} />
      <path className="pt-edge" d={shape(outer.right)} style={{ fill: "var(--pt-right)" }} />
      <path className="pt-edge" d={shape(outer.top)} style={{ fill: "var(--pt-top)" }} />
      <g clipPath={`url(#${clip})`}>
        <path className="pt-edge" d={shape(wall([OPEN.x, OPEN.y, RIM], [x2, OPEN.y, RIM]))} style={{ fill: "var(--pt-left)" }} />
        <path className="pt-edge" d={shape(wall([OPEN.x, y2, RIM], [OPEN.x, OPEN.y, RIM]))} style={{ fill: "var(--pt-right)" }} />
        <path className="pt-edge" d={shape(plate(OPEN.x, OPEN.y, OPEN.z, OPEN.w, OPEN.d, U))} style={{ fill: "var(--pt-left)" }} />
        {z > LID.z + 1 ? <path className="pt-guide" d={shape(seat)} style={{ stroke: rail }} /> : null}
      </g>
      <path className="pt-edge" d={shape(mouth)} />
      {over ? null : lid}
      {held ? <Solid s={CATCH} /> : null}
      {held ? <Say x={catchX} y={catchY + 5}>catch</Say> : null}
      {/* the straight line, from each corner of where it starts to where the lid is */}
      {way > 0 ? (
        <g opacity={r3(way)}>
          <path className="pt-guide" d={shape(plate(LID.x, LID.y, HIGH + LID.h, LID.w, LID.d, U))} style={{ stroke: rail }} />
          {/* which way it goes */}
          <path d={arrow([railX, (at([LID.x + LID.w, LID.y, (HIGH + RIM) / 2 + LID.h])[1])], 90, 10)} style={{ fill: rail }} />
          {corners.map(([a, b], i) => i === 0 && !over ? null : <path key={i} className="pt-guide" d={line([at([a, b, HIGH + LID.h]), at([a, b, Math.max(lidTop, i === 0 ? lidTop : RIM)])])} style={{ stroke: rail }} />)}
        </g>
      ) : null}
      {over ? lid : null}
      <Say x={lidX} y={lidY + 6} size={17}>lid</Say>
      {patch > 0 ? (
        <g opacity={r3(patch)}>
          <path className="pt-edge" d={shape(plate(PATCH.x, PATCH.y, lidTop, PATCH.x2 - PATCH.x, PATCH.y2 - PATCH.y, U))} style={{ fill: ACC, stroke: ACC }} />
          <ellipse cx={ring.cx} cy={ring.cy} rx={ring.rx} ry={ring.ry} style={{ fill: "none", stroke: "var(--pt-bg)", strokeWidth: 2 }} />
          <path className="pt-leader" d={`M ${r3(cx - 3)} ${r3(cy - 11)} L ${r3(cx - 17)} ${r3(cy - 74)}`} style={{ stroke: "var(--pt-ink)" }} />
          <Say x={r3(cx - 5)} y={r3(cy - 82)} size={18} weight={700} fill="var(--pt-accent-ink)">{VALUE.held} mm wide</Say>
          <path className="pt-leader" d={`M ${r3(tabX - 2)} ${r3(tabY)} L ${r3(railX + 4)} ${r3(catchY - 12)}`} style={{ stroke: "var(--pt-ink)" }} />
          <Say x={r3(railX + 7)} y={r3(catchY - 8)} size={15.5} anchor="start">catch</Say>
        </g>
      ) : null}
      {/* what the check reports */}
      {shown > 0 ? (
        <g opacity={r3(shown)}>
          <Say x={28} y={222} size={30} weight={700} fill={held && told > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)"}>{held ? VALUE.held : VALUE.free} mm</Say>
        </g>
      ) : null}
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const rest = f.frame.beat.rest === true;
  const go = (id: string) => (rest || index > indexOf(f.tl, id) ? 1 : index < indexOf(f.tl, id) ? 0 : p);
  const a = go("down"), b = go("stopped");
  // Lifted to the start of the line, then straight down it.
  const z = (q: number, end: number) => (q < 0.12 ? lerp(LID.z, HIGH, ease.inOut(span(q, 0, 0.12))) : lerp(HIGH, end, ease.inOut(span(q, 0.15, 0.42))));
  // The catch only has to be lifted past once, in the picture: the held lid fades up to its start rather than through it.
  const swap = b > 0 && b < 0.1 ? 1 - Math.sin(span(b, 0, 0.1) * Math.PI) : 1;
  const zb = b <= 0.05 ? LID.z : b < 0.15 ? HIGH : lerp(HIGH, TOUCH, ease.inOut(span(b, 0.15, 0.38)));
  return (
    <g opacity={f.present}>
      <Case x={153} held={false} z={z(a, LID.z)} way={span(a, 0.08, 0.14)} told={f.on("down")} patch={0} shown={span(a, 0.4, 0.47)} />
      <g opacity={r3(0.35 + 0.65 * swap)}>
        <Case x={497} held z={zb} way={span(b, 0.08, 0.14)} told={f.on("stopped")} patch={span(b, 0.36, 0.42)} shown={span(b, 0.4, 0.47)} />
      </g>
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
