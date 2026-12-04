import {
  frameRequiresLine2,
  getFrameCode,
  getNounMeta,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
  isCompoundTense,
  isFuturProche,
} from "@/lib/engine/constraints";
import {
  coerceNegatedObjectArticle,
  learnerUsedArticleOfNegation,
  shouldApplyArticleOfNegation,
} from "@/lib/engine/naturalness";
import { unescapeGraderApostrophes } from "@/lib/grader-text";
import {
  INDEFINITE_COD_CUE,
  indefiniteCodNumeral,
  isTransitiveIndefiniteCod,
} from "@/lib/llm/indefinite-cod-cue";
import { line1ClozeBlankPattern } from "@/lib/llm/cloze-verb-blanks";
import { stripImperativePersonCues } from "@/lib/llm/visible-imperative-person";
import { stripSubjectGenderTags } from "@/lib/llm/visible-subject-gender";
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
  /** Countable indefinite leftover un/une after en (Tu en as descendu une). */
  indefiniteNumeralAccepted: boolean;
  /** Canonical spellings whose diacritics the learner omitted (lexical; not a fail). */
  missingAccents: string[];
  /** é vs e on the rolled past participle — conjugation, still a fail. */
  participleAccentMismatch: boolean;
}

export interface AuxiliaryElisionAnalysis {
  requiredFamily: "avoir" | "être";
  /** Learner wrote ne + the required vowel-starting auxiliary (ne a, ne est). */
  missingRequiredElision: boolean;
  /** Surfaces such as n'a / n'est that belong to the required auxiliary. */
  requiredElidedForms: string[];
  /** Learner used the other auxiliary family (ont on an être drill). */
  usedWrongAuxiliaryFamily: boolean;
}

export interface MechanicalAnalysis {
  alias: SubjectAlias;
  line1: LineMatch;
  line2: LineMatch;
  line1Correct: boolean;
  line2Correct: boolean;
  elision: AuxiliaryElisionAnalysis;
}

const AVOIR_AUX = [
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
  "avoir",
] as const;

const ETRE_AUX = [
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
  "être",
] as const;

const AUXILIARIES = new Set<string>([...AVOIR_AUX, ...ETRE_AUX]);
const AVOIR_AUX_SET = new Set<string>(AVOIR_AUX);
const ETRE_AUX_SET = new Set<string>(ETRE_AUX);

