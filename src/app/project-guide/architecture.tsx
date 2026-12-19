"use client";

import { Bot, Box, Cpu, Globe, KeyRound, type LucideIcon } from "lucide-react";
import { useState } from "react";

import type { Messages } from "@/i18n/messages";

import styles from "./architecture.module.css";

type Bounds = [x: number, y: number, width: number, height: number];
type Route = [path: string, labelX: number, labelY: number];

interface NodeProps {
  box: Bounds;
  title: string;
  note: string;
  icon?: LucideIcon;
  kind?: "primary" | "database";
}

function Service({ box: [x, y, w, h], title, note, icon: Icon, kind }: NodeProps) {
  const db = kind === "database";
  const center = !Icon || w < 190;
  const offset = center ? w / 2 : 52;
  const baseline = h / 2 + (db ? 5 : 0);
  return (
    <g transform={`translate(${x} ${y})`} className={kind === "primary" ? styles.primary : styles.node}>
      {db ? (
        <g className={styles.shape}>
          <path d={`M0 10 V${h - 10} a${w / 2} 10 0 0 0 ${w} 0 V10`} />
          <ellipse cx={w / 2} cy={10} rx={w / 2} ry={10} />
        </g>
      ) : (
        <rect className={styles.shape} width={w} height={h} rx={9} />
      )}
      {!center && Icon && <Icon x={18} y={baseline - 11} size={22} strokeWidth={1.7} />}
      <g textAnchor={center ? "middle" : "start"}>
        <text x={offset} y={baseline - 5} className={styles.name}>
          {title}
        </text>
        <text x={offset} y={baseline + 17} className={styles.detail}>
          {note}
        </text>
      </g>
    </g>
  );
}

type Flow = "all" | "build" | "resume" | "play";
type Guide = Messages["projectGuide"];

