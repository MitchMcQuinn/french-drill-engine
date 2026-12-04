"use client";

import { useEffect, useState } from "react";
import { LoadingArrows } from "@/components/LoadingArrows";
import {
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_DECISIONS,
  ROLL_TREE_WAIT_PHASE_MS,
  rollTreeWaitDecisionAt,
} from "@/lib/roll-tree-wait";

/** Spinner + one rotating line of roll decisions while generate is in flight. */
export function RollTreeWaitAnimation({ active = true }: { active?: boolean }) {
  const [index, setIndex] = useState(0);
  const decision = rollTreeWaitDecisionAt(index);

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => {
      setIndex((i) => nextRollTreeWaitIndex(i, ROLL_TREE_WAIT_DECISIONS.length));
    }, ROLL_TREE_WAIT_PHASE_MS);
    return () => window.clearTimeout(timer);
  }, [active, index]);

  useEffect(() => {
    if (active) setIndex(0);
  }, [active]);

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
        key={index}
        data-roll-tree-insight
        className="roll-tree-wait-copy max-w-md text-center text-sm text-zinc-300 leading-snug"
      >
        {decision}
      </p>
    </div>
  );
}
