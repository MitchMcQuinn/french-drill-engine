/**
 * Rotating “decision” lines under the Practice generate spinner.
 * Illustrative of the six-stage roll — not live telemetry.
 */

export const ROLL_TREE_WAIT_DECISIONS: readonly string[] = [
  "Checking which clause forms can still finish a full drill…",
  "Choosing a négative clause…",
  "Choosing the passé composé…",
  "Selecting a transitive frame…",
  "Picking the verb « descendre »…",
  "Locking the auxiliary avoir…",
  "Matching the complement « les valises »…",
  "Selecting « Julien » as the subject…",
  "Selecting « Marie » as the subject…",
  "Choosing the indicatif présent…",
  "Picking the verb « être »…",
  "Choosing a locative frame…",
  "Matching the complement « à la gare »…",
  "Writing the cloze and canonical French…",
] as const;

/** How long each decision line stays visible (ms). */
export const ROLL_TREE_WAIT_PHASE_MS = 1600;

export function nextRollTreeWaitIndex(current: number, count: number): number {
  if (count <= 0) return 0;
  return (current + 1) % count;
}

export function rollTreeWaitDecisionAt(index: number): string {
  const n = ROLL_TREE_WAIT_DECISIONS.length;
  const i = ((index % n) + n) % n;
  return ROLL_TREE_WAIT_DECISIONS[i]!;
}
