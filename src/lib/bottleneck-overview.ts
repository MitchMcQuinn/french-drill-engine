import {
  frameRequiresLine2,
  getFrameCode,
  getTenseCode,
  isCompoundTense,
} from "@/lib/engine/constraints";
import { INDEFINITE_COD_CUE, isTransitiveIndefiniteCod } from "@/lib/llm/indefinite-cod-cue";
import type { MechanicalAnalysis } from "@/lib/grade-match";
import type { RollResult } from "@/lib/types";

function formatMissingAccentNote(words: string[]): string | null {
  const uniq = Array.from(new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean)));
  if (uniq.length === 0) return null;
  if (uniq.length === 1) return `Note: missing accent on « ${uniq[0]} ».`;
  if (uniq.length === 2) return `Note: missing accents on « ${uniq[0]} » and « ${uniq[1]} ».`;
  const head = uniq.slice(0, -1).map((w) => `« ${w} »`).join(", ");
  return `Note: missing accents on ${head}, and « ${uniq[uniq.length - 1]} ».`;
}

export const BOTTLENECK_ISSUE_CODES = [
  "exact_match",
  "subject_pronoun_ok",
  "adverb_position_between_aux_and_pp",
  "word_order",
  "participle_accent",
  "conjugation_or_auxiliary",
  "indefinite_cod_en",
  "locative_clitic_y_en",
  "transformation_clitic",
  "missing_elision",
  "missing_accent_note",
] as const;

export type BottleneckIssueCode = (typeof BOTTLENECK_ISSUE_CODES)[number];

export type BottleneckIssue = {
  code: BottleneckIssueCode;
  line: 0 | 1 | 2;
  severity: "success" | "note" | "fail";
};

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function allMissingAccents(analysis: MechanicalAnalysis): string[] {
  return Array.from(new Set([...analysis.line1.missingAccents, ...analysis.line2.missingAccents]));
}

/**
 * Final learner-facing diagnostics. Only issues that survive here may appear
 * in the Grammar Bottleneck overview.
 */
export function collectFinalBottleneckIssues(params: {
  analysis: MechanicalAnalysis;
  roll: RollResult;
  line1Correct: boolean;
  line2Correct: boolean;
}): BottleneckIssue[] {
  const { analysis, roll, line1Correct, line2Correct } = params;
  const line1Only = !frameRequiresLine2(getFrameCode(roll.syntactic_frame));
  const tense = getTenseCode(roll.tense_mood);
  const compound = isCompoundTense(tense);
  const issues: BottleneckIssue[] = [];

  if (line1Correct && line2Correct) {
    issues.push({ code: "exact_match", line: 0, severity: "success" });
    if (analysis.line1.subjectPronounAccepted || analysis.line2.subjectPronounAccepted) {
      issues.push({ code: "subject_pronoun_ok", line: 0, severity: "note" });
    }
    if (allMissingAccents(analysis).length > 0) {
      issues.push({ code: "missing_accent_note", line: 0, severity: "note" });
    }
    return issues;
  }

  if (analysis.line1.subjectPronounAccepted || analysis.line2.subjectPronounAccepted) {
    issues.push({ code: "subject_pronoun_ok", line: 0, severity: "note" });
  }

  const line1OnlyElision =
    !line1Correct &&
    analysis.elision.missingRequiredElision &&
    !analysis.elision.usedWrongAuxiliaryFamily &&
    analysis.line1.equivalent &&
    !analysis.line1.orderMismatch &&
    !analysis.line1.participleAccentMismatch;

  if (!line1Correct) {
    if (analysis.line1.adverbParticipleOrderMismatch && compound && roll.modifier_adverb) {
      issues.push({
        code: "adverb_position_between_aux_and_pp",
        line: 1,
        severity: "fail",
      });
    } else if (analysis.line1.orderMismatch || analysis.line1.adverbParticipleOrderMismatch) {
      issues.push({ code: "word_order", line: 1, severity: "fail" });
    } else if (analysis.line1.participleAccentMismatch) {
      issues.push({ code: "participle_accent", line: 1, severity: "fail" });
    } else if (!line1OnlyElision) {
      issues.push({ code: "conjugation_or_auxiliary", line: 1, severity: "fail" });
    }
  }

  if (!line1Only && !line2Correct) {
    const locative = analysis.locativeClitic;
    const locativeFail = Boolean(locative && locative.missingExpected);

    if (locativeFail) {
      // Prefer an explicit à→y / de→en diagnosis over a false word-order flag
      // (e.g. futur proche + aller can trip adverb/pp detection).
      issues.push({ code: "locative_clitic_y_en", line: 2, severity: "fail" });
    } else if (analysis.line2.adverbParticipleOrderMismatch && compound && roll.modifier_adverb) {
      issues.push({
        code: "adverb_position_between_aux_and_pp",
        line: 2,
        severity: "fail",
      });
    } else if (analysis.line2.orderMismatch && !analysis.line2.adverbParticipleOrderMismatch) {
      // True bag-equal reorder only — not the false adv/pp bit alone.
      issues.push({ code: "word_order", line: 2, severity: "fail" });
    } else if (analysis.line2.participleAccentMismatch) {
      issues.push({ code: "participle_accent", line: 2, severity: "fail" });
    } else if (isTransitiveIndefiniteCod(roll)) {
      issues.push({ code: "indefinite_cod_en", line: 2, severity: "fail" });
    } else {
      issues.push({ code: "transformation_clitic", line: 2, severity: "fail" });
    }
  }

  if (
    analysis.elision.missingRequiredElision &&
    analysis.elision.requiredElidedForms.length > 0 &&
    !analysis.elision.usedWrongAuxiliaryFamily
  ) {
    issues.push({ code: "missing_elision", line: 1, severity: "fail" });
  }

  if (allMissingAccents(analysis).length > 0) {
    issues.push({ code: "missing_accent_note", line: 0, severity: "note" });
  }

  return issues;
}

