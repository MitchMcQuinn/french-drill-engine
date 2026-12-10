"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Send,
  X,
  XCircle,
} from "lucide-react";
import type { GeneratedDrillPayload, GradeOutput, VerbConjugationTable } from "@/lib/types";
import { diffFrenchWords } from "@/lib/diff";
import {
  getClauseCode,
  getFrameCode,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
} from "@/lib/engine/constraints";
import { ClozeBlankInput, ClozePrompt } from "@/components/ClozePrompt";
import { InfoTooltip } from "@/components/InfoTooltip";
import { VerbLemmaChip } from "@/components/VerbLemmaChip";
import { PracticeInputInstruction } from "@/components/PracticeInputInstruction";
import { RollTreeWaitAnimation } from "@/components/RollTreeWaitAnimation";
import { buildPracticeHint, grammarBreakdownFacts } from "@/lib/practice-hint";
import { shouldApplyArticleOfNegation } from "@/lib/engine/naturalness";
import { formatGradeFeedback } from "@/lib/grade-match";
import { BottleneckOverviewText } from "@/components/BottleneckOverviewText";
import { buildPhraseGlossTargets } from "@/lib/practice-phrase-gloss";
import {
  requestPracticeDrill,
  readPracticeGenerateContext,
  shouldPrefetchNextPracticeDrill,
} from "@/lib/practice-generate";
import {
  PRACTICE_ACCENT_BAR_VISIBILITY_CLASS,
  PRACTICE_INPUT_AUTOCOMPLETE,
  PRACTICE_SESSION_STORAGE_KEY,
  PRACTICE_GRADE_FOOTER_CLEARANCE_CLASS,
  PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS,
  breakdownScrollIntoViewOptions,
  createPracticeFieldNonce,
  PRACTICE_EXERCISE_CARD_CLASS,
  PRACTICE_INPUT_INSTRUCTION_CLASS,
  PRACTICE_EXERCISE_FADE_CLASS,
  parsePracticeSession,
  practiceConjugationCardTitle,
  practiceConjugationGradeChip,
  practiceExerciseSurface,
  practiceLine1DiffTitle,
  practiceLine1Placeholder,
  practiceLine2Placeholder,
  PRACTICE_LINE1_FIELD_TOOLTIP,
  PRACTICE_LINE2_FIELD_TOOLTIP,
  clozeBlankCount,
  composeAffixedAnswer,
  composeClozeAnswer,
  line2InvariantAffixes,
  practiceResponseFieldLabel,
  practiceTransformationCardTitle,
  practiceTransformationDiffTitle,
  practiceTransformationFieldLabel,
  practiceTransformationGradeChip,
  practiceLinePredictiveTextProps,
  practiceSessionSnapshot,
  practiceStickyGradeSummary,
  PRACTICE_NEW_EXERCISE_COOLDOWN_MS,
  PRACTICE_NEW_EXERCISE_ICON_CLASS,
  PRACTICE_STREAK_COUNT_CLASS,
  PRACTICE_STREAK_PILL_CLASS,
  practiceNewExerciseControlsLocked,
  practiceVerbGloss,
  practiceAttemptCountsForStreak,
  practiceStreakAfterAttempt,
  practiceSubmitEnabled,
  promptScrollIntoViewOptions,
  resetPracticeChromeOnNext,
  serializePracticeSession,
  shouldRestorePracticeDrill,
  shouldShowPracticeExerciseChrome,
  shouldShowPracticeLine2,
  shouldShowPracticeNewExercise,
  practiceErrorLikelihoodChips,
  practiceErrorLikelihoodChipText,
  shouldShowPracticeWeightChips,
} from "@/lib/practice-ux";
import type { AppRole } from "@/lib/access";

const FRENCH_ACCENTS = ["é", "è", "ê", "ë", "ç", "à", "â", "ù", "û", "ô", "î", "ï", "œ", "’"];

interface WeightUpdate {
  node_id: string;
  lemma: string;
  before: number;
  after: number;
  outcome: "error" | "mastered";
}

interface GradeResponse {
  attempt_id: string;
  grade: GradeOutput;
  conjugation_table?: VerbConjugationTable | null;
  weight_updates: WeightUpdate[];
  llm_provider: "gemini" | "fallback" | "catalog";
}

