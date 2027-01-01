"use client";
// parallax-tells-them-apart: three clips of the same three things, and the
// trail each thing leaves down a strip as its clip plays. When the camera
// travels, a near thing's trail cuts across a far one's; when it turns, and
// when it travels past a flat painting, the trails run together, which is why
// the study can name the first and has to choose for the last.
//
// Where a thing is in the picture is a projection of where it stands, in
// metres, past a camera that moves 1.5 m or turns 18 degrees on a 50 mm lens.
// The three names are what study.mjs's studyClip returned for textured clips
// rendered from these numbers: truck, pan, and pan marked ambiguous.
import type { Model } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { arrow } from "../kit/flat/connect";
import { mix } from "../kit/flat/geometry";
import type { P2 } from "../kit/flat/geometry";
import { toneFill } from "../kit/flat/panel";
import { ease, indexOf, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 700, height: 404 };

type Clip = { at: string; travel: number; turn: number; painted: boolean };
const CLIPS = rows(model, "clips") as unknown as Clip[];
const THINGS = rows(model, "things").map((t) => ({ id: String(t.of), x: Number(t.x), depth: Number(t.depth) }));
const [NEAR, MIDDLE, FAR] = THINGS;
const WALL = MIDDLE.depth; // how far off the painting hangs

const HEAD = ["It travels", "It turns", "It travels"];
const SUB = ["past a real place", "in the same place", "past a painting of it"];
const NAME = ["truck", "pan", "pan, unsure"];

// Layout, in px.
const W = 208, H = 117, XS = [22, 246, 470];
const PIC_Y = 72, STRIP_Y = PIC_Y + H, STRIP_H = 150;
const TAN = 36 / (2 * 50); // half the picture's width at one metre: a 50 mm lens
const EYE = 1.2; // the camera's height

const r = (v: number) => Math.round(v * 10) / 10;
const path = (pts: readonly P2[], close = true) => `M ${pts.map(([x, y]) => `${r(x)} ${r(y)}`).join(" L ")}${close ? " Z" : ""}`;
const sans = (size: number, fill = "var(--pt-ink)", weight = 400) => ({ fontSize: size, fill, fontWeight: weight });

/** Where a point lands in the picture, 0 to W across and 0 to H down, `q` of the way through a clip. */
function project(clip: Clip, q: number, x: number, height: number, depth: number): P2 {
  // On the painting every point is on the wall, where it was seen from the middle of the clip.
  const s = clip.painted ? WALL / depth : 1;
  const X = x * s, Y = (height - EYE) * s, Z = depth * s;
  const eye = clip.travel * (q - 0.5), a = (clip.turn * (q - 0.5) * Math.PI) / 180;
  const dx = X - eye, ahead = dx * Math.sin(a) + Z * Math.cos(a), across = dx * Math.cos(a) - Z * Math.sin(a);
  return [(W / 2) * (1 + across / (ahead * TAN)), H / 2 - (W / 2) * (Y / (ahead * TAN))];
}

const ring = (cx: number, cz: number, rx: number, rz: number): [number, number][] => Array.from({ length: 20 }, (_, i) => [cx + rx * Math.cos((Math.PI * i) / 10), cz + rz * Math.sin((Math.PI * i) / 10)]);
const HOUSE: [number, number][] = [[-1.5, 0], [-1.5, 2.6], [-1.8, 2.6], [0, 4.3], [1.8, 2.6], [1.5, 2.6], [1.5, 0]];
const BODY: [number, number][] = [[-0.24, 0], [-0.25, 1.28], [-0.16, 1.42], [0.16, 1.42], [0.25, 1.28], [0.24, 0]];
const POSTS = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i) => i * 0.9);
const post = (x: number): [number, number][] => [[x - 0.07, 0], [x - 0.07, 0.98], [x, 1.06], [x + 0.07, 0.98], [x + 0.07, 0]];

/** What moves, drawn as the camera does it: a slide, or a turn of the head. */
function Gesture({ x, y, turns, colour }: { x: number; y: number; turns: boolean; colour: string }) {
  return (
    <g>
      <rect x={x - 8} y={y - 3} width={16} height={13} rx={3} style={{ fill: colour }} />
      <path d={path([[x - 3.5, y - 3], [x - 6, y - 9], [x + 6, y - 9], [x + 3.5, y - 3]])} style={{ fill: colour }} />
      {turns ? <path d={`M ${x - 12} ${y - 14} Q ${x + 3} ${y - 21} ${x + 17} ${y - 8}`} style={{ fill: "none", stroke: colour, strokeWidth: 2 }} />
        : <line x1={x + 13} x2={x + 31} y1={y + 3} y2={y + 3} style={{ stroke: colour, strokeWidth: 2 }} />}
      <path d={turns ? arrow([x + 19, y - 4], 58, 8) : arrow([x + 36, y + 3], 0, 8)} style={{ fill: colour }} />
    </g>
  );
}

