import type {
  AdaptiveRollRuleRecord,
  ClauseFormMetadata,
  CombinationBanRecord,
  DeterminerMetadata,
  NodeRecord,
  NounMetadata,
  SubjectMetadata,
  SyntacticFrameMetadata,
  TenseMoodMetadata,
  VerbMetadata,
} from "@/lib/types";
import { adaptiveRuleApplies } from "@/lib/adaptive-constraints";
import {
  isClauseTenseBanned,
  isClauseVerbBanned,
  isVerbNounFrameBanned,
} from "@/lib/combination-bans";
import { isLocativePairAllowed } from "./locative-pairs";

export function getClauseCode(node: NodeRecord): ClauseFormMetadata["code"] {
  return (node.metadata.code as ClauseFormMetadata["code"]) ?? "declarative";
}

export function getTenseCode(node: NodeRecord): TenseMoodMetadata["code"] {
  return (node.metadata.code as TenseMoodMetadata["code"]) ?? "passe_compose";
}

const COMPOUND_TENSE_CODES = new Set<TenseMoodMetadata["code"]>([
  "passe_compose",
  "plus_que_parfait",
  "infinitif_passe",
]);

export function isCompoundTense(code: string): boolean {
  return COMPOUND_TENSE_CODES.has(code as TenseMoodMetadata["code"]);
}

export function isFuturProche(code: string): boolean {
  return code === "futur_proche";
}

export function isIndicatifPresent(code: string): boolean {
  return code === "indicatif_present";
}

export function getFrameCode(node: NodeRecord): SyntacticFrameMetadata["code"] {
  return (node.metadata.code as SyntacticFrameMetadata["code"]) ?? "labile_intransitive";
}

export function isCoreConjugationFrame(
  code: SyntacticFrameMetadata["code"] | string
): boolean {
  return (
    code === "core_etre" ||
    code === "core_avoir" ||
    code === "core_aux_etre" ||
    code === "core_aux_avoir"
  );
}

/** Core frames drill conjugation only — Line 2 clitic rewrite is omitted. */
export function frameRequiresLine2(code: SyntacticFrameMetadata["code"] | string): boolean {
  return !isCoreConjugationFrame(code);
}

export function isLocativeIntransitiveFrame(
  code: SyntacticFrameMetadata["code"] | string
): boolean {
  return (
    code === "labile_intransitive" ||
    code === "standard_intransitive" ||
    code === "core_etre" ||
    code === "core_aux_etre"
  );
}

/** Frames whose complement is a direct object NP (including Line-1-only core drills). */
export function isDirectObjectFrame(code: SyntacticFrameMetadata["code"] | string): boolean {
  return (
    code === "labile_transitive" ||
    code === "standard_transitive" ||
    code === "core_avoir" ||
    code === "core_aux_avoir"
  );
}

/** Transitive frames that still grade a Line 2 object-pronoun rewrite. */
export function isPronounRewriteDirectObjectFrame(
  code: SyntacticFrameMetadata["code"] | string
): boolean {
  return code === "labile_transitive" || code === "standard_transitive";
}

/** Verb + à + person, rewritten with lui / leur (not le/la/y). */
export function isIndirectObjectFrame(
  code: SyntacticFrameMetadata["code"] | string
): boolean {
  return code === "standard_indirect";
}

export function getVerbMeta(node: NodeRecord): VerbMetadata {
  const m = node.metadata as Partial<VerbMetadata>;
  return {
    valency: Array.isArray(m.valency) ? m.valency : [],
    aux_intransitive: m.aux_intransitive,
    aux_transitive: m.aux_transitive,
    aux_reflexive: m.aux_reflexive,
    prepositions: Array.isArray(m.prepositions) ? m.prepositions : [],
    required_object_tags: Array.isArray(m.required_object_tags) ? m.required_object_tags : [],
    required_location_tags: Array.isArray(m.required_location_tags) ? m.required_location_tags : [],
    past_participle: m.past_participle,
    elision: Boolean(m.elision),
    gloss: m.gloss,
    forbids_partitive_object: Boolean(m.forbids_partitive_object),
    forbids_passive: Boolean(m.forbids_passive),
  };
}

