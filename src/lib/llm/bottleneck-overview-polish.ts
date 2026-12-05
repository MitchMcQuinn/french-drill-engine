import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import {
  overviewMentionsCompoundAdverbAdvice,
  type BottleneckIssueCode,
  type BottleneckOverviewPackage,
} from "@/lib/bottleneck-overview";
import { diffFrenchWords, type DiffToken } from "@/lib/diff";
import {
  feedbackMentionsAppMechanics,
  feedbackMentionsBlankFillOmissionBlame,
} from "@/lib/grade-match";
import { unescapeGraderApostrophes } from "@/lib/grader-text";
import { getSubjectMeta, getVerbMeta, frameRequiresLine2, getFrameCode } from "@/lib/engine/constraints";
import { shouldApplyArticleOfNegation } from "@/lib/engine/naturalness";
import type { RollResult } from "@/lib/types";
import { generateStructuredJson, isGeminiConfigured } from "./client";

const PolishSchema = z.object({
  feedback_summary_fr: z.string().min(1),
  feedback_summary_en: z.string().min(1),
});

const POLISH_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    feedback_summary_fr: { type: Type.STRING },
    feedback_summary_en: { type: Type.STRING },
  },
  required: ["feedback_summary_fr", "feedback_summary_en"],
};

export type PolishedBottleneckOverview = {
  fr: string;
  en: string;
};

/** Compact highlighted-difference view for the polish model (same statuses as the UI). */
export type OverviewDiffToken = {
  text: string;
  status: DiffToken["status"];
};

export type OverviewDiffHighlights = {
  conjugated: OverviewDiffToken[] | null;
  transformation: OverviewDiffToken[] | null;
};

export const BOTTLENECK_OVERVIEW_POLISH_SYSTEM = `You are a concise French grammar tutor writing the Grammar Bottleneck overview for Encore.

You receive ONLY:
- a locked deterministic review (issue codes + English sentences)
- the correct canonical French answer(s)
- roll context (tense, frame, clitics, complement cue)
- optional highlighted_differences token lists (same paint as the UI: removed = incorrect, added = expected, equal = match)

You do NOT receive the learner's raw submission as a free-form answer. Do not invent, guess, or narrate incompleteness, blanks, cloze, chips, partial answers, omitting the subject, or "you wrote / your answer" (nor French equivalents like « réponse incomplète », « trou », « vous avez écrit »).

Rules:
- Stay faithful to the deterministic review. You may rephrase for clarity and warmth, add a brief why when the locked facts support it, and use highlighted_differences to name concrete substitutions (e.g. « s'en » → « s'y »).
- Do not invent new error types. If the review says locative à→y, explain that — do not switch to word order or conjugation unless that issue is also locked.
- Do not mention compound-tense adverb / past-participle placement unless that issue is in the review.
- Prefer "la réponse conjuguée" / "la transformation" (FR) and "the conjugated answer" / "the transformation" (EN) over "Line 1" / "Line 2".
- Produce BOTH languages in one response: French first (primary), then a faithful English translation of the same points — not a different diagnosis.
- One to three short sentences per language. Plain apostrophes in French (n'a, s'y), never backslash-escaped.
- Return JSON only:
  { "feedback_summary_fr": "...", "feedback_summary_en": "..." }`;

