import { getClauseCode, getSubjectMeta, getTenseCode } from "@/lib/engine/constraints";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

const IMPERATIVE_PERSONS = new Set(["tu", "nous", "vous"]);

const LEADING_PERSON_CUE_RE = /^\s*\(\s*(tu|nous|vous)\s*\)\s*/i;
const ANY_PERSON_CUE_RE = /\(\s*(tu|nous|vous)\s*\)/gi;

export function isImperativeDrill(roll: RollResult): boolean {
  return (
    getClauseCode(roll.clause_form) === "imperative" ||
    getTenseCode(roll.tense_mood) === "imperatif_present"
  );
}

/** tu / nous / vous — the only persons an imperative can target. */
export function imperativePersonCue(roll: RollResult): string | null {
  if (!isImperativeDrill(roll)) return null;
  const pronoun = getSubjectMeta(roll.subject).pronoun.trim().toLowerCase();
  if (!IMPERATIVE_PERSONS.has(pronoun)) return null;
  return pronoun;
}

export function formatImperativePersonCue(person: string): string {
  return `(${person})`;
}

export function stripImperativePersonCues(text: string): string {
  return text.replace(ANY_PERSON_CUE_RE, " ").replace(/\s+/g, " ").trim();
}

export function lineContainsImperativePersonCue(text: string, roll: RollResult): boolean {
  const person = imperativePersonCue(roll);
  if (!person) return true;
  return new RegExp(`\\(\\s*${person}\\s*\\)`, "i").test(text);
}

function withLeadingPersonCue(text: string, cue: string, person: string): string {
  const trimmed = text.trimStart();
  const leading = LEADING_PERSON_CUE_RE.exec(trimmed);
  if (leading) {
    if (leading[1].toLowerCase() === person) return trimmed;
    return `${cue} ${trimmed.slice(leading[0].length)}`;
  }
  if (new RegExp(`\\(\\s*${person}\\s*\\)`, "i").test(trimmed)) return trimmed;
  return `${cue} ${trimmed}`;
}

/** Chip next to the infinitive so the command person is visible even if the cloze is long. */
export function practicePromptImperativePersonChip(
  prompt: PromptRenderOutput,
  roll: RollResult
): string | null {
  return imperativePersonCue(roll);
}

/**
 * Affirmative commands do not write tu/nous/vous in the sentence. Put that
 * person in parentheses on the cloze so the learner knows which form to use.
 * Canonicals stay untagged.
 */
export function ensureImperativePersonVisible(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  const person = imperativePersonCue(roll);
  if (!person) return prompt;
  const cue = formatImperativePersonCue(person);
  const line1_prompt = withLeadingPersonCue(prompt.line1_prompt, cue, person);
  const expected_line1_canonical = stripImperativePersonCues(prompt.expected_line1_canonical);
  const expected_line2_canonical = stripImperativePersonCues(prompt.expected_line2_canonical);
  if (
    line1_prompt === prompt.line1_prompt &&
    expected_line1_canonical === prompt.expected_line1_canonical &&
    expected_line2_canonical === prompt.expected_line2_canonical
  ) {
    return prompt;
  }
  return {
    ...prompt,
    line1_prompt,
    expected_line1_canonical,
    expected_line2_canonical,
  };
}
