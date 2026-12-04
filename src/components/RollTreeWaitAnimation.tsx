"use client";

import { useEffect, useState } from "react";
import {
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_LOOP_PAUSE_MS,
  ROLL_TREE_WAIT_PHASE_MS,
  ROLL_TREE_WAIT_PHASES,
  rollTreeWaitPhaseAt,
  type RollTreeWaitPhaseId,
} from "@/lib/roll-tree-wait";

/** Pipeline chips after lookahead (the six rolls + compose). */
const PIPELINE_IDS: RollTreeWaitPhaseId[] = [
  "clause",
  "tense",
  "frame",
  "verb",
  "complement",
  "subject",
  "compose",
];

function phaseIndex(id: RollTreeWaitPhaseId): number {
  return ROLL_TREE_WAIT_PHASES.findIndex((p) => p.id === id);
}

export function RollTreeWaitAnimation({
  active = true,
}: {
  active?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const phase = rollTreeWaitPhaseAt(index);
  const activeIdx = phaseIndex(phase.id);

  useEffect(() => {
    if (!active) return;
    const delay =
      phase.id === "compose" ? ROLL_TREE_WAIT_PHASE_MS + ROLL_TREE_WAIT_LOOP_PAUSE_MS : ROLL_TREE_WAIT_PHASE_MS;
    const timer = window.setTimeout(() => {
      setIndex((i) => nextRollTreeWaitIndex(i, ROLL_TREE_WAIT_PHASES.length));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [active, index, phase.id]);

  useEffect(() => {
    if (active) setIndex(0);
  }, [active]);

  return (
    <div
      data-practice-roll-tree-wait
      data-roll-tree-phase={phase.id}
      className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-4 py-6 sm:px-6 sm:py-8 space-y-5"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="space-y-1.5">
        <p className="text-[11px] font-mono uppercase tracking-widest text-zinc-500">
          Building the next drill
        </p>
        <p
          key={phase.id + "-insight"}
          data-roll-tree-insight
          className="roll-tree-wait-copy text-sm sm:text-base text-zinc-100 leading-snug"
        >
          {phase.insight}
        </p>
        {phase.dependsOn ? (
          <p
            key={phase.id + "-dep"}
            data-roll-tree-depends
            className="roll-tree-wait-copy text-xs text-zinc-500 leading-snug"
          >
            {phase.dependsOn}
          </p>
        ) : null}
      </div>

      {/* Lookahead band */}
      <div
        data-roll-tree-lookahead
        className={`rounded-md border px-3 py-2 text-[11px] font-mono tracking-wide transition-colors duration-300 ${
          phase.id === "lookahead"
            ? "border-yellow-400/50 bg-yellow-400/10 text-yellow-200"
            : activeIdx > phaseIndex("lookahead")
              ? "border-zinc-700 bg-zinc-900/60 text-zinc-400"
              : "border-zinc-800 bg-black/40 text-zinc-600"
        }`}
      >
        <span className="uppercase tracking-wider">Lookahead</span>
        <span className="mx-2 text-zinc-600">·</span>
        <span>feasibility prune before Roll 0</span>
      </div>

      {/* Dependency sketch: clause fans to tense / frame / subject */}
      <svg
        data-roll-tree-svg
        viewBox="0 0 320 72"
        className="w-full h-14 text-zinc-600"
        aria-hidden="true"
      >
        <path
          d="M40 36 H100"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className={edgeClass(activeIdx, phaseIndex("clause"), phaseIndex("tense"))}
        />
        <path
          d="M100 36 C140 36 160 18 200 18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className={edgeClass(activeIdx, phaseIndex("clause"), phaseIndex("frame"))}
        />
        <path
          d="M100 36 C140 36 160 54 200 54"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className={edgeClass(activeIdx, phaseIndex("clause"), phaseIndex("subject"))}
        />
        <path
          d="M200 18 H260"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className={edgeClass(activeIdx, phaseIndex("frame"), phaseIndex("verb"))}
        />
        <circle
          cx="40"
          cy="36"
          r="5"
          className={nodeFill(activeIdx, phaseIndex("clause"))}
        />
        <circle
          cx="100"
          cy="36"
          r="4"
          className={nodeFill(activeIdx, phaseIndex("tense"))}
        />
        <circle
          cx="200"
          cy="18"
          r="4"
          className={nodeFill(activeIdx, phaseIndex("frame"))}
        />
        <circle
          cx="200"
          cy="54"
          r="4"
          className={nodeFill(activeIdx, phaseIndex("subject"))}
        />
        <circle
          cx="260"
          cy="18"
          r="4"
          className={nodeFill(activeIdx, phaseIndex("verb"))}
        />
        <text x="40" y="58" textAnchor="middle" className="fill-zinc-500 text-[8px]">
          Clause
        </text>
        <text x="100" y="58" textAnchor="middle" className="fill-zinc-500 text-[8px]">
          Tense
        </text>
        <text x="200" y="10" textAnchor="middle" className="fill-zinc-500 text-[8px]">
          Frame
        </text>
        <text x="200" y="70" textAnchor="middle" className="fill-zinc-500 text-[8px]">
          Subject
        </text>
        <text x="260" y="10" textAnchor="middle" className="fill-zinc-500 text-[8px]">
          Verb
        </text>
      </svg>

      {/* Stage chips */}
      <ol
        data-roll-tree-pipeline
        className="flex flex-wrap gap-1.5"
      >
        {PIPELINE_IDS.map((id) => {
          const p = ROLL_TREE_WAIT_PHASES.find((x) => x.id === id)!;
          const i = phaseIndex(id);
          const state =
            phase.id === id ? "active" : activeIdx > i ? "done" : "pending";
          return (
            <li
              key={id}
              data-roll-tree-chip={id}
              data-roll-tree-chip-state={state}
              className={`rounded-md border px-2 py-1 text-[10px] font-mono uppercase tracking-wider transition-colors duration-300 ${
                state === "active"
                  ? "border-yellow-400/60 bg-yellow-400/15 text-yellow-200 roll-tree-chip-active"
                  : state === "done"
                    ? "border-zinc-600 bg-zinc-900 text-zinc-300"
                    : "border-zinc-800 bg-black text-zinc-600"
              }`}
            >
              {p.label}
            </li>
          );
        })}
      </ol>

      <div
        data-roll-tree-progress
        className="h-0.5 w-full overflow-hidden rounded bg-zinc-900"
      >
        <div
          key={phase.id}
          className="roll-tree-wait-bar h-full bg-yellow-400/80"
          style={{ animationDuration: `${ROLL_TREE_WAIT_PHASE_MS}ms` }}
        />
      </div>
    </div>
  );
}

function edgeClass(activeIdx: number, from: number, to: number): string {
  if (activeIdx >= to) return "stroke-yellow-400/70 roll-tree-edge-lit";
  if (activeIdx >= from) return "stroke-zinc-500 roll-tree-edge-pending";
  return "stroke-zinc-800";
}

function nodeFill(activeIdx: number, stageIdx: number): string {
  if (activeIdx === stageIdx) return "fill-yellow-400 roll-tree-node-active";
  if (activeIdx > stageIdx) return "fill-zinc-300";
  return "fill-zinc-700";
}
