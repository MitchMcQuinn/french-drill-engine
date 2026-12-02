import {
  getClauseCode,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
  isCompoundTense,
  isFuturProche,
  isIndicatifPresent,
} from "@/lib/engine/constraints";
import { clozeHasNePas } from "@/lib/engine/clause-polarity";
import { conjugateSimpleTense } from "@/lib/llm/french-conjugation";
import { normalizeFrenchSurface } from "@/lib/llm/visible-complement";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

const ALLER_PRESENT_FORMS_NORM = ["allons", "allez", "vont", "vais", "vas", "va"] as const;

/** Line 1 tests the agreed participle — do not print it in the cloze. */
const LINE1_PARTICIPLE_MECHANICS = new Set([
  "fem_plural_agreement",
  "reflexive_agreement",
  "passive_agreement",
]);

const BLANK_TOKEN = /^_{3,}$/;
const BLANK = "______";
const COMBINED_BLANK = "_______";

/**
 * Longer avoir/être forms first so "avaient" is not parsed as "avait" + "ent".
 * Plain "a" is matched on the raw token so accented "à" is never treated as avoir.
 */
const AUX_FORMS_NORM = [
  "avons",
  "avez",
  "avaient",
  "avais",
  "avait",
  "avions",
  "aviez",
  "sommes",
  "etes",
  "etaient",
  "etions",
  "etiez",
  "etais",
  "etait",
  "sont",
  "suis",
  "ont",
  "est",
  "es",
  "as",
  "ai",
  "avoir",
  "etre",
] as const;

export type ClozeVerbBlankPattern =
  | "aux_and_participle"
  | "aux_only"
  | "aller_and_infinitive"
  | "conjugated_verb";

