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

/** Grammar systems whose rotation is edited on Config. */
export const CONFIG_NODE_CATEGORIES: readonly NodeCategory[] = [
  "clause_form",
  "tense_mood",
  "syntactic_frame",
  "subject",
  "mechanic",
];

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
  return "The full grammar graph is in rotation. Practice adapts to what you miss. Turn clause forms, tenses, frames, subjects, and mechanics on or off below.";
}

export function configLexiconHandoff(): string {
  return "Verbs, determiners, and other words live on the Lexicon page.";
}

export function lexiconPageBlurb(): string {
  return "Add custom words and turn vocabulary on or off. Clause forms and tenses are on Config.";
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

export function floorValueLabel(pct: number): string {
  return `at least ${clampFloorPct(pct)}%`;
}

export function ceilingValueLabel(pct: number): string {
  return `at most ${clampCeilingPct(pct)}%`;
}

export function adaptationValueLabel(alpha: number): string {
  const pct = adaptationAlphaToSlider(alpha);
  const speed = pct <= 25 ? "Slow" : pct <= 45 ? "Medium" : "Fast";
  return `${speed} · ${pct}`;
}

export function floorLowLabel(): string {
  return "Rarely review known";
}

export function floorHighLabel(): string {
  return "Keep reviewing known";
}

export function ceilingLowLabel(): string {
  return "Spread practice around";
}

export function ceilingHighLabel(): string {
  return "Focus on what you miss";
}

export function adaptationLowLabel(): string {
  return "Slow";
}

export function adaptationHighLabel(): string {
  return "Fast";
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
  return "These stay in a usable band, not 0–100%: known topics never drop to 0%, one weak topic never takes the whole session, and the mix does not lurch after a single answer.";
}

/** Layman captions under Adaptive Guardrail sliders on Config. */

export function floorBaselineIncreaseHint(): string {
  return "Increase this value if you want to keep seeing topics you already know, so they do not drop out of practice.";
}

export function ceilingCapIncreaseHint(): string {
  return "Increase this value if you want to spend more of each session on the topics you keep missing.";
}

export function adaptationRateIncreaseHint(): string {
  return "Increase this value if you want to have the mix of exercises shift faster after each right or wrong answer.";
}
