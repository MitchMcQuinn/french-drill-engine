import type { GradeOutput } from "@/lib/types";

/**
 * Gemini JSON often writes French elision as a backslash-apostrophe
 * (n\'a, l\'a) because it treats apostrophes like JS/Python string escapes.
 * Learners should see n'a / l'a.
 */
export function unescapeGraderApostrophes(text: string): string {
  return text.replace(/\\+'/g, "'");
}

export function unescapeGradeOutput(grade: GradeOutput): GradeOutput {
  return {
    ...grade,
    feedback_summary: unescapeGraderApostrophes(grade.feedback_summary),
    feedback_summary_en: grade.feedback_summary_en
      ? unescapeGraderApostrophes(grade.feedback_summary_en)
      : undefined,
    canonical_correction: unescapeGraderApostrophes(grade.canonical_correction),
    canonical_line1: unescapeGraderApostrophes(grade.canonical_line1),
    canonical_line2: unescapeGraderApostrophes(grade.canonical_line2),
  };
}
