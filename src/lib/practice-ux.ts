import { frameRequiresLine2 } from "@/lib/engine/constraints";

/** Chrome autofill overlays Practice fields unless this is set on the form and inputs. */
export const PRACTICE_INPUT_AUTOCOMPLETE = "off" as const;

/** Sentence autocapitalize feeds mobile predictive text; keep IME capitalization off. */
export const PRACTICE_INPUT_AUTOCAPITALIZE = "none" as const;

export const PRACTICE_INPUT_AUTOCORRECT = "off" as const;

export interface PracticeChromeAfterNext {
  showHint: boolean;
  showBreakdown: boolean;
}

/** Collapse Hint and Grammar Breakdown when the learner presses Next / New Exercise. */
export function resetPracticeChromeOnNext(): PracticeChromeAfterNext {
  return { showHint: false, showBreakdown: false };
}

export type PracticeExerciseSurface = "skeleton" | "drill";

/**
 * While generate is in flight, show a skeleton even if the previous drill is
 * still in memory. That clears the old cloze instead of letting it linger.
 */
export function practiceExerciseSurface(
  loadingExercise: boolean,
  hasDrill: boolean
): PracticeExerciseSurface {
  if (loadingExercise || !hasDrill) return "skeleton";
  return "drill";
}

/** Same outer chrome as the live exercise card — not an empty collapsed hole. */
export const PRACTICE_EXERCISE_CARD_CLASS =
  "rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden scroll-mt-20" as const;

export const PRACTICE_EXERCISE_FADE_CLASS = "practice-exercise-fade" as const;

export const PRACTICE_EXERCISE_SKELETON_PULSE_CLASS =
  "rounded bg-zinc-800 animate-pulse" as const;

/** Streak counts graded attempts only. A correct grade increments; a wrong grade resets. */
export function practiceStreakAfterGradedAttempt(prev: number, isCorrect: boolean): number {
  return isCorrect ? prev + 1 : 0;
}

/** New Exercise / silent gate regenerations are not attempts. Leave streak alone. */
export function practiceStreakAfterSkippedOrRegenerated(prev: number): number {
  return prev;
}

/**
 * Pronoun-rewrite frames show Line 2 from the start.
 * Core être/avoir conjugation frames are Line 1 only.
 */
export function shouldShowPracticeLine2(frameCode?: string): boolean {
  if (!frameCode) return true;
  return frameRequiresLine2(frameCode);
}

/** One-line drills omit the Line 1 prefix; two-line drills keep it. */
export function practiceConjugationCardTitle(showLine2: boolean): string {
  return showLine2 ? "Line 1 — Conjugation & Auxiliary" : "Conjugation & Auxiliary";
}

export function practiceResponseFieldLabel(showLine2: boolean): string {
  return showLine2 ? "Line 1 Response" : "Response";
}

export function practiceLine1DiffTitle(showLine2: boolean): string {
  return showLine2 ? "Line 1 Diff" : "Diff";
}

export function practiceSubmitEnabled(
  line1: string,
  line2: string,
  requireLine2 = true
): boolean {
  if (line1.trim().length === 0) return false;
  if (!requireLine2) return true;
  return line2.trim().length > 0;
}

const TENSE_RESPONSE_PHRASE: Record<string, string> = {
  passe_compose: "dans le passé composé",
  plus_que_parfait: "dans le plus-que-parfait",
  infinitif_passe: "à l'infinitif passé",
  indicatif_present: "à l'indicatif présent",
  imparfait: "à l'imparfait",
  imperatif_present: "à l'impératif présent",
  futur_proche: "au futur proche",
};

/** Brief French cue above the two response fields. */
export function practiceInputInstruction(tenseCode: string): string {
  const phrase = TENSE_RESPONSE_PHRASE[tenseCode] ?? "dans le passé composé";
  return `Écrivez la réponse ${phrase}.`;
}

/** Compact cloze underscores so the input placeholder is this drill, not a suitcase example. */
export function practiceClozePlaceholder(line1Prompt: string): string {
  return line1Prompt.replace(/_{2,}/g, "___").replace(/\s+/g, " ").trim();
}

export function practiceLine1Placeholder(line1Prompt: string): string {
  return practiceClozePlaceholder(line1Prompt);
}

