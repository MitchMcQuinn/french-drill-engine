import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { diffFrenchWords } from "@/lib/diff";
import {
  analyzeDrillSubmission,
  analyzeLineMatch,
  applyMechanicalGuards,
  formatGradeFeedback,
  isAuxiliaryToken,
  rewriteLineNumberLabels,
  stripAppMechanicsFromFeedback,
  subjectAliasFromLemma,
} from "@/lib/grade-match";
import { gradeDrillResponse } from "@/lib/llm/grader";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

const CLAIRE_SOPHIE = subjectAliasFromLemma("Claire et Sophie", "elles");
const ETUDIANTS = subjectAliasFromLemma("Les étudiants", "ils");
const MARIE = subjectAliasFromLemma("Marie", "elle");
const JE = subjectAliasFromLemma("Je", "je");
const IL = subjectAliasFromLemma("Il", "il");

const SCREENSHOT = {
  canonicalLine1: "Claire et Sophie ont immédiatement monté les cartons.",
  userLine1: "Claire et Sophie ont monté immédiatement les cartons.",
  canonicalLine2: "Claire et Sophie les ont immédiatement montés.",
  userLine2: "Elles les ont montés immédiatement.",
};

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function screenshotRoll(): RollResult {
  return {
    roll_id: "test-elles-grading",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_standard_transitive"),
    verb: node("verb_monter"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_cartons"),
    determiner_mode: "definite",
    determiner_surface: "les",
    complement_phrase: "les cartons",
    modifier_adverb: node("adv_immediatement"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["les"],
    subject: node("subj_claire_et_sophie"),
    active_mechanics: ["direct_object_agreement", "fem_plural_agreement"],
    stage_audits: [],
  };
}

function screenshotPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "monter — Passé composé • Standard Transitive",
    line1_prompt: "Claire et Sophie _______ les cartons immédiatement.",
    line2_instruction: "Remplacez le sujet et « les cartons » par des pronoms (elles + les).",
    context_hint: "",
    expected_line1_canonical: SCREENSHOT.canonicalLine1,
    expected_line2_canonical: SCREENSHOT.canonicalLine2,
  };
}

describe("Mechanical French drill matching (subject pronouns + word order)", () => {
  it("does not mark L1 fully correct when the adverb follows the participle", () => {
    const match = analyzeLineMatch(
      SCREENSHOT.userLine1,
      SCREENSHOT.canonicalLine1,
      CLAIRE_SOPHIE,
      { allowPartial: true }
    );
    expect(match.equivalent).toBe(false);
    expect(match.orderMismatch).toBe(true);
    expect(match.adverbParticipleOrderMismatch).toBe(true);
  });

  it("accepts Elles for Claire et Sophie but still flags L2 adverb/participle order", () => {
    const match = analyzeLineMatch(
      SCREENSHOT.userLine2,
      SCREENSHOT.canonicalLine2,
      CLAIRE_SOPHIE
    );
    expect(match.subjectPronounAccepted).toBe(true);
    expect(match.orderMismatch).toBe(true);
    expect(match.equivalent).toBe(false);
  });

  it("passes L2 when Elles replaces Claire et Sophie with canonical word order", () => {
    const match = analyzeLineMatch(
      "Elles les ont immédiatement montés.",
      SCREENSHOT.canonicalLine2,
      CLAIRE_SOPHIE
    );
    expect(match.subjectPronounAccepted).toBe(true);
    expect(match.orderMismatch).toBe(false);
    expect(match.equivalent).toBe(true);
  });

  it("rejects a mismatched subject pronoun (ils for Claire et Sophie)", () => {
    const match = analyzeLineMatch(
      "Ils les ont immédiatement montés.",
      SCREENSHOT.canonicalLine2,
      CLAIRE_SOPHIE
    );
    expect(match.subjectPronounAccepted).toBe(false);
    expect(match.equivalent).toBe(false);
  });

  it("accepts ils as a replacement for Les étudiants", () => {
    const match = analyzeLineMatch(
      "Ils les ont immédiatement montés.",
      "Les étudiants les ont immédiatement montés.",
      ETUDIANTS
    );
    expect(match.subjectPronounAccepted).toBe(true);
    expect(match.equivalent).toBe(true);
  });

  it("accepts a Line 1 verb-phrase fill-in when order matches the canonical", () => {
    const match = analyzeLineMatch(
      "ont immédiatement monté",
      SCREENSHOT.canonicalLine1,
      CLAIRE_SOPHIE,
      { allowPartial: true }
    );
    expect(match.equivalent).toBe(true);
    expect(match.orderMismatch).toBe(false);
  });

  it("rejects a Line 1 fill-in whose adverb/participle order is reversed", () => {
    const match = analyzeLineMatch(
      "ont monté immédiatement",
      SCREENSHOT.canonicalLine1,
      CLAIRE_SOPHIE,
      { allowPartial: true }
    );
    expect(match.equivalent).toBe(false);
    expect(match.orderMismatch).toBe(true);
  });

  it("does not pass Line 1 just because the object NP is a substring of the canonical", () => {
    const match = analyzeLineMatch(
      "monté les cartons",
      SCREENSHOT.canonicalLine1,
      CLAIRE_SOPHIE,
      { allowPartial: true }
    );
    expect(match.equivalent).toBe(false);
  });

  it("grades the reported screenshot attempt as L1 FIX / L2 FIX with pronoun credit", () => {
    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line2Correct).toBe(false);
    expect(analysis.line2.subjectPronounAccepted).toBe(true);
    expect(analysis.line1.orderMismatch).toBe(true);
    expect(analysis.line2.orderMismatch).toBe(true);
  });
});

