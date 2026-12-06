"use client";
// What a slide is drawn with: the shape of deck.json as the deck reads it,
// the two contexts (the deck, and the slide being drawn), and the three
// pieces a bespoke slide is written with: Slide, Step and Notes. Nothing here
// keeps time or takes input: the deck hands every slide its step and its
// arrival as numbers.
import { createContext, createElement, useContext } from "react";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import type { StageProps } from "../stage";

// deck.json, schema 1. Only what a slide is drawn from is typed here; the
// checker (pt deck check) owns the rest, and anything it adds is passed
// through untouched.

export type RoleValue = string | { token: string };
export type DeckLook = {
  /** Role name to a literal colour or font, or to a token of the design system: { "token": "--name" }. */
  roles?: Record<string, RoleValue>;
  /** Multiplies every type size. */
  scale?: number;
  /** Corners: "square", "soft" (the default) or "round". */
  shape?: string;
  /** How the title slide is set when the family's own is not wanted: "center", "left" or "band". */
  titleSlide?: string;
  /** "none" holds every slide still on arrival. */
  motion?: string;
  /** Drawn dark unless the page or the deck says otherwise. */
  dark?: boolean;
  /** The set of layouts every slide is drawn with: "house" (the default), "leaderboard" or "galley". */
  family?: string;
  /** What the slides sit on: "grid" (column rules), "plain", or "bands" (row rules). */
  ground?: string;
  /** How a content slide's title is set: "display" (the title is the type on the slide) or "small" (the body carries it). */
  titling?: string;
  /** What the one accent draws: "point", "rule" or "bar". */
  mark?: string;
  pick?: unknown;
};

/** What a look sets in kind, each resolved to a name the layouts know. */
export type Kind = { family: "house" | "leaderboard" | "galley"; ground: "grid" | "plain" | "bands"; titling: "display" | "small"; mark: "point" | "rule" | "bar" };
/** Each family, and what it is drawn on and marked with when the look does not say. The first is the deck's when the look names none. */
export const KINDS: Record<Kind["family"], Omit<Kind, "family">> = {
  house: { ground: "grid", titling: "display", mark: "point" },
  leaderboard: { ground: "bands", titling: "display", mark: "rule" },
  galley: { ground: "plain", titling: "display", mark: "bar" },
};
const GROUNDS: readonly string[] = ["grid", "plain", "bands"];
const TITLINGS: readonly string[] = ["display", "small"];
const MARKS: readonly string[] = ["point", "rule", "bar"];

/** A look's kind: the family it names (an own key of KINDS, or the house), and that family's ground, titling and mark unless the look sets one the kit knows. */
export function kindOf(look: DeckLook | undefined): Kind {
  const family = typeof look?.family === "string" && Object.prototype.hasOwnProperty.call(KINDS, look.family) ? (look.family as Kind["family"]) : "house";
  const base = KINDS[family];
  const one = <T extends string>(value: unknown, list: readonly string[], fallback: T): T => (typeof value === "string" && list.includes(value) ? (value as T) : fallback);
  return { family, ground: one(look?.ground, GROUNDS, base.ground), titling: one(look?.titling, TITLINGS, base.titling), mark: one(look?.mark, MARKS, base.mark) };
}

export type ChartSeries = { name: string; values: number[] };
export type Block =
  | { kind: "text"; text: string }
  | { kind: "points"; items: string[] }
  | { kind: "number"; value: string | number; label?: string; unit?: string }
  | { kind: "table"; columns: string[]; rows: (string | number)[][] }
  | { kind: "chart"; type?: "bar" | "line" | "pie"; categories: string[]; series: ChartSeries[]; unit?: string }
  | { kind: "quote"; text: string; by?: string }
  | { kind: "code"; text: string; lang?: string }
  | { kind: "image"; src: string; alt?: string }
  | { kind: "figure"; name: string; beat?: string; at?: number; beats?: string[] }
  | { kind: "clip"; src: string; poster?: string; seconds?: number }
  | { kind: "compare"; left: CompareSide; right: CompareSide };
export type CompareSide = { title?: string; items?: string[]; text?: string };
export type BlockKind = Block["kind"];

