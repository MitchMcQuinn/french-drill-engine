import type { NodeRecord } from "@/lib/types";
import { getNounMeta } from "./constraints";

function normalizeFrenchLemma(lemma: string): string {
  return lemma
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/['’]/g, "'");
}

const SOURCE_MOTION_VERBS = new Set([
  "descendre",
  "monter",
  "sortir",
  "partir",
  "venir",
  "tomber",
]);
/** Only partir may take institution nouns with de (partir de la gare). */
const INSTITUTION_DEPARTURE_VERBS = new Set(["partir"]);
const INSTITUTION_NOUNS = new Set(["hotel", "gare"]);
const STAIRS_NOUNS = new Set(["escalier", "marches"]);
/** Stairs as a locative PP are only natural with descendre + de. */
const STAIRS_LOCATIVE_VERBS = new Set(["descendre"]);
const CHEZ_HOST_TAGS = new Set(["#person", "#business", "#human"]);

/**
 * Stairs like marches are a COD (descendre les marches), not a "dans" locative.
 */
export function nounAllowsLocativePP(noun: NodeRecord): boolean {
  const meta = getNounMeta(noun);
  if (meta.locative_ok === false) return false;
  if (normalizeFrenchLemma(noun.lemma) === "marches") return false;
  return true;
}

export function nounAllowsChez(noun: NodeRecord): boolean {
  return getNounMeta(noun).semantic_tags.some((t) => CHEZ_HOST_TAGS.has(t));
}

/**
 * Whether this verb may take this noun as an intransitive locative complement.
 * Blocks monter+vélo, sortir+escalier, descendre+gare, chez+cave, etc.
 */
export function isLocativePairAllowed(verb: NodeRecord, noun: NodeRecord): boolean {
  if (!nounAllowsLocativePP(noun)) return false;
  const verbLemma = normalizeFrenchLemma(verb.lemma);
  const nounLemma = normalizeFrenchLemma(noun.lemma);
  const tags = getNounMeta(noun).semantic_tags;

  if (STAIRS_NOUNS.has(nounLemma) && !STAIRS_LOCATIVE_VERBS.has(verbLemma)) {
    return false;
  }
  if (tags.includes("#vehicle") && verbLemma === "monter") {
    return false;
  }
  if (INSTITUTION_NOUNS.has(nounLemma) && SOURCE_MOTION_VERBS.has(verbLemma)) {
    if (!INSTITUTION_DEPARTURE_VERBS.has(verbLemma)) return false;
  }
  return true;
}

export {
  INSTITUTION_DEPARTURE_VERBS,
  INSTITUTION_NOUNS,
  SOURCE_MOTION_VERBS,
  STAIRS_LOCATIVE_VERBS,
  STAIRS_NOUNS,
};
