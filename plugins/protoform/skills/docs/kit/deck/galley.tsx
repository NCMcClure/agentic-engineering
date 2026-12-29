"use client";
// The galley family: a deck set as a manuscript page under an editor's
// pencil. Every slide is one sheet of typescript: the words in the mono
// role, double spaced, a margin ruled down the left, a running head that
// says which sheet of how many. The accent is
// the pencil: one mark a sheet, in the margin beside the passage the slide
// is about, or round the figure it turns on. The title sheet carries a
// stamp, which says what the deck is for (how long, and whether it is
// presented or read). It is for a deck about writing, editing or review,
// where the argument is that something should be read before it ships.
import type { CSSProperties, ReactNode } from "react";
import "./galley.css";
import { BlockView, Blocks, ChartBlock, QuoteBlock, nameAndNote, sharedPairs } from "./blocks";
import type { Family, Layout, LayoutProps } from "./layouts";
import { Region, Rules, take, textOf } from "./layouts";
import type { Block } from "./slide";
import { Mark, Slide, Step, revealAt, useDeck, useSlide } from "./slide";

/** The sheet: its edge, its margin rule, its running head, and on the title sheet its stamp. */
function SheetChrome({ index }: { index: number }) {
  const { plan } = useDeck();
  const { slide } = useSlide();
  const stamp = slide.treatment === "title" ? [plan.delivery === "pre-read" ? "to be read" : plan.delivery === "live" ? "presented live" : "", typeof plan.minutes === "number" ? `${plan.minutes} min` : ""].filter(Boolean) : [];
  return (
    <div className="pt-deck-chrome pt-deck-gl-chrome" data-pt-chrome="" aria-hidden="true">
      <div className="pt-deck-gl-sheet">
        <Rules />
        <i className="pt-deck-gl-margin" />
        <p className="pt-deck-gl-head"><span>{plan.name ?? ""}</span><span>{`sheet ${index + 1} of ${plan.slides.length}`}</span></p>
        {stamp.length ? <p className="pt-deck-gl-stamp">{stamp.map((line) => <span key={line}>{line}</span>)}</p> : null}
      </div>
    </div>
  );
}

function TitleSheet({ slide }: LayoutProps) {
  const sub = textOf(slide.blocks ?? []);
  return (
    <Slide level={1} stop className="pt-deck-gl pt-deck-gl-title">
      {sub ? <Region name="subtitle"><p className="pt-deck-subtitle">{sub}</p></Region> : null}
    </Slide>
  );
}

function SentenceSheet({ slide }: LayoutProps) {
  return (
    <Slide stop className="pt-deck-gl pt-deck-gl-sentence">
      {slide.blocks?.length ? <Region name="body" className="pt-deck-rest"><Blocks blocks={slide.blocks} /></Region> : null}
    </Slide>
  );
}

function NumberSheet({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "number");
  // The figure is typed large and ringed in pencil, and what it counts is the note the pencil leaves beside it.
  return (
    <Slide className="pt-deck-gl pt-deck-gl-number">
      {lead?.kind === "number" ? (
        <Region name="number">
          <p className="pt-deck-gl-figure">
            <span className="pt-deck-gl-ringed">
              <span>{String(lead.value)}{lead.unit ? <small>{lead.unit}</small> : null}</span>
              <svg className="pt-deck-gl-ring" viewBox="0 0 100 100" preserveAspectRatio="none" data-pt-chrome="" aria-hidden="true"><path d="M 52 4 C 82 3 98 22 97 50 C 96 80 76 97 46 96 C 18 95 2 78 3 49 C 4 22 20 6 58 5" /></svg>
            </span>
          </p>
          {lead.label ? <p className="pt-deck-gl-hand">{lead.label}</p> : null}
        </Region>
      ) : null}
      {rest.length ? <Region name="caption" className="pt-deck-rest"><Blocks blocks={rest} /></Region> : null}
    </Slide>
  );
}