export function DrillWorkspace() {
  const [drill, setDrill] = useState<GeneratedDrillPayload | null>(null);
  const [loadingExercise, setLoadingExercise] = useState(false);
  const [newExerciseCooldown, setNewExerciseCooldown] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [line1Fills, setLine1Fills] = useState<string[]>([""]);
  const userLine1 = line1Fills.join("\u001f");
  const [userLine2, setUserLine2] = useState("");
  const [focusedField, setFocusedField] = useState<"line1" | "line2" | null>(null);
  const focusedLine1IndexRef = useRef(0);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [mounted, setMounted] = useState(false);
  const line1Refs = useRef<(HTMLInputElement | null)[]>([]);
  const line2Ref = useRef<HTMLInputElement>(null);
  const promptAnchorRef = useRef<HTMLDivElement>(null);
  const breakdownAnchorRef = useRef<HTMLDivElement>(null);
  const formActionsRef = useRef<HTMLDivElement>(null);
  const gradeResultRef = useRef<HTMLDivElement>(null);
  const pendingPromptScrollRef = useRef(false);
  const pendingBreakdownScrollRef = useRef(false);
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const practiceFieldNonceRef = useRef(createPracticeFieldNonce());

  const [result, setResult] = useState<GradeResponse | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [streak, setStreak] = useState(0);
  const [viewerRole, setViewerRole] = useState<AppRole | null>(null);
  const [headerSlot, setHeaderSlot] = useState<Element | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [forceWaitAnim, setForceWaitAnim] = useState(false);
  const skipRestoredGradeScrollRef = useRef(false);
  const loadInFlightRef = useRef(false);
  const newExerciseCooldownRef = useRef(false);
  const newExerciseCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchedRef = useRef<{
    cacheKey: string;
    promise: Promise<GeneratedDrillPayload>;
  } | null>(null);
  const [qaCanonicals, setQaCanonicals] = useState<{ line1: string; line2: string } | null>(
    null
  );

  const beginPrefetchNext = useCallback(() => {
    const { forceBody, replayId, cacheKey } = readPracticeGenerateContext(
      window.location.search
    );
    if (!shouldPrefetchNextPracticeDrill(replayId)) {
      prefetchedRef.current = null;
      return;
    }
    if (prefetchedRef.current?.cacheKey === cacheKey) return;
    const promise = requestPracticeDrill({ forceBody, replayId: null }).catch((err) => {
      if (prefetchedRef.current?.cacheKey === cacheKey) {
        prefetchedRef.current = null;
      }
      throw err;
    });
    prefetchedRef.current = { cacheKey, promise };
  }, []);

  useEffect(() => {
    setMounted(true);
    setHeaderSlot(document.querySelector("[data-app-header-end]"));
    setForceWaitAnim(
      new URLSearchParams(window.location.search).get("forceWaitAnim") === "1"
    );
    return () => {
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
      if (newExerciseCooldownTimerRef.current) {
        clearTimeout(newExerciseCooldownTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data: { role?: AppRole | null }) => {
        setViewerRole(data.role ?? null);
      })
      .catch(() => setViewerRole(null));
  }, []);

  // Keep the sticky accents bar docked directly above mobile soft keyboards
  useEffect(() => {
    if (!focusedField || typeof window === "undefined") {
      setKeyboardOffset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;

    const updateOffset = () => {
      const offset = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      setKeyboardOffset(offset);
    };
    updateOffset();
    vv.addEventListener("resize", updateOffset);
    vv.addEventListener("scroll", updateOffset);
    return () => {
      vv.removeEventListener("resize", updateOffset);
      vv.removeEventListener("scroll", updateOffset);
    };
  }, [focusedField]);

  const handleFieldFocus = (field: "line1" | "line2", line1Index = 0) => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
    if (field === "line1") focusedLine1IndexRef.current = line1Index;
    setFocusedField(field);
  };

  const handleFieldBlur = () => {
    if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    blurTimeoutRef.current = setTimeout(() => {
      const active = document.activeElement;
      const inLine1 = line1Refs.current.some((node) => node === active);
      if (!inLine1 && active !== line2Ref.current) {
        setFocusedField(null);
      }
    }, 140);
  };

  const setLine1Fill = (index: number, value: string) => {
    setLine1Fills((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const armNewExerciseCooldown = useCallback(() => {
    if (newExerciseCooldownTimerRef.current) {
      clearTimeout(newExerciseCooldownTimerRef.current);
    }
    newExerciseCooldownRef.current = true;
    setNewExerciseCooldown(true);
    newExerciseCooldownTimerRef.current = setTimeout(() => {
      newExerciseCooldownRef.current = false;
      setNewExerciseCooldown(false);
      newExerciseCooldownTimerRef.current = null;
    }, PRACTICE_NEW_EXERCISE_COOLDOWN_MS);
  }, []);

  const loadNextExercise = useCallback(async () => {
    // Ignore spam taps while a generate is in flight or the post-load cooldown is active.
    if (loadInFlightRef.current || newExerciseCooldownRef.current) return;
    loadInFlightRef.current = true;

    setError(null);
    setResult(null);
    setFocusedField(null);
    setLine1Fills([""]);
    setUserLine2("");
    const chrome = resetPracticeChromeOnNext();
    setShowHint(chrome.showHint);
    setShowBreakdown(chrome.showBreakdown);
    pendingBreakdownScrollRef.current = false;

    const { forceBody, replayId, cacheKey } = readPracticeGenerateContext(
      window.location.search
    );
    const cached =
      !replayId && prefetchedRef.current?.cacheKey === cacheKey
        ? prefetchedRef.current
        : null;
    if (cached) {
      prefetchedRef.current = null;
    } else {
      setLoadingExercise(true);
    }

    try {
      const prepared = cached
        ? await cached.promise
        : await requestPracticeDrill({ forceBody, replayId });
      setDrill(prepared);
      setQaCanonicals(
        forceBody.forceNaturalGateDenies
          ? {
              line1: prepared.prompt.expected_line1_canonical,
              line2: prepared.prompt.expected_line2_canonical,
            }
          : null
      );
      if (replayId) {
        const url = new URL(window.location.href);
        url.searchParams.delete("replay");
        const next = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState({}, "", next || "/");
      }
      pendingPromptScrollRef.current = true;
      // Warm the following drill while the learner works this one.
      beginPrefetchNext();
      // Keep New Exercise / Next frozen for a beat after the drill is on screen.
      armNewExerciseCooldown();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error generating exercise.");
      // Prefetch may have failed — clear and let the next click fetch fresh.
      prefetchedRef.current = null;
    } finally {
      setLoadingExercise(false);
      loadInFlightRef.current = false;
    }
  }, [armNewExerciseCooldown, beginPrefetchNext]);

  useEffect(() => {
    const { replayId } = readPracticeGenerateContext(window.location.search);
    const saved = parsePracticeSession(window.localStorage.getItem(PRACTICE_SESSION_STORAGE_KEY));
    if (saved) setStreak(saved.streak);
    if (!replayId && shouldRestorePracticeDrill(saved) && saved?.drill) {
      setDrill(saved.drill);
      setLine1Fills(saved.userLine1 ? saved.userLine1.split("\u001f") : [""]);
      setUserLine2(saved.userLine2);
      if (saved.result) {
        skipRestoredGradeScrollRef.current = true;
        setResult(saved.result as GradeResponse);
      }
      setSessionReady(true);
      // Restored drills still warm the next generate in the background.
      beginPrefetchNext();
      return;
    }
    setSessionReady(true);
    void loadNextExercise();
  }, [loadNextExercise, beginPrefetchNext]);

  useEffect(() => {
    if (!sessionReady || loadingExercise) return;
    window.localStorage.setItem(
      PRACTICE_SESSION_STORAGE_KEY,
      serializePracticeSession(
        practiceSessionSnapshot({
          streak,
          drill,
          userLine1,
          userLine2,
          result,
        })
      )
    );
  }, [sessionReady, loadingExercise, streak, drill, userLine1, userLine2, result]);

  useEffect(() => {
    if (!drill || !pendingPromptScrollRef.current) return;
    pendingPromptScrollRef.current = false;
    promptAnchorRef.current?.scrollIntoView(promptScrollIntoViewOptions());
  }, [drill]);

  const toggleBreakdown = () => {
    setShowBreakdown((open) => {
      const next = !open;
      if (next) pendingBreakdownScrollRef.current = true;
      return next;
    });
  };

  useEffect(() => {
    if (!showBreakdown || !pendingBreakdownScrollRef.current) return;
    pendingBreakdownScrollRef.current = false;
    const node = breakdownAnchorRef.current;
    if (!node) return;
    requestAnimationFrame(() => {
      node.scrollIntoView(breakdownScrollIntoViewOptions());
    });
  }, [showBreakdown]);

  useEffect(() => {
    if (!result) return;
    setFocusedField(null);
    if (skipRestoredGradeScrollRef.current) {
      skipRestoredGradeScrollRef.current = false;
      return;
    }
    const node = gradeResultRef.current;
    if (!node) return;
    requestAnimationFrame(() => {
      node.scrollIntoView(promptScrollIntoViewOptions());
    });
  }, [result]);

  const insertAccent = (char: string) => {
    if (!focusedField) return;
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
    const line1Index = focusedLine1IndexRef.current;
    const ref = focusedField === "line1" ? line1Refs.current[line1Index] : line2Ref.current;
    const value = focusedField === "line1" ? (line1Fills[line1Index] ?? "") : userLine2;
    const apply = (next: string) => {
      if (focusedField === "line1") setLine1Fill(line1Index, next);
      else setUserLine2(next);
    };

    if (!ref) {
      apply(value + char);
      return;
    }

    const start = ref.selectionStart ?? value.length;
    const end = ref.selectionEnd ?? value.length;
    const next = value.slice(0, start) + char + value.slice(end);
    apply(next);
    requestAnimationFrame(() => {
      ref.focus();
      ref.setSelectionRange(start + char.length, start + char.length);
    });
  };

  const submitAnswer = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!drill || grading) return;
    const includeLine2 = shouldShowPracticeLine2(getFrameCode(drill.roll.syntactic_frame));
    const blankCount = Math.max(1, clozeBlankCount(drill.prompt.line1_prompt));
    const fills = Array.from({ length: blankCount }, (_, index) => line1Fills[index] ?? "");
    const line1Ready = fills.every((value) => value.trim().length > 0);
    const affixes = line2InvariantAffixes({
      line1Prompt: drill.prompt.line1_prompt,
      line2Canonical: drill.prompt.expected_line2_canonical,
      clauseCode: getClauseCode(drill.roll.clause_form),
      subjectLemma: drill.roll.subject.lemma,
      subjectPronoun: getSubjectMeta(drill.roll.subject).pronoun,
      complementPhrase: drill.roll.complement_phrase,
    });
    const submittedLine1 = composeClozeAnswer(drill.prompt.line1_prompt, fills);
    const submittedLine2 = composeAffixedAnswer(affixes.prefix, userLine2, affixes.suffix);
    if (!practiceSubmitEnabled(line1Ready ? submittedLine1 : "", userLine2, includeLine2)) return;

    setGrading(true);
    setError(null);

    try {
      const res = await fetch("/api/drill/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roll: drill.roll,
          prompt: drill.prompt,
          userLine1: submittedLine1,
          userLine2: includeLine2 ? submittedLine2 : submittedLine1,
          fromReplay: !practiceAttemptCountsForStreak(drill.llm_provider),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to grade response.");
      }
      const graded = data as GradeResponse;
      setResult(graded);
      setFocusedField(null);
      setShowHint(false);
      setShowBreakdown(false);
      setStreak((prev) =>
        practiceStreakAfterAttempt(
          prev,
          graded.grade.is_correct,
          practiceAttemptCountsForStreak(drill.llm_provider)
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to grade answer.");
    } finally {
      setGrading(false);
    }
  };

  const practiceHint = drill ? buildPracticeHint(drill.roll, drill.prompt.context_hint) : null;
  const breakdownDump = drill ? grammarBreakdownFacts(drill.roll) : null;
  const stickyGrade = result ? practiceStickyGradeSummary(result.grade) : null;
  const errorLikelihoodChips = result
    ? practiceErrorLikelihoodChips(result.weight_updates)
    : [];
  const showLine2 = drill
    ? shouldShowPracticeLine2(getFrameCode(drill.roll.syntactic_frame))
    : true;
  const line1Placeholder = practiceLine1Placeholder();
  const line2Placeholder = practiceLine2Placeholder();
  const line1TenseCode = drill ? getTenseCode(drill.roll.tense_mood) : "";
  const line1Negative = drill ? getClauseCode(drill.roll.clause_form) === "negative" : false;
  const line1BlankCount = drill ? Math.max(1, clozeBlankCount(drill.prompt.line1_prompt)) : 1;
  const line1Values = Array.from({ length: line1BlankCount }, (_, index) => line1Fills[index] ?? "");
  const line1Ready = line1Values.every((value) => value.trim().length > 0);
  const line2Affixes = drill
    ? line2InvariantAffixes({
        line1Prompt: drill.prompt.line1_prompt,
        line2Canonical: drill.prompt.expected_line2_canonical,
        clauseCode: getClauseCode(drill.roll.clause_form),
        subjectLemma: drill.roll.subject.lemma,
        subjectPronoun: getSubjectMeta(drill.roll.subject).pronoun,
        complementPhrase: drill.roll.complement_phrase,
      })
    : { prefix: "", suffix: "" };
  const gradedLine1 = drill ? composeClozeAnswer(drill.prompt.line1_prompt, line1Values) : "";
  const gradedLine2 = composeAffixedAnswer(line2Affixes.prefix, userLine2, line2Affixes.suffix);
  const line2FullWidth = !line2Affixes.prefix && !line2Affixes.suffix;
  const exerciseSurface = practiceExerciseSurface(
    loadingExercise || !sessionReady || forceWaitAnim,
    forceWaitAnim ? false : Boolean(drill)
  );
  const showExerciseChrome = shouldShowPracticeExerciseChrome(Boolean(result));
  const showNewExercise = shouldShowPracticeNewExercise(viewerRole);
  const newExerciseLocked = practiceNewExerciseControlsLocked(
    loadingExercise,
    newExerciseCooldown
  );

  return (
    <div
      className={`space-y-6 ${focusedField ? "md:pb-20" : ""} ${
        result ? PRACTICE_GRADE_FOOTER_CLEARANCE_CLASS : ""
      }`}
    >
      {mounted && headerSlot
        ? createPortal(
            <div data-practice-streak={streak} data-practice-loading={loadingExercise}>
              {streak > 0 && (
                <div className={PRACTICE_STREAK_PILL_CLASS} data-app-header-streak>
                  STREAK <span className={PRACTICE_STREAK_COUNT_CLASS}>{streak}</span>
                </div>
              )}
            </div>,
            headerSlot
          )
        : null}

      {error && (
        <div className="rounded-lg border border-rose-500/50 bg-rose-950/30 p-4 text-sm text-rose-200 flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-rose-400" />
          <div>
            <div className="font-semibold text-white">Generation Error</div>
            <p className="text-rose-200/90 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Main Exercise Card */}
      {showExerciseChrome && (
        <>
      {exerciseSurface === "skeleton" ? (
        <div
          key="practice-skeleton"
          data-practice-generating
          data-practice-exercise-surface="skeleton"
          className={`${PRACTICE_EXERCISE_CARD_CLASS} ${PRACTICE_EXERCISE_FADE_CLASS}`}
          role="status"
          aria-label="Generating your next exercise"
        >
          <RollTreeWaitAnimation active />
        </div>
      ) : drill ? (
        <div
          key={drill.roll.roll_id}
          ref={promptAnchorRef}
          data-practice-exercise-surface="drill"
          className={`${PRACTICE_EXERCISE_CARD_CLASS} ${PRACTICE_EXERCISE_FADE_CLASS} w-full min-w-0 max-w-full`}
        >
          <form
            onSubmit={submitAnswer}
            autoComplete={PRACTICE_INPUT_AUTOCOMPLETE}
            className="space-y-6 min-w-0"
          >
              <div className="grid min-w-0 gap-4">
                {/* Conjugation prompt + response */}
                <div
                  data-practice-chrome="line1-card"
                  className="min-w-0 max-w-full rounded-lg bg-black border border-zinc-800 p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
                        {practiceConjugationCardTitle()}
                      </span>
                      <InfoTooltip text={PRACTICE_LINE1_FIELD_TOOLTIP} />
                    </div>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      {showNewExercise && (
                        <button
                          type="button"
                          data-practice-chrome="practice-header"
                          aria-label="New Exercise"
                          title="New Exercise"
                          onClick={loadNextExercise}
                          disabled={newExerciseLocked}
                          className={PRACTICE_NEW_EXERCISE_ICON_CLASS}
                        >
                          {loadingExercise ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                      <VerbLemmaChip
                        lemma={drill.roll.verb.lemma}
                        gloss={practiceVerbGloss(drill.roll.verb)}
                      />
                    </span>
                  </div>
                  <PracticeInputInstruction
                    tenseCode={line1TenseCode}
                    negative={line1Negative}
                    chrome
                  />
                  <ClozePrompt
                    text={drill.prompt.line1_prompt}
                    glossTargets={buildPhraseGlossTargets(drill.roll)}
                    className="block w-full min-w-0 max-w-full text-xl sm:text-2xl font-medium text-white leading-relaxed"
                    data-practice-cloze
                    {...(qaCanonicals
                      ? {
                          "data-qa-canonical-line1": qaCanonicals.line1,
                          "data-qa-canonical-line2": qaCanonicals.line2,
                        }
                      : {})}
                    renderBlank={(index) => (
                      <ClozeBlankInput
                        data-practice-chrome="line1-input"
                        id={index === 0 ? "line1-input" : `line1-input-${index}`}
                        value={line1Values[index] ?? ""}
                        onChange={(value) => setLine1Fill(index, value)}
                        onFocus={() => handleFieldFocus("line1", index)}
                        onBlur={handleFieldBlur}
                        disabled={grading}
                        placeholder={line1Placeholder}
                        ariaLabel={practiceResponseFieldLabel()}
                        inputRef={(node) => {
                          line1Refs.current[index] = node;
                        }}
                        predictive={practiceLinePredictiveTextProps(1, practiceFieldNonceRef.current)}
                      />
                    )}
                  />
                </div>

                {/* Transformation cue + response */}
                {showLine2 && (
                <div
                  data-practice-chrome="line2-task"
                  className="min-w-0 max-w-full rounded-lg bg-black border border-zinc-800 p-5 space-y-2.5 scroll-mt-20"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
                        {practiceTransformationCardTitle()}
                      </span>
                      <InfoTooltip text={PRACTICE_LINE2_FIELD_TOOLTIP} />
                    </div>
                    <p
                      data-practice-chrome="line2-instruction"
                      className={PRACTICE_INPUT_INSTRUCTION_CLASS}
                    >
                      {drill.prompt.line2_instruction}
                      {practiceHint ? (
                        <>
                          {" "}
                          <button
                            type="button"
                            data-practice-chrome="hint-link"
                            aria-expanded={showHint}
                            onClick={() => setShowHint((v) => !v)}
                            className="underline underline-offset-2 text-inherit hover:text-white cursor-pointer"
                          >
                            {showHint ? "Hide hint" : "Hint"}
                          </button>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <p
                    data-practice-chrome="line2-input"
                    className="block w-full min-w-0 max-w-full text-xl sm:text-2xl font-medium text-white leading-relaxed"
                  >
                    {line2Affixes.prefix}
                    <ClozeBlankInput
                      id="line2-input"
                      value={userLine2}
                      onChange={setUserLine2}
                      onFocus={() => handleFieldFocus("line2")}
                      onBlur={handleFieldBlur}
                      disabled={grading}
                      placeholder={line2Placeholder}
                      ariaLabel={practiceTransformationFieldLabel()}
                      fullWidth={line2FullWidth}
                      inputRef={line2Ref}
                      predictive={practiceLinePredictiveTextProps(2, practiceFieldNonceRef.current)}
                    />
                    {line2Affixes.suffix}
                  </p>
                </div>
                )}

                {showLine2 && showHint && practiceHint && (
                  <div className="rounded-lg border border-amber-500/40 bg-zinc-950 p-4 space-y-3 text-xs">
                    <div className="space-y-1.5 border-b border-zinc-800 pb-3">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 w-24 shrink-0">
                          Auxiliary
                        </span>
                        <span className="text-sm font-semibold text-amber-200">
                          {practiceHint.auxiliary}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 w-24 shrink-0">
                          Frame
                        </span>
                        <span className="text-sm font-semibold text-white">
                          {practiceHint.frame}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 w-24 shrink-0">
                          Mechanic
                        </span>
                        <span className="text-sm font-semibold text-amber-200">
                          {practiceHint.mechanic}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                        Active Mechanics
                      </div>
                      {practiceHint.mechanics.length === 0 ? (
                        <p className="text-zinc-400">Core conjugation and sentence structure.</p>
                      ) : (
                        <ul className="space-y-2">
                          {practiceHint.mechanics.map((info) => (
                            <li
                              key={info.id}
                              className="rounded-md border border-zinc-800 bg-black px-3 py-2"
                            >
                              <div className="font-semibold text-zinc-100">{info.title}</div>
                              <div className="text-zinc-400 mt-0.5 leading-relaxed">
                                {info.description}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {practiceHint.contextCue && (
                      <div className="pt-2 border-t border-zinc-800 text-amber-200/90 leading-relaxed">
                        {practiceHint.contextCue}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div
                ref={formActionsRef}
                className={`flex flex-wrap items-center justify-between gap-3 pt-2 ${
                  result ? "max-md:scroll-mb-24" : ""
                }`}
              >
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleBreakdown}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showBreakdown ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    Grammar Breakdown
                  </button>
                  <InfoTooltip text="Inspect the exact grammatical constraints, locked auxiliary, preposition, and active syntax rules selected for this exercise." />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={grading || !practiceSubmitEnabled(line1Ready ? gradedLine1 : "", userLine2, showLine2)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-white text-black text-sm font-semibold hover:bg-zinc-200 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    {grading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {grading ? "Checking..." : "Check Answer"}
                  </button>
                </div>
              </div>
            </form>
        </div>
      ) : null}
        </>
      )}

      {/* Instant Breakdown & Diff Panel */}
      {result && (
        <div
          ref={gradeResultRef}
          data-practice-chrome="grade-result"
          className={`rounded-xl border p-5 sm:p-6 space-y-5 ${
            result.grade.is_correct
              ? "border-emerald-500/50 bg-zinc-950"
              : "border-rose-500/50 bg-zinc-950"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {result.grade.is_correct ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div>
                <h2
                  className={`text-base sm:text-lg font-semibold ${
                    result.grade.is_correct ? "text-emerald-300" : "text-rose-300"
                  }`}
                >
                  {result.grade.is_correct
                    ? "Correct Execution"
                    : "Grammar Bottleneck Detected"}
                </h2>
                <BottleneckOverviewText
                  summary={result.grade.feedback_summary}
                  summaryEn={result.grade.feedback_summary_en}
                  formatText={(text) =>
                    formatGradeFeedback(
                      text,
                      drill?.roll.locked_auxiliary,
                      drill?.roll
                    )
                  }
                />
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono">
              <span
                className={`px-2.5 py-1 rounded border ${
                  result.grade.line1_correct
                    ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                    : "border-rose-500/40 bg-rose-950/40 text-rose-300"
                }`}
              >
                {practiceConjugationGradeChip()}: {result.grade.line1_correct ? "PASS" : "FIX"}
              </span>
              {showLine2 && (
              <span
                className={`px-2.5 py-1 rounded border ${
                  result.grade.line2_correct
                    ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                    : "border-rose-500/40 bg-rose-950/40 text-rose-300"
                }`}
              >
                {practiceTransformationGradeChip()}: {result.grade.line2_correct ? "PASS" : "FIX"}
              </span>
              )}
            </div>
          </div>

          {/* Diff Comparison */}
          <div className={`grid gap-3 ${showLine2 ? "md:grid-cols-2" : ""}`}>
            <div className="rounded-lg bg-black border border-zinc-800 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                <span>{practiceLine1DiffTitle()}</span>
                <InfoTooltip text="Red strikethrough marks words that differed from the reference, including missing accents (cle vs clé, a vs à). Green is the expected form. A matching subject pronoun (elles, ils, …) for a named NP is treated as the same subject. Missing lexical accents still PASS the line with a note in the feedback." />
              </div>
              <div className="flex flex-wrap gap-1.5 text-sm leading-relaxed">
                {diffFrenchWords(gradedLine1, result.grade.canonical_line1, {
                  subjectLemma: drill?.roll.subject.lemma,
                  subjectPronoun: drill ? getSubjectMeta(drill.roll.subject).pronoun : undefined,
                  complementNoun: drill?.roll.complement_noun,
                  articleOfNegation: drill ? shouldApplyArticleOfNegation(drill.roll) : false,
                  pastParticiple: drill ? getVerbMeta(drill.roll.verb).past_participle : undefined,
                }).map((tok, idx) => (
                  <span
                    key={idx}
                    className={
                      tok.status === "equal"
                        ? "text-zinc-200"
                        : tok.status === "removed"
                        ? "line-through bg-rose-950/80 border border-rose-500/40 text-rose-300 px-1.5 py-0.5 rounded"
                        : "bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-semibold px-1.5 py-0.5 rounded"
                    }
                  >
                    {tok.text}
                  </span>
                ))}
              </div>
              <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900">
                Canonical: <span className="text-zinc-200">{result.grade.canonical_line1}</span>
              </div>
            </div>

            {showLine2 && (
            <div className="rounded-lg bg-black border border-zinc-800 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                <span>{practiceTransformationDiffTitle()}</span>
                <InfoTooltip text="Compares your pronominalized transformation word-for-word against the canonical reference. A clitic (y / en) that changed position is shown as removed from the old slot and inserted in the expected slot. Missing accents are painted the same way; they still PASS with a note in the feedback." />
              </div>
              <div className="flex flex-wrap gap-1.5 text-sm leading-relaxed">
                {diffFrenchWords(gradedLine2, result.grade.canonical_line2, {
                  subjectLemma: drill?.roll.subject.lemma,
                  subjectPronoun: drill ? getSubjectMeta(drill.roll.subject).pronoun : undefined,
                  complementNoun: drill?.roll.complement_noun,
                  articleOfNegation: drill ? shouldApplyArticleOfNegation(drill.roll) : false,
                  pastParticiple: drill ? getVerbMeta(drill.roll.verb).past_participle : undefined,
                }).map((tok, idx) => (
                  <span
                    key={idx}
                    className={
                      tok.status === "equal"
                        ? "text-zinc-200"
                        : tok.status === "removed"
                        ? "line-through bg-rose-950/80 border border-rose-500/40 text-rose-300 px-1.5 py-0.5 rounded"
                        : "bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-semibold px-1.5 py-0.5 rounded"
                    }
                  >
                    {tok.text}
                  </span>
                ))}
              </div>
              <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900">
                Canonical: <span className="text-zinc-200">{result.grade.canonical_line2}</span>
              </div>
            </div>
            )}
          </div>

          {errorLikelihoodChips.length > 0 ? (
            <div
              data-practice-chrome="error-likelihood-chips"
              className="space-y-2"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                <span>More practice queued</span>
                <InfoTooltip text="Each miss raises how often that word or grammar rule is drawn in future drills. The percent is the bump in its adaptive likelihood after this answer." />
              </div>
              <div className="flex flex-wrap gap-2">
                {errorLikelihoodChips.map((chip) => (
                  <span
                    key={chip.node_id}
                    data-practice-chrome="error-likelihood-chip"
                    className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded text-xs font-mono border border-rose-500/40 bg-rose-950/40 text-rose-200"
                    title={practiceErrorLikelihoodChipText(chip)}
                  >
                    <span className="truncate">{chip.label}</span>
                    <span className="shrink-0 text-rose-300">+{chip.increase_pct}%</span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {result.conjugation_table && (
            <div
              data-practice-chrome="verb-reference"
              className="rounded-lg bg-black border border-zinc-800 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                    Conjugation reference
                  </div>
                  <div className="text-sm font-semibold text-white">
                    <span className="italic">{result.conjugation_table.infinitive}</span>
                    <span className="text-zinc-500 font-medium"> · </span>
                    <span>{result.conjugation_table.tense_mood_label}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-zinc-200">
                    {result.conjugation_table.group_label}
                  </span>
                  {result.conjugation_table.irregular ? (
                    <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-950/40 text-amber-200">
                      {result.conjugation_table.irregular_note || "irrégulier"}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-zinc-300">
                      régulier
                    </span>
                  )}
                </div>
              </div>
              {result.conjugation_table.notes ? (
                <p
                  data-practice-chrome="verb-reference-note"
                  className="text-xs text-zinc-400"
                >
                  {result.conjugation_table.notes}
                </p>
              ) : null}
              <table className="w-full text-sm table-fixed">
                <tbody>
                  {result.conjugation_table.rows.map((row) => {
                    const absent = row.form === "—" || row.form === "–";
                    return (
                    <tr
                      key={`${row.pronoun}-${row.form}`}
                      className={
                        row.highlight
                          ? "bg-emerald-950/40 text-emerald-100"
                          : absent
                            ? "text-zinc-600"
                            : "text-zinc-200"
                      }
                    >
                      <th
                        scope="row"
                        className={`w-[34%] py-1.5 pr-3 font-medium whitespace-nowrap ${
                          row.highlight ? "text-emerald-200" : absent ? "text-zinc-600" : "text-zinc-400"
                        }`}
                      >
                        {row.pronoun}
                      </th>
                      <td className={`py-1.5 font-mono ${row.highlight ? "font-semibold" : ""}`}>
                        {row.form}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={loadNextExercise}
              disabled={newExerciseLocked}
              data-practice-chrome="grade-next"
              className="hidden md:inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-white text-black text-sm font-semibold hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"
            >
              Next
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {shouldShowPracticeWeightChips() ? (
            <div
              data-practice-chrome="weight-chips"
              className="rounded-lg bg-black border border-zinc-800 p-4 space-y-2.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                <span>Targeted Weight Updates</span>
                <InfoTooltip text="When an error occurs, only the specific failing rule has its adaptive priority bumped (red). Cleanly executed rules decay downward (green) so mastered concepts appear less often." />
              </div>
              <div className="flex flex-wrap gap-2">
                {result.weight_updates.map((u) => (
                  <span
                    key={u.node_id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono border ${
                      u.outcome === "error"
                        ? "bg-rose-950/40 text-rose-300 border-rose-500/40"
                        : "bg-emerald-950/30 text-emerald-300 border-emerald-500/30"
                    }`}
                  >
                    <span>{u.node_id}</span>
                    <span className="text-[11px] opacity-80">
                      {u.before}→{u.after}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Collapsible Grammar Constraints Panel */}
      {showExerciseChrome && drill && showBreakdown && (
        <div
          ref={breakdownAnchorRef}
          className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 space-y-4 scroll-mt-32 md:scroll-mt-20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Active Exercise Constraints
              </h3>
              <p className="text-xs text-zinc-500">Rolled constraints for this exercise.</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {drill.roll.active_mechanics.map((m) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded border border-zinc-700 bg-black text-zinc-200 font-mono text-[11px]"
                >
                  {m}
                </span>
              ))}
            </div>
          </div>

          {breakdownDump && (
              <div className="grid gap-2 sm:grid-cols-3 text-xs border border-zinc-800 rounded-lg bg-black px-4 py-3">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Auxiliary
                  </span>
                  <span className="font-semibold text-zinc-200">{breakdownDump.auxiliary}</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Frame
                  </span>
                  <span className="font-semibold text-zinc-200">{breakdownDump.frame}</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Target clitics
                  </span>
                  <span className="font-mono font-semibold text-amber-200">{breakdownDump.targetClitics}</span>
                </div>
              </div>
          )}

          <div className="divide-y divide-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
            {drill.roll.stage_audits.map((stage) => (
              <div
                key={stage.stage}
                className="px-4 py-3 bg-black flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-zinc-300 font-mono text-[10px]">
                      {stage.stage + 1}
                    </span>
                    <span className="font-medium text-zinc-300">{stage.name}</span>
                    <span className="text-white font-semibold">→ {stage.selected_label}</span>
                  </div>
                  {stage.pruned_reasons.length > 0 && (
                    <div className="text-zinc-500 pl-7">
                      {stage.pruned_reasons.join(" • ")}
                    </div>
                  )}
                </div>

                <div className="text-zinc-500 font-mono shrink-0 sm:text-right">
                  {stage.candidate_count} options • {stage.effective_probability}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mobile sticky Next + PASS/FIX — stays put when the learner scrolls into diffs */}
      {mounted &&
        result &&
        stickyGrade &&
        createPortal(
          <div
            role="status"
            aria-label="Grade summary and next drill"
            data-practice-chrome="sticky-grade-footer"
            style={{
              bottom: `${keyboardOffset}px`,
              paddingBottom:
                keyboardOffset === 0
                  ? "max(0.625rem, env(safe-area-inset-bottom))"
                  : "0.625rem",
            }}
            className={`${PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS} fixed inset-x-0 z-40 border-t border-zinc-800 bg-black/95 backdrop-blur pt-2.5 px-3 sm:px-6 shadow-2xl shadow-black`}
          >
            <div className="mx-auto max-w-5xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-mono min-w-0">
                <span
                  className={`px-2.5 py-1 rounded border ${
                    result.grade.line1_correct
                      ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                      : "border-rose-500/40 bg-rose-950/40 text-rose-300"
                  }`}
                >
                  {practiceConjugationGradeChip()}: {stickyGrade.line1}
                </span>
                {showLine2 && (
                <span
                  className={`px-2.5 py-1 rounded border ${
                    result.grade.line2_correct
                      ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                      : "border-rose-500/40 bg-rose-950/40 text-rose-300"
                  }`}
                >
                  {practiceTransformationGradeChip()}: {stickyGrade.line2}
                </span>
                )}
              </div>
              <button
                type="button"
                onClick={loadNextExercise}
                disabled={newExerciseLocked}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md border border-zinc-600 bg-white text-black text-sm font-semibold hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"
              >
                Next
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Sticky Bottom French Accents Bar — visible only while a response input is focused */}
      {mounted &&
        focusedField &&
        createPortal(
          <div
            role="toolbar"
            aria-label="French accent quick-keys"
            onMouseDown={(e) => e.preventDefault()}
            style={{
              bottom: `${keyboardOffset}px`,
              paddingBottom:
                keyboardOffset === 0
                  ? "max(0.625rem, env(safe-area-inset-bottom))"
                  : "0.625rem",
            }}
            className={`${PRACTICE_ACCENT_BAR_VISIBILITY_CLASS} hidden md:block [@media(hover:none)_and_(pointer:coarse)]:hidden! fixed inset-x-0 z-40 border-t border-zinc-800 bg-black/95 backdrop-blur pt-2.5 px-3 sm:px-6 shadow-2xl shadow-black`}
          >
            <div className="mx-auto max-w-5xl flex items-center gap-2">
              <div className="hidden sm:inline-flex items-center gap-1.5 shrink-0 pr-2 border-r border-zinc-800">
                <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-[10px] text-white uppercase">
                  {focusedField === "line1"
                    ? practiceResponseFieldLabel()
                    : practiceTransformationFieldLabel()}
                </span>
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Accents
                </span>
                <InfoTooltip text="Tap or click any accented character to insert it at your cursor in the active field." />
              </div>

              <div className="flex-1 flex items-center gap-1.5 overflow-x-auto py-0.5">
                {FRENCH_ACCENTS.map((char) => (
                  <button
                    key={char}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertAccent(char)}
                    className="h-9 min-w-9 px-2.5 shrink-0 rounded-md border border-zinc-800 bg-zinc-950 hover:bg-white hover:text-black hover:border-white active:bg-white active:text-black text-base font-medium text-white transition-colors cursor-pointer"
                  >
                    {char}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-label="Dismiss accents bar"
                onClick={() => {
                  line1Refs.current.forEach((node) => node?.blur());
                  line2Ref.current?.blur();
                  setFocusedField(null);
                }}
                className="h-9 w-9 shrink-0 rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white hover:border-zinc-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