describe("Token diff subject-pronoun alignment", () => {
  const opts = { subjectLemma: "Claire et Sophie", subjectPronoun: "elles" };

  it("does not mark Elles as extra/wrong against Claire et Sophie", () => {
    const tokens = diffFrenchWords(
      "Elles les ont immédiatement montés.",
      SCREENSHOT.canonicalLine2,
      opts
    );
    const elles = tokens.find((t) => /^elles\.?$/i.test(t.text));
    expect(elles).toBeDefined();
    expect(elles?.status).toBe("equal");
    expect(tokens.some((t) => t.status !== "equal" && /claire|sophie/i.test(t.text))).toBe(
      false
    );
  });

  it("still highlights adverb/participle order on the reported L2 attempt", () => {
    const tokens = diffFrenchWords(SCREENSHOT.userLine2, SCREENSHOT.canonicalLine2, opts);
    const elles = tokens.find((t) => /^elles\.?$/i.test(t.text));
    expect(elles?.status).toBe("equal");
    const mismatched = tokens.filter((t) => t.status !== "equal").map((t) => t.text.toLowerCase());
    expect(mismatched.some((t) => t.startsWith("monté"))).toBe(true);
  });

  it("still marks a wrong subject pronoun as extra", () => {
    const tokens = diffFrenchWords(
      "Ils les ont immédiatement montés.",
      SCREENSHOT.canonicalLine2,
      opts
    );
    const ils = tokens.find((t) => /^ils\.?$/i.test(t.text));
    expect(ils?.status).toBe("removed");
  });
});

describe("Mechanical guards vs over-lenient model PASS", () => {
  it("flips a full PASS when adverb/participle order is wrong and keeps pronoun credit in feedback", () => {
    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    const geminiPass: GradeOutput = {
      is_correct: true,
      line1_correct: true,
      line2_correct: true,
      canonical_correction: `${SCREENSHOT.canonicalLine1}  →  ${SCREENSHOT.canonicalLine2}`,
      canonical_line1: SCREENSHOT.canonicalLine1,
      canonical_line2: SCREENSHOT.canonicalLine2,
      feedback_summary:
        "Excellente réponse ! Le passé composé, le choix de l'auxiliaire avoir, l'accord du participe passé avec le pronom COD direct placé avant l'auxiliaire, ainsi que la syntaxe générale sont parfaitement maîtrisés.",
      error_nodes: [],
      mastered_nodes: [
        "clause_declarative",
        "tense_passe_compose",
        "frame_standard_transitive",
        "verb_monter",
        "direct_object_agreement",
        "fem_plural_agreement",
        "noun_cartons",
        "adv_immediatement",
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiPass,
      analysis,
      geminiPass.mastered_nodes,
      screenshotRoll()
    );

    expect(guarded.is_correct).toBe(false);
    expect(guarded.line1_correct).toBe(false);
    expect(guarded.line2_correct).toBe(false);
    expect(guarded.error_nodes).toContain("adv_immediatement");
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/elles/);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/immédiatement|word order|participle/);
  });
});

describe("Fallback grader (no Gemini key)", () => {
  it("grades the reported screenshot attempt without marking it fully correct", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: screenshotRoll(),
        prompt: screenshotPrompt(),
        userLine1: SCREENSHOT.userLine1,
        userLine2: SCREENSHOT.userLine2,
      });
      expect(provider).toBe("fallback");
      expect(data.is_correct).toBe(false);
      expect(data.line1_correct).toBe(false);
      expect(data.line2_correct).toBe(false);
      expect(data.feedback_summary.toLowerCase()).toMatch(/elles/);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });

  it("accepts Elles with canonical order on Line 2 in fallback mode", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data } = await gradeDrillResponse({
        roll: screenshotRoll(),
        prompt: screenshotPrompt(),
        userLine1: SCREENSHOT.canonicalLine1,
        userLine2: "Elles les ont immédiatement montés.",
      });
      expect(data.line1_correct).toBe(true);
      expect(data.line2_correct).toBe(true);
      expect(data.is_correct).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