function collapseSpaces(text: string): string {
  return text.replace(/\s{2,}/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
}

function tokenBare(token: string): string {
  return token.replace(/^[«»""]+|[«»"".,!?;:]+$/g, "");
}

function trailingPunct(token: string): string {
  return token.match(/[.,!?;:]+$/)?.[0] ?? "";
}

function isBlankToken(token: string): boolean {
  return BLANK_TOKEN.test(token.trim());
}

function isEstCeToken(token: string): boolean {
  return /^est-ce$/i.test(tokenBare(token).replace(/[’‘‛`]/g, "'"));
}

function isAccentedA(token: string): boolean {
  return /^à$/i.test(tokenBare(token));
}

export function isConjugatedAuxForm(token: string): boolean {
  const raw = tokenBare(token);
  if (!raw || isAccentedA(raw)) return false;
  const n = normalizeFrenchSurface(raw);
  if (n === "a") return raw.toLowerCase() === "a";
  return AUX_FORMS_NORM.includes(n as (typeof AUX_FORMS_NORM)[number]);
}

export function isConjugatedAllerForm(token: string): boolean {
  const raw = tokenBare(token);
  if (!raw || isAccentedA(raw)) return false;
  const n = normalizeFrenchSurface(raw);
  return ALLER_PRESENT_FORMS_NORM.includes(n as (typeof ALLER_PRESENT_FORMS_NORM)[number]);
}

/** n'allons / n'allez — elided ne + present of aller as one token. */
export function splitElidedNeAller(token: string): string | null {
  const raw = tokenBare(token).replace(/[’‘‛`]/g, "'");
  const match = raw.match(/^n'(.+)$/i);
  if (!match) return null;
  return isConjugatedAllerForm(match[1]) ? match[1] : null;
}

/** n'a / n'ont / n'est… — elided ne + auxiliary as one token. */
export function splitElidedNeAux(token: string): string | null {
  const raw = tokenBare(token).replace(/[’‘‛`]/g, "'");
  const match = raw.match(/^n'(.+)$/i);
  if (!match) return null;
  return isConjugatedAuxForm(match[1]) ? match[1] : null;
}

function agreeParticiple(
  basePp: string,
  gender: "M" | "F",
  number: "sg" | "pl",
  invariable = false
): string {
  if (!basePp || invariable) return basePp;
  let result = basePp;
  if (gender === "F" && !result.endsWith("e")) result += "e";
  if (number === "pl" && !result.endsWith("s")) result += "s";
  return result;
}

export function line1InfinitiveSurface(roll: RollResult): string {
  return roll.verb.lemma.replace(/^(se\s+|s')/i, "").trim();
}

function rolledSimpleTenseCode(roll: RollResult): string {
  const tense = getTenseCode(roll.tense_mood);
  if (getClauseCode(roll.clause_form) === "imperative" || tense === "imperatif_present") {
    return "imperatif_present";
  }
  if (tense === "imparfait") return "imparfait";
  return "indicatif_present";
}

export function line1PresentVerbSurface(roll: RollResult): string {
  const subj = getSubjectMeta(roll.subject);
  return conjugateSimpleTense(roll.verb.lemma, rolledSimpleTenseCode(roll), subj.person, subj.number);
}

function presentVerbMatchForms(roll: RollResult): Set<string> {
  const forms = new Set<string>();
  const expected = line1PresentVerbSurface(roll);
  if (expected) forms.add(normalizeFrenchSurface(expected));
  if (rolledSimpleTenseCode(roll) === "imperatif_present") {
    for (const [person, number] of [
      [2, "sg"],
      [1, "pl"],
      [2, "pl"],
    ] as const) {
      const form = conjugateSimpleTense(roll.verb.lemma, "imperatif_present", person, number);
      if (form) forms.add(normalizeFrenchSurface(form));
    }
  }
  return forms;
}

function tokenVerbHead(token: string): string {
  return tokenBare(token).split("-")[0] ?? "";
}

function hyphenCliticTail(token: string): string {
  const bare = tokenBare(token);
  const dash = bare.indexOf("-");
  return dash >= 0 ? bare.slice(dash) : "";
}

export function tokenIsLine1PresentVerb(token: string, roll: RollResult): boolean {
  const n = normalizeFrenchSurface(tokenVerbHead(token));
  if (!n) return false;
  return presentVerbMatchForms(roll).has(n);
}

function infinitiveMatchForms(roll: RollResult): Set<string> {
  const forms = new Set<string>();
  const inf = line1InfinitiveSurface(roll);
  if (!inf) return forms;
  for (const part of inf.split(/\s+/).filter(Boolean)) {
    forms.add(normalizeFrenchSurface(part));
  }
  forms.add(normalizeFrenchSurface(inf));
  return forms;
}

export function tokenIsLine1Infinitive(token: string, roll: RollResult): boolean {
  const n = normalizeFrenchSurface(tokenBare(token));
  if (!n) return false;
  return infinitiveMatchForms(roll).has(n);
}

export function line1ParticipleSurface(roll: RollResult): string {
  const base = getVerbMeta(roll.verb).past_participle ?? "";
  if (!base) return "";
  const subj = getSubjectMeta(roll.subject);
  const invariable =
    roll.locked_auxiliary === "avoir" || roll.verb.lemma === "se rendre compte";
  return agreeParticiple(base, subj.gender, subj.number, invariable);
}

function participleMatchForms(basePp: string): Set<string> {
  const forms = new Set<string>();
  if (!basePp) return forms;
  for (const surface of [basePp, `${basePp}e`, `${basePp}s`, `${basePp}es`]) {
    forms.add(normalizeFrenchSurface(surface));
  }
  return forms;
}

export function tokenIsLine1Participle(token: string, roll: RollResult): boolean {
  const base = getVerbMeta(roll.verb).past_participle ?? "";
  if (!base) return false;
  const n = normalizeFrenchSurface(tokenBare(token));
  if (!n) return false;
  return participleMatchForms(base).has(n);
}

/**
 * Compound Line 1: one blank pattern per mechanic.
 * Agreement drills blank aux + participle. Pure aux_eviction blanks aux only.
 */
export function line1ClozeBlankPattern(roll: RollResult): ClozeVerbBlankPattern | null {
  const clause = getClauseCode(roll.clause_form);
  if (clause === "passive") return null;
  const tense = getTenseCode(roll.tense_mood);
  if (isFuturProche(tense)) return "aller_and_infinitive";
  if (clause === "imperative" || tense === "imperatif_present" || isIndicatifPresent(tense)) {
    return "conjugated_verb";
  }
  if (!isCompoundTense(tense)) return null;
  const mechanics = new Set(roll.active_mechanics);
  if ([...LINE1_PARTICIPLE_MECHANICS].some((id) => mechanics.has(id))) {
    return "aux_and_participle";
  }
  if (mechanics.has("aux_eviction")) return "aux_only";
  return "aux_and_participle";
}

export function clozeRevealsConjugatedAux(text: string): boolean {
  for (const raw of text.split(/\s+/)) {
    if (isEstCeToken(raw)) continue;
    if (splitElidedNeAux(raw) || isConjugatedAuxForm(raw)) return true;
  }
  return false;
}

export function clozeRevealsConjugatedAller(text: string): boolean {
  for (const raw of text.split(/\s+/)) {
    if (isEstCeToken(raw)) continue;
    if (splitElidedNeAller(raw) || isConjugatedAllerForm(raw)) return true;
  }
  return false;
}

export function clozeRevealsLine1Infinitive(text: string, roll: RollResult): boolean {
  return text.split(/\s+/).some((tok) => tokenIsLine1Infinitive(tok, roll));
}

export function splitElidedNePresentVerb(token: string, roll: RollResult): string | null {
  const raw = tokenBare(token).replace(/[’‘‛`]/g, "'");
  const match = raw.match(/^n'(.+)$/i);
  if (!match) return null;
  return tokenIsLine1PresentVerb(match[1], roll) ? match[1] : null;
}

export function clozeRevealsConjugatedPresent(text: string, roll: RollResult): boolean {
  for (const raw of text.split(/\s+/)) {
    if (isEstCeToken(raw)) continue;
    if (splitElidedNePresentVerb(raw, roll) || tokenIsLine1PresentVerb(raw, roll)) return true;
  }
  return false;
}

export function clozeRevealsLine1Participle(text: string, roll: RollResult): boolean {
  return text.split(/\s+/).some((tok) => tokenIsLine1Participle(tok, roll));
}

function nextContent(tokens: string[], from: number, dir: 1 | -1): string | null {
  for (let i = from + dir; i >= 0 && i < tokens.length; i += dir) {
    if (!tokens[i].trim()) continue;
    return tokens[i];
  }
  return null;
}

function replaceFusedNeAller(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.trim()) {
      out.push(tok);
      continue;
    }
    if (!splitElidedNeAller(tok)) {
      out.push(tok);
      continue;
    }
    const punct = trailingPunct(tok);
    const following = nextContent(tokens, i, 1);
    out.push("ne");
    if (!following || !isBlankToken(following)) {
      out.push(" ");
      out.push(BLANK);
    }
    if (punct) out.push(punct);
  }
  return out;
}

function replaceStandaloneAller(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.trim()) {
      out.push(tok);
      continue;
    }
    if (isEstCeToken(tok) || !isConjugatedAllerForm(tok)) {
      out.push(tok);
      continue;
    }
    const prev = nextContent(tokens, i, -1);
    const next = nextContent(tokens, i, 1);
    const punct = trailingPunct(tok);
    if ((prev && isBlankToken(prev)) || (next && isBlankToken(next))) {
      if (punct) out.push(punct);
      continue;
    }
    out.push(BLANK);
    if (punct) out.push(punct);
  }
  return out;
}

