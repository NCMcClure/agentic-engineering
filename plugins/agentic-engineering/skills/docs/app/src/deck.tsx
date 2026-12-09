// The studio's deck page: /deck?name=<deck>. It draws a deck from its
// deck.json with the deck tier's Deck, so a deck needs no React file of its
// own. What it adds to the plan before Deck sees it:
//   - a `figure` block's name is found among the figures the studio lists
//   - bespoke slides from <figures>/decks/<name>/slides/<slide id>.tsx, and an
//     entry, <figures>/decks/<name>/deck.tsx, whose named `slides` and
//     `figures` exports join them (an entry with only a default export is
//     drawn itself, handed the same props Deck would be)
//   - media from <figures>/decks/<name>/media/, through the studio's API
//   - the design pin's token CSS, loaded before the first slide is drawn, and
//     the deck's roles read off it (system-look.mjs), laid under the deck's
//     own look: in a pinned repo a deck starts as the system's, not the kit's
// The query parameters this page reads itself (Deck reads view, slide, step
// and theme from the same query):
//   name      the deck: a folder of .agents/narrative
//   look      a candidate look, <scratch>/looks/<id>.json, merged over look
//   titles=0  every slide's title left off, for a reader who must not be told
import { Component, Suspense, lazy, useEffect, useMemo, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { fontFacesIn, systemRoles, tokensIn } from "./system-look.mjs";

type Entry = { id: string; kind: string; url: string };
type Look = { roles?: Record<string, unknown>; [key: string]: unknown };
type Plan = { name?: string; look?: Look; slides?: { id: string; title?: string; [key: string]: unknown }[]; [key: string]: unknown };
type Served = {
  name: string;
  deck: Plan | null;
  problem: string | null;
  look: Look | null;
  lookProblem: string | null;
  slides: Record<string, string>;
  entry: string | null;
  kit: string;
  tokens: string[];
  notes: string[];
};
type DeckModule = { Deck: ComponentType<Record<string, unknown>> };
type Loaded = { Deck: ComponentType<Record<string, unknown>>; Drawn: ComponentType<Record<string, unknown>> | null; slides: Record<string, ComponentType<unknown>>; figures: Record<string, ComponentType<unknown>>; tokenText: Record<string, string> };

const query = new URLSearchParams(location.search);

/** A candidate look over the deck's own: its keys win, and its roles join the deck's roles. */
export function mergeLook(base: Look | undefined, over: Look | null): Look | undefined {
  if (!over) return base;
  return { ...(base ?? {}), ...over, roles: { ...(base?.roles ?? {}), ...(over.roles ?? {}) } };
}

/**
 * The look a deck is drawn with: the pinned design system's roles (read off
 * its token files, nobody mapping them by hand), then the deck's own look
 * over those, then the candidate's. A repo with no pin has no token text, so
 * its deck starts from the kit's own look.
 */
export function lookFor(deck: Plan, look: Look | null, tokenText: Record<string, string>, dark: boolean): Look | undefined {
  const merged = mergeLook(deck.look, look);
  if (!Object.keys(tokenText).length) return merged;
  const isDark = dark || merged?.dark === true;
  const system = systemRoles(tokensIn(tokenText, { dark: isDark }), { faces: fontFacesIn(tokenText) }) as Record<string, unknown>;
  return { ...(merged ?? {}), roles: { ...system, ...(merged?.roles ?? {}) } };
}

/** The plan as Deck is given it: the look merged over the design system's, and the titles left off when asked. */
export function planFor(deck: Plan, look: Look | null, titles: boolean, tokenText: Record<string, string> = {}, dark = false): Plan {
  const out: Plan = { ...deck, look: lookFor(deck, look, tokenText, dark) };
  if (!titles) out.slides = (deck.slides ?? []).map((s) => ({ ...s, title: "" }));
  return out;
}

class Guard extends Component<{ id: string; children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) { return { error: String((error as Error)?.message ?? error) }; }
  render() {
    if (this.state.error) return <pre className="studio-error" data-pt-error={this.props.id}>{this.props.id}: {this.state.error}</pre>;
    return this.props.children;
  }
}

/** A figure by name, drawn when its module has loaded. One component per name, so a slide keeps it across renders. */
const byName = new Map<string, ComponentType<Record<string, unknown>>>();
function figureNamed(figures: Entry[], name: string): ComponentType<Record<string, unknown>> | null {
  // A figure of the repo first, then a draft, then a fixture, by the last part of its id.
  const entry = figures.find((f) => f.id === name) ?? figures.find((f) => f.id.split("/").pop() === name);
  if (!entry) return null;
  let found = byName.get(entry.url);
  if (!found) {
    const Lazy = lazy(() => import(/* @vite-ignore */ entry.url));
    found = (props: Record<string, unknown>) => (
      <Guard id={entry.id}>
        <Suspense fallback={null}><Lazy {...props} /></Suspense>
      </Guard>
    );
    byName.set(entry.url, found);
  }
  return found;
}