function coreEtreHotelRoll(): RollResult {
  return {
    roll_id: "test-sont-blank-fill",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_indicatif_present"),
    syntactic_frame: node("frame_core_etre"),
    verb: node("verb_etre"),
    locked_auxiliary: "être",
    locked_preposition: "à",
    complement_noun: node("noun_hotel"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "à l'hôtel",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: node("subj_claire_et_sophie"),
    active_mechanics: [],
    stage_audits: [],
  };
}

function coreEtreGarePasseComposeRoll(): RollResult {
  return {
    roll_id: "test-a-ete-blank-fill",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_core_etre"),
    verb: node("verb_etre"),
    locked_auxiliary: "avoir",
    locked_preposition: "à",
    complement_noun: node("noun_gare"),
    determiner_mode: "definite",
    determiner_surface: "la",
    complement_phrase: "à la gare",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: node("subj_marie"),
    active_mechanics: [],
    stage_audits: [],
  };
}

function coreEtreEscalierFuturProcheRoll(): RollResult {
  return {
    roll_id: "test-ne-vais-pas-etre-blank",
    mode_used: "static",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_futur_proche"),
    syntactic_frame: node("frame_core_etre"),
    verb: node("verb_etre"),
    locked_auxiliary: "être",
    locked_preposition: "dans",
    complement_noun: node("noun_escalier"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "dans l'escalier",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: node("subj_je"),
    active_mechanics: [],
    stage_audits: [],
  };
}

function coreAuxEtreMonterCaveNegativeRoll(): RollResult {
  return {
    roll_id: "test-nest-pas-monte-cave",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_core_aux_etre"),
    verb: node("verb_monter"),
    locked_auxiliary: "être",
    locked_preposition: "dans",
    complement_noun: node("noun_cave"),
    determiner_mode: "definite",
    determiner_surface: "la",
    complement_phrase: "dans la cave",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: node("subj_il"),
    active_mechanics: ["aux_eviction", "negation_framing"],
    stage_audits: [],
  };
}

function venirGareRoll(): RollResult {
  return {
    roll_id: "test-viennent-blank-fill",
    mode_used: "static",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_indicatif_present"),
    syntactic_frame: node("frame_standard_intransitive"),
    verb: node("verb_venir"),
    locked_auxiliary: "être",
    locked_preposition: "de",
    complement_noun: node("noun_gare"),
    determiner_mode: "definite",
    determiner_surface: "la",
    complement_phrase: "de la gare",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_les_etudiants"),
    active_mechanics: [],
    stage_audits: [],
  };
}

/** Screenshot: Marie ne ______ pas ______ son dictionnaire. / n'a pas eu */
function marieAvoirDictionnairePasseComposeRoll(): RollResult {
  return {
    roll_id: "test-na-pas-eu-blank-fill",
    mode_used: "static",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_core_avoir"),
    verb: node("verb_avoir"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_dictionnaire"),
    determiner_mode: "definite",
    determiner_surface: "son",
    complement_phrase: "son dictionnaire",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: node("subj_marie"),
    active_mechanics: ["elision_liaison"],
    stage_audits: [],
  };
}

describe("Line 1 conjugated blank fills", () => {
  it("accepts a one-word être fill that matches the present blank", () => {
    const match = analyzeLineMatch(
      "sont",
      "Claire et Sophie sont à l'hôtel.",
      CLAIRE_SOPHIE,
      { allowPartial: true, roll: coreEtreHotelRoll() }
    );
    expect(match.equivalent).toBe(true);
    expect(match.orderMismatch).toBe(false);
  });

  it("accepts a one-word lexical verb fill on a negative present cloze", () => {
    const match = analyzeLineMatch(
      "viennent",
      "Les étudiants ne viennent pas de la gare.",
      ETUDIANTS,
      { allowPartial: true, roll: venirGareRoll() }
    );
    expect(match.equivalent).toBe(true);
  });

  it("does not accept a closed-class word as the blank fill", () => {
    const match = analyzeLineMatch(
      "pas",
      "Les étudiants ne viennent pas de la gare.",
      ETUDIANTS,
      { allowPartial: true, roll: venirGareRoll() }
    );
    expect(match.equivalent).toBe(false);
  });

  it("still requires aux + participle on a compound-tense fill", () => {
    const match = analyzeLineMatch(
      "ont",
      SCREENSHOT.canonicalLine1,
      CLAIRE_SOPHIE,
      { allowPartial: true, roll: screenshotRoll() }
    );
    expect(match.equivalent).toBe(false);
  });

  it("does not treat the preposition à as the auxiliary a", () => {
    expect(isAuxiliaryToken("a")).toBe(true);
    expect(isAuxiliaryToken("à")).toBe(false);
  });

  it("accepts the screenshot a été fill without repeating à la gare", () => {
    const canonical = "Marie a été à la gare.";
    const roll = coreEtreGarePasseComposeRoll();
    for (const fill of ["a été", "Marie a été", "Marie a été à la gare."]) {
      const match = analyzeLineMatch(fill, canonical, MARIE, {
        allowPartial: true,
        roll,
      });
      expect(match.equivalent, fill).toBe(true);
      expect(match.orderMismatch, fill).toBe(false);
    }
  });

  it("accepts a negated futur proche être blank without Je or the locative", () => {
    const canonical = "Je ne vais pas être dans l'escalier.";
    const roll = coreEtreEscalierFuturProcheRoll();
    for (const fill of ["ne vais pas être", "vais être", "Je ne vais pas être"]) {
      const match = analyzeLineMatch(fill, canonical, JE, {
        allowPartial: true,
        roll,
      });
      expect(match.equivalent, fill).toBe(true);
      expect(match.orderMismatch, fill).toBe(false);
    }

    const tokens = diffFrenchWords("ne vais pas être", canonical, {
      subjectLemma: "Je",
      subjectPronoun: "je",
    });
    expect(tokens.some((t) => t.status === "removed")).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /^je$/i.test(t.text))).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /escalier/i.test(t.text))).toBe(false);
  });

  it("accepts the negative aux-only fill from issue #37 without repeating the visible participle", () => {
    const canonical = "Il n'est pas monté dans la cave.";
    const roll = coreAuxEtreMonterCaveNegativeRoll();
    for (const fill of ["est", "n'est pas", "Il n'est pas"]) {
      const match = analyzeLineMatch(fill, canonical, IL, {
        allowPartial: true,
        roll,
      });
      expect(match.equivalent, fill).toBe(true);
      expect(match.orderMismatch, fill).toBe(false);
    }

    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "n'est pas",
      userLine2: "",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line1.orderMismatch).toBe(false);
  });

  it("does not accept a subject-only or locative-only fill on that futur proche drill", () => {
    const canonical = "Je ne vais pas être dans l'escalier.";
    const roll = coreEtreEscalierFuturProcheRoll();
    expect(
      analyzeLineMatch("Je", canonical, JE, { allowPartial: true, roll }).equivalent
    ).toBe(false);
    expect(
      analyzeLineMatch("dans l'escalier", canonical, JE, { allowPartial: true, roll })
        .equivalent
    ).toBe(false);
    expect(
      analyzeLineMatch("vais", canonical, JE, { allowPartial: true, roll }).equivalent
    ).toBe(false);
  });

  it("does not accept a participle-only or complement-only fill on that drill", () => {
    const canonical = "Marie a été à la gare.";
    const roll = coreEtreGarePasseComposeRoll();
    expect(
      analyzeLineMatch("été", canonical, MARIE, { allowPartial: true, roll }).equivalent
    ).toBe(false);
    expect(
      analyzeLineMatch("a", canonical, MARIE, { allowPartial: true, roll }).equivalent
    ).toBe(false);
    expect(
      analyzeLineMatch("à la gare", canonical, MARIE, { allowPartial: true, roll }).equivalent
    ).toBe(false);
  });

  it("overrides Gemini when it demands a full sentence for a correct blank fill", () => {
    const roll = coreEtreHotelRoll();
    const canonical = "Claire et Sophie sont à l'hôtel.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "sont",
      userLine2: "",
    });
    expect(analysis.line1Correct).toBe(true);

    const geminiFail: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary:
        "Your submission only provided the verb rather than the full sentence required for Line 1.",
      error_nodes: [roll.verb.node_id],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiFail,
      analysis,
      [...geminiFail.mastered_nodes, roll.verb.node_id],
      roll
    );
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary).not.toMatch(/full sentence required|only provided the verb/i);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/exact match|conjugated form/);
  });

  it("overrides Gemini when it demands à la gare after a correct a été fill", () => {
    const roll = coreEtreGarePasseComposeRoll();
    const canonical = "Marie a été à la gare.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "Marie a été",
      userLine2: "",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line1.orderMismatch).toBe(false);

    const geminiFail: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary:
        "Please include the full complement 'à la gare' to complete the sentence.",
      error_nodes: [roll.verb.node_id],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiFail,
      analysis,
      [...geminiFail.mastered_nodes, roll.verb.node_id],
      roll
    );
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary).not.toMatch(/full complement|à la gare/i);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/exact match|conjugated form/);
  });

  it("overrides Gemini when it demands Je after a correct ne vais pas être fill", () => {
    const roll = coreEtreEscalierFuturProcheRoll();
    const canonical = "Je ne vais pas être dans l'escalier.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "ne vais pas être",
      userLine2: "",
    });
    expect(analysis.line1Correct).toBe(true);

    const geminiFail: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary:
        "The sentence is missing the subject pronoun 'Je' at the beginning. Please make sure to include the full subject and verb phrase for the sentence.",
      error_nodes: [roll.verb.node_id],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiFail,
      analysis,
      [...geminiFail.mastered_nodes, roll.verb.node_id],
      roll
    );
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary).not.toMatch(/missing the subject|full subject/i);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/exact match|conjugated form/);
  });
});

