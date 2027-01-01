"use client";
// rungs-of-the-ladder: the build ladder as a ladder. A request stands on a
// rung; a rung that cannot do the job snaps under it, and the first that holds
// is where the climb ends and the answer comes out. The four guards are ropes
// that run past every rung, so whichever one a request stops at, they are there.
import type { Model } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 700, height: 424 };

const RUNGS = rows(model, "rungs").map((r) => ({ n: Number(r.n), label: String(r.label) }));
const GUARDS = rows(model, "guards").map((g) => String(g.label));
const ASKS = rows(model, "asks").map((a) => ({ id: String(a.id), label: String(a.label), rung: Number(a.rung), answer: String(a.answer) }));
const WHY = rows(model, "why").map((w) => ({ ask: String(w.ask), rung: Number(w.rung), text: String(w.text) }));

// Layout, in px.
const RAIL = { left: 184, right: 312, top: 18, foot: 404 };
const STEP = 51;
const rungY = (n: number) => 362 - (n - 1) * STEP;
const CARD = { width: 112, height: 30 };
const ANSWER = { x: 326, width: 164, height: 32 };
const ROPES = GUARDS.map((_, i) => 508 + i * 15);
const GUARD_Y = GUARDS.map((_, i) => 62 + i * 25);
const GUARD_X = 578;

const r = (v: number) => Math.round(v * 100) / 100;
const word = (size: number, fill = "var(--pt-ink)") => ({ fontSize: size, fill, letterSpacing: 0, textTransform: "none" as const });

