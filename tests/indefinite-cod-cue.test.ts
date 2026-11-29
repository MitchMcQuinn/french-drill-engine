import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  analyzeDrillSubmission,
  applyMechanicalGuards,
  dropIndefiniteQuantityToken,
  formatGradeFeedback,
  rewriteIndefiniteCodFeedback,
  tokenizeFrench,
} from "@/lib/grade-match";
import {
  INDEFINITE_COD_CUE,
  ensureIndefiniteCodCue,
  isTransitiveIndefiniteCod,
  lineContainsIndefiniteCodCue,
  practicePromptIndefiniteCaption,
} from "@/lib/llm/indefinite-cod-cue";
import { applyMechanicalNaturalness } from "@/lib/llm/naturalness-filter";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");

/** Novice-test-2 drill 3: une clé graded as a “prepositional object” requiring en. */
const SCREENSHOT_FEEDBACK =
  "Line 1 failed because the transitive use of descendre with a direct object requires the auxiliary avoir, not être (aux_eviction). Line 2 failed because the prepositional object 'une clé' requires the pronoun 'en', and past participles with 'en' do not take agreement. Note: missing accent on « clé ».";

const SCREENSHOT = {
  canonicalLine1: "Tu as descendu une clé.",
  canonicalLine2: "Tu en as descendu.",
  userLine1: "Tu es descendu une cle.",
  userLine2: "Tu l'es descendue.",
};

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function drill3Roll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-indefinite-cle",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_descendre"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_cle"),
    determiner_mode: "indefinite",
    determiner_surface: "une",
    complement_phrase: "une clé",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_tu"),
    active_mechanics: ["aux_eviction", "en_no_agreement", "prep_pronoun_mismatch"],
    stage_audits: [],
    ...overrides,
  };
}

function drill3Prompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "descendre — Passé composé • Labile-Transitive (avoir)",
    line1_prompt: "Tu ______ descendu une clé.",
    line2_instruction:
      "Réécrivez la première phrase en remplaçant le complément par le pronom approprié.",
    context_hint: "",
    expected_line1_canonical: SCREENSHOT.canonicalLine1,
    expected_line2_canonical: SCREENSHOT.canonicalLine2,
    ...overrides,
  };
}

const DRILL3_CANDIDATES = [
  "clause_declarative",
  "tense_passe_compose",
  "frame_labile_transitive",
  "verb_descendre",
  "noun_cle",
  "aux_eviction",
  "en_no_agreement",
  "prep_pronoun_mismatch",
];

function screenshotGeminiGrade(): GradeOutput {
  return {
    is_correct: false,
    line1_correct: false,
    line2_correct: false,
    canonical_correction: `${SCREENSHOT.canonicalLine1}  →  ${SCREENSHOT.canonicalLine2}`,
    canonical_line1: SCREENSHOT.canonicalLine1,
    canonical_line2: SCREENSHOT.canonicalLine2,
    feedback_summary: SCREENSHOT_FEEDBACK,
    error_nodes: ["aux_eviction", "en_no_agreement", "prep_pronoun_mismatch"],
    mastered_nodes: DRILL3_CANDIDATES.filter(
      (id) =>
        id !== "aux_eviction" && id !== "en_no_agreement" && id !== "prep_pronoun_mismatch"
    ),
  };
}

describe("isTransitiveIndefiniteCod", () => {
  it("matches labile-transitive une clé", () => {
    expect(isTransitiveIndefiniteCod(drill3Roll())).toBe(true);
  });

  it("does not match locative de l'escalier", () => {
    expect(
      isTransitiveIndefiniteCod(
        drill3Roll({
          syntactic_frame: node("frame_labile_intransitive"),
          locked_auxiliary: "être",
          locked_preposition: "de",
          complement_noun: node("noun_escalier"),
          determiner_mode: "definite",
          determiner_surface: "l'",
          complement_phrase: "de l'escalier",
        })
      )
    ).toBe(false);
  });

  it("does not match partitive fromage", () => {
    expect(
      isTransitiveIndefiniteCod(
        drill3Roll({
          determiner_mode: "indefinite_partitive",
          complement_noun: node("noun_fromage"),
          complement_phrase: "du fromage",
        })
      )
    ).toBe(false);
  });
});

