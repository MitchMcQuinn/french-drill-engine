import {
  getClauseCode,
  getFrameCode,
  getTenseCode,
  isCoreConjugationFrame,
  isFuturProche,
  isIndicatifPresent,
  isIndirectObjectFrame,
  isPronounRewriteDirectObjectFrame,
} from "@/lib/engine/constraints";
import { getMechanicInfo, type MechanicInfo } from "@/lib/mechanics";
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

/** Whole-token en / y / être — the Line 2 clitic and Line 1 auxiliary answers. */
const HINT_ANSWER_TOKEN = /(?<!\p{L})(en|y|être|etre)(?!\p{L})/iu;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Instructor mapping for Grammar Breakdown. May name en / y.
 * Hint uses {@link hintMechanicLabel} instead so it does not print the answer.
 */
export function breakdownMechanicLabel(
  roll: Pick<RollResult, "determiner_mode" | "locked_preposition" | "syntactic_frame">
): string {
  const frameCode = getFrameCode(roll.syntactic_frame);

  if (isCoreConjugationFrame(frameCode)) {
    return "core conjugation — keep the complement";
  }

  if (frameCode === "reflexive_preposition") {
    return roll.locked_preposition === "de" ? "de + thing → en" : "à/dans/sur + non-human → y";
  }

  if (isPronounRewriteDirectObjectFrame(frameCode)) {
    if (roll.determiner_mode === "indefinite_partitive") return "partitive → en";
    if (roll.determiner_mode === "indefinite") return "indefinite un/une → en";
    return "definite COD → preceding object pronoun";
  }

  if (isIndirectObjectFrame(frameCode)) {
    return "à + person → lui/leur";
  }

  if (roll.locked_preposition === "de") return "de + place → en";
  if (roll.locked_preposition) return "à/dans/sur + place → y";
  return "pronoun transformation";
}

/**
 * Learner-facing mapping for the Hint panel.
 * Names the mechanic without printing en, y, or être.
 */
export function hintMechanicLabel(
  roll: Pick<RollResult, "determiner_mode" | "locked_preposition" | "syntactic_frame">
): string {
  const frameCode = getFrameCode(roll.syntactic_frame);

  if (isCoreConjugationFrame(frameCode)) {
    return "core conjugation — keep the complement";
  }

  if (frameCode === "reflexive_preposition") {
    return roll.locked_preposition === "de"
      ? "de + thing → quantity pronoun"
      : "à/dans/sur + non-human → location pronoun";
  }

  if (isPronounRewriteDirectObjectFrame(frameCode)) {
    if (roll.determiner_mode === "indefinite_partitive") return "partitive → quantity pronoun";
    if (roll.determiner_mode === "indefinite") return "indefinite un/une → quantity pronoun";
    return "definite COD → preceding object pronoun";
  }

  if (isIndirectObjectFrame(frameCode)) {
    return "à + person → indirect object pronoun";
  }

  if (roll.locked_preposition === "de") return "de + place → source locative pronoun";
  if (roll.locked_preposition) return "à/dans/sur + place → location pronoun";
  return "pronoun transformation";
}

/** Teach auxiliary choice without naming être / avoir. */
export function hintAuxiliaryLabel(
  roll: Pick<RollResult, "locked_auxiliary" | "syntactic_frame" | "clause_form" | "tense_mood">
): string {
  const clauseCode = getClauseCode(roll.clause_form);
  if (clauseCode === "passive") {
    return "passive — agree the past participle with the promoted subject";
  }

  if (isFuturProche(getTenseCode(roll.tense_mood))) {
    return "near future — conjugate aller in the present and keep the infinitive";
  }

  if (isIndicatifPresent(getTenseCode(roll.tense_mood))) {
    return "present — conjugate the verb for the subject";
  }

  const frameCode = getFrameCode(roll.syntactic_frame);
  if (isCoreConjugationFrame(frameCode)) {
    return "core conjugation — conjugate the verb and keep the complement";
  }
  switch (frameCode) {
    case "labile_intransitive":
    case "standard_intransitive":
      return "intransitive motion — agree the past participle with the subject";
    case "labile_transitive":
    case "standard_transitive":
      return "transitive — participle agrees only with a preceding direct object";
    case "standard_indirect":
      return "indirect object — participle stays invariable with the person pronoun";
    case "reflexive_preposition":
      return "pronominal — agree with the subject unless the participle is invariable";
    default:
      return "compound-tense auxiliary — choose from the verb's valency";
  }
}

/** Strip parenthetical être / avoir from frame lemmas for Hint. */
export function hintFrameLabel(lemma: string): string {
  return lemma.replace(/\s*\((?:être|etre|avoir)\)/gi, "").trim();
}

