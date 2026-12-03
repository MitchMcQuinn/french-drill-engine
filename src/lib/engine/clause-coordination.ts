import { getClauseCode, getSubjectMeta } from "./constraints";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

export type ClauseShapeGateVerdict = {
  decision: "deny";
  reason: string;
};

/** Coordinating conjunctions (mais où est donc Ornicar ?) plus puis. */
export const CLAUSE_COORDINATORS = [
  "et",
  "ou",
  "mais",
  "donc",
  "or",
  "ni",
  "car",
  "puis",
] as const;

const COORDINATOR_RE = new RegExp(
  String.raw`(?:^|[,;:\s])(${CLAUSE_COORDINATORS.join("|")})\s+`,
  "gi"
);

const SUBJECT_PRONOUN_RE = /^(je|tu|il|elle|on|nous|vous|ils|elles|j')\b/i;
const DETERMINER_RE =
  /^(le|la|les|un|une|des|du|de|d'|ce|cet|cette|ces|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leur|leurs|l'|au|aux)\b/i;

const PARTIR_PRESENT: Record<string, string> = {
  "1_sg": "pars",
  "2_sg": "pars",
  "3_sg": "part",
  "1_pl": "partons",
  "2_pl": "partez",
  "3_pl": "partent",
};

const PARTIR_IMPERATIVE: Record<string, string> = {
  "2_sg": "pars",
  "1_pl": "partons",
  "2_pl": "partez",
};

function rhsLooksLikeFiniteClause(rhs: string): boolean {
  const t = rhs.trim().replace(/^['’]+/, "");
  if (!t) return false;
  if (SUBJECT_PRONOUN_RE.test(t)) return true;
  if (DETERMINER_RE.test(t)) return false;
  // "Claire et Sophie …" — second proper name, not a second clause.
  if (/^[A-ZÉÈÊÀÂÎÏÔÛÜÇ]/.test(t)) return false;
  return /[a-zàâäéèêëïîôùûüç]/.test(t);
}

export function isCoordinatedClauseRoll(roll: Pick<RollResult, "clause_form">): boolean {
  return getClauseCode(roll.clause_form) === "coordinated";
}

/** True when the French has two finite clauses joined by a coordinator. */
export function textHasClauseCoordination(text: string): boolean {
  const n = text.replace(/[’‘‛`]/g, "'").replace(/\s+/g, " ").trim();
  if (!n) return false;
  COORDINATOR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = COORDINATOR_RE.exec(n))) {
    const rhs = n.slice(match.index + match[0].length);
    if (rhsLooksLikeFiniteClause(rhs)) return true;
  }
  return false;
}

export function promptHasClauseCoordination(prompt: PromptRenderOutput): boolean {
  return (
    textHasClauseCoordination(prompt.line1_prompt) &&
    textHasClauseCoordination(prompt.expected_line1_canonical) &&
    textHasClauseCoordination(prompt.expected_line2_canonical)
  );
}

export function promptMatchesRolledClauseForm(
  prompt: PromptRenderOutput,
  roll: Pick<RollResult, "clause_form">
): boolean {
  if (!isCoordinatedClauseRoll(roll)) return true;
  return promptHasClauseCoordination(prompt);
}

export function coordinatedSecondClause(roll: RollResult): string {
  const meta = getSubjectMeta(roll.subject);
  const key = `${meta.person}_${meta.number}`;
  if (getClauseCode(roll.clause_form) === "imperative") {
    return PARTIR_IMPERATIVE[key] ?? "pars";
  }
  const form = PARTIR_PRESENT[key] ?? "part";
  return `${meta.pronoun} ${form}`;
}

function appendCoordinatedClause(text: string, secondClause: string): string {
  if (textHasClauseCoordination(text)) return text;
  const isQuestion = /[?？]\s*$/.test(text);
  const isExclaim = /!\s*$/.test(text);
  const body = text.replace(/[.!?…]+["»"]?\s*$/u, "").trim();
  if (!body) return text;
  const punct = isQuestion ? " ?" : isExclaim ? " !" : ".";
  return `${body}, et ${secondClause}${punct}`.replace(/\s{2,}/g, " ");
}

/** Fallback / retry-cap: attach a second finite clause. Never relabels the roll. */
export function ensureCoordinatedClauses(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  if (!isCoordinatedClauseRoll(roll)) return prompt;
  if (promptHasClauseCoordination(prompt)) return prompt;
  const second = coordinatedSecondClause(roll);
  return {
    ...prompt,
    line1_prompt: appendCoordinatedClause(prompt.line1_prompt, second),
    expected_line1_canonical: appendCoordinatedClause(
      prompt.expected_line1_canonical,
      second
    ),
    expected_line2_canonical: appendCoordinatedClause(
      prompt.expected_line2_canonical,
      second
    ),
  };
}

export function judgeCoordinatedClauseShape(
  prompt: PromptRenderOutput,
  roll: Pick<RollResult, "clause_form">
): ClauseShapeGateVerdict | null {
  if (!isCoordinatedClauseRoll(roll)) return null;
  if (promptHasClauseCoordination(prompt)) return null;
  return {
    decision: "deny",
    reason:
      "Coordonnée requires two finite clauses joined by et/ou/mais/donc/or/ni/car/puis, not a single clause.",
  };
}