export function getNounMeta(node: NodeRecord): NounMetadata {
  const m = node.metadata as Partial<NounMetadata>;
  return {
    gender: m.gender === "F" ? "F" : "M",
    number: m.number === "pl" ? "pl" : "sg",
    elision: Boolean(m.elision),
    semantic_tags: Array.isArray(m.semantic_tags) ? m.semantic_tags : [],
    plural_form: m.plural_form,
    gloss: m.gloss,
    countability: m.countability === "mass" ? "mass" : m.countability === "countable" ? "countable" : undefined,
    partitive_ok: typeof m.partitive_ok === "boolean" ? m.partitive_ok : undefined,
    locative_ok: typeof m.locative_ok === "boolean" ? m.locative_ok : undefined,
    locative_prepositions: Array.isArray(m.locative_prepositions)
      ? m.locative_prepositions.filter((p): p is string => typeof p === "string")
      : undefined,
    preferred_locative_prep:
      typeof m.preferred_locative_prep === "string" ? m.preferred_locative_prep : undefined,
    takes_article: m.takes_article !== false,
  };
}

export function getSubjectMeta(node: NodeRecord): SubjectMetadata {
  const m = node.metadata as Partial<SubjectMetadata>;
  return {
    gender: m.gender === "F" ? "F" : "M",
    number: m.number === "pl" ? "pl" : "sg",
    person: (m.person === 1 || m.person === 2 || m.person === 3 ? m.person : 3) as 1 | 2 | 3,
    pronoun: m.pronoun ?? "il",
    animate: m.animate ?? true,
    imperative_allowed: Boolean(m.imperative_allowed),
    impersonal_only: Boolean(m.impersonal_only),
  };
}

/**
 * Clause forms that cannot host infinitif passé.
 * That mood is drilled as « Après avoir/être… », which is not a fit for
 * questions, clefts, dummy-il, passive, negation, or relatives.
 */
const CLAUSES_BAN_INFINITIF_PASSE: ReadonlySet<ClauseFormMetadata["code"]> = new Set([
  "interrogative",
  "impersonal",
  "emphatic",
  "passive",
  "negative",
  "subordinated",
]);

/**
 * Stage 1 pruning: filters Tenses & Moods based on Roll 0 (Clause Form).
 */
export function pruneTensesForClause(
  tenses: NodeRecord[],
  clauseForm: NodeRecord,
  combinationBans?: CombinationBanRecord[]
): { survivors: NodeRecord[]; prunedReasons: string[] } {
  const clauseCode = getClauseCode(clauseForm);
  const prunedReasons: string[] = [];

  if (clauseCode === "imperative") {
    const survivors = tenses.filter((t) => getTenseCode(t) === "imperatif_present");
    prunedReasons.push("Imperative clause restricts tense/mood to impératif présent");
    return { survivors, prunedReasons };
  }

  let survivors = tenses.filter((t) => getTenseCode(t) !== "imperatif_present");
  if (survivors.length < tenses.length) {
    prunedReasons.push("Non-imperative clause pruned impératif présent");
  }

  if (CLAUSES_BAN_INFINITIF_PASSE.has(clauseCode)) {
    const before = survivors.length;
    survivors = survivors.filter((t) => getTenseCode(t) !== "infinitif_passe");
    if (survivors.length < before) {
      prunedReasons.push(`${clauseForm.lemma} clause pruned infinitif passé`);
    }
  }

  // Passive + futur proche (va être acheté / va en être acheté…) is vanishingly rare
  // in real usage and a poor A2–B1 drill — ban it at roll time (issue #38).
  if (clauseCode === "passive") {
    const before = survivors.length;
    survivors = survivors.filter((t) => getTenseCode(t) !== "futur_proche");
    if (survivors.length < before) {
      prunedReasons.push("Passive clause pruned futur proche");
    }
  }

  if (combinationBans?.length) {
    const before = survivors.length;
    survivors = survivors.filter(
      (t) => !isClauseTenseBanned(clauseCode, getTenseCode(t), combinationBans)
    );
    if (survivors.length < before) {
      prunedReasons.push(
        `Manual combination bans pruned ${before - survivors.length} clause×tense pair(s)`
      );
    }
  }

  return { survivors, prunedReasons };
}

/**
 * Checks whether a specific verb supports a given syntactic frame and clause form.
 */