function SystemMap({ compact, flow, guide }: { compact: boolean; flow: Flow; guide: Guide }) {
  const building = flow === "build";
  const playing = flow === "play";
  const chat = building || flow === "resume";
  const marker = compact ? "arrow-small" : "arrow";
  const edge = (visible: boolean, [d, x, y]: Route, label: string, both = false, vertical = false) => (
    <g className={styles.edge} opacity={flow === "all" || visible ? 1 : 0.16}>
      <path d={d} markerStart={both ? `url(#${marker})` : undefined} markerEnd={`url(#${marker})`} />
      {(flow === "all" || visible) && (
        <text x={x} y={y} textAnchor="middle" writingMode={vertical ? "vertical-rl" : undefined}>
          {label}
        </text>
      )}
    </g>
  );
  return (
    <svg
      className={compact ? styles.compact : styles.wide}
      viewBox={compact ? "0 0 336 657" : "0 0 1080 500"}
      aria-hidden="true"
    >
      <defs>
        <marker
          id={marker}
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={6}
          markerHeight={6}
          orient="auto-start-reverse"
        >
          <path d="M0 0L10 5L0 10L2.5 5Z" fill="var(--route)" />
        </marker>
      </defs>
      <g transform={compact ? "translate(28 126)" : "translate(384 20)"}>
        <rect className={styles.boundary} width={compact ? 288 : 318} height={compact ? 112 : 136} rx={12} />
        <text x={16} y={compact ? 25 : 31} className={styles.name}>
          Vercel Web
        </text>
        <text x={compact ? 272 : 302} y={compact ? 25 : 31} className={styles.muted} textAnchor="end">
          Next.js
        </text>
        <Service
          box={compact ? [10, 36, 120, 66] : [14, 47, 130, 74]}
          title="Go API"
          note={guide.web}
          kind={flow === "resume" ? "primary" : undefined}
        />
        <Service box={compact ? [158, 36, 120, 66] : [174, 47, 130, 74]} title="Node SDK" note={guide.node} />
        <path
          opacity={flow === "all" || building ? 1 : 0.16}
          d={compact ? "M158 69H131" : "M174 84H145"}
          fill="none"
          stroke="var(--route)"
          strokeWidth={1.6}
          markerEnd={`url(#${marker})`}
        />
      </g>
      {edge(true, compact ? ["M96 75V126", 96, 105] : ["M267 82H384", 325, 72], "HTTPS")}
      {edge(true, compact ? ["M248 126V75", 248, 105] : ["M702 53H828", 765, 43], guide.identity)}
      {edge(chat, compact ? ["M28 54H17V323H28", 17, 184] : ["M142 126V244", 213, 188], guide.events, true, compact)}
      {edge(chat, compact ? ["M96 238V290", 96, 268] : ["M445 156V187H326V266H267", 396, 177], guide.session, true)}
      {edge(true, compact ? ["M248 238V290", 248, 268] : ["M702 125H756V164H828", 792, 154], "pgx", true)}
      {edge(
        playing,
        compact ? ["M316 185H326V579H316", 326, 377] : ["M702 94H1057V302H1030", 915, 114],
        guide.issue,
        false,
        compact,
      )}
      {edge(building, compact ? ["M96 366V417", 96, 396] : ["M267 302H384", 326, 292], guide.schedule, true)}
      {edge(building, compact ? ["M248 417V366", 248, 396] : ["M702 262H748V198H828", 786, 189], "Drizzle", true)}
      {edge(building, compact ? ["M248 493V546", 248, 524] : ["M702 305H828", 765, 295], guide.files, true)}
      {edge(building, compact ? ["M96 493V546", 96, 524] : ["M543 346V400", 584, 378], "AI SDK", true)}
      {edge(playing, compact ? ["M248 614V640H4V31H28", 135, 631] : ["M929 341V483H20V84H46", 793, 472], guide.iframe)}
      <Service
        box={compact ? [28, 12, 136, 63] : [46, 43, 221, 83]}
        title={guide.browserTitle}
        note={guide.browser}
        icon={Globe}
      />
      <Service
        box={compact ? [180, 12, 136, 63] : [828, 16, 202, 65]}
        title="Clerk"
        note={guide.clerk}
        icon={KeyRound}
      />
      <g className={styles.node} transform={compact ? "translate(28 290)" : "translate(46 244)"}>
        <rect className={styles.shape} width={compact ? 136 : 221} height={compact ? 76 : 102} rx={9} />
        <g textAnchor="middle" transform={compact ? "translate(68 22)" : "translate(110 32)"}>
          <text className={styles.name}>Trigger.dev</text>
          <text y={compact ? 20 : 24} className={styles.detail}>
            Development
          </text>
          <text y={compact ? 40 : 48} className={styles.detail}>
            gamebox-vercel
          </text>
        </g>
      </g>
      <Service
        box={compact ? [180, 290, 136, 76] : [828, 139, 202, 83]}
        title="Neon Postgres"
        note={guide.neon}
        kind="database"
      />
      <Service
        box={compact ? [28, 417, 288, 76] : [384, 242, 318, 104]}
        title={guide.workerTitle}
        note="game-chat / TypeScript"
        kind={building || flow === "all" ? "primary" : undefined}
        icon={Bot}
      />
      <Service
        box={compact ? [28, 546, 136, 68] : [384, 400, 318, 62]}
        title={guide.modelTitle}
        note="Chat Completions"
        icon={Cpu}
      />
      <Service
        box={compact ? [180, 546, 136, 68] : [828, 266, 202, 75]}
        title="Daytona"
        note={guide.daytona}
        kind={playing ? "primary" : undefined}
        icon={Box}
      />
    </svg>
  );
}

export function Architecture({ guide }: { guide: Guide }) {
  const [flow, setFlow] = useState<Flow>("all");
  const captions = { all: guide.description, build: guide.buildText, resume: guide.resumeText, play: guide.playText };
  return (
    <figure id="architecture" aria-labelledby="architecture-title" className={styles.figure}>
      <div className={styles.controls}>
        <h2 id="architecture-title">{guide.architecture}</h2>
        <div className={styles.choices} role="group" aria-label={guide.paths}>
          {(["all", "build", "resume", "play"] as const).map((item) => (
            <button type="button" key={item} aria-pressed={flow === item} onClick={() => setFlow(item)}>
              {guide[item]}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.plot} role="img" aria-label={guide.mapAlt}>
        <SystemMap compact={false} flow={flow} guide={guide} />
        <SystemMap compact flow={flow} guide={guide} />
      </div>
      <figcaption aria-live="polite">{captions[flow]}</figcaption>
    </figure>
  );
}