describe("Blank-fill subject omission vs real elision (screenshot)", () => {
  const canonical = "Marie n'a pas eu son dictionnaire.";
  const diffOpts = {
    subjectLemma: "Marie",
    subjectPronoun: "elle",
  };

  it("PASSes a correct blank fill that omits Marie and the complement", () => {
    const roll = marieAvoirDictionnairePasseComposeRoll();
    for (const fill of ["n'a pas eu", "a pas eu", "a eu"]) {
      const analysis = analyzeDrillSubmission({
        roll,
        canonicalLine1: canonical,
        canonicalLine2: canonical,
        userLine1: fill,
        userLine2: "",
      });
      expect(analysis.line1Correct, fill).toBe(true);
      expect(analysis.elision.missingRequiredElision, fill).toBe(false);
    }
  });

  it("does not paint omitted subject or complement as added on a correct blank fill", () => {
    const tokens = diffFrenchWords("n'a pas eu", canonical, diffOpts);
    expect(tokens.some((t) => t.status === "removed")).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /^marie$/i.test(t.text))).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /^son$/i.test(t.text))).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /dictionnaire/i.test(t.text))).toBe(
      false
    );
    expect(tokens.filter((t) => t.status === "equal").map((t) => t.text)).toEqual([
      "n'a",
      "pas",
      "eu",
    ]);
  });

  it("FIXes unelided ne a with elision-only feedback and blank-span review chips", () => {
    const roll = marieAvoirDictionnairePasseComposeRoll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "ne a pas eu",
      userLine2: "",
    });
    expect(analysis.line1.equivalent).toBe(true);
    expect(analysis.elision.missingRequiredElision).toBe(true);
    expect(analysis.line1Correct).toBe(false);

    const tokens = diffFrenchWords("ne a pas eu", canonical, diffOpts);
    expect(tokens.some((t) => t.status === "added" && /^marie$/i.test(t.text))).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /^son$/i.test(t.text))).toBe(false);
    expect(tokens.some((t) => t.status === "added" && /dictionnaire/i.test(t.text))).toBe(
      false
    );
    expect(tokens.some((t) => t.status === "removed" && /^ne$/i.test(t.text))).toBe(true);
    expect(tokens.some((t) => t.status === "removed" && /^a$/i.test(t.text))).toBe(true);
    expect(tokens.some((t) => t.status === "added" && /^n'a$/i.test(t.text))).toBe(true);

    const gemini: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary:
        "Great job! The sentence is correctly written in the present indicative, but you forgot the required elision on the auxiliary verb (n'a instead of ne a) and omitted the subject.",
      error_nodes: ["elision_liaison", roll.verb.node_id],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      gemini,
      analysis,
      [...gemini.mastered_nodes, roll.verb.node_id, "elision_liaison"],
      roll
    );
    expect(guarded.line1_correct).toBe(false);
    expect(guarded.is_correct).toBe(false);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/elision|n'a|ne a/);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(
      /omitted the subject|omitting the subject|filling in a blank|\bblank\b/
    );
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/present indicative/);
  });

  it("overrides Gemini when it fails a correct n'a pas eu blank for omitting Marie", () => {
    const roll = marieAvoirDictionnairePasseComposeRoll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "n'a pas eu",
      userLine2: "",
    });
    expect(analysis.line1Correct).toBe(true);

    const geminiFail: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary:
        "Almost — you omitted the subject and the complement 'son dictionnaire'.",
      error_nodes: [roll.verb.node_id],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiFail,
      analysis,
      [...geminiFail.mastered_nodes, roll.verb.node_id],
      roll
    );
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(
      /omitted the subject|complement|son dictionnaire/
    );
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/exact match|conjugated form/);
  });
});