describe("Line 2 prompt cue (novice-test-2 drill 3)", () => {
  it("shows a caption that names indefinite un/une → en for une clé", () => {
    const caption = practicePromptIndefiniteCaption(drill3Roll());
    expect(caption).toMatch(/indefinite un\/une → en/i);
    expect(caption).toMatch(/une clé/);
    expect(caption?.toLowerCase()).toMatch(/not a prepositional object|not the cod pronoun/);
  });

  it("injects the mapping into a generic Line 2 instruction", () => {
    const repaired = ensureIndefiniteCodCue(drill3Prompt(), drill3Roll());
    expect(lineContainsIndefiniteCodCue(repaired.line2_instruction)).toBe(true);
    expect(repaired.line2_instruction).toContain(INDEFINITE_COD_CUE);
    expect(repaired.line2_instruction).toMatch(/complément/i);
  });

  it("does not duplicate the cue when Gemini already wrote it", () => {
    const already = drill3Prompt({
      line2_instruction:
        "Réécrivez en remplaçant « une clé » (indefinite un/une → en).",
    });
    const repaired = ensureIndefiniteCodCue(already, drill3Roll());
    expect(repaired.line2_instruction).toBe(already.line2_instruction);
    expect(repaired.line2_instruction.match(/indefinite un\/une → en/gi)?.length).toBe(1);
  });

  it("keeps the countable numeral on Line 2 canonical", () => {
    const repaired = ensureIndefiniteCodCue(drill3Prompt(), drill3Roll());
    expect(repaired.expected_line2_canonical.toLowerCase()).toMatch(/en as descendu une/);
  });

  it("does not cue definite COD cette clé", () => {
    const definite = drill3Roll({
      determiner_mode: "definite",
      determiner_surface: "cette",
      complement_phrase: "cette clé de la voiture",
      target_clitics: ["la"],
    });
    expect(practicePromptIndefiniteCaption(definite)).toBeNull();
    const prompt = drill3Prompt({
      line2_instruction: "Remplacez « cette clé » par le pronom.",
      expected_line2_canonical: "Tu l'as descendue.",
    });
    expect(ensureIndefiniteCodCue(prompt, definite)).toEqual(prompt);
  });
});

