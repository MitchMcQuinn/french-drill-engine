/**
 * Generic generate-wait lines. These suggest the kinds of choices the engine
 * makes without mirroring the live roll — so gate rerolls never flash mixed
 * subjects/verbs at the learner.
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
] as const;

/** How long each decision line stays visible (ms). */
export const ROLL_TREE_WAIT_PHASE_MS = 1600;

export function nextRollTreeWaitIndex(current: number, count: number): number {
  if (count <= 0) return 0;
  return (current + 1) % count;
}

export function rollTreeWaitDecisionAt(
  index: number,
  lines: readonly string[] = ROLL_TREE_WAIT_DECISIONS
): string {
  if (lines.length === 0) return "Generating new exercise…";
  const i = ((index % lines.length) + lines.length) % lines.length;
  return lines[i]!;
}
