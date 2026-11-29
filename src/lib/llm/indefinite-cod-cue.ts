import { getFrameCode, getNounMeta } from "@/lib/engine/constraints";
import { indefiniteArticleForNoun } from "@/lib/engine/naturalness";
import { surfaceContainsPhrase } from "@/lib/llm/visible-complement";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

/** Visible Line 2 mapping — the prompt cue an A2 needs for une clé → en. */
export const INDEFINITE_COD_CUE = "indefinite un/une → en";

export function isTransitiveIndefiniteCod(
  roll: Pick<RollResult, "determiner_mode" | "syntactic_frame">
): boolean {
  const frame = getFrameCode(roll.syntactic_frame);
  if (frame !== "labile_transitive" && frame !== "standard_transitive") return false;
  return roll.determiner_mode === "indefinite";
}

export function indefiniteCodNumeral(
  roll: Pick<RollResult, "determiner_mode" | "syntactic_frame" | "complement_noun">
): "un" | "une" | null {
  if (!isTransitiveIndefiniteCod(roll) || !roll.complement_noun) return null;
  const article = indefiniteArticleForNoun(roll.complement_noun);
  if (article === "un" || article === "une") return article;
  return null;
}

export function lineContainsIndefiniteCodCue(text: string): boolean {
  const folded = text.replace(/[–—]/g, "→").replace(/\s+/g, " ");
  if (/indefinite\s+un\s*\/\s*une\s*→\s*en/i.test(folded)) return true;
  if (/ind[eé]fini(?:e|s|es)?\s+un\s*\/\s*une\s*→\s*en/i.test(folded)) return true;
  return false;
}

export function practicePromptIndefiniteCaption(
  roll: Pick<RollResult, "determiner_mode" | "syntactic_frame" | "complement_phrase">
): string | null {
  if (!isTransitiveIndefiniteCod(roll)) return null;
  const phrase = roll.complement_phrase?.trim();
  if (phrase) {
    return `${INDEFINITE_COD_CUE} — « ${phrase} » is an indefinite COD, not a prepositional object. Use en, not le/la.`;
  }
  return `${INDEFINITE_COD_CUE} — not the COD pronoun le/la.`;
}

function appendCueToInstruction(instruction: string): string {
  const trimmed = instruction.trim();
  if (!trimmed) return `${INDEFINITE_COD_CUE}.`;
  const spacer = /[.!?…]$/.test(trimmed) ? " " : ". ";
  return `${trimmed}${spacer}${INDEFINITE_COD_CUE}.`;
}

function line2AlreadyKeepsNumeral(canonical: string, roll: RollResult, article: "un" | "une"): boolean {
  if (!surfaceContainsPhrase(canonical, article)) return false;
  const noun = roll.complement_noun;
  if (!noun) return true;
  if (surfaceContainsPhrase(canonical, noun.lemma)) return false;
  const plural = getNounMeta(noun).plural_form;
  if (plural && surfaceContainsPhrase(canonical, plural)) return false;
  return true;
}

function appendNumeralToCanonical(canonical: string, article: "un" | "une"): string {
  const trimmed = canonical.trim();
  const match = trimmed.match(/^(.*?)([.!?…]+)?\s*$/);
  const body = (match?.[1] ?? trimmed).trimEnd();
  const punct = match?.[2] ?? ".";
  return `${body} ${article}${punct}`;
}

/**
 * Novice-test-2 drill 3 hid the indefinite → en mapping behind Hint, so an A2
 * who learned COD → le/la used la for une clé. Put the mapping on Line 2, and
 * keep the countable numeral on the canonical (Tu en as descendu une).
 */
export function ensureIndefiniteCodCue(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  if (!isTransitiveIndefiniteCod(roll)) return prompt;

  let line2_instruction = prompt.line2_instruction;
  if (!lineContainsIndefiniteCodCue(line2_instruction)) {
    line2_instruction = appendCueToInstruction(line2_instruction);
  }

  let expected_line2_canonical = prompt.expected_line2_canonical;
  const article = indefiniteCodNumeral(roll);
  if (
    article &&
    surfaceContainsPhrase(expected_line2_canonical, "en") &&
    !line2AlreadyKeepsNumeral(expected_line2_canonical, roll, article)
  ) {
    expected_line2_canonical = appendNumeralToCanonical(expected_line2_canonical, article);
  }

  if (
    line2_instruction === prompt.line2_instruction &&
    expected_line2_canonical === prompt.expected_line2_canonical
  ) {
    return prompt;
  }

  return {
    ...prompt,
    line2_instruction,
    expected_line2_canonical,
  };
}
