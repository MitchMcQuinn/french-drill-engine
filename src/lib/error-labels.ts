import type { NodeCategory } from "@/lib/types";
import { MECHANIC_CATALOG } from "@/lib/mechanics";

/** Learner-facing names for what went wrong — no node IDs, no underscores. */
export const PRACTICE_ERROR_LABELS: Record<string, string> = {
  aux_eviction: "Wrong auxiliary (être vs avoir)",
  direct_object_agreement: "Past participle didn't agree with the object",
  fem_plural_agreement: "Missing feminine or plural ending",
  en_no_agreement: "Past participle should stay unchanged with en",
  prep_pronoun_mismatch: "Wrong pronoun for the preposition",
  clitic_order: "Object pronouns in the wrong order",
  reflexive_agreement: "Reflexive past participle didn't agree",
  imperative_clitic_order: "Pronouns in the wrong place in the command",
  passive_agreement: "Passive past participle didn't agree",
  negation_framing: "Negation (ne … pas) in the wrong place",
  elision_liaison: "Missing elision (l', n', s'…)",
  relative_pronoun_choice: "Wrong relative pronoun (qui, que, dont…)",
};

const CATEGORY_PREFIX: Partial<Record<NodeCategory, (lemma: string) => string>> = {
  verb: (lemma) => `the verb ${lemma}`,
  noun: (lemma) => `the word ${lemma}`,
  adjective: (lemma) => `the adjective ${lemma}`,
  adverb: (lemma) => `the adverb ${lemma}`,
  determiner: (lemma) => `the determiner ${lemma}`,
  pronoun: (lemma) => `the pronoun ${lemma}`,
  preposition: (lemma) => `the preposition ${lemma}`,
  subject: (lemma) => `the subject ${lemma}`,
  tense_mood: (lemma) => `the tense ${lemma}`,
  clause_form: (lemma) => `the sentence form ${lemma}`,
  syntactic_frame: (lemma) => `the sentence pattern ${lemma}`,
  mechanic: (lemma) => lemma,
};

const ID_PREFIX = /^(noun|verb|tense|clause|adv|adj|det|pron|prep|subj|frame|mechanic)_/;

export function humanizeNodeId(nodeId: string): string {
  return nodeId.replace(ID_PREFIX, "").replace(/_/g, " ").trim();
}

export function practiceErrorLabel(
  nodeId: string,
  node?: { lemma?: string; category?: string } | null
): string {
  const known = PRACTICE_ERROR_LABELS[nodeId];
  if (known) return known;

  const lemma = node?.lemma?.trim();
  const category = node?.category as NodeCategory | undefined;
  if (lemma) {
    const format = category ? CATEGORY_PREFIX[category] : undefined;
    return format ? format(lemma) : lemma;
  }

  const fromCatalog = MECHANIC_CATALOG[nodeId]?.title;
  if (fromCatalog) return fromCatalog;

  return humanizeNodeId(nodeId) || nodeId;
}
