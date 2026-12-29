"use client";
// The speaker's window: the slide on screen, what the next press shows, what
// to say, the time spent against the time there is, and which slides can go
// if it runs long. It draws what the deck hands it and takes no input of its
// own: the deck owns the keys, the sync with the audience's window, and the
// clock (elapsed whole seconds, read off frame timestamps).
import type { ReactNode } from "react";
import type { DeckPlan } from "./slide";

/** m:ss, or h:mm:ss past the hour. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const ss = String(r).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function Presenter({ plan, index, step, steps, elapsed, current, next, said }: {
  plan: DeckPlan;
  index: number;
  step: number;
  /** The current slide's reveal steps. */
  steps: number;
  /** Whole seconds since the presenter window opened (or was reset with r). */
  elapsed: number;
  /** The current slide, drawn small by the deck. */
  current: ReactNode;
  /** What the next press shows: this slide's next step, or the next slide. Left out at the end. */
  next?: ReactNode;
  /** What to say on this slide. */
  said?: string;
}) {
  const slides = plan.slides;
  const slide = slides[index];
  const budget = typeof plan.minutes === "number" ? plan.minutes * 60 : null;
  // Where the plan says the talk should be by the time this slide starts.
  const due = slides.slice(0, index).reduce((sum, s) => sum + (typeof s.seconds === "number" ? s.seconds : 0), 0);
  const drift = elapsed - due;
  const cuttable = slides.filter((s) => s.cuttable);
  // What could still go: the cuttable slides not yet reached.
  const spare = cuttable.filter((s) => slides.indexOf(s) > index).reduce((sum, s) => sum + (typeof s.seconds === "number" ? s.seconds : 0), 0);
  return (
    <div className="pt-deck-presenter">
      <header className="pt-deck-presenter-bar">
        <p className="pt-deck-presenter-where">{`Slide ${index + 1} of ${slides.length}`}{steps ? ` · step ${step} of ${steps}` : ""}{slide?.cuttable ? <span className="pt-deck-cut-mark">cuttable</span> : null}</p>
        <p className="pt-deck-presenter-clock" aria-live="off">
          <span className="pt-deck-elapsed">{clockText(elapsed)}</span>
          {budget !== null ? <span className="pt-deck-budget">{` of ${clockText(budget)}`}</span> : null}
          {due > 0 || index > 0 ? <span className="pt-deck-drift" data-pt-late={drift > 30 ? "" : undefined}>{drift >= 0 ? ` ${clockText(drift)} behind plan` : ` ${clockText(-drift)} ahead of plan`}</span> : null}
        </p>
      </header>
      <div className="pt-deck-presenter-now">
        <section className="pt-deck-presenter-current" aria-label="On screen">{current}</section>
        <section className="pt-deck-presenter-next" aria-label="Next">
          <p className="pt-deck-presenter-label">Next</p>
          {next ?? <p className="pt-deck-presenter-end">End of the deck</p>}
        </section>
      </div>
      <section className="pt-deck-presenter-said" aria-label="Notes">
        <p className="pt-deck-presenter-label">{`Say${typeof slide?.seconds === "number" ? ` (about ${clockText(slide.seconds)})` : ""}`}</p>
        <p className="pt-deck-said">{said || "No notes for this slide."}</p>
      </section>
      <footer className="pt-deck-presenter-strip" aria-label="Slides">
        <ol>
          {slides.map((s, i) => (
            <li key={s.id} data-pt-current={i === index ? "" : undefined} data-pt-cuttable={s.cuttable ? "" : undefined} data-pt-appendix={s.appendix ? "" : undefined} title={s.title}>{i + 1}</li>
          ))}
        </ol>
        {cuttable.length ? <p className="pt-deck-presenter-spare">{`${clockText(spare)} can be cut from the slides ahead (marked).`}</p> : null}
      </footer>
    </div>
  );
}
