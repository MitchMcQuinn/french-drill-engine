/**
 * Illustrative walkthrough of executeSixStageRoll + prompt compose.
 * Used while /api/drill/generate is in flight — not live telemetry.
 */

export type RollTreeWaitPhaseId =
  | "lookahead"
  | "clause"
  | "tense"
  | "frame"
  | "verb"
  | "complement"
  | "subject"
  | "compose";

export interface RollTreeWaitPhase {
  id: RollTreeWaitPhaseId;
  /** Short chip label in the pipeline. */
  label: string;
  /** One-line insight into what the engine is doing. */
  insight: string;
  /** Optional dependency hint under the insight. */
  dependsOn?: string;
}

export const ROLL_TREE_WAIT_PHASES: readonly RollTreeWaitPhase[] = [
  {
    id: "lookahead",
    label: "Lookahead",
    insight: "Pruning clause forms that cannot finish a full drill…",
    dependsOn: "Needs a surviving tense, frame (+ verb + noun), and subject",
  },
  {
    id: "clause",
    label: "Clause",
    insight: "Sampling the clause form / transformation…",
    dependsOn: "Roll 0 — roots tense, frame, and subject",
  },
  {
    id: "tense",
    label: "Tense",
    insight: "Choosing tense & mood for that clause…",
    dependsOn: "Depends on clause (e.g. imperative → impératif only)",
  },
  {
    id: "frame",
    label: "Frame",
    insight: "Picking a syntactic frame that still has a verb + noun…",
    dependsOn: "Depends on clause (passive / impersonal / core rules)",
  },
  {
    id: "verb",
    label: "Verb",
    insight: "Sampling the verb and locking auxiliary / preposition…",
    dependsOn: "Depends on frame + clause valency",
  },
  {
    id: "complement",
    label: "Complement",
    insight: "Matching a complement noun, article, and modifiers…",
    dependsOn: "Semantic tags from the verb + frame",
  },
  {
    id: "subject",
    label: "Subject",
    insight: "Selecting a subject that fits the clause…",
    dependsOn: "Depends on clause (imperative persons / impersonal il)",
  },
  {
    id: "compose",
    label: "Compose",
    insight: "Writing the cloze and canonical French…",
    dependsOn: "Prompt render · naturalness · polarity checks",
  },
] as const;

/** How long each phase stays active before advancing (ms). */
export const ROLL_TREE_WAIT_PHASE_MS = 1100;

/** After the last phase, linger then loop from lookahead. */
export const ROLL_TREE_WAIT_LOOP_PAUSE_MS = 700;

export function nextRollTreeWaitIndex(current: number, phaseCount: number): number {
  if (phaseCount <= 0) return 0;
  return (current + 1) % phaseCount;
}

export function rollTreeWaitPhaseAt(index: number): RollTreeWaitPhase {
  const i = ((index % ROLL_TREE_WAIT_PHASES.length) + ROLL_TREE_WAIT_PHASES.length) %
    ROLL_TREE_WAIT_PHASES.length;
  return ROLL_TREE_WAIT_PHASES[i]!;
}