describe("Fair grading: leftover une and not a prepositional object", () => {
  it("treats Tu en as descendu une as equivalent to Tu en as descendu", () => {
    const roll = drill3Roll();
    const withNumeral = dropIndefiniteQuantityToken(
      tokenizeFrench("Tu en as descendu une."),
      roll
    );
    const without = dropIndefiniteQuantityToken(tokenizeFrench("Tu en as descendu."), roll);
    expect(withNumeral.dropped).toBe(true);
    expect(without.dropped).toBe(false);
    expect(withNumeral.tokens.map((t) => t.replace(/[.!?]+$/, "").toLowerCase())).toEqual(
      without.tokens.map((t) => t.replace(/[.!?]+$/, "").toLowerCase())
    );

    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.canonicalLine1,
      userLine2: "Tu en as descendu une.",
    });
    expect(analysis.line2Correct).toBe(true);
    expect(analysis.line2.indefiniteNumeralAccepted).toBe(true);
  });

  it("does not strip une when the noun is still there", () => {
    const kept = dropIndefiniteQuantityToken(
      tokenizeFrench("Tu en as descendu une clé."),
      drill3Roll()
    );
    expect(kept.dropped).toBe(false);
    expect(kept.tokens.some((t) => /cl[eé]/i.test(t))).toBe(true);
  });

  it("does not pass the screenshot la / l'es answer", () => {
    const analysis = analyzeDrillSubmission({
      roll: drill3Roll(),
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    expect(analysis.line2Correct).toBe(false);
  });

  it("rewrites Gemini's prepositional object copy", () => {
    const rewritten = rewriteIndefiniteCodFeedback(SCREENSHOT_FEEDBACK, drill3Roll());
    expect(rewritten.toLowerCase()).not.toMatch(/prepositional object/);
    expect(rewritten.toLowerCase()).toMatch(/indefinite object/);
    expect(rewritten).toMatch(/indefinite un\/une → en/i);
    expect(rewritten).toMatch(/une clé/);
  });

  it("formatGradeFeedback applies the rewrite at Practice render", () => {
    const shown = formatGradeFeedback(SCREENSHOT_FEEDBACK, "avoir", drill3Roll());
    expect(shown).not.toMatch(/prepositional object/i);
    expect(shown).toMatch(/indefinite un\/une → en/i);
  });

  it("guards keep L2 FIX for la but drop the prepositional label", () => {
    const roll = drill3Roll();
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    const guarded = applyMechanicalGuards(
      screenshotGeminiGrade(),
      analysis,
      DRILL3_CANDIDATES,
      roll
    );
    expect(guarded.line2_correct).toBe(false);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/prepositional object/);
    expect(guarded.feedback_summary).toMatch(/indefinite/i);
  });

  it("does not rewrite locative de l'escalier prepositional copy", () => {
    const locative = drill3Roll({
      syntactic_frame: node("frame_labile_intransitive"),
      locked_auxiliary: "être",
      locked_preposition: "de",
      complement_noun: node("noun_escalier"),
      determiner_mode: "definite",
      complement_phrase: "de l'escalier",
    });
    const text =
      "Line 2 failed because the prepositional phrase de l'escalier must be replaced with en.";
    expect(rewriteIndefiniteCodFeedback(text, locative)).toBe(text);
  });
});

describe("Fallback render + grade (no Gemini key)", () => {
  it("cues indefinite un/une → en on the Tu / une clé cloze", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data } = await renderDrillPrompt(drill3Roll());
      expect(lineContainsIndefiniteCodCue(data.line2_instruction)).toBe(true);
      expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\ben\b/);
      expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bune\b/);
      expect(practicePromptIndefiniteCaption(drill3Roll())).toMatch(INDEFINITE_COD_CUE);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });

  it("grades screenshot la as FIX with indefinite mapping copy, not prepositional", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: drill3Roll(),
        prompt: ensureIndefiniteCodCue(drill3Prompt(), drill3Roll()),
        userLine1: SCREENSHOT.userLine1,
        userLine2: SCREENSHOT.userLine2,
      });
      expect(provider).toBe("fallback");
      expect(data.line2_correct).toBe(false);
      expect(data.feedback_summary.toLowerCase()).not.toMatch(/prepositional/);
      expect(data.feedback_summary).toMatch(/indefinite un\/une → en/i);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });

  it("passes Line 2 when the learner keeps une after en", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const prompt = ensureIndefiniteCodCue(drill3Prompt(), drill3Roll());
      const { data } = await gradeDrillResponse({
        roll: drill3Roll(),
        prompt,
        userLine1: SCREENSHOT.canonicalLine1,
        userLine2: "Tu en as descendu une.",
      });
      expect(data.line2_correct).toBe(true);
      expect(data.line1_correct).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Mechanical naturalness chain", () => {
  it("runs ensureIndefiniteCodCue", () => {
    const repaired = applyMechanicalNaturalness(drill3Prompt(), drill3Roll());
    expect(lineContainsIndefiniteCodCue(repaired.line2_instruction)).toBe(true);
    expect(repaired.expected_line2_canonical.toLowerCase()).toMatch(/une/);
  });
});

describe("Practice render wiring", () => {
  it("shows the Line 2 caption and keeps the accent bar hidden on mobile", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("practicePromptIndefiniteCaption");
    expect(src).toContain("ensureIndefiniteCodCue");
    expect(src).toContain("formatGradeFeedback");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
