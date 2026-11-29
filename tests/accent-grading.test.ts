import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { diffFrenchWords } from "@/lib/diff";
import {
  analyzeDrillSubmission,
  analyzeLineMatch,
  applyMechanicalGuards,
  formatMissingAccentNote,
  subjectAliasFromLemma,
} from "@/lib/grade-match";
import { gradeDrillResponse } from "@/lib/llm/grader";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

const JULIEN = subjectAliasFromLemma("Julien", "il");
const TU = subjectAliasFromLemma("Tu", "tu");

/** Novice-test drill 9: missing accent on immédiatement, plus de vs des. */
function sortirCartonsRoll(): RollResult {
  return {
    roll_id: "test-accent-sortir",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_sortir"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_cartons"),
    determiner_mode: "indefinite",
    determiner_surface: "de",
    complement_phrase: "de cartons",
    modifier_adverb: node("adv_immediatement"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_julien"),
    active_mechanics: ["aux_eviction", "en_no_agreement", "negation_framing"],
    stage_audits: [],
  };
}

function sortirCartonsPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Négative",
    line1_prompt: "Julien n'a ______ pas ______ de cartons immédiatement.",
    line2_instruction: "Remplacez le sujet et « de cartons » par des pronoms (il + en).",
    context_hint: "",
    expected_line1_canonical: "Julien n'a pas sorti de cartons immédiatement.",
    expected_line2_canonical: "Il n'en a pas sorti immédiatement.",
  };
}

/** Novice-test drill 2: bibliothèque locative with real grammar errors. */
function descendreBiblioRoll(): RollResult {
  return {
    roll_id: "test-accent-biblio",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_descendre"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_dictionnaire"),
    determiner_mode: "indefinite",
    determiner_surface: "un",
    complement_phrase: "un dictionnaire",
    modifier_adverb: null,
    modifier_adjective: node("adj_lourd"),
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_tu"),
    active_mechanics: ["aux_eviction", "en_no_agreement"],
    stage_audits: [],
  };
}

