"use client";
// The house family: one layout per treatment in deck.json, set the way the
// kit's figures and the banner are. A slide sits on a grid of thin column
// rules under a ruled header strip; its heading is the type on the slide,
// tight and at display size; a slide that is only a sentence has its
// neighbours' titles ghosted above and below it; and the one accent marks
// what the slide is about. A layout picks its lead block from the slide's
// blocks, gives it the stage, and draws whatever else the slide holds in a
// quieter region. Every box a layout lays out is a region (data-pt-region),
// so the measure can say when two of them overlap or one runs off the slide.
import type { ReactNode } from "react";
import { BlockView, Blocks, ChartBlock, CompareBlock, NumberBlock, PointsBlock, QuoteBlock, StepsBlock } from "./blocks";
import type { Block, BlockKind, SlidePlan, Treatment } from "./slide";
import { Ghost, Mark, Slide, useDeck, useSlide } from "./slide";

export type LayoutProps = { slide: SlidePlan };
export type Layout = (props: LayoutProps) => ReactNode;
/** A family of layouts: the chrome every slide of it wears, and a layout per treatment (the house's where it has none of its own). */
export type Family = { Chrome: (props: { index: number }) => ReactNode; layouts: Partial<Record<Treatment, Layout>> };

/** A box a layout lays out, named for the measure. */
export function Region({ name, className, children }: { name: string; className?: string; children?: ReactNode }) {
  return <div className={["pt-deck-region", className].filter(Boolean).join(" ")} data-pt-region={name}>{children}</div>;
}

/** The first block of one of these kinds, and every other block in order. */
export function take(slide: SlidePlan, ...kinds: BlockKind[]): [Block | undefined, Block[]] {
  const blocks = slide.blocks ?? [];
  const i = blocks.findIndex((b) => kinds.includes(b.kind));
  return i < 0 ? [undefined, blocks] : [blocks[i], [...blocks.slice(0, i), ...blocks.slice(i + 1)]];
}

/** What is left after the lead, under it. Nothing is drawn when nothing is left. */
export function Rest({ blocks, name = "body" }: { blocks: Block[]; name?: string }) {
  return blocks.length ? <Region name={name} className="pt-deck-rest"><Blocks blocks={blocks} /></Region> : null;
}

/** The text blocks of a slide as one line. */
export function textOf(blocks: Block[]): string {
  return blocks.filter((b): b is Extract<Block, { kind: "text" }> => b.kind === "text").map((b) => b.text).join(" ");
}

/** A slide's number in two digits: a deck is a sequence, so its slides are numbered. */
export const two = (n: number) => String(n).padStart(2, "0");

/** The rules a ground is drawn with: seven column rules for "grid", row rules for "bands", none for "plain". */
export function Rules() {
  const { kind } = useDeck();
  if (kind.ground === "plain") return null;
  const n = kind.ground === "grid" ? 7 : 8;
  return (
    <div className="pt-deck-rules" data-pt-rules={kind.ground}>
      {Array.from({ length: n }, (_, i) => <i key={i} style={kind.ground === "grid" ? { left: `${(i + 1) * 12.5}%` } : { top: `${(i + 1) * 11.1111}%` }} />)}
    </div>
  );
}

/**
 * The house chrome: the ground, the header strip (the deck's name, its
 * title in small mono, the slide's number), and the hairline
 * instrument whose ring sits as far along its line as the deck has run.
 */
function HouseChrome({ index }: { index: number }) {
  const { plan } = useDeck();
  const { slide } = useSlide();
  const count = plan.slides.length;
  const run = slide.treatment === "title" ? "" : plan.slides[0]?.title ?? "";
  const along = count > 1 ? index / (count - 1) : 0;
  return (
    <div className="pt-deck-chrome" data-pt-chrome="" aria-hidden="true">
      <Rules />
      <div className="pt-deck-strip">
        <span className="pt-deck-strip-name">{plan.name ?? ""}</span>
        <span className="pt-deck-strip-run">{run}</span>
        <span className="pt-deck-strip-folio">{two(index + 1)}</span>
      </div>
      <svg className="pt-deck-instrument" viewBox="0 0 76 24" width="76" height="24">
        <line x1="0" y1="12" x2="76" y2="12" />
        <circle cx={Math.round((12 + along * 52) * 100) / 100} cy="12" r="11" />
      </svg>
    </div>
  );
}

