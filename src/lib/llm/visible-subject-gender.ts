import {
  getClauseCode,
  getSubjectMeta,
  getTenseCode,
} from "@/lib/engine/constraints";
import { surfaceContainsPhrase } from "@/lib/llm/visible-complement";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

const GENDER_AMBIGUOUS_PRONOUNS = new Set(["je", "tu", "nous", "vous", "on"]);

const COMPOUND_TENSES = new Set(["passe_compose", "plus_que_parfait", "infinitif_passe"]);

const GENDER_TAG_RE = /[\[(]\s*[MF]\s*\/\s*(?:sg|pl)\s*[\])]/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripSubjectGenderTags(text: string): string {
  return text
    .replace(/\s*[\[(]\s*[MF]\s*\/\s*(?:sg|pl)\s*[\])]/gi, "")
    .replace(
      /\s*\((?:f(?:é|e)minin(?:e)?|masculin(?:e)?|feminine|masculine)\s+(?:pluriel(?:le)?s?|plurals?|singulier(?:e)?s?|singulars?)\s*\)/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
}

export function formatSubjectGenderTag(gender: "M" | "F", number: "sg" | "pl"): string {
  return `[${gender}/${number}]`;
}

function subjectLemmaSurface(roll: RollResult): string {
  return roll.subject.lemma.replace(/\s*\(impersonnel\)\s*/gi, "").trim();
}

function isGenderAmbiguousPronoun(lemma: string, pronoun: string): boolean {
  const p = pronoun.trim().toLowerCase();
  const s = lemma.replace(/\s*\(impersonnel\)\s*/gi, "").trim().toLowerCase();
  return GENDER_AMBIGUOUS_PRONOUNS.has(p) || GENDER_AMBIGUOUS_PRONOUNS.has(s);
}

/** Être + compound tense: the participle agrees with the grammatical subject. */
export function subjectParticipleAgreementRequired(roll: RollResult): boolean {
  if (!COMPOUND_TENSES.has(getTenseCode(roll.tense_mood))) return false;
  if (getClauseCode(roll.clause_form) === "passive") return false;
  return roll.locked_auxiliary === "être";
}

export function subjectGenderCue(roll: RollResult): string | null {
  if (!subjectParticipleAgreementRequired(roll)) return null;
  const meta = getSubjectMeta(roll.subject);
  if (!isGenderAmbiguousPronoun(subjectLemmaSurface(roll), meta.pronoun)) return null;
  return formatSubjectGenderTag(meta.gender, meta.number);
}

export function subjectPromptSurface(roll: RollResult): string {
  const surface = subjectLemmaSurface(roll);
  const cue = subjectGenderCue(roll);
  return cue ? `${surface} ${cue}` : surface;
}

export function subjectGenderCaption(roll: RollResult): string | null {
  const cue = subjectGenderCue(roll);
  if (!cue) return null;
  const meta = getSubjectMeta(roll.subject);
  const gender = meta.gender === "F" ? "feminine" : "masculine";
  const number = meta.number === "pl" ? "plural" : "singular";
  const pronoun = meta.pronoun.charAt(0).toUpperCase() + meta.pronoun.slice(1);
  return `${pronoun} is ${gender} ${number} — agree the past participle.`;
}

function clozeUsesAmbiguousPronoun(text: string, roll: RollResult): boolean {
  const meta = getSubjectMeta(roll.subject);
  return (
    surfaceContainsPhrase(text, meta.pronoun) ||
    surfaceContainsPhrase(text, subjectLemmaSurface(roll))
  );
}

/** Chip / caption on the Practice Line 1 card — only if the cloze still uses the pronoun. */
export function practicePromptGenderCaption(
  prompt: PromptRenderOutput,
  roll: RollResult
): string | null {
  if (!clozeUsesAmbiguousPronoun(prompt.line1_prompt, roll)) return null;
  return subjectGenderCaption(roll);
}

export function practicePromptGenderChip(
  prompt: PromptRenderOutput,
  roll: RollResult
): string | null {
  if (!subjectGenderCue(roll)) return null;
  if (!clozeUsesAmbiguousPronoun(prompt.line1_prompt, roll)) return null;
  return subjectPromptSurface(roll);
}

function genderProsePattern(gender: "M" | "F", number: "sg" | "pl"): RegExp {
  const g =
    gender === "F"
      ? "(?:f(?:e|é)minin(?:e)?|feminine)"
      : "(?:masculin(?:e)?|masculine)";
  const n = number === "pl" ? "(?:pluriel(?:le)?s?|plurals?)" : "(?:singulier(?:e)?s?|singulars?)";
  return new RegExp(`\\b${g}\\s+${n}\\b`, "i");
}

export function lineContainsSubjectGenderCue(text: string, roll: RollResult): boolean {
  const cue = subjectGenderCue(roll);
  if (!cue) return true;
  const meta = getSubjectMeta(roll.subject);
  if (GENDER_TAG_RE.test(text)) {
    const tagged = new RegExp(
      `[\\[(]\\s*${meta.gender}\\s*/\\s*${meta.number}\\s*[\\])]`,
      "i"
    );
    if (tagged.test(text)) return true;
  }
  if (genderProsePattern(meta.gender, meta.number).test(text)) return true;
  if (meta.gender === "F" && meta.number === "pl" && /\bf\.?\s*pl\.?\b/i.test(text)) {
    return true;
  }
  if (!surfaceContainsPhrase(text, meta.pronoun) && !surfaceContainsPhrase(text, subjectLemmaSurface(roll))) {
    // Gemini (or a writer) swapped in a named NP whose gender is visible.
    return true;
  }
  return false;
}

function insertCueAfterFirstPronoun(text: string, pronoun: string, cue: string): string {
  const pattern = new RegExp(
    `(^|[^A-Za-zÀ-ÿ'])(${escapeRegExp(pronoun)})(?=[^A-Za-zÀ-ÿ']|$)`,
    "i"
  );
  const match = pattern.exec(text);
  if (!match) return text;
  const insertAt = match.index + match[1].length + match[2].length;
  const after = text.slice(insertAt);
  if (/^\s*[\[(]/.test(after)) return text;
  return `${text.slice(0, insertAt)} ${cue}${after}`;
}

/**
 * Novice-test drill 3 hid Vous [F/pl] in Grammar Breakdown while the cloze
 * only showed "Vous". If subject-participle agreement is required, mark the
 * gender/number on the Practice Line 1 prompt. Canonicals stay untagged.
 */
export function ensureSubjectGenderVisible(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  const cue = subjectGenderCue(roll);
  if (!cue) return prompt;
  if (lineContainsSubjectGenderCue(prompt.line1_prompt, roll)) return prompt;

  const pronoun = getSubjectMeta(roll.subject).pronoun;
  const nextLine1 = insertCueAfterFirstPronoun(prompt.line1_prompt, pronoun, cue);
  if (nextLine1 === prompt.line1_prompt) return prompt;

  return {
    ...prompt,
    line1_prompt: nextLine1,
  };
}
