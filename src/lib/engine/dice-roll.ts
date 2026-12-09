import crypto from "crypto";
import type {
  AdaptiveRollRuleRecord,
  CombinationBanRecord,
  EngineConfigRecord,
  NodeRecord,
  RollResult,
  StageAudit,
} from "@/lib/types";
import {
  computeTargetClitics,
  formatFrenchComplement,
  filterAdaptiveBlockedNouns,
  getClauseCode,
  getCompatibleNouns,
  getFrameCode,
  getNounMeta,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
  isCompoundTense,
  isCoreConjugationFrame,
  isDirectObjectFrame,
  isIndirectObjectFrame,
  isLocativeIntransitiveFrame,
  pruneFramesForClause,
  pruneSubjectsForClause,
  pruneTensesForClause,
  pruneVerbsForFrame,
} from "./constraints";
import {
  computeCandidateProbabilities,
  ENGINE_WEIGHTING_MODE,
  weightedSample,
} from "./weighting";
import {
  isLocativePairAllowed,
  resolveLocativePreposition,
  resolveTransitiveDeterminerMode,
} from "./naturalness";

export interface DiceRollOptions {
  adaptiveRules?: AdaptiveRollRuleRecord[];
  combinationBans?: CombinationBanRecord[];
  rng?: () => number;
  forceClauseNodeId?: string;
  forceTenseNodeId?: string;
  forceFrameNodeId?: string;
  forceVerbNodeId?: string;
  forceNounNodeId?: string;
  forceSubjectNodeId?: string;
  forceAdverbNodeId?: string;
  forceDeterminerMode?: "definite" | "indefinite" | "indefinite_partitive";
}

/**
 * Executes the 6-stage weighted dependency roll with deterministic constraint pruning.
 *
 * Stage 0: Clause Form / Transformation
 * Stage 1: Tense & Mood
 * Stage 2: Syntactic Frame
 * Stage 3: Verb (locks auxiliary + preposition glue)
 * Stage 4: Complement, Article & Modifiers (semantic tag matching + definite vs un/une vs attested partitive)
 * Stage 5: Subject ([M/F] x [Sg/Pl] matching Roll 0 constraints)
 */
