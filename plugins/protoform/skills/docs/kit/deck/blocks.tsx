"use client";
// The blocks a slide is built from, one renderer per kind in deck.json. A
// block draws what it is given in the space its layout gives it; the sizes
// are the deck's roles in deck.css. A list reveals one item per step when
// its slide has steps. Charts are drawn with the kit's flat shapes, in the
// house monochrome: a bar is the kit's Bar, an axis the kit's Axis. A
// sequence is drawn in the kit's isometric projection, as its figures are.
import type { CSSProperties, ReactNode } from "react";
import { Axis } from "../flat/chart";
import { mix } from "../flat/geometry";
import { Bar, toneFill } from "../flat/panel";
import type { Tone } from "../flat/panel";
import { block as block3, points, project } from "../iso/project";
import type { P2, P3 } from "../iso/project";
import { Clip, Embed } from "./embed";
import type { Block, BlockKind, ChartSeries, CompareSide } from "./slide";
import { Mark, Step, revealAt, useDeck, useSlide } from "./slide";

type Of<K extends BlockKind> = Extract<Block, { kind: K }>;

/** A list of short lines, one per step when the slide has steps: the one the talk is on carries the mark. */
export function PointsBlock({ block, ordered = false }: { block: Of<"points">; ordered?: boolean }) {
  const { step, steps } = useSlide();
  const items = block.items ?? [];
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={ordered ? "pt-deck-points pt-deck-ordered" : "pt-deck-points"}>
      {items.map((item, i) => {
        const now = steps > 0 && revealAt(i, steps) === step && (i === items.length - 1 || revealAt(i + 1, steps) !== step);
        return <Step key={i} as="li" at={revealAt(i, steps)}>{now ? <Mark /> : null}{item}</Step>;
      })}
    </Tag>
  );
}

function TextBlock({ block }: { block: Of<"text"> }) {
  return <p className="pt-deck-text">{block.text}</p>;
}

/** How wide a glyph of the display face runs, as a share of its size: what a numeral is fitted by. */
const GLYPH = 0.6;
/** The largest size a numeral is set at, and the share of the stage's width it may take. */
const NUMERAL = { size: 320, share: 0.56 };

/** The numeral as the picture: set as large as its length lets it be, named by a label on a leader that starts at the mark. */
export function NumberBlock({ block }: { block: Of<"number"> }) {
  const deck = useDeck();
  const value = String(block.value);
  const size = Math.max(96, Math.min(NUMERAL.size, Math.floor((deck.width * NUMERAL.share) / (Math.max(1, value.length) * GLYPH))));
  return (
    <div className="pt-deck-number" style={{ "--pt-deck-numeral": `calc(${size}px * var(--pt-deck-scale))` } as CSSProperties}>
      <p className="pt-deck-figure-value">{value}{block.unit ? <span className="pt-deck-unit">{block.unit}</span> : null}</p>
      {block.label ? <p className="pt-deck-number-label"><Mark /><i className="pt-deck-leader" data-pt-chrome="" aria-hidden="true" />{block.label}</p> : null}
    </div>
  );
}