const SCREENSHOT_APP_MECHANICS_NOTE =
  "Good job! For the conjugated answer, omitting the subject when filling in a blank is completely fine, and the transformation correctly replaces both the noun subject and the prepositional phrase with the appropriate pronouns.";

describe("Learner-facing feedback stays on French grammar", () => {
  it("does not eat grammar 'and' in a clean pass note", () => {
    const kept = stripAppMechanicsFromFeedback(
      "Exact match! Auxiliary choice, clitic ordering, and agreement are all on target."
    );
    expect(kept).toBe(
      "Exact match! Auxiliary choice, clitic ordering, and agreement are all on target."
    );
  });

  it("strips the blank-fill UI rule from the Correct Execution note", () => {
    const shown = stripAppMechanicsFromFeedback(SCREENSHOT_APP_MECHANICS_NOTE);
    expect(shown.toLowerCase()).not.toMatch(/omitting the subject/);
    expect(shown.toLowerCase()).not.toMatch(/filling in a blank/);
    expect(shown.toLowerCase()).not.toMatch(/\bblank\b/);
    expect(shown.toLowerCase()).toMatch(/pronoun/);
    expect(shown.toLowerCase()).toMatch(/prepositional phrase|transformation/);
  });

  it("formatGradeFeedback drops app mechanics even when Line 1 labels are still present", () => {
    const shown = formatGradeFeedback(
      "Good job! For Line 1, omitting the subject when filling in a blank is completely fine, and Line 2 correctly replaces both the noun subject and the prepositional phrase with the appropriate pronouns."
    );
    expect(shown.toLowerCase()).not.toMatch(/omitting the subject|filling in a blank|\bblank\b/);
    expect(shown).not.toMatch(/\bLine 1\b/i);
    expect(shown).not.toMatch(/\bLine 2\b/i);
    expect(shown.toLowerCase()).toMatch(/pronoun/);
  });

  it("applyMechanicalGuards keeps a nothing-red PASS but does not narrate the blank-fill rule", () => {
    const roll = screenshotRoll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.canonicalLine1,
      userLine2: SCREENSHOT.canonicalLine2,
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);

    const geminiPass: GradeOutput = {
      is_correct: true,
      line1_correct: true,
      line2_correct: true,
      canonical_correction: `${SCREENSHOT.canonicalLine1}  →  ${SCREENSHOT.canonicalLine2}`,
      canonical_line1: SCREENSHOT.canonicalLine1,
      canonical_line2: SCREENSHOT.canonicalLine2,
      feedback_summary: SCREENSHOT_APP_MECHANICS_NOTE,
      error_nodes: [],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiPass,
      analysis,
      geminiPass.mastered_nodes,
      roll
    );
    expect(guarded.is_correct).toBe(true);
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.line2_correct).toBe(true);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(
      /omitting the subject|filling in a blank|\bblank\b/
    );
    expect(guarded.feedback_summary.toLowerCase()).toMatch(
      /pronoun|clitic|agreement|auxiliary|transformation/
    );
  });
});

