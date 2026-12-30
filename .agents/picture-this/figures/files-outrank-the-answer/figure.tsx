"use client";
// files-outrank-the-answer: three repos side by side, each with the block its
// committed files make. Your answer is one bar under all three: it lifts what
// the plugin says, and when it drops the blocks hold up whatever stands on them.
import type { ReactNode } from "react";
import type { Model } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, span } from "../kit/timeline";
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

const VIEW = { x: 14, y: 38, width: 574, height: 322 };

const GROUND = 296, STEP = 92;
const y = (level: number) => GROUND - level * STEP;
const W = 116, PLATE = 38;
const LEFT = 122, RIGHT = 512;
// What each repo has committed holds it at this level, whatever the answer is.
const REPOS = [
  { id: "team", x: 184, floor: 2, name: ["Repo with", "team conventions"] },
  { id: "area", x: 317, floor: 1, name: ["Repo with", "area settings"] },
  { id: "bare", x: 450, floor: 0, name: ["Repo with", "neither"] },
];
const SAYS = ["Silent", "Plugin only", "Everything"];

function Scene() {
  const f = useFigure();
  const level = f.level("level");
  const { index, p } = f.frame;
  const answered = index > indexOf(f.tl, "team") ? 1 : index === indexOf(f.tl, "team") ? ease.out(span(p, 0, 0.14)) : 0;
  const answer = index >= indexOf(f.tl, "off") ? "off" : index === indexOf(f.tl, "on") ? "on" : "team";

  return (
    <g opacity={f.present}>
      {/* How much the plugin says, bottom to top. */}
      {SAYS.map((says, i) => (
        <g key={says}>
          <path className="pt-rule" d={`M ${LEFT} ${y(i)} L ${RIGHT} ${y(i)}`} style={i === 0 ? { stroke: INK2 } : { stroke: "var(--pt-line-2)", strokeDasharray: "2 5" }} />
        </g>
      ))}

      <path className="pt-edge" d={`M ${LEFT - 16} ${GROUND} L ${LEFT - 16} ${y(2) - PLATE + 6} m -5 8 l 5 -8 l 5 8`} style={{ stroke: INK2 }} />
      {["how", "much the", "plugin", "says"].map((word, i) => <T key={word} x={LEFT - 28} y={y(1) - 22 + i * 19} anchor="end" fill={INK2}>{word}</T>)}

      {/* The blocks: committed files, standing on the ground. */}
      {REPOS.map((r) => (
        <g key={r.id}>
          {r.floor > 0 ? <rect className="pt-edge" x={r.x - W / 2} y={y(r.floor)} width={W} height={GROUND - y(r.floor)} style={{ fill: "var(--pt-right)", stroke: mix(ACC, "var(--pt-line)", f.on("committed")), strokeWidth: f.on("committed") > 0.5 ? 2 : 1 }} /> : null}
          {r.floor > 1 ? <path className="pt-edge" d={`M ${r.x - W / 2} ${y(1)} L ${r.x + W / 2} ${y(1)}`} style={{ stroke: "var(--pt-line-2)" }} /> : null}
          <T x={r.x} y={GROUND + 26} strong>{r.name[0]}</T>
          <T x={r.x} y={GROUND + 44} strong>{r.name[1]}</T>
        </g>
      ))}

      {/* Your answer: one bar under every plate, in front of the blocks it cannot move. */}
      <g opacity={r2(answered)}>
        <path d={`M ${LEFT} ${r2(y(level))} L ${RIGHT} ${r2(y(level))}`} style={{ stroke: ACC, strokeWidth: 4, strokeLinecap: "round" }} />
        <rect x={RIGHT} y={r2(y(level) - 15)} width={58} height={30} rx={15} style={{ fill: ACC_INK }} />
        <T x={RIGHT + 29} y={y(level) + 5} fill={BG} halo="none" strong>{answer}</T>
        <T x={RIGHT + 29} y={y(level) - 24} fill={INK2}>you say</T>
      </g>

      {/* The blocks' words go over the bar, so it never cuts through them. */}
      {REPOS.filter((r) => r.floor > 0).map((r) => (
        <g key={r.id}>
          <T x={r.x} y={GROUND - 42} halo="var(--pt-right)">committed</T>
          <T x={r.x} y={GROUND - 24} halo="var(--pt-right)">files</T>
        </g>
      ))}

      {/* What the plugin says there: it stands on the higher of the two. */}
      {REPOS.map((r) => {
        const at = Math.max(level, r.floor);
        const loud = Math.min(1, at);
        const bottom = y(at) - (level >= r.floor ? 2 * answered : 0);
        const says = SAYS[Math.round(at)];
        return (
          <g key={r.id}>
            <rect x={r.x - W / 2} y={r2(bottom - PLATE)} width={W} height={PLATE} rx={7}
              style={{ fill: mix(INK, BG, loud * 0.86), stroke: loud > 0.5 ? "none" : INK2, strokeWidth: 1, strokeDasharray: loud > 0.5 ? undefined : "4 4" }} />
            <T x={r.x} y={bottom - PLATE / 2 + 5} fill={loud > 0.5 ? BG : INK} halo="none" strong>{says}</T>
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