function TableBlock({ block }: { block: Of<"table"> }) {
  const numeric = (v: unknown) => typeof v === "number" || (typeof v === "string" && /^[-+]?[\d.,]+%?$/.test(v.trim()));
  // An empty cell is information (nothing is there), so it is drawn as an empty slot and not left as a gap.
  const empty = (v: unknown) => typeof v === "string" && v.trim() === "";
  return (
    <table className="pt-deck-table">
      <thead><tr>{block.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
      <tbody>
        {block.rows.map((row, r) => (
          <tr key={r}>{row.map((cell, c) => (c === 0 ? <th key={c} scope="row">{String(cell)}</th> : <td key={c} data-pt-numeric={numeric(cell) ? "" : undefined} data-pt-empty={empty(cell) ? "" : undefined}>{String(cell)}</td>))}</tr>
        ))}
      </tbody>
    </table>
  );
}

export function QuoteBlock({ block }: { block: Of<"quote"> }) {
  return (
    <figure className="pt-deck-quote">
      <blockquote><p>{block.text}</p></blockquote>
      {block.by ? <figcaption><Mark /><i className="pt-deck-leader" data-pt-chrome="" aria-hidden="true" />{block.by}</figcaption> : null}
    </figure>
  );
}

function CodeBlock({ block }: { block: Of<"code"> }) {
  return <pre className="pt-deck-code" data-pt-lang={block.lang}><code>{block.text}</code></pre>;
}

function ImageBlock({ block }: { block: Of<"image"> }) {
  const deck = useDeck();
  return <img className="pt-deck-image" src={deck.asset(block.src)} alt={block.alt ?? ""} decoding="sync" loading="eager" />;
}

const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
/** The items two lists share, as pairs of indexes [left, right]: what a comparison marks. */
export function sharedPairs(left: readonly string[] = [], right: readonly string[] = []): [number, number][] {
  const pairs: [number, number][] = [];
  left.forEach((item, l) => { const r = right.findIndex((other, k) => same(item, other) && !pairs.some((p) => p[1] === k)); if (r >= 0) pairs.push([l, r]); });
  return pairs;
}

/** A comparison's rows, in stage pixels: the label row over a side, and each item under it. */
export const COMPARE = { head: 44, row: 76 };

function Side({ side, at, shared }: { side: CompareSide; at: number; shared: readonly number[] }) {
  return (
    <Step at={at} className="pt-deck-side">
      {side.title ? <h3 className="pt-deck-side-title">{side.title}</h3> : null}
      {side.text ? <p className="pt-deck-text">{side.text}</p> : null}
      {side.items?.length ? <ul className="pt-deck-side-items">{side.items.map((item, i) => <li key={i} data-pt-shared={shared.includes(i) ? "" : undefined}>{item}</li>)}</ul> : null}
    </Step>
  );
}

/** The look's mark, drawn in a drawing's own coordinates. */
function ArtMark({ x, y, mark }: { x: number; y: number; mark: string }) {
  if (mark === "rule") return <rect className="pt-deck-art-mark" x={x - 14} y={y - 1.5} width={28} height={3} />;
  if (mark === "bar") return <rect className="pt-deck-art-mark" x={x - 2.5} y={y - 14} width={5} height={28} />;
  return <circle className="pt-deck-art-mark" cx={x} cy={y} r={5.5} />;
}

/**
 * Two lists as two columns on the grid, with no card round either. What the
 * lists share is set in full ink and joined across the gutter by hairlines
 * that meet at one tie, and the tie carries the slide's one accent. Two
 * lists that share nothing are both set in full ink: nothing is quieter. The
 * second side, and the wires with it, arrive on the first step when the
 * slide has one.
 */
export function CompareBlock({ block }: { block: Of<"compare"> }) {
  const deck = useDeck();
  const { steps } = useSlide();
  const left = block.left ?? {}, right = block.right ?? {};
  // Rows line up only when both sides are lists under a title: wires are drawn between rows, never between paragraphs.
  const rows = Boolean(left.items?.length && right.items?.length && !left.text && !right.text && Boolean(left.title) === Boolean(right.title));
  const pairs = rows ? sharedPairs(left.items, right.items) : [];
  const at = steps > 0 ? 1 : 0;
  const col = deck.width / 8, mid = col / 2, top = left.title ? COMPARE.head : 0;
  const y = (i: number) => top + i * COMPARE.row + COMPARE.row / 2;
  const height = top + Math.max(left.items?.length ?? 0, right.items?.length ?? 0) * COMPARE.row;
  const ys = pairs.flatMap(([l, r]) => [y(l), y(r)]);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  return (
    <div className="pt-deck-compare" data-pt-unpaired={pairs.length ? undefined : ""}>
      <Side side={left} at={0} shared={pairs.map((p) => p[0])} />
      <Step at={at} className="pt-deck-compare-gutter">
        {pairs.length ? (
          <svg className="pt-deck-art" viewBox={`0 0 ${col} ${height}`} width={col} height={height} data-pt-chrome="" aria-hidden="true">
            {pairs.map(([l, r], i) => <path key={i} className="pt-deck-art-wire" d={`M 0 ${y(l)} H ${mid} V ${y(r)} H ${col}`} />)}
            {hi > lo ? <path className="pt-deck-art-wire" d={`M ${mid} ${lo} V ${hi}`} /> : null}
            <ArtMark x={mid} y={(lo + hi) / 2} mark={deck.kind.mark} />
          </svg>
        ) : null}
      </Step>
      <Side side={right} at={at} shared={pairs.map((p) => p[1])} />
    </div>
  );
}

// Steps. A sequence drawn as the kit's figures draw one: low slabs set along
// the ground's axis, a wire with its direction mark between each two, a flat
// upright label on a leader beside each. The slab the talk is on is lifted
// and takes the accent; height is for emphasis, used once.
const SLAB = { w: 2.2, d: 2.2, h: 0.3, pitch: 3.9, lift: 0.42 };
/** The tallest a steps drawing may stand, in stage pixels, and the largest ground unit it is drawn at. */
const STEPS = { height: 400, unit: 44 };

/** "Name: what it is" as its two parts; a line with no colon is all name. */
export function nameAndNote(item: string): [string, string] {
  const cut = item.indexOf(": ");
  return cut < 0 ? [item, ""] : [item.slice(0, cut), item.slice(cut + 2)];
}

export function StepsBlock({ block }: { block: Of<"points"> }) {
  const deck = useDeck();
  const { step, steps } = useSlide();
  const items = block.items ?? [];
  const n = Math.max(1, items.length);
  // The region's width: the stage less the margin column, the inset and the right margin.
  const width = Math.round(deck.width * 0.8125) - 16;
  const span = ((n - 1) * SLAB.pitch + SLAB.w + SLAB.d) / 2 + SLAB.h + SLAB.lift;
  const unit = Math.min(STEPS.unit, Math.floor((STEPS.height - 24) / span));
  const ox = Math.ceil(SLAB.d * Math.cos(Math.PI / 6) * unit) + 2, oy = Math.ceil((SLAB.h + SLAB.lift) * unit) + 20;
  const at = (p: P3): P2 => { const [x, y] = project(p, unit); return [r2(x + ox), r2(y + oy)]; };
  const face = (ps: readonly P2[]) => points(ps.map(([x, y]) => [r2(x + ox), r2(y + oy)] as P2));
  const labelX = Math.ceil(at([(n - 1) * SLAB.pitch + SLAB.w, 0, 0])[0]) + 40;
  const height = Math.ceil(at([(n - 1) * SLAB.pitch + SLAB.w, SLAB.d, 0])[1]) + 16;
  return (
    <svg className="pt-deck-art pt-deck-steps" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={items.map((item, i) => `${i + 1}. ${item}`).join("; ")}>
      {items.slice(1).map((_, i) => {
        const x0 = i * SLAB.pitch + SLAB.w, x1 = (i + 1) * SLAB.pitch, y = SLAB.d / 2, m = (x0 + x1) / 2;
        const [a, b, c, e, f] = [at([x0, y, 0]), at([x1, y, 0]), at([m - 0.14, y - 0.14, 0]), at([m + 0.08, y, 0]), at([m - 0.14, y + 0.14, 0])];
        return (
          <Step key={`w${i}`} as="g" at={revealAt(i + 1, steps)}>
            <path className="pt-deck-art-wire" d={`M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`} />
            <path className="pt-deck-art-wire" d={`M ${c[0]} ${c[1]} L ${e[0]} ${e[1]} L ${f[0]} ${f[1]}`} />
          </Step>
        );
      })}
      {items.map((item, i) => {
        const shown = revealAt(i, steps);
        const lit = steps > 0 && shown === step && (i === items.length - 1 || revealAt(i + 1, steps) !== step);
        const z = lit ? SLAB.lift : 0;
        const faces = block3(i * SLAB.pitch, 0, z, SLAB.w, SLAB.d, SLAB.h, unit);
        // The label keeps the row's own height, lit or not, so the labels stay evenly spaced when one slab lifts.
        const [cx, cy] = at([i * SLAB.pitch + SLAB.w, 0, SLAB.h]);
        const [name, note] = nameAndNote(item);
        return (
          <Step key={i} as="g" at={shown}>
            <g className="pt-deck-slab" data-pt-lit={lit ? "" : undefined}>
              <polygon className="pt-deck-slab-left" points={face(faces.left)} />
              <polygon className="pt-deck-slab-right" points={face(faces.right)} />
              <polygon className="pt-deck-slab-top" points={face(faces.top)} />
            </g>
            <path className="pt-deck-art-leader" d={`M ${cx + 8} ${cy} H ${labelX - 12}`} />
            <text className="pt-deck-art-label" x={labelX} y={r2(cy + 6)}><tspan className="pt-deck-art-index">{String(i + 1).padStart(2, "0")}</tspan>{`  ${name}`}</text>
            {note ? <text className="pt-deck-art-note" x={labelX} y={r2(cy + 34)}>{note}</text> : null}
          </Step>
        );
      })}
    </svg>
  );
}

// Charts. The drawing is in its own coordinates, scaled to the block's width,
// with words sized in those coordinates so that they land at or above the
// deck's size floor at the width a chart slide gives them.
const CW = 1000, CH = 420;
const PAD = { left: 64, right: 24, top: 24, bottom: 56 };
const TONES: Tone[] = ["strong", "mid", "quiet"];
const r2 = (v: number) => Math.round(v * 100) / 100;
/** The fill of the i-th series: the kit's tones, then mixes between them. */
const seriesFill = (i: number) => (i < TONES.length ? toneFill(TONES[i]) : mix("var(--pt-ink)", "var(--pt-top)", Math.max(0.12, 0.7 - 0.15 * i)));

/** A round top for an axis: 1, 2 or 5 times a power of ten, at or above the largest value. */
function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("en-US") : String(r2(v)));

