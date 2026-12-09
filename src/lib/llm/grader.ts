import { Type, type Schema } from "@google/genai";
import {
  GradeOutputSchema,
  type GradeOutput,
  type PromptRenderOutput,
  type RollResult,
} from "@/lib/types";
import { pinGradeCanonicalSentences } from "@/lib/canonical-sentences";
import { unescapeGradeOutput } from "@/lib/grader-text";
import {
  analyzeDrillSubmission,
  applyMechanicalGuards,
  buildMechanicalFeedback,
  type MechanicalAnalysis,
} from "@/lib/grade-match";
import { generateStructuredJson, isGeminiConfigured } from "./client";
import { polishBottleneckOverviewFeedback } from "./bottleneck-overview-polish";
import { buildBottleneckOverviewPackage } from "@/lib/bottleneck-overview";
import {
  alignDrillToClozePolarity,
  remapGradeNodesToClausePolarity,
} from "@/lib/engine/clause-polarity";
import {
  frameRequiresLine2,
  getFrameCode,
  getTenseCode,
  isFuturProche,
  isIndicatifPresent,
} from "@/lib/engine/constraints";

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
Evaluate the user's Line 1 (conjugated fill-in-the-blank or full sentence) and, when Line 2 is required, Line 2 (clitic / clause transformation) against the rolled constraints.
When rolled_constraints.line2_required is false (core être / avoir conjugation), this drill has only Line 1. Grade that one sentence. Do not mention Line 2, "both lines", clitics, or a pronoun rewrite. feedback_summary may say "the sentence" (e.g. "Great job! The sentence is correctly written in the present indicative.").
Learner-facing feedback_summary must discuss only French grammar (tense, mood, auxiliary, clitics, agreement, word order, accents, pronoun choice). Never mention fill-in-the-blank, omitting the subject, partial answers, chips, or that a blank fill is allowed — those are internal grading rules, not tutor copy.

