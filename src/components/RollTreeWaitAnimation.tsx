"use client";

import { useEffect, useState } from "react";
import { LoadingArrows } from "@/components/LoadingArrows";
import {
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_PENDING,
  ROLL_TREE_WAIT_PHASE_MS,
  rollTreeWaitDecisionAt,
} from "@/lib/roll-tree-wait";

/** Spinner + rotating decision line. Pass real `decisions` from the roll when known. */
export function RollTreeWaitAnimation({
  active = true,
  decisions,
}: {
  active?: boolean;
  /** When set, cycle these honest lines; otherwise stay on the pending opener. */
  decisions?: readonly string[] | null;
}) {
  const lines = decisions && decisions.length > 0 ? decisions : [ROLL_TREE_WAIT_PENDING];
  const [index, setIndex] = useState(0);
  const decision = rollTreeWaitDecisionAt(index, lines);

  useEffect(() => {
    setIndex(0);
  }, [decisions]);

  useEffect(() => {
    if (!active || lines.length <= 1) return;
    if (index >= lines.length - 1) return;
    const timer = window.setTimeout(() => {
      setIndex((i) => nextRollTreeWaitIndex(i, lines.length));
    }, ROLL_TREE_WAIT_PHASE_MS);
    return () => window.clearTimeout(timer);
  }, [active, index, lines.length]);

  return (
    <div
      data-practice-roll-tree-wait
      data-roll-tree-phase={index}
      className="flex min-h-[40vh] flex-col items-center justify-center gap-5 px-4 py-10"
      aria-live="polite"
      aria-busy="true"
    >
      <LoadingArrows className="h-14 w-14" />
      <p
        key={`${index}-${decision}`}
        data-roll-tree-insight
        className="roll-tree-wait-copy max-w-md text-center text-sm text-zinc-300 leading-snug"
      >
        {decision}
      </p>
    </div>
  );
}
