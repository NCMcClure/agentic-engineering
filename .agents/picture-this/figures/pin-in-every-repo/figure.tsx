"use client";
// pin-in-every-repo: one design system's versions as holes along a rail, and
// three repos hung from it by a pin. A new version adds a hole and moves no
// pin; an upgrade carries one repo's pin across; and a value that is not the
// system's fails in the repo it was typed in. A repo's button is drawn in the
// shape of the version its pin is in, so what stays the same can be seen.
import type { Model } from "../kit/model";
import { rows } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { mix } from "../kit/flat/geometry";
import { ease, indexOf, lerp, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 700, height: 392 };

const VERSIONS = rows(model, "versions").map((v) => ({ tag: String(v.tag), radius: Number(v.radius) }));
const REPOS = rows(model, "repos").map((c) => ({ name: String(c.of), button: String(c.button) }));

const X = [126, 350, 574];
const RAIL_Y = 134;
const CARD = { y: 216, width: 188, height: 150 };
const BUTTON = { width: 104, height: 38 };
const PIN_AT = [126, 350, 382]; // two repos are on the second version, so it has two holes

const r = (v: number) => Math.round(v * 100) / 100;
const sans = (size: number, fill = "var(--pt-ink)", weight = 400) => ({ fontSize: size, fill, fontWeight: weight });

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const at = (id: string) => indexOf(f.tl, id);
  const through = (id: string) => (index < at(id) ? 0 : index > at(id) ? 1 : p);

  const born = ease.out(span(through("release"), 0.04, 0.3));
  const carried = ease.inOut(span(through("upgrade"), 0.08, 0.34));
  const reshaped = ease.inOut(span(through("upgrade"), 0.36, 0.46));
  const typed = ease.out(span(through("stray"), 0.06, 0.2)) * (1 - ease.out(span(through("fixed"), 0.08, 0.24)));
  const failed = ease.out(span(through("stray"), 0.28, 0.4)) * (1 - ease.out(span(through("fixed"), 0.28, 0.4)));
  const newNow = f.on("release"), upNow = f.on("upgrade"), strayNow = f.on("stray", "fixed"), pinsNow = f.on("pinned"), fixedNow = f.on("fixed");

  return (
    <g opacity={f.present}>
      {/* The system: what each version ships, over the rail its holes are in */}
      <text className="pt-label" x={32} y={26} style={{ fontSize: 13 }}>Your design system</text>
      <rect x={32} y={RAIL_Y - 12} width={636} height={24} rx={12} style={{ fill: "var(--pt-top)", stroke: "var(--pt-line)", strokeWidth: 1.5 }} />
      {VERSIONS.map((v, i) => {
        const here = i === 2 ? born : 1, now = i === 2 ? newNow : 0;
        if (here <= 0) return null;
        return (
          <g key={v.tag} opacity={r(here)}>
            <rect x={X[i] - 12} y={56} width={76} height={32} rx={Math.min(16, v.radius)} style={{ fill: now > 0 ? mix("var(--pt-accent-soft)", "var(--pt-right)", now) : "var(--pt-right)", stroke: now > 0 ? mix("var(--pt-accent)", "var(--pt-ink-2)", now) : "var(--pt-ink-2)", strokeWidth: 1.5 }} />
            <text className="pt-num" x={X[i] - 24} y={78} textAnchor="end" style={{ fontSize: 17, fill: now > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink)" }}>{v.tag}</text>
            <line x1={X[i]} x2={X[i]} y1={94} y2={RAIL_Y - 12} style={{ stroke: "var(--pt-line-2)", strokeWidth: 1.5 }} />
            {(i === 1 ? [PIN_AT[1], PIN_AT[2]] : [X[i]]).map((x) => <circle key={x} cx={x} cy={RAIL_Y} r={7} style={{ fill: "var(--pt-right)", stroke: "var(--pt-ink-3)", strokeWidth: 1 }} />)}
          </g>
        );
      })}

      {/* The repos, each hung from its pin */}
      {REPOS.map((repo, i) => {
        const site = i === 2, shop = i === 0;
        const pinX = site ? lerp(PIN_AT[2], X[2], carried) : PIN_AT[i];
        const pinY = RAIL_Y - (site ? 30 * Math.sin(Math.PI * carried) : 0);
        const now = site ? upNow : 0, wrong = shop ? typed : 0, bad = shop ? failed : 0;
        const radius = i === 0 ? VERSIONS[0].radius : site ? lerp(VERSIONS[1].radius, VERSIONS[2].radius, reshaped) : VERSIONS[1].radius;
        const pinHot = Math.max(now, pinsNow), hot = Math.max(now, shop ? Math.max(strayNow * bad, fixedNow) : 0);
        const edge = hot > 0 ? mix("var(--pt-accent)", "var(--pt-ink-2)", hot) : "var(--pt-ink-2)";
        const string = pinHot > 0 ? mix("var(--pt-accent)", "var(--pt-ink-2)", pinHot) : "var(--pt-ink-2)";
        return (
          <g key={repo.name}>
            <line x1={r(pinX)} y1={r(pinY)} x2={X[i]} y2={CARD.y} style={{ stroke: string, strokeWidth: 2 }} />
            <circle cx={r(pinX)} cy={r(pinY)} r={8} style={{ fill: pinHot > 0 ? mix("var(--pt-accent)", "var(--pt-ink)", pinHot) : "var(--pt-ink)", stroke: "var(--pt-bg)", strokeWidth: 2 }} />
            <rect x={X[i] - CARD.width / 2} y={CARD.y} width={CARD.width} height={CARD.height} rx={8} style={{ fill: "var(--pt-top)", stroke: edge, strokeWidth: 1.5 }} />
            <text className="pt-label-sub" x={X[i] - CARD.width / 2 + 16} y={CARD.y + 28} style={sans(17, "var(--pt-ink)", 600)}>{repo.name}</text>
            <text className="pt-num" x={X[i] + CARD.width / 2 - 16} y={CARD.y + 28} textAnchor="end" style={{ fontSize: 14, fill: now > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink-2)" }}>
              pin {site ? (carried > 0.95 ? VERSIONS[2].tag : VERSIONS[1].tag) : VERSIONS[i].tag}
            </text>
            <rect x={X[i] - BUTTON.width / 2} y={CARD.y + 48} width={BUTTON.width} height={BUTTON.height} rx={r(radius)} style={{ fill: wrong > 0 ? mix("var(--pt-accent)", "var(--pt-ink)", wrong) : "var(--pt-ink)" }} />
            <text className="pt-label-sub" x={X[i]} y={CARD.y + 73} textAnchor="middle" style={sans(16, "var(--pt-bg)", 600)}>{repo.button}</text>
            <text className="pt-label-sub" x={X[i]} y={CARD.y + 126} textAnchor="middle" style={sans(15, bad > 0.5 || (shop && fixedNow > 0.5) ? "var(--pt-accent-ink)" : "var(--pt-ink-2)", bad > 0.5 ? 600 : 400)}>
              {bad > 0.5 ? "check fails: #ff6600" : "check passes"}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export default function Figure(props: StageProps) {
  return (
    <Stage model={model} viewBox={VIEW} {...props}>
      <Scene />
    </Stage>
  );
}
