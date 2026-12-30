"use client";
// footprints-on-the-repo: the repo as a floor plan, a room per folder and the
// test database as a room of its own. Card 12 has taken two rooms. Each
// waiting card walks into the room its files are in, and it is plain which
// rooms are free.
import type { Model } from "../kit/model";
import { Stage, useFigure } from "../kit/stage";
import type { StageProps } from "../kit/stage";
import { Elbow } from "../kit/flat/connect";
import { mix } from "../kit/flat/geometry";
import type { Box, P2 } from "../kit/flat/geometry";
import { ease, indexOf, span } from "../kit/timeline";
import data from "./model.json";

const model = data as Model;
const VIEW = { x: 0, y: 0, width: 560, height: 446 };
const TOP = 268, LOW = 290, SIDE = [10, 194, 378] as const, WIDE = 172;
const room = (column: 0 | 1 | 2, low = false): Box => ({ x: SIDE[column], y: low ? LOW : 10, width: WIDE, height: low ? 146 : TOP });
const ROOM: Record<string, Box> = {
  "src/export/": room(0),
  "test database": room(1),
  "src/orders/": room(2),
  "src/mail/": room(0, true),
  "src/header/": room(1, true),
  "src/search/": room(2, true),
};
const CW = 150, CH = 60;
const word = { fontSize: 18, letterSpacing: 0 } as const;

function Card({ at, title, says, here, accent, held }: { at: P2; title: string; says: string; here: number; accent: number; held?: boolean }) {
  if (here <= 0) return null;
  const line = mix("var(--pt-accent)", "var(--pt-line)", accent);
  return (
    <g opacity={here} transform={`translate(0 ${Math.round((1 - here) * -18)})`}>
      <rect className="pt-panel" x={at[0]} y={at[1]} width={CW} height={CH} rx={7} style={{ stroke: line, strokeWidth: 1.5 + accent, strokeDasharray: held ? "6 5" : undefined }} />
      <g style={{ ["--pt-halo" as string]: "var(--pt-top)" }}>
        <text className="pt-label pt-label-sub" x={at[0] + 9} y={at[1] + 25} style={{ ...word, fontWeight: 650, fill: "var(--pt-ink)" }}>{title}</text>
        <text className="pt-label pt-label-sub" x={at[0] + 9} y={at[1] + 47} style={{ ...word, fill: accent > 0.5 ? "var(--pt-accent-ink)" : "var(--pt-ink-2)" }}>{says}</text>
      </g>
    </g>
  );
}

