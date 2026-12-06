"use client";
// The leaderboard family: a deck drawn as a ranking chart. Every slide is a
// row of the chart blown up: a rank in heavy tabular numerals (the slide's
// own number, since a deck is a sequence), ruled bands, a head row in mono.
// The stage is split in two: the chart, and a margin to its right that the
// chart's bands stop short of. What a chart counts goes in the chart; what
// it cannot see goes in the margin, and the margin is where the one accent
// lives. It is for a deck about rankings, scores or what a metric misses,
// and it is the wrong family for a deck about anything else.
import type { ReactNode } from "react";
import "./leaderboard.css";
import { BlockView, Blocks, ChartBlock, NumberBlock, QuoteBlock, nameAndNote, sharedPairs } from "./blocks";
import type { Family, Layout, LayoutProps } from "./layouts";
import { Region, Rules, take, textOf, two } from "./layouts";
import type { Block } from "./slide";
import { Mark, Slide, Step, revealAt, useDeck, useSlide } from "./slide";

/** The chart's chrome: its bands, its head row, the edge it stops at, and the slide's rank. */
function BoardChrome({ index }: { index: number }) {
  const { plan } = useDeck();
  return (
    <div className="pt-deck-chrome pt-deck-lb-chrome" data-pt-chrome="" aria-hidden="true">
      <Rules />
      <div className="pt-deck-lb-head">
        <span>#</span>
        <span>{plan.name ?? ""}</span>
        <span>{`${two(index + 1)} of ${two(plan.slides.length)}`}</span>
      </div>
      <i className="pt-deck-lb-edge" />
      <p className="pt-deck-lb-rank">{two(index + 1)}</p>
    </div>
  );
}

/** What the chart cannot see: the blocks beside the lead, set outside the chart under the mark. */
function Margin({ blocks, mark = true, children }: { blocks?: Block[]; mark?: boolean; children?: ReactNode }) {
  if (!children && !blocks?.length) return null;
  return (
    <Region name="margin" className="pt-deck-lb-margin">
      {mark ? <Mark /> : null}
      {children ?? <Blocks blocks={blocks ?? []} />}
    </Region>
  );
}

function TitleBoard({ slide }: LayoutProps) {
  const sub = textOf(slide.blocks ?? []);
  return (
    <Slide level={1} stop className="pt-deck-lb pt-deck-lb-title">
      {sub ? <Region name="subtitle"><p className="pt-deck-subtitle">{sub}</p></Region> : null}
    </Slide>
  );
}

/** A slide that is its sentence: the heading as the row, anything else in the margin. */
function SentenceBoard({ slide }: LayoutProps) {
  return (
    <>
      <Slide stop className="pt-deck-lb pt-deck-lb-sentence" />
      <Margin blocks={slide.blocks ?? []} mark={false} />
    </>
  );
}

function NumberBoard({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "number");
  // The score is the chart's: it fills the row. What the score does not say is in the margin.
  return (
    <>
      <Slide className="pt-deck-lb pt-deck-lb-number">
        {lead?.kind === "number" ? <Region name="number"><NumberBlock block={lead} /></Region> : null}
      </Slide>
      <Margin blocks={rest} />
    </>
  );
}

function CompareBoard({ slide }: LayoutProps) {
  const [lead] = take(slide, "compare");
  const { steps } = useSlide();
  if (lead?.kind !== "compare") return <Slide className="pt-deck-lb" />;
  const left = lead.left ?? {}, right = lead.right ?? {};
  const pairs = sharedPairs(left.items, right.items);
  const at = steps > 0 ? 1 : 0;
  // The first list is the chart, ranked as it is given. The second is set off the chart, and its entries the chart also holds carry the mark.
  return (
    <>
      <Slide className="pt-deck-lb pt-deck-lb-compare">
        <Region name="compare">
          <div className="pt-deck-lb-list">
            {left.title ? <h3 className="pt-deck-lb-list-head">{left.title}</h3> : null}
            {left.text ? <p className="pt-deck-text">{left.text}</p> : null}
            <ol>{(left.items ?? []).map((item, i) => <li key={i} data-pt-shared={pairs.some((p) => p[0] === i) ? "" : undefined}><b>{i + 1}</b>{item}</li>)}</ol>
          </div>
        </Region>
      </Slide>
      <Region name="margin" className="pt-deck-lb-margin pt-deck-lb-off">
        <Step at={at} className="pt-deck-lb-list">
          <div>
            {right.title ? <h3 className="pt-deck-lb-list-head">{right.title}</h3> : null}
            {right.text ? <p className="pt-deck-text">{right.text}</p> : null}
            <ul>{(right.items ?? []).map((item, i) => { const shared = pairs.some((p) => p[1] === i); return <li key={i} data-pt-shared={shared ? "" : undefined}>{shared ? <Mark /> : null}{item}</li>; })}</ul>
          </div>
        </Step>
      </Region>
    </>
  );
}

function StepsBoard({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "points");
  const { step, steps } = useSlide();
  const items = lead?.kind === "points" ? lead.items ?? [] : [];
  return (
    <>
      <Slide className="pt-deck-lb pt-deck-lb-steps">
        <Region name="steps">
          <ol className="pt-deck-lb-rows">
            {items.map((item, i) => {
              const [name, note] = nameAndNote(item);
              const now = steps > 0 && revealAt(i, steps) === step && (i === items.length - 1 || revealAt(i + 1, steps) !== step);
              return <Step key={i} as="li" at={revealAt(i, steps)}>{now ? <Mark /> : null}<b>{i + 1}</b><span data-pt-now={now ? "" : undefined}>{name}</span>{note ? <em>{note}</em> : null}</Step>;
            })}
          </ol>
        </Region>
      </Slide>
      <Margin blocks={rest} mark={false} />
    </>
  );
}

/** Anything else: the lead in the chart, the rest in the margin. */
const board = (name: string, ...kinds: Block["kind"][]): Layout => function LeadBoard({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, ...kinds);
  return (
    <>
      <Slide className={`pt-deck-lb pt-deck-lb-${name}`}>
        {lead ? <Region name={name} className={name === "figure" || name === "clip" ? "pt-deck-media" : undefined}>{lead.kind === "chart" ? <ChartBlock block={lead} /> : lead.kind === "quote" ? <QuoteBlock block={lead} /> : <BlockView block={lead} />}</Region> : null}
      </Slide>
      <Margin blocks={rest} mark={false} />
    </>
  );
};

export const LEADERBOARD: Family = {
  Chrome: BoardChrome,
  layouts: {
    title: TitleBoard,
    section: SentenceBoard,
    statement: SentenceBoard,
    close: SentenceBoard,
    number: NumberBoard,
    compare: CompareBoard,
    steps: StepsBoard,
    points: board("points", "points"),
    table: board("table", "table"),
    chart: board("chart", "chart"),
    figure: board("figure", "figure", "image"),
    clip: board("clip", "clip", "image"),
    quote: board("quote", "quote"),
    code: board("code", "code"),
  },
};