export function executeSixStageRoll(
  allNodes: NodeRecord[],
  config: EngineConfigRecord,
  options?: DiceRollOptions
): RollResult {
  const rng = options?.rng ?? Math.random;
  const adaptiveRules = options?.adaptiveRules ?? [];
  const combinationBans = options?.combinationBans ?? [];
  const guardrails = {
    floorPct: config.dynamic_floor_pct,
    ceilingPct: config.dynamic_ceiling_pct,
  };

  const activeByCategory = (cat: NodeRecord["category"]) =>
    allNodes.filter((n) => n.category === cat && n.config.enabled);

  const enabledClauses = activeByCategory("clause_form");
  const enabledTenses = activeByCategory("tense_mood");
  const enabledFrames = activeByCategory("syntactic_frame");
  const enabledVerbs = activeByCategory("verb");
  const enabledNouns = activeByCategory("noun");
  const enabledSubjects = activeByCategory("subject");
  const enabledAdverbs = activeByCategory("adverb");
  const enabledAdjectives = activeByCategory("adjective");
  const enabledDeterminers = activeByCategory("determiner");
  const enabledPronouns = activeByCategory("pronoun");

  const stageAudits: StageAudit[] = [];

  // =========================================================================
  // ROLL 0: Clause Form / Transformation (with feasibility lookahead!)
  // =========================================================================
  const feasibleClauses = enabledClauses.filter((clause) => {
    const t = pruneTensesForClause(enabledTenses, clause, combinationBans).survivors;
    if (t.length === 0) return false;
    const f = pruneFramesForClause(
      enabledFrames,
      clause,
      enabledVerbs,
      enabledNouns,
      adaptiveRules,
      combinationBans
    ).survivors;
    if (f.length === 0) return false;
    const s = pruneSubjectsForClause(enabledSubjects, clause).survivors;
    return s.length > 0;
  });

  if (feasibleClauses.length === 0) {
    throw new Error(
      "No feasible clause forms exist given the currently enabled tenses, frames, verbs, nouns, and subjects. Enable more nodes in Grammar."
    );
  }

  let clauseForm: NodeRecord;
  let clauseProb = 1;
  if (options?.forceClauseNodeId) {
    const forced = feasibleClauses.find((c) => c.node_id === options.forceClauseNodeId);
    if (!forced) {
      throw new Error(`Forced clause form '${options.forceClauseNodeId}' is disabled or infeasible.`);
    }
    clauseForm = forced;
  } else {
    const probs = computeCandidateProbabilities(feasibleClauses, guardrails);
    const sampled = weightedSample(feasibleClauses, probs, rng);
    clauseForm = sampled.item;
    clauseProb = sampled.probability;
  }

  stageAudits.push({
    stage: 0,
    name: "Clause Form / Transformation",
    selected_node_id: clauseForm.node_id,
    selected_label: clauseForm.lemma,
    candidate_count: feasibleClauses.length,
    pruned_reasons:
      feasibleClauses.length < enabledClauses.length
        ? [`Lookahead pruned ${enabledClauses.length - feasibleClauses.length} infeasible clause form(s)`]
        : [],
    effective_probability: Number((clauseProb * 100).toFixed(1)),
  });

  // =========================================================================
  // ROLL 1: Tense & Mood
  // =========================================================================
  const tensePrune = pruneTensesForClause(enabledTenses, clauseForm, combinationBans);
  if (tensePrune.survivors.length === 0) {
    throw new Error(`No compatible tenses enabled for clause form '${clauseForm.lemma}'.`);
  }

  let tenseMood: NodeRecord;
  let tenseProb = 1;
  if (options?.forceTenseNodeId) {
    const forced = tensePrune.survivors.find((t) => t.node_id === options.forceTenseNodeId);
    if (!forced) {
      throw new Error(`Forced tense '${options.forceTenseNodeId}' was pruned by clause form '${clauseForm.lemma}'.`);
    }
    tenseMood = forced;
  } else {
    const probs = computeCandidateProbabilities(tensePrune.survivors, guardrails);
    const sampled = weightedSample(tensePrune.survivors, probs, rng);
    tenseMood = sampled.item;
    tenseProb = sampled.probability;
  }

  stageAudits.push({
    stage: 1,
    name: "Tense & Mood",
    selected_node_id: tenseMood.node_id,
    selected_label: tenseMood.lemma,
    candidate_count: tensePrune.survivors.length,
    pruned_reasons: tensePrune.prunedReasons,
    effective_probability: Number((tenseProb * 100).toFixed(1)),
  });

  // =========================================================================
  // ROLL 2: Syntactic Frame
  // =========================================================================
  const framePrune = pruneFramesForClause(
    enabledFrames,
    clauseForm,
    enabledVerbs,
    enabledNouns,
    adaptiveRules,
    combinationBans
  );
  if (framePrune.survivors.length === 0) {
    throw new Error(`No compatible syntactic frames enabled for clause form '${clauseForm.lemma}'.`);
  }

  let syntacticFrame: NodeRecord;
  let frameProb = 1;
  if (options?.forceFrameNodeId) {
    const forced = framePrune.survivors.find((f) => f.node_id === options.forceFrameNodeId);
    if (!forced) {
      throw new Error(`Forced frame '${options.forceFrameNodeId}' was pruned or lacks compatible verbs.`);
    }
    syntacticFrame = forced;
  } else {
    const probs = computeCandidateProbabilities(framePrune.survivors, guardrails);
    const sampled = weightedSample(framePrune.survivors, probs, rng);
    syntacticFrame = sampled.item;
    frameProb = sampled.probability;
  }

  stageAudits.push({
    stage: 2,
    name: "Syntactic Frame",
    selected_node_id: syntacticFrame.node_id,
    selected_label: syntacticFrame.lemma,
    candidate_count: framePrune.survivors.length,
    pruned_reasons: framePrune.prunedReasons,
    effective_probability: Number((frameProb * 100).toFixed(1)),
  });

  // =========================================================================
  // ROLL 3: Verb (locks auxiliary & preposition glue)
  // =========================================================================
  const verbPrune = pruneVerbsForFrame(
    enabledVerbs,
    syntacticFrame,
    clauseForm,
    enabledNouns,
    adaptiveRules,
    combinationBans
  );
  if (verbPrune.survivors.length === 0) {
    throw new Error(`No compatible verbs enabled for frame '${syntacticFrame.lemma}'.`);
  }

  let verb: NodeRecord;
  let verbProb = 1;
  if (options?.forceVerbNodeId) {
    const forced = verbPrune.survivors.find((v) => v.node_id === options.forceVerbNodeId);
    if (!forced) {
      throw new Error(`Forced verb '${options.forceVerbNodeId}' is incompatible with frame '${syntacticFrame.lemma}'.`);
    }
    verb = forced;
  } else {
    const probs = computeCandidateProbabilities(verbPrune.survivors, guardrails);
    const sampled = weightedSample(verbPrune.survivors, probs, rng);
    verb = sampled.item;
    verbProb = sampled.probability;
  }

  const frameCode = getFrameCode(syntacticFrame);
  const clauseCode = getClauseCode(clauseForm);
  const tenseCode = getTenseCode(tenseMood);
  const verbMeta = getVerbMeta(verb);

  // Lock auxiliary
  let lockedAuxiliary: "être" | "avoir";
  if (clauseCode === "passive") {
    lockedAuxiliary = "être";
  } else if (frameCode === "core_etre") {
    lockedAuxiliary = isCompoundTense(tenseCode) ? "avoir" : "être";
  } else if (frameCode === "core_aux_etre") {
    lockedAuxiliary = "être";
  } else if (isDirectObjectFrame(frameCode) || isIndirectObjectFrame(frameCode)) {
    lockedAuxiliary = verbMeta.aux_transitive ?? "avoir";
  } else if (frameCode === "reflexive_preposition") {
    lockedAuxiliary = "être";
  } else {
    lockedAuxiliary = verbMeta.aux_intransitive ?? "être";
  }

  // Lock preposition glue. Locative PPs wait for the noun so we do not lock
  // "dans" onto marches / hôtel before Stage 4.
  let lockedPreposition: string | null = null;
  if (isDirectObjectFrame(frameCode)) {
    lockedPreposition = null;
  } else if (isIndirectObjectFrame(frameCode)) {
    lockedPreposition = "à";
  } else if (frameCode === "reflexive_preposition" && verbMeta.prepositions.length > 0) {
    const prepIdx = Math.floor(rng() * verbMeta.prepositions.length);
    lockedPreposition = verbMeta.prepositions[prepIdx] ?? verbMeta.prepositions[0];
  }

  stageAudits.push({
    stage: 3,
    name: "Verb (Auxiliary & Preposition Lock)",
    selected_node_id: verb.node_id,
    selected_label: `${verb.lemma} [aux: ${lockedAuxiliary}${lockedPreposition ? `, prep: ${lockedPreposition}` : ""}]`,
    candidate_count: verbPrune.survivors.length,
    pruned_reasons: verbPrune.prunedReasons,
    effective_probability: Number((verbProb * 100).toFixed(1)),
  });

  // =========================================================================
  // ROLL 4: Complement, Article & Modifiers
  // =========================================================================
  const isIntransitiveLocative = isLocativeIntransitiveFrame(frameCode);
  const compatibleNouns = filterAdaptiveBlockedNouns(
    getCompatibleNouns(enabledNouns, verb, frameCode).filter((n) =>
      isIntransitiveLocative ? isLocativePairAllowed(verb, n) : true
    ),
    verb,
    frameCode,
    adaptiveRules,
    combinationBans
  );
  // Never fall back to the full lexicon — that is how odd CODs (passer une clé…) leaked in.
  if (compatibleNouns.length === 0) {
    throw new Error(
      `No compatible complement nouns for '${verb.lemma}' on frame '${frameCode}'.`
    );
  }
  const nounPool = compatibleNouns;
  let complementNoun: NodeRecord;
  let sampledNounProbability = 1;
  if (options?.forceNounNodeId) {
    // Force may intentionally pin edge-case nouns in tests; random rolls never leave nounPool.
    const forcedNoun =
      nounPool.find((n) => n.node_id === options.forceNounNodeId) ??
      enabledNouns.find((n) => n.node_id === options.forceNounNodeId);
    if (!forcedNoun) {
      throw new Error(`Forced noun '${options.forceNounNodeId}' is not in the enabled lexicon.`);
    }
    complementNoun = forcedNoun;
  } else {
    const nounProbs = computeCandidateProbabilities(nounPool, guardrails);
    const sampledNoun = weightedSample(nounPool, nounProbs, rng);
    complementNoun = sampledNoun.item;
    sampledNounProbability = sampledNoun.probability;
  }

  if (isIntransitiveLocative) {
    lockedPreposition = resolveLocativePreposition({
      verb,
      noun: complementNoun,
      rng,
    });
    const verbAudit = stageAudits.find((s) => s.stage === 3);
    if (verbAudit) {
      verbAudit.selected_label = `${verb.lemma} [aux: ${lockedAuxiliary}, prep: ${lockedPreposition}]`;
    }
  }

  // Transitive frames: definite (le/la → agreement) vs en-triggering (un/une or attested partitive).
  // Countable CODs never receive partitive du/de la (descendre du dictionnaire is unnatural).
  let determinerMode: "definite" | "indefinite" | "indefinite_partitive" | "none" = "definite";
  let chosenDeterminerNode: NodeRecord | null = null;

  const definiteDets = enabledDeterminers.filter((d) => Boolean(d.metadata.triggers_agreement));
  const partitiveDets = enabledDeterminers.filter((d) => Boolean(d.metadata.triggers_en));

  if (isIndirectObjectFrame(frameCode)) {
    const takesArticle = getNounMeta(complementNoun).takes_article !== false;
    determinerMode = takesArticle ? "definite" : "none";
    chosenDeterminerNode = takesArticle ? (definiteDets[0] ?? null) : null;
  } else if (isDirectObjectFrame(frameCode)) {
    const defWeight = definiteDets.reduce((s, d) => s + d.config.dynamic_weight, 0);
    const partWeight = partitiveDets.reduce((s, d) => s + d.config.dynamic_weight, 0);
    const total = defWeight + partWeight;
    const pDefinite = total > 0 ? defWeight / total : 0.6;
    let wantEnTrigger = !(rng() < pDefinite || partitiveDets.length === 0);
    if (options?.forceDeterminerMode === "definite") wantEnTrigger = false;
    if (
      options?.forceDeterminerMode === "indefinite" ||
      options?.forceDeterminerMode === "indefinite_partitive"
    ) {
      wantEnTrigger = true;
    }

    determinerMode = resolveTransitiveDeterminerMode({
      wantEnTrigger,
      verb,
      noun: complementNoun,
      frameCode,
    });
    if (options?.forceDeterminerMode === "indefinite") {
      determinerMode = "indefinite";
    }

    if (determinerMode === "definite") {
      chosenDeterminerNode =
        definiteDets.length > 0
          ? weightedSample(
              definiteDets,
              computeCandidateProbabilities(definiteDets, guardrails),
              rng
            ).item
          : null;
    } else {
      chosenDeterminerNode = partitiveDets[0] ?? null;
    }
  } else {
    determinerMode = "definite";
    chosenDeterminerNode = definiteDets[0] ?? null;
  }

  const formattedComplement = formatFrenchComplement({
    noun: complementNoun,
    preposition: lockedPreposition,
    determinerMode,
    determinerNode: chosenDeterminerNode,
    negative: clauseCode === "negative",
  });

  // Optional adverb (~40% chance if enabled)
  let modifierAdverb: NodeRecord | null = null;
  if (options?.forceAdverbNodeId) {
    const forced = enabledAdverbs.find((adv) => adv.node_id === options.forceAdverbNodeId);
    if (!forced) {
      throw new Error(`Forced adverb '${options.forceAdverbNodeId}' is not enabled.`);
    }
    modifierAdverb = forced;
  } else if (
    !isCoreConjugationFrame(frameCode) &&
    enabledAdverbs.length > 0 &&
    rng() < 0.4
  ) {
    modifierAdverb = weightedSample(
      enabledAdverbs,
      computeCandidateProbabilities(enabledAdverbs, guardrails),
      rng
    ).item;
  }

  // Optional semantically compatible adjective (~30% chance)
  const nounTags = getNounMeta(complementNoun).semantic_tags;
  const matchingAdjs = enabledAdjectives.filter((adj) => {
    if (nounTags.includes("#person")) return false;
    const tags = (adj.metadata.tags as string[] | undefined) ?? [];
    return tags.length === 0 || tags.some((t) => nounTags.includes(t));
  });
  const modifierAdjective =
    !isCoreConjugationFrame(frameCode) && matchingAdjs.length > 0 && rng() < 0.3
      ? weightedSample(
          matchingAdjs,
          computeCandidateProbabilities(matchingAdjs, guardrails),
          rng
        ).item
      : null;

  // Relative / demonstrative pronoun when subordinated or ~20% chance for demonstrative
  let relativeOrDemoPronoun: NodeRecord | null = null;
  if (clauseCode === "subordinated") {
    const relatives = enabledPronouns.filter((p) => p.metadata.subtype === "relatif");
    if (relatives.length > 0) {
      // Pick semantically appropriate relative pronoun if possible
      const preferred =
        lockedPreposition === "de"
          ? relatives.find((r) => r.lemma === "dont")
          : isDirectObjectFrame(frameCode)
          ? relatives.find((r) => r.lemma === "que")
          : relatives.find((r) => r.lemma === "où") ?? relatives[0];
      relativeOrDemoPronoun = preferred ?? relatives[0];
    }
  }

  const targetClitics = computeTargetClitics({
    frameCode,
    preposition: lockedPreposition,
    determinerMode,
    noun: complementNoun,
  });

  stageAudits.push({
    stage: 4,
    name: "Complement, Article & Modifiers",
    selected_node_id: complementNoun.node_id,
    selected_label: `${formattedComplement.complementPhrase} (${
      determinerMode === "indefinite_partitive"
        ? "partitive → en"
        : determinerMode === "indefinite"
          ? "indefinite un/une → en"
          : "definite"
    } | clitics: ${targetClitics.join(" + ") || "none"})`,
    candidate_count: nounPool.length,
    pruned_reasons: [
      `Semantic tag filter retained ${compatibleNouns.length}/${enabledNouns.length} nouns`,
      ...(adaptiveRules.length > 0
        ? [`Adaptive constraints active: ${adaptiveRules.length} exact-pair block(s)`]
        : []),
      ...(combinationBans.length > 0
        ? [`Manual combination bans active: ${combinationBans.length}`]
        : []),
    ],
    effective_probability: Number((sampledNounProbability * 100).toFixed(1)),
  });

  // =========================================================================
  // ROLL 5: Subject ([M/F] x [Sg/Pl] matching Roll 0 constraints)
  // =========================================================================
  const subjectPrune = pruneSubjectsForClause(enabledSubjects, clauseForm);
  if (subjectPrune.survivors.length === 0) {
    throw new Error(`No compatible subjects enabled for clause form '${clauseForm.lemma}'.`);
  }

  const complementLemma = complementNoun.lemma.trim().toLowerCase();
  const distinctSubjects = subjectPrune.survivors.filter(
    (s) => s.lemma.trim().toLowerCase() !== complementLemma
  );
  const subjectPool = distinctSubjects.length > 0 ? distinctSubjects : subjectPrune.survivors;

  let subject: NodeRecord;
  let subjectProb = 1;
  if (options?.forceSubjectNodeId) {
    const forced = subjectPrune.survivors.find((s) => s.node_id === options.forceSubjectNodeId);
    if (!forced) {
      throw new Error(
        `Forced subject '${options.forceSubjectNodeId}' is incompatible with clause form '${clauseForm.lemma}'.`
      );
    }
    subject = forced;
  } else {
    const subjectProbs = computeCandidateProbabilities(subjectPool, guardrails);
    const sampledSubject = weightedSample(subjectPool, subjectProbs, rng);
    subject = sampledSubject.item;
    subjectProb = sampledSubject.probability;
  }
  const subjMeta = getSubjectMeta(subject);

  stageAudits.push({
    stage: 5,
    name: "Subject",
    selected_node_id: subject.node_id,
    selected_label: `${subject.lemma} [${subjMeta.gender}/${subjMeta.number}, ${subjMeta.pronoun}]`,
    candidate_count: subjectPrune.survivors.length,
    pruned_reasons: subjectPrune.prunedReasons,
    effective_probability: Number((subjectProb * 100).toFixed(1)),
  });

  // =========================================================================
  // Derive Active Mechanical Bottleneck Nodes for Targeted Credit Assignment
  // =========================================================================
  const activeMechanics = deriveActiveMechanics({
    clauseCode,
    tenseCode: getTenseCode(tenseMood),
    frameCode,
    verb,
    complementNoun,
    determinerMode,
    subject,
    targetClitics,
  });

  return {
    roll_id: `roll_${crypto.randomUUID().slice(0, 10)}`,
    mode_used: ENGINE_WEIGHTING_MODE,
    clause_form: clauseForm,
    tense_mood: tenseMood,
    syntactic_frame: syntacticFrame,
    verb,
    locked_auxiliary: lockedAuxiliary,
    locked_preposition: lockedPreposition,
    complement_noun: complementNoun,
    determiner_mode: determinerMode,
    determiner_surface: formattedComplement.determinerSurface,
    complement_phrase: formattedComplement.complementPhrase,
    modifier_adverb: modifierAdverb,
    modifier_adjective: modifierAdjective,
    relative_or_demo_pronoun: relativeOrDemoPronoun,
    target_clitics: targetClitics,
    subject,
    active_mechanics: activeMechanics,
    stage_audits: stageAudits,
  };
}