function replaceFusedNePresent(tokens: string[], roll: RollResult): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.trim()) {
      out.push(tok);
      continue;
    }
    if (!splitElidedNePresentVerb(tok, roll)) {
      out.push(tok);
      continue;
    }
    const punct = trailingPunct(tok);
    const following = nextContent(tokens, i, 1);
    out.push("ne");
    if (!following || !isBlankToken(following)) {
      out.push(" ");
      out.push(BLANK);
    }
    if (punct) out.push(punct);
  }
  return out;
}

function replaceStandalonePresent(tokens: string[], roll: RollResult): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.trim()) {
      out.push(tok);
      continue;
    }
    if (isEstCeToken(tok) || !tokenIsLine1PresentVerb(tok, roll)) {
      out.push(tok);
      continue;
    }
    const prev = nextContent(tokens, i, -1);
    const next = nextContent(tokens, i, 1);
    const punct = trailingPunct(tok);
    const cliticTail = hyphenCliticTail(tok);
    if ((prev && isBlankToken(prev)) || (next && isBlankToken(next))) {
      if (cliticTail) out.push(cliticTail);
      if (punct) out.push(punct);
      continue;
    }
    out.push(BLANK);
    if (cliticTail) out.push(cliticTail);
    if (punct) out.push(punct);
  }
  return out;
}

