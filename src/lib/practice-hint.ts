import { getFrameCode } from "@/lib/engine/constraints";
import { getMechanicInfo } from "@/lib/mechanics";
import type { RollResult } from "@/lib/types";

export interface PracticeHintView {
  auxiliary: string;
  frame: string;
  mechanic: string;
  mechanics: Array<{ id: string; title: string; description: string }>;
  contextCue: string | null;
}

export interface GrammarBreakdownFacts {
  auxiliary: string;
  frame: string;
  targetClitics: string;
  mechanic: string;
  mechanics: string[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Learner-facing mapping for the Hint panel.
 * Names the mechanic (partitive → en) without dumping this drill's target_clitics list.
 */
export function hintMechanicLabel(
  roll: Pick<RollResult, "determiner_mode" | "locked_preposition" | "syntactic_frame">
): string {
  const frameCode = getFrameCode(roll.syntactic_frame);

  if (frameCode === "reflexive_preposition") {
    return roll.locked_preposition === "de" ? "de + thing → en" : "à/dans/sur + non-human → y";
  }

  if (frameCode === "labile_transitive" || frameCode === "standard_transitive") {
    if (roll.determiner_mode === "indefinite_partitive") return "partitive → en";
    if (roll.determiner_mode === "indefinite") return "indefinite un/une → en";
    return "definite COD → preceding object pronoun";
  }

  if (roll.locked_preposition === "de") return "de + place → en";
  if (roll.locked_preposition) return "à/dans/sur + place → y";
  return "pronoun transformation";
}

/**
 * Strip phrases that print this drill's target clitic as the answer.
 * Mapping labels such as "partitive → en" are kept.
 */
export function softenContextHint(text: string, targetClitics: string[]): string {
  const raw = text.trim();
  if (!raw) return "";

  const targets = targetClitics
    .map((clitic) => clitic.toLowerCase().replace(/’/g, "'").trim())
    .filter(Boolean);
  if (targets.length === 0) return raw;

  const alt = targets.map(escapeRegExp).join("|");
  let out = raw;

  out = out.replace(
    new RegExp(
      `(?:(?:the|le|la|l')\\s+)?(?:target\\s+)?(?:clitics?|clitiques?|pronouns?|pronoms?)\\s+(?:['"«]\\s*)?(${alt})(?:\\s*['"»])?`,
      "gi"
    ),
    "the object pronoun"
  );

  out = out.replace(
    new RegExp(`\\b(?:using|with|via)\\s+(?:the\\s+)?(?:['"«]\\s*)?(${alt})(?:\\s*['"»])?\\b`, "gi"),
    "using the object pronoun"
  );

  out = out.replace(
    new RegExp(`(?<![→\\->]\\s*)(['"«])\\s*(${alt})\\s*(['"»])`, "gi"),
    "the object pronoun"
  );

  return out.replace(/\s{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
}

export function isFallbackHintDump(text: string): boolean {
  return text.trim().startsWith("Auxiliary:");
}

export function buildPracticeHint(roll: RollResult, contextHint?: string): PracticeHintView {
  const raw = (contextHint ?? "").trim();
  const cue = isFallbackHintDump(raw) ? "" : softenContextHint(raw, roll.target_clitics);

  return {
    auxiliary: roll.locked_auxiliary,
    frame: roll.syntactic_frame.lemma,
    mechanic: hintMechanicLabel(roll),
    mechanics: roll.active_mechanics.map((id) => ({ id, ...getMechanicInfo(id) })),
    contextCue: cue || null,
  };
}

export function grammarBreakdownFacts(roll: RollResult): GrammarBreakdownFacts {
  return {
    auxiliary: roll.locked_auxiliary,
    frame: roll.syntactic_frame.lemma,
    targetClitics: roll.target_clitics.join(" + ") || "none",
    mechanic: hintMechanicLabel(roll),
    mechanics: [...roll.active_mechanics],
  };
}

/** True when copy dumps this drill's target clitic as a labeled answer, not a mapping. */
export function leaksTargetCliticDump(text: string, targetClitics: string[]): boolean {
  const lower = text.toLowerCase();
  if (/\btarget\s+clitics?\b/.test(lower)) return true;

  for (const clitic of targetClitics) {
    const token = clitic.toLowerCase().replace(/’/g, "'");
    if (!token) continue;
    const escaped = escapeRegExp(token);
    if (new RegExp(`(?:clitic|clitique)\\s+['"«]?${escaped}['"»]?`, "i").test(text)) {
      return true;
    }
  }
  return false;
}