describe("Learner-facing copy drops Line 1 / Line 2", () => {
  it("rewrites Line 1 and Line 2 in Gemini feedback", () => {
    const rewritten = rewriteLineNumberLabels(
      "Line 1 still needs the expected conjugation, auxiliary, or complement. Line 2 still needs the expected clitic transformation and agreement."
    );
    expect(rewritten).toBe(
      "The conjugated answer still needs the expected conjugation, auxiliary, or complement. The transformation still needs the expected clitic transformation and agreement."
    );
    expect(rewritten).not.toMatch(/\bLine 1\b/i);
    expect(rewritten).not.toMatch(/\bLine 2\b/i);
  });

  it("formatGradeFeedback strips Line 1 / Line 2 even without a roll", () => {
    const shown = formatGradeFeedback(
      "Line 1 failed because the auxiliary is wrong. Line 2 failed because the clitic is missing."
    );
    expect(shown).toMatch(/The conjugated answer failed/);
    expect(shown).toMatch(/The transformation failed/);
    expect(shown).not.toMatch(/\bLine 1\b/i);
    expect(shown).not.toMatch(/\bLine 2\b/i);
  });
});

function seServirFuturProcheRoll(): RollResult {
  return {
    roll_id: "test-se-servir-futur-proche",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_futur_proche"),
    syntactic_frame: node("frame_reflexive_preposition"),
    verb: node("verb_se_servir"),
    locked_auxiliary: "être",
    locked_preposition: "de",
    complement_noun: node("noun_dictionnaire"),
    determiner_mode: "definite",
    determiner_surface: "du",
    complement_phrase: "du dictionnaire",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en", "te"],
    subject: node("subj_tu"),
    active_mechanics: ["reflexive_clustering", "en_replacement"],
    stage_audits: [],
  };
}

