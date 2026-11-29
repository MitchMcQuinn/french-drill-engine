import { getSubjectMeta } from "@/lib/engine/constraints";
import {
  coerceNegatedObjectArticle,
  learnerUsedArticleOfNegation,
  shouldApplyArticleOfNegation,
} from "@/lib/engine/naturalness";
import type { GradeOutput, RollResult } from "@/lib/types";

export interface SubjectAlias {
  namedTokens: string[];
  pronoun: string;
  namedSurface: string;
}

export interface LineMatch {
  equivalent: boolean;
  subjectPronounAccepted: boolean;
  orderMismatch: boolean;
  adverbParticipleOrderMismatch: boolean;
  negatedArticleAccepted: boolean;
}

export interface MechanicalAnalysis {
  alias: SubjectAlias;
  line1: LineMatch;
  line2: LineMatch;
  line1Correct: boolean;
  line2Correct: boolean;
}

const AUXILIARIES = new Set([
  "ai",
  "as",
  "a",
  "avons",
  "avez",
  "ont",
  "avais",
  "avait",
  "avions",
  "aviez",
  "avaient",
  "suis",
  "es",
  "est",
  "sommes",
  "êtes",
  "sont",
  "étais",
  "était",
  "étions",
  "étiez",
  "étaient",
  "avoir",
  "être",
]);

export function tokenizeFrench(text: string): string[] {
  return text
    .trim()
    .replace(/[’']/g, "'")
    .split(/\s+/)
    .map((t) => t.replace(/^[«»""]+|[«»""]+$/g, ""))
    .filter(Boolean);
}

export function normToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/^[«»""]+|[«»""]+$/g, "")
    .replace(/[.!?,;:]+$/g, "")
    .trim();
}

export function subjectAliasFromRoll(roll: RollResult): SubjectAlias {
  return subjectAliasFromLemma(
    roll.subject.lemma,
    getSubjectMeta(roll.subject).pronoun
  );
}

export function subjectAliasFromLemma(lemma: string, pronoun: string): SubjectAlias {
  const namedSurface = lemma.replace(/\s*\(impersonnel\)\s*/gi, "").trim();
  return {
    namedSurface,
    namedTokens: tokenizeFrench(namedSurface).map(normToken).filter(Boolean),
    pronoun: normToken(pronoun),
  };
}

export function findSubjectSpan(
  tokens: string[],
  i: number,
  alias: SubjectAlias
): { length: number; form: "named" | "pronoun" } | null {
  const n = alias.namedTokens.length;
  if (n > 0 && i + n <= tokens.length) {
    let namedHit = true;
    for (let k = 0; k < n; k++) {
      if (normToken(tokens[i + k] ?? "") !== alias.namedTokens[k]) {
        namedHit = false;
        break;
      }
    }
    if (namedHit) return { length: n, form: "named" };
  }
  if (normToken(tokens[i] ?? "") === alias.pronoun) {
    return { length: 1, form: "pronoun" };
  }
  return null;
}

function estCeQueWidth(tokens: string[], i: number): number {
  const a = normToken(tokens[i] ?? "");
  const b = normToken(tokens[i + 1] ?? "");
  const c = normToken(tokens[i + 2] ?? "");
  if (a === "est-ce" && b === "que") return 2;
  if (a === "est" && b === "ce" && c === "que") return 3;
  return 0;
}

export function collapseSubjectTokens(
  tokens: string[],
  alias: SubjectAlias
): { tokens: string[]; usedPronoun: boolean; usedNamed: boolean } {
  const out: string[] = [];
  let usedPronoun = false;
  let usedNamed = false;
  let collapsed = false;

  for (let i = 0; i < tokens.length; ) {
    if (!collapsed) {
      const qWidth = estCeQueWidth(tokens, i);
      if (qWidth > 0 && out.length === 0) {
        for (let k = 0; k < qWidth; k++) out.push(normToken(tokens[i + k]));
        i += qWidth;
        continue;
      }

      const span = findSubjectSpan(tokens, i, alias);
      if (span) {
        out.push(alias.pronoun);
        i += span.length;
        if (span.form === "named") usedNamed = true;
        else usedPronoun = true;
        collapsed = true;
        continue;
      }
    }
    out.push(normToken(tokens[i]));
    i += 1;
  }

  return { tokens: out, usedPronoun, usedNamed };
}

function tokensEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

function sameMultiset(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((t, i) => t === sb[i]);
}

export function isContiguousSubsequence(small: string[], large: string[]): boolean {
  if (small.length === 0 || small.length > large.length) return false;
  outer: for (let i = 0; i <= large.length - small.length; i++) {
    for (let k = 0; k < small.length; k++) {
      if (small[k] !== large[i + k]) continue outer;
    }
    return true;
  }
  return false;
}

function reversedAdjacentPair(user: string[], canonical: string[]): boolean {
  for (let i = 0; i < canonical.length - 1; i++) {
    const left = canonical[i];
    const right = canonical[i + 1];
    if (left === right) continue;
    const ui = user.indexOf(left);
    const uj = user.indexOf(right);
    if (ui >= 0 && uj >= 0 && uj < ui) return true;
  }
  return false;
}

