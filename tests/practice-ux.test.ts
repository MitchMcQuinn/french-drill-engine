import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  PRACTICE_ACCENT_BAR_MD_MIN_WIDTH,
  PRACTICE_ACCENT_BAR_VISIBILITY_CLASS,
  PRACTICE_EXERCISE_CARD_CLASS,
  PRACTICE_EXERCISE_FADE_CLASS,
  PRACTICE_EXERCISE_SKELETON_PULSE_CLASS,
  PRACTICE_INPUT_AUTOCAPITALIZE,
  PRACTICE_INPUT_AUTOCOMPLETE,
  PRACTICE_INPUT_AUTOCORRECT,
  PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS,
  advancePracticeTaskStep,
  breakdownScrollIntoViewOptions,
  createPracticeFieldNonce,
  gradeActionsScrollIntoViewOptions,
  practiceCheckGradesAnswer,
  practiceExerciseSurface,
  practiceClozePlaceholder,
  practiceLine1Placeholder,
  practiceLine2Placeholder,
  practiceLineFieldName,
  practiceLinePredictiveTextProps,
  practicePassFixLabel,
  practiceStickyGradeSummary,
  practiceStreakAfterGradedAttempt,
  practiceStreakAfterSkippedOrRegenerated,
  practiceSubmitEnabled,
  promptScrollIntoViewOptions,
  resetPracticeChromeOnNext,
  shouldShowPracticeAccentBar,
  shouldShowPracticeLine2,
  shouldShowPracticeWeightChips,
  shouldShowStickyGradeFooter,
} from "@/lib/practice-ux";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");

