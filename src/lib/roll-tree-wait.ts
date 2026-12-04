/**
 * Generic generate-wait lines. These suggest the kinds of choices the engine
 * makes without mirroring the live roll — so gate rerolls never flash mixed
 * subjects/verbs at the learner. The final line holds until generate finishes.
 */
export const ROLL_TREE_WAIT_DECISIONS = [
  "Generating new exercise…",
  "Selecting the clause form…",
  "Selecting the tense/mood…",
  "Selecting the syntactic frame…",
  "Selecting the verb…",
  "Determining the auxiliary…",
  "Matching a complement…",
  "Selecting the subject…",
  "Writing the cloze and canonical French…",
  "Refining the exercise…",
] as const;

/** How long each decision line stays visible (ms). */
export const ROLL_TREE_WAIT_PHASE_MS = 1600;

/** Advance forward only; hold on the last line (no wrap / repeat). */
export function nextRollTreeWaitIndex(current: number, count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 0;
  if (current >= count - 1) return current;
  return current + 1;
}

export function rollTreeWaitDecisionAt(
  index: number,
  lines: readonly string[] = ROLL_TREE_WAIT_DECISIONS
): string {
  if (lines.length === 0) return "Generating new exercise…";
  const i = Math.min(Math.max(0, index), lines.length - 1);
  return lines[i]!;
}

export function isRollTreeWaitTerminalIndex(
  index: number,
  count: number = ROLL_TREE_WAIT_DECISIONS.length
): boolean {
  return count <= 0 || index >= count - 1;
}