describe("Deterministic Grammar Bottleneck overview", () => {
  it("keeps compound-tense adverb advice only for aux+pp adverb mismatches", () => {
    const roll = screenshotRoll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    expect(analysis.line1.adverbParticipleOrderMismatch).toBe(true);

    const guarded = applyMechanicalGuards(
      {
        is_correct: true,
        line1_correct: true,
        line2_correct: true,
        canonical_correction: `${SCREENSHOT.canonicalLine1}  →  ${SCREENSHOT.canonicalLine2}`,
        canonical_line1: SCREENSHOT.canonicalLine1,
        canonical_line2: SCREENSHOT.canonicalLine2,
        feedback_summary: "Looks great overall!",
        error_nodes: [],
        mastered_nodes: [
          roll.clause_form.node_id,
          roll.tense_mood.node_id,
          roll.syntactic_frame.node_id,
          roll.verb.node_id,
          roll.modifier_adverb!.node_id,
        ],
      },
      analysis,
      [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
        roll.modifier_adverb!.node_id,
      ],
      roll
    );

    expect(guarded.is_correct).toBe(false);
    expect(guarded.feedback_summary).toMatch(/immédiatement/i);
    expect(guarded.feedback_summary).toMatch(/between the auxiliary and the past participle/i);
  });

  it("never mentions compound-tense adverb advice on futur proche se servir word-order misses", () => {
    const roll = seServirFuturProcheRoll();
    const canonicalLine1 = "Tu vas te servir du dictionnaire.";
    const canonicalLine2 = "Tu vas t'en servir.";
    const userLine1 = "Tu te vas servir du dictionnaire.";
    const userLine2 = "Tu t'en vas servir.";

    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1,
      userLine2,
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line1.orderMismatch || analysis.line2.orderMismatch).toBe(true);
    // Raw adverb/pp detection may fire on aller forms; compound+adverb gating
    // in the overview renderer is what keeps advice accurate.

    const gemini: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: false,
      canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
      canonical_line1: canonicalLine1,
      canonical_line2: canonicalLine2,
      feedback_summary:
        "Word order is not quite right. In compound tenses, a short adverb such as « immédiatement » belongs between the auxiliary and the past participle (ont immédiatement monté), not after the participle.",
      error_nodes: [roll.verb.node_id, roll.tense_mood.node_id],
      mastered_nodes: [roll.clause_form.node_id, roll.syntactic_frame.node_id],
    };

    const guarded = applyMechanicalGuards(
      gemini,
      analysis,
      [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
      ],
      roll
    );

    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/immédiatement/);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(
      /between the auxiliary and the past participle/
    );
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/compound tenses/);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/word order|clitic|transformation/);
  });

  it("always overwrites free-form Gemini prose with the structured overview", () => {
    const roll = seServirFuturProcheRoll();
    const canonicalLine1 = "Tu vas te servir du dictionnaire.";
    const canonicalLine2 = "Tu vas t'en servir.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: "Tu vas te servir du dictionnaire.",
      userLine2: "Tu vas le servir.",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(false);

    const guarded = applyMechanicalGuards(
      {
        is_correct: false,
        line1_correct: true,
        line2_correct: false,
        canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
        canonical_line1: canonicalLine1,
        canonical_line2: canonicalLine2,
        feedback_summary:
          "Nice try, but remember that in compound tenses adverbs like immédiatement sit between auxiliary and past participle.",
        error_nodes: [roll.verb.node_id],
        mastered_nodes: [
          roll.clause_form.node_id,
          roll.tense_mood.node_id,
          roll.syntactic_frame.node_id,
        ],
      },
      analysis,
      [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
      ],
      roll
    );

    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/immédiatement|compound tenses/);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/transformation|clitic|« en »/);
  });

  it("explains s'en vs s'y for s'intéresser à (au bruit), not bare word order", () => {
    const roll = sInteresserFuturProcheRoll();
    const canonicalLine1 = "On va s'intéresser au bruit déjà, et on part.";
    const canonicalLine2 = "On va s'y intéresser déjà, et on part.";
    const userLine1 = "va s'intéresser";
    const userLine2 = "On va s'en intéresser déjà, et on part.";

    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1,
      userLine2,
    });
    expect(analysis.line2Correct).toBe(false);
    expect(analysis.locativeClitic?.expected).toBe("y");
    expect(analysis.locativeClitic?.usedWrong).toBe("en");
    expect(analysis.locativeClitic?.cue).toMatch(/au bruit/i);

    const guarded = applyMechanicalGuards(
      {
        is_correct: false,
        line1_correct: true,
        line2_correct: false,
        canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
        canonical_line1: canonicalLine1,
        canonical_line2: canonicalLine2,
        feedback_summary:
          "The transformation word order is not quite right. Check the highlighted differences below.",
        error_nodes: [roll.verb.node_id],
        mastered_nodes: [
          roll.clause_form.node_id,
          roll.tense_mood.node_id,
          roll.syntactic_frame.node_id,
        ],
      },
      analysis,
      [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
      ],
      roll
    );

    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/word order/);
    expect(guarded.feedback_summary).toMatch(/« y »/);
    expect(guarded.feedback_summary).toMatch(/au bruit/i);
    expect(guarded.feedback_summary).toMatch(/à → y/);
    expect(guarded.feedback_summary).toMatch(/not « en »/);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/de\/du\/des/);
  });

  it("explains wrong y for a de → en reflexive (se servir)", () => {
    const roll = seServirFuturProcheRoll();
    const canonicalLine1 = "Tu vas te servir du dictionnaire.";
    const canonicalLine2 = "Tu vas t'en servir.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: canonicalLine1,
      userLine2: "Tu vas t'y servir.",
    });
    expect(analysis.locativeClitic?.expected).toBe("en");
    expect(analysis.locativeClitic?.usedWrong).toBe("y");

    const summary = applyMechanicalGuards(
      {
        is_correct: false,
        line1_correct: true,
        line2_correct: false,
        canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
        canonical_line1: canonicalLine1,
        canonical_line2: canonicalLine2,
        feedback_summary: "Word order is not quite right.",
        error_nodes: [roll.verb.node_id],
        mastered_nodes: [],
      },
      analysis,
      [],
      roll
    ).feedback_summary;

    expect(summary.toLowerCase()).not.toMatch(/word order/);
    expect(summary).toMatch(/« en »/);
    expect(summary).toMatch(/de → en/);
    expect(summary).toMatch(/not « y »/);
  });

  it("does not map animate à/au/aux (téléphoner au professeur) to locative y", () => {
    const roll = telephonerPresentCoiRoll();
    const canonicalLine1 = "On ne téléphone pas au professeur.";
    const canonicalLine2 = "On ne lui téléphone pas.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: "ne téléphone pas",
      userLine2: "On ne lui telephone pas.",
    });

    expect(analysis.locativeClitic).toBeNull();

    const summary = applyMechanicalGuards(
      {
        is_correct: false,
        line1_correct: true,
        line2_correct: false,
        canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
        canonical_line1: canonicalLine1,
        canonical_line2: canonicalLine2,
        feedback_summary: "The transformation word order is not quite right.",
        error_nodes: ["prep_pronoun_mismatch"],
        mastered_nodes: [],
      },
      analysis,
      [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
        "prep_pronoun_mismatch",
      ],
      roll
    ).feedback_summary;

    expect(summary.toLowerCase()).not.toMatch(/« y »|à → y|au professeur/);
  });

  it("does not map aux + plural person (parler aux étudiants) to locative y", () => {
    const roll = parlerPresentCoiPluralRoll();
    const canonicalLine1 = "Marie parle aux étudiants.";
    const canonicalLine2 = "Marie leur parle.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: canonicalLine1,
      userLine2: "Marie y parle.",
    });

    expect(analysis.locativeClitic).toBeNull();

    const summary = applyMechanicalGuards(
      {
        is_correct: false,
        line1_correct: true,
        line2_correct: false,
        canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
        canonical_line1: canonicalLine1,
        canonical_line2: canonicalLine2,
        feedback_summary: "The transformation word order is not quite right.",
        error_nodes: ["prep_pronoun_mismatch"],
        mastered_nodes: [],
      },
      analysis,
      ["prep_pronoun_mismatch"],
      roll
    ).feedback_summary;

    expect(summary.toLowerCase()).not.toMatch(/« y »|à → y/);
  });
});