function adverbParticipleOrderMismatch(user: string[], canonical: string[]): boolean {
  const auxC = canonical.findIndex((t) => AUXILIARIES.has(t));
  const auxU = user.findIndex((t) => AUXILIARIES.has(t));
  if (auxC < 0 || auxU < 0) return reversedAdjacentPair(user, canonical);

  const afterC = canonical.slice(auxC + 1);
  const afterU = user.slice(auxU + 1);
  if (afterC.length < 2 || afterU.length < 2) return reversedAdjacentPair(user, canonical);

  const maybeAdv = afterC[0];
  const maybePp = afterC[1];
  if (AUXILIARIES.has(maybeAdv) || maybeAdv === maybePp) {
    return reversedAdjacentPair(user, canonical);
  }

  const ppAt = afterU.indexOf(maybePp);
  const advAt = afterU.indexOf(maybeAdv);
  if (ppAt >= 0 && advAt >= 0 && ppAt < advAt && auxC + 1 < canonical.indexOf(maybePp)) {
    return true;
  }
  return reversedAdjacentPair(user, canonical);
}

function isValidLine1Partial(user: string[], canonical: string[]): boolean {
  if (user.length < 2) return false;
  if (!isContiguousSubsequence(user, canonical)) return false;
  const canonicalHasAux = canonical.some((t) => AUXILIARIES.has(t));
  if (canonicalHasAux) return user.some((t) => AUXILIARIES.has(t));
  return true;
}

export function analyzeLineMatch(
  userText: string,
  canonicalText: string,
  alias: SubjectAlias,
  opts?: {
    allowPartial?: boolean;
    complementNoun?: RollResult["complement_noun"];
    articleOfNegation?: boolean;
  }
): LineMatch {
  const applyNegationArticle = Boolean(opts?.articleOfNegation && opts.complementNoun);
  const noun = opts?.complementNoun ?? null;
  const compareUser = applyNegationArticle
    ? coerceNegatedObjectArticle(userText, noun, "user")
    : userText;
  const compareCanonical = applyNegationArticle
    ? coerceNegatedObjectArticle(canonicalText, noun, "canonical")
    : canonicalText;
  const negatedArticleAccepted =
    applyNegationArticle && learnerUsedArticleOfNegation(userText, noun);

  const userTokens = tokenizeFrench(compareUser);
  const canonicalTokens = tokenizeFrench(compareCanonical);
  const userCollapsed = collapseSubjectTokens(userTokens, alias);
  const canonicalCollapsed = collapseSubjectTokens(canonicalTokens, alias);
  const u = userCollapsed.tokens.filter(Boolean);
  const c = canonicalCollapsed.tokens.filter(Boolean);

  const subjectPronounAccepted =
    userCollapsed.usedPronoun && canonicalCollapsed.usedNamed && u.length > 0;

  if (u.length === 0) {
    return {
      equivalent: false,
      subjectPronounAccepted: false,
      orderMismatch: false,
      adverbParticipleOrderMismatch: false,
      negatedArticleAccepted: false,
    };
  }

  const equivalentExact = tokensEqual(u, c);
  const bagEqual = sameMultiset(u, c);
  const advPp = adverbParticipleOrderMismatch(u, c);
  const orderMismatch = (!equivalentExact && bagEqual) || advPp;
  const partialOk = Boolean(opts?.allowPartial) && isValidLine1Partial(u, c);
  const equivalent = equivalentExact || (partialOk && !orderMismatch);

  return {
    equivalent,
    subjectPronounAccepted,
    orderMismatch,
    adverbParticipleOrderMismatch: advPp,
    negatedArticleAccepted,
  };
}

export function analyzeDrillSubmission(params: {
  roll: RollResult;
  canonicalLine1: string;
  canonicalLine2: string;
  userLine1: string;
  userLine2: string;
}): MechanicalAnalysis {
  const alias = subjectAliasFromRoll(params.roll);
  const articleOpts = {
    complementNoun: params.roll.complement_noun,
    articleOfNegation: shouldApplyArticleOfNegation(params.roll),
  };
  const line1 = analyzeLineMatch(params.userLine1, params.canonicalLine1, alias, {
    allowPartial: true,
    ...articleOpts,
  });
  const line2 = analyzeLineMatch(params.userLine2, params.canonicalLine2, alias, {
    allowPartial: false,
    ...articleOpts,
  });

  return {
    alias,
    line1,
    line2,
    line1Correct: line1.equivalent && !line1.orderMismatch,
    line2Correct: line2.equivalent && !line2.orderMismatch,
  };
}