Fuzzy Multi-Answer Validation Rules:
- ACCEPT all grammatically valid surface forms that satisfy the rolled constraints:
  * User may write ONLY the blank verb phrase for Line 1 OR the full sentence — accept either if grammatically correct AND word order matches the canonical. A conjugated fill is a complete Line 1 when it matches the blank: one word (sont, est, viennent, ai) or a compound/near-future phrase (a été, est allée, vont descendre, ne vais pas être). Do NOT fail Line 1 for omitting the subject pronoun, the rest of the sentence, or the locative/object complement (à la gare, dans l'escalier, les cartons). Never write that a full sentence, "full subject and verb phrase", or "full complement" is required. If the learner's tokens all appear in the canonical (nothing to strike in red) and they covered the blank, PASS the line.
  * Accept both "Est-ce que..." and subject-verb inversion for interrogative clauses.
  * Accept a valid subject pronoun (il / elle / ils / elles / on / nous / vous / tu) that correctly replaces a named NP subject (e.g. "Elles" for "Claire et Sophie", "Ils" for "Les étudiants"). This is NOT an extra/wrong word.
  * After negation (ne … pas / plus / jamais), indefinite and partitive des / du / de la / de l' MUST become de / d' (n'a pas sorti de cartons, NOT des cartons). If the learner used de/d' and the canonical still has des/du/de la, the learner is correct. Do NOT fail the line and do NOT put the complement noun (e.g. noun_cartons) in error_nodes for that.
  * Ignore minor trailing punctuation or capitalization differences.
  * Missing lexical diacritics (immediatement / immédiatement, bibliotheque / bibliothèque) do NOT fail a line. PASS the line if grammar is otherwise correct, and add a short note: "missing accent on X". Apply this to EVERY line — never PASS one line and FIX another for the same missing-accent miss.
- STRICTLY ENFORCE target French syntax mechanics:
  * Auxiliary choice (être vs avoir — especially auxiliary eviction on labile verbs).
  * Indicatif présent (présent de l'indicatif) conjugates the verb in the present ("elle descend", "je parle"). Do not accept passé composé ("elle a descendu"), futur proche ("elle va descendre"), imparfait ("elle descendait"), or futur simple ("elle descendra"). Negation wraps the conjugated verb ("elle ne descend pas"). Line 2 clitics precede the conjugated verb ("elle la descend").
  * Futur proche is aller (present) + infinitive ("elle va descendre", "je vais parler"). Do not accept futur simple ("elle descendra") or a compound past. Negation wraps aller ("elle ne va pas descendre"). Line 2 clitics precede the infinitive ("elle va les descendre"), not aller.
  * Past participle agreement (COD before avoir, être subject agreement, reflexive agreement, NO agreement with "en").
  * Clitic pronoun selection (le/la/les vs lui/leur vs y vs en) and clitic cluster ordering. à + person is lui/leur (not le/la and not y). The COI does not trigger past participle agreement.
  * Indefinite un/une CODs (une clé, un dictionnaire) are DIRECT objects, not prepositional objects. Line 2 uses en (not le/la). Accept keeping the numeral after en ("Tu en as descendu une"). If the learner used la/l', explain "indefinite un/une → en" — never write "prepositional object".
  * Required elisions (l', s', d', n', m', t') apply only to the auxiliary that is actually required. Write them with a plain apostrophe (n'a, l'a). Never backslash-escape apostrophes in any field (n'a, not n\\'a). If locked_auxiliary is être, do NOT tell the learner to write n'a or n'ont — "ne sont" does not elide, and "ne ont" is the wrong auxiliary (sont), not a missing elision. Only mention n'a / n'ont when the required auxiliary is avoir. Only mention n'est when the required form is est. Never put elision_liaison in error_nodes for eliding the wrong auxiliary.
  * Accents that change a past participle / conjugation (monté vs monte, arrivé vs arrive) ARE conjugation errors and fail the line. Other missing diacritics do not.
  * Word order relative to the canonical, especially adverb vs past participle: if canonical has "ont immédiatement monté", then "ont monté immédiatement" is NOT fully correct. Do not mark the line as pass.

Targeted Credit Assignment Rules (CRITICAL):
- You will be given a strict whitelist of "candidate_node_ids" involved in this drill.
- ONLY return node IDs from "candidate_node_ids" in error_nodes and mastered_nodes!
- Put ONLY the specific failing mechanic/grammar node(s) in error_nodes (never blame every node in the sentence when only one rule failed!).
- If Line 1 is wrong, always include the rolled verb node in error_nodes. A conjugation miss is a verb miss, not only a tense miss. Never put that verb in mastered_nodes when Line 1 failed.
- Put cleanly executed nodes from candidate_node_ids into mastered_nodes.
- error_nodes and mastered_nodes must be disjoint.
- Never put a line in error solely because the learner used the matching subject pronoun instead of the named NP.
- canonical_correction MUST be the two canonical French sentences joined by " → ", never feedback prose. Put explanations only in feedback_summary.`;

const REVIEW_SYSTEM_INSTRUCTION = `You are a senior French tutor doing a final review of an automated drill grade.
You will receive the canonical lines, the learner's lines, a mechanical analysis, and the current grade.

Adjust the grade when needed:
- If the learner used a grammatically correct subject pronoun (elles, ils, elle, il, …) in place of the named NP subject, that substitution is acceptable. Do not fail a line for that reason alone, and do not describe it as an extra/wrong word.
- After ne … pas, de/d' is the correct article of negation for rolled des/du/de la. "n'a pas sorti de cartons" is right; do not require "des cartons" and do not blame the noun node.
- Indefinite un/une is a COD. Never call une clé a prepositional object. Line 2 wants en; "Tu en as descendu une" is complete and correct. Using la is a mapping miss — say "indefinite un/une → en".
- Missing lexical accents (immédiatement, bibliothèque) do not fail a line. PASS the affected line(s) for the same miss and mention "missing accent on X". Past-participle é vs e (monté / monte) still fails.
- If this drill has only Line 1 (rolled_constraints.line2_required is false, or line2_instruction says conjugation only), do not mention Line 2 or "both lines". Talk about the one sentence.
- Line 1 may be only the conjugated blank (sont, viennent, a été, ne vais pas être). That is not incomplete. Do not require the subject pronoun, the full sentence, or the locative complement (à la gare, dans l'escalier). If nothing in the learner's answer is extra/wrong, do not fail them for words they left out of a blank fill.
- If word order differs from the canonical — especially an adverb after the past participle when the canonical places it between auxiliary and participle — the line is NOT fully correct. Flip a mistaken PASS to false.
- Politely explain any remaining issues in the feedback_summary (one or two sentences). If you accepted the pronoun but still need to flag word order, lead with the pronoun being fine, then explain the remaining order issue.
- feedback_summary must discuss only French grammar (tense, mood, auxiliary, clitics, agreement, word order, accents, pronoun choice). Never mention fill-in-the-blank, omitting the subject, partial answers, chips, or that a blank fill is allowed. Those are internal grading rules, not tutor copy.
- Write French elisions with a plain apostrophe (n'a, l'a, d'escalier). Never backslash-escape apostrophes in feedback_summary or canonical sentences.
- Elision feedback only for the required auxiliary. If canonical is être (ne sont), do not tell the learner to write n'ont. "ne ont" on an être drill is an auxiliary error, not an elision error. Do not put elision_liaison in error_nodes in that case.
- Keep error_nodes / mastered_nodes as a disjoint subset of candidate_node_ids.
- If Line 1 is wrong, include the rolled verb in error_nodes and remove it from mastered_nodes.
- Preserve canonical_line1 / canonical_line2 from the current grade (do not rewrite the reference answers).
- canonical_correction MUST be the two canonical French sentences joined by " → ", never feedback prose.`;

function collectCandidateNodeIds(roll: RollResult): string[] {
  const set = new Set<string>([
    roll.clause_form.node_id,
    roll.tense_mood.node_id,
    roll.syntactic_frame.node_id,
    roll.verb.node_id,
    ...roll.active_mechanics,
  ]);
  if (roll.complement_noun) set.add(roll.complement_noun.node_id);
  if (roll.modifier_adverb) set.add(roll.modifier_adverb.node_id);
  return Array.from(set);
}

function whitelistGrade(raw: GradeOutput, candidateNodeIds: string[], roll: RollResult): GradeOutput {
  const remapped = remapGradeNodesToClausePolarity(raw, roll);
  const validSet = new Set(candidateNodeIds);
  const cleanedErrors = Array.from(new Set(remapped.error_nodes.filter((id) => validSet.has(id))));
  const errorSet = new Set(cleanedErrors);
  const cleanedMastered = Array.from(
    new Set(
      (remapped.mastered_nodes.length > 0 ? remapped.mastered_nodes : candidateNodeIds).filter(
        (id) => validSet.has(id) && !errorSet.has(id)
      )
    )
  );
  return {
    ...remapped,
    error_nodes: cleanedErrors,
    mastered_nodes: cleanedMastered,
  };
}

function fallbackGrade(params: {
  roll: RollResult;
  prompt: PromptRenderOutput;
  userLine1: string;
  userLine2: string;
  candidateNodeIds: string[];
  analysis: MechanicalAnalysis;
}): GradeOutput {
  const { roll, prompt, candidateNodeIds, analysis } = params;
  const line1Correct = analysis.line1Correct;
  const line2Correct = frameRequiresLine2(getFrameCode(roll.syntactic_frame))
    ? analysis.line2Correct
    : true;
  const isCorrect = line1Correct && line2Correct;

  const errorNodes = new Set<string>();

  if (!isCorrect) {
    const combinedUser = `${params.userLine1} ${params.userLine2}`.toLowerCase();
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

    if (isFuturProche(getTenseCode(roll.tense_mood))) {
      const usedAller = /\b(vais|vas|va|allons|allez|vont)\b/.test(combinedUser);
      if (!usedAller) errorNodes.add(roll.tense_mood.node_id);
    }

    if (isIndicatifPresent(getTenseCode(roll.tense_mood)) && !line1Correct) {
      errorNodes.add(roll.tense_mood.node_id);
    }

    if (!line1Correct) {
      errorNodes.add(roll.verb.node_id);
    }

    if (!line2Correct && roll.target_clitics.length > 0 && !analysis.line2.orderMismatch) {
      const u2 = params.userLine2.toLowerCase();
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

    if (analysis.line1.orderMismatch || analysis.line2.orderMismatch) {
      const adverbId = roll.modifier_adverb?.node_id;
      if (adverbId && candidateNodeIds.includes(adverbId)) errorNodes.add(adverbId);
      else errorNodes.add(roll.clause_form.node_id);
    }

    if (errorNodes.size === 0) {
      errorNodes.add(roll.active_mechanics[0] ?? roll.verb.node_id);
    }
  }

  const errorList = Array.from(errorNodes).filter((id) => candidateNodeIds.includes(id));
  const masteredList = candidateNodeIds.filter((id) => !errorNodes.has(id));

  return GradeOutputSchema.parse({
    is_correct: isCorrect,
    line1_correct: line1Correct,
    line2_correct: line2Correct,
    canonical_correction: `${prompt.expected_line1_canonical}  →  ${prompt.expected_line2_canonical}`,
    canonical_line1: prompt.expected_line1_canonical,
    canonical_line2: prompt.expected_line2_canonical,
    feedback_summary: buildMechanicalFeedback(analysis, roll),
    error_nodes: errorList,
    mastered_nodes: masteredList,
  });
}

function needsHighLevelReview(grade: GradeOutput, analysis: MechanicalAnalysis): boolean {
  if (analysis.line1.subjectPronounAccepted || analysis.line2.subjectPronounAccepted) return true;
  if (analysis.line1.orderMismatch || analysis.line2.orderMismatch) return true;
  if (analysis.line1.adverbParticipleOrderMismatch || analysis.line2.adverbParticipleOrderMismatch) {
    return true;
  }
  if (analysis.line1.negatedArticleAccepted || analysis.line2.negatedArticleAccepted) return true;
  if (grade.line1_correct !== analysis.line1Correct) return true;
  if (grade.line2_correct !== analysis.line2Correct) return true;
  return false;
}

async function reviewGradeWithLlm(params: {
  roll: RollResult;
  prompt: PromptRenderOutput;
  userLine1: string;
  userLine2: string;
  candidateNodeIds: string[];
  analysis: MechanicalAnalysis;
  grade: GradeOutput;
}): Promise<GradeOutput> {
  const reviewContext = {
    subject: {
      named: params.roll.subject.lemma,
      pronoun: params.analysis.alias.pronoun,
    },
    prompt_shown: {
      line1_prompt: params.prompt.line1_prompt,
      line2_instruction: params.prompt.line2_instruction,
    },
    canonical: {
      line1: params.grade.canonical_line1,
      line2: params.grade.canonical_line2,
    },
    user_submission: {
      line1: params.userLine1,
      line2: params.userLine2,
    },
    mechanical_analysis: {
      line1: params.analysis.line1,
      line2: params.analysis.line2,
      line1_should_pass: params.analysis.line1Correct,
      line2_should_pass: params.analysis.line2Correct,
    },
    current_grade: {
      is_correct: params.grade.is_correct,
      line1_correct: params.grade.line1_correct,
      line2_correct: params.grade.line2_correct,
      feedback_summary: params.grade.feedback_summary,
      error_nodes: params.grade.error_nodes,
      mastered_nodes: params.grade.mastered_nodes,
    },
    candidate_node_ids: params.candidateNodeIds,
  };

  const raw = await generateStructuredJson({
    systemInstruction: REVIEW_SYSTEM_INSTRUCTION,
    prompt: `Review and adjust this French drill grade. Accept valid subject-pronoun substitutions; reject adverb/participle order that slipped through as PASS:\n${JSON.stringify(reviewContext, null, 2)}`,
    responseSchema: GRADE_RESPONSE_SCHEMA,
    zodSchema: GradeOutputSchema,
    temperature: 0.1,
  });

  return whitelistGrade(
    {
      ...raw,
      canonical_line1: params.grade.canonical_line1,
      canonical_line2: params.grade.canonical_line2,
      canonical_correction: params.grade.canonical_correction,
    },
    params.candidateNodeIds,
    params.roll
  );
}

export async function gradeDrillResponse(params: {
  roll: RollResult;
  prompt: PromptRenderOutput;
  userLine1: string;
  userLine2: string;
  mechanicalOnly?: boolean;
}): Promise<{ data: GradeOutput; provider: "gemini" | "fallback" | "catalog" }> {
  const aligned = alignDrillToClozePolarity(params.roll, params.prompt);
  const roll = aligned.roll;
  const prompt = aligned.prompt;
  const candidateNodeIds = collectCandidateNodeIds(roll);
  const analysis = analyzeDrillSubmission({
    roll,
    canonicalLine1: prompt.expected_line1_canonical,
    canonicalLine2: prompt.expected_line2_canonical,
    userLine1: params.userLine1,
    userLine2: params.userLine2,
  });

  const applyGuards = (grade: GradeOutput) =>
    unescapeGradeOutput(
      pinGradeCanonicalSentences(
        applyMechanicalGuards(grade, analysis, candidateNodeIds, roll),
        prompt
      )
    );

  /** Rephrase the locked deterministic overview — never re-diagnoses from user input. */
  const maybePolishOverview = async (grade: GradeOutput): Promise<GradeOutput> => {
    if (params.mechanicalOnly || !isGeminiConfigured()) return grade;
    try {
      const overview = buildBottleneckOverviewPackage({
        analysis: {
          ...analysis,
          line1Correct: grade.line1_correct,
          line2Correct: grade.line2_correct,
        },
        roll,
        line1Correct: grade.line1_correct,
        line2Correct: grade.line2_correct,
      });
      const polished = await polishBottleneckOverviewFeedback({
        overview,
        canonicalLine1: grade.canonical_line1,
        canonicalLine2: grade.canonical_line2,
        roll,
        // Used only to build UI-style highlighted diffs for polish — never sent as raw user lines.
        userLine1: params.userLine1,
        userLine2: params.userLine2,
        line1Correct: grade.line1_correct,
        line2Correct: grade.line2_correct,
      });
      if (!polished) return grade;
      // French is the primary overview; English is available via UI toggle.
      return {
        ...grade,
        feedback_summary: polished.fr,
        feedback_summary_en: polished.en,
      };
    } catch (err) {
      console.error("[gradeDrillResponse] overview polish error, keeping deterministic:", err);
      return grade;
    }
  };

  if (params.mechanicalOnly || !isGeminiConfigured()) {
    return {
      data: applyGuards(
        fallbackGrade({ roll, prompt, userLine1: params.userLine1, userLine2: params.userLine2, candidateNodeIds, analysis })
      ),
      provider: params.mechanicalOnly ? "catalog" : "fallback",
    };
  }

  try {
    const gradingContext = {
      rolled_constraints: {
        clause_form: roll.clause_form.lemma,
        tense_mood: roll.tense_mood.lemma,
        syntactic_frame: roll.syntactic_frame.lemma,
        verb: roll.verb.lemma,
        locked_auxiliary: roll.locked_auxiliary,
        locked_preposition: roll.locked_preposition,
        complement_phrase: roll.complement_phrase,
        determiner_mode: roll.determiner_mode,
        target_clitics: roll.target_clitics,
        subject: roll.subject.lemma,
        subject_pronoun: analysis.alias.pronoun,
        modifier_adverb: roll.modifier_adverb?.lemma ?? null,
        line2_required: frameRequiresLine2(getFrameCode(roll.syntactic_frame)),
      },
      prompt_shown: {
        line1_prompt: prompt.line1_prompt,
        line2_instruction: prompt.line2_instruction,
        reference_line1: prompt.expected_line1_canonical,
        reference_line2: prompt.expected_line2_canonical,
      },
      user_submission: {
        line1: params.userLine1,
        line2: frameRequiresLine2(getFrameCode(roll.syntactic_frame))
          ? params.userLine2
          : "(not required — this drill has only Line 1)",
      },
      mechanical_precheck: {
        line1: analysis.line1,
        line2: analysis.line2,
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

    let grade = whitelistGrade(raw, candidateNodeIds, roll);

    if (needsHighLevelReview(grade, analysis)) {
      try {
        grade = await reviewGradeWithLlm({
          roll,
          prompt,
          userLine1: params.userLine1,
          userLine2: params.userLine2,
          candidateNodeIds,
          analysis,
          grade,
        });
      } catch (err) {
        console.error("[gradeDrillResponse] Gemini review error, keeping guarded grade:", err);
      }
    }

    return { data: await maybePolishOverview(applyGuards(grade)), provider: "gemini" };
  } catch (err) {
    console.error("[gradeDrillResponse] Gemini error, using fallback:", err);
    return {
      data: applyGuards(
        fallbackGrade({
          roll,
          prompt,
          userLine1: params.userLine1,
          userLine2: params.userLine2,
          candidateNodeIds,
          analysis,
        })
      ),
      provider: "fallback",
    };
  }
}
