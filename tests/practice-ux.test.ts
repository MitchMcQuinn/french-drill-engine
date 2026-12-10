import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  PRACTICE_ACCENT_BAR_MD_MIN_WIDTH,
  PRACTICE_ACCENT_BAR_VISIBILITY_CLASS,
  PRACTICE_EXERCISE_CARD_CLASS,
  PRACTICE_INPUT_INSTRUCTION_CLASS,
  PRACTICE_EXERCISE_FADE_CLASS,
  PRACTICE_INPUT_AUTOCAPITALIZE,
  PRACTICE_INPUT_AUTOCOMPLETE,
  PRACTICE_INPUT_AUTOCORRECT,
  PRACTICE_GRADE_FOOTER_CLEARANCE_CLASS,
  PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS,
  breakdownScrollIntoViewOptions,
  createPracticeFieldNonce,
  gradeActionsScrollIntoViewOptions,
  practiceExerciseSurface,
  PRACTICE_LINE1_PLACEHOLDER,
  PRACTICE_LINE2_PLACEHOLDER,
  PRACTICE_LINE1_FIELD_TOOLTIP,
  PRACTICE_LINE2_FIELD_TOOLTIP,
  clozeInputMaxPx,
  clozeInputWidthCh,
  composeAffixedAnswer,
  composeClozeAnswer,
  line2InvariantAffixes,
  practiceConjugationCardTitle,
  practiceConjugationGradeChip,
  practiceInputInstruction,
  practiceInputInstructionParts,
  practiceLine1DiffTitle,
  practiceLine1Placeholder,
  practiceLine2Placeholder,
  practiceLineFieldName,
  practiceLinePredictiveTextProps,
  practicePassFixLabel,
  practiceResponseFieldLabel,
  practiceTransformationCardTitle,
  practiceTransformationDiffTitle,
  practiceTransformationFieldLabel,
  practiceTransformationGradeChip,
  practiceStickyGradeSummary,
  PRACTICE_SESSION_STORAGE_KEY,
  PRACTICE_SESSION_VERSION,
  emptyPracticeSession,
  parsePracticeSession,
  practiceSessionSnapshot,
  clozePromptHasNegation,
  clozePromptParts,
  stripVisibleClozeNegation,
  longestCorrectStreakFromAttempts,
  PRACTICE_CLOZE_ACCENT_CLASS,
  PRACTICE_CLOZE_BLANK_CLASS,
  practiceAttemptCountsForStreak,
  practiceStreakAfterAttempt,
  practiceStreakAfterGradedAttempt,
  practiceStreakAfterSkippedOrRegenerated,
  practiceSubmitEnabled,
  practiceReplayHref,
  practiceLogResponseTeaser,
  practiceLogPreviewLineCorrect,
  promptScrollIntoViewOptions,
  replayAttemptIdFromSearch,
  resetPracticeChromeOnNext,
  serializePracticeSession,
  shouldRestorePracticeDrill,
  shouldShowPracticeAccentBar,
  PRACTICE_NEW_EXERCISE_COOLDOWN_MS,
  PRACTICE_NEW_EXERCISE_ICON_CLASS,
  PRACTICE_STREAK_COUNT_CLASS,
  PRACTICE_STREAK_PILL_CLASS,
  PRACTICE_VERB_LEMMA_CHIP_CLASS,
  practiceNewExerciseControlsLocked,
  practiceVerbGloss,
  shouldShowPracticeExerciseChrome,
  shouldShowPracticeLine2,
  shouldShowPracticeNewExercise,
  shouldShowPracticeWeightChips,
  shouldShowStickyGradeFooter,
  adaptiveLikelihoodIncreasePercent,
  practiceErrorLikelihoodChips,
  practiceErrorLikelihoodChipText,
} from "@/lib/practice-ux";
import type { GeneratedDrillPayload } from "@/lib/types";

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
    expect(practiceAttemptCountsForStreak("replay")).toBe(false);
    expect(practiceAttemptCountsForStreak("catalog")).toBe(true);
    expect(practiceStreakAfterAttempt(2, true, false)).toBe(2);
    expect(practiceStreakAfterAttempt(2, false, false)).toBe(2);
    expect(practiceStreakAfterAttempt(2, true, true)).toBe(3);
  });

  it("puts a black streak chip with a white border and yellow count in the app header", () => {
    expect(shouldShowPracticeNewExercise("user")).toBe(false);
    expect(shouldShowPracticeNewExercise(null)).toBe(false);
    expect(shouldShowPracticeNewExercise("admin")).toBe(true);
    expect(shouldShowPracticeNewExercise("super_admin")).toBe(true);
    expect(PRACTICE_STREAK_PILL_CLASS).toContain("bg-black");
    expect(PRACTICE_STREAK_PILL_CLASS).toContain("border-white");
    expect(PRACTICE_STREAK_PILL_CLASS).toContain("text-white");
    expect(PRACTICE_STREAK_PILL_CLASS).not.toContain("purple");
    expect(PRACTICE_STREAK_COUNT_CLASS).toContain("text-yellow-400");
    expect(PRACTICE_STREAK_PILL_CLASS).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
    expect(PRACTICE_VERB_LEMMA_CHIP_CLASS).toContain("text-yellow-400");
    expect(PRACTICE_NEW_EXERCISE_ICON_CLASS).toContain("h-6 w-6");
    expect(practiceVerbGloss({ metadata: { gloss: "to open" } })).toBe("to open");
    expect(practiceVerbGloss({ metadata: { gloss: "  " } })).toBeNull();
    expect(practiceVerbGloss({ metadata: {} })).toBeNull();
    const src = fs.readFileSync(WORKSPACE, "utf8");
    const chipSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/VerbLemmaChip.tsx"),
      "utf8"
    );
    expect(src).toContain("[data-app-header-end]");
    expect(src).toContain("createPortal");
    expect(src).toContain("PRACTICE_STREAK_PILL_CLASS");
    expect(src).toContain("PRACTICE_STREAK_COUNT_CLASS");
    expect(src).toContain("VerbLemmaChip");
    expect(src).toContain("practiceVerbGloss");
    expect(src).toContain("PRACTICE_NEW_EXERCISE_ICON_CLASS");
    expect(src).toContain("shouldShowPracticeNewExercise");
    expect(src).toContain('aria-label="New Exercise"');
    expect(src).toContain("PRACTICE_NEW_EXERCISE_COOLDOWN_MS");
    expect(src).toContain("practiceNewExerciseControlsLocked");
    expect(src).toContain("armNewExerciseCooldown");
    expect(src).toContain("newExerciseLocked");
    expect(src).toContain('inline-flex items-center gap-1.5 shrink-0');
    expect(src.lastIndexOf("className={PRACTICE_NEW_EXERCISE_ICON_CLASS}")).toBeLessThan(
      src.lastIndexOf("<VerbLemmaChip")
    );
    expect(chipSrc).toContain("PRACTICE_VERB_LEMMA_CHIP_CLASS");
    expect(chipSrc).toContain('data-practice-chrome="verb-lemma-gloss"');
    expect(chipSrc).toContain("role=\"tooltip\"");
    expect(src).not.toContain(">New Exercise<");
    expect(src).not.toContain("text-emerald-300 font-mono text-xs");
  });

  it("freezes New Exercise taps during load and for 2s after the drill lands", () => {
    expect(PRACTICE_NEW_EXERCISE_COOLDOWN_MS).toBe(2000);
    expect(practiceNewExerciseControlsLocked(true, false)).toBe(true);
    expect(practiceNewExerciseControlsLocked(false, true)).toBe(true);
    expect(practiceNewExerciseControlsLocked(false, false)).toBe(false);
  });

  it("records the longest consecutive correct streak in chronological order", () => {
    expect(longestCorrectStreakFromAttempts([])).toBe(0);
    expect(
      longestCorrectStreakFromAttempts([
        { is_correct: true, created_at: "2026-12-02T10:00:00.000Z" },
        { is_correct: true, created_at: "2026-12-02T11:00:00.000Z" },
        { is_correct: false, created_at: "2026-12-02T12:00:00.000Z" },
        { is_correct: true, created_at: "2026-12-02T13:00:00.000Z" },
        { is_correct: true, created_at: "2026-12-02T14:00:00.000Z" },
        { is_correct: true, created_at: "2026-12-02T15:00:00.000Z" },
      ])
    ).toBe(3);
    expect(
      longestCorrectStreakFromAttempts([
        { is_correct: true, created_at: "2026-12-02T10:00:00.000Z" },
        { is_correct: true, created_at: "2026-12-02T11:00:00.000Z", counts_for_streak: false },
        { is_correct: true, created_at: "2026-12-02T12:00:00.000Z", counts_for_streak: false },
        { is_correct: true, created_at: "2026-12-02T13:00:00.000Z" },
      ])
    ).toBe(2);
    expect(
      longestCorrectStreakFromAttempts([
        { is_correct: true, created_at: "2026-12-02T16:00:00.000Z" },
        { is_correct: true, created_at: "2026-12-02T10:00:00.000Z" },
        { is_correct: false, created_at: "2026-12-02T12:00:00.000Z" },
      ])
    ).toBe(1);
  });

  it("restores a saved drill and streak instead of generating on refresh", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("PRACTICE_SESSION_STORAGE_KEY");
    expect(src).toContain("parsePracticeSession");
    expect(src).toContain("shouldRestorePracticeDrill");
    expect(src).toContain("serializePracticeSession");
    expect(src).not.toMatch(/useEffect\(\(\) => \{\s*loadNextExercise\(\);/);
  });

  it("collapses Hint and Grammar Breakdown on Next", () => {
    expect(resetPracticeChromeOnNext()).toEqual({
      showHint: false,
      showBreakdown: false,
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

  it("hides New Exercise and the cloze card after Check Answer", () => {
    expect(shouldShowPracticeExerciseChrome(false)).toBe(true);
    expect(shouldShowPracticeExerciseChrome(true)).toBe(false);
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("shouldShowPracticeExerciseChrome");
    expect(src).toContain("showExerciseChrome");
    expect(src).toContain("showNewExercise");
    expect(src).toContain('data-practice-chrome="practice-header"');
    expect(src).toContain('data-practice-chrome="grade-result"');
    expect(src).toContain('data-practice-chrome="grade-next"');
    expect(src).toContain("gradeResultRef");
    expect(src).not.toContain("Syntax &amp; Conjugation Practice");
    expect(src).not.toContain("Fill Line 1 by conjugating the verb");
    expect(src).not.toContain("Target Structure");
    expect(src).not.toContain("target_verb_display");
    expect(src).toContain('data-practice-chrome="verb-reference"');
    expect(src).toContain("conjugation_table");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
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
    expect(src).toContain("PRACTICE_GRADE_FOOTER_CLEARANCE_CLASS");
    expect(PRACTICE_GRADE_FOOTER_CLEARANCE_CLASS).toContain("9rem");
    expect(src).not.toContain("max-md:pb-24");
    expect(src).toContain("formActionsRef");
    expect(src).toContain("max-md:scroll-mb-24");
    expect(src).toContain("gradeResultRef");
    expect(src).toContain("scrollIntoView(promptScrollIntoViewOptions())");
    expect(src).toContain('data-practice-chrome="grade-next"');
    expect(src).toContain(
      'className="hidden md:inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-white text-black text-sm font-semibold hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"'
    );
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});

describe("Practice both lines at once", () => {
  it("shows Line 2 from the start so Check Answer grades immediately", () => {
    expect(shouldShowPracticeLine2()).toBe(true);
    expect(shouldShowPracticeLine2("labile_intransitive")).toBe(true);
  });

  it("hides Line 2 on core être/avoir conjugation frames", () => {
    expect(shouldShowPracticeLine2("core_etre")).toBe(false);
    expect(shouldShowPracticeLine2("core_avoir")).toBe(false);
    expect(shouldShowPracticeLine2("core_aux_etre")).toBe(false);
    expect(shouldShowPracticeLine2("core_aux_avoir")).toBe(false);
  });

  it("omits Line 1 / Line 2 from card titles, fields, diffs, and grade chips", () => {
    expect(practiceConjugationCardTitle()).toBe("Conjugation & Auxiliary");
    expect(practiceResponseFieldLabel()).toBe("Response");
    expect(practiceLine1DiffTitle()).toBe("Review");
    expect(practiceTransformationCardTitle()).toBe("Pronoun / Clause Transformation");
    expect(practiceTransformationFieldLabel()).toBe("Transformation");
    expect(practiceTransformationDiffTitle()).toBe("Transformation Review");
    expect(practiceLine1DiffTitle()).not.toMatch(/diff/i);
    expect(practiceTransformationDiffTitle()).not.toMatch(/diff/i);
    expect(practiceConjugationGradeChip()).toBe("CONJ");
    expect(practiceTransformationGradeChip()).toBe("TRANS");
    expect(practiceConjugationCardTitle()).not.toMatch(/line\s*1/i);
    expect(practiceTransformationCardTitle()).not.toMatch(/line\s*2/i);
    expect(practiceResponseFieldLabel()).not.toMatch(/line\s*1/i);
    expect(practiceTransformationFieldLabel()).not.toMatch(/line\s*2/i);
  });

  it("enables Check only when both lines have a response", () => {
    expect(practiceSubmitEnabled("", "")).toBe(false);
    expect(practiceSubmitEnabled("Les voyageuses sont descendues.", "")).toBe(false);
    expect(practiceSubmitEnabled("", "Elles en sont descendues.")).toBe(false);
    expect(
      practiceSubmitEnabled("Les voyageuses sont descendues.", "Elles en sont descendues.")
    ).toBe(true);
    expect(practiceSubmitEnabled("Marie est à la gare.", "", false)).toBe(true);
  });

  it("puts a brief French tense instruction above the Line 1 cloze", () => {
    expect(practiceInputInstruction("passe_compose")).toBe(
      "Écrivez la réponse dans le passé composé."
    );
    expect(practiceInputInstruction("plus_que_parfait")).toBe(
      "Écrivez la réponse dans le plus-que-parfait."
    );
    expect(practiceInputInstruction("infinitif_passe")).toBe(
      "Écrivez la réponse à l'infinitif passé."
    );
    expect(practiceInputInstruction("indicatif_present")).toBe(
      "Écrivez la réponse à l'indicatif présent."
    );
    expect(practiceInputInstruction("imparfait")).toBe("Écrivez la réponse à l'imparfait.");
    expect(practiceInputInstruction("imperatif_present")).toBe(
      "Écrivez la réponse à l'impératif présent."
    );
    expect(practiceInputInstruction("futur_proche")).toBe("Écrivez la réponse au futur proche.");
    expect(practiceInputInstruction("unknown")).toBe("Écrivez la réponse dans le passé composé.");
    expect(practiceInputInstruction("passe_compose", true)).toBe(
      "Écrivez la réponse à la forme négative au passé composé."
    );
    expect(practiceInputInstruction("plus_que_parfait", true)).toBe(
      "Écrivez la réponse à la forme négative au plus-que-parfait."
    );
    expect(practiceInputInstruction("imparfait", true)).toBe(
      "Écrivez la réponse à la forme négative à l'imparfait."
    );
    expect(practiceInputInstruction("futur_proche", true)).toBe(
      "Écrivez la réponse à la forme négative au futur proche."
    );
    expect(practiceInputInstructionParts("imperatif_present")).toEqual({
      before: "Écrivez la réponse ",
      polarity: null,
      bridge: "à l'",
      tense: "impératif présent",
      lead: "Écrivez la réponse à l'",
    });
    expect(practiceInputInstructionParts("futur_proche")).toEqual({
      before: "Écrivez la réponse ",
      polarity: null,
      bridge: "au ",
      tense: "futur proche",
      lead: "Écrivez la réponse au ",
    });
    expect(practiceInputInstructionParts("passe_compose", true)).toEqual({
      before: "Écrivez la réponse à la ",
      polarity: "forme négative",
      bridge: "au ",
      tense: "passé composé",
      lead: "Écrivez la réponse à la forme négative au ",
    });
    const instruction = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/PracticeInputInstruction.tsx"),
      "utf8"
    );
    expect(instruction).toContain("data-practice-tense-mood");
    expect(instruction).toContain("data-practice-polarity");
    expect(instruction).toContain("PRACTICE_CLOZE_ACCENT_CLASS");
    expect(instruction).toContain('data-practice-chrome": "input-instruction"');
    expect(instruction).toContain("negative");
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    expect(workspace).toContain("negative={line1Negative}");
  });

  it("paints cloze blanks in the logo yellow and strips visible ne/pas", () => {
    expect(PRACTICE_CLOZE_ACCENT_CLASS).toBe("text-yellow-400");
    expect(PRACTICE_CLOZE_BLANK_CLASS).toContain("border-yellow-400");
    expect(clozePromptHasNegation("Les étudiants ne ______ pas ______ le dictionnaire.")).toBe(
      true
    );
    expect(clozePromptHasNegation("Marie ______ à l'hôtel.")).toBe(false);
    expect(stripVisibleClozeNegation("Vous [F/pl] ne ______ pas ______ de la cave.")).toBe(
      "Vous [F/pl] ____________ de la cave."
    );
    expect(stripVisibleClozeNegation("Julien n'______ pas sorti.")).toBe("Julien ______ sorti.");
    expect(
      stripVisibleClozeNegation("Julien ne ______ pas immédiatement ______ de cartons.")
    ).toBe("Julien ______ immédiatement ______ de cartons.");
    expect(clozePromptParts("Les étudiants ne ______ pas ______ le dictionnaire.")).toEqual([
      { kind: "text", text: "Les étudiants " },
      { kind: "blank", width: 12 },
      { kind: "text", text: " le dictionnaire." },
    ]);
    expect(clozePromptParts("Marie ______ à l'hôtel.")).toEqual([
      { kind: "text", text: "Marie " },
      { kind: "blank", width: 6 },
      { kind: "text", text: " à l'hôtel." },
    ]);
    expect(clozePromptParts("Julien n'______ pas sorti.")).toEqual([
      { kind: "text", text: "Julien " },
      { kind: "blank", width: 6 },
      { kind: "text", text: " sorti." },
    ]);
    expect(
      clozePromptParts("Julien ne ______ pas immédiatement ______ de cartons.")
    ).toEqual([
      { kind: "text", text: "Julien " },
      { kind: "blank", width: 6 },
      { kind: "text", text: " immédiatement " },
      { kind: "blank", width: 6 },
      { kind: "text", text: " de cartons." },
    ]);
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    expect(workspace).toContain("ClozePrompt");
    expect(workspace).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });

  it("uses a short inline placeholder instead of this drill’s cloze", () => {
    expect(practiceLine1Placeholder()).toBe("…");
    expect(practiceLine2Placeholder()).toBe("…");
    expect(practiceLine1Placeholder()).toBe(PRACTICE_LINE1_PLACEHOLDER);
    expect(practiceLine2Placeholder()).toBe(PRACTICE_LINE2_PLACEHOLDER);
    expect(practiceLine1Placeholder()).not.toMatch(/_{2,}|voyageuses|valise/i);
    expect(practiceLine2Placeholder()).not.toMatch(/_{2,}|voyageuses|valise/i);
    expect(PRACTICE_LINE1_FIELD_TOOLTIP).toMatch(/count as part of your answer/i);
    expect(PRACTICE_LINE1_FIELD_TOOLTIP).not.toMatch(/complete French sentence/i);
    expect(PRACTICE_LINE2_FIELD_TOOLTIP).toMatch(/before or after the field/i);
    expect(PRACTICE_LINE2_FIELD_TOOLTIP).toMatch(/Est-ce que and inversion/i);
  });

  it("hides engine weight chips from Practice learners", () => {
    expect(shouldShowPracticeWeightChips()).toBe(false);
  });

  it("builds learner-facing error likelihood chips from weight bumps", () => {
    expect(adaptiveLikelihoodIncreasePercent(50, 60)).toBe(20);
    expect(adaptiveLikelihoodIncreasePercent(80, 92)).toBe(15);
    expect(adaptiveLikelihoodIncreasePercent(50, 50)).toBe(0);
    expect(adaptiveLikelihoodIncreasePercent(0, 10)).toBe(0);

    const chips = practiceErrorLikelihoodChips([
      {
        node_id: "verb_s_interesser",
        lemma: "s'intéresser",
        before: 50,
        after: 65,
        outcome: "error",
      },
      {
        node_id: "aux_eviction",
        lemma: "Auxiliary eviction",
        before: 70,
        after: 60,
        outcome: "mastered",
      },
      {
        node_id: "clitic_order",
        lemma: "Clitic order",
        before: 40,
        after: 52,
        outcome: "error",
      },
    ]);

    expect(chips).toEqual([
      { node_id: "verb_s_interesser", label: "s'intéresser", increase_pct: 30 },
      { node_id: "clitic_order", label: "Clitic order", increase_pct: 30 },
    ]);
    expect(practiceErrorLikelihoodChipText(chips[0]!)).toBe("s'intéresser +30%");
  });

  it("wires both lines, the French instruction, static placeholders, and hidden weight chips", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("shouldShowPracticeLine2");
    expect(src).toContain("PracticeInputInstruction");
    expect(src).toContain("line1TenseCode");
    expect(src).toContain("practiceLine1Placeholder");
    expect(src).toContain("practiceLine2Placeholder");
    expect(src).toContain("shouldShowPracticeWeightChips");
    expect(src).toContain("practiceErrorLikelihoodChips");
    expect(src).toContain('data-practice-chrome="error-likelihood-chips"');
    expect(src).toContain('data-practice-chrome="line2-task"');
    const likelihoodChips = src.indexOf('data-practice-chrome="error-likelihood-chips"');
    const verbReference = src.indexOf('data-practice-chrome="verb-reference"');
    const line1Diff = src.indexOf("practiceLine1DiffTitle");
    expect(likelihoodChips).toBeGreaterThan(line1Diff);
    expect(verbReference).toBeGreaterThan(likelihoodChips);
    expect(src).toContain('data-practice-chrome="line2-input"');
    expect(src).toContain("PRACTICE_INPUT_INSTRUCTION_CLASS");
    expect(src).toContain('data-practice-chrome="line2-instruction"');
    expect(src).toContain('data-practice-chrome="hint-link"');
    expect(src).toContain("underline underline-offset-2");
    expect(src).not.toContain("Hide Hint");
    expect(src).not.toContain("EyeOff");
    expect(PRACTICE_INPUT_INSTRUCTION_CLASS).toContain("text-base");
    expect(PRACTICE_INPUT_INSTRUCTION_CLASS).toContain("font-normal");
    expect(PRACTICE_INPUT_INSTRUCTION_CLASS).not.toMatch(/font-medium|text-lg|text-sm/);
    const line2Instruction = src.indexOf('data-practice-chrome="line2-instruction"');
    expect(line2Instruction).toBeGreaterThan(src.indexOf('data-practice-chrome="line2-task"'));
    expect(src).not.toContain("text-sm sm:text-base text-zinc-100");
    expect(src).toContain(
      'practiceSubmitEnabled(line1Ready ? gradedLine1 : "", userLine2, showLine2)'
    );
    expect(src).toContain("practiceConjugationCardTitle()");
    expect(src).toContain("practiceResponseFieldLabel()");
    expect(src).toContain("practiceLine1DiffTitle()");
    expect(src).toContain("practiceTransformationCardTitle()");
    expect(src).toContain("practiceTransformationFieldLabel()");
    expect(src).toContain("practiceTransformationDiffTitle()");
    expect(src).toContain("practiceConjugationGradeChip()");
    expect(src).toContain("practiceTransformationGradeChip()");
    expect(src).not.toContain("Line 1 — Conjugation");
    expect(src).not.toContain("Line 2 — Pronoun");
    expect(src).not.toContain("Line 1 Response");
    expect(src).not.toContain("Line 2 Transformation");
    expect(src).not.toContain("Line 2 Diff");
    expect(src).not.toContain('"Diff"');
    expect(src).not.toContain("Transformation Diff");
    expect(src).not.toContain("L1:");
    expect(src).not.toContain("L2:");
    expect(src).not.toMatch(/\? "L1" : "L2"/);
    expect(src).toContain('data-practice-chrome="line1-card"');
    expect(src).toContain('data-practice-chrome="line1-input"');
    const line1Card = src.indexOf('data-practice-chrome="line1-card"');
    const inputInstruction = src.indexOf("<PracticeInputInstruction");
    const cloze = src.indexOf("data-practice-cloze");
    const line1Input = src.indexOf('data-practice-chrome="line1-input"');
    const line2Task = src.indexOf('data-practice-chrome="line2-task"');
    const line2InstructionChrome = src.indexOf('data-practice-chrome="line2-instruction"');
    const line2Input = src.indexOf('data-practice-chrome="line2-input"');
    expect(line1Card).toBeGreaterThan(-1);
    expect(inputInstruction).toBeGreaterThan(line1Card);
    expect(cloze).toBeGreaterThan(inputInstruction);
    expect(line1Input).toBeGreaterThan(cloze);
    expect(line2Task).toBeGreaterThan(line1Input);
    expect(line2InstructionChrome).toBeGreaterThan(line2Task);
    expect(line2Input).toBeGreaterThan(line2InstructionChrome);
    expect(src).not.toContain("practiceCheckGradesAnswer");
    expect(src).not.toContain("setTaskStep");
    expect(src).not.toContain("Fill Line 1 first");
    expect(src).toContain("formatGradeFeedback");
    expect(src).not.toContain("Marie a descendu les valises");
    expect(src).not.toContain("Elle les a descendues");
    expect(src).toContain("shouldShowPracticeWeightChips()");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});

describe("Inline cloze answers", () => {
  it("grows the blank with the typed answer, then stops", () => {
    expect(clozeInputWidthCh("")).toBe(6);
    expect(clozeInputWidthCh("n'est pas descendue")).toBe("n'est pas descendue".length + 1);
    expect(clozeInputWidthCh("x".repeat(80))).toBe(32);
  });

  it("caps the blank at the space left after the words in front of it", () => {
    expect(
      clozeInputMaxPx({
        containerClientWidth: 320,
        paddingLeft: 0,
        paddingRight: 0,
        borderLeft: 0,
        containerLeft: 0,
        inputLeft: 48,
      })
    ).toBe(272);
    expect(
      clozeInputMaxPx({
        containerClientWidth: 300,
        paddingLeft: 16,
        paddingRight: 16,
        borderLeft: 0,
        containerLeft: 0,
        inputLeft: 16 + 80,
        inputPaddingX: 4,
      })
    ).toBe(184);
    expect(
      clozeInputMaxPx({
        containerClientWidth: 100,
        paddingLeft: 0,
        paddingRight: 0,
        borderLeft: 0,
        containerLeft: 0,
        inputLeft: 140,
      })
    ).toBe(0);
  });

  it("grades printed cloze words as part of a blank fill", () => {
    expect(
      composeClozeAnswer("Elle ne ______ pas ______ dans la bibliothèque.", ["n'est pas descendue"])
    ).toBe("Elle n'est pas descendue dans la bibliothèque.");
    expect(
      composeClozeAnswer("Elle ______ dans la bibliothèque.", [
        "Elle n'est pas descendue dans la bibliothèque.",
      ])
    ).toBe("Elle n'est pas descendue dans la bibliothèque.");
    expect(
      composeClozeAnswer("Nous [M/pl] ______ à la gare.", ["sommes retournés"])
    ).toBe("Nous sommes retournés à la gare.");
  });

  it("pins an unchanged pronoun and drops the complement on line 2", () => {
    const affixes = line2InvariantAffixes({
      line1Prompt: "Elle ne ______ pas ______ dans la bibliothèque.",
      line2Canonical: "Elle n'y est pas descendue.",
      clauseCode: "negative",
      subjectLemma: "Elle",
      subjectPronoun: "elle",
      complementPhrase: "dans la bibliothèque",
    });
    expect(affixes.prefix).toBe("Elle ");
    expect(affixes.suffix).toBe(".");
    expect(composeAffixedAnswer(affixes.prefix, "n'y est pas descendue", affixes.suffix)).toBe(
      "Elle n'y est pas descendue."
    );
  });

  it("keeps a scenario tail outside the field and leaves named subjects inside", () => {
    const tail = line2InvariantAffixes({
      line1Prompt: "On ______ au bruit déjà, et on part.",
      line2Canonical: "On s'y intéresse déjà, et on part.",
      clauseCode: "declarative",
      subjectLemma: "On",
      subjectPronoun: "on",
      complementPhrase: "au bruit",
    });
    expect(tail.prefix).toBe("On ");
    expect(tail.suffix).toBe(" déjà, et on part.");

    const named = line2InvariantAffixes({
      line1Prompt: "Marie ______ à l'hôtel.",
      line2Canonical: "Marie y est allée.",
      clauseCode: "declarative",
      subjectLemma: "Marie",
      subjectPronoun: "elle",
      complementPhrase: "à l'hôtel",
    });
    expect(named.prefix).toBe("");
    expect(named.suffix).toBe(".");
  });

  it("does not pin a subject that questions and imperatives can move", () => {
    expect(
      line2InvariantAffixes({
        line1Prompt: "Elle ______ à l'hôtel ?",
        line2Canonical: "Y est-elle allée ?",
        clauseCode: "interrogative",
        subjectLemma: "Elle",
        subjectPronoun: "elle",
        complementPhrase: "à l'hôtel",
      }).prefix
    ).toBe("");
    expect(
      line2InvariantAffixes({
        line1Prompt: "(tu) ______ dans la bibliothèque.",
        line2Canonical: "Descends-y.",
        clauseCode: "imperative",
        subjectLemma: "Tu",
        subjectPronoun: "tu",
        complementPhrase: "dans la bibliothèque",
      }).prefix
    ).toBe("");
  });

  it("keeps the gender tag on a stable Nous prefix", () => {
    const affixes = line2InvariantAffixes({
      line1Prompt: "Nous [M/pl] ne ______ pas ______ à la gare.",
      line2Canonical: "Nous n'y sommes pas retournés.",
      clauseCode: "negative",
      subjectLemma: "Nous",
      subjectPronoun: "nous",
      complementPhrase: "à la gare",
    });
    expect(affixes.prefix).toBe("Nous [M/pl] ");
    expect(affixes.suffix).toBe(".");
    expect(composeAffixedAnswer(affixes.prefix, "n'y sommes pas retournés", affixes.suffix)).toBe(
      "Nous n'y sommes pas retournés."
    );
  });
});

describe("Practice session persistence", () => {
  const drill = {
    llm_provider: "fallback",
    prompt: {
      target_verb_display: "être",
      line1_prompt: "Claire et Sophie ______ à l'hôtel.",
      line2_instruction: "This drill grades conjugation only.",
      context_hint: "",
      expected_line1_canonical: "Claire et Sophie sont à l'hôtel.",
      expected_line2_canonical: "Claire et Sophie sont à l'hôtel.",
    },
    roll: {
      clause_form: { node_id: "clause_declarative" },
      tense_mood: { node_id: "tense_indicatif_present" },
      syntactic_frame: { node_id: "frame_core_etre" },
      verb: { node_id: "verb_etre" },
      subject: { node_id: "subj_claire_et_sophie" },
    },
  } as GeneratedDrillPayload;

  it("round-trips the current drill, drafts, grade, and streak", () => {
    const snapshot = practiceSessionSnapshot({
      streak: 4,
      drill,
      userLine1: "sont",
      userLine2: "",
      result: {
        attempt_id: "att-1",
        grade: {
          is_correct: true,
          line1_correct: true,
          line2_correct: true,
          canonical_correction: "Claire et Sophie sont à l'hôtel. → Claire et Sophie sont à l'hôtel.",
          canonical_line1: "Claire et Sophie sont à l'hôtel.",
          canonical_line2: "Claire et Sophie sont à l'hôtel.",
          feedback_summary: "Exact match! The conjugated form matches the subject and tense.",
          error_nodes: [],
          mastered_nodes: [],
        },
        weight_updates: [],
        llm_provider: "fallback",
      },
    });
    const restored = parsePracticeSession(serializePracticeSession(snapshot));
    expect(restored?.version).toBe(PRACTICE_SESSION_VERSION);
    expect(restored?.streak).toBe(4);
    expect(restored?.userLine1).toBe("sont");
    expect(restored?.drill?.prompt.line1_prompt).toBe("Claire et Sophie ______ à l'hôtel.");
    expect(restored?.result?.grade.is_correct).toBe(true);
    expect(shouldRestorePracticeDrill(restored)).toBe(true);
  });

  it("keeps streak when the saved drill is missing or corrupt", () => {
    const raw = JSON.stringify({
      version: PRACTICE_SESSION_VERSION,
      streak: 7,
      drill: { llm_provider: "fallback" },
      userLine1: "pas",
      userLine2: "",
      result: null,
    });
    const restored = parsePracticeSession(raw);
    expect(restored?.streak).toBe(7);
    expect(restored?.drill).toBeNull();
    expect(shouldRestorePracticeDrill(restored)).toBe(false);
  });

  it("rejects garbage, empty, and other versions", () => {
    expect(parsePracticeSession(null)).toBeNull();
    expect(parsePracticeSession("{")).toBeNull();
    expect(parsePracticeSession(JSON.stringify({ version: 99, streak: 3, drill }))).toBeNull();
    expect(shouldRestorePracticeDrill(emptyPracticeSession())).toBe(false);
    expect(PRACTICE_SESSION_STORAGE_KEY).toBe("french-drill-engine:practice-session");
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

  it("keeps the prompt surface borderless, fades the swap, and never leaves an empty hole", () => {
    expect(PRACTICE_EXERCISE_CARD_CLASS).toContain("scroll-mt-20");
    expect(PRACTICE_EXERCISE_CARD_CLASS).not.toMatch(/\bborder\b/);
    expect(PRACTICE_EXERCISE_CARD_CLASS).not.toMatch(/\bp-\d/);
    expect(PRACTICE_EXERCISE_FADE_CLASS).toBe("practice-exercise-fade");
    const css = fs.readFileSync(GLOBALS, "utf8");
    expect(css).toContain("@keyframes appViewIn");
    expect(css).toContain(".practice-exercise-fade");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("wires the skeleton swap into DrillWorkspace and keeps the accent bar off mobile", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("practiceExerciseSurface(");
    expect(src).toContain("loadingExercise || !sessionReady");
    expect(src).toContain('data-practice-exercise-surface="skeleton"');
    expect(src).toContain('data-practice-exercise-surface="drill"');
    expect(src).toContain("PRACTICE_EXERCISE_FADE_CLASS");
    expect(src).toContain("RollTreeWaitAnimation");
    expect(src).not.toContain("PRACTICE_EXERCISE_SKELETON_PULSE_CLASS");
    expect(src).toContain('data-practice-exercise-surface="skeleton"');
    const skeletonBlock = src.slice(
      src.indexOf('data-practice-exercise-surface="skeleton"'),
      src.indexOf('data-practice-exercise-surface="drill"')
    );
    expect(skeletonBlock).toContain("PRACTICE_EXERCISE_FADE_CLASS");
    expect(skeletonBlock).toContain("RollTreeWaitAnimation");
    expect(skeletonBlock).not.toContain("animate-pulse");
    expect(src).toContain("setFocusedField(null)");
    expect(src).not.toContain("loadingExercise && !drill");
    expect(src).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });

  it("replays a logged exercise from /?replay=attemptId", () => {
    expect(practiceReplayHref("att_abc")).toBe("/?replay=att_abc");
    expect(replayAttemptIdFromSearch("?replay=att_abc")).toBe("att_abc");
    expect(replayAttemptIdFromSearch("")).toBeNull();
    const src = fs.readFileSync(WORKSPACE, "utf8");
    const generateHelper = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/practice-generate.ts"),
      "utf8"
    );
    expect(generateHelper).toContain("replayAttemptIdFromSearch");
    expect(generateHelper).toContain("/api/drill/replay?attemptId=");
    expect(src).toContain("readPracticeGenerateContext");
    expect(src).toContain('url.searchParams.delete("replay")');
    expect(src).toContain("practiceAttemptCountsForStreak(drill.llm_provider)");
    expect(src).toContain("fromReplay: !practiceAttemptCountsForStreak(drill.llm_provider)");
    expect(src).toContain("practiceStreakAfterAttempt(");
    expect(src).not.toContain(
      "practiceStreakAfterGradedAttempt(prev, graded.grade.is_correct)"
    );
  });

  it("compresses a logbook response into a one-line teaser", () => {
    expect(practiceLogResponseTeaser("rentrons", "Rentrons-le")).toBe("rentrons → Rentrons-le");
    expect(practiceLogResponseTeaser("sont", "")).toBe("sont");
    expect(practiceLogResponseTeaser("", "")).toBe("—");
    const long = "a".repeat(100);
    expect(practiceLogResponseTeaser(long, "").endsWith("…")).toBe(true);
    expect(practiceLogResponseTeaser(long, "").length).toBeLessThanOrEqual(88);
  });

  it("keeps CONJ PASS when a correct blank still diffs against the full sentence", () => {
    expect(
      practiceLogPreviewLineCorrect({ attemptCorrect: true, mechanicalCorrect: false })
    ).toBe(true);
    expect(
      practiceLogPreviewLineCorrect({ attemptCorrect: false, mechanicalCorrect: true })
    ).toBe(true);
    expect(
      practiceLogPreviewLineCorrect({ attemptCorrect: false, mechanicalCorrect: false })
    ).toBe(false);
    const preview = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/PracticeLogPreview.tsx"),
      "utf8"
    );
    expect(preview).toContain("preview?.line1_correct");
    expect(preview).not.toContain("line1Diff.every");
  });
});
