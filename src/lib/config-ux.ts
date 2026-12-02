import type { NodeCategory, NodeRecord } from "@/lib/types";

/** Pronoun subjects first (je → elles), then named people, then dummy il. */
const SUBJECT_PRONOUN_ORDER = [
  "je",
  "tu",
  "il",
  "elle",
  "on",
  "nous",
  "vous",
  "ils",
  "elles",
] as const;

export function sortConfigSubjectNodes(nodes: NodeRecord[]): NodeRecord[] {
  return [...nodes].sort((a, b) => {
    const key = (node: NodeRecord) => {
      if (node.metadata.impersonal_only) return "2";
      const lemma = node.lemma.replace(/\s*\(impersonnel\)\s*/gi, "").trim().toLowerCase();
      const idx = SUBJECT_PRONOUN_ORDER.indexOf(lemma as (typeof SUBJECT_PRONOUN_ORDER)[number]);
      if (idx >= 0) return `0-${String(idx).padStart(2, "0")}`;
      return `1-${node.lemma}`;
    };
    return key(a).localeCompare(key(b));
  });
}

/** Grammar systems whose rotation is edited on Grammar. */
export const GRAMMAR_CATEGORY_OPTIONS: ReadonlyArray<{
  key: NodeCategory;
  label: string;
  purpose: string;
}> = [
  {
    key: "clause_form",
    label: "Clause Forms",
    purpose:
      "Choose which sentence shapes Practice can use — statements, questions, negatives, commands, and relatives.",
  },
  {
    key: "tense_mood",
    label: "Tenses & Moods",
    purpose:
      "Choose which French tenses and moods can appear, from présent de l'indicatif and imparfait to futur proche and passé composé.",
  },
  {
    key: "syntactic_frame",
    label: "Syntactic Frames",
    purpose:
      "Choose the sentence patterns drills follow, from core être/avoir conjugation to clitic and reflexive rewrites.",
  },
  {
    key: "subject",
    label: "Subjects",
    purpose:
      "Choose who appears as the subject — je, tu, il, elle, on, named people, and the rest.",
  },
  {
    key: "mechanic",
    label: "Mechanics",
    purpose: "Choose which high-friction rules the grader tracks when you miss something.",
  },
];

export const CONFIG_NODE_CATEGORIES: readonly NodeCategory[] = GRAMMAR_CATEGORY_OPTIONS.map(
  (option) => option.key
);

/** Vocabulary whose inventory is edited on Lexicon. */
export const LEXICON_NODE_CATEGORIES: readonly NodeCategory[] = [
  "verb",
  "noun",
  "adjective",
  "adverb",
  "determiner",
  "pronoun",
  "preposition",
];

export function configPageBlurb(): string {
  return "Turn clause forms, tenses, frames, subjects, and mechanics on or off. Practice only uses what you enable here.";
}

export function lexiconPageBlurb(): string {
  return "Turn vocabulary on or off. Clause forms and tenses are on Grammar.";
}

export function addVocabularyPageBlurb(): string {
  return "Add a French word to the shared lexicon. Review the auto-tagged metadata, then save. Classmates can toggle that word on or off for themselves.";
}

export function guardrailsPageBlurb(): string {
  return "Set each control to Low, Medium, or High. That decides how much of each session reviews what you already know versus what you miss, and how fast that mix moves after each answer.";
}

export function practiceLogPageBlurb(): string {
  return "Your last graded exercises. Tap a drill to preview what you wrote and how it was graded. Flag a drill to report a problem.";
}

export function guardrailsGrammarHandoff(): string {
  return "Turn grammar topics on or off on Grammar.";
}

/** Usable band for each guardrail — not 0–100, so the mix stays mixed. */
export const GUARDRAIL_RANGES = {
  floorPct: { min: 1, max: 20, step: 1, default: 5 },
  ceilingPct: { min: 25, max: 75, step: 5, default: 40 },
  adaptationPct: { min: 10, max: 70, step: 5, default: 35 },
} as const;

const FLOOR_CEILING_GAP = 5;

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function clampFloorPct(n: number): number {
  return Math.round(clamp(n, GUARDRAIL_RANGES.floorPct.min, GUARDRAIL_RANGES.floorPct.max));
}