describe("Practice UX chrome", () => {
  it("turns Chrome autocomplete off", () => {
    expect(PRACTICE_INPUT_AUTOCOMPLETE).toBe("off");
  });

  it("turns autocapitalize and autocorrect off", () => {
    expect(PRACTICE_INPUT_AUTOCAPITALIZE).toBe("none");
    expect(PRACTICE_INPUT_AUTOCORRECT).toBe("off");
  });

  it("uses a unique name per mount so Chrome cannot replay previous entries", () => {
    const nonce = createPracticeFieldNonce();
    expect(nonce.length).toBeGreaterThan(7);
    expect(practiceLineFieldName(1, nonce)).toBe(`fd-l1-${nonce}`);
    expect(practiceLineFieldName(2, nonce)).not.toBe(practiceLineFieldName(1, nonce));
    const props = practiceLinePredictiveTextProps(1, nonce);
    expect(props.autoComplete).toBe("off");
    expect(props.autoCapitalize).toBe("none");
    expect(props.autoCorrect).toBe("off");
    expect(props.spellCheck).toBe(false);
    expect(props.name).toBe(`fd-l1-${nonce}`);
  });

  it("counts streak only on graded attempts", () => {
    expect(practiceStreakAfterGradedAttempt(2, true)).toBe(3);
    expect(practiceStreakAfterGradedAttempt(2, false)).toBe(0);
    expect(practiceStreakAfterSkippedOrRegenerated(2)).toBe(2);
  });

  it("collapses Hint and Grammar Breakdown on Next", () => {
    expect(resetPracticeChromeOnNext()).toEqual({
      showHint: false,
      showBreakdown: false,
      taskStep: "line1",
    });
  });

  it("scrolls the new prompt to the start of the viewport", () => {
    expect(promptScrollIntoViewOptions()).toEqual({
      behavior: "smooth",
      block: "start",
    });
  });

  it("wires autocomplete, collapse, and scroll into DrillWorkspace", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("autoComplete={PRACTICE_INPUT_AUTOCOMPLETE}");
    expect(src).toContain("practiceLinePredictiveTextProps");
    expect(src).not.toMatch(/autoCapitalize="sentences"/);
    expect(src).toContain("resetPracticeChromeOnNext");
    expect(src).toContain("setShowBreakdown(chrome.showBreakdown)");
    expect(src).toContain("scrollIntoView(promptScrollIntoViewOptions())");
    expect(src).toContain("promptAnchorRef");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });

  it("never shows the Practice accent bar on a 390 mobile viewport", () => {
    expect(PRACTICE_ACCENT_BAR_MD_MIN_WIDTH).toBe(768);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 390, hoverNoneAndCoarsePointer: false })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 390, hoverNoneAndCoarsePointer: true })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 767, hoverNoneAndCoarsePointer: false })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 1280, hoverNoneAndCoarsePointer: true })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 1280, hoverNoneAndCoarsePointer: false })
    ).toBe(true);
  });

  it("keeps the accent bar CSS hidden below md and on coarse pointers", () => {
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("hidden");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("md:block");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain(
      "[@media(hover:none)_and_(pointer:coarse)]:hidden!"
    );
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
  });

  it("lifts the form actions above the sticky footer after grade on mobile", () => {
    expect(gradeActionsScrollIntoViewOptions()).toEqual({
      behavior: "smooth",
      block: "end",
    });
  });

  it("scrolls Grammar Breakdown to the start of the viewport when opened", () => {
    expect(breakdownScrollIntoViewOptions()).toEqual({
      behavior: "smooth",
      block: "start",
    });
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("toggleBreakdown");
    expect(src).toContain("pendingBreakdownScrollRef");
    expect(src).toContain("breakdownAnchorRef");
    expect(src).toContain("scrollIntoView(breakdownScrollIntoViewOptions())");
    expect(src).toContain("scroll-mt-32 md:scroll-mt-20");
  });

  it("labels L1/L2 as PASS or FIX for the sticky grade footer", () => {
    expect(practicePassFixLabel(true)).toBe("PASS");
    expect(practicePassFixLabel(false)).toBe("FIX");
    expect(
      practiceStickyGradeSummary({ line1_correct: true, line2_correct: false })
    ).toEqual({ line1: "PASS", line2: "FIX" });
    expect(
      practiceStickyGradeSummary({ line1_correct: true, line2_correct: true })
    ).toEqual({ line1: "PASS", line2: "PASS" });
  });

  it("shows the sticky Next + PASS/FIX footer at 390px after grade, not on desktop", () => {
    expect(PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS).toBe("md:hidden");
    expect(
      shouldShowStickyGradeFooter({ hasGradeResult: true, viewportWidth: 390 })
    ).toBe(true);
    expect(
      shouldShowStickyGradeFooter({ hasGradeResult: true, viewportWidth: 767 })
    ).toBe(true);
    expect(
      shouldShowStickyGradeFooter({ hasGradeResult: true, viewportWidth: 768 })
    ).toBe(false);
    expect(
      shouldShowStickyGradeFooter({ hasGradeResult: true, viewportWidth: 1280 })
    ).toBe(false);
    expect(
      shouldShowStickyGradeFooter({ hasGradeResult: false, viewportWidth: 390 })
    ).toBe(false);
  });

  it("wires the mobile sticky grade footer and keeps inline Next on desktop", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS");
    expect(src).toContain('data-practice-chrome="sticky-grade-footer"');
    expect(src).toContain("practiceStickyGradeSummary");
    expect(src).toContain("Grade summary and next drill");
    expect(src).toContain("max-md:pb-24");
    expect(src).toContain("formActionsRef");
    expect(src).toContain("max-md:scroll-mb-24");
    expect(src).toContain("scrollIntoView(gradeActionsScrollIntoViewOptions())");
    expect(src).toContain(
      'className="hidden md:inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md border border-zinc-600 bg-black text-white text-sm font-medium hover:border-white transition-colors cursor-pointer"'
    );
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});