/** One rung: whole, or snapped in the middle with each half hanging from its rail. */
function Rung({ n, snapped, accent }: { n: number; snapped: number; accent: number }) {
  const y = rungY(n), mid = (RAIL.left + RAIL.right) / 2, turn = r(24 * snapped);
  const stroke = accent > 0 ? mix("var(--pt-accent)", "var(--pt-line)", accent) : mix("var(--pt-ink-3)", "var(--pt-line)", snapped);
  const style = { stroke, strokeWidth: 5, strokeLinecap: "butt" as const };
  if (snapped <= 0) return <line x1={RAIL.left} x2={RAIL.right} y1={y} y2={y} style={style} />;
  return (
    <g>
      <line x1={RAIL.left} x2={mid - 5} y1={y} y2={y} style={style} transform={`rotate(${turn} ${RAIL.left} ${y})`} />
      <line x1={mid + 5} x2={RAIL.right} y1={y} y2={y} style={style} transform={`rotate(${-turn} ${RAIL.right} ${y})`} />
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const at = (id: string) => indexOf(f.tl, id);
  const beat = f.frame.beat.id;
  const ask = beat === "reuse" ? ASKS[1] : beat === "skip" || beat === "rest" ? ASKS[2] : ASKS[0];

  // Where the card stands (0 is the ground), which rungs have snapped, and how far the answer is out.
  let level = 0, out = 0;
  const snapped = RUNGS.map(() => 0);
  const hop = (from: number, a: number, b: number) => { level = lerp(level, from + 1, ease.inOut(span(p, a, b))); };
  if (beat === "climb") {
    hop(0, 0.03, 0.1); hop(1, 0.18, 0.25); hop(2, 0.33, 0.4);
    snapped[0] = ease.out(span(p, 0.11, 0.17)); snapped[1] = ease.out(span(p, 0.26, 0.32)); snapped[2] = ease.out(span(p, 0.41, 0.47));
  } else if (beat === "hold" || beat === "guards") {
    snapped[0] = snapped[1] = snapped[2] = 1; level = 3;
    const q = beat === "hold" ? p : 1;
    level = lerp(3, 4, ease.inOut(span(q, 0.04, 0.16))); out = ease.out(span(q, 0.22, 0.38));
  } else if (beat === "reuse") {
    hop(0, 0.08, 0.16); snapped[0] = ease.out(span(p, 0.17, 0.23)); hop(1, 0.26, 0.34); out = ease.out(span(p, 0.36, 0.46));
  } else { const q = beat === "rest" ? 1 : p; level = ease.inOut(span(q, 0.1, 0.2)); out = ease.out(span(q, 0.26, 0.38)); }

  const cardY = level < 1 ? lerp(RAIL.foot, rungY(1), level) : rungY(level);
  const guardsNow = f.on("guards"), resting = f.frame.beat.rest ? 1 : 0;
  const holds = out > 0 ? ask.rung : 0;
  const hot = (1 - guardsNow) * (1 - resting);
  const cardHot = hot * (1 - out);
  const nothing = ask.rung === 1;
  const y = rungY(ask.rung) - 15;
  // A new request climbs a mended ladder: it fades in at the foot as its beat starts.
  const arriving = index > at("guards") && !resting ? ease.out(span(p, 0, 0.06)) : 1;

  return (
    <g opacity={f.present}>
      {/* The ropes, behind everything they pass */}
      {GUARDS.map((g, i) => {
        const stroke = guardsNow > 0 ? mix("var(--pt-accent)", "var(--pt-ink-2)", guardsNow) : "var(--pt-ink-2)";
        return (
          <g key={g}>
            <path d={`M ${GUARD_X - 6} ${GUARD_Y[i]} H ${ROPES[i] + 6} Q ${ROPES[i]} ${GUARD_Y[i]} ${ROPES[i]} ${GUARD_Y[i] + 6} V ${RAIL.foot}`} fill="none" style={{ stroke, strokeWidth: 2 }} />
            <text className="pt-label-sub" x={GUARD_X} y={GUARD_Y[i] + 5} style={word(16)}>{g}</text>
          </g>
        );
      })}
      <text className="pt-label" x={GUARD_X} y={34} style={{ fontSize: 13, fill: guardsNow > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink-2)" }}>Never cut</text>

      {/* The ground and the ladder */}
      <line className="pt-edge" x1={20} x2={680} y1={RAIL.foot} y2={RAIL.foot} style={{ stroke: "var(--pt-line-2)" }} />
      {RUNGS.map(({ n, label }, i) => {
        const tried = n <= Math.ceil(level - 0.01), on = n === holds;
        return (
          <g key={n}>
            <text className="pt-label-sub" x={168} y={rungY(n) + 5} textAnchor="end" style={{ ...word(16, tried || resting ? "var(--pt-ink)" : "var(--pt-ink-2)"), fontWeight: on ? 600 : 400 }}>{label}</text>
            <Rung n={n} snapped={snapped[i]} accent={on ? hot * out : 0} />
          </g>
        );
      })}
      {[RAIL.left, RAIL.right].map((x) => <line key={x} x1={x} x2={x} y1={RAIL.top} y2={RAIL.foot} style={{ stroke: "var(--pt-line)", strokeWidth: 5, strokeLinecap: "round" }} />)}

      {/* Why each snapped rung gave way */}
      {WHY.filter((w) => w.ask === ask.id && snapped[w.rung - 1] > 0).map((w) => (
        <text key={w.rung} className="pt-label-sub" x={ANSWER.x + 2} y={rungY(w.rung) + 5} opacity={r(snapped[w.rung - 1])} style={word(15, "var(--pt-ink-2)")}>{w.text}</text>
      ))}

      {/* The answer, at the rung that held, hooked to all four ropes */}
      {out > 0 ? (
        <g opacity={r(out)} transform={`translate(${r(-26 * (1 - out))} 0)`}>
          {!nothing ? (
            <g>
              <line x1={ANSWER.x + ANSWER.width} x2={ROPES[3]} y1={y} y2={y} style={{ stroke: "var(--pt-line)", strokeWidth: 2 }} />
              {ROPES.map((x) => <circle key={x} cx={x} cy={y} r={5} style={{ fill: guardsNow > 0 ? mix("var(--pt-accent)", "var(--pt-ink)", guardsNow) : "var(--pt-ink)", stroke: "var(--pt-bg)", strokeWidth: 1.5 }} />)}
            </g>
          ) : null}
          <rect x={ANSWER.x} y={y - ANSWER.height / 2} width={ANSWER.width} height={ANSWER.height} rx={5}
            style={{ fill: nothing ? "var(--pt-bg)" : "var(--pt-top)", stroke: hot > 0 ? mix("var(--pt-accent)", "var(--pt-line)", hot) : "var(--pt-line)", strokeWidth: 1.5, strokeDasharray: nothing ? "5 4" : undefined }} />
          <text className={nothing ? "pt-label-sub" : "pt-num"} x={ANSWER.x + ANSWER.width / 2} y={y + 5} textAnchor="middle" style={word(nothing ? 15 : 13)}>{ask.answer}</text>
        </g>
      ) : null}

      {/* The request */}
      <g opacity={r(arriving)}>
        <rect x={(RAIL.left + RAIL.right - CARD.width) / 2} y={r(cardY - CARD.height - 3)} width={CARD.width} height={CARD.height} rx={5}
          style={{ fill: cardHot > 0 ? mix("var(--pt-accent-ink)", "var(--pt-ink)", cardHot) : "var(--pt-ink)" }} />
        <text className="pt-label-sub" x={(RAIL.left + RAIL.right) / 2} y={r(cardY - 13)} textAnchor="middle" style={{ ...word(15, "var(--pt-bg)"), fontWeight: 600 }}>{ask.label}</text>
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