const defaultOf = (mod: Record<string, unknown>) => mod.default as ComponentType<unknown>;

export function DeckPage({ figures }: { figures: Entry[] }) {
  const name = query.get("name") ?? "";
  const look = query.get("look");
  const titles = query.get("titles") !== "0";
  const [served, setServed] = useState<Served | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => fetch(`/api/deck?name=${encodeURIComponent(name)}${look ? `&look=${encodeURIComponent(look)}` : ""}`)
      .then(async (r) => { const body = await r.json(); if (!r.ok) throw new Error(body.error ?? `the studio answered ${r.status}`); return body as Served; })
      .then((body) => { if (live) setServed(body); })
      .catch((e) => { if (live) setFailed(String(e.message ?? e)); });
    load();
    import.meta.hot?.on("pt:changed", load);
    return () => { live = false; import.meta.hot?.off("pt:changed", load); };
  }, [name, look]);

  // The kit, the bespoke slides, the entry and the token CSS, all loaded before the deck is drawn.
  useEffect(() => {
    if (!served?.deck) return;
    let live = true;
    (async () => {
      // The pin's token files, twice: as styles on the page, and as text the system's roles are read from.
      const tokenText: Record<string, string> = {};
      for (const css of served.tokens) {
        await import(/* @vite-ignore */ css);
        tokenText[css] = String(((await import(/* @vite-ignore */ `${css}?raw`)) as { default?: unknown }).default ?? "");
      }
      const kit = (await import(/* @vite-ignore */ served.kit)) as DeckModule;
      const slides: Record<string, ComponentType<unknown>> = {};
      for (const [id, url] of Object.entries(served.slides)) slides[id] = defaultOf(await import(/* @vite-ignore */ url));
      let extra: Record<string, ComponentType<unknown>> = {};
      let Drawn: Loaded["Drawn"] = null;
      if (served.entry) {
        const mod = (await import(/* @vite-ignore */ served.entry)) as Record<string, unknown>;
        if (mod.slides && typeof mod.slides === "object") Object.assign(slides, mod.slides);
        if (mod.figures && typeof mod.figures === "object") extra = mod.figures as Record<string, ComponentType<unknown>>;
        if (!mod.slides && !mod.figures && typeof mod.default === "function") Drawn = mod.default as Loaded["Drawn"];
      }
      if (live) setLoaded({ Deck: kit.Deck, Drawn, slides, figures: extra, tokenText });
    })().catch((e) => { if (live) setFailed(`the deck could not be loaded: ${String(e?.message ?? e)}`); });
    return () => { live = false; };
  }, [served]);

  const plan = useMemo(() => (served?.deck && loaded ? planFor(served.deck, served.look, titles, loaded.tokenText, query.get("theme") === "dark") : null), [served, titles, loaded]);
  // An own key only: "constructor" and "toString" are names every object answers to, and neither is a figure of the deck's.
  const resolve = useMemo(() => (figureName: string) => (loaded && Object.hasOwn(loaded.figures, figureName) ? (loaded.figures[figureName] as ComponentType<Record<string, unknown>>) : null) ?? figureNamed(figures, figureName), [loaded, figures]);
  const asset = useMemo(() => (src: string) => (/^(https?:|data:|blob:)/.test(src) ? src : `/api/deck-media?name=${encodeURIComponent(name)}&src=${encodeURIComponent(src)}`), [name]);

  if (failed) return <pre className="studio-error" data-pt-error={name}>{failed}</pre>;
  if (served?.problem) return <pre className="studio-error" data-pt-error={name}>{name}: {served.problem}</pre>;
  if (served?.lookProblem) return <pre className="studio-error" data-pt-error={name}>{name}: {served.lookProblem}</pre>;
  if (!plan || !loaded) return <div className="studio-wait">loading {name}</div>;
  const Drawn = loaded.Drawn ?? loaded.Deck;
  return (
    <main className="studio-deck" data-pt-studio-deck={name}>
      {/* What the pin could not give, said where a person looks; the camera's views leave it off the picture. */}
      {(query.get("view") ?? "present") === "present" && served?.notes.map((note) => <p key={note} className="studio-note" data-pt-note="">{note}</p>)}
      <Guard id={name}>
        <Drawn plan={plan} figures={resolve} slides={loaded.slides} asset={asset} />
      </Guard>
    </main>
  );
}
