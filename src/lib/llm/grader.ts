import { Type, type Schema } from "@google/genai";
import {
  GradeOutputSchema,
  type GradeOutput,
  type PromptRenderOutput,
  type RollResult,
} from "@/lib/types";
import { generateStructuredJson, isGeminiConfigured } from "./client";

const GRADE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    is_correct: { type: Type.BOOLEAN },
    line1_correct: { type: Type.BOOLEAN },
    line2_correct: { type: Type.BOOLEAN },
    canonical_correction: { type: Type.STRING },
    canonical_line1: { type: Type.STRING },
    canonical_line2: { type: Type.STRING },
    feedback_summary: { type: Type.STRING },
    error_nodes: { type: Type.ARRAY, items: { type: Type.STRING } },
    mastered_nodes: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    "is_correct",
    "line1_correct",
    "line2_correct",
    "canonical_correction",
    "canonical_line1",
    "canonical_line2",
    "feedback_summary",
    "error_nodes",
    "mastered_nodes",
  ],
};

const SYSTEM_INSTRUCTION = `You are a precision French syntax & conjugation grader with targeted credit assignment.
Evaluate the user's Line 1 (conjugated fill-in-the-blank or full sentence) and Line 2 (clitic / clause transformation) against the rolled constraints.

Fuzzy Multi-Answer Validation Rules:
- ACCEPT all grammatically valid surface forms that satisfy the rolled constraints:
  * User may write ONLY the blank verb phrase for Line 1 OR the full sentence — accept either if grammatically correct!
  * Accept both "Est-ce que..." and subject-verb inversion for interrogative clauses.
  * Accept valid adverb placements (e.g. before or after participle where idiomatic).
  * Ignore minor trailing punctuation or capitalization differences.
- STRICTLY ENFORCE target French syntax mechanics:
  * Auxiliary choice (être vs avoir — especially auxiliary eviction on labile verbs).
  * Past participle agreement (COD before avoir, être subject agreement, reflexive agreement, NO agreement with "en").
  * Clitic pronoun selection (le/la/les vs lui/leur vs y vs en) and clitic cluster ordering.
  * Required elisions (l', s', d', n', m', t') and accents that change conjugation/participle (é vs e).

Targeted Credit Assignment Rules (CRITICAL):
- You will be given a strict whitelist of "candidate_node_ids" involved in this drill.
- ONLY return node IDs from "candidate_node_ids" in error_nodes and mastered_nodes!
- Put ONLY the specific failing mechanic/grammar node(s) in error_nodes (never blame every node in the sentence when only one rule failed!).
- Put cleanly executed nodes from candidate_node_ids into mastered_nodes.
- error_nodes and mastered_nodes must be disjoint.`;

