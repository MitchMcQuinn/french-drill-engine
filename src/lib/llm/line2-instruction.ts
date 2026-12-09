import {
  frameRequiresLine2,
  getClauseCode,
  getFrameCode,
  getSubjectMeta,
  getTenseCode,
  isFuturProche,
  isIndicatifPresent,
} from "@/lib/engine/constraints";
import {
  findSubjectSpan,
  foldAccents,
  normToken,
  subjectAliasFromRoll,
  tokenizeFrench,
} from "@/lib/grade-match";
import { leaksTargetCliticDump } from "@/lib/practice-hint";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

/** Graded Line 2 copy is French. Gemini’s “Rewite” is a misspelling of English Rewrite. */
export const REWRITE_VERB = "Réécrivez";
export const REWRITE_VERB_EN = "Rewrite";

const SUBJECT_PRONOUNS = new Set([
  "je",
  "tu",
  "il",
  "elle",
  "on",
  "nous",
  "vous",
  "ils",
  "elles",
]);

const LOCATIVE_FRAMES = new Set([
  "labile_intransitive",
  "standard_intransitive",
  "reflexive_preposition",
  "core_etre",
  "core_aux_etre",
]);

const INDIRECT_FRAMES = new Set(["standard_indirect"]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function subjectLemmaSurface(roll: RollResult): string {
  return roll.subject.lemma.replace(/\s*\(impersonnel\)\s*/gi, "").trim();
}

/** Named NP (Marie, Les voyageuses) as opposed to a subject that is already tu/nous/…. */
export function rolledSubjectIsNamedNp(roll: RollResult): boolean {
  const lemma = subjectLemmaSurface(roll);
  const pronoun = getSubjectMeta(roll.subject).pronoun.trim();
  if (SUBJECT_PRONOUNS.has(lemma.toLowerCase())) return false;
  return foldAccents(lemma.toLowerCase()) !== foldAccents(pronoun.toLowerCase());
}

function skipEstCeQue(tokens: string[]): number {
  const a = normToken(tokens[0] ?? "");
  const b = normToken(tokens[1] ?? "");
  const c = normToken(tokens[2] ?? "");
  if (a === "est-ce" && b === "que") return 2;
  if (a === "est" && b === "ce" && c === "que") return 3;
  return 0;
}

/**
 * True when the Line 2 canonical uses the subject pronoun instead of the
 * named NP — that swap is graded, so the instruction must mention it.
 */
export function canonicalLine2PronominalizesSubject(
  prompt: Pick<PromptRenderOutput, "expected_line2_canonical">,
  roll: RollResult
): boolean {
  if (!rolledSubjectIsNamedNp(roll)) return false;
  const clause = getClauseCode(roll.clause_form);
  const tense = getTenseCode(roll.tense_mood);
  if (clause === "imperative") return false;
  if (tense === "infinitif_passe") return false;

  const alias = subjectAliasFromRoll(roll);
  const tokens = tokenizeFrench(prompt.expected_line2_canonical);
  const span = findSubjectSpan(tokens, skipEstCeQue(tokens), alias);
  if (!span) return clause === "passive";
  return span.form === "pronoun";
}

function isLocativeComplement(roll: RollResult): boolean {
  const frame = getFrameCode(roll.syntactic_frame);
  if (INDIRECT_FRAMES.has(frame)) return true;
  if (LOCATIVE_FRAMES.has(frame)) return true;
  return Boolean(roll.locked_preposition);
}

function quotePhrase(phrase: string): string {
  return `« ${phrase} »`;
}

function complementReplacementTarget(roll: RollResult): string {
  const phrase = roll.complement_phrase?.trim();
  const locative = isLocativeComplement(roll);
  if (phrase) {
    return locative ? `le groupe prépositionnel ${quotePhrase(phrase)}` : quotePhrase(phrase);
  }
  return locative ? "le groupe prépositionnel" : "le complément";
}

export function fixRewriteSpelling(text: string): string {
  return text.replace(/\bRewite\b/g, REWRITE_VERB_EN).replace(/\brewite\b/g, "rewrite");
}

function instructionHasEnglishRewrite(text: string): boolean {
  return /\brewrite\b|\brewite\b/i.test(text);
}

function instructionHasFrenchDirective(text: string): boolean {
  return /\bréécrivez\b|\breécrivez\b|\bremplacez\b|\bpronominalisez\b|\btransformez\b/i.test(
    text
  );
}

/** One language only — learner-facing Line 2 copy is French. */
export function line2InstructionLanguage(
  text: string
): "english" | "french" | "mixed" | "unknown" {
  const english = instructionHasEnglishRewrite(text);
  const french = instructionHasFrenchDirective(text);
  if (english && french) return "mixed";
  if (english) return "english";
  if (french) return "french";
  return "unknown";
}

function stripAllowedMappings(text: string): string {
  return text
    .replace(/indefinite\s+un\s*\/\s*une\s*→\s*en/gi, "")
    .replace(/ind[eé]fini(?:e|s|es)?\s+un\s*\/\s*une\s*→\s*en/gi, "")
    .replace(/partitive\s*→\s*en/gi, "");
}

/**
 * True when Line 2 copy dumps this drill's clitic or subject pronoun as the answer.
 * Mapping labels such as "indefinite un/une → en" are allowed.
 */
export function line2InstructionLeaksAnswer(text: string, roll: RollResult): boolean {
  const stripped = stripAllowedMappings(text);
  const clitics = roll.target_clitics.map((c) => c.toLowerCase().replace(/’/g, "'")).filter(Boolean);

  if (leaksTargetCliticDump(stripped, roll.target_clitics)) return true;
  if (/\btarget\s+clitics?\b/i.test(stripped)) return true;

  for (const clitic of clitics) {
    const escaped = escapeRegExp(clitic);
    if (
      new RegExp(
        `\\b(?:par|with|using|via|by)\\s+['"«]?${escaped}['"»]?\\b(?!\\s+pronom)`,
        "i"
      ).test(stripped)
    ) {
      return true;
    }
    if (new RegExp(`\\([^)]*\\b${escaped}\\b[^)]*\\)`, "i").test(stripped)) return true;
    if (new RegExp(`['"«]\\s*${escaped}\\s*['"»]`, "i").test(stripped)) return true;
  }

  if (rolledSubjectIsNamedNp(roll)) {
    const pronoun = getSubjectMeta(roll.subject).pronoun.trim();
    const escaped = escapeRegExp(pronoun);
    if (new RegExp(`\\b(?:with|using|par)\\s+${escaped}\\b`, "i").test(stripped)) return true;
    if (new RegExp(`\\(${escaped}\\)`, "i").test(stripped)) return true;
    if (new RegExp(`['"«]\\s*${escaped}\\s*['"»]`, "i").test(stripped)) return true;
  }

  return false;
}

/** True when rewrite copy points at the first answer (mood or “la phrase”), not “Line 1”. */
export function line2InstructionReferencesFirstInput(text: string): boolean {
  if (/\bline\s*[12]\b/i.test(text)) return false;
  return /\bréécrivez\s+(l'impératif|la phrase)\b/i.test(text);
}

/** French Line 2 instruction that names every transformation the grader scores. */
export function buildGradedLine2Instruction(
  prompt: Pick<PromptRenderOutput, "expected_line2_canonical">,
  roll: RollResult
): string {
  const complement = complementReplacementTarget(roll);
  const clause = getClauseCode(roll.clause_form);
  const tense = getTenseCode(roll.tense_mood);
  const replaceSubject = canonicalLine2PronominalizesSubject(prompt, roll);

  if (clause === "imperative") {
    return `${REWRITE_VERB} l'impératif en remplaçant ${complement} par le pronom qui convient.`;
  }
  if (tense === "infinitif_passe") {
    return `${REWRITE_VERB} la phrase en remplaçant ${complement} par le pronom qui convient, à l'infinitif passé.`;
  }
  if (isFuturProche(tense)) {
    if (replaceSubject) {
      return `${REWRITE_VERB} la phrase en remplaçant le sujet par le pronom correspondant et en remplaçant ${complement} par le pronom qui convient, devant l'infinitif.`;
    }
    return `${REWRITE_VERB} la phrase en remplaçant ${complement} par le pronom qui convient, devant l'infinitif.`;
  }
  if (isIndicatifPresent(tense)) {
    if (replaceSubject) {
      return `${REWRITE_VERB} la phrase en remplaçant le sujet par le pronom correspondant et en remplaçant ${complement} par le pronom qui convient, devant le verbe conjugué.`;
    }
    return `${REWRITE_VERB} la phrase en remplaçant ${complement} par le pronom qui convient, devant le verbe conjugué.`;
  }
  if (clause === "passive") {
    return `${REWRITE_VERB} la phrase en remplaçant le sujet passif par le pronom sujet correspondant.`;
  }
  if (replaceSubject) {
    return `${REWRITE_VERB} la phrase en remplaçant le sujet par le pronom correspondant et en remplaçant ${complement} par le pronom qui convient.`;
  }
  return `${REWRITE_VERB} la phrase en remplaçant ${complement} par le pronom qui convient.`;
}

const CORE_LINE2_INSTRUCTION = "This drill grades conjugation only.";

/**
 * Force Line 2 copy to match grading: French Réécrivez, mention the
 * subject swap when the canonical uses the pronoun, never dump Hint clitics.
 */
export function ensureLine2InstructionMatchesGrade(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  if (!frameRequiresLine2(getFrameCode(roll.syntactic_frame))) {
    const line2_canonical = prompt.expected_line1_canonical;
    if (
      prompt.line2_instruction === CORE_LINE2_INSTRUCTION &&
      prompt.expected_line2_canonical === line2_canonical
    ) {
      return prompt;
    }
    return {
      ...prompt,
      line2_instruction: CORE_LINE2_INSTRUCTION,
      expected_line2_canonical: line2_canonical,
    };
  }
  const line2_instruction = buildGradedLine2Instruction(prompt, roll);
  if (line2_instruction === prompt.line2_instruction) return prompt;
  return { ...prompt, line2_instruction };
}
