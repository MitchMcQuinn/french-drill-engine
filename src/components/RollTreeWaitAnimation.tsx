"use client";

import { useEffect, useState } from "react";
import { LoadingArrows } from "@/components/LoadingArrows";
import {
  isRollTreeWaitTerminalIndex,
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_DECISIONS,
  ROLL_TREE_WAIT_PHASE_MS,
  rollTreeWaitDecisionAt,
} from "@/lib/roll-tree-wait";

/** Spinner + rotating generic decision copy while a drill generates. */
export function RollTreeWaitAnimation({ active = true }: { active?: boolean }) {
  const [index, setIndex] = useState(0);
  const decision = rollTreeWaitDecisionAt(index);
  const terminal = isRollTreeWaitTerminalIndex(index);

  useEffect(() => {
    if (!active || terminal) return;
    const timer = window.setTimeout(() => {
      setIndex((i) => nextRollTreeWaitIndex(i, ROLL_TREE_WAIT_DECISIONS.length));
    }, ROLL_TREE_WAIT_PHASE_MS);
    return () => window.clearTimeout(timer);
  }, [active, index, terminal]);

  return (
    <div
      data-practice-roll-tree-wait
      data-roll-tree-phase={index}
      data-roll-tree-terminal={terminal ? "1" : "0"}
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
