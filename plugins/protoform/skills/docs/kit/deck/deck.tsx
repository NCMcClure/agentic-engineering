"use client";
// A web deck, drawn from deck.json. The deck owns everything that changes:
// where it is (a slide and a step), the one arrival number, the speaker's
// clock, the keys and the sync with the presenter window. Slides are drawn
// on a fixed stage (1280x720 for 16:9, 1024x768 for 4:3) scaled as a whole,
// so a slide is laid out the same at any size and the camera takes exact
// stage pixels.
//
// Five views, from the `view` query parameter: present (the default) and
// presenter take input and move; still, print and notes take their slide and
// step from the query, mount no handler, and hold every slide still, which is
// what a camera photographs. The root says when what it shows is painted
// (data-pt-deck-ready) and window.__ptDeck measures how a slide fits.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType, CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from "react";
import "../kit.css";
import "./deck.css";
import { GALLEY } from "./galley";
import { HOUSE, LAYOUTS } from "./layouts";
import type { Family } from "./layouts";
import { LEADERBOARD } from "./leaderboard";
import { Presenter } from "./presenter";
import type { DeckLook, DeckPlan, DeckState, DeckView, FigureResolver, Kind, SlidePlan, SlideProps } from "./slide";
import { DeckContext, SlideContext, kindOf, stepsOf } from "./slide";

export { Ghost, Mark, Notes, Slide, Step, kindOf, useDeck, useSlide } from "./slide";
export type { Block, DeckLook, DeckPlan, DeckState, DeckView, FigureResolver, Kind, SlidePlan, SlideProps, SlideState, Treatment } from "./slide";

/** The families of layouts a look may name. A family draws its own chrome, and a treatment it has no layout for is the house's. */
export const FAMILIES: Record<Kind["family"], Family> = { house: HOUSE, leaderboard: LEADERBOARD, galley: GALLEY };

/** Text smaller than this, in stage pixels, is reported by measure(). */
export const MIN_TEXT_PX = 16;
/** How long a slide or a step takes to arrive, when it moves at all. */
const ENTER_MS = 360;
const SIZES = { "16:9": { width: 1280, height: 720 }, "4:3": { width: 1024, height: 768 } } as const;
const VIEWS: readonly DeckView[] = ["present", "presenter", "still", "print", "notes"];
/** The views that take input and move. Every other view is still. */
const LIVE_VIEWS: readonly DeckView[] = ["present", "presenter"];
/** Fixed scales for the small slides: the presenter's two, the notes page's, the overview's. */
const SCALE = { presenterNow: 0.5, presenterNext: 0.32, notes: 0.5, overview: 0.2 } as const;

const readyKey = (slide: string, step: string, view: DeckView) => `${slide}:${step}:${view}`;
/**
 * Has every figure on the slides drawn its stage? A figure block's wrapper
 * (data-pt-figure) is drawn at once, and its stage only when the figure's own
 * module has loaded, so a wrapper with no stage in it is a figure still on its
 * way: with none to wait for, the deck would say ready over an empty box. A
 * figure that failed to draw holds an error instead, which the camera reports.
 */
export const figuresMounted = (el: Element): boolean => [...el.querySelectorAll("[data-pt-figure]")].every((figure) => figure.querySelector("[data-pt-stage], [data-pt-error]") !== null);
const same = (src: string) => src;
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const round = (v: number) => Math.round(v * 100) / 100;

/**
 * How far content may run past its box before it counts as clipped, in
 * pixels: a quarter of a line. A heading set tight overhangs its own line box
 * by a few pixels of ascender and descender with nothing cut off; a line that
 * is really lost overhangs by most of a line.
 */
export function clipSlack(lineHeight: number): number {
  return Math.max(1, Math.ceil((lineHeight > 0 ? lineHeight : 0) / 4));
}

/** Of the elements found clipped, those that hold no other: a heading is reported, not the header round it as well. */
export function innermost(found: Element[]): Element[] {
  return found.filter((el) => !found.some((other) => other !== el && el.contains(other)));
}

export type DeckProps = {
  /** The parsed deck.json. */
  plan: DeckPlan;
  /** Bespoke slides by slide id: each replaces its slide's layout. */
  slides?: Record<string, ComponentType<SlideProps>>;
  /** How a figure block's name becomes a figure. */
  figures?: FigureResolver;
  /** Maps a media path in deck.json to a URL the page can load. Left out, paths are used as they are. */
  asset?: (src: string) => string;
  /** Override the query: the view, the slide (an id, or a number from 1), the step, the theme. */
  view?: DeckView;
  slide?: string | number;
  step?: number;
  theme?: "light" | "dark";
  className?: string;
};

