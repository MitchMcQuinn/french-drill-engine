import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import {
  overviewMentionsCompoundAdverbAdvice,
  type BottleneckIssueCode,
  type BottleneckOverviewPackage,
} from "@/lib/bottleneck-overview";
import {
  feedbackMentionsAppMechanics,
  feedbackMentionsBlankFillOmissionBlame,
} from "@/lib/grade-match";
import { unescapeGraderApostrophes } from "@/lib/grader-text";
import type { RollResult } from "@/lib/types";
import { generateStructuredJson, isGeminiConfigured } from "./client";
import { frameRequiresLine2, getFrameCode } from "@/lib/engine/constraints";

const PolishSchema = z.object({
  feedback_summary: z.string().min(1),
});

const POLISH_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    feedback_summary: { type: Type.STRING },
  },
  required: ["feedback_summary"],
};

export const BOTTLENECK_OVERVIEW_POLISH_SYSTEM = `You are a concise French grammar tutor writing the Grammar Bottleneck overview for Encore.

You receive ONLY:
- a locked deterministic review (issue codes + sentences)
- the correct canonical French answer(s)
- roll context (tense, frame, clitics, complement cue)

You do NOT receive the learner's submission. Do not invent, guess, or narrate what they typed. Do not mention blanks, cloze, chips, partial answers, omitting the subject, incomplete answers, or "you wrote / your answer".

Rules:
- Stay faithful to the deterministic review. You may rephrase for clarity and warmth, add a brief why when the locked facts support it, and point at the canonical form.
- Do not invent new error types. If the review says locative à→y, explain that — do not switch to word order or conjugation.
- Do not mention compound-tense adverb / past-participle placement unless that issue is in the review.
- Prefer "the conjugated answer" / "the transformation" over "Line 1" / "Line 2".
- One to three short sentences. Plain apostrophes in French (n'a, s'y), never backslash-escaped.
- Return JSON: { "feedback_summary": "..." } only.`;

const FORBIDDEN_LEARNER_NARRATION =
  /\b(blank|cloze|fill[- ]?in|chip|partial answer|incomplete|you (?:only )?wrote|your (?:submission|answer|input|line)|learner(?:'s)? (?:answer|input|submission)|omitting the subject|left out the subject)\b/i;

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
    if (!/\ben\b|indefinite/i.test(text)) return false;
  }

  return true;
}

/** Build the JSON payload sent to the polish model — never includes user lines. */
export function buildBottleneckOverviewPolishPrompt(params: {
  overview: BottleneckOverviewPackage;
  canonicalLine1: string;
  canonicalLine2: string;
  roll: RollResult;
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

  return `Rephrase this locked Grammar Bottleneck review into tailored tutor feedback. Do not invent issues. You are not shown the learner's input.\n${JSON.stringify(context, null, 2)}`;
}

/**
 * Optional LLM polish of the deterministic overview.
 * Returns null when Gemini is off, fails, or the result fails grounding checks.
 */
export async function polishBottleneckOverviewFeedback(params: {
  overview: BottleneckOverviewPackage;
  canonicalLine1: string;
  canonicalLine2: string;
  roll: RollResult;
}): Promise<string | null> {
  if (!isGeminiConfigured()) return null;

  const prompt = buildBottleneckOverviewPolishPrompt(params);
  // Defense in depth: never ship a prompt that accidentally embeds user lines.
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

    const polished = unescapeGraderApostrophes(raw.feedback_summary.trim());
    const issueCodes = params.overview.issues.map((i) => i.code);
    if (!isAcceptablePolishedOverview({ polished, issueCodes })) {
      return null;
    }
    return polished;
  } catch (err) {
    console.error("[polishBottleneckOverviewFeedback] Gemini polish failed:", err);
    return null;
  }
}
