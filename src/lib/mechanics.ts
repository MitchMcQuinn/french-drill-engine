export interface MechanicInfo {
  title: string;
  description: string;
}

export const MECHANIC_CATALOG: Record<string, MechanicInfo> = {
  aux_eviction: {
    title: "Auxiliary Eviction (être ↔ avoir)",
    description:
      "Switching from être to avoir when a labile motion verb takes a direct object.",
  },
  direct_object_agreement: {
    title: "Direct Object Agreement",
    description:
      "Agreeing the past participle with a preceding direct object clitic (le/la/les) or relative que.",
  },
  fem_plural_agreement: {
    title: "Feminine & Plural Agreement",
    description:
      "Adding -e, -s, or -es to match a feminine or plural subject or direct object.",
  },
  en_no_agreement: {
    title: "Invariable Participle with « en »",
    description:
      "Keeping the past participle invariable when the object is replaced by partitive or indefinite en.",
  },
  prep_pronoun_mismatch: {
    title: "Preposition-to-Pronoun Mapping",
    description:
      "Mapping à/dans/sur + non-human → y, de + thing → en, and à + person → lui/leur.",
  },
  clitic_order: {
    title: "Clitic Cluster Order",
    description:
      "Ordering stacked pronouns (se + y, se + en, le/la/les + lui/leur/y/en) before the verb or auxiliary.",
  },
  reflexive_agreement: {
    title: "Reflexive Participle Agreement",
    description:
      "Agreeing pronominal past participles with the subject, except invariable cases like se rendre compte.",
  },
  imperative_clitic_order: {
    title: "Imperative Clitic Placement",
    description:
      "Placing hyphenated pronouns after the verb in affirmative commands and before it in negative ones.",
  },
  passive_agreement: {
    title: "Passive Voice Agreement",
    description:
      "Conjugating passive être in the target tense and agreeing the past participle with the passive subject.",
  },
  negation_framing: {
    title: "Negation Framing",
    description:
      "Wrapping ne ... pas around the auxiliary and clitics (or placing both before infinitif passé).",
  },
  elision_liaison: {
    title: "Elision & Contraction",
    description:
      "Eliding pronouns or articles before vowels and h muet (l'a, s'y, s'en, d', n').",
  },
  relative_pronoun_choice: {
    title: "Relative Pronoun Selection",
    description:
      "Choosing qui, que, dont, où, or lequel based on the pronoun's grammatical role.",
  },
};

export function getMechanicInfo(id: string): MechanicInfo {
  const known = MECHANIC_CATALOG[id];
  if (known) return known;
  const title = id
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
  return {
    title,
    description: "Active grammatical constraint targeted in this exercise.",
  };
}