function replaceInfinitiveWithBlank(tokens: string[], roll: RollResult): string[] {
  const out: string[] = [];
  for (const tok of tokens) {
    if (tok.trim() && tokenIsLine1Infinitive(tok, roll)) {
      const punct = trailingPunct(tok);
      out.push(BLANK);
      if (punct) out.push(punct);
      continue;
    }
    out.push(tok);
  }
  return out;
}

function replaceFusedNeAux(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.trim()) {
      out.push(tok);
      continue;
    }
    if (!splitElidedNeAux(tok)) {
      out.push(tok);
      continue;
    }
    const punct = trailingPunct(tok);
    const following = nextContent(tokens, i, 1);
    out.push("ne");
    if (!following || !isBlankToken(following)) {
      out.push(" ");
      out.push(BLANK);
    }
    if (punct) out.push(punct);
  }
  return out;
}

function replaceStandaloneAux(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.trim()) {
      out.push(tok);
      continue;
    }
    if (isEstCeToken(tok) || !isConjugatedAuxForm(tok)) {
      out.push(tok);
      continue;
    }
    const prev = nextContent(tokens, i, -1);
    const next = nextContent(tokens, i, 1);
    const punct = trailingPunct(tok);
    if ((prev && isBlankToken(prev)) || (next && isBlankToken(next))) {
      if (punct) out.push(punct);
      continue;
    }
    out.push(BLANK);
    if (punct) out.push(punct);
  }
  return out;
}

function replaceParticipleWithBlank(tokens: string[], roll: RollResult): string[] {
  const out: string[] = [];
  for (const tok of tokens) {
    if (tok.trim() && tokenIsLine1Participle(tok, roll)) {
      const punct = trailingPunct(tok);
      out.push(BLANK);
      if (punct) out.push(punct);
      continue;
    }
    out.push(tok);
  }
  return out;
}

function insertAfterPas(text: string, insert: string): string {
  return text.replace(/\bpas\b/i, (match) => `${match} ${insert}`);
}

function insertAfterFirstBlank(text: string, insert: string): string {
  return text.replace(/_{3,}/, (match) => `${match} ${insert}`);
}

function fillLastBlank(text: string, fill: string): string {
  const matches = [...text.matchAll(/_{3,}/g)];
  if (matches.length === 0) return text;
  const last = matches[matches.length - 1];
  const idx = last.index ?? 0;
  return `${text.slice(0, idx)}${fill}${text.slice(idx + last[0].length)}`;
}

function fillBlankAfterPas(text: string, fill: string): string | null {
  const pas = text.match(/\bpas\b/i);
  if (!pas || pas.index === undefined) return null;
  const after = text.slice(pas.index + pas[0].length);
  const blank = after.match(/_{3,}/);
  if (!blank || blank.index === undefined) return null;
  const abs = pas.index + pas[0].length + blank.index;
  return `${text.slice(0, abs)}${fill}${text.slice(abs + blank[0].length)}`;
}

function collapseConsecutiveBlanks(text: string): string {
  return text.replace(/_{3,}(?:\s+_{3,})+/g, COMBINED_BLANK);
}

function ensureNePasShape(text: string, negative: boolean): string {
  if (!negative) return text;
  // n'AUX already became "ne"; keep unelided ne before the aux blank.
  return text.replace(/\bne\s+pas\b/i, `ne ${BLANK} pas`);
}