function CompareSheet({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "compare");
  const { steps } = useSlide();
  if (lead?.kind !== "compare") return <Slide className="pt-deck-gl" />;
  const sides = [lead.left ?? {}, lead.right ?? {}];
  const pairs = sharedPairs(sides[0].items, sides[1].items);
  // The rows of the first column that the second holds too, as one run: where the pencil stands.
  const shared = pairs.map((p) => p[0]).sort((a, b) => a - b);
  const run = shared.length ? { from: shared[0], rows: shared.at(-1)! - shared[0] + 1 } : null;
  // Two typed columns. What both hold is typed in full ink, and one pencil stroke in the margin stands beside it.
  return (
    <Slide className="pt-deck-gl pt-deck-gl-compare">
      <Region name="compare">
        {sides.map((side, k) => (
          <Step key={k} at={k === 1 && steps > 0 ? 1 : 0} className="pt-deck-gl-column">
            {side.title ? <h3>{side.title}</h3> : null}
            {side.text ? <p className="pt-deck-text">{side.text}</p> : null}
            <ul>
              {k === 0 && run ? <li className="pt-deck-gl-run" style={{ "--pt-deck-gl-from": run.from, "--pt-deck-gl-rows": run.rows } as CSSProperties} data-pt-chrome="" aria-hidden="true"><Mark /></li> : null}
              {(side.items ?? []).map((item, i) => <li key={i} data-pt-shared={pairs.some((p) => p[k] === i) ? "" : undefined}>{item}</li>)}
            </ul>
          </Step>
        ))}
      </Region>
      {rest.length ? <Region name="caption" className="pt-deck-rest"><Blocks blocks={rest} /></Region> : null}
    </Slide>
  );
}

function StepsSheet({ slide }: LayoutProps) {
  const [lead, rest] = take(slide, "points");
  const { step, steps } = useSlide();
  const items = lead?.kind === "points" ? lead.items ?? [] : [];
  return (
    <Slide className="pt-deck-gl pt-deck-gl-steps">
      <Region name="steps">
        <ol>
          {items.map((item, i) => {
            const [name, note] = nameAndNote(item);
            const now = steps > 0 && revealAt(i, steps) === step && (i === items.length - 1 || revealAt(i + 1, steps) !== step);
            return <Step key={i} as="li" at={revealAt(i, steps)}>{now ? <Mark /> : null}<b>{`${i + 1}.`}</b><span>{name}</span>{note ? <em>{note}</em> : null}</Step>;
          })}
        </ol>
      </Region>
      {rest.length ? <Region name="aside" className="pt-deck-rest"><Blocks blocks={rest} /></Region> : null}
    </Slide>
  );
}

/** Anything else: the lead typed on the sheet, the rest under it. */
const sheet = (name: string, ...kinds: Block["kind"][]): Layout => function LeadSheet({ slide }: LayoutProps): ReactNode {
  const [lead, rest] = take(slide, ...kinds);
  return (
    <Slide className={`pt-deck-gl pt-deck-gl-${name}`}>
      {lead ? <Region name={name} className={name === "figure" || name === "clip" ? "pt-deck-media" : undefined}>{lead.kind === "chart" ? <ChartBlock block={lead} /> : lead.kind === "quote" ? <QuoteBlock block={lead} /> : <BlockView block={lead} />}</Region> : null}
      {rest.length ? <Region name="caption" className="pt-deck-rest"><Blocks blocks={rest} /></Region> : null}
    </Slide>
  );
};

export const GALLEY: Family = {
  Chrome: SheetChrome,
  layouts: {
    title: TitleSheet,
    section: SentenceSheet,
    statement: SentenceSheet,
    close: SentenceSheet,
    number: NumberSheet,
    compare: CompareSheet,
    steps: StepsSheet,
    points: sheet("points", "points"),
    table: sheet("table", "table"),
    chart: sheet("chart", "chart"),
    figure: sheet("figure", "figure", "image"),
    clip: sheet("clip", "clip", "image"),
    quote: sheet("quote", "quote"),
    code: sheet("code", "code"),
  },
};
