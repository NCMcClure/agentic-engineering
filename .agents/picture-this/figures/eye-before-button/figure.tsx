"use client";
// walk-across-the-screen: the page itself, with the looks the saliency model
// predicts numbered on it in the order it takes them. The page was measured
// with `measureAttention()` as drawn here: the order is its own.
// Each disc stands against the thing its look lands on, clear of the words.
import type { Model } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import type { Box, P2 } from "../kit/flat/geometry";
import { Panel } from "../kit/flat/panel";
import { ease, indexOf, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 660, height: 450 };
const AT: P2 = [10, 10];
// ── The screen: an invented restaurant's page, in the coordinates it was measured in (640 x 400) ──
const SCREEN = { width: 640, height: 400 };
const BAND = 136;
const LEFT = 44;
const BUTTON: Box = { x: LEFT, y: 244, width: 166, height: 46 };
/** The banner's four loud things. */
const CHIPS = [
  { id: "offer", x: 16, y: 10, width: 138, height: 56, lines: ["20% OFF"], size: 28 },
  { id: "new", x: 214, y: 66, width: 84, height: 50, lines: ["NEW"], size: 28 },
  { id: "countdown", x: 358, y: 10, width: 88, height: 60, lines: ["2 MIN", "LEFT"], size: 22 },
  { id: "code", x: 506, y: 66, width: 118, height: 52, lines: ["GET CODE"], size: 20 },
];
const sans = "var(--pt-font-sans, inherit)";
const r = (v: number) => Math.round(v * 100) / 100;

/** Words on the page itself: no halo, since they are part of the picture that was measured. */
function Say({ x, y, size, weight = 400, fill = "var(--pt-ink-3)", anchor, children }: { x: number; y: number; size: number; weight?: number; fill?: string; anchor?: "middle"; children: string }) {
  return <text x={x} y={y} textAnchor={anchor} style={{ fontFamily: sans, fontSize: size, fontWeight: weight, fill }}>{children}</text>;
}
type Look = { n: number; x: number; y: number; on: string };
const looks = (screen: string): Look[] => rows(model, "looks").filter((l) => l.screen === screen).map((l) => ({ n: Number(l.n), x: Number(l.x), y: Number(l.y), on: String(l.on) }));
const LOUD = looks("loud"), QUIET = looks("quiet");
/** Where each look's disc stands: against the thing the look lands on, clear of its words. */
const BESIDE: Record<number, P2> = { 1: [489, 110], 2: [343, 66], 3: [202, 74], 4: [24, 90], 5: [22, 267], 6: [350, 176], 7: [392, 292], 8: [126, 354] };
const beside = (l: Look): Look => ({ ...l, x: BESIDE[l.n][0], y: BESIDE[l.n][1] });
/** The control point of each jump, by the look it leaves: round the words, and never over another jump. */
const VIA: P2[] = [[424, 130], [275, 14], [112, 144], [8, 178]];

/** The jump from one look to the next: a quadratic arc, as far along as `p`. */
function Jump({ from, to, via, p, now }: { from: Look; to: Look; via: P2; p: number; now: number }) {
  if (p <= 0) return null;
  const [mx, my] = via;
  const pts = Array.from({ length: 25 }, (_, i) => (i / 24) * p).map((t) => `${r((1 - t) ** 2 * from.x + 2 * t * (1 - t) * mx + t * t * to.x)},${r((1 - t) ** 2 * from.y + 2 * t * (1 - t) * my + t * t * to.y)}`);
  const at = pts.join(" ");
  return (
    <g fill="none" strokeLinecap="round">
      <polyline points={at} style={{ stroke: "var(--pt-top)", strokeWidth: 6, opacity: 0.85 }} />
      <polyline points={at} style={{ stroke: "var(--pt-accent)", strokeWidth: 1.5 + now }} />
    </g>
  );
}

