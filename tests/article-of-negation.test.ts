import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { diffFrenchWords } from "@/lib/diff";
import { formatFrenchComplement } from "@/lib/engine/constraints";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  evaluatePromptNaturalness,
  repairPromptNaturalness,
  shouldApplyArticleOfNegation,
} from "@/lib/engine/naturalness";
import {
  analyzeDrillSubmission,
  analyzeLineMatch,
  applyMechanicalGuards,
  subjectAliasFromLemma,
} from "@/lib/grade-match";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import type { EngineConfigRecord, GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-11-28T00:00:00.000Z",
};

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function makeSeededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Novice-test screenshot: de cartons marked wrong against des cartons after pas. */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-de-after-pas",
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
    ...overrides,
  };
}

function leakedDesPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Négative",
    line1_prompt: "Julien n'a ______ pas ______ des cartons immédiatement.",
    line2_instruction: "Remplacez le sujet et « des cartons » par des pronoms (il + en).",
    context_hint: "",
    expected_line1_canonical: "Julien n'a pas sorti des cartons immédiatement.",
    expected_line2_canonical: "Il n'en a pas sorti immédiatement.",
  };
}

const JULIEN = subjectAliasFromLemma("Julien", "il");

describe("Article of negation (des → de after pas)", () => {
  it("formats plural indefinite cartons as de cartons under negation", () => {
    expect(
      formatFrenchComplement({
        noun: node("noun_cartons"),
        preposition: null,
        determinerMode: "indefinite",
      }).complementPhrase
    ).toBe("des cartons");
    expect(
      formatFrenchComplement({
        noun: node("noun_cartons"),
        preposition: null,
        determinerMode: "indefinite",
        negative: true,
      }).complementPhrase
    ).toBe("de cartons");
  });

  it("formats partitive du/de la/de l' as de/d' under negation", () => {
    expect(
      formatFrenchComplement({
        noun: node("noun_fromage"),
        preposition: null,
        determinerMode: "indefinite_partitive",
        negative: true,
      }).complementPhrase
    ).toBe("de fromage");
    expect(
      formatFrenchComplement({
        noun: node("noun_tarte"),
        preposition: null,
        determinerMode: "indefinite_partitive",
        negative: true,
      }).complementPhrase
    ).toBe("de tarte");
    expect(
      formatFrenchComplement({
        noun: node("noun_architecture"),
        preposition: null,
        determinerMode: "indefinite_partitive",
        negative: true,
      }).complementPhrase
    ).toBe("d'architecture");
  });

  it("does not rewrite locative de l'escalier under negation", () => {
    expect(
      formatFrenchComplement({
        noun: node("noun_escalier"),
        preposition: "de",
        determinerMode: "definite",
        negative: true,
      }).complementPhrase
    ).toBe("de l'escalier");
  });

  it("leaves un/une unchanged under negation", () => {
    expect(
      formatFrenchComplement({
        noun: node("noun_dictionnaire"),
        preposition: null,
        determinerMode: "indefinite",
        negative: true,
      }).complementPhrase
    ).toBe("un dictionnaire");
  });

  it("dice-roll of negative + indefinite cartons surfaces de cartons, not des", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(9),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_sortir",
      forceNounNodeId: "noun_cartons",
      forceDeterminerMode: "indefinite",
    });
    expect(shouldApplyArticleOfNegation(roll)).toBe(true);
    expect(roll.determiner_mode).toBe("indefinite");
    expect(roll.complement_phrase).toBe("de cartons");
    expect(roll.determiner_surface).toBe("de");
    expect(roll.target_clitics).toEqual(["en"]);
  });

  it("flags and repairs des cartons under pas in a leaked Gemini cloze", () => {
    const roll = screenshotRoll({
      determiner_surface: "des",
      complement_phrase: "des cartons",
    });
    const leaked = leakedDesPrompt();
    expect(evaluatePromptNaturalness(leaked, roll).some((i) => i.code === "des_under_pas")).toBe(
      true
    );

    const repaired = repairPromptNaturalness(leaked, screenshotRoll());
    expect(repaired.line1_prompt).toContain("de cartons");
    expect(repaired.line1_prompt).not.toMatch(/\bdes cartons\b/);
    expect(repaired.expected_line1_canonical).toBe(
      "Julien n'a pas sorti de cartons immédiatement."
    );
    expect(repaired.line2_instruction).toContain("de cartons");
    expect(
      evaluatePromptNaturalness(repaired, screenshotRoll()).some((i) => i.code === "des_under_pas")
    ).toBe(false);
  });

  it("fallback renderer never keeps des cartons under pas", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(12),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_sortir",
      forceNounNodeId: "noun_cartons",
      forceDeterminerMode: "indefinite",
    });
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(data.line1_prompt.toLowerCase()).toContain("de cartons");
      expect(data.line1_prompt).not.toMatch(/\bdes cartons\b/i);
      expect(data.expected_line1_canonical.toLowerCase()).toContain("de cartons");
      expect(data.expected_line1_canonical).not.toMatch(/\bdes cartons\b/i);
      expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\ben\b/);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Grader accepts de cartons after pas", () => {
  it("treats learner de cartons as equivalent to a leaked des cartons canonical", () => {
    const match = analyzeLineMatch(
      "Julien n'a pas sorti de cartons immédiatement.",
      "Julien n'a pas sorti des cartons immédiatement.",
      JULIEN,
      {
        allowPartial: true,
        complementNoun: node("noun_cartons"),
        articleOfNegation: true,
      }
    );
    expect(match.equivalent).toBe(true);
    expect(match.negatedArticleAccepted).toBe(true);
    expect(match.orderMismatch).toBe(false);
  });

  it("does not treat de as equivalent to des in an affirmative sentence", () => {
    const match = analyzeLineMatch(
      "Julien a sorti de cartons immédiatement.",
      "Julien a sorti des cartons immédiatement.",
      JULIEN,
      { allowPartial: true, complementNoun: node("noun_cartons"), articleOfNegation: false }
    );
    expect(match.equivalent).toBe(false);
    expect(match.negatedArticleAccepted).toBe(false);
  });

  it("does not give a free pass to des against a de canonical", () => {
    const match = analyzeLineMatch(
      "Julien n'a pas sorti des cartons immédiatement.",
      "Julien n'a pas sorti de cartons immédiatement.",
      JULIEN,
      {
        allowPartial: true,
        complementNoun: node("noun_cartons"),
        articleOfNegation: true,
      }
    );
    expect(match.equivalent).toBe(false);
  });

  it("screenshot payload: L1 de cartons passes and noun_cartons is not penalized", () => {
    const roll = screenshotRoll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: "Julien n'a pas sorti des cartons immédiatement.",
      canonicalLine2: "Il n'en a pas sorti immédiatement.",
      userLine1: "Julien n'a pas sorti de cartons immédiatement.",
      userLine2: "Il n'en a pas sorti immédiatement.",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);
    expect(analysis.line1.negatedArticleAccepted).toBe(true);

    const geminiBlameNoun: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction:
        "Julien n'a pas sorti des cartons immédiatement.  →  Il n'en a pas sorti immédiatement.",
      canonical_line1: "Julien n'a pas sorti des cartons immédiatement.",
      canonical_line2: "Il n'en a pas sorti immédiatement.",
      feedback_summary:
        "Line 1 used 'de' instead of 'des', which does not match the canonical reference expected by this drill. Line 2 is correct.",
      error_nodes: ["noun_cartons"],
      mastered_nodes: [
        "clause_negative",
        "tense_passe_compose",
        "frame_labile_transitive",
        "verb_sortir",
        "en_no_agreement",
        "negation_framing",
        "adv_immediatement",
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiBlameNoun,
      analysis,
      [...geminiBlameNoun.error_nodes, ...geminiBlameNoun.mastered_nodes],
      roll
    );
    expect(guarded.line1_correct).toBe(true);
    expect(guarded.line2_correct).toBe(true);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.error_nodes).not.toContain("noun_cartons");
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/instead of 'des'/);
  });

  it("still strips noun_cartons when another L1 error remains", () => {
    const roll = screenshotRoll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: "Julien n'a pas sorti des cartons immédiatement.",
      canonicalLine2: "Il n'en a pas sorti immédiatement.",
      userLine1: "Julien n'est pas sorti de cartons immédiatement.",
      userLine2: "Il n'en a pas sorti immédiatement.",
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line1.negatedArticleAccepted).toBe(true);

    const geminiBlameNoun: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction:
        "Julien n'a pas sorti des cartons immédiatement.  →  Il n'en a pas sorti immédiatement.",
      canonical_line1: "Julien n'a pas sorti des cartons immédiatement.",
      canonical_line2: "Il n'en a pas sorti immédiatement.",
      feedback_summary:
        "Line 1 used 'de' instead of 'des', which does not match the canonical reference expected by this drill.",
      error_nodes: ["noun_cartons"],
      mastered_nodes: [
        "clause_negative",
        "tense_passe_compose",
        "frame_labile_transitive",
        "verb_sortir",
        "adv_immediatement",
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiBlameNoun,
      analysis,
      [...geminiBlameNoun.error_nodes, ...geminiBlameNoun.mastered_nodes],
      roll
    );
    expect(guarded.line1_correct).toBe(false);
    expect(guarded.error_nodes).not.toContain("noun_cartons");
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/instead of 'des'/);
  });

  it("diff does not paint de vs des after pas", () => {
    const tokens = diffFrenchWords(
      "Julien n'a pas sorti de cartons immédiatement.",
      "Julien n'a pas sorti des cartons immédiatement.",
      {
        subjectLemma: "Julien",
        subjectPronoun: "il",
        complementNoun: node("noun_cartons"),
        articleOfNegation: true,
      }
    );
    expect(tokens.some((t) => t.status !== "equal" && /^(de|des)$/i.test(t.text))).toBe(false);
    expect(tokens.every((t) => t.status === "equal")).toBe(true);
  });

  it("fallback grader accepts n'a pas sorti de cartons against a leaked des canonical", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: screenshotRoll(),
        prompt: leakedDesPrompt(),
        userLine1: "Julien n'a pas sorti de cartons immédiatement.",
        userLine2: "Il n'en a pas sorti immédiatement.",
      });
      expect(provider).toBe("fallback");
      expect(data.line1_correct).toBe(true);
      expect(data.line2_correct).toBe(true);
      expect(data.is_correct).toBe(true);
      expect(data.error_nodes).not.toContain("noun_cartons");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
