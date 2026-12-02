import { getFrameCode, getNounMeta } from "@/lib/engine/constraints";
import { indefiniteArticleForNoun } from "@/lib/engine/naturalness";
import { surfaceContainsPhrase } from "@/lib/llm/visible-complement";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

/** Mapping label for Hint and post-grade feedback — not the Line 2 prompt. */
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

function stripIndefiniteSolutionFromInstruction(instruction: string): string {
  return instruction
    .replace(/\s*\(?\s*indefinite\s+un\s*\/\s*une\s*[→\-–—]\s*en\.?\s*\)?\.?/gi, "")
    .replace(/\s*\(?\s*ind[eé]fini(?:e|s|es)?\s+un\s*\/\s*une\s*[→\-–—]\s*en\.?\s*\)?\.?/gi, "")
    .replace(/\s*Use en, not le\/la\.?/gi, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+\./g, ".")
    .trim();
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
 * Keep the countable numeral on the canonical (Tu en as descendu une).
 * Do not print the un/une → en mapping on the Line 2 prompt — that names the answer.
 */
export function ensureIndefiniteCodCue(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  const line2_instruction = stripIndefiniteSolutionFromInstruction(prompt.line2_instruction);
  let expected_line2_canonical = prompt.expected_line2_canonical;

  if (isTransitiveIndefiniteCod(roll)) {
    const article = indefiniteCodNumeral(roll);
    if (
      article &&
      surfaceContainsPhrase(expected_line2_canonical, "en") &&
      !line2AlreadyKeepsNumeral(expected_line2_canonical, roll, article)
    ) {
      expected_line2_canonical = appendNumeralToCanonical(expected_line2_canonical, article);
    }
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