type Box = { x: number; y: number; width: number; height: number };
type Found = { region: string | null; tag: string; text: string; box: Box };
/** What measure() says of one slide. Every length is in stage pixels. */
export type Measure = {
  slide: string;
  step: number;
  width: number;
  height: number;
  /** Boxes that run past the stage's edge. */
  outside: Found[];
  /** Elements whose content is larger than their box (scroll size past client size). */
  clipped: (Found & { scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number })[];
  /** Pairs of regions whose boxes overlap, neither inside the other. */
  overlaps: { a: string; b: string; area: number }[];
  /** Text under MIN_TEXT_PX. */
  small: (Found & { size: number })[];
  /** Words visible on the slide, figures, notes and the slide number left out. */
  words: number;
};
export type DeckHandle = {
  slides: string[];
  current: string;
  step: number;
  view: DeckView;
  /** The key data-pt-deck-ready will carry once this frame is painted. */
  key: string;
  measure(slide?: string): Measure | null;
};
declare global {
  interface Window { __ptDeck?: DeckHandle }
}

type Pos = { index: number; step: number; from: "start" | "local" | "remote" };
type Query = { view?: DeckView; slide?: string; step?: number; theme?: "light" | "dark" };

function readQuery(): Query {
  if (typeof window === "undefined") return {};
  const q = new URLSearchParams(window.location.search);
  const view = q.get("view"), step = q.get("step"), theme = q.get("theme");
  return {
    view: VIEWS.includes(view as DeckView) ? (view as DeckView) : undefined,
    slide: q.get("slide") ?? undefined,
    step: step !== null && /^\d+$/.test(step) ? Number(step) : undefined,
    theme: theme === "light" || theme === "dark" ? theme : undefined,
  };
}