/** Learner-facing mechanic blurbs — catalog copy still names en / y / être for instructors. */
const LEARNER_MECHANIC_COPY: Record<string, MechanicInfo> = {
  aux_eviction: {
    title: "Auxiliary Eviction (motion vs object)",
    description:
      "A labile motion verb takes a different auxiliary when it has a direct object.",
  },
  en_no_agreement: {
    title: "Invariable Participle (quantity replacement)",
    description:
      "Keeping the past participle invariable when a partitive or indefinite object is replaced.",
  },
  prep_pronoun_mismatch: {
    title: "Preposition-to-Pronoun Mapping",
    description:
      "Replace à/dans/sur + non-human with the location pronoun, de + thing with the quantity pronoun, and à + person with lui/leur.",
  },
  clitic_order: {
    title: "Clitic Cluster Order",
    description:
      "Order stacked pronouns before the verb or auxiliary (reflexive, then objects, then location/quantity).",
  },
  elision_liaison: {
    title: "Elision & Contraction",
    description: "Elide pronouns or articles before vowels and h muet (l', s', d', n').",
  },
  passive_agreement: {
    title: "Passive Voice Agreement",
    description:
      "Conjugate the passive auxiliary in the target tense and agree the past participle with the passive subject.",
  },
};

export function learnerMechanicInfo(id: string): MechanicInfo {
  const override = LEARNER_MECHANIC_COPY[id];
  const raw = override ?? getMechanicInfo(id);
  return {
    title: redactHintAnswerTokens(raw.title),
    description: redactHintAnswerTokens(raw.description),
  };
}

export function hintLeaksEnYEtre(text: string): boolean {
  return HINT_ANSWER_TOKEN.test(text);
}

export function practiceHintLearnerText(hint: PracticeHintView): string {
  return [
    hint.auxiliary,
    hint.frame,
    hint.mechanic,
    ...hint.mechanics.flatMap((m) => [m.title, m.description]),
    hint.contextCue ?? "",
  ].join("\n");
}

/**
 * Rewrite mapping arrows and named auxiliaries so Hint copy cannot print the answers.
 */
export function redactHintAnswerTokens(text: string): string {
  let out = text;

  out = out.replace(/([→\-]>?)\s*en(?!\p{L})/giu, "$1 quantity pronoun");
  out = out.replace(/([→\-]>?)\s*y(?!\p{L})/giu, "$1 location pronoun");

  // être is not an ASCII \w token, so \bêtre\b never matches.
  out = out.replace(/(?<!\p{L})être(?!\p{L})/giu, "the subject-agreement auxiliary");
  out = out.replace(/(?<!\p{L})etre(?!\p{L})/giu, "the subject-agreement auxiliary");
  out = out.replace(/(?<!\p{L})avoir(?!\p{L})/giu, "the object-taking auxiliary");

  out = out.replace(/(?<!\p{L})en(?!\p{L})/giu, "the quantity pronoun");
  out = out.replace(/(?<!\p{L})y(?!\p{L})/giu, "the location pronoun");

  return out.replace(/\s{2,}/g, " ").trim();
}

/**
 * Strip phrases that print this drill's target clitic or auxiliary as the answer.
 */
export function softenContextHint(text: string, targetClitics: string[]): string {
  const raw = text.trim();
  if (!raw) return "";

  const targets = targetClitics
    .map((clitic) => clitic.toLowerCase().replace(/’/g, "'").trim())
    .filter(Boolean);

  let out = raw;

  if (targets.length > 0) {
    const alt = targets.map(escapeRegExp).join("|");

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
  }

  return redactHintAnswerTokens(out).replace(/\s+([,.;:!?])/g, "$1").trim();
}

export function isFallbackHintDump(text: string): boolean {
  return text.trim().startsWith("Auxiliary:");
}

export function buildPracticeHint(roll: RollResult, contextHint?: string): PracticeHintView {
  const raw = (contextHint ?? "").trim();
  const cue = isFallbackHintDump(raw) ? "" : softenContextHint(raw, roll.target_clitics);

  return {
    auxiliary: hintAuxiliaryLabel(roll),
    frame: hintFrameLabel(roll.syntactic_frame.lemma),
    mechanic: hintMechanicLabel(roll),
    mechanics: roll.active_mechanics.map((id) => ({ id, ...learnerMechanicInfo(id) })),
    contextCue: cue || null,
  };
}

export function grammarBreakdownFacts(roll: RollResult): GrammarBreakdownFacts {
  return {
    auxiliary: roll.locked_auxiliary,
    frame: roll.syntactic_frame.lemma,
    targetClitics: roll.target_clitics.join(" + ") || "none",
    mechanic: breakdownMechanicLabel(roll),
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
