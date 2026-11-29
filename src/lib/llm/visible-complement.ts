import { getClauseCode, getNounMeta } from "@/lib/engine/constraints";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

/**
 * Makes sure rolled complement NPs (e.g. "sa valise") stay visible in the
 * Line 1 cloze. Gemini often writes the object only into expected_line1_canonical
 * while blanking a labile verb as if it were intransitive.
 */

export function normalizeFrenchSurface(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘‛`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function surfaceContainsPhrase(haystack: string, needle: string): boolean {
  const h = normalizeFrenchSurface(haystack);
  const n = normalizeFrenchSurface(needle);
  if (!n) return true;
  const pattern = new RegExp(`(^|[^a-z0-9'])${escapeRegExp(n)}($|[^a-z0-9'])`, "i");
  return pattern.test(h);
}

export function requiredComplementCue(roll: RollResult): string | null {
  const phrase = roll.complement_phrase?.trim();
  return phrase ? phrase : null;
}

export function lineContainsRequiredComplement(text: string, roll: RollResult): boolean {
  const phrase = requiredComplementCue(roll);
  if (!phrase) return true;
  if (surfaceContainsPhrase(text, phrase)) return true;
  if (roll.complement_noun) {
    if (surfaceContainsPhrase(text, roll.complement_noun.lemma)) return true;
    const plural = getNounMeta(roll.complement_noun).plural_form;
    if (plural && surfaceContainsPhrase(text, plural)) return true;
  }
  return false;
}

const LOCATIVE_TAIL =
  /\s+((?:de|du|des|d'|d’|à|au|aux|dans|sur|par|chez|en|vers|sous|entre|devant|derrière|avec)\s+[\s\S]*)$/i;

function tidyInsertedFrench(value: string): string {
  return value
    .replace(/\s+,/g, ",")
    .replace(/\s+\./g, ".")
    .replace(/\s+!/g, " !")
    .replace(/\s+\?/g, " ?")
    .replace(/[ \t]+/g, " ")
    .replace(/ \n/g, "\n")
    .trimEnd();
}

function insertAfterLastBlank(text: string, complement: string): string {
  const re = /_{2,}/g;
  let last: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    last = match;
  }
  if (!last) return text;

  const insertAt = last.index + last[0].length;
  const before = text.slice(0, insertAt);
  const after = text.slice(insertAt);
  const spacer = /\s$/.test(before) ? "" : " ";
  const afterPart = after === "" || /^\s/.test(after) || /^\s*[,.!?;:]/.test(after) ? after : ` ${after.trimStart()}`;
  return tidyInsertedFrench(`${before}${spacer}${complement}${afterPart}`);
}

function insertBeforeLocativeOrEnd(text: string, complement: string): string {
  const trimmed = text.trimEnd();
  const punctMatch = trimmed.match(/([.!?]+)$/);
  const punct = punctMatch ? punctMatch[1] : "";
  const withoutPunct = punct ? trimmed.slice(0, -punct.length).trimEnd() : trimmed;
  const locative = withoutPunct.match(LOCATIVE_TAIL);
  if (locative && locative.index !== undefined && locative.index > 0) {
    const head = withoutPunct.slice(0, locative.index).trimEnd();
    const tail = locative[1].trim();
    return tidyInsertedFrench(`${head} ${complement} ${tail}${punct}`);
  }
  return tidyInsertedFrench(`${withoutPunct} ${complement}${punct}`);
}

export function insertComplementCue(
  text: string,
  complement: string,
  options?: { asSubject?: boolean }
): string {
  const cue = complement.trim();
  if (!cue) return text;

  if (options?.asSubject) {
    const cap = cue.charAt(0).toUpperCase() + cue.slice(1);
    const trimmed = text.trim();
    if (!trimmed) return `${cap}.`;
    return tidyInsertedFrench(`${cap} ${trimmed}`);
  }

  if (/_{2,}/.test(text)) {
    return insertAfterLastBlank(text, cue);
  }
  return insertBeforeLocativeOrEnd(text, cue);
}

export function ensureRequiredComplementVisible(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  const cue = requiredComplementCue(roll);
  if (!cue) return prompt;

  const asSubject = getClauseCode(roll.clause_form) === "passive";
  let line1Prompt = prompt.line1_prompt;
  let expectedLine1 = prompt.expected_line1_canonical;

  if (!lineContainsRequiredComplement(line1Prompt, roll)) {
    line1Prompt = insertComplementCue(line1Prompt, cue, { asSubject });
  }
  if (!lineContainsRequiredComplement(expectedLine1, roll)) {
    expectedLine1 = insertComplementCue(expectedLine1, cue, { asSubject });
  }

  return {
    ...prompt,
    line1_prompt: line1Prompt,
    expected_line1_canonical: expectedLine1,
  };
}