/** #/<slide>/<step>: the slide by id (or number from 1), the step from 0. */
function readHash(): { slide?: string; step?: number } {
  if (typeof window === "undefined") return {};
  const [slide, step] = window.location.hash.replace(/^#\/?/, "").split("/");
  return { slide: slide ? decodeURIComponent(slide) : undefined, step: step && /^\d+$/.test(step) ? Number(step) : undefined };
}

/** A slide by id, or by its number from 1. -1 when neither names one. */
function indexOfSlide(slides: SlidePlan[], token: string | number | undefined): number {
  if (token === undefined || token === "") return 0;
  const byId = slides.findIndex((s) => s.id === String(token));
  if (byId >= 0) return byId;
  const n = typeof token === "number" ? token : /^\d+$/.test(token) ? Number(token) : NaN;
  return n >= 1 && n <= slides.length ? n - 1 : -1;
}

function clampPos(plan: DeckPlan, p: Pos): Pos {
  const last = Math.max(0, plan.slides.length - 1);
  const index = Math.min(last, Math.max(0, Math.round(p.index)));
  const steps = plan.slides[index] ? stepsOf(plan.slides[index]) : 0;
  return { index, step: Math.min(steps, Math.max(0, Math.floor(p.step))), from: p.from };
}
const forward = (plan: DeckPlan, p: Pos): Pos => (p.step < stepsOf(plan.slides[p.index]) ? { index: p.index, step: p.step + 1, from: "local" } : clampPos(plan, { index: p.index + 1, step: 0, from: "local" }));
const back = (plan: DeckPlan, p: Pos): Pos => (p.step > 0 ? { index: p.index, step: p.step - 1, from: "local" } : p.index > 0 ? clampPos(plan, { index: p.index - 1, step: Number.POSITIVE_INFINITY, from: "local" }) : p);

/** look.roles as custom properties on the root: a literal as written, a token as var(--name). */
function roleStyle(look: DeckLook | undefined): CSSProperties {
  const style: Record<string, string> = {};
  for (const [name, value] of Object.entries(look?.roles ?? {})) {
    const key = name.replace(/^--/, "").replace(/^pt-deck-/, "").toLowerCase().replace(/[^a-z0-9-]/g, "-");
    if (!key) continue;
    if (typeof value === "string") style[`--pt-deck-${key}`] = value;
    else if (value && typeof value.token === "string" && /^--[\w-]+$/.test(value.token)) style[`--pt-deck-${key}`] = `var(${value.token})`;
  }
  if (typeof look?.scale === "number" && look.scale > 0) style["--pt-deck-scale"] = String(look.scale);
  return style as CSSProperties;
}

/** How one slide fits its stage, read off the page. */
function measureSlide(root: HTMLElement, id: string, width: number, height: number, step: number): Measure | null {
  const sections = [...root.querySelectorAll<HTMLElement>("section[data-pt-slide]")].filter((s) => s.getAttribute("data-pt-slide") === id);
  const section = sections.find((s) => s.hasAttribute("data-pt-current")) ?? sections[0];
  if (!section) return null;
  const frame = section.getBoundingClientRect();
  const scale = frame.width / width || 1;
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { x: round((r.left - frame.left) / scale), y: round((r.top - frame.top) / scale), width: round(r.width / scale), height: round(r.height / scale) };
  };
  // A figure measures itself, notes are never shown, the slide number is chrome.
  const skip = (el: Element) => Boolean(el.closest("[data-pt-stage], [data-pt-notes], [data-pt-chrome], [hidden]"));
  const visible = (el: Element) => getComputedStyle(el).visibility === "visible" && el.getClientRects().length > 0;
  const describe = (el: Element): Found => ({
    region: el.closest("[data-pt-region]")?.getAttribute("data-pt-region") ?? null,
    tag: el.tagName.toLowerCase(),
    text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
    box: boxOf(el),
  });

  const holders = new Set<Element>();
  let words = 0;
  const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue?.trim();
    const parent = node.parentElement;
    if (!text || !parent || skip(parent) || !visible(parent)) continue;
    words += text.split(/\s+/).filter(Boolean).length;
    holders.add(parent);
  }

  const small: Measure["small"] = [];
  for (const el of holders) {
    let size = parseFloat(getComputedStyle(el).fontSize) || 0;
    // Text in a drawing is sized in the drawing's own units: scale it by how wide the drawing is drawn.
    const svg = el instanceof SVGElement ? (el instanceof SVGSVGElement ? el : el.ownerSVGElement) : null;
    if (svg && svg.viewBox.baseVal && svg.viewBox.baseVal.width > 0) size *= svg.getBoundingClientRect().width / scale / svg.viewBox.baseVal.width;
    if (size < MIN_TEXT_PX) small.push({ ...describe(el), size: round(size) });
  }

  const regions = [...section.querySelectorAll<HTMLElement>("[data-pt-region]")].filter((el) => !skip(el) && visible(el));
  const lineOf = (el: Element) => { const style = getComputedStyle(el); return parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 0) * 1.2; };
  const over: Element[] = [];
  for (const el of new Set<Element>([...regions, ...holders])) {
    if (!(el instanceof HTMLElement) || (!el.clientWidth && !el.clientHeight)) continue;
    // A box is judged by the tallest line set in it: a region's own line height is the body's, and its heading's is not.
    const line = Math.max(lineOf(el), ...[...holders].filter((h) => el.contains(h)).map(lineOf));
    if (el.scrollHeight > el.clientHeight + clipSlack(line) || el.scrollWidth > el.clientWidth + 1) over.push(el);
  }
  const clipped: Measure["clipped"] = innermost(over).map((el) => {
    const h = el as HTMLElement;
    return { ...describe(h), scrollWidth: h.scrollWidth, clientWidth: h.clientWidth, scrollHeight: h.scrollHeight, clientHeight: h.clientHeight };
  });

  const media = [...section.querySelectorAll("img, svg, video, canvas")].filter((el) => !skip(el) && visible(el) && !(el.parentElement?.closest("svg")));
  const outside: Found[] = [];
  for (const el of new Set<Element>([...regions, ...holders, ...media])) {
    const b = boxOf(el);
    if (b.x < -0.5 || b.y < -0.5 || b.x + b.width > width + 0.5 || b.y + b.height > height + 0.5) outside.push(describe(el));
  }

  const overlaps: Measure["overlaps"] = [];
  const boxes = regions.map((el) => ({ el, name: el.getAttribute("data-pt-region") ?? "", box: boxOf(el) }));
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i], b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
      const h = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
      if (w > 0 && h > 0 && w * h > 1) overlaps.push({ a: a.name, b: b.name, area: round(w * h) });
    }
  }
  return { slide: id, step, width, height, outside, clipped, overlaps, small, words };
}