const FORBIDDEN_LEARNER_NARRATION =
  /\b(blank|cloze|fill[- ]?in|chip|partial answer|incomplete|you (?:only )?wrote|your (?:submission|answer|input|line)|learner(?:'s)? (?:answer|input|submission)|omitting the subject|left out the subject|réponse incomplète|vous avez (?:seulement )?écrit|votre (?:réponse|saisie)|trou(?:s)? à remplir)\b/i;

/**
 * Reject polished prose that drifts into app mechanics or invents diagnoses
 * the deterministic review did not authorize.
 */
export function isAcceptablePolishedOverview(params: {
  polished: string;
  issueCodes: BottleneckIssueCode[];
}): boolean {
  const text = params.polished.trim();
  if (!text) return false;
  if (feedbackMentionsAppMechanics(text)) return false;
  if (feedbackMentionsBlankFillOmissionBlame(text)) return false;
  if (FORBIDDEN_LEARNER_NARRATION.test(text)) return false;

  if (
    overviewMentionsCompoundAdverbAdvice(text) &&
    !params.issueCodes.includes("adverb_position_between_aux_and_pp")
  ) {
    return false;
  }

  if (params.issueCodes.includes("locative_clitic_y_en")) {
    if (!/(«\s*y\s*»|«\s*en\s*»|\by\b|\ben\b|à\s*→|de\s*→)/i.test(text)) return false;
  }

  if (params.issueCodes.includes("indefinite_cod_en")) {
    if (!/\ben\b|indefinite|indéfini/i.test(text)) return false;
  }

  return true;
}

function diffOptionsForRoll(roll: RollResult) {
  return {
    subjectLemma: roll.subject.lemma,
    subjectPronoun: getSubjectMeta(roll.subject).pronoun,
    complementNoun: roll.complement_noun,
    articleOfNegation: shouldApplyArticleOfNegation(roll),
    pastParticiple: getVerbMeta(roll.verb).past_participle,
  };
}

function toOverviewTokens(tokens: DiffToken[]): OverviewDiffToken[] {
  return tokens.map((t) => ({ text: t.text, status: t.status }));
}

/**
 * Build the same highlighted diffs the Practice UI shows — for polish context only.
 * Correct lines are omitted so a blank-fill PASS does not look like missing words.
 */
export function buildOverviewDiffHighlights(params: {
  roll: RollResult;
  canonicalLine1: string;
  canonicalLine2: string;
  userLine1: string;
  userLine2: string;
  line1Correct: boolean;
  line2Correct: boolean;
}): OverviewDiffHighlights {
  const opts = diffOptionsForRoll(params.roll);
  const line2Required = frameRequiresLine2(getFrameCode(params.roll.syntactic_frame));

  const conjugated =
    params.line1Correct
      ? null
      : toOverviewTokens(
          diffFrenchWords(params.userLine1, params.canonicalLine1, opts)
        );

  const transformation =
    !line2Required || params.line2Correct
      ? null
      : toOverviewTokens(
          diffFrenchWords(params.userLine2, params.canonicalLine2, opts)
        );

  return { conjugated, transformation };
}

/** Build the JSON payload sent to the polish model — never includes raw user lines. */
export function buildBottleneckOverviewPolishPrompt(params: {
  overview: BottleneckOverviewPackage;
  canonicalLine1: string;
  canonicalLine2: string;
  roll: RollResult;
  highlightedDifferences?: OverviewDiffHighlights | null;
}): string {
  const { overview, roll } = params;
  const line2Required = frameRequiresLine2(getFrameCode(roll.syntactic_frame));

  const context = {
    deterministic_review: {
      summary: overview.deterministic_summary,
      issues: overview.issues,
      locative_clitic: overview.locative_clitic,
    },
    correct_answer: {
      conjugated: params.canonicalLine1,
      transformation: line2Required ? params.canonicalLine2 : null,
      line1_only: overview.line1_only,
    },
    highlighted_differences: params.highlightedDifferences ?? null,
    roll_context: {
      tense_mood: roll.tense_mood.lemma,
      syntactic_frame: roll.syntactic_frame.lemma,
      verb: roll.verb.lemma,
      locked_preposition: roll.locked_preposition,
      complement_phrase: roll.complement_phrase,
      target_clitics: roll.target_clitics,
      modifier_adverb: roll.modifier_adverb?.lemma ?? null,
    },
  };

  return `Rephrase this locked Grammar Bottleneck review into tailored tutor feedback in French and English. Use highlighted_differences only to name concrete substitutions; do not invent issues. You are not shown the learner's raw submission.\n${JSON.stringify(context, null, 2)}`;
}

/**
 * Optional LLM polish of the deterministic overview (French + English).
 * Returns null when Gemini is off, fails, or either language fails grounding.
 */
export async function polishBottleneckOverviewFeedback(params: {
  overview: BottleneckOverviewPackage;
  canonicalLine1: string;
  canonicalLine2: string;
  roll: RollResult;
  userLine1: string;
  userLine2: string;
  line1Correct: boolean;
  line2Correct: boolean;
}): Promise<PolishedBottleneckOverview | null> {
  if (!isGeminiConfigured()) return null;

  const highlightedDifferences = buildOverviewDiffHighlights({
    roll: params.roll,
    canonicalLine1: params.canonicalLine1,
    canonicalLine2: params.canonicalLine2,
    userLine1: params.userLine1,
    userLine2: params.userLine2,
    line1Correct: params.line1Correct,
    line2Correct: params.line2Correct,
  });

  const prompt = buildBottleneckOverviewPolishPrompt({
    overview: params.overview,
    canonicalLine1: params.canonicalLine1,
    canonicalLine2: params.canonicalLine2,
    roll: params.roll,
    highlightedDifferences,
  });
  // Defense in depth: never ship a prompt that accidentally embeds raw user lines.
  if (/\buser_submission\b|\buserLine[12]\b|\blearner_submission\b/i.test(prompt)) {
    return null;
  }

  try {
    const raw = await generateStructuredJson({
      systemInstruction: BOTTLENECK_OVERVIEW_POLISH_SYSTEM,
      prompt,
      responseSchema: POLISH_RESPONSE_SCHEMA,
      zodSchema: PolishSchema,
      temperature: 0.35,
    });

    const fr = unescapeGraderApostrophes(raw.feedback_summary_fr.trim());
    const en = unescapeGraderApostrophes(raw.feedback_summary_en.trim());
    const issueCodes = params.overview.issues.map((i) => i.code);
    if (!isAcceptablePolishedOverview({ polished: fr, issueCodes })) return null;
    if (!isAcceptablePolishedOverview({ polished: en, issueCodes })) return null;
    if (fr === en) return null;
    return { fr, en };
  } catch (err) {
    console.error("[polishBottleneckOverviewFeedback] Gemini polish failed:", err);
    return null;
  }
}