export type Treatment =
  | "title" | "section" | "statement" | "number" | "points" | "steps" | "compare"
  | "table" | "chart" | "figure" | "clip" | "quote" | "code" | "close";

export type SlidePlan = {
  id: string;
  title: string;
  treatment: Treatment;
  beats?: string[];
  tier?: "standard" | "enhanced" | "showcase";
  seconds?: number;
  cuttable?: boolean;
  appendix?: boolean;
  notes?: { seen?: string; said?: string };
  blocks?: Block[];
  /** How many reveal steps the slide has: a whole number, which is all `pt deck check` takes. */
  steps?: number | unknown[];
  [key: string]: unknown;
};

export type DeckPlan = {
  name?: string;
  aspect?: "16:9" | "4:3";
  delivery?: "live" | "pre-read";
  minutes?: number;
  look?: DeckLook;
  slides: SlidePlan[];
  [key: string]: unknown;
};

/** The five views. present and presenter take input; still, print and notes never do. */
export type DeckView = "present" | "presenter" | "still" | "print" | "notes";

/** A figure by name: a map, or a function that returns the figure's default export. */
export type FigureResolver = Record<string, ComponentType<StageProps>> | ((name: string) => ComponentType<StageProps> | null | undefined);

/** What a bespoke slide component is given. */
export type SlideProps = { slide: SlidePlan; index: number };

export type DeckState = {
  plan: DeckPlan;
  view: DeckView;
  /** present or presenter: the views that take input and move. */
  live: boolean;
  /** Slide ids, in order. */
  slides: string[];
  /** Where the deck is: a slide's index and its step (0 is the slide as it arrives). */
  index: number;
  step: number;
  /** The arrival of the current slide or step, 0 to 1. Always 1 in still, print and notes, and under reduced motion. */
  enter: number;
  /** What the arrival is of: the slide, or its latest step. */
  arriving: "slide" | "step";
  /** "light" or "dark" when the deck forces one; left out, the deck follows the page. */
  theme?: "light" | "dark";
  /** The look's kind: its family of layouts, its ground, its titling and its mark. */
  kind: Kind;
  width: number;
  height: number;
  figures?: FigureResolver;
  /** Maps a media path in deck.json (an image, a clip, a poster) to a URL the page can load. */
  asset: (src: string) => string;
};

export type SlideState = {
  slide: SlidePlan;
  index: number;
  /** The step this slide is drawn at. */
  step: number;
  /** How many reveal steps it has. */
  steps: number;
  /** Is this the deck's current slide? */
  current: boolean;
};

export const DeckContext = createContext<DeckState | null>(null);
export const SlideContext = createContext<SlideState | null>(null);

/** The deck being drawn: its plan, its view, and where it is. */
export function useDeck(): DeckState {
  const deck = useContext(DeckContext);
  if (!deck) throw new Error("this is drawn inside a <Deck>");
  return deck;
}

/** The slide being drawn. */
export function useSlide(): SlideState {
  const slide = useContext(SlideContext);
  if (!slide) throw new Error("this is drawn inside a slide of a <Deck>");
  return slide;
}

/** How many reveal steps a slide has: its own count, or one per figure beat after the first. */
export function stepsOf(slide: SlidePlan): number {
  if (typeof slide.steps === "number") return Math.max(0, Math.floor(slide.steps));
  if (Array.isArray(slide.steps)) return slide.steps.length;
  const held = (slide.blocks ?? []).find((b): b is Extract<Block, { kind: "figure" }> => b.kind === "figure" && Array.isArray(b.beats));
  return held?.beats ? Math.max(0, held.beats.length - 1) : 0;
}

/** The step at which the i-th of a run of items appears: one per step while there are steps, the rest with the last. */
export function revealAt(i: number, steps: number): number {
  return steps > 0 ? Math.min(i + 1, steps) : 0;
}

/** How far a thing that arrives has come: 0 to 1, from the deck's one arrival number. */
function arrival(deck: DeckState, slide: SlideState, kind: "slide" | "step", at = 0): number {
  if (!slide.current || deck.arriving !== kind) return 1;
  if (kind === "step" && at !== slide.step) return 1;
  return deck.enter;
}