export function isVerbCompatibleWithFrame(
  verb: NodeRecord,
  frameCode: SyntacticFrameMetadata["code"],
  clauseCode: ClauseFormMetadata["code"]
): boolean {
  const meta = getVerbMeta(verb);
  const hasIntransMotion = meta.valency.includes("intransitive_motion");
  const hasTransDirect = meta.valency.includes("transitive_direct");
  const hasTransIndirect = meta.valency.includes("transitive_indirect");
  const hasReflexive = meta.valency.includes("reflexive");
  const hasImpersonal = meta.valency.includes("impersonal");

  if (clauseCode === "impersonal" && !hasImpersonal) {
    return false;
  }

  if (clauseCode === "passive" && !hasTransDirect) {
    return false;
  }

  // Idiomatic transitive senses (passer des vacances) never take Passive + par-agent.
  if (clauseCode === "passive" && meta.forbids_passive) {
    return false;
  }

  switch (frameCode) {
    case "core_etre":
      return verb.node_id === "verb_etre" || verb.lemma === "être";
    case "core_avoir":
      return verb.node_id === "verb_avoir" || verb.lemma === "avoir";
    case "core_aux_etre":
      return (
        hasIntransMotion &&
        meta.aux_intransitive === "être" &&
        verb.lemma !== "être" &&
        verb.lemma !== "avoir"
      );
    case "core_aux_avoir":
      return (
        hasTransDirect &&
        (meta.aux_transitive ?? "avoir") === "avoir" &&
        verb.lemma !== "être" &&
        verb.lemma !== "avoir"
      );
    case "labile_intransitive":
      return hasIntransMotion && hasTransDirect && meta.aux_intransitive === "être";
    case "labile_transitive":
      return hasIntransMotion && hasTransDirect && meta.aux_transitive === "avoir";
    case "reflexive_preposition":
      return hasReflexive && meta.prepositions.length > 0;
    case "standard_transitive":
      return hasTransDirect && verb.lemma !== "avoir";
    case "standard_intransitive":
      return hasIntransMotion && meta.aux_intransitive === "être";
    case "standard_indirect":
      return hasTransIndirect && meta.prepositions.includes("à");
    default:
      return false;
  }
}

/**
 * Returns nouns semantically compatible with the rolled verb + frame.
 * Direct-object frames require object tags (no silent fall-back to location tags
 * or to the full lexicon). Locative intransitive frames use location tags.
 */
export function getCompatibleNouns(
  nouns: NodeRecord[],
  verb: NodeRecord,
  frameCode: SyntacticFrameMetadata["code"]
): NodeRecord[] {
  const meta = getVerbMeta(verb);
  const requiredTags = isLocativeIntransitiveFrame(frameCode)
    ? meta.required_location_tags && meta.required_location_tags.length > 0
      ? meta.required_location_tags
      : meta.required_object_tags ?? []
    : meta.required_object_tags ?? [];

  if (requiredTags.length === 0) {
    // No tag allowlist on a COD frame ⇒ nothing is known-safe (do not return all nouns).
    return isDirectObjectFrame(frameCode) || isLocativeIntransitiveFrame(frameCode) ? [] : nouns;
  }

  const matched = nouns.filter((n) => {
    const tags = getNounMeta(n).semantic_tags;
    return tags.some((tag) => requiredTags.includes(tag));
  });

  return matched;
}