function Scene() {
  const f = useFigure();
  const { index, p } = f.frame;
  const come = (beat: string, a = 0.04, b = 0.24) => (index < indexOf(f.tl, beat) ? 0 : index === indexOf(f.tl, beat) ? ease.out(span(p, a, b)) : 1);
  const taken = come("running");
  const floor = mix("var(--pt-ink)", "var(--pt-top)", 0.2);
  const e = ROOM["src/export/"], db = ROOM["test database"], o = ROOM["src/orders/"], m = ROOM["src/mail/"];
  const file: Box = { x: e.x + 4, y: e.y + 116, width: e.width - 8, height: 104 };
  const clash = f.on("files"), wait = f.on("result"), lock = f.on("lock");
  const inset = (b: Box) => b.x + (b.width - CW) / 2;
  const drum = db.x + db.width / 2, drumInk = mix("var(--pt-accent)", "var(--pt-line)", lock);
  return (
    <g opacity={f.present}>
      {/* The floor: every room, and what card 12 has taken, through the door between its two. */}
      {Object.entries(ROOM).map(([name, b]) => {
        const his = b === e || b === db;
        return <rect key={name} x={b.x} y={b.y} width={b.width} height={b.height} rx={6} style={{ fill: his ? mix(floor, "var(--pt-top)", taken) : "var(--pt-top)", stroke: "var(--pt-line-2)" }} />;
      })}
      <rect x={e.x + e.width - 1} y={58} width={14} height={40} style={{ fill: mix(floor, "var(--pt-bg)", taken) }} opacity={taken} />
      <path className="pt-edge" d={`M ${e.x + e.width} 58 h 12 M ${e.x + e.width} 98 h 12`} style={{ stroke: "var(--pt-line-2)" }} opacity={taken} />
      {Object.entries(ROOM).map(([name, b]) => {
        const his = b === e || b === db;
        return <text key={name} className="pt-tag" x={b.x + 10} y={b.y + 26} style={{ ...word, fontSize: 19, fill: "var(--pt-ink)", ["--pt-halo" as string]: his ? "transparent" : "var(--pt-top)" }}>{name}</text>;
      })}
      {/* Whose floor it is, said in both rooms it covers. */}
      {[e, db].map((b) => <text key={b.x} className="pt-label pt-label-sub" x={b.x + b.width / 2} y={b.y + b.height - 14} textAnchor="middle" opacity={taken} style={{ ...word, fontWeight: 650, fill: "var(--pt-ink)", ["--pt-halo" as string]: "transparent" }}>taken by 12</text>)}
      {/* The database: a drum, one card at a time. */}
      <g style={{ ["--pt-halo" as string]: "transparent" }}>
        <path className="pt-edge" d={`M ${drum - 36} 74 v 62 a 36 11 0 0 0 72 0 v -62`} style={{ fill: "var(--pt-left)", stroke: drumInk, strokeWidth: 1.5 + lock }} />
        <ellipse className="pt-edge" cx={drum} cy={74} rx={36} ry={11} style={{ fill: "var(--pt-top)", stroke: drumInk, strokeWidth: 1.5 + lock }} />
        <text className="pt-label pt-label-sub" x={drum} y={180} textAnchor="middle" style={{ ...word, fill: "var(--pt-ink)" }}>one card</text>
        <text className="pt-label pt-label-sub" x={drum} y={201} textAnchor="middle" style={{ ...word, fill: "var(--pt-ink)" }}>at a time</text>
      </g>
      {/* The one file two cards would edit: a real thing in the room, so a solid line. */}
      <rect x={file.x} y={file.y} width={file.width} height={file.height} rx={5} style={{ stroke: mix("var(--pt-accent)", "var(--pt-ink-2)", clash), strokeWidth: 1.5, fill: mix("var(--pt-accent-soft)", "transparent", clash) }} opacity={taken} />
      <text className="pt-tag" x={file.x + 9} y={file.y + 25} opacity={taken} style={{ ...word, fill: "var(--pt-ink)", ["--pt-halo" as string]: "transparent" }}>dates.mjs</text>

      <Elbow from={[inset(m), m.y + 76]} to={[inset(e), e.y + 74]} first="h" via={5} progress={come("result", 0.2, 0.4)} accent={wait} dashed head />
      <Elbow from={[inset(o), o.y + 100]} to={[drum + 40, o.y + 100]} progress={come("lock", 0.2, 0.4)} accent={lock} dashed head />

      <Card at={[inset(e), e.y + 44]} title="12 CSV export" says="running" here={taken} accent={f.on("running")} />
      <Card at={[inset(e), file.y + 36]} title="14 Export dates" says="held: same file" here={come("files")} accent={clash} held />
      <Card at={[inset(m), m.y + 46]} title="15 Email export" says="held: needs 12" here={come("result")} accent={wait} held />
      <Card at={[inset(o), o.y + 70]} title="16 Order report" says="held: same lock" here={come("lock")} accent={lock} held />
      <Card at={[inset(ROOM["src/header/"]), m.y + 46]} title="13 Header fix" says="can start" here={come("free")} accent={Math.max(f.on("free"), f.on("set"))} />
      <Card at={[inset(ROOM["src/search/"]), m.y + 46]} title="17 Search box" says="can start" here={come("free", 0.12, 0.34)} accent={Math.max(f.on("free"), f.on("set"))} />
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