function Legend({ series, unit }: { series: ChartSeries[]; unit?: string }) {
  if (series.length < 2 && !unit) return null;
  return (
    <ul className="pt-deck-legend">
      {series.length > 1 ? series.map((s, i) => <li key={i}><i style={{ background: seriesFill(i) }} />{s.name}</li>) : null}
      {unit ? <li className="pt-deck-legend-unit">{unit}</li> : null}
    </ul>
  );
}

function BarChart({ block }: { block: Of<"chart"> }) {
  const series = block.series ?? [];
  const cats = block.categories ?? [];
  const top = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const plotW = CW - PAD.left - PAD.right, plotH = CH - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(1, cats.length);
  const groupW = slot * 0.7, barW = groupW / Math.max(1, series.length);
  const base = PAD.top + plotH;
  return (
    <svg className="pt-deck-chart-art" viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label={chartLabel(block)}>
      <Axis from={[PAD.left, PAD.top]} to={[PAD.left, base]} side="before" tick={4}
        ticks={[0, 0.5, 1].map((s) => ({ at: s, label: fmt(top * (1 - s)) }))} />
      {cats.map((_, c) => series.map((s, i) => {
        const v = Math.max(0, s.values[c] ?? 0);
        const h = (v / top) * plotH;
        const x = PAD.left + c * slot + (slot - groupW) / 2 + i * barW;
        return <Bar key={`${c}-${i}`} box={{ x: r2(x + 2), y: r2(base - h), width: r2(barW - 4), height: r2(h) }} tone={TONES[i % TONES.length]} grow="bottom" />;
      }))}
      {cats.map((_, c) => series.length === 1 ? (
        <text key={c} className="pt-deck-chart-value" x={r2(PAD.left + c * slot + slot / 2)} y={r2(base - ((series[0].values[c] ?? 0) / top) * plotH - 10)} textAnchor="middle">{fmt(series[0].values[c] ?? 0)}</text>
      ) : null)}
      <Axis from={[PAD.left, base]} to={[CW - PAD.right, base]} tick={4}
        ticks={cats.map((label, c) => ({ at: (c + 0.5) / Math.max(1, cats.length), label }))} />
    </svg>
  );
}