describe("Practice one line at a time", () => {
  it("hides Line 2 until after Line 1 Check", () => {
    expect(shouldShowPracticeLine2("line1")).toBe(false);
    expect(shouldShowPracticeLine2("line2")).toBe(true);
    expect(practiceCheckGradesAnswer("line1")).toBe(false);
    expect(practiceCheckGradesAnswer("line2")).toBe(true);
    expect(advancePracticeTaskStep("line1")).toBe("line2");
    expect(advancePracticeTaskStep("line2")).toBe("line2");
  });

  it("enables Check on the active line only", () => {
    expect(practiceSubmitEnabled("line1", "", "")).toBe(false);
    expect(practiceSubmitEnabled("line1", "Les voyageuses sont descendues.", "")).toBe(true);
    expect(practiceSubmitEnabled("line2", "Les voyageuses sont descendues.", "")).toBe(false);
    expect(
      practiceSubmitEnabled(
        "line2",
        "Les voyageuses sont descendues.",
        "Elles en sont descendues."
      )
    ).toBe(true);
  });

  it("uses this cloze as the placeholder instead of a suitcase example", () => {
    const cloze = "Les voyageuses ______ de l'escalier.";
    expect(practiceClozePlaceholder(cloze)).toBe("Les voyageuses ___ de l'escalier.");
    expect(practiceLine1Placeholder(cloze)).toBe("Les voyageuses ___ de l'escalier.");
    expect(practiceLine2Placeholder(cloze)).toBe("Les voyageuses ___ de l'escalier.");
    expect(practiceLine1Placeholder("Claire et Sophie ne ______ pas ______ de l'escalier.")).toBe(
      "Claire et Sophie ne ___ pas ___ de l'escalier."
    );
    expect(practiceLine1Placeholder("Tu ______ descendu une clé.")).not.toMatch(/valises/i);
  });

  it("hides engine weight chips from Practice learners", () => {
    expect(shouldShowPracticeWeightChips()).toBe(false);
  });

  it("wires sequential Line 2, matching placeholders, and hidden weight chips", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("shouldShowPracticeLine2");
    expect(src).toContain("practiceCheckGradesAnswer");
    expect(src).toContain("practiceLine1Placeholder");
    expect(src).toContain("practiceLine2Placeholder");
    expect(src).toContain("shouldShowPracticeWeightChips");
    expect(src).toContain('data-practice-task={taskStep}');
    expect(src).toContain('data-practice-chrome="line2-task"');
    expect(src).toContain("setTaskStep(chrome.taskStep)");
    expect(src).not.toContain("Marie a descendu les valises");
    expect(src).not.toContain("Elle les a descendues");
    expect(src).toContain("shouldShowPracticeWeightChips()");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});

describe("Next Exercise transition", () => {
  const GLOBALS = path.resolve(process.cwd(), "src/app/globals.css");

  it("shows a skeleton while generate is in flight even if the previous drill is still in memory", () => {
    expect(practiceExerciseSurface(true, true)).toBe("skeleton");
    expect(practiceExerciseSurface(true, false)).toBe("skeleton");
    expect(practiceExerciseSurface(false, true)).toBe("drill");
    expect(practiceExerciseSurface(false, false)).toBe("skeleton");
  });

  it("keeps card chrome, fades the swap, and never leaves an empty hole", () => {
    expect(PRACTICE_EXERCISE_CARD_CLASS).toContain("rounded-xl");
    expect(PRACTICE_EXERCISE_CARD_CLASS).toContain("border-zinc-800");
    expect(PRACTICE_EXERCISE_FADE_CLASS).toBe("practice-exercise-fade");
    expect(PRACTICE_EXERCISE_SKELETON_PULSE_CLASS).toContain("animate-pulse");
    const css = fs.readFileSync(GLOBALS, "utf8");
    expect(css).toContain("@keyframes practiceFadeIn");
    expect(css).toContain(".practice-exercise-fade");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("wires the skeleton swap into DrillWorkspace and keeps the accent bar off mobile", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("practiceExerciseSurface(loadingExercise, Boolean(drill))");
    expect(src).toContain('data-practice-exercise-surface="skeleton"');
    expect(src).toContain('data-practice-exercise-surface="drill"');
    expect(src).toContain("PRACTICE_EXERCISE_FADE_CLASS");
    expect(src).toContain("PRACTICE_EXERCISE_SKELETON_PULSE_CLASS");
    const skeletonBlock = src.slice(
      src.indexOf('data-practice-exercise-surface="skeleton"'),
      src.indexOf('data-practice-exercise-surface="drill"')
    );
    expect(skeletonBlock).not.toContain("PRACTICE_EXERCISE_FADE_CLASS");
    expect(src).toContain("setFocusedField(null)");
    expect(src).not.toContain("loadingExercise && !drill");
    expect(src).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
