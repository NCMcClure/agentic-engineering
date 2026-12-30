"use client";
// data-crosses-before-removal: the same move done in two orders, one over the
// other, read left to right. A band is a copy of the plugin, dashed while it is
// not running, and the bar inside it is your data. Above, the data crosses to
// the new copy before the old band is cut; below, the cut comes first.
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

const VIEW = { x: 0, y: 0, width: 640, height: 432 };

const X0 = 96, STEPS = [168, 292, 416, 540], END = 624;
const H = 36, PAD = 6;
const GAP = 58; // from the old band's top to the new one's

/** A copy of the plugin, from x1 to x2: solid while it runs, dashed while it does not. */
function Band({ x1, x2, y, runs, cut = false, hot = 0 }: { x1: number; x2: number; y: number; runs: boolean; cut?: boolean; hot?: number }) {
  if (x2 - x1 < 1) return null;
  const line = { stroke: mix(ACC, INK2, hot), strokeWidth: hot > 0.5 ? 2 : 1, strokeDasharray: "4 4" };
  return (
    <g>
      <rect x={r2(x1)} y={y} width={r2(x2 - x1)} height={H} style={{ fill: runs ? TOP : "var(--pt-left)", stroke: "none" }} />
      <path className="pt-edge" d={`M ${r2(x1)} ${y} L ${r2(x2)} ${y} M ${r2(x1)} ${y + H} L ${r2(x2)} ${y + H}`} style={runs ? {} : line} />
      {cut ? null : <path className="pt-edge" d={`M ${r2(x1)} ${y} L ${r2(x1)} ${y + H}`} style={runs ? {} : line} />}
    </g>
  );
}

/** The old catalog removed: a heavy cut through the old band, and nothing after it. */
function Cut({ x, y, p, hot }: { x: number; y: number; p: number; hot: number }) {
  if (p <= 0) return null;
  const top = y - 9, bottom = lerp(top, y + H + 9, p);
  return <path d={`M ${x} ${top} L ${x} ${r2(bottom)}`} style={{ stroke: mix(ACC, INK, hot), strokeWidth: 4, strokeLinecap: "round" }} />;
}

/** One order of doing it: its title, its steps over the bands, and the two bands themselves. */
function Order({ top, title, names, now, removeAt, done }: {
  top: number; title: string; names: string[]; now: number; removeAt: number; done: (step: number) => number;
}) {
  const f = useFigure();
  const old = top + 58, fresh = old + GAP;
  const cross = removeAt > 2; // the session finds the old copy still there
  const cutX = STEPS[removeAt], off = cross ? STEPS[1] : cutX;
  const oldEnd = Math.min(now, cutX);
  const data = "var(--pt-ink-2)";
  const cutNow = done(removeAt), session = done(2);
  const hotCut = f.on(removeAt === 3 ? "remove" : "off");
  const hotCross = f.on("session");
  return (
    <g>
      <T x={14} y={top + 8} anchor="start" size={16} strong>{title}</T>
      {names.map((name, i) => (name ? (
        <g key={name}>
          <path className="pt-rule" d={`M ${STEPS[i]} ${top + 38} L ${STEPS[i]} ${fresh + H + 6}`} style={{ stroke: "var(--pt-line-2)" }} />
          <T x={STEPS[i]} y={top + 32} fill={done(i) > 0.5 ? INK : INK2} strong={f.frame.index === i}>{name}</T>
        </g>
      ) : null))}
      <T x={14} y={old + 23} anchor="start">Old copy</T>
      <T x={14} y={fresh + 23} anchor="start">New copy</T>

      <Band x1={X0} x2={Math.min(oldEnd, off)} y={old} runs />
      <Band x1={off} x2={oldEnd} y={old} runs={false} cut />
      <Band x1={STEPS[0]} x2={Math.min(now, STEPS[2])} y={fresh} runs={false} hot={f.on("install")} />
      <T x={STEPS[0] + 14} y={fresh + 23} anchor="start" fill={INK2} halo="none" opacity={now > STEPS[0] + 76 ? 1 : 0}>waiting</T>
      <Band x1={STEPS[2]} x2={now} y={fresh} runs />

      {/* Your data, inside whichever copy holds it. */}
      <rect x={X0 + PAD} y={old + PAD} width={r2(Math.max(0, oldEnd - X0 - PAD))} height={H - PAD * 2} style={{ fill: data }} />
      <T x={X0 + PAD + 10} y={old + 23} anchor="start" fill={BG} halo="none" strong opacity={oldEnd > X0 + 90 ? 1 : 0}>your data</T>
      {cross && session > 0 ? (
        <g>
          <rect x={STEPS[2] - 12} y={old + PAD} width={24} height={r2((GAP + H - PAD * 2) * session)} style={{ fill: mix(ACC_INK, data, hotCross) }} />
          <rect x={STEPS[2] - 12} y={fresh + PAD} width={r2(Math.max(0, now - STEPS[2] + 12) * (session >= 1 ? 1 : 0))} height={H - PAD * 2} style={{ fill: mix(ACC_INK, data, hotCross) }} />
          <T x={STEPS[2] + 22} y={old + H + 16} anchor="start" size={13} opacity={session}>copied</T>
          <T x={STEPS[2] + 22} y={fresh + 23} anchor="start" fill={BG} halo="none" strong opacity={now > STEPS[2] + 100 ? 1 : 0}>your data</T>
        </g>
      ) : null}
      {!cross && session > 0 ? <T x={STEPS[2] + 16} y={fresh + 23} anchor="start" halo="none" opacity={now > STEPS[2] + 70 ? 1 : 0}>empty</T> : null}
      <Cut x={cutX} y={old} p={cutNow} hot={hotCut} />
      <T x={cutX + 14} y={old + 23} anchor="start" fill={INK2} opacity={cutNow}>{cross ? "removed" : "data deleted"}</T>
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  // Each beat runs the clock on from one step to the next, and does what that step does as it gets there.
  const at = (id: string) => (index > indexOf(f.tl, id) ? 1 : index === indexOf(f.tl, id) ? p : 0);
  const ids = ["install", "off", "session", "remove"];
  const done = (step: number) => ease.out(span(at(ids[step]), 0.04, 0.24));
  const stops = [...STEPS, END];
  const now = ids.reduce((x, id, i) => (at(id) > 0 ? lerp(stops[i], stops[i + 1] - (i === 3 ? 0 : 6), ease.inOut(span(at(id), 0.08, 0.46))) : x), STEPS[0]);
  return (
    <g opacity={f.present}>
      <Order top={18} title="Remove the old one last" names={["Install new", "Turn old off", "Open a session", "Remove old"]} now={now} removeAt={3} done={done} />
      <path className="pt-rule" d={`M 14 214 L ${END} 214`} />
      <Order top={240} title="Remove it too soon" names={["Install new", "Remove old", "Open a session", ""]} now={now} removeAt={1} done={done} />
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
