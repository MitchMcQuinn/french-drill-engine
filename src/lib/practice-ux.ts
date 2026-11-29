/** Chrome autofill overlays Practice fields unless this is set on the form and inputs. */
export const PRACTICE_INPUT_AUTOCOMPLETE = "off" as const;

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