function lineLabel(line: 1 | 2, line1Only: boolean): string {
  if (line1Only || line === 1) return "The conjugated answer";
  return "The transformation";
}

function renderIssue(
  issue: BottleneckIssue,
  params: {
    analysis: MechanicalAnalysis;
    roll: RollResult;
    line1Only: boolean;
  }
): string | null {
  const { analysis, line1Only } = params;
  switch (issue.code) {
    case "exact_match":
      if (line1Only) {
        return "Exact match! The conjugated form matches the subject and tense.";
      }
      return "Exact match! Auxiliary choice, clitic ordering, and agreement are all on target.";
    case "subject_pronoun_ok":
      return `« ${capitalize(analysis.alias.pronoun)} » is a valid subject pronoun for « ${analysis.alias.namedSurface} ».`;
    case "adverb_position_between_aux_and_pp": {
      const label = lineLabel(issue.line === 2 ? 2 : 1, line1Only);
      return `${label} word order is not quite right. In compound tenses, a short adverb such as « immédiatement » belongs between the auxiliary and the past participle (ont immédiatement monté), not after the participle.`;
    }
    case "word_order": {
      const label = lineLabel(issue.line === 2 ? 2 : 1, line1Only);
      return `${label} word order is not quite right. Check the highlighted differences below.`;
    }
    case "participle_accent": {
      const label = lineLabel(issue.line === 2 ? 2 : 1, line1Only);
      return `${label} still needs the expected past participle (é vs e changes the conjugation).`;
    }
    case "conjugation_or_auxiliary":
      return "The conjugated answer still needs the expected conjugation, auxiliary, or complement.";
    case "indefinite_cod_en":
      return `The transformation still needs the indefinite mapping (${INDEFINITE_COD_CUE}), not the COD pronoun le/la. Past participles with en stay invariable.`;
    case "locative_clitic_y_en": {
      const loc = analysis.locativeClitic;
      if (!loc) {
        return "The transformation still needs the expected locative clitic (« y » or « en »).";
      }
      const cue = loc.cue ? ` for « ${loc.cue} »` : "";
      const mapping = `${loc.preposition} → ${loc.expected}`;
      if (loc.usedWrong) {
        if (loc.expected === "y") {
          return `The transformation needs « y »${cue} (${mapping}), not « en ». « en » replaces de/du/des phrases; « y » replaces à/au/aux (and other non-de locations).`;
        }
        return `The transformation needs « en »${cue} (${mapping}), not « y ». « y » replaces à/au/aux phrases; « en » replaces de/du/des.`;
      }
      return `The transformation still needs « ${loc.expected} »${cue} (${mapping}).`;
    }
    case "transformation_clitic":
      return "The transformation still needs the expected clitic transformation and agreement.";
    case "missing_elision": {
      const form = analysis.elision.requiredElidedForms[0] ?? "";
      const unelided = form.replace(/^n'/i, "ne ");
      return `Missing elision on the required auxiliary: « ${form} », not « ${unelided} ».`;
    }
    case "missing_accent_note":
      return formatMissingAccentNote(allMissingAccents(analysis));
    default:
      return null;
  }
}

export type BottleneckIssueBrief = {
  code: BottleneckIssueCode;
  line: 0 | 1 | 2;
  severity: "success" | "note" | "fail";
  /** Locked tutor sentence for this issue — polish may rephrase, not invent past it. */
  deterministic_sentence: string;
};

export type BottleneckOverviewPackage = {
  deterministic_summary: string;
  issues: BottleneckIssueBrief[];
  line1_only: boolean;
  locative_clitic: MechanicalAnalysis["locativeClitic"];
};

/**
 * Deterministic Grammar Bottleneck overview. Every sentence maps to a
 * surviving final issue code. Optional LLM polish may rephrase this text
 * but must not invent new diagnoses.
 */
export function renderBottleneckOverview(params: {
  analysis: MechanicalAnalysis;
  roll: RollResult;
  line1Correct: boolean;
  line2Correct: boolean;
}): string {
  return buildBottleneckOverviewPackage(params).deterministic_summary;
}

/** Structured deterministic review for an optional LLM polish pass. */
export function buildBottleneckOverviewPackage(params: {
  analysis: MechanicalAnalysis;
  roll: RollResult;
  line1Correct: boolean;
  line2Correct: boolean;
}): BottleneckOverviewPackage {
  const line1Only = !frameRequiresLine2(getFrameCode(params.roll.syntactic_frame));
  const issues = collectFinalBottleneckIssues(params);
  const briefs: BottleneckIssueBrief[] = [];
  for (const issue of issues) {
    const sentence = renderIssue(issue, { ...params, line1Only });
    if (!sentence?.trim()) continue;
    briefs.push({
      code: issue.code,
      line: issue.line,
      severity: issue.severity,
      deterministic_sentence: sentence.trim(),
    });
  }

  const deterministic_summary =
    briefs.length > 0
      ? briefs.map((b) => b.deterministic_sentence).join(" ")
      : "There's still a grammar issue. Check the highlighted differences below.";

  return {
    deterministic_summary,
    issues: briefs,
    line1_only: line1Only,
    locative_clitic: params.analysis.locativeClitic,
  };
}

/** Test/helper: whether a summary could have mentioned an inapplicable compound-adverb rule. */
export function overviewMentionsCompoundAdverbAdvice(text: string): boolean {
  return /immédiatement|between the auxiliary and the past participle|compound tenses/i.test(
    text
  );
}