function Column({ clip, i }: { clip: Clip; i: number }) {
  const f = useFigure();
  const { index, p } = f.frame;
  const at = indexOf(f.tl, clip.at), now = f.on(clip.at);
  const q = index < at ? 0 : index > at ? 1 : ease.inOut(span(p, 0.04, 0.5)) * 0.35 + span(p, 0.04, 0.5) * 0.65;
  const named = index < at ? 0 : index > at ? 1 : ease.out(span(p, 0.42, 0.5));
  const told = index >= at;
  const X = XS[i];
  const near = now > 0 ? mix("var(--pt-accent)", toneFill("strong"), now) : toneFill("strong");
  const draw = (pts: [number, number][], x: number, depth: number, fill: string, key?: number) => (
    <path key={key} d={path(pts.map(([dx, z]) => project(clip, q, x + dx, z, depth)))} style={{ fill }} />
  );
  // The strip: this frame at its top, every earlier one below it, at one speed.
  const steps = Math.max(1, Math.round(40 * q));
  const trail = (x: number, depth: number): P2[] => Array.from({ length: steps + 1 }, (_, k) => {
    const then = q * (1 - k / steps);
    return [project(clip, then, x, EYE, depth)[0], H + (q - then) * STRIP_H];
  });
  const wall = clip.painted ? [[-0.86, 0.86], [0.86, 0.86], [0.86, -0.9], [-0.86, -0.9]].map(([u, v]) => project(clip, q, u * TAN * WALL, EYE + v * TAN * WALL * (H / W), WALL)) : null;
  const horizon = H / 2;
  return (
    <g opacity={told ? 1 : 0.55}>
      <Gesture x={X + 12} y={30} turns={clip.turn > 0} colour={now > 0 ? mix("var(--pt-accent)", "var(--pt-ink)", now) : "var(--pt-ink)"} />
      <text className="pt-label-sub" x={X + 54} y={29} style={sans(18, "var(--pt-ink)", 600)}>{HEAD[i]}</text>
      <text className="pt-label-sub" x={X + 54} y={49} style={sans(14.5, "var(--pt-ink-2)")}>{SUB[i]}</text>

      <g transform={`translate(${X} ${PIC_Y})`}>
        <clipPath id={`parallax-pic-${i}`}><rect width={W} height={H} /></clipPath>
        <clipPath id={`parallax-strip-${i}`}><rect y={H} width={W} height={STRIP_H} /></clipPath>
        <g clipPath={`url(#parallax-pic-${i})`}>
          <g>
            <rect width={W} height={H} style={{ fill: "var(--pt-top)" }} />
            <rect y={horizon} width={W} height={H - horizon} style={{ fill: "var(--pt-right)" }} />
            {draw(HOUSE, FAR.x, FAR.depth, toneFill("quiet"))}
            {draw(BODY, MIDDLE.x, MIDDLE.depth, toneFill("mid"))}
            {draw(ring(0, 1.61, 0.14, 0.16), MIDDLE.x, MIDDLE.depth, toneFill("mid"))}
            {[0.3, 0.72].map((z) => <path key={z} d={path([[-4, z], [-4, z + 0.09], [4, z + 0.09], [4, z]].map(([x, h]) => project(clip, q, x, h, NEAR.depth)))} style={{ fill: toneFill("strong") }} />)}
            {POSTS.map((x, k) => draw(post(x), NEAR.x, NEAR.depth, x === 0 ? near : toneFill("strong"), k))}
          </g>
          {/* The bare wall round the painting, laid over what runs past its edge */}
          {wall ? <path d={`M -999 -999 H 999 V 999 H -999 Z ${path(wall)}`} fillRule="evenodd" style={{ fill: "var(--pt-left)" }} /> : null}
          {wall ? <path className="pt-edge" d={path(wall)} style={{ strokeWidth: 2 }} /> : null}
        </g>
        <rect y={H} width={W} height={STRIP_H} style={{ fill: "var(--pt-top)" }} />
        <g clipPath={`url(#parallax-strip-${i})`} style={{ fill: "none", strokeLinecap: "butt" }}>
          <path d={path(trail(FAR.x, FAR.depth), false)} style={{ stroke: toneFill("quiet"), strokeWidth: 8 }} />
          <path d={path(trail(MIDDLE.x, MIDDLE.depth), false)} style={{ stroke: toneFill("mid"), strokeWidth: 6 }} />
          <path d={path(trail(NEAR.x, NEAR.depth), false)} style={{ stroke: near, strokeWidth: 5 }} />
        </g>
        {i === 0 ? <text className="pt-label-sub" x={W - 9} y={H + 20} textAnchor="end" style={sans(14, "var(--pt-ink-2)")}>now</text> : null}
        {i === 0 ? <text className="pt-label-sub" x={9} y={H + STRIP_H - 10} style={sans(14, "var(--pt-ink-2)")}>earlier</text> : null}
        <line x1={0} x2={W} y1={H} y2={H} style={{ stroke: "var(--pt-line)", strokeWidth: 1.5 }} />
        <rect className="pt-edge" width={W} height={H + STRIP_H} rx={2} style={{ strokeWidth: 1.5, stroke: now > 0.5 ? "var(--pt-line)" : "var(--pt-ink-3)" }} />
      </g>

      {named > 0 ? (
        <text className="pt-label-sub" x={X + W / 2} y={STRIP_Y + STRIP_H + 36} textAnchor="middle" opacity={r(named)}
          style={sans(22, now > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)", 600)}>{NAME[i]}</text>
      ) : null}
    </g>
  );
}

function Scene() {
  const f = useFigure();
  return (
    <g opacity={f.present}>
      {CLIPS.map((clip, i) => <Column key={clip.at} clip={clip} i={i} />)}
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
