"use client";
// A picture-this figure on a slide, and a finished film on one. A figure
// plays its own loop while its slide is the one being presented; anywhere
// else (a still, a print, the notes, a slide not yet reached) it is held at
// one frame, so its stage says it is ready and the camera can take it. With
// `beats`, it is held at one beat per reveal step: the slide steps through
// the figure's story. A clip plays muted when presented and shows its poster
// everywhere else.
import type { ComponentType } from "react";
import type { StageProps } from "../stage";
import type { FigureResolver } from "./slide";
import { useDeck, useSlide } from "./slide";

function resolve(figures: FigureResolver | undefined, name: string): ComponentType<StageProps> | null {
  if (!figures) return null;
  if (typeof figures === "function") return figures(name) ?? null;
  return Object.prototype.hasOwnProperty.call(figures, name) ? figures[name] : null;
}

export type EmbedProps = {
  /** The figure's name, found through the deck's `figures`. */
  name?: string;
  /** Or the figure itself: a figure folder's default export. */
  figure?: ComponentType<StageProps>;
  /** The frame it is held at when it is not playing: a beat, and a point in it. Left out, the figure's hero frame. */
  beat?: string;
  at?: number;
  /** One beat per reveal step: step 0 holds the first, step 1 the second, and so on. The figure never plays. */
  beats?: string[];
  /** The figure's own caption and strip. Off on a slide, whose title says the point. */
  captions?: boolean;
  controls?: boolean;
  /** Each part arrives with the beat that first tells it. */
  build?: boolean;
};

export function Embed({ name, figure, beat, at, beats, captions = false, controls = false, build }: EmbedProps) {
  const deck = useDeck();
  const slide = useSlide();
  const Figure = figure ?? (name ? resolve(deck.figures, name) : null);
  if (!Figure) {
    return <div className="pt-deck-missing" data-pt-error="">{name ? `no figure '${name}': the deck's figures do not name it` : "a figure block names no figure"}</div>;
  }
  const playing = deck.live && slide.current && !(beats && beats.length);
  const held = beats && beats.length ? beats[Math.min(slide.step, beats.length - 1)] : beat;
  return (
    <div className="pt-deck-figure" data-pt-figure={name ?? ""}>
      <Figure
        still={!playing}
        beat={playing ? undefined : held}
        at={playing ? undefined : at}
        theme={deck.theme}
        captions={captions}
        controls={controls && playing}
        autoplay={playing}
        build={build}
      />
    </div>
  );
}

export type ClipProps = {
  /** The film: a path in deck.json, mapped to a URL by the deck's `asset`. */
  src: string;
  /** The frame shown when the clip is not playing, and printed. */
  poster?: string;
  /** Words for a reader who cannot see it. */
  label?: string;
  loop?: boolean;
};

export function Clip({ src, poster, label, loop = false }: ClipProps) {
  const deck = useDeck();
  const slide = useSlide();
  const playing = deck.live && slide.current;
  if (playing) {
    return (
      <video
        className="pt-deck-clip"
        src={deck.asset(src)}
        poster={poster ? deck.asset(poster) : undefined}
        muted
        playsInline
        autoPlay
        loop={loop}
        preload="auto"
        aria-label={label}
      />
    );
  }
  if (!poster) return <div className="pt-deck-missing" data-pt-error="">{`the clip ${src} has no poster to show when it is not playing`}</div>;
  return <img className="pt-deck-clip" src={deck.asset(poster)} alt={label ?? ""} decoding="sync" loading="eager" />;
}