export function practiceLine2Placeholder(line1Prompt: string): string {
  return practiceClozePlaceholder(line1Prompt);
}

/** Engine weight chips (`aux_eviction 76.8→87.6`) stay on Analytics, not Practice. */
export function shouldShowPracticeWeightChips(): boolean {
  return false;
}

/** Scroll the new cloze into view after Next (sticky nav sits above the card). */
export function promptScrollIntoViewOptions(): ScrollIntoViewOptions {
  return { behavior: "smooth", block: "start" };
}

/**
 * Grammar Breakdown mounts below the grade panel. Scroll it into view when
 * the learner opens it so the chevron does not look like a no-op on mobile.
 */
export function breakdownScrollIntoViewOptions(): ScrollIntoViewOptions {
  return { behavior: "smooth", block: "start" };
}

/**
 * After Check Answer on a short mobile drill, keep Grammar Breakdown / Check
 * above the sticky Next footer instead of under it.
 */
export function gradeActionsScrollIntoViewOptions(): ScrollIntoViewOptions {
  return { behavior: "smooth", block: "end" };
}

export type PracticePassFixLabel = "PASS" | "FIX";

export function practicePassFixLabel(correct: boolean): PracticePassFixLabel {
  return correct ? "PASS" : "FIX";
}

/** One-line L1/L2 PASS/FIX for the mobile sticky grade footer. */
export function practiceStickyGradeSummary(grade: {
  line1_correct: boolean;
  line2_correct: boolean;
}): { line1: PracticePassFixLabel; line2: PracticePassFixLabel } {
  return {
    line1: practicePassFixLabel(grade.line1_correct),
    line2: practicePassFixLabel(grade.line2_correct),
  };
}

/** Per-mount token so Chrome cannot key previous-entry history on a stable field name. */
export function createPracticeFieldNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  }
  return Math.random().toString(36).slice(2, 14);
}

export function practiceLineFieldName(line: 1 | 2, nonce: string): string {
  return `fd-l${line}-${nonce}`;
}

/** Tailwind classes that keep the Practice accent bar off phones (md+ hover pointers only). */
export const PRACTICE_ACCENT_BAR_VISIBILITY_CLASS =
  "hidden md:block [@media(hover:none)_and_(pointer:coarse)]:hidden!" as const;

/** Tailwind `md` breakpoint: never show the accent bar at 390 or any sub-md width. */
export const PRACTICE_ACCENT_BAR_MD_MIN_WIDTH = 768;

/** The accent bar is desktop-only. Mobile keyboards already type accents. */
export function shouldShowPracticeAccentBar(params: {
  viewportWidth: number;
  hoverNoneAndCoarsePointer: boolean;
}): boolean {
  if (params.hoverNoneAndCoarsePointer) return false;
  if (params.viewportWidth < PRACTICE_ACCENT_BAR_MD_MIN_WIDTH) return false;
  return true;
}

/**
 * After Check Answer, hide New Exercise / streak and the cloze card.
 * Only the grade panel and Next remain.
 */
export function shouldShowPracticeExerciseChrome(hasGradeResult: boolean): boolean {
  return !hasGradeResult;
}

/**
 * After Check Answer, park Next + PASS/FIX in a mobile-only sticky footer so
 * they are not trapped above a long diff. Desktop keeps the inline Next.
 */
export const PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS = "md:hidden" as const;

export function shouldShowStickyGradeFooter(params: {
  hasGradeResult: boolean;
  viewportWidth: number;
}): boolean {
  if (!params.hasGradeResult) return false;
  return params.viewportWidth < PRACTICE_ACCENT_BAR_MD_MIN_WIDTH;
}

/** Native attrs that suppress autocomplete, autocapitalize, autocorrect, and spellcheck. */
export function practiceLinePredictiveTextProps(line: 1 | 2, nonce: string) {
  return {
    autoComplete: PRACTICE_INPUT_AUTOCOMPLETE,
    autoCapitalize: PRACTICE_INPUT_AUTOCAPITALIZE,
    autoCorrect: PRACTICE_INPUT_AUTOCORRECT,
    spellCheck: false as const,
    name: practiceLineFieldName(line, nonce),
    "data-1p-ignore": "true",
    "data-lpignore": "true",
  };
}