/** The style that draws an arrival: up a little and in. Computed from the number, never animated by CSS. */
export function arriveStyle(p: number): CSSProperties | undefined {
  if (p >= 1) return undefined;
  const r = Math.round(p * 1000) / 1000;
  return { opacity: r, transform: `translateY(${Math.round((1 - r) * 14 * 100) / 100}px)` };
}

/**
 * The one accent, drawn as the look's mark: a point, a rule or a bar. `at`
 * says where it sits: "stop" ends a sentence set at display size, "lead"
 * stands beside the thing the slide is about. One to a slide: it marks what
 * the slide is about, and two would mark nothing.
 */
export function Mark({ at = "lead" }: { at?: "stop" | "lead" }) {
  return <i className="pt-deck-mark" data-pt-mark-at={at} data-pt-chrome="" aria-hidden="true" />;
}

/**
 * A neighbouring slide's title in the quiet ink, one line, run off the edge:
 * the house's ghosted words beside the line in full ink. `from` counts slides
 * from this one (-1 the one before, 1 the next), wrapping round the deck
 * before its appendix. Never read or measured: it is the ground, not content.
 */
export function Ghost({ from, where }: { from: number; where: "before" | "after" }) {
  const deck = useContext(DeckContext);
  const slide = useContext(SlideContext);
  if (!deck || !slide) return null;
  const main = deck.plan.slides.filter((s) => !s.appendix);
  const here = main.findIndex((s) => s.id === slide.slide.id);
  if (here < 0 || main.length < 2) return null;
  const text = main[(((here + from) % main.length) + main.length) % main.length]?.title;
  return text ? <p className="pt-deck-ghost" data-pt-ghost={where} data-pt-chrome="" aria-hidden="true">{text}</p> : null;
}

/**
 * A slide's visible content: its heading (h1 on a title slide, h2 elsewhere)
 * and its body, each a region the measure checks. A bespoke slide returns one.
 */
export function Slide({ title, kicker, level: asked, stop = false, className, children }: {
  title?: ReactNode;
  /** A short line over the heading: a section's number, a label. */
  kicker?: ReactNode;
  level?: 1 | 2;
  /** End the heading on the look's mark: for a slide whose heading is what it is about. */
  stop?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const deck = useContext(DeckContext);
  const slide = useContext(SlideContext);
  const heading = title ?? slide?.slide.title;
  const level = asked ?? (slide?.slide.treatment === "title" ? 1 : 2);
  const p = deck && slide ? arrival(deck, slide, "slide") : 1;
  return (
    <div className={["pt-deck-content", className].filter(Boolean).join(" ")} style={arriveStyle(p)}>
      {heading ? (
        <header className="pt-deck-head" data-pt-region="title">
          {kicker ? <p className="pt-deck-kicker">{kicker}</p> : null}
          {createElement(level === 1 ? "h1" : "h2", { className: "pt-deck-title" }, heading, stop ? <Mark at="stop" /> : null)}
        </header>
      ) : null}
      {children}
    </div>
  );
}

/**
 * Shown from step `at` of its slide on, and held in its place (hidden, not
 * removed) before that, so nothing moves when it arrives. `at` 0 is always shown.
 */
export function Step({ at, as = "div", className, children }: {
  at: number;
  as?: "div" | "li" | "span" | "section" | "g" | "tr";
  className?: string;
  children?: ReactNode;
}) {
  const deck = useContext(DeckContext);
  const slide = useContext(SlideContext);
  const step = slide?.step ?? Number.POSITIVE_INFINITY;
  const shown = at <= step;
  const p = deck && slide ? arrival(deck, slide, "step", at) : 1;
  const style: CSSProperties = shown ? { ...arriveStyle(p) } : { visibility: "hidden" };
  return createElement(as, { className, style, "data-pt-step": at, "aria-hidden": shown ? undefined : true }, children);
}

/**
 * What the speaker says, kept beside a bespoke slide's code. Never drawn on
 * the slide: the presenter and the notes view show it when the plan's own
 * `notes.said` is empty.
 */
export function Notes({ children }: { children?: ReactNode }) {
  return <aside className="pt-deck-notes-source" data-pt-notes="" hidden>{children}</aside>;
}
