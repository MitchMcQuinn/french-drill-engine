import { z } from "zod";
import { roleAtLeast, type AppRole } from "@/lib/access";
import { frameRequiresLine2 } from "@/lib/engine/constraints";
import { sameFrenchToken, tokenizeFrench } from "@/lib/grade-match";
import { stripImperativePersonCues } from "@/lib/llm/visible-imperative-person";
import { stripSubjectGenderTags } from "@/lib/llm/visible-subject-gender";
import type { PhraseGlossTarget } from "@/lib/practice-phrase-gloss";
import {
  GradeOutputSchema,
  VerbConjugationTableSchema,
  type GeneratedDrillPayload,
  type GradeOutput,
  type NodeRecord,
  type VerbConjugationTable,
} from "@/lib/types";

/** Chrome autofill overlays Practice fields unless this is set on the form and inputs. */
export const PRACTICE_INPUT_AUTOCOMPLETE = "off" as const;

export const PRACTICE_REPLAY_PARAM = "replay";

export function practiceReplayHref(attemptId: string): string {
  return `/?${PRACTICE_REPLAY_PARAM}=${encodeURIComponent(attemptId)}`;
}

/** One-line teaser on a compact logbook row before the learner opens the preview. */
export function practiceLogResponseTeaser(
  line1: string,
  line2: string,
  maxChars = 88
): string {
  const first = line1.trim();
  const second = line2.trim();
  const joined = second ? `${first} → ${second}` : first;
  if (!joined) return "—";
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export interface PracticeLogPreviewDiffOptions {
  subjectLemma: string;
  subjectPronoun: string;
  complementNoun: NodeRecord | null;
  articleOfNegation: boolean;
  pastParticiple?: string;
}

export interface PracticeLogPreviewDto {
  id: string;
  created_at: string;
  is_correct: boolean;
  verb: string;
  tense: string;
  frame: string;
  clause_form: string;
  /** True when the attempt’s clause form is negative (drives yellow « négatif » cue). */
  clause_negative: boolean;
  tense_instruction: string;
  tense_code: string;
  line1_prompt: string;
  line2_instruction: string;
  gender_caption: string | null;
  line2_required: boolean;
  user_line1: string;
  user_line2: string;
  canonical_line1: string;
  canonical_line2: string;
  line1_correct: boolean;
  line2_correct: boolean;
  feedback_summary: string;
  /** English twin when bilingual polish was stored with the attempt. */
  feedback_summary_en?: string;
  error_tags: Array<{ id: string; label: string }>;
  phrase_glosses: PhraseGlossTarget[];
  diff_options: PracticeLogPreviewDiffOptions;
  conjugation_table: VerbConjugationTable | null;
}

export function replayAttemptIdFromSearch(search: string): string | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const id = new URLSearchParams(raw).get(PRACTICE_REPLAY_PARAM)?.trim() ?? "";
  return id.length > 0 ? id : null;
}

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

/**
 * After a new exercise finishes loading, ignore further New Exercise / Next taps
 * for this long so rapid clicks cannot spam generates (especially with prefetch).
 */
export const PRACTICE_NEW_EXERCISE_COOLDOWN_MS = 2000;

/** True while generate is in flight or the post-load cooldown is still running. */
export function practiceNewExerciseControlsLocked(
  loadingExercise: boolean,
  cooldownActive: boolean
): boolean {
  return loadingExercise || cooldownActive;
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

/** Prompt surface: no outer card padding or border — the two exercise cards carry their own chrome. */
export const PRACTICE_EXERCISE_CARD_CLASS = "scroll-mt-20" as const;

export const PRACTICE_EXERCISE_FADE_CLASS = "practice-exercise-fade" as const;

/** Streak counts graded attempts only. A correct grade increments; a wrong grade resets. */
export function practiceStreakAfterGradedAttempt(prev: number, isCorrect: boolean): number {
  return isCorrect ? prev + 1 : 0;
}

/** Log replays are practice, not a new attempt. They must not move the live streak. */
export function practiceAttemptCountsForStreak(
  llmProvider?: string | null
): boolean {
  return llmProvider !== "replay";
}

export function practiceStreakAfterAttempt(
  prev: number,
  isCorrect: boolean,
  countsForStreak: boolean
): number {
  if (!countsForStreak) return prev;
  return practiceStreakAfterGradedAttempt(prev, isCorrect);
}

/** Longest run of consecutive correct grades, oldest attempt first. */
export function longestCorrectStreakFromAttempts(
  attempts: Array<{ is_correct: boolean; created_at: string; counts_for_streak?: boolean }>
): number {
  const ordered = [...attempts].sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    if (ta !== tb) return ta - tb;
    return a.created_at.localeCompare(b.created_at);
  });
  let best = 0;
  let run = 0;
  for (const row of ordered) {
    if (row.counts_for_streak === false) continue;
    run = practiceStreakAfterGradedAttempt(run, row.is_correct);
    if (run > best) best = run;
  }
  return best;
}