function deriveActiveMechanics(params: {
  clauseCode: string;
  tenseCode: string;
  frameCode: string;
  verb: NodeRecord;
  complementNoun: NodeRecord;
  determinerMode: "definite" | "indefinite" | "indefinite_partitive" | "none";
  subject: NodeRecord;
  targetClitics: string[];
}): string[] {
  const mechanics = new Set<string>();
  const isCompound = isCompoundTense(params.tenseCode);
  const nounMeta = getNounMeta(params.complementNoun);
  const subjMeta = getSubjectMeta(params.subject);
  const verbMeta = getVerbMeta(params.verb);

  if (params.frameCode === "labile_transitive" || params.frameCode === "labile_intransitive") {
    if (isCompound) mechanics.add("aux_eviction");
  }
  if (
    isCompound &&
    (params.frameCode === "core_aux_etre" || params.frameCode === "core_aux_avoir") &&
    verbMeta.valency.includes("intransitive_motion") &&
    verbMeta.valency.includes("transitive_direct")
  ) {
    mechanics.add("aux_eviction");
  }

  if (
    isCompound &&
    (params.frameCode === "labile_transitive" || params.frameCode === "standard_transitive")
  ) {
    if (params.determinerMode === "definite") {
      mechanics.add("direct_object_agreement");
      if (nounMeta.gender === "F" || nounMeta.number === "pl") {
        mechanics.add("fem_plural_agreement");
      }
    } else if (
      params.determinerMode === "indefinite_partitive" ||
      params.determinerMode === "indefinite"
    ) {
      mechanics.add("en_no_agreement");
    }
  }

  if (
    isCompound &&
    isLocativeIntransitiveFrame(params.frameCode) &&
    params.frameCode !== "core_etre" &&
    (subjMeta.gender === "F" || subjMeta.number === "pl")
  ) {
    mechanics.add("fem_plural_agreement");
  }

  if (!isCoreConjugationFrame(params.frameCode)) {
    if (params.frameCode === "reflexive_preposition") {
      mechanics.add("prep_pronoun_mismatch");
      mechanics.add("clitic_order");
      if (isCompound) mechanics.add("reflexive_agreement");
    } else if (
      params.targetClitics.includes("y") ||
      params.targetClitics.includes("en") ||
      params.targetClitics.includes("lui") ||
      params.targetClitics.includes("leur")
    ) {
      mechanics.add("prep_pronoun_mismatch");
    }

    if (params.targetClitics.length >= 2) {
      mechanics.add("clitic_order");
    }

    if (params.clauseCode === "imperative") {
      mechanics.add("imperative_clitic_order");
    }
  }
  if (params.clauseCode === "passive") {
    mechanics.add("passive_agreement");
  }
  if (params.clauseCode === "negative") {
    mechanics.add("negation_framing");
  }
  if (params.clauseCode === "subordinated") {
    mechanics.add("relative_pronoun_choice");
  }
  if (verbMeta.elision || nounMeta.elision || params.targetClitics.includes("se")) {
    mechanics.add("elision_liaison");
  }

  return Array.from(mechanics);
}