function normalizeForComparison(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function collectCandidateNodeIds(roll: RollResult): string[] {
  const set = new Set<string>([
    roll.clause_form.node_id,
    roll.tense_mood.node_id,
    roll.syntactic_frame.node_id,
    roll.verb.node_id,
    ...roll.active_mechanics,
  ]);
  if (roll.complement_noun) set.add(roll.complement_noun.node_id);
  return Array.from(set);
}

function fallbackGrade(params: {
  roll: RollResult;
  prompt: PromptRenderOutput;
  userLine1: string;
  userLine2: string;
  candidateNodeIds: string[];
}): GradeOutput {
  const { roll, prompt, userLine1, userLine2, candidateNodeIds } = params;
  const u1 = normalizeForComparison(userLine1);
  const c1 = normalizeForComparison(prompt.expected_line1_canonical);
  const u2 = normalizeForComparison(userLine2);
  const c2 = normalizeForComparison(prompt.expected_line2_canonical);

  // Also allow user to enter just the blank verb phrase on Line 1
  const line1Correct = u1.length > 0 && (u1 === c1 || (u1.length >= 4 && c1.includes(u1)));
  const line2Correct = u2.length > 0 && u2 === c2;
  const isCorrect = line1Correct && line2Correct;

  const errorNodes = new Set<string>();

  if (!isCorrect) {
    const combinedUser = `${u1} ${u2}`;
    const wantsAvoir = roll.locked_auxiliary === "avoir";
    const usedEtre = /\b(suis|es|est|sommes|êtes|sont|étais|était|étions|étiez|étaient|être)\b/.test(
      combinedUser
    );
    const usedAvoir = /\b(ai|as|a|avons|avez|ont|avais|avait|avions|aviez|avaient|avoir)\b/.test(
      combinedUser
    );

    if ((wantsAvoir && usedEtre) || (!wantsAvoir && usedAvoir)) {
      if (candidateNodeIds.includes("aux_eviction")) errorNodes.add("aux_eviction");
      errorNodes.add(roll.verb.node_id);
    }

    // Check target clitics on line 2
    if (!line2Correct && roll.target_clitics.length > 0) {
      const missingClitic = roll.target_clitics.some((cl) => {
        if (cl === "se") return !/\b(me|m'|te|t'|se|s'|nous|vous)\b/.test(u2);
        if (cl === "le" || cl === "la") return !/(^|\s)(le|la|l')/.test(u2);
        return !new RegExp(`(^|\\s|')${cl}(\\s|$|')`).test(u2);
      });
      if (missingClitic) {
        if (candidateNodeIds.includes("prep_pronoun_mismatch")) {
          errorNodes.add("prep_pronoun_mismatch");
        }
        if (candidateNodeIds.includes("clitic_order")) {
          errorNodes.add("clitic_order");
        }
      } else {
        // Clitic present, likely agreement error
        if (candidateNodeIds.includes("direct_object_agreement")) {
          errorNodes.add("direct_object_agreement");
        }
        if (candidateNodeIds.includes("fem_plural_agreement")) {
          errorNodes.add("fem_plural_agreement");
        }
        if (candidateNodeIds.includes("en_no_agreement")) {
          errorNodes.add("en_no_agreement");
        }
        if (candidateNodeIds.includes("reflexive_agreement")) {
          errorNodes.add("reflexive_agreement");
        }
      }
    }

    if (errorNodes.size === 0) {
      // Fallback: assign to first active mechanic or the verb node
      errorNodes.add(roll.active_mechanics[0] ?? roll.verb.node_id);
    }
  }

  const errorList = Array.from(errorNodes).filter((id) => candidateNodeIds.includes(id));
  const masteredList = candidateNodeIds.filter((id) => !errorNodes.has(id));

  const feedbackSummary = isCorrect
    ? "Exact match! Auxiliary choice, clitic ordering, and agreement are all on target."
    : !line1Correct && !line2Correct
    ? `Both lines need adjustment. Check the ${roll.locked_auxiliary} auxiliary, agreement, and target clitics (${roll.target_clitics.join(" + ")}).`
    : !line1Correct
    ? `Line 2 looks great, but check Line 1 conjugation and auxiliary selection (${roll.locked_auxiliary}).`
    : `Line 1 is solid! Check Line 2 clitic pronoun placement (${roll.target_clitics.join(" + ")}) and past participle agreement.`;

  return GradeOutputSchema.parse({
    is_correct: isCorrect,
    line1_correct: line1Correct,
    line2_correct: line2Correct,
    canonical_correction: `${prompt.expected_line1_canonical}  →  ${prompt.expected_line2_canonical}`,
    canonical_line1: prompt.expected_line1_canonical,
    canonical_line2: prompt.expected_line2_canonical,
    feedback_summary: feedbackSummary,
    error_nodes: errorList,
    mastered_nodes: masteredList,
  });
}

export async function gradeDrillResponse(params: {
  roll: RollResult;
  prompt: PromptRenderOutput;
  userLine1: string;
  userLine2: string;
}): Promise<{ data: GradeOutput; provider: "gemini" | "fallback" }> {
  const candidateNodeIds = collectCandidateNodeIds(params.roll);

  if (!isGeminiConfigured()) {
    return {
      data: fallbackGrade({ ...params, candidateNodeIds }),
      provider: "fallback",
    };
  }

  try {
    const gradingContext = {
      rolled_constraints: {
        clause_form: params.roll.clause_form.lemma,
        tense_mood: params.roll.tense_mood.lemma,
        syntactic_frame: params.roll.syntactic_frame.lemma,
        verb: params.roll.verb.lemma,
        locked_auxiliary: params.roll.locked_auxiliary,
        locked_preposition: params.roll.locked_preposition,
        complement_phrase: params.roll.complement_phrase,
        determiner_mode: params.roll.determiner_mode,
        target_clitics: params.roll.target_clitics,
        subject: params.roll.subject.lemma,
      },
      prompt_shown: {
        line1_prompt: params.prompt.line1_prompt,
        line2_instruction: params.prompt.line2_instruction,
        reference_line1: params.prompt.expected_line1_canonical,
        reference_line2: params.prompt.expected_line2_canonical,
      },
      user_submission: {
        line1: params.userLine1,
        line2: params.userLine2,
      },
      candidate_node_ids: candidateNodeIds,
    };

    const raw = await generateStructuredJson({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt: `Grade this French drill submission and assign precise credit/penalties using ONLY node IDs from candidate_node_ids:\n${JSON.stringify(gradingContext, null, 2)}`,
      responseSchema: GRADE_RESPONSE_SCHEMA,
      zodSchema: GradeOutputSchema,
      temperature: 0.1,
    });

    // Enforce whitelist strictly so hallucinated node IDs never pollute the DB
    const validSet = new Set(candidateNodeIds);
    const cleanedErrors = Array.from(new Set(raw.error_nodes.filter((id) => validSet.has(id))));
    const errorSet = new Set(cleanedErrors);
    const cleanedMastered = Array.from(
      new Set(
        (raw.mastered_nodes.length > 0 ? raw.mastered_nodes : candidateNodeIds).filter(
          (id) => validSet.has(id) && !errorSet.has(id)
        )
      )
    );

    return {
      data: {
        ...raw,
        error_nodes: cleanedErrors,
        mastered_nodes: cleanedMastered,
      },
      provider: "gemini",
    };
  } catch (err) {
    console.error("[gradeDrillResponse] Gemini error, using fallback:", err);
    return {
      data: fallbackGrade({ ...params, candidateNodeIds }),
      provider: "fallback",
    };
  }
}