function normalizeAuxAndParticiple(text: string, negative: boolean): string {
  let next = text;
  if (negative) {
    next = ensureNePasShape(next, true);
    const blanks = next.match(/_{3,}/g) ?? [];
    if (blanks.length < 2 && /\bpas\b/i.test(next)) {
      next = insertAfterPas(next, BLANK);
    }
    return collapseSpaces(next);
  }
  return collapseSpaces(collapseConsecutiveBlanks(next));
}

function normalizeAuxOnly(text: string, roll: RollResult, negative: boolean): string {
  const pp = line1ParticipleSurface(roll);
  let next = text;
  if (negative) next = ensureNePasShape(next, true);
  if (!pp || clozeRevealsLine1Participle(next, roll)) return collapseSpaces(next);

  const filledAfterPas = fillBlankAfterPas(next, pp);
  if (filledAfterPas) return collapseSpaces(filledAfterPas);

  const blankCount = (next.match(/_{3,}/g) ?? []).length;
  if (blankCount >= 2) return collapseSpaces(fillLastBlank(next, pp));
  if (negative && /\bpas\b/i.test(next)) return collapseSpaces(insertAfterPas(next, pp));
  return collapseSpaces(insertAfterFirstBlank(next, pp));
}

/**
 * Repair Gemini leaks so Line 1 never pre-fills n'a/ont/sont while still
 * drawing blanks, and so each mechanic uses one blank pattern.
 */
function repairAllerInfinitiveCloze(text: string, roll: RollResult): string {
  if (!/_{3,}/.test(text)) return text;

  let tokens: string[] = Array.from(text.match(/\S+|\s+/g) ?? [text]);
  tokens = replaceFusedNeAller(tokens);
  tokens = replaceStandaloneAller(tokens);
  tokens = replaceInfinitiveWithBlank(tokens, roll);

  const negative =
    clozeHasNePas(text) ||
    clozeHasNePas(tokens.join("")) ||
    getClauseCode(roll.clause_form) === "negative";

  return normalizeAuxAndParticiple(tokens.join(""), negative);
}

function repairConjugatedVerbCloze(text: string, roll: RollResult): string {
  let tokens: string[] = Array.from(text.match(/\S+|\s+/g) ?? [text]);
  tokens = replaceFusedNePresent(tokens, roll);
  tokens = replaceStandalonePresent(tokens, roll);

  const negative =
    clozeHasNePas(text) ||
    clozeHasNePas(tokens.join("")) ||
    getClauseCode(roll.clause_form) === "negative";

  let next = tokens.join("");
  if (negative) next = ensureNePasShape(next, true);
  return collapseSpaces(collapseConsecutiveBlanks(next));
}

export function repairLine1ClozeBlanks(
  text: string,
  roll: RollResult,
  pattern: ClozeVerbBlankPattern
): string {
  if (pattern === "conjugated_verb") {
    return repairConjugatedVerbCloze(text, roll);
  }

  if (!/_{3,}/.test(text)) return text;

  if (pattern === "aller_and_infinitive") {
    return repairAllerInfinitiveCloze(text, roll);
  }

  let tokens: string[] = Array.from(text.match(/\S+|\s+/g) ?? [text]);
  tokens = replaceFusedNeAux(tokens);
  tokens = replaceStandaloneAux(tokens);

  const negative =
    clozeHasNePas(text) ||
    clozeHasNePas(tokens.join("")) ||
    getClauseCode(roll.clause_form) === "negative";

  if (pattern === "aux_and_participle") {
    tokens = replaceParticipleWithBlank(tokens, roll);
    return normalizeAuxAndParticiple(tokens.join(""), negative);
  }

  return normalizeAuxOnly(tokens.join(""), roll, negative);
}

export function ensureClozeVerbBlanksConsistent(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  const pattern = line1ClozeBlankPattern(roll);
  if (!pattern) return prompt;
  const nextLine1 = repairLine1ClozeBlanks(prompt.line1_prompt, roll, pattern);
  if (nextLine1 === prompt.line1_prompt) return prompt;
  return { ...prompt, line1_prompt: nextLine1 };
}