/** New Exercise / silent gate regenerations are not attempts. Leave streak alone. */
export function practiceStreakAfterSkippedOrRegenerated(prev: number): number {
  return prev;
}

/**
 * Pronoun-rewrite frames show the transformation card from the start.
 * Core être/avoir conjugation frames are conjugation-only.
 */
export function shouldShowPracticeLine2(frameCode?: string): boolean {
  if (!frameCode) return true;
  return frameRequiresLine2(frameCode);
}

/** Learner-facing chrome never says Line 1 / Line 2 — the rewrite sentence names the first input. */
export function practiceConjugationCardTitle(): string {
  return "Conjugation & Auxiliary";
}

export function practiceResponseFieldLabel(): string {
  return "Response";
}

export function practiceLine1DiffTitle(): string {
  return "Review";
}

export function practiceTransformationCardTitle(): string {
  return "Pronoun / Clause Transformation";
}

export function practiceTransformationFieldLabel(): string {
  return "Transformation";
}

export function practiceTransformationDiffTitle(): string {
  return "Transformation Review";
}

export function practiceConjugationGradeChip(): string {
  return "CONJ";
}

export function practiceTransformationGradeChip(): string {
  return "TRANS";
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

const TENSE_RESPONSE_PARTS: Record<string, { bridge: string; tense: string }> = {
  passe_compose: { bridge: "dans le ", tense: "passé composé" },
  plus_que_parfait: { bridge: "dans le ", tense: "plus-que-parfait" },
  infinitif_passe: { bridge: "à l'", tense: "infinitif passé" },
  indicatif_present: { bridge: "à l'", tense: "indicatif présent" },
  imparfait: { bridge: "à l'", tense: "imparfait" },
  imperatif_present: { bridge: "à l'", tense: "impératif présent" },
  futur_proche: { bridge: "au ", tense: "futur proche" },
};

/** After « à la forme négative », use « au » instead of affirmative « dans le ». */
const NEGATIVE_TENSE_BRIDGES: Record<string, string> = {
  passe_compose: "au ",
  plus_que_parfait: "au ",
};

/** Yellow polarity cue on negative drills (« à la forme négative … »). */
export const PRACTICE_NEGATIVE_POLARITY_CUE = "forme négative" as const;

/** Shared Line 1 tense cue and Line 2 rewrite copy: body paragraph, not a heading. */
export const PRACTICE_INPUT_INSTRUCTION_CLASS =
  "text-base font-normal leading-relaxed text-zinc-300" as const;

export type PracticeInputInstructionParts = {
  /** Affirmative: « Écrivez la réponse ». Negative: « Écrivez la réponse à la ». */
  before: string;
  /** Yellow « forme négative » when the roll is negative; otherwise omitted. */
  polarity: typeof PRACTICE_NEGATIVE_POLARITY_CUE | null;
  /** Preposition before the tense name (« dans le », « à l'», « au »). */
  bridge: string;
  tense: string;
  /**
   * Convenience concat of before + optional polarity + bridge for callers that
   * still expect a single lead string before the tense span.
   */
  lead: string;
};

export function practiceInputInstructionParts(
  tenseCode: string,
  negative = false
): PracticeInputInstructionParts {
  const parts = TENSE_RESPONSE_PARTS[tenseCode] ?? TENSE_RESPONSE_PARTS.passe_compose;
  const tense = parts.tense;
  if (!negative) {
    const before = "Écrivez la réponse ";
    const bridge = parts.bridge;
    return { before, polarity: null, bridge, tense, lead: `${before}${bridge}` };
  }
  const before = "Écrivez la réponse à la ";
  const polarity = PRACTICE_NEGATIVE_POLARITY_CUE;
  const bridge = NEGATIVE_TENSE_BRIDGES[tenseCode] ?? parts.bridge;
  return {
    before,
    polarity,
    bridge,
    tense,
    lead: `${before}${polarity} ${bridge}`,
  };
}

/** Brief French cue above the Line 1 cloze. */
export function practiceInputInstruction(tenseCode: string, negative = false): string {
  const { lead, tense } = practiceInputInstructionParts(tenseCode, negative);
  return `${lead}${tense}.`;
}

/** Short cue inside the inline blank — the card tooltip carries the instruction. */
export const PRACTICE_LINE1_PLACEHOLDER = "…" as const;

/** Short cue inside the transformation field. */
export const PRACTICE_LINE2_PLACEHOLDER = "…" as const;

/** Card tooltip: the field replaces the yellow blank, and printed words count. */
export const PRACTICE_LINE1_FIELD_TOOLTIP =
  "Write the missing form in the field. Words already shown around it count as part of your answer — don't retype them. For commands, the person in parentheses (tu / nous / vous) tells you which imperative form to use. Pay close attention to auxiliary selection (être vs avoir) and subject/participle agreement." as const;

/** Card tooltip: only the changing span is typed; stable edges are already included. */
export const PRACTICE_LINE2_FIELD_TOOLTIP =
  "Write only the part that changes. Words shown before or after the field stay the same and count as part of your answer. Replace the complement — and the subject, when it can change — with the right pronouns (le, la, les, lui, leur, y, en, se), and update past participle agreement. For questions, both Est-ce que and inversion are accepted, so a subject that can move stays inside the field." as const;

/** Same yellow as the ENCORE wordmark (`text-yellow-400`). */
export const PRACTICE_CLOZE_ACCENT_CLASS = "text-yellow-400" as const;
export const PRACTICE_CLOZE_BLANK_CLASS =
  "inline-block h-[0.92em] border-b-[3px] border-yellow-400 text-yellow-400 align-baseline mx-0.5" as const;

export type ClozePromptPart =
  | { kind: "text"; text: string }
  | { kind: "blank"; width: number };

export function clozePromptHasNegation(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  const hasNe = /\bne\b/.test(lower) || /\bn['’]/.test(lower);
  const hasPas = /\bpas\b/.test(lower);
  return hasNe && hasPas;
}

/**
 * Drop pre-filled ne / n' / pas from the visible cloze so learners write the
 * full negative (including elision) instead of copying a misleading particle.
 * Adjacent blanks left only by removing pas (e.g. "______ ______") collapse into
 * one continuous underline; an adverb between blanks stays visible.
 * Stored prompts may still contain ne…pas for polarity alignment / grading.
 */
export function stripVisibleClozeNegation(prompt: string): string {
  if (!clozePromptHasNegation(prompt)) return prompt;
  return prompt
    .replace(/\bn['’](?=_{3,})/gi, "")
    .replace(/\bne\b/gi, "")
    .replace(/\bpas\b/gi, "")
    .replace(/[^\S\n]{2,}/g, " ")
    // "ne ______ pas ______" → one blank, matching affirmative compound clozes
    .replace(/_{3,}(?:\s+_{3,})+/g, (run) => {
      const total = (run.match(/_/g) ?? []).length;
      return "_".repeat(Math.max(7, total));
    })
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/^\s+/, "")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")");
}

/** Merge blank parts separated only by whitespace into one continuous blank. */
function coalesceWhitespaceSeparatedBlanks(parts: ClozePromptPart[]): ClozePromptPart[] {
  const out: ClozePromptPart[] = [];
  for (const part of parts) {
    if (part.kind === "blank" && out.length >= 2) {
      const mid = out[out.length - 1]!;
      const prev = out[out.length - 2]!;
      if (prev.kind === "blank" && mid.kind === "text" && /^\s*$/.test(mid.text)) {
        out.pop();
        out[out.length - 1] = {
          kind: "blank",
          width: Math.max(7, prev.width + part.width),
        };
        continue;
      }
    }
    if (part.kind === "blank" && out.length >= 1 && out[out.length - 1]!.kind === "blank") {
      const prev = out[out.length - 1] as { kind: "blank"; width: number };
      out[out.length - 1] = {
        kind: "blank",
        width: Math.max(7, prev.width + part.width),
      };
      continue;
    }
    out.push(part);
  }
  return out;
}

/** Split a cloze so blanks share the logo yellow; strip visible ne…pas first. */
export function clozePromptParts(prompt: string): ClozePromptPart[] {
  const surface = stripVisibleClozeNegation(prompt);
  const pattern = /_{3,}/g;
  const parts: ClozePromptPart[] = [];
  let last = 0;
  for (const match of surface.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) {
      parts.push({ kind: "text", text: surface.slice(last, index) });
    }
    const token = match[0];
    parts.push({ kind: "blank", width: token.length });
    last = index + token.length;
  }
  if (last < surface.length) {
    parts.push({ kind: "text", text: surface.slice(last) });
  }
  if (parts.length === 0) {
    return [{ kind: "text", text: surface }];
  }
  return coalesceWhitespaceSeparatedBlanks(parts);
}

export function clozeBlankCount(prompt: string): number {
  return clozePromptParts(prompt).filter((part) => part.kind === "blank").length;
}

/** Inline blank grows with what was typed, then stops so the sentence can wrap. */
export const CLOZE_INPUT_MIN_CH = 6;
export const CLOZE_INPUT_MAX_CH = 32;
export const CLOZE_INPUT_FULL_MAX_CH = 64;

export function clozeInputWidthCh(value: string, maxCh = CLOZE_INPUT_MAX_CH): number {
  const len = value.length === 0 ? CLOZE_INPUT_MIN_CH : value.length + 1;
  return Math.min(maxCh, Math.max(CLOZE_INPUT_MIN_CH, len));
}

/**
 * Pixel cap for an inline blank: the line's content box minus the words
 * already sitting to the left of the field. Those words vary by drill.
 */
export function clozeInputMaxPx(params: {
  containerClientWidth: number;
  paddingLeft: number;
  paddingRight: number;
  borderLeft: number;
  containerLeft: number;
  inputLeft: number;
  inputPaddingX?: number;
}): number {
  const contentWidth =
    params.containerClientWidth - params.paddingLeft - params.paddingRight;
  const contentLeft =
    params.inputLeft - params.containerLeft - params.borderLeft - params.paddingLeft;
  const available = contentWidth - Math.max(0, contentLeft) - (params.inputPaddingX ?? 0);
  if (!Number.isFinite(available)) return 0;
  return Math.max(0, Math.floor(available));
}

const SUBJECT_PRONOUNS = new Set([
  "je",
  "tu",
  "il",
  "elle",
  "on",
  "nous",
  "vous",
  "ils",
  "elles",
]);

type EdgeChunk = { kind: "word" | "tag" | "other"; text: string };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function chunkEdge(raw: string): EdgeChunk[] {
  const re =
    /(\[[MF]\/(?:sg|pl)\]|[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ0-9]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿŒœÆæ0-9]+)*)/gi;
  const chunks: EdgeChunk[] = [];
  let last = 0;
  for (const match of raw.matchAll(re)) {
    const index = match.index ?? 0;
    if (index > last) chunks.push({ kind: "other", text: raw.slice(last, index) });
    const text = match[0] ?? "";
    chunks.push({ kind: text.startsWith("[") ? "tag" : "word", text });
    last = index + text.length;
  }
  if (last < raw.length) chunks.push({ kind: "other", text: raw.slice(last) });
  return chunks;
}