export function tokenizeFrench(text: string): string[] {
  return stripImperativePersonCues(stripSubjectGenderTags(text))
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

/** Strip diacritics so immediatement matches immédiatement for A2 grading. */
export function foldAccents(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae");
}

const AUXILIARIES_FOLDED = new Set(Array.from(AUXILIARIES, foldAccents));

export function sameFrenchToken(a: string, b: string): boolean {
  return foldAccents(normToken(a)) === foldAccents(normToken(b));
}

export function participleAgreementForms(pastParticiple: string): string[] {
  const n = normToken(pastParticiple);
  if (/é$/.test(n)) {
    const stem = n.slice(0, -1);
    return [`${stem}é`, `${stem}ée`, `${stem}és`, `${stem}ées`];
  }
  return [n, `${n}e`, `${n}s`, `${n}es`];
}

export function isRolledParticipleForm(token: string, pastParticiple?: string): boolean {
  if (!pastParticiple) return false;
  const key = foldAccents(normToken(token));
  return participleAgreementForms(pastParticiple).some((form) => foldAccents(form) === key);
}

export function isParticipleAccentMismatch(
  user: string,
  canonical: string,
  pastParticiple?: string
): boolean {
  if (!pastParticiple) return false;
  if (!sameFrenchToken(user, canonical)) return false;
  if (normToken(user) === normToken(canonical)) return false;
  return isRolledParticipleForm(canonical, pastParticiple) || isRolledParticipleForm(user, pastParticiple);
}

export function collectLexicalAccentMisses(
  user: string[],
  canonical: string[],
  pastParticiple?: string
): { missingAccents: string[]; participleAccentMismatch: boolean } {
  const missingAccents: string[] = [];
  let participleAccentMismatch = false;
  const used = new Set<number>();

  for (const rawUser of user) {
    const u = normToken(rawUser);
    const j = canonical.findIndex(
      (rawCanon, idx) => !used.has(idx) && sameFrenchToken(rawCanon, u)
    );
    if (j < 0) continue;
    used.add(j);
    const c = normToken(canonical[j] ?? "");
    if (u === c) continue;
    if (isParticipleAccentMismatch(u, c, pastParticiple)) {
      participleAccentMismatch = true;
    } else {
      missingAccents.push(c);
    }
  }

  return { missingAccents: Array.from(new Set(missingAccents)), participleAccentMismatch };
}

export function formatMissingAccentNote(words: string[]): string | null {
  const uniq = Array.from(new Set(words.map((w) => normToken(w)).filter(Boolean)));
  if (uniq.length === 0) return null;
  if (uniq.length === 1) return `Note: missing accent on « ${uniq[0]} ».`;
  if (uniq.length === 2) return `Note: missing accents on « ${uniq[0]} » and « ${uniq[1]} ».`;
  const head = uniq.slice(0, -1).map((w) => `« ${w} »`).join(", ");
  return `Note: missing accents on ${head}, and « ${uniq[uniq.length - 1]} ».`;
}

function emptyLineMatch(): LineMatch {
  return {
    equivalent: false,
    subjectPronounAccepted: false,
    orderMismatch: false,
    adverbParticipleOrderMismatch: false,
    negatedArticleAccepted: false,
    indefiniteNumeralAccepted: false,
    missingAccents: [],
    participleAccentMismatch: false,
  };
}

function indexFolded(arr: string[], token: string, skipIndex = -1): number {
  let folded = -1;
  for (let i = 0; i < arr.length; i++) {
    if (i === skipIndex) continue;
    const current = arr[i] ?? "";
    if (normToken(current) === normToken(token)) return i;
    if (folded < 0 && sameFrenchToken(current, token)) folded = i;
  }
  return folded;
}

export function isAuxiliaryToken(token: string): boolean {
  const n = normToken(token);
  // à (preposition) folds to a (avoir 3sg). Never treat the preposition as an auxiliary.
  if (n === "à") return false;
  return AUXILIARIES.has(n) || AUXILIARIES_FOLDED.has(foldAccents(n));
}

export function requiredAuxiliaryFamily(
  locked: string | null | undefined
): "avoir" | "être" {
  return foldAccents(locked ?? "") === "avoir" ? "avoir" : "être";
}

function auxiliaryFamilyOfForm(form: string): "avoir" | "être" | null {
  const n = normToken(form);
  const folded = foldAccents(n);
  for (const candidate of AVOIR_AUX) {
    if (candidate === n || foldAccents(candidate) === folded) return "avoir";
  }
  for (const candidate of ETRE_AUX) {
    if (candidate === n || foldAccents(candidate) === folded) return "être";
  }
  if (AVOIR_AUX_SET.has(n) || AVOIR_AUX_SET.has(folded)) return "avoir";
  if (ETRE_AUX_SET.has(n) || ETRE_AUX_SET.has(folded)) return "être";
  return null;
}

function canonicalAuxForm(form: string): string {
  const n = normToken(form);
  const folded = foldAccents(n);
  for (const candidate of [...AVOIR_AUX, ...ETRE_AUX]) {
    if (candidate === n || foldAccents(candidate) === folded) return candidate;
  }
  return n;
}

function needsNeElision(form: string): boolean {
  return /^[aeiouyh]/i.test(foldAccents(canonicalAuxForm(form)));
}

function splitAuxToken(token: string): { form: string; elidedNe: boolean } | null {
  const n = normToken(token);
  if (n === "à") return null;
  const elided = n.match(/^n'(.+)$/i);
  if (elided && isAuxiliaryToken(elided[1] ?? "")) {
    return { form: canonicalAuxForm(elided[1] ?? ""), elidedNe: true };
  }
  if (isAuxiliaryToken(n)) return { form: canonicalAuxForm(n), elidedNe: false };
  return null;
}

interface AuxiliaryUse {
  form: string;
  family: "avoir" | "être";
  neElision: "elided" | "unelided" | "none";
}

function collectAuxiliaryUses(text: string): AuxiliaryUse[] {
  const tokens = tokenizeFrench(text);
  const hits: AuxiliaryUse[] = [];
  for (let i = 0; i < tokens.length; ) {
    const qWidth = estCeQueWidth(tokens, i);
    if (qWidth > 0) {
      i += qWidth;
      continue;
    }
    const current = normToken(tokens[i] ?? "");
    if (current === "ne") {
      const next = splitAuxToken(tokens[i + 1] ?? "");
      if (next && !next.elidedNe) {
        const family = auxiliaryFamilyOfForm(next.form);
        if (family) {
          hits.push({
            form: next.form,
            family,
            neElision: "unelided",
          });
          i += 2;
          continue;
        }
      }
    }
    const aux = splitAuxToken(tokens[i] ?? "");
    if (aux) {
      const family = auxiliaryFamilyOfForm(aux.form);
      if (family) {
        hits.push({
          form: aux.form,
          family,
          neElision: aux.elidedNe ? "elided" : "none",
        });
      }
    }
    i += 1;
  }
  return hits;
}

export function analyzeAuxiliaryElision(params: {
  lockedAuxiliary: string;
  userLine1: string;
  userLine2: string;
}): AuxiliaryElisionAnalysis {
  const requiredFamily = requiredAuxiliaryFamily(params.lockedAuxiliary);
  const hits = [
    ...collectAuxiliaryUses(params.userLine1),
    ...collectAuxiliaryUses(params.userLine2),
  ];
  const usedWrongAuxiliaryFamily = hits.some((h) => h.family !== requiredFamily);
  const missing = hits.filter(
    (h) =>
      h.family === requiredFamily && h.neElision === "unelided" && needsNeElision(h.form)
  );
  const requiredElidedForms = Array.from(
    new Set(missing.map((h) => `n'${h.form}`))
  );
  return {
    requiredFamily,
    missingRequiredElision: requiredElidedForms.length > 0,
    requiredElidedForms,
    usedWrongAuxiliaryFamily,
  };
}

function oppositeFamily(family: "avoir" | "être"): "avoir" | "être" {
  return family === "avoir" ? "être" : "avoir";
}

function familyAuxForms(family: "avoir" | "être"): readonly string[] {
  return family === "avoir" ? AVOIR_AUX : ETRE_AUX;
}

function elisionSurfacesForFamily(family: "avoir" | "être"): string[] {
  const surfaces: string[] = [];
  for (const form of familyAuxForms(family)) {
    if (!needsNeElision(form)) continue;
    surfaces.push(`n'${form}`);
    surfaces.push(`ne ${form}`);
  }
  return surfaces;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeFeedbackText(text: string): string {
  return unescapeGraderApostrophes(text).replace(/[’‘‛`]/g, "'");
}

function containsElisionSurface(text: string, surface: string): boolean {
  const haystack = foldAccents(normalizeFeedbackText(text)).toLowerCase();
  const needle = foldAccents(surface).toLowerCase();
  const pattern = new RegExp(
    `(^|[^a-z0-9àâäéèêëïîôùûüç])${escapeRegExp(needle)}(?![a-z0-9àâäéèêëïîôùûüç])`,
    "i"
  );
  return pattern.test(haystack);
}

export function feedbackMentionsWrongAuxiliaryElision(
  feedback: string,
  lockedAuxiliary: string
): boolean {
  const forbidden = elisionSurfacesForFamily(
    oppositeFamily(requiredAuxiliaryFamily(lockedAuxiliary))
  );
  return forbidden.some((surface) => containsElisionSurface(feedback, surface));
}

function tidyFeedback(text: string): string {
  return text
    .replace(/\(\s*\)/g, "")
    .replace(/\s+,/g, ",")
    .replace(/,\s*,/g, ",")
    .replace(/,\s*\./g, ".")
    .replace(/\s+\./g, ".")
    .replace(/\.\s*\./g, ".")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+(?:and|et)\s+\./gi, ".")
    .replace(/^\s*,\s*/, "")
    .trim();
}

/**
 * Gemini sometimes narrates internal blank-fill policy in the learner-facing
 * note. Keep the grammar clauses; drop app/UI mechanics.
 */
const APP_MECHANICS_CLAUSE =
  /omitting the subject(?: pronoun)?(?: when filling in (?:a|the) blank)? is (?:completely )?(?:fine|allowed|ok|okay|acceptable)|(?:when |by )?filling in (?:a|the) blanks?|you (?:may|can|are allowed to) (?:omit|leave out) the subject(?: pronoun)?|(?:a |the )?(?:partial|blank)(?:[- ]fill)?(?: answer)? is (?:completely )?(?:fine|allowed|ok|okay|acceptable)|nothing (?:is )?(?:marked )?red|(?:the |this )?(?:app|UI|interface) (?:allows|lets you|accepts)|\bcloze\b|(?:do not|don't) need (?:to )?(?:write|include) (?:the )?(?:full )?sentence|(?:writing|providing|entering) only (?:the )?(?:conjugated )?(?:verb|blank|form)(?: phrase)? is (?:completely )?(?:fine|enough|allowed|acceptable)|(?:it is|it's) (?:completely )?(?:fine|ok|okay|allowed) to omit the subject/gi;

/**
 * Gemini also blames blank-fill omissions as if they were grammar failures
 * ("…and omitted the subject"). Strip that failure framing; never narrate
 * that omitting the subject is fine either — keep grammar only.
 */
const BLANK_FILL_OMISSION_BLAME =
  /(?:\s*[,;]?\s*(?:and|but|et|mais)\s+)?(?:you\s+)?(?:also\s+)?(?:omitted|forgot|left out|missed)\s+(?:the\s+)?(?:subject(?:\s+pronoun)?|full\s+subject(?:\s+and\s+verb\s+phrase)?|rest\s+of\s+the\s+sentence|full\s+(?:subject\s+and\s+)?(?:verb\s+)?phrase|full\s+sentence|locative(?:\s+complement)?|(?:object\s+)?complement)(?:\s+pronoun)?(?:\s+['«][^'»]+['»])?|(?:the\s+(?:sentence|answer|conjugated answer)\s+is\s+missing|missing)\s+the\s+subject(?:\s+pronoun)?(?:\s+['«][^'»]+['»])?(?:\s+at\s+the\s+beginning)?|(?:please\s+)?(?:make\s+sure\s+to\s+)?include\s+the\s+full\s+subject(?:\s+and\s+verb\s+phrase)?(?:\s+for\s+the\s+sentence)?|(?:please\s+)?include\s+the\s+full\s+complement(?:\s+['«][^'»]+['»])?/gi;

function recapitalizeFeedbackSentences(text: string): string {
  return text.replace(/(^|[.!?]\s+)([a-zàâäéèêëïîôùûüç])/g, (_m, lead: string, ch: string) => {
    return `${lead}${ch.toUpperCase()}`;
  });
}

function isPraiseOnlyFeedback(text: string): boolean {
  return /^(?:good job|great job|well done|exact match|parfait|bravo|nice work)[!.,\s]*$/i.test(
    text.trim()
  );
}

export function feedbackMentionsAppMechanics(summary: string): boolean {
  APP_MECHANICS_CLAUSE.lastIndex = 0;
  return APP_MECHANICS_CLAUSE.test(summary);
}

export function feedbackMentionsBlankFillOmissionBlame(summary: string): boolean {
  BLANK_FILL_OMISSION_BLAME.lastIndex = 0;
  return BLANK_FILL_OMISSION_BLAME.test(summary);
}

export function stripBlankFillOmissionBlame(summary: string): string {
  let out = summary.replace(BLANK_FILL_OMISSION_BLAME, "");
  out = tidyFeedback(out);
  out = out
    .replace(/\s*[,;]\s*(?:and|but|et|mais)\s*[.!?]/gi, ".")
    .replace(/\b(?:and|but|et|mais)\s*[.!?]/gi, ".")
    .replace(/([.!?])\s*,\s*(?:and|but|et|mais)\s+/gi, "$1 ")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+and\s+and\s+/gi, " and ");
  return recapitalizeFeedbackSentences(tidyFeedback(out));
}

export function stripAppMechanicsFromFeedback(summary: string): string {
  let out = summary.replace(APP_MECHANICS_CLAUSE, "");
  out = stripBlankFillOmissionBlame(out);
  out = tidyFeedback(out);
  out = out
    .replace(/\bfor (?:the conjugated answer|line 1)\s*,\s*(?:and\s+)?/gi, "")
    .replace(/\bfor (?:the transformation|line 2)\s*,\s*(?:and\s+)?/gi, "")
    .replace(/\bfor (?:the conjugated answer|line 1)\s*[.,]?\s*$/gi, "")
    .replace(/\bfor (?:the transformation|line 2)\s*[.,]?\s*$/gi, "")
    .replace(/([.!?])\s*,\s*(?:and|et)\s+/gi, "$1 ")
    .replace(/([.!?])\s*,\s*/g, "$1 ")
    .replace(/^(?:and|et)\s+/i, "")
    .replace(/([.!?]\s+)(?:and|et)\s+/gi, "$1")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+and\s+and\s+/gi, " and ");
  out = recapitalizeFeedbackSentences(tidyFeedback(out));
  return tidyFeedback(out);
}

/**
 * Drop n'ont / ne ont (etc.) when the required auxiliary is the other family.
 * Canonical être (ne sont) must not tell the learner to write n'ont.
 */
export function stripWrongAuxiliaryElisionAdvice(
  feedback: string,
  lockedAuxiliary: string
): string {
  const required = requiredAuxiliaryFamily(lockedAuxiliary);
  const forbidden = elisionSurfacesForFamily(oppositeFamily(required));
  let out = normalizeFeedbackText(feedback);
  if (!forbidden.some((surface) => containsElisionSurface(out, surface))) {
    return tidyFeedback(out);
  }

  const hasForbidden = (chunk: string) =>
    forbidden.some((surface) => containsElisionSurface(chunk, surface));

  out = out.replace(/\([^()]{0,120}\)/g, (paren) => (hasForbidden(paren) ? "" : paren));

  out = out.replace(
    /(?:(?:\s*,)?\s*(?:and|et|along with|ainsi que)\s+)?(?:the\s+|l['']|la\s+)?(?:proper|required|needed|correct)?\s*(?:elision|élision)s?\s*\([^)]*\)/gi,
    (match) => (hasForbidden(match) ? "" : match)
  );

  out = out.replace(
    /missing elision in [''][^'']+['']\s*(?:\([^)]*\))?/gi,
    (match) => (hasForbidden(match) ? "" : match)
  );

  out = out.replace(
    /(?:elision|élision)\s+(?:manquante|requise)?\s*\([^)]*\)/gi,
    (match) => (hasForbidden(match) ? "" : match)
  );

  out = out.replace(
    /(?:\s*,)?\s*(?:and|et|along with|ainsi que)\s+(?:the\s+|l['']|la\s+)?(?:proper|required|needed|correct)?\s*(?:elision|élision)s?\b(?!\s*\()/gi,
    ""
  );

  for (const surface of forbidden) {
    const escaped = escapeRegExp(surface);
    out = out.replace(
      new RegExp(`${escaped}\\s*(?:au lieu de|instead of|not)\\s*ne\\s+[\\w'àâäéèêëïîôùûüç]+`, "gi"),
      ""
    );
    out = out.replace(
      new RegExp(`\\bne\\s+[\\w'àâäéèêëïîôùûüç]+\\s*(?:au lieu de|instead of)\\s*${escaped}`, "gi"),
      ""
    );
  }

  return tidyFeedback(out);
}

/**
 * Core être/avoir drills grade one sentence. Gemini still says "both lines".
 */
export function rewriteLine1OnlyFeedback(summary: string, roll: RollResult): string {
  if (frameRequiresLine2(getFrameCode(roll.syntactic_frame))) return summary;
  let out = summary
    .replace(/\bboth (?:of )?(?:your |the )?(?:two )?lines\b/gi, "the sentence")
    .replace(/\bthe two lines\b/gi, "the sentence")
    .replace(/\b(?:both )?Line 1 and Line 2\b/gi, "the sentence")
    .replace(/\blines 1 and 2\b/gi, "the sentence")
    .replace(/\beach line\b/gi, "the sentence")
    .replace(/\bthe sentence are\b/gi, "the sentence is");
  out = out.replace(/(^|[.!?]\s+)the sentence\b/g, (_m, lead: string) => `${lead}The sentence`);
  return tidyFeedback(out);
}

/** Learner-facing copy never says Line 1 / Line 2. */
export function rewriteLineNumberLabels(summary: string): string {
  let out = summary
    .replace(/\b(?:both )?Line 1 and Line 2\b/gi, "both answers")
    .replace(/\blines 1 and 2\b/gi, "both answers")
    .replace(/\bLine 1\b/gi, "the conjugated answer")
    .replace(/\bLine 2\b/gi, "the transformation");
  out = out.replace(
    /(^|[.!?]\s+)the conjugated answer\b/g,
    (_m, lead: string) => `${lead}The conjugated answer`
  );
  out = out.replace(
    /(^|[.!?]\s+)the transformation\b/g,
    (_m, lead: string) => `${lead}The transformation`
  );
  return tidyFeedback(out);
}

export function formatGradeFeedback(
  summary: string,
  lockedAuxiliary?: string | null,
  roll?: RollResult | null
): string {
  const plain = unescapeGraderApostrophes(summary);
  const afterElision = lockedAuxiliary
    ? stripWrongAuxiliaryElisionAdvice(plain, lockedAuxiliary)
    : plain;
  const labeled = roll
    ? rewriteLine1OnlyFeedback(rewriteIndefiniteCodFeedback(afterElision, roll), roll)
    : afterElision;
  return stripAppMechanicsFromFeedback(rewriteLineNumberLabels(labeled));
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
      if (!sameFrenchToken(tokens[i + k] ?? "", alias.namedTokens[k] ?? "")) {
        namedHit = false;
        break;
      }
    }
    if (namedHit) return { length: n, form: "named" };
  }
  if (sameFrenchToken(tokens[i] ?? "", alias.pronoun)) {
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
  return a.length === b.length && a.every((t, i) => sameFrenchToken(t, b[i] ?? ""));
}

function sameMultiset(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].map(foldAccents).sort();
  const sb = [...b].map(foldAccents).sort();
  return sa.every((t, i) => t === sb[i]);
}

/**
 * Expand n'a / n'est → ne + a / ne + est for structural blank matching only.
 * Display diffs and elision analysis still use the raw tokens.
 */
export function expandNeElisions(tokens: string[]): string[] {
  const out: string[] = [];
  for (const token of tokens) {
    const n = normToken(token);
    const m = n.match(/^n'(.+)$/i);
    if (m?.[1] && isAuxiliaryToken(m[1])) {
      out.push("ne");
      out.push(m[1]);
    } else {
      out.push(token);
    }
  }
  return out;
}

function expandNeElisionsWithRawMap(tokens: string[]): {
  expanded: string[];
  rawIndex: number[];
} {
  const expanded: string[] = [];
  const rawIndex: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = normToken(tokens[i] ?? "");
    const m = n.match(/^n'(.+)$/i);
    if (m?.[1] && isAuxiliaryToken(m[1])) {
      expanded.push("ne");
      rawIndex.push(i);
      expanded.push(m[1]);
      rawIndex.push(i);
    } else {
      expanded.push(tokens[i] ?? "");
      rawIndex.push(i);
    }
  }
  return { expanded, rawIndex };
}

/** a ↔ n'a soft match for blank fills; exact match otherwise. */
export function structuralTokenMatch(user: string, canon: string): boolean {
  return sameFrenchToken(user, canon) || tokenMatchesVerbHead(user, canon);
}

export function isContiguousSubsequence(small: string[], large: string[]): boolean {
  if (small.length === 0 || small.length > large.length) return false;
  outer: for (let i = 0; i <= large.length - small.length; i++) {
    for (let k = 0; k < small.length; k++) {
      if (!structuralTokenMatch(small[k] ?? "", large[i + k] ?? "")) continue outer;
    }
    return true;
  }
  return false;
}

/** In-order match that may skip closed-class words between two cloze blanks (vais … être). */
function isInOrderSubsequence(small: string[], large: string[]): boolean {
  if (small.length === 0) return false;
  let j = 0;
  for (const token of small) {
    while (j < large.length && !structuralTokenMatch(token, large[j] ?? "")) j += 1;
    if (j >= large.length) return false;
    j += 1;
  }
  return true;
}

/**
 * Raw canonical slice that the learner's blank fill covers (subject / trailing
 * complement outside the blank are excluded). Null when this is not a blank fill.
 */
export function blankFillCompareCanonical(
  userTokens: string[],
  canonicalTokens: string[],
  alias?: SubjectAlias | null
): string[] | null {
  if (userTokens.length === 0 || canonicalTokens.length === 0) return null;
  if (userTokens.length >= canonicalTokens.length) return null;
  if (alias && findSubjectSpan(userTokens, 0, alias)) return null;

  const expandedUser = expandNeElisions(userTokens);
  const { expanded: expandedCanon, rawIndex } = expandNeElisionsWithRawMap(canonicalTokens);
  if (expandedUser.length === 0 || expandedUser.length > expandedCanon.length) return null;

  let j = 0;
  let firstRaw = -1;
  let lastRaw = -1;
  for (const token of expandedUser) {
    while (j < expandedCanon.length && !structuralTokenMatch(token, expandedCanon[j] ?? "")) {
      j += 1;
    }
    if (j >= expandedCanon.length) return null;
    const raw = rawIndex[j] ?? j;
    if (firstRaw < 0) firstRaw = raw;
    lastRaw = raw;
    j += 1;
  }
  if (firstRaw < 0 || lastRaw < 0) return null;
  if (firstRaw === 0 && lastRaw === canonicalTokens.length - 1) return null;
  return canonicalTokens.slice(firstRaw, lastRaw + 1);
}

/**
 * Review-chip token equality for blank-span diffs: a matches n'a unless the
 * learner wrote unelided ne + aux (keep that as removed/added for elision).
 */
export function blankFillDiffTokensMatch(
  userToken: string,
  canonicalToken: string,
  userTokens: string[],
  userIndex: number
): boolean {
  if (sameFrenchToken(userToken, canonicalToken)) return true;
  if (!tokenMatchesVerbHead(userToken, canonicalToken)) return false;
  const prev = userTokens[userIndex - 1] ?? "";
  if (sameFrenchToken(prev, "ne")) {
    const aux = splitAuxToken(userToken);
    if (aux && !aux.elidedNe && needsNeElision(aux.form)) return false;
  }
  return true;
}

function reversedAdjacentPair(user: string[], canonical: string[]): boolean {
  for (let i = 0; i < canonical.length - 1; i++) {
    const left = canonical[i] ?? "";
    const right = canonical[i + 1] ?? "";
    if (sameFrenchToken(left, right)) continue;
    const ui = indexFolded(user, left);
    const uj = indexFolded(user, right, ui);
    if (ui >= 0 && uj >= 0 && uj < ui) return true;
  }
  return false;
}

function adverbParticipleOrderMismatch(user: string[], canonical: string[]): boolean {
  const auxC = canonical.findIndex((t) => isAuxiliaryToken(t));
  const auxU = user.findIndex((t) => isAuxiliaryToken(t));
  if (auxC < 0 || auxU < 0) return reversedAdjacentPair(user, canonical);

  const afterC = canonical.slice(auxC + 1);
  const afterU = user.slice(auxU + 1);
  if (afterC.length < 2 || afterU.length < 2) return reversedAdjacentPair(user, canonical);

  const maybeAdv = afterC[0] ?? "";
  const maybePp = afterC[1] ?? "";
  if (isAuxiliaryToken(maybeAdv) || sameFrenchToken(maybeAdv, maybePp)) {
    return reversedAdjacentPair(user, canonical);
  }

  const ppAt = indexFolded(afterU, maybePp);
  const advAt = indexFolded(afterU, maybeAdv);
  if (ppAt >= 0 && advAt >= 0 && ppAt < advAt && auxC + 1 < indexFolded(canonical, maybePp)) {
    return true;
  }
  return reversedAdjacentPair(user, canonical);
}

const CLOSED_CLASS_TOKENS = new Set([
  "le",
  "la",
  "les",
  "un",
  "une",
  "des",
  "du",
  "de",
  "d'",
  "l'",
  "au",
  "aux",
  "à",
  "en",
  "y",
  "ne",
  "n'",
  "pas",
  "plus",
  "jamais",
  "et",
  "ou",
  "que",
  "qui",
  "dont",
  "où",
  "dans",
  "sur",
  "sous",
  "avec",
  "pour",
  "par",
  "chez",
  "vers",
  "entre",
  "je",
  "tu",
  "il",
  "elle",
  "on",
  "nous",
  "vous",
  "ils",
  "elles",
  "ce",
  "cet",
  "cette",
  "ces",
  "mon",
  "ma",
  "mes",
  "ton",
  "ta",
  "tes",
  "son",
  "sa",
  "ses",
  "notre",
  "nos",
  "votre",
  "vos",
  "leur",
  "leurs",
]);

const ALLER_PRESENT_TOKENS = new Set(["vais", "vas", "va", "allons", "allez", "vont"]);

function isClosedClassToken(token: string): boolean {
  const n = normToken(token);
  if (CLOSED_CLASS_TOKENS.has(n) || CLOSED_CLASS_TOKENS.has(foldAccents(n))) return true;
  if (/^(?:l'|d'|n'|j'|m'|t'|s'|c')/i.test(n)) {
    const rest = n.slice(2);
    if (CLOSED_CLASS_TOKENS.has(rest) || CLOSED_CLASS_TOKENS.has(foldAccents(rest))) return true;
  }
  return false;
}

function bareNounToken(token: string): string {
  return normToken(token).replace(/^(?:l'|d')/i, "");
}

function isComplementNounToken(token: string, roll?: RollResult | null): boolean {
  const noun = roll?.complement_noun;
  if (!noun) return false;
  const lemma = noun.lemma;
  const plural = getNounMeta(noun).plural_form;
  const bare = bareNounToken(token);
  return (
    sameFrenchToken(token, lemma) ||
    sameFrenchToken(bare, lemma) ||
    Boolean(
      plural && (sameFrenchToken(token, plural) || sameFrenchToken(bare, plural))
    )
  );
}

function isAllerPresentToken(token: string): boolean {
  const n = foldAccents(normToken(token));
  return ALLER_PRESENT_TOKENS.has(n);
}

function tokenMatchesVerbHead(user: string, head: string): boolean {
  if (sameFrenchToken(user, head)) return true;
  const h = normToken(head);
  const u = normToken(user);
  if (h.startsWith("n'") && sameFrenchToken(u, h.slice(2))) return true;
  if (u.startsWith("n'") && sameFrenchToken(h, u.slice(2))) return true;
  return false;
}

function isElidedAuxPartial(user: string[], canonical: string[]): boolean {
  if (user.length !== 1) return false;
  const form = normToken(user[0] ?? "");
  if (!isAuxiliaryToken(form)) return false;
  return canonical.some((token) => tokenMatchesVerbHead(form, token));
}

/**
 * Tokens the Line 1 blank is actually testing: conjugated verb, or
 * auxiliary + participle / aller + infinitive.
 */
function verbHeadTokens(canonical: string[], roll?: RollResult | null): string[] {
  if (!roll) return [];
  const tense = getTenseCode(roll.tense_mood);
  if (isCompoundTense(tense)) {
    if (line1ClozeBlankPattern(roll) === "aux_only") {
      return canonical.filter((t) => Boolean(splitAuxToken(t)));
    }
    const pp = getVerbMeta(roll.verb).past_participle;
    return canonical.filter(
      (t) => Boolean(splitAuxToken(t)) || (pp ? isRolledParticipleForm(t, pp) : false)
    );
  }
  if (isFuturProche(tense)) {
    const inf =
      roll.verb.lemma.replace(/^(?:se\s+|s')/i, "").split(" ")[0] ?? roll.verb.lemma;
    return canonical.filter(
      (t) => isAllerPresentToken(t) || sameFrenchToken(t, inf)
    );
  }
  const adverb = roll.modifier_adverb?.lemma;
  return canonical.filter((t) => {
    if (isClosedClassToken(t)) return false;
    if (isComplementNounToken(t, roll)) return false;
    if (adverb && sameFrenchToken(t, adverb)) return false;
    return true;
  });
}

function userCoveredVerbHeads(user: string[], heads: string[]): boolean {
  if (heads.length === 0) return false;
  return heads.every((head) =>
    user.some((token) => tokenMatchesVerbHead(token, head))
  );
}

/**
 * Line 1 may be only the blank. A fill passes when every learner token
 * matches the canonical in order (nothing red in the review) and the
 * blank's verb heads are present — including aller + être / avoir, whose
 * infinitives are otherwise classified as auxiliaries.
 *
 * Structural matching expands n'a ↔ ne + a so a cloze fill of "a" / "ne a pas eu"
 * still covers the blank; missing elision is failed separately.
 */
function isValidLine1Partial(
  user: string[],
  canonical: string[],
  roll?: RollResult | null
): boolean {
  if (user.length === 0) return false;
  const expandedUser = expandNeElisions(user);
  const expandedCanonical = expandNeElisions(canonical);
  const inOrder =
    isInOrderSubsequence(expandedUser, expandedCanonical) ||
    isContiguousSubsequence(expandedUser, expandedCanonical) ||
    isElidedAuxPartial(user, canonical);
  if (!inOrder) return false;

  const heads = verbHeadTokens(canonical, roll);
  if (heads.length > 0) {
    return userCoveredVerbHeads(user, heads);
  }

  if (user.length < 2) return false;
  const canonicalHasAux = canonical.some((t) => Boolean(splitAuxToken(t)));
  if (canonicalHasAux) return user.some((t) => isAuxiliaryToken(t));
  return true;
}

/**
 * "Tu en as descendu une" and "Tu en as descendu" are the same mapping.
 * Do not strip un/une when the noun is still present (incomplete clitic).
 */
export function dropIndefiniteQuantityToken(
  tokens: string[],
  roll?: Pick<RollResult, "determiner_mode" | "syntactic_frame" | "complement_noun"> | null
): { tokens: string[]; dropped: boolean } {
  const article = roll ? indefiniteCodNumeral(roll) : null;
  if (!article || !roll?.complement_noun) return { tokens, dropped: false };
  if (!tokens.some((t) => sameFrenchToken(t, "en"))) return { tokens, dropped: false };

  const noun = roll.complement_noun;
  const plural = getNounMeta(noun).plural_form;
  if (
    tokens.some(
      (t) =>
        sameFrenchToken(t, noun.lemma) || (plural ? sameFrenchToken(t, plural) : false)
    )
  ) {
    return { tokens, dropped: false };
  }

  const idx = tokens.findIndex((t) => sameFrenchToken(t, article));
  if (idx < 0) return { tokens, dropped: false };
  return { tokens: tokens.filter((_, i) => i !== idx), dropped: true };
}

export function rewriteIndefiniteCodFeedback(feedback: string, roll: RollResult): string {
  if (!isTransitiveIndefiniteCod(roll)) return feedback;
  let out = normalizeFeedbackText(feedback);

  out = out.replace(/\bprepositional objects?\b/gi, "indefinite object");
  out = out.replace(/\bprepositional phrases?\b/gi, "indefinite object");
  out = out.replace(/\bprepositional complements?\b/gi, "indefinite object");
  out = out.replace(/\bcompl[eé]ments? pr[eé]positionnels?\b/gi, "complément indéfini");

  if (!/indefinite\s+un\s*\/\s*une\s*→\s*en/i.test(out.replace(/[–—]/g, "→"))) {
    out = out.replace(
      /requires the pronoun\s+['"«]?\s*en\s*['"»]?/i,
      `requires the pronoun 'en' (${INDEFINITE_COD_CUE}, not the COD pronoun le/la)`
    );
  }

  return tidyFeedback(out);
}

export function analyzeLineMatch(
  userText: string,
  canonicalText: string,
  alias: SubjectAlias,
  opts?: {
    allowPartial?: boolean;
    complementNoun?: RollResult["complement_noun"];
    articleOfNegation?: boolean;
    pastParticiple?: string;
    roll?: RollResult;
  }
): LineMatch {
  const applyNegationArticle = Boolean(opts?.articleOfNegation && opts.complementNoun);
  const noun = opts?.complementNoun ?? null;
  const pastParticiple = opts?.pastParticiple;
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
  const userQuantity = dropIndefiniteQuantityToken(userCollapsed.tokens.filter(Boolean), opts?.roll);
  const canonicalQuantity = dropIndefiniteQuantityToken(
    canonicalCollapsed.tokens.filter(Boolean),
    opts?.roll
  );
  const u = userQuantity.tokens;
  const c = canonicalQuantity.tokens;
  const indefiniteNumeralAccepted = userQuantity.dropped || canonicalQuantity.dropped;

  const subjectPronounAccepted =
    userCollapsed.usedPronoun && canonicalCollapsed.usedNamed && u.length > 0;

  if (u.length === 0) {
    return emptyLineMatch();
  }

  const accentInfo = collectLexicalAccentMisses(u, c, pastParticiple);
  const equivalentExact = tokensEqual(u, c);
  const bagEqual = sameMultiset(u, c);
  const partialOk = Boolean(opts?.allowPartial) && isValidLine1Partial(u, c, opts?.roll);
  // A contiguous verb-head fill already matches canonical order. Do not let
  // à (preposition) folding onto a (auxiliary) invent an adverb/pp reversal.
  const advPp = !partialOk && adverbParticipleOrderMismatch(u, c);
  const orderMismatch = (!equivalentExact && bagEqual) || advPp;
  const equivalent =
    (equivalentExact || (partialOk && !orderMismatch)) && !accentInfo.participleAccentMismatch;

  return {
    equivalent,
    subjectPronounAccepted,
    orderMismatch,
    adverbParticipleOrderMismatch: advPp,
    negatedArticleAccepted,
    indefiniteNumeralAccepted,
    missingAccents: accentInfo.missingAccents,
    participleAccentMismatch: accentInfo.participleAccentMismatch,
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
    pastParticiple: getVerbMeta(params.roll.verb).past_participle,
  };
  const line1 = analyzeLineMatch(params.userLine1, params.canonicalLine1, alias, {
    allowPartial: true,
    ...articleOpts,
    roll: params.roll,
  });
  const line1Only = !frameRequiresLine2(getFrameCode(params.roll.syntactic_frame));
  const line2 = line1Only
    ? emptyLineMatch()
    : analyzeLineMatch(params.userLine2, params.canonicalLine2, alias, {
        allowPartial: false,
        ...articleOpts,
        roll: params.roll,
      });
  const elision = analyzeAuxiliaryElision({
    lockedAuxiliary: params.roll.locked_auxiliary,
    userLine1: params.userLine1,
    userLine2: line1Only ? "" : params.userLine2,
  });

  return {
    alias,
    line1,
    line2,
    // Blank-span structural match may accept "ne a pas eu"; elision still fails the line.
    line1Correct:
      line1.equivalent && !line1.orderMismatch && !elision.missingRequiredElision,
    line2Correct: line1Only ? true : line2.equivalent && !line2.orderMismatch,
    elision,
  };
}

function allMissingAccents(analysis: MechanicalAnalysis): string[] {
  return Array.from(new Set([...analysis.line1.missingAccents, ...analysis.line2.missingAccents]));
}

export function appendAccentNote(feedback: string, analysis: MechanicalAnalysis): string {
  const note = formatMissingAccentNote(allMissingAccents(analysis));
  if (!note) return feedback;
  if (/missing accent/i.test(feedback)) return feedback.trim();
  return `${feedback.trim()} ${note}`;
}

export function buildMechanicalFeedback(
  analysis: MechanicalAnalysis,
  roll?: RollResult
): string {
  const { alias, line1, line2, line1Correct, line2Correct, elision } = analysis;
  const line1Only = roll ? !frameRequiresLine2(getFrameCode(roll.syntactic_frame)) : false;
  const pronounNote = line1.subjectPronounAccepted || line2.subjectPronounAccepted
    ? `« ${capitalize(alias.pronoun)} » is a valid subject pronoun for « ${alias.namedSurface} ».`
    : null;
  const orderNote =
    "In compound tenses, a short adverb such as « immédiatement » belongs between the auxiliary and the past participle (ont immédiatement monté), not after the participle.";
  const accentNote = formatMissingAccentNote(allMissingAccents(analysis));

  if (line1Correct && line2Correct) {
    if (line1Only) {
      const bits = [
        "Exact match! The conjugated form matches the subject and tense.",
        accentNote,
      ].filter(Boolean);
      return bits.join(" ");
    }
    if (accentNote) {
      const bits = [pronounNote, "Auxiliary choice, clitic ordering, and agreement are all on target.", accentNote]
        .filter(Boolean);
      return bits.join(" ");
    }
    return pronounNote
      ? `Exact match. ${pronounNote} Auxiliary choice, clitic ordering, and agreement are all on target.`
      : "Exact match! Auxiliary choice, clitic ordering, and agreement are all on target.";
  }

  const parts: string[] = [];
  if (pronounNote) parts.push(pronounNote);

  const orderLines: string[] = [];
  const line1OnlyElision =
    !line1Correct &&
    elision.missingRequiredElision &&
    !elision.usedWrongAuxiliaryFamily &&
    line1.equivalent &&
    !line1.orderMismatch &&
    !line1.participleAccentMismatch;
  if (!line1Correct && (line1.orderMismatch || line1.adverbParticipleOrderMismatch)) {
    orderLines.push("Conjugation");
  } else if (!line1Correct && line1.participleAccentMismatch) {
    parts.push(
      "The conjugated answer still needs the expected past participle (é vs e changes the conjugation)."
    );
  } else if (!line1Correct && !line1OnlyElision) {
    parts.push(
      "The conjugated answer still needs the expected conjugation, auxiliary, or complement."
    );
  }

  if (!line1Only && !line2Correct && (line2.orderMismatch || line2.adverbParticipleOrderMismatch)) {
    orderLines.push("Transformation");
  } else if (!line1Only && !line2Correct && line2.participleAccentMismatch) {
    parts.push(
      "The transformation still needs the expected past participle (é vs e changes the conjugation)."
    );
  } else if (!line1Only && !line2Correct && roll && isTransitiveIndefiniteCod(roll)) {
    parts.push(
      `The transformation still needs the indefinite mapping (${INDEFINITE_COD_CUE}), not the COD pronoun le/la. Past participles with en stay invariable.`
    );
  } else if (!line1Only && !line2Correct) {
    parts.push("The transformation still needs the expected clitic transformation and agreement.");
  }

  if (orderLines.length === 2) {
    parts.push(`Word order is not quite right on both lines. ${orderNote}`);
  } else if (orderLines.length === 1) {
    parts.push(`${orderLines[0]} word order is not quite right. ${orderNote}`);
  }

  if (
    elision.missingRequiredElision &&
    elision.requiredElidedForms.length > 0 &&
    !elision.usedWrongAuxiliaryFamily
  ) {
    const form = elision.requiredElidedForms[0] ?? "";
    const unelided = form.replace(/^n'/i, "ne ");
    parts.push(`Missing elision on the required auxiliary: « ${form} », not « ${unelided} ».`);
  }

  if (accentNote) parts.push(accentNote);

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
 * - missing lexical accents cannot by themselves fail a line (note only)
 * - é vs e on the rolled past participle cannot pass a line
 * - elision feedback / elision_liaison only for the required auxiliary
 * - indefinite COD une clé is not a prepositional object; leftover un/une after en is fine
 * - a Line 1 blank fill with no extra/wrong learner tokens (nothing red) must pass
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
  if (analysis.line1.participleAccentMismatch) line1Correct = false;
  if (analysis.line2.participleAccentMismatch) line2Correct = false;
  // Real grammar: unelided ne + vowel aux. Do not let Gemini PASS this, and do
  // not let blank-span structural acceptance hide it.
  if (analysis.elision.missingRequiredElision) {
    line1Correct = false;
  }

  if (!frameRequiresLine2(getFrameCode(roll.syntactic_frame))) {
    line2Correct = true;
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

  if (
    analysis.elision.usedWrongAuxiliaryFamily &&
    !analysis.elision.missingRequiredElision
  ) {
    errorNodes.delete("elision_liaison");
  }

  // Line 1 is the conjugated verb. A miss must credit that verb so Analytics
  // (Lexicon → Verbs) shows conjugation errors, not only the tense node.
  if (!line1Correct && candidateNodeIds.includes(roll.verb.node_id)) {
    errorNodes.add(roll.verb.node_id);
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
  const modelMissedAccentPolicy =
    /missing accent|accent(s)? (on|for)|diacritic/i.test(grade.feedback_summary) &&
    (line1Correct || line2Correct) &&
    allMissingAccents(analysis).length > 0 &&
    !analysis.line1.participleAccentMismatch &&
    !analysis.line2.participleAccentMismatch;
  const modelMislabelledIndefiniteCod =
    isTransitiveIndefiniteCod(roll) &&
    /prepositional (?:object|phrase|complement)/i.test(grade.feedback_summary);
  const modelBlamedBlankFillOmission = feedbackMentionsBlankFillOmissionBlame(
    grade.feedback_summary
  );
  const modelMissedRequiredElision = analysis.elision.missingRequiredElision;

  let feedback = grade.feedback_summary;
  if (
    modelMissedOrder ||
    modelMissedPronoun ||
    modelMissedNegatedArticle ||
    modelMissedAccentPolicy ||
    modelMissedRequiredElision ||
    (modelBlamedBlankFillOmission && (isCorrect || modelMissedRequiredElision)) ||
    !feedback.trim()
  ) {
    feedback = buildMechanicalFeedback(
      {
        ...analysis,
        line1Correct,
        line2Correct,
      },
      roll
    );
  } else {
    feedback = appendAccentNote(feedback, analysis);
  }

  feedback = stripWrongAuxiliaryElisionAdvice(feedback, roll.locked_auxiliary);
  if (
    !feedback.trim() ||
    feedbackMentionsWrongAuxiliaryElision(feedback, roll.locked_auxiliary)
  ) {
    feedback = buildMechanicalFeedback(
      {
        ...analysis,
        line1Correct,
        line2Correct,
      },
      roll
    );
  }

  if (modelMislabelledIndefiniteCod || isTransitiveIndefiniteCod(roll)) {
    feedback = rewriteIndefiniteCodFeedback(feedback, roll);
  }

  feedback = rewriteLine1OnlyFeedback(feedback, roll);
  feedback = stripAppMechanicsFromFeedback(feedback);
  if (
    !feedback.trim() ||
    isPraiseOnlyFeedback(feedback) ||
    feedbackMentionsBlankFillOmissionBlame(feedback)
  ) {
    feedback = buildMechanicalFeedback(
      {
        ...analysis,
        line1Correct,
        line2Correct,
      },
      roll
    );
  }

  return {
    ...grade,
    is_correct: isCorrect,
    line1_correct: line1Correct,
    line2_correct: line2Correct,
    error_nodes: errorList,
    mastered_nodes: masteredList,
    feedback_summary: unescapeGraderApostrophes(feedback),
  };
}
