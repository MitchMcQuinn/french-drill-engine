import {
  getClauseCode,
  getTenseCode,
  getVerbMeta,
} from "@/lib/engine/constraints";
import { line1ClozeBlankPattern } from "@/lib/llm/cloze-verb-blanks";
import { normalizeFrenchSurface } from "@/lib/llm/visible-complement";
import type { NodeRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const COMPOUND_TENSES = new Set(["passe_compose", "plus_que_parfait", "infinitif_passe"]);

const BLANK_RE = /_{3,}/g;

const SHORT_BETWEEN_AUX_LEMMAS = new Set(["immediatement", "deja", "toujours"]);

export type AdverbPosition = "between_aux_and_pp" | "after_verb" | "sentence_edge";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lemmaTokens(lemma: string): string[] {
  return lemma.trim().split(/\s+/).filter(Boolean);
}

function tokenBare(token: string): string {
  return token.replace(/^[«»""]+|[«»"".,!?;:]+$/g, "");
}

function tokensMatchLemma(token: string, lemmaToken: string): boolean {
  return normalizeFrenchSurface(tokenBare(token)) === normalizeFrenchSurface(lemmaToken);
}

export function getAdverbPosition(node: NodeRecord): AdverbPosition {
  if (SHORT_BETWEEN_AUX_LEMMAS.has(normalizeFrenchSurface(node.lemma))) {
    return "between_aux_and_pp";
  }
  const pos = node.metadata.position;
  if (pos === "between_aux_and_pp" || pos === "after_verb" || pos === "sentence_edge") {
    return pos;
  }
  return "after_verb";
}

/**
 * Compound-tense short adverbs (déjà, toujours, immédiatement) are graded
 * between auxiliary and past participle. Cloze + canonical must teach that
 * order — never print the adverb after the object.
 */
export function adverbGoesBetweenAuxAndParticiple(roll: RollResult): boolean {
  if (!roll.modifier_adverb) return false;
  const clause = getClauseCode(roll.clause_form);
  if (clause === "imperative" || clause === "passive") return false;
  if (!COMPOUND_TENSES.has(getTenseCode(roll.tense_mood))) return false;
  return getAdverbPosition(roll.modifier_adverb) === "between_aux_and_pp";
}

export function adverbSlots(roll: RollResult): { mid: string; tail: string } {
  const lemma = roll.modifier_adverb?.lemma?.trim();
  if (!lemma) return { mid: "", tail: "" };
  if (adverbGoesBetweenAuxAndParticiple(roll)) {
    return { mid: ` ${lemma}`, tail: "" };
  }
  return { mid: "", tail: ` ${lemma}` };
}

function collapseSpaces(text: string): string {
  return text.replace(/\s{2,}/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
}

export function removeAdverbLemma(text: string, lemma: string): string {
  const parts = lemmaTokens(lemma);
  if (parts.length === 0) return text;
  const chunks = text.match(/\S+|\s+/g);
  if (!chunks) return text;

  const out: string[] = [];
  for (let i = 0; i < chunks.length; ) {
    if (!chunks[i].trim()) {
      out.push(chunks[i]);
      i += 1;
      continue;
    }
    let j = i;
    let matched = true;
    for (const part of parts) {
      while (j < chunks.length && !chunks[j].trim()) j += 1;
      if (j >= chunks.length || !tokensMatchLemma(chunks[j], part)) {
        matched = false;
        break;
      }
      j += 1;
    }
    if (matched) {
      const lastMatched = chunks[j - 1] ?? "";
      const trailing = lastMatched.match(/[.,!?;:]+$/)?.[0];
      if (trailing) out.push(trailing);
      i = j;
      continue;
    }
    out.push(chunks[i]);
    i += 1;
  }
  return collapseSpaces(out.join(""));
}

export function clozeHasAdverbBetweenBlanks(text: string, lemma: string): boolean {
  const nLemma = escapeRegExp(lemma.trim()).replace(/\s+/g, "\\s+");
  const betweenBlanks = new RegExp(`_{3,}\\s+${nLemma}\\s+_{3,}`, "i");
  const afterPas = new RegExp(`\\bpas\\s+${nLemma}\\s+_{3,}`, "i");
  return betweenBlanks.test(text) || afterPas.test(text);
}

function insertAdverbBetweenBlanks(text: string, lemma: string): string {
  if (clozeHasAdverbBetweenBlanks(text, lemma)) return text;
  const matches = [...text.matchAll(BLANK_RE)];
  if (matches.length >= 2) {
    const last = matches[matches.length - 1];
    const idx = last.index ?? 0;
    const before = text.slice(0, idx).replace(/\s+$/, "");
    const after = text.slice(idx).replace(/^\s+/, "");
    return collapseSpaces(`${before} ${lemma} ${after}`);
  }
  if (matches.length === 1) {
    const match = matches[0];
    const idx = match.index ?? 0;
    const before = text.slice(0, idx);
    const after = text.slice(idx + match[0].length);
    const afterPart = after.startsWith(" ") || after.length === 0 ? after : ` ${after}`;
    return collapseSpaces(`${before}______ ${lemma} ______${afterPart}`);
  }
  return text;
}

function isAgreedParticiple(token: string, basePp: string): boolean {
  const t = normalizeFrenchSurface(tokenBare(token));
  const base = normalizeFrenchSurface(basePp);
  if (!t || !base) return false;
  return t === base || t === `${base}e` || t === `${base}s` || t === `${base}es`;
}

function insertAdverbBeforeParticiple(text: string, lemma: string, basePp: string): string {
  const chunks = text.match(/\S+|\s+/g);
  if (!chunks) return text;

  const alreadyBeforePp = chunks.some((chunk, i) => {
    if (!chunk.trim() || !tokensMatchLemma(chunk, lemmaTokens(lemma)[0] ?? lemma)) return false;
    for (let j = i + 1; j < chunks.length; j++) {
      if (!chunks[j].trim()) continue;
      return isAgreedParticiple(chunks[j], basePp);
    }
    return false;
  });
  if (alreadyBeforePp) return text;

  const ppIndex = chunks.findIndex((chunk) => chunk.trim() && isAgreedParticiple(chunk, basePp));
  if (ppIndex < 0) return text;

  const before = chunks.slice(0, ppIndex).join("").replace(/\s+$/, "");
  const after = chunks.slice(ppIndex).join("").replace(/^\s+/, "");
  return collapseSpaces(`${before} ${lemma} ${after}`);
}

function lockClozeAdverb(text: string, lemma: string): string {
  return insertAdverbBetweenBlanks(removeAdverbLemma(text, lemma), lemma);
}

function lockAuxOnlyClozeAdverb(text: string, lemma: string, basePp: string): string {
  const stripped = removeAdverbLemma(text, lemma);
  const placed = insertAdverbBeforeParticiple(stripped, lemma, basePp);
  if (placed !== stripped) return placed;
  return insertAdverbBetweenBlanks(stripped, lemma);
}

function lockCanonicalAdverb(text: string, lemma: string, basePp: string): string {
  return insertAdverbBeforeParticiple(removeAdverbLemma(text, lemma), lemma, basePp);
}

/**
 * Novice-test drill 9 printed *immédiatement* after the object while drill 5
 * graded the same adverb between auxiliary and participle. Move it into the
 * blanks / aux–pp slot whenever that is the graded placement.
 */
export function ensureAdverbPositionLocked(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  if (!adverbGoesBetweenAuxAndParticiple(roll) || !roll.modifier_adverb) {
    return prompt;
  }
  const lemma = roll.modifier_adverb.lemma.trim();
  const basePp = getVerbMeta(roll.verb).past_participle ?? "";
  const auxOnly = line1ClozeBlankPattern(roll) === "aux_only";
  return {
    ...prompt,
    line1_prompt: auxOnly
      ? lockAuxOnlyClozeAdverb(prompt.line1_prompt, lemma, basePp)
      : lockClozeAdverb(prompt.line1_prompt, lemma),
    expected_line1_canonical: lockCanonicalAdverb(
      prompt.expected_line1_canonical,
      lemma,
      basePp
    ),
    expected_line2_canonical: lockCanonicalAdverb(
      prompt.expected_line2_canonical,
      lemma,
      basePp
    ),
  };
}