function sInteresserFuturProcheRoll(): RollResult {
  return {
    roll_id: "test-s-interesser-futur-proche",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_futur_proche"),
    syntactic_frame: node("frame_reflexive_preposition"),
    verb: node("verb_s_interesser"),
    locked_auxiliary: "être",
    locked_preposition: "à",
    complement_noun: node("noun_bruit"),
    determiner_mode: "definite",
    determiner_surface: "au",
    complement_phrase: "au bruit",
    modifier_adverb: node("adv_deja"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["se", "y"],
    subject: node("subj_on"),
    active_mechanics: ["reflexive_clustering", "y_replacement"],
    stage_audits: [],
  };
}

function telephonerPresentCoiRoll(): RollResult {
  return {
    roll_id: "test-telephoner-present-coi",
    mode_used: "static",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_indicatif_present"),
    syntactic_frame: node("frame_standard_indirect"),
    verb: node("verb_telephoner"),
    locked_auxiliary: "avoir",
    locked_preposition: "à",
    complement_noun: node("noun_professeur"),
    determiner_mode: "definite",
    determiner_surface: "au",
    complement_phrase: "au professeur",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["lui"],
    subject: node("subj_on"),
    active_mechanics: ["prep_pronoun_mismatch"],
    stage_audits: [],
  };
}

function parlerPresentCoiPluralRoll(): RollResult {
  return {
    roll_id: "test-parler-present-coi-plural",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_indicatif_present"),
    syntactic_frame: node("frame_standard_indirect"),
    verb: node("verb_parler"),
    locked_auxiliary: "avoir",
    locked_preposition: "à",
    complement_noun: node("noun_etudiants_coi"),
    determiner_mode: "definite",
    determiner_surface: "aux",
    complement_phrase: "aux étudiants",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["leur"],
    subject: node("subj_marie"),
    active_mechanics: ["prep_pronoun_mismatch"],
    stage_audits: [],
  };
}
