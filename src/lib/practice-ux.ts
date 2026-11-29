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

/** Scroll the new cloze into view after Next (sticky nav sits above the card). */
export function promptScrollIntoViewOptions(): ScrollIntoViewOptions {
  return { behavior: "smooth", block: "start" };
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
