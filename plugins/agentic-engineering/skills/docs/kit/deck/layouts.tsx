"use client";
// One layout per treatment in deck.json. A layout picks its lead block from
// the slide's blocks, gives it the room the treatment calls for, and draws
// whatever else the slide holds in a quieter region beside or under it. Every
// box a layout lays out is a region (data-pt-region), so the measure can say
// when two of them overlap or one runs off the slide.
import type { ReactNode } from "react";
import { BlockView, Blocks, ChartBlock, CompareBlock, NumberBlock, PointsBlock, QuoteBlock } from "./blocks";
import type { Block, BlockKind, SlidePlan, Treatment } from "./slide";
import { Slide } from "./slide";

export type LayoutProps = { slide: SlidePlan };
type Layout = (props: LayoutProps) => ReactNode;

/** A box a layout lays out, named for the measure. */
export function Region({ name, className, children }: { name: string; className?: string; children?: ReactNode }) {
  return <div className={["pt-deck-region", className].filter(Boolean).join(" ")} data-pt-region={name}>{children}</div>;
}

/** The first block of one of these kinds, and every other block in order. */
function take(slide: SlidePlan, ...kinds: BlockKind[]): [Block | undefined, Block[]] {
  const blocks = slide.blocks ?? [];
  const i = blocks.findIndex((b) => kinds.includes(b.kind));
  return i < 0 ? [undefined, blocks] : [blocks[i], [...blocks.slice(0, i), ...blocks.slice(i + 1)]];
}

/** What is left after the lead, under it. Nothing is drawn when nothing is left. */
function Rest({ blocks, name = "body" }: { blocks: Block[]; name?: string }) {
  return blocks.length ? <Region name={name} className="pt-deck-rest"><Blocks blocks={blocks} /></Region> : null;
}

/** The text blocks of a slide as one line under its heading. */
function textOf(blocks: Block[]): string {
  return blocks.filter((b): b is Extract<Block, { kind: "text" }> => b.kind === "text").map((b) => b.text).join(" ");
}

function TitleLayout({ slide }: LayoutProps) {
  const sub = textOf(slide.blocks ?? []);
  const rest = (slide.blocks ?? []).filter((b) => b.kind !== "text");
  return (
    <Slide level={1} className="pt-deck-layout-title">
      {sub ? <Region name="subtitle"><p className="pt-deck-subtitle">{sub}</p></Region> : null}
      <Rest blocks={rest} />
    </Slide>
  );
}

function SectionLayout({ slide }: LayoutProps) {
  return (
    <Slide kicker={typeof slide.kicker === "string" ? slide.kicker : undefined} className="pt-deck-layout-section">
      <Rest blocks={slide.blocks ?? []} />
    </Slide>
  );
}

function StatementLayout({ slide }: LayoutProps) {
  return (
    <Slide className="pt-deck-layout-statement">
      <Rest blocks={slide.blocks ?? []} />
    </Slide>
  );
}

function NumberLayout({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "number");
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
  return (
    <Slide className="pt-deck-layout-steps">
      {lead?.kind === "points" ? <Region name="steps"><PointsBlock block={lead} ordered /></Region> : null}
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
  return (
    <Slide className="pt-deck-layout-close">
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