function namedSubjectTokens(lemma: string, pronoun: string): string[] {
  const tokens = tokenizeFrench(lemma);
  const pron = tokenizeFrench(pronoun)[0] ?? pronoun;
  if (tokens.length === 0) return [];
  if (
    tokens.length === 1 &&
    (SUBJECT_PRONOUNS.has(tokens[0]!.toLowerCase()) || sameFrenchToken(tokens[0]!, pron))
  ) {
    return [];
  }
  return tokens;
}

function removeComplementPhrase(edge: string, phrase: string | null | undefined): string {
  const trimmed = phrase?.trim();
  if (!trimmed || trimmed.length < 2) return edge;
  const pattern = new RegExp(escapeRegExp(trimmed).replace(/['’]/g, "['’]"), "ig");
  return edge.replace(pattern, " ").replace(/[^\S\n]{2,}/g, " ");
}

function sharedTerminalPunct(a: string, b: string): string {
  const left = a.match(/[.!?…]+$/)?.[0] ?? "";
  const right = b.match(/[.!?…]+$/)?.[0] ?? "";
  return left && left === right ? left : "";
}

function clozeEdges(prompt: string): { lead: string; trail: string } {
  const parts = clozePromptParts(prompt);
  const hasBlank = parts.some((part) => part.kind === "blank");
  if (!hasBlank) return { lead: "", trail: "" };
  const lead = parts[0]?.kind === "text" ? parts[0].text : "";
  const last = parts[parts.length - 1];
  const trail = last?.kind === "text" && last !== parts[0] ? last.text : "";
  return { lead, trail };
}

/**
 * Leading cloze text that also opens every acceptable Line 2.
 * Named subjects can become pronouns, and questions can invert, so those stay inside the field.
 */
function stablePrefixSurface(
  raw: string,
  line2Tokens: string[],
  allowWord: (word: string) => boolean
): string {
  let tokenI = 0;
  let committed = "";
  let pending = "";
  for (const chunk of chunkEdge(raw)) {
    if (chunk.kind === "word") {
      const expected = line2Tokens[tokenI];
      if (!expected || !sameFrenchToken(chunk.text, expected) || !allowWord(chunk.text)) break;
      committed += pending + chunk.text;
      pending = "";
      tokenI += 1;
    } else {
      pending += chunk.text;
    }
  }
  if (!committed) return "";
  if (/^(?:\s|\[[MF]\/(?:sg|pl)\])*$/i.test(pending)) committed += pending;
  if (!/\s$/.test(committed)) committed += " ";
  return committed;
}

/** Trailing cloze text that also closes Line 2 — complement phrases are removed first. */
function stableSuffixSurface(raw: string, line2: string, allowWord: (word: string) => boolean): string {
  const line2Tokens = tokenizeFrench(line2);
  const chunks = chunkEdge(raw);
  let tokenI = line2Tokens.length - 1;
  let committed = "";
  let pending = "";
  for (let i = chunks.length - 1; i >= 0; i -= 1) {
    const chunk = chunks[i]!;
    if (chunk.kind === "word") {
      const expected = line2Tokens[tokenI];
      if (tokenI < 0 || !expected || !sameFrenchToken(chunk.text, expected) || !allowWord(chunk.text)) {
        break;
      }
      committed = chunk.text + pending + committed;
      pending = "";
      tokenI -= 1;
    } else {
      pending = chunk.text + pending;
    }
  }
  if (committed) {
    const leadSpace = pending.match(/\s*$/)?.[0] ?? "";
    return `${leadSpace}${committed}`;
  }
  return sharedTerminalPunct(raw, line2);
}

export function line2InvariantAffixes(params: {
  line1Prompt: string;
  line2Canonical: string;
  clauseCode: string;
  subjectLemma: string;
  subjectPronoun: string;
  complementPhrase?: string | null;
}): { prefix: string; suffix: string } {
  const canonical = params.line2Canonical?.trim() ?? "";
  if (!canonical) return { prefix: "", suffix: "" };
  const { lead, trail } = clozeEdges(params.line1Prompt);
  const named = namedSubjectTokens(params.subjectLemma, params.subjectPronoun);
  const subjectMoves = params.clauseCode === "interrogative" || params.clauseCode === "imperative";
  const allowWord = (word: string) => !named.some((token) => sameFrenchToken(word, token));
  const prefix = subjectMoves
    ? ""
    : stablePrefixSurface(lead, tokenizeFrench(canonical), allowWord);
  const suffix = stableSuffixSurface(
    removeComplementPhrase(trail, params.complementPhrase),
    canonical,
    allowWord
  );
  return { prefix, suffix };
}

function tidyAnswerSpacing(text: string): string {
  return text.replace(/[^\S\n]{2,}/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
}

function stripRepeatedEdge(fill: string, edge: string, side: "start" | "end"): string {
  const visible = stripSubjectGenderTags(edge).trim();
  if (!visible) return fill.trim();
  const foldedVisible = visible.normalize("NFD").replace(/\p{M}/gu, "");
  if (foldedVisible.length !== visible.length) return fill.trim();
  const source = fill.trim();
  const foldedSource = source.normalize("NFD").replace(/\p{M}/gu, "");
  const needle = visible.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const hay = foldedSource.toLowerCase();
  if (side === "start" && hay.startsWith(needle)) return source.slice(visible.length).trim();
  if (side === "end" && hay.endsWith(needle)) return source.slice(0, source.length - visible.length).trim();
  return source;
}

/** Join cloze text + what was typed in each blank. Printed words are part of the answer. */
export function composeClozeAnswer(prompt: string, fills: string[]): string {
  const parts = clozePromptParts(prompt);
  const blanks = parts.filter((part) => part.kind === "blank");
  if (blanks.length === 0) {
    return tidyAnswerSpacing(
      stripImperativePersonCues(stripSubjectGenderTags(fills[0] ?? ""))
    );
  }
  if (blanks.length === 1) {
    const lead = parts[0]?.kind === "text" ? parts[0].text : "";
    const last = parts[parts.length - 1];
    const trail = last?.kind === "text" && last !== parts[0] ? last.text : "";
    const middle = stripRepeatedEdge(
      stripRepeatedEdge(fills[0] ?? "", lead, "start"),
      trail,
      "end"
    );
    return tidyAnswerSpacing(
      stripImperativePersonCues(stripSubjectGenderTags(`${lead}${middle}${trail}`))
    );
  }
  let blankIndex = 0;
  let out = "";
  for (const part of parts) {
    if (part.kind === "text") out += part.text;
    else out += (fills[blankIndex++] ?? "").trim();
  }
  return tidyAnswerSpacing(stripImperativePersonCues(stripSubjectGenderTags(out)));
}

function joinAnswerParts(prefix: string, body: string, suffix: string): string {
  const left = stripSubjectGenderTags(prefix);
  const right = stripSubjectGenderTags(suffix);
  const mid = body.trim();
  let out = left;
  const needsSpace = (current: string, next: string) =>
    Boolean(current && next && !/\s$/.test(current) && !/^[,.;:!?…]/.test(next));
  if (mid) {
    if (needsSpace(out, mid)) out += " ";
    out += mid;
  }
  if (right) {
    if (needsSpace(out, right)) out += " ";
    out += right.trimStart();
  }
  return tidyAnswerSpacing(out);
}

/** Line 2: stable prefix/suffix count even when the learner only typed the middle. */
export function composeAffixedAnswer(prefix: string, fill: string, suffix: string): string {
  const body = stripRepeatedEdge(stripRepeatedEdge(fill, prefix, "start"), suffix, "end");
  return joinAnswerParts(prefix, body, suffix);
}

export function practiceLine1Placeholder(): string {
  return PRACTICE_LINE1_PLACEHOLDER;
}

export function practiceLine2Placeholder(): string {
  return PRACTICE_LINE2_PLACEHOLDER;
}

/** Engine weight chips (`aux_eviction 76.8→87.6`) stay on Analytics, not Practice. */
export function shouldShowPracticeWeightChips(): boolean {
  return false;
}

export type PracticeWeightUpdate = {
  node_id: string;
  lemma: string;
  before: number;
  after: number;
  outcome: "error" | "mastered";
};

export type PracticeErrorLikelihoodChip = {
  node_id: string;
  label: string;
  increase_pct: number;
};

/**
 * Relative increase in adaptive weight after a miss — a proxy for how much more
 * often that rule/word will be drawn in future exercises.
 */
export function adaptiveLikelihoodIncreasePercent(before: number, after: number): number {
  if (!Number.isFinite(before) || !Number.isFinite(after) || before <= 0) return 0;
  if (after <= before) return 0;
  return Math.max(0, Math.round(((after - before) / before) * 100));
}

/** Learner-facing chips for errors only (mastered decays stay off Practice). */
export function practiceErrorLikelihoodChips(
  updates: PracticeWeightUpdate[] | null | undefined
): PracticeErrorLikelihoodChip[] {
  if (!updates?.length) return [];
  const chips: PracticeErrorLikelihoodChip[] = [];
  for (const update of updates) {
    if (update.outcome !== "error") continue;
    const increase_pct = adaptiveLikelihoodIncreasePercent(update.before, update.after);
    if (increase_pct <= 0) continue;
    const label = (update.lemma || update.node_id).trim();
    if (!label) continue;
    chips.push({
      node_id: update.node_id,
      label,
      increase_pct,
    });
  }
  return chips;
}

export function practiceErrorLikelihoodChipText(chip: PracticeErrorLikelihoodChip): string {
  return `${chip.label} +${chip.increase_pct}%`;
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

/**
 * Log preview chips must follow the grade, not the word diff. Blank-span
 * diffs no longer paint omitted subject/complement as added; still trust
 * line*_correct over chip color when they disagree.
 */
export function practiceLogPreviewLineCorrect(params: {
  attemptCorrect: boolean;
  mechanicalCorrect: boolean;
}): boolean {
  return params.attemptCorrect || params.mechanicalCorrect;
}

/** One-line CONJ/TRANS PASS/FIX for the mobile sticky grade footer. */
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
 * After Check Answer, hide New Exercise and the cloze card.
 * Streak stays in the app header. Only the grade panel and Next remain.
 */
export function shouldShowPracticeExerciseChrome(hasGradeResult: boolean): boolean {
  return !hasGradeResult;
}

/** Skip-without-grading is admin chrome. Learners go through Check Answer → Next. */
export function shouldShowPracticeNewExercise(role?: AppRole | null): boolean {
  return Boolean(role) && roleAtLeast(role as AppRole, "admin");
}

export const PRACTICE_STREAK_PILL_CLASS =
  "px-2.5 py-1 rounded-md bg-black border border-white text-white font-mono text-xs inline-flex items-center gap-1" as const;

export const PRACTICE_STREAK_COUNT_CLASS = "text-yellow-400 font-semibold" as const;

export const PRACTICE_VERB_LEMMA_CHIP_CLASS =
  "text-xs font-mono text-yellow-400 border border-yellow-400/40 bg-zinc-900 px-2 py-0.5 rounded" as const;

/** English gloss from verb/lexicon metadata — no translation pipeline. */
export function practiceVerbGloss(
  verb: { metadata?: Record<string, unknown> | null } | null | undefined
): string | null {
  const raw = verb?.metadata?.gloss;
  if (typeof raw !== "string") return null;
  const gloss = raw.trim();
  return gloss.length > 0 ? gloss : null;
}

/** Admin skip-without-grading control: icon only, sits left of the infinitive chip. */
export const PRACTICE_NEW_EXERCISE_ICON_CLASS =
  "inline-flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors cursor-pointer" as const;

/**
 * After Check Answer, park Next + PASS/FIX in a mobile-only sticky footer so
 * they are not trapped above a long diff. Desktop keeps the inline Next.
 */
export const PRACTICE_STICKY_GRADE_FOOTER_VISIBILITY_CLASS = "md:hidden" as const;

/**
 * Room under the conjugation table so vous / ils / the mood note can scroll
 * above the sticky Next bar. pb-24 was shorter than the footer, so the last
 * rows looked missing.
 */
export const PRACTICE_GRADE_FOOTER_CLEARANCE_CLASS =
  "max-md:pb-[calc(9rem+env(safe-area-inset-bottom,0px))]" as const;

export function shouldShowStickyGradeFooter(params: {
  hasGradeResult: boolean;
  viewportWidth: number;
}): boolean {
  if (!params.hasGradeResult) return false;
  return params.viewportWidth < PRACTICE_ACCENT_BAR_MD_MIN_WIDTH;
}

export const PRACTICE_SESSION_STORAGE_KEY = "french-drill-engine:practice-session" as const;
export const PRACTICE_SESSION_VERSION = 1 as const;

export interface PracticePersistedGrade {
  attempt_id: string;
  grade: GradeOutput;
  conjugation_table?: VerbConjugationTable | null;
  weight_updates: unknown[];
  llm_provider: "gemini" | "fallback" | "catalog";
}

export interface PracticeSessionSnapshot {
  version: typeof PRACTICE_SESSION_VERSION;
  streak: number;
  drill: GeneratedDrillPayload | null;
  userLine1: string;
  userLine2: string;
  result: PracticePersistedGrade | null;
}

const PersistedGradeSchema = z.object({
  attempt_id: z.string().min(1),
  grade: GradeOutputSchema,
  conjugation_table: VerbConjugationTableSchema.nullable().optional(),
  weight_updates: z.array(z.unknown()).optional().default([]),
  llm_provider: z.enum(["gemini", "fallback", "catalog"]),
});

function isNodeLike(value: unknown): boolean {
  return Boolean(value && typeof value === "object");
}

export function isPersistedPracticeDrill(value: unknown): value is GeneratedDrillPayload {
  if (!value || typeof value !== "object") return false;
  const payload = value as Record<string, unknown>;
  if (
    payload.llm_provider !== "gemini" &&
    payload.llm_provider !== "fallback" &&
    payload.llm_provider !== "replay" &&
    payload.llm_provider !== "catalog"
  ) {
    return false;
  }
  const prompt = payload.prompt;
  const roll = payload.roll;
  if (!prompt || typeof prompt !== "object" || !roll || typeof roll !== "object") return false;
  const p = prompt as Record<string, unknown>;
  const r = roll as Record<string, unknown>;
  return (
    typeof p.line1_prompt === "string" &&
    p.line1_prompt.trim().length > 0 &&
    typeof p.expected_line1_canonical === "string" &&
    p.expected_line1_canonical.trim().length > 0 &&
    isNodeLike(r.clause_form) &&
    isNodeLike(r.tense_mood) &&
    isNodeLike(r.syntactic_frame) &&
    isNodeLike(r.verb) &&
    isNodeLike(r.subject)
  );
}

export function parsePracticePersistedGrade(value: unknown): PracticePersistedGrade | null {
  const parsed = PersistedGradeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function emptyPracticeSession(): PracticeSessionSnapshot {
  return {
    version: PRACTICE_SESSION_VERSION,
    streak: 0,
    drill: null,
    userLine1: "",
    userLine2: "",
    result: null,
  };
}

export function parsePracticeSession(raw: string | null | undefined): PracticeSessionSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.version !== PRACTICE_SESSION_VERSION) return null;
    const streak = parsed.streak;
    if (typeof streak !== "number" || !Number.isFinite(streak) || streak < 0) return null;
    const drill = isPersistedPracticeDrill(parsed.drill) ? parsed.drill : null;
    return {
      version: PRACTICE_SESSION_VERSION,
      streak: Math.floor(streak),
      drill,
      userLine1: typeof parsed.userLine1 === "string" ? parsed.userLine1 : "",
      userLine2: typeof parsed.userLine2 === "string" ? parsed.userLine2 : "",
      result: parsePracticePersistedGrade(parsed.result),
    };
  } catch {
    return null;
  }
}

export function serializePracticeSession(session: PracticeSessionSnapshot): string {
  return JSON.stringify(session);
}

export function shouldRestorePracticeDrill(session: PracticeSessionSnapshot | null): boolean {
  return Boolean(session?.drill);
}

export function practiceSessionSnapshot(params: {
  streak: number;
  drill: GeneratedDrillPayload | null;
  userLine1: string;
  userLine2: string;
  result: PracticePersistedGrade | null;
}): PracticeSessionSnapshot {
  return {
    version: PRACTICE_SESSION_VERSION,
    streak: params.streak,
    drill: params.drill,
    userLine1: params.userLine1,
    userLine2: params.userLine2,
    result: params.result,
  };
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
