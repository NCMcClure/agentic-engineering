"use client";
// one-port-three-sessions: the port is a socket on the wall with one hole, and
// each session is a terminal on a cable. The plug in the hole has the port; the
// others hang on the hooks under it, first to ask on top. When a command ends,
// finished or crashed, its plug comes out and the rest move up one.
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

const VIEW = { x: 0, y: 0, width: 600, height: 372 };

const WALL = { x: 16, y: 16, width: 196, height: 340 };
const SLOT_X = 168; // where a plug's nose is, in the socket or on a hook
const SLOTS = [92, 206, 300]; // the socket, then the hooks in the order they asked
const TERM_X = 404, TERM_W = 180, TERM_H = 86;
const TERMS = [66, 186, 306];
const NAMES = ["Session A", "Session B", "Session C"];
const HOME = TERM_X - 62; // a plug that has let go hangs by its own terminal

/** A plug with its nose at x: two prongs and a body, cable behind. */
function Plug({ x, y, hot, gone }: { x: number; y: number; hot: number; gone: number }) {
  const face = mix(ACC, mix("var(--pt-ink-3)", INK2, gone), hot);
  return (
    <g transform={`translate(${r2(x)} ${r2(y)})`}>
      <path d="M 0 -8 L 14 -8 M 0 8 L 14 8" style={{ stroke: face, strokeWidth: 5, fill: "none" }} />
      <path d="M 12 -18 L 34 -18 Q 46 -18 46 -6 L 46 6 Q 46 18 34 18 L 12 18 Z" style={{ fill: face }} />
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const at = (id: string) => (index > indexOf(f.tl, id) ? 1 : index === indexOf(f.tl, id) ? p : 0);
  const finish = at("finish"), crash = at("crash");
  const go = (v: number, a: number, b: number) => ease.inOut(span(v, a, b));

  // What each command does: it ends, and only then does its plug let go and the next one move up.
  const ended = [span(finish, 0.04, 0.08), span(crash, 0.04, 0.08), 0];
  const out = [go(finish, 0.1, 0.24), go(crash, 0.1, 0.24), 0];
  const up1 = go(finish, 0.24, 0.42), up2 = go(crash, 0.24, 0.42);
  const place = [0, 1 - up1, 2 - up1 - up2];
  const slotY = (v: number) => (v <= 1 ? lerp(SLOTS[0], SLOTS[1], v) : lerp(SLOTS[1], SLOTS[2], v - 1));
  // A plug on its way into the socket comes at it from the front.
  const back = (v: number) => (v > 0 && v < 1 ? Math.sin(v * Math.PI) * 34 : 0);

  return (
    <g opacity={f.present}>
      {/* The wall: one socket, and the hooks under it. */}
      <rect x={WALL.x} y={WALL.y} width={WALL.width} height={WALL.height} rx={10} style={{ fill: "var(--pt-left)", stroke: "var(--pt-line-2)", strokeWidth: 1 }} />
      <rect className="pt-panel" x={34} y={48} width={140} height={88} rx={10} style={{ stroke: INK }} />
      <T x={50} y={88} anchor="start" size={16} halo="none" strong>Port 3000</T>
      <T x={50} y={108} anchor="start" halo="none" fill={INK2}>one at a time</T>
      <path d={`M 152 ${SLOTS[0] - 8} L 168 ${SLOTS[0] - 8} M 152 ${SLOTS[0] + 8} L 168 ${SLOTS[0] + 8}`} style={{ stroke: INK, strokeWidth: 7 }} />
      {["next", "then"].map((word, i) => (
        <g key={word}>
          <T x={50} y={SLOTS[i + 1] + 5} anchor="start" size={15} halo="none" fill={INK2}>{word}</T>
          <path className="pt-edge" d={`M 92 ${SLOTS[i + 1]} L 160 ${SLOTS[i + 1]} M 160 ${SLOTS[i + 1] - 20} L 160 ${SLOTS[i + 1] + 20}`} style={{ stroke: "var(--pt-ink-3)" }} />
        </g>
      ))}

      {/* The sessions, in the order they asked, each on its own cable. */}
      {NAMES.map((name, i) => {
        const v = place[i], ty = TERMS[i];
        const x = lerp(SLOT_X + back(v), HOME, out[i]), py = lerp(slotY(v), ty, out[i]);
        const holds = v < 0.02 && out[i] < 0.5 && ended[i] < 0.5;
        const hot = v < 0.02 ? 1 - out[i] : v < 1 ? 1 - v : 0;
        const crashed = i === 1 && ended[1] > 0.5;
        const line = mix(ACC, "var(--pt-ink-3)", hot);
        const tail = x + 46, mid = (tail + TERM_X) / 2;
        const says = crashed ? "crashed" : ended[i] > 0.5 ? "finished" : holds ? "running" : "waiting";
        const top = ty - TERM_H / 2, l = TERM_X, r = TERM_X + TERM_W, b = top + TERM_H;
        return (
          <g key={name}>
            <path d={`M ${r2(tail)} ${r2(py)} C ${r2(mid)} ${r2(py)} ${r2(mid)} ${ty} ${TERM_X} ${ty}`} style={{ stroke: line, strokeWidth: 3, fill: "none" }} />
            <Plug x={x} y={py} hot={hot} gone={out[i]} />
            {crashed ? (
              <g>
                {/* A window broken in two: the command did not end, it stopped. */}
                <path className="pt-edge" d={`M ${l} ${top} L ${l + 112} ${top} L ${l + 100} ${top + 30} L ${l + 122} ${top + 48} L ${l + 106} ${b} L ${l} ${b} Z`} style={{ fill: TOP }} />
                <path className="pt-edge" d={`M ${l + 122} ${top + 5} L ${r} ${top + 5} L ${r} ${b + 5} L ${l + 116} ${b + 5} L ${l + 132} ${top + 53} L ${l + 110} ${top + 35} Z`} style={{ fill: TOP }} />
              </g>
            ) : (
              <rect className="pt-panel" x={l} y={top} width={TERM_W} height={TERM_H} rx={8} style={{ stroke: holds ? INK : "var(--pt-line-2)" }} />
            )}
            <T x={l + 16} y={top + 36} anchor="start" size={15} halo="none" strong fill={ended[i] > 0.5 && !crashed ? INK2 : INK}>{name}</T>
            <T x={l + 16} y={top + 58} anchor="start" halo="none" fill={holds ? INK : INK2} strong={crashed}>{says}</T>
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