export function filterAdaptiveBlockedNouns(
  nouns: NodeRecord[],
  verb: NodeRecord,
  frameCode: SyntacticFrameMetadata["code"],
  adaptiveRules?: AdaptiveRollRuleRecord[],
  combinationBans?: CombinationBanRecord[]
): NodeRecord[] {
  if (!adaptiveRules?.length && !combinationBans?.length) return nouns;
  return nouns.filter((noun) => {
    if (adaptiveRuleApplies(adaptiveRules, frameCode, verb.node_id, noun.node_id)) {
      return false;
    }
    if (
      isVerbNounFrameBanned(
        frameCode,
        verb.node_id,
        noun.node_id,
        combinationBans
      )
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Stage 2 pruning: filters Syntactic Frames based on Roll 0 (Clause Form) + downstream verb feasibility.
 */
export function pruneFramesForClause(
  frames: NodeRecord[],
  clauseForm: NodeRecord,
  enabledVerbs: NodeRecord[],
  enabledNouns: NodeRecord[],
  adaptiveRules?: AdaptiveRollRuleRecord[],
  combinationBans?: CombinationBanRecord[]
): { survivors: NodeRecord[]; prunedReasons: string[] } {
  const clauseCode = getClauseCode(clauseForm);
  const prunedReasons: string[] = [];

  let survivors = [...frames];

  if (clauseCode === "passive") {
    survivors = survivors.filter((f) => {
      const code = getFrameCode(f);
      return code === "labile_transitive" || code === "standard_transitive";
    });
    prunedReasons.push("Passive voice pruned intransitive & reflexive frames");
  } else if (clauseCode === "impersonal") {
    survivors = survivors.filter((f) => getFrameCode(f) === "standard_intransitive");
    prunedReasons.push("Impersonal clause restricted syntactic frame to intransitive");
  } else if (clauseCode === "imperative") {
    const before = survivors.length;
    survivors = survivors.filter((f) => !isCoreConjugationFrame(getFrameCode(f)));
    if (survivors.length < before) {
      prunedReasons.push("Imperative clause pruned core conjugation frames");
    }
  }

  // Lookahead feasibility pruning: remove frames with 0 compatible verbs (that have >=1 compatible noun)
  const feasible = survivors.filter((frame) => {
    const fCode = getFrameCode(frame);
    return enabledVerbs.some((verb) => {
      if (!isVerbCompatibleWithFrame(verb, fCode, clauseCode)) return false;
      if (isClauseVerbBanned(clauseCode, verb.node_id, combinationBans)) return false;
      const nouns = filterAdaptiveBlockedNouns(
        getCompatibleNouns(enabledNouns, verb, fCode),
        verb,
        fCode,
        adaptiveRules,
        combinationBans
      );
      if (!isLocativeIntransitiveFrame(fCode)) return nouns.length > 0;
      return nouns.some((n) => isLocativePairAllowed(verb, n));
    });
  });

  if (feasible.length < survivors.length) {
    prunedReasons.push(
      `Lookahead pruned ${survivors.length - feasible.length} frame(s) with no active compatible verbs/nouns`
    );
  }

  return { survivors: feasible, prunedReasons };
}

/**
 * Stage 3 pruning: filters Verbs based on Roll 0 + Roll 2 + noun availability.
 */
export function pruneVerbsForFrame(
  verbs: NodeRecord[],
  frame: NodeRecord,
  clauseForm: NodeRecord,
  enabledNouns: NodeRecord[],
  adaptiveRules?: AdaptiveRollRuleRecord[],
  combinationBans?: CombinationBanRecord[]
): { survivors: NodeRecord[]; prunedReasons: string[] } {
  const frameCode = getFrameCode(frame);
  const clauseCode = getClauseCode(clauseForm);
  const prunedReasons: string[] = [];

  const compatible = verbs.filter((v) => {
    if (!isVerbCompatibleWithFrame(v, frameCode, clauseCode)) return false;
    if (isClauseVerbBanned(clauseCode, v.node_id, combinationBans)) return false;
    const nouns = filterAdaptiveBlockedNouns(
      getCompatibleNouns(enabledNouns, v, frameCode),
      v,
      frameCode,
      adaptiveRules,
      combinationBans
    );
    if (!isLocativeIntransitiveFrame(frameCode)) return nouns.length > 0;
    // Avoid selecting verbs whose only tag matches are banned locative pairs.
    return nouns.some((n) => isLocativePairAllowed(v, n));
  });

  const clauseVerbBanned = verbs.filter(
    (v) =>
      isVerbCompatibleWithFrame(v, frameCode, clauseCode) &&
      isClauseVerbBanned(clauseCode, v.node_id, combinationBans)
  ).length;
  prunedReasons.push(
    `Filtered ${verbs.length} active verbs to ${compatible.length} matching ${frame.lemma} (${clauseForm.lemma})`
  );
  if (clauseVerbBanned > 0) {
    prunedReasons.push(
      `Manual/system clause×verb bans pruned ${clauseVerbBanned} verb(s) for ${clauseForm.lemma}`
    );
  }

  return { survivors: compatible, prunedReasons };
}

/**
 * Stage 5 pruning: filters Subjects based on Roll 0 (Clause Form).
 */
export function pruneSubjectsForClause(
  subjects: NodeRecord[],
  clauseForm: NodeRecord
): { survivors: NodeRecord[]; prunedReasons: string[] } {
  const clauseCode = getClauseCode(clauseForm);
  const prunedReasons: string[] = [];

  if (clauseCode === "imperative") {
    const survivors = subjects.filter((s) => getSubjectMeta(s).imperative_allowed);
    prunedReasons.push("Imperative clause restricted subject to tu / nous / vous");
    return { survivors, prunedReasons };
  }

  if (clauseCode === "impersonal") {
    const survivors = subjects.filter((s) => getSubjectMeta(s).impersonal_only);
    prunedReasons.push("Impersonal clause restricted subject to dummy il");
    return { survivors, prunedReasons };
  }

  const survivors = subjects.filter((s) => !getSubjectMeta(s).impersonal_only);
  prunedReasons.push("Excluded impersonal-only subject");
  return { survivors, prunedReasons };
}

/**
 * Builds the natural French noun phrase with proper article contraction & elision.
 */
export function formatFrenchComplement(params: {
  noun: NodeRecord;
  preposition: string | null;
  determinerMode: "definite" | "indefinite" | "indefinite_partitive" | "none";
  determinerNode?: NodeRecord | null;
  /** When true, rolled des/du/de la/de l' surface as de/d' (article of negation). */
  negative?: boolean;
}): { determinerSurface: string | null; complementPhrase: string } {
  const meta = getNounMeta(params.noun);
  const nounSurface = params.noun.lemma;
  const prep = params.preposition;

  if (params.determinerMode === "none") {
    return {
      determinerSurface: null,
      complementPhrase: prep ? `${prep} ${nounSurface}` : nounSurface,
    };
  }

  const detMeta = params.determinerNode?.metadata as Partial<DeterminerMetadata> | undefined;

  let article: string;
  if (params.determinerMode === "indefinite") {
    if (meta.number === "pl") {
      article = "des";
    } else if (meta.gender === "F") {
      article = "une";
    } else {
      article = "un";
    }
  } else if (params.determinerMode === "indefinite_partitive") {
    if (meta.number === "pl") {
      article = "des";
    } else if (meta.elision) {
      article = "de l'";
    } else if (meta.gender === "F") {
      article = "de la";
    } else {
      article = "du";
    }
  } else {
    // Definite (or possessive/demonstrative if provided)
    const forms = detMeta?.forms;
    if (forms) {
      if (meta.number === "pl") article = forms.pl;
      else if (meta.elision && forms.elided_sg) article = forms.elided_sg;
      else if (meta.gender === "F") article = forms.f_sg;
      else article = forms.m_sg;
    } else {
      if (meta.number === "pl") article = "les";
      else if (meta.elision) article = "l'";
      else if (meta.gender === "F") article = "la";
      else article = "le";
    }
  }

  // After ne … pas, indefinite/partitive des/du/de la/de l' roll to de/d'.
  if (
    params.negative &&
    !prep &&
    (params.determinerMode === "indefinite" || params.determinerMode === "indefinite_partitive") &&
    /^(des|du|de la|de l['’])$/i.test(article)
  ) {
    article = meta.elision ? "d'" : "de";
  }

  const joinArticleNoun = (art: string, n: string) =>
    art.endsWith("'") ? `${art}${n}` : `${art} ${n}`;

  if (!prep) {
    return {
      determinerSurface: article,
      complementPhrase: joinArticleNoun(article, nounSurface),
    };
  }

  // Handle French contractions: à + le = au, à + les = aux, de + le = du, de + les = des
  if (prep === "à" && article === "le") {
    return { determinerSurface: "au", complementPhrase: `au ${nounSurface}` };
  }
  if (prep === "à" && article === "les") {
    return { determinerSurface: "aux", complementPhrase: `aux ${nounSurface}` };
  }
  if (prep === "de" && article === "le") {
    return { determinerSurface: "du", complementPhrase: `du ${nounSurface}` };
  }
  if (prep === "de" && article === "les") {
    return { determinerSurface: "des", complementPhrase: `des ${nounSurface}` };
  }
  if (prep === "de" && article === "l'") {
    return { determinerSurface: "de l'", complementPhrase: `de l'${nounSurface}` };
  }

  return {
    determinerSurface: article,
    complementPhrase: `${prep} ${joinArticleNoun(article, nounSurface)}`,
  };
}

/**
 * Determines expected target clitics for Line 2 transformation.
 */
export function computeTargetClitics(params: {
  frameCode: SyntacticFrameMetadata["code"];
  preposition: string | null;
  determinerMode: "definite" | "indefinite" | "indefinite_partitive" | "none";
  noun: NodeRecord | null;
}): string[] {
  const { frameCode, preposition, determinerMode, noun } = params;
  const clitics: string[] = [];

  if (isCoreConjugationFrame(frameCode)) {
    return clitics;
  }

  if (frameCode === "reflexive_preposition") {
    clitics.push("se");
    if (preposition === "de") clitics.push("en");
    else clitics.push("y");
    return clitics;
  }

  if (isPronounRewriteDirectObjectFrame(frameCode)) {
    if (determinerMode === "indefinite_partitive" || determinerMode === "indefinite") {
      clitics.push("en");
    } else if (noun) {
      const m = getNounMeta(noun);
      if (m.number === "pl") clitics.push("les");
      else if (m.gender === "F") clitics.push("la");
      else clitics.push("le");
    }
    return clitics;
  }

  if (isIndirectObjectFrame(frameCode)) {
    if (noun) {
      clitics.push(getNounMeta(noun).number === "pl" ? "leur" : "lui");
    }
    return clitics;
  }

  // Intransitive motion with preposition
  if (preposition === "de") {
    clitics.push("en");
  } else if (preposition) {
    clitics.push("y");
  }
  return clitics;
}
