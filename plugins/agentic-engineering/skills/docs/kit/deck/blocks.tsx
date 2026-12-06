"use client";
// The blocks a slide is built from, one renderer per kind in deck.json. A
// block draws what it is given in the space its layout gives it; the sizes
// are the deck's roles in deck.css. A list reveals one item per step when
// its slide has steps. Charts are drawn with the kit's flat shapes, in the
// house monochrome: a bar is the kit's Bar, an axis the kit's Axis.
import type { ReactNode } from "react";
import { Axis } from "../flat/chart";
import { mix } from "../flat/geometry";
import { Bar, toneFill } from "../flat/panel";
import type { Tone } from "../flat/panel";
import { Clip, Embed } from "./embed";
import type { Block, BlockKind, ChartSeries, CompareSide } from "./slide";
import { Step, revealAt, useDeck, useSlide } from "./slide";

type Of<K extends BlockKind> = Extract<Block, { kind: K }>;

/** A list of short lines, one per step when the slide has steps. `ordered` numbers them. */
export function PointsBlock({ block, ordered = false }: { block: Of<"points">; ordered?: boolean }) {
  const { steps } = useSlide();
  const items = block.items ?? [];
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={ordered ? "pt-deck-points pt-deck-ordered" : "pt-deck-points"}>
      {items.map((item, i) => <Step key={i} as="li" at={revealAt(i, steps)}>{item}</Step>)}
    </Tag>
  );
}

function TextBlock({ block }: { block: Of<"text"> }) {
  return <p className="pt-deck-text">{block.text}</p>;
}

export function NumberBlock({ block }: { block: Of<"number"> }) {
  return (
    <div className="pt-deck-number">
      <p className="pt-deck-figure-value">{String(block.value)}{block.unit ? <span className="pt-deck-unit">{block.unit}</span> : null}</p>
      {block.label ? <p className="pt-deck-number-label">{block.label}</p> : null}
    </div>
  );
}

function TableBlock({ block }: { block: Of<"table"> }) {
  const numeric = (v: unknown) => typeof v === "number" || (typeof v === "string" && /^[-+]?[\d.,]+%?$/.test(v.trim()));
  return (
    <table className="pt-deck-table">
      <thead><tr>{block.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
      <tbody>
        {block.rows.map((row, r) => (
          <tr key={r}>{row.map((cell, c) => (c === 0 ? <th key={c} scope="row">{String(cell)}</th> : <td key={c} data-pt-numeric={numeric(cell) ? "" : undefined}>{String(cell)}</td>))}</tr>
        ))}
      </tbody>
    </table>
  );
}

export function QuoteBlock({ block }: { block: Of<"quote"> }) {
  return (
    <figure className="pt-deck-quote">
      <blockquote><p>{block.text}</p></blockquote>
      {block.by ? <figcaption>{block.by}</figcaption> : null}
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

function Side({ side, at }: { side: CompareSide; at: number }) {
  return (
    <Step at={at} className="pt-deck-side">
      {side.title ? <h3 className="pt-deck-side-title">{side.title}</h3> : null}
      {side.text ? <p className="pt-deck-text">{side.text}</p> : null}
      {side.items?.length ? <ul className="pt-deck-points">{side.items.map((item, i) => <li key={i}>{item}</li>)}</ul> : null}
    </Step>
  );
}

/** Two sides, the second arriving on the first step when the slide has one. */
export function CompareBlock({ block }: { block: Of<"compare"> }) {
  const { steps } = useSlide();
  return (
    <div className="pt-deck-compare">
      <Side side={block.left ?? {}} at={0} />
      <Side side={block.right ?? {}} at={steps > 0 ? 1 : 0} />
    </div>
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