function TitleLayout({ slide }: LayoutProps) {
  const sub = textOf(slide.blocks ?? []);
  const rest = (slide.blocks ?? []).filter((b) => b.kind !== "text");
  // The line under the title is set in the header strip, where the banner keeps its own.
  return (
    <>
      {sub ? <Region name="subtitle" className="pt-deck-strip-sub"><p className="pt-deck-subtitle">{sub}</p></Region> : null}
      <Slide level={1} stop className="pt-deck-layout-title">
        <Ghost from={-1} where="before" />
        <Ghost from={1} where="after" />
        <Rest blocks={rest} />
      </Slide>
    </>
  );
}

function SectionLayout({ slide }: LayoutProps) {
  return (
    <Slide kicker={typeof slide.kicker === "string" ? slide.kicker : undefined} stop className="pt-deck-layout-section">
      <Ghost from={1} where="after" />
      <Rest blocks={slide.blocks ?? []} />
    </Slide>
  );
}

function StatementLayout({ slide }: LayoutProps) {
  return (
    <Slide stop className="pt-deck-layout-statement">
      <Ghost from={-1} where="before" />
      <Ghost from={1} where="after" />
      <Rest blocks={slide.blocks ?? []} />
    </Slide>
  );
}

function NumberLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "number");
  // The numeral is the picture: it takes the stage, and its label names it with a leader from the one accent.
  return (
    <Slide className="pt-deck-layout-number">
      {lead?.kind === "number" ? <Region name="number"><NumberBlock block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function PointsLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "points");
  return (
    <Slide className="pt-deck-layout-points">
      {lead?.kind === "points" ? <Region name="points"><PointsBlock block={lead} /></Region> : null}
      <Rest blocks={rest} name="aside" />
    </Slide>
  );
}

function StepsLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "points");
  // A sequence is drawn as the kit draws one: low slabs along the ground, a wire between them, the one the talk is on lit.
  return (
    <Slide className="pt-deck-layout-steps">
      {lead?.kind === "points" ? <Region name="steps"><StepsBlock block={lead} /></Region> : null}
      <Rest blocks={rest} name="aside" />
    </Slide>
  );
}

function CompareLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "compare");
  return (
    <Slide className="pt-deck-layout-compare">
      {lead?.kind === "compare" ? <Region name="compare"><CompareBlock block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function TableLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "table");
  return (
    <Slide className="pt-deck-layout-table">
      {lead ? <Region name="table"><BlockView block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function ChartLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "chart");
  return (
    <Slide className="pt-deck-layout-chart">
      {lead?.kind === "chart" ? <Region name="chart"><ChartBlock block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function FigureLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "figure", "image");
  return (
    <Slide className="pt-deck-layout-figure">
      {lead ? <Region name="figure" className="pt-deck-media"><BlockView block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function ClipLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "clip", "image");
  return (
    <Slide className="pt-deck-layout-clip">
      {lead ? <Region name="clip" className="pt-deck-media"><BlockView block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function QuoteLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "quote");
  // The quote is the point: the slide's title is its heading for a reader, and the quote is what is seen.
  return (
    <Slide className="pt-deck-layout-quote">
      {lead?.kind === "quote" ? <Region name="quote"><QuoteBlock block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function CodeLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "code");
  return (
    <Slide className="pt-deck-layout-code">
      {lead ? <Region name="code"><BlockView block={lead} /></Region> : null}
      <Rest blocks={rest} name="caption" />
    </Slide>
  );
}

function CloseLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "points");
  // The ask at display size, under the title the deck opened on: a close lands where the talk began.
  return (
    <Slide stop className="pt-deck-layout-close">
      <Ghost from={1} where="before" />
      {lead?.kind === "points" ? <Region name="points"><PointsBlock block={lead} /></Region> : null}
      <Rest blocks={rest} />
    </Slide>
  );
}

/** One layout per treatment. */
export const LAYOUTS: Record<Treatment, Layout> = {
  title: TitleLayout,
  section: SectionLayout,
  statement: StatementLayout,
  number: NumberLayout,
  points: PointsLayout,
  steps: StepsLayout,
  compare: CompareLayout,
  table: TableLayout,
  chart: ChartLayout,
  figure: FigureLayout,
  clip: ClipLayout,
  quote: QuoteLayout,
  code: CodeLayout,
  close: CloseLayout,
};

/** The house: the family a deck is drawn in when its look names none. */
export const HOUSE: Family = { Chrome: HouseChrome, layouts: LAYOUTS };