export function buildMechanicalFeedback(analysis: MechanicalAnalysis): string {
  const { alias, line1, line2, line1Correct, line2Correct } = analysis;
  const pronounNote = line1.subjectPronounAccepted || line2.subjectPronounAccepted
    ? `« ${capitalize(alias.pronoun)} » is a valid subject pronoun for « ${alias.namedSurface} ».`
    : null;
  const orderNote =
    "In compound tenses, a short adverb such as « immédiatement » belongs between the auxiliary and the past participle (ont immédiatement monté), not after the participle.";

  if (line1Correct && line2Correct) {
    return pronounNote
      ? `Exact match. ${pronounNote} Auxiliary choice, clitic ordering, and agreement are all on target.`
      : "Exact match! Auxiliary choice, clitic ordering, and agreement are all on target.";
  }

  const parts: string[] = [];
  if (pronounNote) parts.push(pronounNote);

  const orderLines: string[] = [];
  if (!line1Correct && (line1.orderMismatch || line1.adverbParticipleOrderMismatch)) {
    orderLines.push("Line 1");
  } else if (!line1Correct) {
    parts.push("Line 1 still needs the expected conjugation, auxiliary, or complement.");
  }

  if (!line2Correct && (line2.orderMismatch || line2.adverbParticipleOrderMismatch)) {
    orderLines.push("Line 2");
  } else if (!line2Correct) {
    parts.push("Line 2 still needs the expected clitic transformation and agreement.");
  }

  if (orderLines.length === 2) {
    parts.push(`Word order is not quite right on both lines. ${orderNote}`);
  } else if (orderLines.length === 1) {
    parts.push(`${orderLines[0]} word order is not quite right. ${orderNote}`);
  }

  return parts.join(" ");
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Hard constraints the LLM is not allowed to override:
 * - a valid subject pronoun replacing the named NP cannot by itself fail a line
 * - adverb/participle (or other same-token) reorder cannot pass a line
 */
export function applyMechanicalGuards(
  grade: GradeOutput,
  analysis: MechanicalAnalysis,
  candidateNodeIds: string[],
  roll: RollResult
): GradeOutput {
  let line1Correct = grade.line1_correct;
  let line2Correct = grade.line2_correct;

  if (analysis.line1Correct) line1Correct = true;
  if (analysis.line2Correct) line2Correct = true;
  if (analysis.line1.orderMismatch || analysis.line1.adverbParticipleOrderMismatch) {
    line1Correct = false;
  }
  if (analysis.line2.orderMismatch || analysis.line2.adverbParticipleOrderMismatch) {
    line2Correct = false;
  }

  const isCorrect = line1Correct && line2Correct;
  const errorNodes = new Set(grade.error_nodes.filter((id) => candidateNodeIds.includes(id)));

  const orderFailed =
    (!line1Correct && (analysis.line1.orderMismatch || analysis.line1.adverbParticipleOrderMismatch)) ||
    (!line2Correct && (analysis.line2.orderMismatch || analysis.line2.adverbParticipleOrderMismatch));

  if (isCorrect) {
    errorNodes.clear();
  } else if (orderFailed) {
    const adverbId = roll.modifier_adverb?.node_id;
    if (adverbId && candidateNodeIds.includes(adverbId)) {
      errorNodes.add(adverbId);
    } else if (candidateNodeIds.includes(roll.clause_form.node_id)) {
      errorNodes.add(roll.clause_form.node_id);
    }
  }

  const nounId = roll.complement_noun?.node_id;
  if (
    nounId &&
    (analysis.line1.negatedArticleAccepted || analysis.line2.negatedArticleAccepted)
  ) {
    errorNodes.delete(nounId);
  }

  if (!isCorrect && errorNodes.size === 0) {
    errorNodes.add(roll.active_mechanics[0] ?? roll.verb.node_id);
  }

  const errorList = Array.from(errorNodes).filter((id) => candidateNodeIds.includes(id));
  const masteredList = candidateNodeIds.filter((id) => !errorNodes.has(id));

  const modelMissedOrder =
    (grade.line1_correct && !line1Correct) || (grade.line2_correct && !line2Correct);
  const modelMissedPronoun =
    (analysis.line1.subjectPronounAccepted && !grade.line2_correct && line2Correct) ||
    (analysis.line1.subjectPronounAccepted && !grade.line1_correct && line1Correct) ||
    (analysis.line2.subjectPronounAccepted && !grade.line2_correct && line2Correct);
  const modelMissedNegatedArticle =
    (analysis.line1Correct && !grade.line1_correct) ||
    (analysis.line2Correct && !grade.line2_correct) ||
    ((analysis.line1.negatedArticleAccepted || analysis.line2.negatedArticleAccepted) &&
      /\bde\b.{0,24}\bdes\b|\binstead of ['']des['']/i.test(grade.feedback_summary));

  let feedback = grade.feedback_summary;
  if (modelMissedOrder || modelMissedPronoun || modelMissedNegatedArticle || !feedback.trim()) {
    feedback = buildMechanicalFeedback({
      ...analysis,
      line1Correct,
      line2Correct,
    });
  }

  return {
    ...grade,
    is_correct: isCorrect,
    line1_correct: line1Correct,
    line2_correct: line2Correct,
    error_nodes: errorList,
    mastered_nodes: masteredList,
    feedback_summary: feedback,
  };
}