/** One slide, with its context: the section a reader and the measure find it by. */
function SlideView({ plan, bespoke, family, index, step, current }: {
  plan: DeckPlan;
  bespoke?: Record<string, ComponentType<SlideProps>>;
  family: Family;
  index: number;
  step: number;
  current: boolean;
}) {
  const slide = plan.slides[index];
  const steps = stepsOf(slide);
  const shown = Math.min(steps, Math.max(0, step));
  const value = useMemo(() => ({ slide, index, step: shown, steps, current }), [slide, index, shown, steps, current]);
  // An own key only: "constructor" is a name every object answers to, and it is no slide's layout.
  const Bespoke = bespoke && Object.prototype.hasOwnProperty.call(bespoke, slide.id) ? bespoke[slide.id] : undefined;
  // The family's own layout for the treatment, and the house's where it has none.
  const Layout = Object.prototype.hasOwnProperty.call(LAYOUTS, slide.treatment) ? family.layouts[slide.treatment] ?? LAYOUTS[slide.treatment] : undefined;
  const Chrome = family.Chrome;
  return (
    <SlideContext.Provider value={value}>
      <section
        className="pt-deck-slide"
        data-pt-slide={slide.id}
        data-pt-treatment={slide.treatment}
        data-pt-current={current ? "" : undefined}
        aria-roledescription="slide"
        aria-label={slide.title}
      >
        <Chrome index={index} />
        {Bespoke ? <Bespoke slide={slide} index={index} />
          : Layout ? <Layout slide={slide} />
            : <p className="pt-deck-missing" data-pt-error="">{`no layout for the treatment '${String(slide.treatment)}'`}</p>}
      </section>
    </SlideContext.Provider>
  );
}

/** A slide on its stage, the stage scaled as a whole. */
function Frame({ plan, bespoke, family, index, step, current, scale, width, height }: {
  plan: DeckPlan;
  bespoke?: Record<string, ComponentType<SlideProps>>;
  family: Family;
  index: number;
  step: number;
  current: boolean;
  scale: number;
  width: number;
  height: number;
}) {
  const slide = plan.slides[index];
  return (
    <div className="pt-deck-frame" style={{ width: round(width * scale), height: round(height * scale) }}>
      <div
        className="pt-deck-stage"
        data-pt-deck-stage=""
        role="group"
        aria-label={`Slide ${index + 1} of ${plan.slides.length}: ${slide.title}`}
        style={{ width, height, transform: scale === 1 ? undefined : `scale(${scale})` }}
      >
        <SlideView plan={plan} bespoke={bespoke} family={family} index={index} step={step} current={current} />
      </div>
    </div>
  );
}