function monterRoll(): RollResult {
  return {
    roll_id: "test-accent-monter",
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

const CANDIDATE_SORTIR = [
  "clause_negative",
  "tense_passe_compose",
  "frame_labile_transitive",
  "verb_sortir",
  "noun_cartons",
  "adv_immediatement",
  "aux_eviction",
  "en_no_agreement",
  "negation_framing",
];

describe("Accent policy: ignore lexical diacritics with an explicit note", () => {
  it("formats a single missing-accent note", () => {
    expect(formatMissingAccentNote(["immédiatement"])).toBe(
      "Note: missing accent on « immédiatement »."
    );
  });

  it("passes immediatement vs immédiatement and records the miss", () => {
    const match = analyzeLineMatch(
      "Julien n'a pas sorti de cartons immediatement.",
      "Julien n'a pas sorti de cartons immédiatement.",
      JULIEN,
      { allowPartial: true, pastParticiple: "sorti" }
    );
    expect(match.equivalent).toBe(true);
    expect(match.participleAccentMismatch).toBe(false);
    expect(match.missingAccents).toEqual(["immédiatement"]);
  });

  it("passes bibliotheque vs bibliothèque and records the miss", () => {
    const match = analyzeLineMatch(
      "Tu as descendu un dictionnaire lourd de la bibliotheque.",
      "Tu as descendu un dictionnaire lourd de la bibliothèque.",
      TU,
      { allowPartial: true, pastParticiple: "descendu" }
    );
    expect(match.equivalent).toBe(true);
    expect(match.missingAccents).toEqual(["bibliothèque"]);
  });

  it("applies the same miss to both lines: L1 and L2 both PASS", () => {
    const analysis = analyzeDrillSubmission({
      roll: sortirCartonsRoll(),
      canonicalLine1: "Julien n'a pas sorti de cartons immédiatement.",
      canonicalLine2: "Il n'en a pas sorti immédiatement.",
      userLine1: "Julien n'a pas sorti de cartons immediatement.",
      userLine2: "Il n'en a pas sorti immediatement.",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);
    expect(analysis.line1.missingAccents).toEqual(["immédiatement"]);
    expect(analysis.line2.missingAccents).toEqual(["immédiatement"]);
  });

  it("still fails é vs e on the rolled past participle (monté / monte)", () => {
    const analysis = analyzeDrillSubmission({
      roll: monterRoll(),
      canonicalLine1: "Claire et Sophie ont immédiatement monté les cartons.",
      canonicalLine2: "Claire et Sophie les ont immédiatement montés.",
      userLine1: "Claire et Sophie ont immédiatement monte les cartons.",
      userLine2: "Elles les ont immédiatement montes.",
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line2Correct).toBe(false);
    expect(analysis.line1.participleAccentMismatch).toBe(true);
    expect(analysis.line2.participleAccentMismatch).toBe(true);
    expect(analysis.line1.missingAccents).toEqual([]);
  });

  it("keeps a real grammar FIX and still notes the missing lexical accent", () => {
    const analysis = analyzeDrillSubmission({
      roll: descendreBiblioRoll(),
      canonicalLine1: "Tu as descendu un dictionnaire lourd de la bibliothèque.",
      canonicalLine2: "Tu en as descendu un lourd de la bibliothèque.",
      userLine1: "Tu as descendue un dictionnaire lourd de la bibliotheque.",
      userLine2: "Tu as en descendu un lourd de la bibliotheque.",
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line2Correct).toBe(false);
    expect(analysis.line1.missingAccents).toEqual(["bibliothèque"]);
    expect(analysis.line2.missingAccents).toEqual(["bibliothèque"]);
  });
});

describe("Accent policy: mechanical guards vs inconsistent Gemini", () => {
  it("flips an accent-only L1 FIX / L2 PASS pair to both PASS with the same note", () => {
    const analysis = analyzeDrillSubmission({
      roll: sortirCartonsRoll(),
      canonicalLine1: "Julien n'a pas sorti de cartons immédiatement.",
      canonicalLine2: "Il n'en a pas sorti immédiatement.",
      userLine1: "Julien n'a pas sorti de cartons immediatement.",
      userLine2: "Il n'en a pas sorti immediatement.",
    });
    const geminiMixed: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction:
        "Julien n'a pas sorti de cartons immédiatement.  →  Il n'en a pas sorti immédiatement.",
      canonical_line1: "Julien n'a pas sorti de cartons immédiatement.",
      canonical_line2: "Il n'en a pas sorti immédiatement.",
      feedback_summary: "Line 1 used 'de' instead of 'des'. Line 2 is correct.",
      error_nodes: ["noun_cartons"],
      mastered_nodes: CANDIDATE_SORTIR.filter((id) => id !== "noun_cartons"),
    };

    const guarded = applyMechanicalGuards(geminiMixed, analysis, CANDIDATE_SORTIR, sortirCartonsRoll());
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.line2_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/missing accent/);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/immédiatement/);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/instead of 'des'/);
  });

  it("does not let Gemini fail a line solely for bibliothèque diacritics", () => {
    const analysis = analyzeDrillSubmission({
      roll: descendreBiblioRoll(),
      canonicalLine1: "Tu as descendu un dictionnaire lourd de la bibliothèque.",
      canonicalLine2: "Tu en as descendu un lourd de la bibliothèque.",
      userLine1: "Tu as descendu un dictionnaire lourd de la bibliotheque.",
      userLine2: "Tu en as descendu un lourd de la bibliotheque.",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);

    const geminiFix: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: false,
      canonical_correction:
        "Tu as descendu un dictionnaire lourd de la bibliothèque.  →  Tu en as descendu un lourd de la bibliothèque.",
      canonical_line1: "Tu as descendu un dictionnaire lourd de la bibliothèque.",
      canonical_line2: "Tu en as descendu un lourd de la bibliothèque.",
      feedback_summary: "Spelling does not match the canonical reference.",
      error_nodes: ["noun_dictionnaire"],
      mastered_nodes: ["verb_descendre", "aux_eviction", "en_no_agreement"],
    };

    const guarded = applyMechanicalGuards(
      geminiFix,
      analysis,
      [
        "clause_declarative",
        "tense_passe_compose",
        "frame_labile_transitive",
        "verb_descendre",
        "noun_dictionnaire",
        "aux_eviction",
        "en_no_agreement",
      ],
      descendreBiblioRoll()
    );
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.line2_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/missing accent/);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/bibliothèque/);
  });

  it("still flips a Gemini PASS when the participle accent is missing", () => {
    const analysis = analyzeDrillSubmission({
      roll: monterRoll(),
      canonicalLine1: "Claire et Sophie ont immédiatement monté les cartons.",
      canonicalLine2: "Claire et Sophie les ont immédiatement montés.",
      userLine1: "Claire et Sophie ont immédiatement monte les cartons.",
      userLine2: "Elles les ont immédiatement montés.",
    });
    const geminiPass: GradeOutput = {
      is_correct: true,
      line1_correct: true,
      line2_correct: true,
      canonical_correction: "…",
      canonical_line1: "Claire et Sophie ont immédiatement monté les cartons.",
      canonical_line2: "Claire et Sophie les ont immédiatement montés.",
      feedback_summary: "Exact match.",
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
      monterRoll()
    );
    expect(guarded.line1_correct).toBe(false);
    expect(guarded.line2_correct).toBe(true);
    expect(guarded.is_correct).toBe(false);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/participle|conjugation|é vs e/);
  });
});

