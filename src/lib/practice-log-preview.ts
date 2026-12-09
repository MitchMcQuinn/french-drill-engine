import type { DrillAttemptReportRecord } from "@/db/repository";
import { getNodeById } from "@/db/repository";
import { renderBottleneckOverview } from "@/lib/bottleneck-overview";
import {
  getClauseCode,
  getFrameCode,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
} from "@/lib/engine/constraints";
import { shouldApplyArticleOfNegation } from "@/lib/engine/naturalness";
import { practiceErrorLabel } from "@/lib/error-labels";
import { analyzeDrillSubmission } from "@/lib/grade-match";
import { practicePromptGenderCaption } from "@/lib/llm/visible-subject-gender";
import {
  pinLocalFacts,
  buildFallbackVerbReferenceTable,
} from "@/lib/llm/verb-reference-table";
import { buildPhraseGlossTargets } from "@/lib/practice-phrase-gloss";
import {
  practiceInputInstruction,
  practiceLogPreviewLineCorrect,
  shouldShowPracticeLine2,
  type PracticeLogPreviewDto,
} from "@/lib/practice-ux";
import type { VerbConjugationTable } from "@/lib/types";

export type { PracticeLogPreviewDto };

function canonicalLines(report: DrillAttemptReportRecord): {
  line1: string;
  line2: string;
} {
  const fromPrompt1 = report.prompt.expected_line1_canonical?.trim() ?? "";
  const fromPrompt2 = report.prompt.expected_line2_canonical?.trim() ?? "";
  if (fromPrompt1) return { line1: fromPrompt1, line2: fromPrompt2 };
  const stored = report.canonicalCorrection.trim();
  const parts = stored.split(/\s+→\s+/);
  if (parts.length >= 2) {
    return { line1: parts[0]!.trim(), line2: parts.slice(1).join(" → ").trim() };
  }
  return { line1: stored, line2: "" };
}

export function buildPracticeLogPreview(report: DrillAttemptReportRecord): PracticeLogPreviewDto {
  const { roll, prompt } = report;
  const expected = canonicalLines(report);
  const subject = getSubjectMeta(roll.subject);
  const line2Required = shouldShowPracticeLine2(getFrameCode(roll.syntactic_frame));
  const analysis = analyzeDrillSubmission({
    roll,
    canonicalLine1: expected.line1,
    canonicalLine2: expected.line2,
    userLine1: report.userLine1,
    userLine2: report.userLine2,
  });
  const line1_correct = practiceLogPreviewLineCorrect({
    attemptCorrect: report.isCorrect,
    mechanicalCorrect: analysis.line1Correct,
  });
  const line2_correct = line2Required
    ? practiceLogPreviewLineCorrect({
        attemptCorrect: report.isCorrect,
        mechanicalCorrect: analysis.line2Correct,
      })
    : true;
  let conjugation_table: VerbConjugationTable | null = null;
  try {
    conjugation_table = pinLocalFacts(buildFallbackVerbReferenceTable(roll), roll);
  } catch {
    conjugation_table = null;
  }

  return {
    id: report.id,
    created_at: report.createdAt,
    is_correct: report.isCorrect,
    verb: roll.verb?.lemma ?? "—",
    tense: roll.tense_mood?.lemma ?? "—",
    frame: roll.syntactic_frame?.lemma ?? "—",
    clause_form: roll.clause_form?.lemma ?? "—",
    clause_negative: getClauseCode(roll.clause_form) === "negative",
    tense_instruction: practiceInputInstruction(
      getTenseCode(roll.tense_mood),
      getClauseCode(roll.clause_form) === "negative"
    ),
    tense_code: getTenseCode(roll.tense_mood),
    line1_prompt: prompt.line1_prompt,
    line2_instruction: prompt.line2_instruction,
    gender_caption: practicePromptGenderCaption(prompt, roll),
    line2_required: line2Required,
    user_line1: report.userLine1,
    user_line2: report.userLine2,
    canonical_line1: expected.line1,
    canonical_line2: expected.line2,
    line1_correct,
    line2_correct,
    // Prefer the stored overview (French primary + optional English twin).
    // Fall back to a fresh deterministic English summary for older attempts.
    feedback_summary:
      report.feedbackSummary.trim() ||
      renderBottleneckOverview({
        analysis,
        roll,
        line1Correct: line1_correct,
        line2Correct: line2_correct,
      }),
    feedback_summary_en: report.feedbackSummaryEn.trim() || undefined,
    error_tags: report.errorNodes.map((id) => ({
      id,
      label: practiceErrorLabel(id, getNodeById(id) ?? undefined),
    })),
    phrase_glosses: buildPhraseGlossTargets(roll),
    diff_options: {
      subjectLemma: roll.subject?.lemma ?? "",
      subjectPronoun: subject.pronoun,
      complementNoun: roll.complement_noun,
      articleOfNegation: shouldApplyArticleOfNegation(roll),
      pastParticiple: getVerbMeta(roll.verb).past_participle ?? undefined,
    },
    conjugation_table,
  };
}