function LineChart({ block }: { block: Of<"chart"> }) {
  const series = block.series ?? [];
  const cats = block.categories ?? [];
  const top = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const plotW = CW - PAD.left - PAD.right, plotH = CH - PAD.top - PAD.bottom;
  const base = PAD.top + plotH;
  const x = (c: number) => r2(PAD.left + (cats.length > 1 ? (c / (cats.length - 1)) * plotW : plotW / 2));
  const y = (v: number) => r2(base - (Math.max(0, v) / top) * plotH);
  return (
    <svg className="pt-deck-chart-art" viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label={chartLabel(block)}>
      <Axis from={[PAD.left, PAD.top]} to={[PAD.left, base]} side="before" tick={4}
        ticks={[0, 0.5, 1].map((s) => ({ at: s, label: fmt(top * (1 - s)) }))} />
      {series.map((s, i) => (
        <g key={i}>
          <path className="pt-link" d={s.values.map((v, c) => `${c ? "L" : "M"} ${x(c)} ${y(v)}`).join(" ")} style={{ stroke: i === 0 ? "var(--pt-deck-ink)" : seriesFill(i) }} />
          {s.values.map((v, c) => <circle key={c} className="pt-dot" cx={x(c)} cy={y(v)} r={4} style={{ fill: i === 0 ? "var(--pt-deck-ink)" : seriesFill(i) }} />)}
        </g>
      ))}
      <Axis from={[PAD.left, base]} to={[CW - PAD.right, base]} tick={4}
        ticks={cats.map((label, c) => ({ at: cats.length > 1 ? c / (cats.length - 1) : 0.5, label }))} />
    </svg>
  );
}