export function Deck({ plan, slides: bespoke, figures, asset = same, view: viewProp, slide: slideProp, step: stepProp, theme: themeProp, className }: DeckProps) {
  const [query] = useState(readQuery);
  const view: DeckView = viewProp ?? query.view ?? "present";
  const live = LIVE_VIEWS.includes(view);
  const aspect = plan.aspect === "4:3" ? "4:3" : "16:9";
  const { width: W, height: H } = SIZES[aspect];
  const token = slideProp ?? (live ? undefined : query.slide);
  // print and notes with no slide named draw the whole deck.
  const whole = (view === "print" || view === "notes") && token === undefined;
  const missing = token !== undefined && indexOfSlide(plan.slides, token) < 0 ? String(token) : null;

  const [pos, setPos] = useState<Pos>(() => {
    const hash = live ? readHash() : {};
    const index = Math.max(0, indexOfSlide(plan.slides, slideProp ?? (live ? hash.slide : query.slide)));
    // A still view with no step named shows the slide fully built.
    const step = stepProp ?? (live ? hash.step ?? 0 : query.step ?? Number.POSITIVE_INFINITY);
    return clampPos(plan, { index, step, from: "start" });
  });
  const [enterState, setEnter] = useState(1);
  const [arriving, setArriving] = useState<"slide" | "step">("slide");
  const [fit, setFit] = useState(1);
  const [overview, setOverview] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);
  const [heard, setHeard] = useState<Record<string, string>>({});
  const [reduced] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));
  const root = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const sync = useRef<((p: { index: number; step: number }) => void) | null>(null);
  const clockOrigin = useRef(-1);
  const shownPos = useRef({ index: pos.index, step: pos.step });

  const ids = useMemo(() => plan.slides.map((s) => s.id), [plan]);
  const current = plan.slides[pos.index];
  const currentId = current?.id ?? "";
  const still = !live || reduced || plan.look?.motion === "none";
  const enter = still ? 1 : enterState;
  const theme = themeProp ?? query.theme ?? (plan.look?.dark ? "dark" : undefined);
  const kind = useMemo(() => kindOf(plan.look), [plan.look]);
  const family = FAMILIES[kind.family];
  const key = readyKey(whole ? "*" : currentId, whole ? "*" : String(pos.step), view);

  // A slide or step named by the props, when they change.
  useEffect(() => {
    if (slideProp === undefined && stepProp === undefined) return;
    setPos((p) => clampPos(plan, { index: slideProp === undefined ? p.index : Math.max(0, indexOfSlide(plan.slides, slideProp)), step: stepProp ?? Number.POSITIVE_INFINITY, from: "start" }));
  }, [plan, slideProp, stepProp]);

  // Where the deck is goes into the hash, and to the other window when it moved here.
  useEffect(() => {
    if (!live) return;
    if (!currentId) return;
    const hash = `#/${encodeURIComponent(currentId)}/${pos.step}`;
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
    if (pos.from === "local") sync.current?.({ index: pos.index, step: pos.step });
  }, [live, pos, currentId]);

  // The presenter window and the audience's window keep each other where they are.
  useEffect(() => {
    if (!live) return;
    const name = `pt-deck:${plan.name ?? "deck"}`;
    const take = (data: unknown) => {
      const d = data as { index?: unknown; step?: unknown } | null;
      if (d && typeof d.index === "number" && typeof d.step === "number") setPos(clampPos(plan, { index: d.index, step: d.step, from: "remote" }));
    };
    if (typeof BroadcastChannel === "function") {
      const channel = new BroadcastChannel(name);
      const onMessage = (e: MessageEvent) => take(e.data);
      channel.addEventListener("message", onMessage);
      sync.current = (p) => channel.postMessage(p);
      return () => { channel.removeEventListener("message", onMessage); channel.close(); sync.current = null; };
    }
    // No channel: the storage event, which another window of the same origin hears.
    let n = 0;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== name || !e.newValue) return;
      try { take(JSON.parse(e.newValue)); } catch { /* not a position */ }
    };
    window.addEventListener("storage", onStorage);
    sync.current = (p) => { try { localStorage.setItem(name, JSON.stringify({ ...p, n: ++n })); } catch { /* storage refused: no sync */ } };
    return () => { window.removeEventListener("storage", onStorage); sync.current = null; };
  }, [live, plan]);

  // Keys, and a hash typed by hand.
  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const k = e.key;
      if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown" || k === "Enter" || (k === " " && !e.shiftKey)) setPos((p) => forward(plan, p));
      else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp" || k === "Backspace" || (k === " " && e.shiftKey)) setPos((p) => back(plan, p));
      else if (k === "Home") setPos(clampPos(plan, { index: 0, step: 0, from: "local" }));
      else if (k === "End") setPos(clampPos(plan, { index: plan.slides.length - 1, step: 0, from: "local" }));
      else if (k === "o") setOverview((v) => !v);
      else if (k === "n" && view === "present") setNotesOpen((v) => !v);
      else if (k === "p" && view === "present") {
        const q = new URLSearchParams(window.location.search);
        q.set("view", "presenter");
        window.open(`${window.location.pathname}?${q.toString()}${window.location.hash}`, "pt-deck-presenter", "popup,width=1280,height=800");
      } else if (k === "r" && view === "presenter") clockOrigin.current = -1;
      else if (k === "Escape") { setOverview(false); setNotesOpen(false); }
      else return;
      e.preventDefault();
    };
    const onHash = () => {
      const h = readHash();
      const index = indexOfSlide(plan.slides, h.slide);
      if (index >= 0) setPos(clampPos(plan, { index, step: h.step ?? 0, from: "local" }));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("hashchange", onHash); };
  }, [live, plan, view]);

  // The stage is scaled whole to the space it is given.
  useEffect(() => {
    if (!live) return;
    const el = viewport.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const s = Math.min(r.width / W, r.height / H);
      setFit(s > 0 ? Math.round(s * 10000) / 10000 : 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [live, W, H, view]);

  // The arrival: one number from 0 to 1, read off frame timestamps. Never in a still view.
  useEffect(() => {
    if (still) return;
    const was = shownPos.current;
    if (was.index === pos.index && was.step === pos.step) return;
    shownPos.current = { index: pos.index, step: pos.step };
    setArriving(was.index === pos.index ? "step" : "slide");
    setEnter(0);
    let origin = -1;
    let id = requestAnimationFrame(function tick(now) {
      if (origin < 0) origin = now;
      const p = Math.min(1, (now - origin) / ENTER_MS);
      setEnter(easeOut(p));
      if (p < 1) id = requestAnimationFrame(tick);
    });
    return () => { cancelAnimationFrame(id); setEnter(1); };
  }, [pos.index, pos.step, still]);

  // The speaker's clock: whole seconds since the presenter window opened, read off frame timestamps.
  useEffect(() => {
    if (view !== "presenter") return;
    let last = -1;
    let id = requestAnimationFrame(function tick(now) {
      if (clockOrigin.current < 0) clockOrigin.current = now;
      const s = Math.floor((now - clockOrigin.current) / 1000);
      if (s !== last) { last = s; setElapsed(s); }
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [view]);

  // Notes written beside a bespoke slide's code, for the presenter and the notes view.
  useEffect(() => {
    const el = root.current;
    if (!el || (view !== "presenter" && view !== "notes")) return;
    const found: Record<string, string> = {};
    for (const section of el.querySelectorAll("section[data-pt-slide]")) {
      const text = section.querySelector("[data-pt-notes]")?.textContent?.trim();
      const id = section.getAttribute("data-pt-slide");
      if (id && text) found[id] = text;
    }
    setHeard((before) => (JSON.stringify(before) === JSON.stringify(found) ? before : found));
  }, [view, pos, plan, bespoke]);

  // Ready: fonts in, every image decoded, every figure's stage drawn, held and painted.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.removeAttribute("data-pt-deck-ready");
    if (enter < 1) return;
    let alive = true;
    let observer: MutationObserver | null = null;
    const fonts = typeof document !== "undefined" && document.fonts ? document.fonts.ready : Promise.resolve();
    const images = [...el.querySelectorAll("img")];
    const decoded = images.map((img) => img.decode().catch(() => {
      const src = img.getAttribute("src") ?? "";
      if (alive) setFailed((f) => (f.includes(src) ? f : [...f, src]));
    }));
    // A figure playing live in a presented slide never holds still, so it does not hold the deck back.
    const stagesReady = () => figuresMounted(el) && [...el.querySelectorAll("[data-pt-stage]")]
      .filter((s) => !live || s.hasAttribute("data-pt-still"))
      .every((s) => s.hasAttribute("data-pt-ready") && [...s.querySelectorAll("[data-pt-paints]")].every((gl) => gl.getAttribute("data-pt-paints") === s.getAttribute("data-pt-ready")));
    const finish = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (alive) el.setAttribute("data-pt-deck-ready", key);
    }));
    Promise.all([fonts, ...decoded]).then(() => {
      if (!alive) return;
      if (stagesReady()) { finish(); return; }
      observer = new MutationObserver(() => {
        if (!stagesReady()) return;
        observer?.disconnect();
        observer = null;
        finish();
      });
      observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-pt-ready", "data-pt-paints"] });
    });
    return () => { alive = false; observer?.disconnect(); };
  }, [key, enter, live, plan]);

  // The camera's handle: which slides there are, where the deck is, and how a slide fits.
  useEffect(() => {
    const el = root.current;
    const handle: DeckHandle = {
      slides: ids,
      current: currentId,
      step: pos.step,
      view,
      key,
      measure(slide = currentId) {
        // Another slide is measured as it is drawn there: fully built.
        const other = slide === currentId ? null : plan.slides[ids.indexOf(slide)];
        return el ? measureSlide(el, slide, W, H, other ? stepsOf(other) : pos.step) : null;
      },
    };
    window.__ptDeck = handle;
    return () => { if (window.__ptDeck === handle) delete window.__ptDeck; };
  }, [ids, currentId, pos.step, view, key, W, H, plan]);

  const state: DeckState = useMemo(() => ({
    plan, view, live, slides: ids, index: pos.index, step: pos.step, enter, arriving, theme, kind, width: W, height: H, figures, asset,
  }), [plan, view, live, ids, pos.index, pos.step, enter, arriving, theme, kind, W, H, figures, asset]);

  // A click on the right half of the slide moves on, on the left half goes back.
  const onStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (overview || (e.target as HTMLElement).closest("a, button, input, video")) return;
    const r = e.currentTarget.getBoundingClientRect();
    setPos((p) => (e.clientX - r.left < r.width / 2 ? back(plan, p) : forward(plan, p)));
  };

  const frame = (index: number, step: number, isCurrent: boolean, scale: number) => (
    <Frame plan={plan} bespoke={bespoke} family={family} index={index} step={step} current={isCurrent} scale={scale} width={W} height={H} />
  );
  const said = (s: SlidePlan | undefined) => (s ? s.notes?.said || heard[s.id] || "" : "");
  const all = plan.slides.map((_, i) => i);

  let body: ReactNode;
  if (!plan.slides.length) body = <p className="pt-deck-missing" data-pt-error="">the deck has no slides</p>;
  else if (missing !== null) body = <p className="pt-deck-missing" data-pt-error="">{`no slide '${missing}': name one by its id or its number from 1`}</p>;
  else if (view === "presenter") {
    const after = forward(plan, pos);
    const atEnd = after.index === pos.index && after.step === pos.step;
    body = (
      <Presenter
        plan={plan}
        index={pos.index}
        step={pos.step}
        steps={stepsOf(current)}
        elapsed={elapsed}
        current={frame(pos.index, pos.step, true, SCALE.presenterNow)}
        next={atEnd ? undefined : frame(after.index, after.step, false, SCALE.presenterNext)}
        said={said(current)}
      />
    );
  } else if (view === "print") {
    body = (whole ? all : [pos.index]).map((i) => (
      <div key={plan.slides[i].id} className="pt-deck-page">{frame(i, whole ? Number.POSITIVE_INFINITY : pos.step, !whole, 1)}</div>
    ));
  } else if (view === "notes") {
    body = (whole ? all : [pos.index]).map((i) => {
      const s = plan.slides[i];
      return (
        <article key={s.id} className="pt-deck-notes-page">
          {frame(i, whole ? Number.POSITIVE_INFINITY : pos.step, !whole, SCALE.notes)}
          <div className="pt-deck-notes-text">
            <h2>{`${i + 1}. ${s.title}`}</h2>
            <p className="pt-deck-said">{said(s) || "No notes for this slide."}</p>
            <p className="pt-deck-notes-meta">{[typeof s.seconds === "number" ? `${s.seconds} s` : "", s.cuttable ? "cuttable" : "", s.appendix ? "appendix" : ""].filter(Boolean).join(" · ")}</p>
          </div>
        </article>
      );
    });
  } else {
    body = (
      <div className="pt-deck-viewport" ref={viewport} onClick={live ? onStageClick : undefined}>
        {frame(pos.index, pos.step, true, view === "still" ? 1 : fit)}
        {view === "present" && notesOpen ? <aside className="pt-deck-notes-panel" aria-label="Notes"><p className="pt-deck-said">{said(current) || "No notes for this slide."}</p></aside> : null}
        {view === "present" && overview ? (
          <div className="pt-deck-overview" role="dialog" aria-label="All slides">
            {plan.slides.map((s, i) => (
              <button key={s.id} type="button" className="pt-deck-thumb" aria-current={i === pos.index ? "true" : undefined}
                onClick={live ? () => { setPos(clampPos(plan, { index: i, step: 0, from: "local" })); setOverview(false); } : undefined}>
                {frame(i, Number.POSITIVE_INFINITY, false, SCALE.overview)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <DeckContext.Provider value={state}>
      <div
        ref={root}
        className={["pt-deck", theme === "dark" ? "dark" : null, className].filter(Boolean).join(" ")}
        data-theme={theme}
        data-pt-deck=""
        data-pt-deck-view={view}
        data-pt-deck-slide={whole ? undefined : currentId}
        data-pt-deck-step={whole ? undefined : pos.step}
        data-pt-aspect={aspect}
        data-pt-theme={theme}
        data-pt-shape={plan.look?.shape}
        data-pt-title-slide={plan.look?.titleSlide}
        data-pt-family={kind.family}
        data-pt-ground={kind.ground}
        data-pt-titling={kind.titling}
        data-pt-mark={kind.mark}
        style={roleStyle(plan.look)}
        role="region"
        aria-label={plan.name ? `Deck: ${plan.name}` : "Deck"}
      >
        {body}
        {failed.map((src) => <p key={src} className="pt-deck-missing" data-pt-error="">{`the image ${src} did not load`}</p>)}
      </div>
    </DeckContext.Provider>
  );
}