export function clampCeilingPct(
  ceiling: number,
  floor: number = GUARDRAIL_RANGES.floorPct.default
): number {
  const min = Math.max(GUARDRAIL_RANGES.ceilingPct.min, clampFloorPct(floor) + FLOOR_CEILING_GAP);
  return Math.round(clamp(ceiling, min, GUARDRAIL_RANGES.ceilingPct.max));
}

export function clampAdaptationAlpha(alpha: number): number {
  const pct = clamp(
    Math.round((Number.isFinite(alpha) ? alpha : GUARDRAIL_RANGES.adaptationPct.default / 100) * 100),
    GUARDRAIL_RANGES.adaptationPct.min,
    GUARDRAIL_RANGES.adaptationPct.max
  );
  return pct / 100;
}

export function adaptationAlphaToSlider(alpha: number): number {
  return Math.round(clampAdaptationAlpha(alpha) * 100);
}

export function sliderToAdaptationAlpha(slider: number): number {
  return clampAdaptationAlpha(slider / 100);
}

export const GUARDRAIL_LEVELS = ["low", "medium", "high"] as const;
export type GuardrailLevel = (typeof GUARDRAIL_LEVELS)[number];

/** Canonical stored values for the three user-facing levels. */
export const GUARDRAIL_LEVEL_VALUES = {
  floorPct: { low: 1, medium: 5, high: 20 },
  ceilingPct: { low: 25, medium: 40, high: 75 },
  adaptationPct: { low: 10, medium: 35, high: 70 },
} as const;

export function nearestGuardrailLevel(
  value: number,
  key: keyof typeof GUARDRAIL_LEVEL_VALUES
): GuardrailLevel {
  const levels = GUARDRAIL_LEVEL_VALUES[key];
  let best: GuardrailLevel = "medium";
  let bestDist = Number.POSITIVE_INFINITY;
  for (const level of GUARDRAIL_LEVELS) {
    const dist = Math.abs(levels[level] - value);
    if (dist < bestDist) {
      best = level;
      bestDist = dist;
    }
  }
  return best;
}

export function floorLevelFromPct(pct: number): GuardrailLevel {
  return nearestGuardrailLevel(clampFloorPct(pct), "floorPct");
}

export function ceilingLevelFromPct(pct: number): GuardrailLevel {
  return nearestGuardrailLevel(clampCeilingPct(pct), "ceilingPct");
}

export function adaptationLevelFromAlpha(alpha: number): GuardrailLevel {
  return nearestGuardrailLevel(adaptationAlphaToSlider(alpha), "adaptationPct");
}

export function pctFromFloorLevel(level: GuardrailLevel): number {
  return GUARDRAIL_LEVEL_VALUES.floorPct[level];
}

export function pctFromCeilingLevel(level: GuardrailLevel): number {
  return GUARDRAIL_LEVEL_VALUES.ceilingPct[level];
}

export function alphaFromAdaptationLevel(level: GuardrailLevel): number {
  return GUARDRAIL_LEVEL_VALUES.adaptationPct[level] / 100;
}

export function guardrailLevelLabel(level: GuardrailLevel): string {
  if (level === "low") return "Low";
  if (level === "medium") return "Medium";
  return "High";
}

export function floorValueLabel(pct: number): string {
  return guardrailLevelLabel(floorLevelFromPct(pct));
}

export function ceilingValueLabel(pct: number): string {
  return guardrailLevelLabel(ceilingLevelFromPct(pct));
}

export function adaptationValueLabel(alpha: number): string {
  return guardrailLevelLabel(adaptationLevelFromAlpha(alpha));
}

export function floorSliderTitle(): string {
  return "Review of known topics";
}

export function ceilingSliderTitle(): string {
  return "Focus on weak topics";
}

export function adaptationSliderTitle(): string {
  return "How fast the mix changes";
}

export function guardrailsRangeBlurb(): string {
  return "Known topics never drop out completely, one weak topic never takes the whole session, and the mix does not lurch after a single answer.";
}

/** Layman captions under Adaptive Guardrail level pickers. */

export function floorBaselineIncreaseHint(): string {
  return "Choose High if you want to keep seeing topics you already know, so they do not drop out of practice.";
}

export function ceilingCapIncreaseHint(): string {
  return "Choose High if you want to spend more of each session on the topics you keep missing.";
}

export function adaptationRateIncreaseHint(): string {
  return "Choose High if you want the mix of exercises to shift faster after each right or wrong answer.";
}