function PieChart({ block }: { block: Of<"chart"> }) {
  // A pie is one series: its values are shares of the whole, one per category.
  const values = (block.series?.[0]?.values ?? []).map((v) => Math.max(0, v));
  const cats = block.categories ?? [];
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const cx = CH / 2, cy = CH / 2, r = CH / 2 - 16;
  let turn = -0.25;
  const arcs = values.map((v, i) => {
    const share = v / total;
    const a0 = turn * 2 * Math.PI, a1 = (turn + share) * 2 * Math.PI;
    turn += share;
    const p0 = [r2(cx + r * Math.cos(a0)), r2(cy + r * Math.sin(a0))], p1 = [r2(cx + r * Math.cos(a1)), r2(cy + r * Math.sin(a1))];
    const d = share >= 0.9999
      ? `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy} Z`
      : `M ${cx} ${cy} L ${p0[0]} ${p0[1]} A ${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${p1[0]} ${p1[1]} Z`;
    return <path key={i} className="pt-bar" d={d} style={{ fill: seriesFill(i), stroke: "var(--pt-deck-bg)", strokeWidth: 2 }} />;
  });
  return (
    <div className="pt-deck-pie">
      <svg className="pt-deck-chart-art" viewBox={`0 0 ${CH} ${CH}`} role="img" aria-label={chartLabel(block)}>{arcs}</svg>
      <ul className="pt-deck-legend pt-deck-legend-pie">
        {cats.map((name, i) => <li key={i}><i style={{ background: seriesFill(i) }} />{name}<span className="pt-deck-share">{`${Math.round(((values[i] ?? 0) / total) * 100)}%`}</span></li>)}
      </ul>
    </div>
  );
}

/** The chart in words, for a reader who cannot see it. */
function chartLabel(block: Of<"chart">): string {
  const cats = block.categories ?? [];
  return (block.series ?? []).map((s) => `${s.name}: ${cats.map((c, i) => `${c} ${fmt(s.values[i] ?? 0)}${block.unit ? ` ${block.unit}` : ""}`).join(", ")}`).join("; ");
}

export function ChartBlock({ block }: { block: Of<"chart"> }) {
  const type = block.type ?? (block as { chart?: "bar" | "line" | "pie" }).chart ?? "bar";
  // Nothing here draws under the axis, and a bar clamped to 0 would show a fall as no change: refused, as deck check and the .pptx builder refuse it.
  if ((block.series ?? []).some((s) => (s.values ?? []).some((v) => v < 0))) return <div className="pt-deck-missing" data-pt-error="">a chart value is below 0: show a fall as two bars, before and after, or as a table</div>;
  const art = type === "pie" ? <PieChart block={block} /> : type === "line" ? <LineChart block={block} /> : <BarChart block={block} />;
  return (
    <div className="pt-deck-chart" data-pt-chart={type}>
      {art}
      {type === "pie" ? null : <Legend series={block.series ?? []} unit={block.unit} />}
    </div>
  );
}

function FigureBlock({ block }: { block: Of<"figure"> }) {
  return <Embed name={block.name} beat={block.beat} at={block.at} beats={block.beats} />;
}

function ClipBlock({ block }: { block: Of<"clip"> }) {
  return <Clip src={block.src} poster={block.poster} />;
}

type Renderers = { [K in BlockKind]: (props: { block: Of<K> }) => ReactNode };

/** One renderer per block kind. A layout reaches for these; so can a bespoke slide. */
export const BLOCKS: Renderers = {
  text: TextBlock,
  points: PointsBlock,
  number: NumberBlock,
  table: TableBlock,
  chart: ChartBlock,
  quote: QuoteBlock,
  code: CodeBlock,
  image: ImageBlock,
  figure: FigureBlock,
  clip: ClipBlock,
  compare: CompareBlock,
};

/** Draw any block by its kind. A kind the deck does not know is drawn as an error the camera reports. */
export function BlockView({ block }: { block: Block }) {
  const Render = Object.prototype.hasOwnProperty.call(BLOCKS, block.kind) ? (BLOCKS[block.kind] as (props: { block: Block }) => ReactNode) : undefined;
  if (!Render) return <div className="pt-deck-missing" data-pt-error="">{`no block of kind '${String((block as { kind?: unknown }).kind)}'`}</div>;
  return <Render block={block} />;
}

/** Several blocks in order, each in its own box. */
export function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return <>{blocks.map((block, i) => <div key={i} className="pt-deck-block" data-pt-block={block.kind}><BlockView block={block} /></div>)}</>;
}
