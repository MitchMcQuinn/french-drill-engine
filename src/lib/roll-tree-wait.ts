import type { RollResult } from "@/lib/types";

/**
 * Pending line before the server has sampled a roll.
 * Specific picks only appear after `decisionsFromRoll` (real roll data).
 */
export const ROLL_TREE_WAIT_PENDING = "Generating new exercise…" as const;

/** How long each decision line stays visible (ms). */
export const ROLL_TREE_WAIT_PHASE_MS = 1600;

/** Shown after the real roll while the cloze is still being written. */
export const ROLL_TREE_WAIT_COMPOSE = "Writing the cloze and canonical French…" as const;

/**
 * Honest decision lines from the sampled roll. Auxiliary stays generic so we
 * never spoil être vs avoir before the learner sees the prompt.
 */
export function decisionsFromRoll(roll: RollResult): string[] {
  const lines: string[] = [ROLL_TREE_WAIT_PENDING];

  const clause = displayNode(roll.clause_form);
  if (clause) lines.push(`Choosing ${clause}…`);

  const tense = displayNode(roll.tense_mood);
  if (tense) lines.push(`Choosing the ${tense}…`);

  const frame = displayNode(roll.syntactic_frame);
  if (frame) lines.push(`Selecting ${frame}…`);

  const verb = roll.verb.lemma?.trim();
  if (verb) lines.push(`Picking the verb « ${verb} »…`);

  lines.push("Determining the auxiliary…");

  const complement =
    roll.complement_phrase?.trim() ||
    roll.complement_noun?.lemma?.trim() ||
    null;
  if (complement) lines.push(`Matching the complement « ${complement} »…`);

  const subject = roll.subject.lemma?.trim();
  if (subject) lines.push(`Selecting « ${subject} » as the subject…`);

  lines.push(ROLL_TREE_WAIT_COMPOSE);
  return lines;
}

function displayNode(
  node: { lemma?: string; metadata?: Record<string, unknown> } | null | undefined
): string | null {
  const metaLabel =
    typeof node?.metadata?.label === "string" ? node.metadata.label.trim() : "";
  const raw = (metaLabel || node?.lemma || "").trim();
  return raw.length > 0 ? raw : null;
}

export function nextRollTreeWaitIndex(current: number, count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 0;
  // Do not loop past compose — hold on the last line until generate finishes.
  if (current >= count - 1) return current;
  return current + 1;
}

export function rollTreeWaitDecisionAt(index: number, lines: readonly string[]): string {
  if (lines.length === 0) return ROLL_TREE_WAIT_PENDING;
  const i = Math.min(Math.max(0, index), lines.length - 1);
  return lines[i]!;
}

/** @deprecated Prefer decisionsFromRoll / ROLL_TREE_WAIT_PENDING. */
export const ROLL_TREE_WAIT_DECISIONS: readonly string[] = [ROLL_TREE_WAIT_PENDING];