function statusesFor(tokens: { text: string; status: string }[], word: string) {
  const re = new RegExp(`^${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.?$`, "i");
  return tokens.filter((t) => re.test(t.text)).map((t) => t.status);
}

describe("Accent policy: diffs paint lexical diacritics", () => {
  it("paints immediatement vs immédiatement as removed + added", () => {
    const tokens = diffFrenchWords(
      "Il n'en a pas sorti immediatement.",
      "Il n'en a pas sorti immédiatement.",
      { subjectLemma: "Julien", subjectPronoun: "il", pastParticiple: "sorti" }
    );
    expect(statusesFor(tokens, "immediatement")).toEqual(["removed"]);
    expect(statusesFor(tokens, "immédiatement")).toEqual(["added"]);
    expect(tokens.filter((t) => t.status === "equal").length).toBeGreaterThan(3);
  });

  it("paints bibliotheque vs bibliothèque as removed + added", () => {
    const tokens = diffFrenchWords(
      "Tu as descendu un dictionnaire lourd de la bibliotheque.",
      "Tu as descendu un dictionnaire lourd de la bibliothèque.",
      { subjectLemma: "Tu", subjectPronoun: "tu", pastParticiple: "descendu" }
    );
    expect(statusesFor(tokens, "bibliotheque")).toEqual(["removed"]);
    expect(statusesFor(tokens, "bibliothèque")).toEqual(["added"]);
  });

  it("paints the novice clé miss next to an auxiliary error", () => {
    const tokens = diffFrenchWords(
      "Tu es descendu une cle.",
      "Tu as descendu une clé.",
      { subjectLemma: "Tu", subjectPronoun: "tu", pastParticiple: "descendu" }
    );
    expect(statusesFor(tokens, "es")).toEqual(["removed"]);
    expect(statusesFor(tokens, "as")).toEqual(["added"]);
    expect(statusesFor(tokens, "cle")).toEqual(["removed"]);
    expect(statusesFor(tokens, "clé")).toEqual(["added"]);
    expect(statusesFor(tokens, "une")).toEqual(["equal"]);
  });

  it("paints a vs à and leaves matching words equal", () => {
    const tokens = diffFrenchWords(
      "Les etudiants ne sont pas arrives a la gare.",
      "Les étudiants ne sont pas arrivés à la gare.",
      { subjectLemma: "Les étudiants", subjectPronoun: "ils", pastParticiple: "arrivé" }
    );
    expect(statusesFor(tokens, "a")).toEqual(["removed"]);
    expect(statusesFor(tokens, "à")).toEqual(["added"]);
    expect(statusesFor(tokens, "les")).toEqual(["equal"]);
    expect(statusesFor(tokens, "etudiants")).toEqual(["removed"]);
    expect(statusesFor(tokens, "étudiants")).toEqual(["added"]);
  });

  it("still paints monté vs monte as a mismatch", () => {
    const tokens = diffFrenchWords(
      "Claire et Sophie ont immédiatement monte les cartons.",
      "Claire et Sophie ont immédiatement monté les cartons.",
      {
        subjectLemma: "Claire et Sophie",
        subjectPronoun: "elles",
        pastParticiple: "monté",
      }
    );
    const mismatched = tokens.filter((t) => t.status !== "equal").map((t) => t.text.toLowerCase());
    expect(mismatched.some((t) => t.startsWith("monte"))).toBe(true);
  });

  it("does not claim missing accents are unpainted in the diff tooltip", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(/Missing lexical accents are not painted/);
    expect(src).toMatch(/including missing accents/);
    expect(src).toMatch(/still PASS/);
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
  });
});

describe("Accent policy: fallback grader", () => {
  it("passes the novice drill 9 answers with unaccented immédiatement and notes it", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: sortirCartonsRoll(),
        prompt: sortirCartonsPrompt(),
        userLine1: "Julien n'a pas sorti de cartons immediatement.",
        userLine2: "Il n'en a pas sorti immediatement.",
      });
      expect(provider).toBe("fallback");
      expect(data.line1_correct).toBe(true);
      expect(data.line2_correct).toBe(true);
      expect(data.is_correct).toBe(true);
      expect(data.feedback_summary.toLowerCase()).toMatch(/missing accent/);
      expect(data.feedback_summary.toLowerCase()).toMatch(/immédiatement/);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