function Disc({ look, here, now, ahead = false }: { look: Look; here: number; now: number; ahead?: boolean }) {
  if (here <= 0) return null;
  return (
    <g transform={`translate(${look.x} ${look.y}) scale(${r((ahead ? 0.9 : 1 + 0.12 * now) * (0.6 + 0.4 * here))})`} opacity={r(here)}>
      <circle r={17} style={{ fill: ahead ? "var(--pt-top)" : mix("var(--pt-accent)", "var(--pt-accent-soft)", now), stroke: ahead ? "var(--pt-ink-3)" : "var(--pt-accent)", strokeWidth: 1.5 }} />
      <text y={7.5} textAnchor="middle" style={{ fontFamily: sans, fontSize: 21, fontWeight: 700, fill: ahead ? "var(--pt-ink-2)" : now > 0.5 ? "var(--pt-bg)" : "var(--pt-accent-ink)" }}>{look.n}</text>
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const through = (id: string) => { const i = indexOf(f.tl, id); return index < i ? 0 : index > i ? 1 : p; };
  const quiet = ease.inOut(span(through("quiet"), 0.08, 0.36));
  const clear = 1 - span(through("quiet"), 0, 0.1);

  // When each loud look lands: 1 in its beat, 2 to 4 one after another, 5 in its own.
  const lands = [span(through("first"), 0.1, 0.28), ...[0, 1, 2].map((k) => span(through("banner-looks"), 0.03 + k * 0.15, 0.15 + k * 0.15)), span(through("fifth"), 0.05, 0.3)];
  const last = lands.reduce((n, l, i) => (l > 0.5 ? i : n), -1);
  const again = span(through("again"), 0.06, 0.26);
  const others = span(through("fifth"), 0.3, 0.45) * clear;
  const wanted = Math.max(f.on("land"), f.on("fifth"), f.on("again", "rest"));

  return (
    <g opacity={r(f.present)}>
      <g transform={`translate(${AT[0]} ${AT[1]})`}>
        <Panel box={{ x: 0, y: 0, ...SCREEN }} radius={10}>
          <rect width={640} height={BAND} style={{ fill: mix("var(--pt-bg)", "var(--pt-rule)", quiet) }} />
          <g opacity={r(1 - quiet)}>
            {CHIPS.map((c) => (
              <g key={c.id}>
                <rect x={c.x} y={c.y} width={c.width} height={c.height} rx={6} style={{ fill: "var(--pt-ink)" }} />
                {c.lines.map((words, k) => <Say key={words} x={c.x + c.width / 2} y={r(c.y + c.height / 2 + c.size * 0.36 + (k - (c.lines.length - 1) / 2) * c.size * 1.05)} size={c.size} weight={800} anchor="middle" fill="var(--pt-top)">{words}</Say>)}
              </g>
            ))}
          </g>
          <g opacity={r(quiet)}><Say x={LEFT} y={78} size={22}>20% off lunch this week</Say></g>
          <Say x={LEFT} y={186} size={32} weight={600} fill="var(--pt-ink-2)">Dinner by the river</Say>
          <Say x={LEFT} y={218} size={21}>Tuesday to Sunday, from six</Say>
          <rect {...BUTTON} rx={6} style={{ fill: "var(--pt-ink-2)" }} />
          <Say x={BUTTON.x + BUTTON.width / 2} y={275} size={23} weight={600} anchor="middle" fill="var(--pt-top)">Book a table</Say>
          <rect x={396} y={160} width={216} height={136} rx={6} style={{ fill: "var(--pt-rule)" }} />
          <path d="M396 262 Q 440 214 485 244 T 565 226 T 612 240 V 290 Q 612 296 606 296 H 402 Q 396 296 396 290 Z" style={{ fill: "var(--pt-line-2)" }} />
          <Say x={LEFT} y={362} size={22} weight={500}>Menu</Say><Say x={246} y={362} size={22} weight={500}>Find us</Say><Say x={444} y={362} size={22} weight={500}>Gift cards</Say>
        </Panel>
        {/* What the visitor came for */}
        <rect x={BUTTON.x - 6} y={BUTTON.y - 6} width={BUTTON.width + 12} height={BUTTON.height + 12} rx={10} fill="none" opacity={r(wanted)} style={{ stroke: "var(--pt-accent)", strokeWidth: 2.5 }} />
        {/* The one thing that changes */}
        <rect x={LEFT - 12} y={52} width={286} height={38} rx={10} fill="none" opacity={r(f.on("quiet") * quiet)} style={{ stroke: "var(--pt-accent)", strokeWidth: 2.5 }} />
        <text x={BUTTON.x} y={322} opacity={r(f.on("land"))} style={{ fontFamily: sans, fontSize: 21, fontWeight: 600, fill: "var(--pt-accent-ink)" }}>what the visitor needs</text>

        <g opacity={r(clear)}>
          {LOUD.slice(0, 4).map((look, i) => <Jump key={i} from={beside(look)} to={beside(LOUD[i + 1])} via={VIA[i]} p={ease.out(lands[i + 1])} now={last === i + 1 ? 1 : 0} />)}
          {LOUD.slice(5).map((look) => <Disc key={look.n} look={beside(look)} here={others} now={0} ahead />)}
          {LOUD.slice(0, 5).map((look, i) => <Disc key={look.n} look={beside(look)} here={i === 0 ? ease.out(lands[0]) : span(lands[i], 0.6, 1)} now={i === last ? 1 : 0} />)}
        </g>
        <Disc look={{ ...QUIET[0], x: BESIDE[5][0], y: BESIDE[5][1] }} here={ease.out(again)} now={1} />
      </g>
      <text x={AT[0] + 4} y={438} opacity={r(Math.max(span(through("first"), 0.05, 0.25)))} style={{ fontFamily: sans, fontSize: 21, fill: "var(--pt-ink-2)" }}>Predicted from contrast, not a recording of eyes</text>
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
