import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  REWRITE_VERB,
  buildGradedLine2Instruction,
  canonicalLine2PronominalizesSubject,
  ensureLine2InstructionMatchesGrade,
  fixRewriteSpelling,
  line2InstructionLanguage,
  line2InstructionLeaksAnswer,
  line2InstructionReferencesFirstInput,
  rolledSubjectIsNamedNp,
} from "@/lib/llm/line2-instruction";
import { applyMechanicalNaturalness } from "@/lib/llm/naturalness-filter";
import { lineContainsIndefiniteCodCue } from "@/lib/llm/indefinite-cod-cue";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import { PRACTICE_ACCENT_BAR_VISIBILITY_CLASS } from "@/lib/practice-ux";
import type { EngineConfigRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");
const RENDERER = path.resolve(process.cwd(), "src/lib/llm/prompt-renderer.ts");
const FILTER = path.resolve(process.cwd(), "src/lib/llm/naturalness-filter.ts");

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

/** Novice-test-2 drill 6: Rewite + no subject cue; canonical swapped Marie → Elle. */
function drill6Roll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-line2-rewite-marie",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_intransitive"),
    verb: node("verb_descendre"),
    locked_auxiliary: "être",
    locked_preposition: "de",
    complement_noun: node("noun_escalier"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "de l'escalier",
    modifier_adverb: node("adv_immediatement"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_marie"),
    active_mechanics: ["aux_eviction", "fem_plural_agreement", "prep_pronoun_mismatch"],
    stage_audits: [],
    ...overrides,
  };
}

function drill6Prompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "descendre — Passé composé • Déclarative",
    line1_prompt: "Marie ______ immédiatement ______ de l'escalier.",
    line2_instruction:
      "Rewite Line 1 by replacing the prepositional phrase with the correct pronoun.",
    context_hint: "",
    expected_line1_canonical: "Marie est immédiatement descendue de l'escalier.",
    expected_line2_canonical: "Elle en est immédiatement descendue.",
    ...overrides,
  };
}

function tuCleRoll(): RollResult {
  return {
    roll_id: "test-line2-tu-cle",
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
    active_mechanics: ["aux_eviction", "en_no_agreement"],
    stage_audits: [],
  };
}

function tuClePrompt(): PromptRenderOutput {
  return {
    target_verb_display: "descendre — Passé composé • Labile-Transitive (avoir)",
    line1_prompt: "Tu ______ descendu une clé.",
    line2_instruction: "Réécrivez la première phrase en remplaçant le complément par le pronom approprié.",
    context_hint: "",
    expected_line1_canonical: "Tu as descendu une clé.",
    expected_line2_canonical: "Tu en as descendu une.",
  };
}

function assertInstructionMatchesGrade(instruction: string, roll: RollResult) {
  expect(instruction).toContain(REWRITE_VERB);
  expect(instruction).not.toMatch(/\bRewite\b/);
  expect(instruction).not.toMatch(/\bRewrite\b/);
  expect(instruction).not.toMatch(/\bline\s*[12]\b/i);
  expect(line2InstructionLanguage(instruction)).toBe("french");
  expect(line2InstructionLeaksAnswer(instruction, roll)).toBe(false);
  expect(line2InstructionReferencesFirstInput(instruction)).toBe(true);
}

describe("fixRewriteSpelling (novice-test-2 drill 6)", () => {
  it("corrects Rewite to Rewrite", () => {
    expect(
      fixRewriteSpelling(
        "Rewite Line 1 by replacing the prepositional phrase with the correct pronoun."
      )
    ).toBe("Rewrite Line 1 by replacing the prepositional phrase with the correct pronoun.");
  });
});

describe("Subject swap is graded", () => {
  it("treats Marie as a named NP and Elle in the canonical as a pronoun swap", () => {
    const roll = drill6Roll();
    const prompt = drill6Prompt();
    expect(rolledSubjectIsNamedNp(roll)).toBe(true);
    expect(canonicalLine2PronominalizesSubject(prompt, roll)).toBe(true);
  });

  it("does not treat Tu as a named NP", () => {
    expect(rolledSubjectIsNamedNp(tuCleRoll())).toBe(false);
    expect(canonicalLine2PronominalizesSubject(tuClePrompt(), tuCleRoll())).toBe(false);
  });

  it("does not mention a subject swap when the canonical keeps Marie", () => {
    const roll = drill6Roll();
    const prompt = drill6Prompt({
      expected_line2_canonical: "Marie en est immédiatement descendue.",
    });
    expect(canonicalLine2PronominalizesSubject(prompt, roll)).toBe(false);
    const instruction = buildGradedLine2Instruction(prompt, roll);
    expect(instruction).not.toMatch(/sujet/i);
    expect(instruction).toContain(REWRITE_VERB);
  });
});

describe("Line 2 instruction matches grading", () => {
  it("writes the imperative instruction in French naming the complement", () => {
    const roll = drill6Roll({
      clause_form: node("clause_imperative"),
      tense_mood: node("tense_imperatif_present"),
      syntactic_frame: node("frame_labile_transitive"),
      locked_preposition: null,
      complement_phrase: "ces lettres",
      target_clitics: ["les"],
    });
    const instruction = buildGradedLine2Instruction(
      { expected_line2_canonical: "Sortez-les !" },
      roll
    );
    expect(instruction).toBe(
      "Réécrivez l'impératif en remplaçant « ces lettres » par le pronom qui convient."
    );
    expect(line2InstructionLanguage(instruction)).toBe("french");
    expect(line2InstructionReferencesFirstInput(instruction)).toBe(true);
  });

  it("always names the first sentence, never Line 1 or Line 2", () => {
    expect(
      line2InstructionReferencesFirstInput(
        "Réécrivez l'impératif en remplaçant « l'ordinateur » par le pronom qui convient."
      )
    ).toBe(true);
    expect(
      line2InstructionReferencesFirstInput(
        "Réécrivez la phrase en remplaçant « une clé » par le pronom qui convient."
      )
    ).toBe(true);
    expect(
      line2InstructionReferencesFirstInput(
        "Rewite Line 1 by replacing the prepositional phrase with the correct pronoun."
      )
    ).toBe(false);

    const declarative = buildGradedLine2Instruction(
      { expected_line2_canonical: "Elle en est immédiatement descendue." },
      drill6Roll()
    );
    expect(line2InstructionReferencesFirstInput(declarative)).toBe(true);
    expect(declarative).not.toMatch(/\bline\s*[12]\b/i);
  });

  it("repairs the screenshot Rewite copy: French Réécrivez, subject swap, no Hint leak", () => {
    const roll = drill6Roll();
    const repaired = ensureLine2InstructionMatchesGrade(drill6Prompt(), roll);
    assertInstructionMatchesGrade(repaired.line2_instruction, roll);
    expect(repaired.line2_instruction).toMatch(/sujet/i);
    expect(repaired.line2_instruction).toMatch(/pronom correspondant/i);
    expect(repaired.line2_instruction).toMatch(/de l['’]escalier/);
    expect(repaired.line2_instruction).not.toMatch(/\belle\b/i);
  });

  it("does not tell Tu drills to replace the subject", () => {
    const roll = tuCleRoll();
    const repaired = ensureLine2InstructionMatchesGrade(tuClePrompt(), roll);
    assertInstructionMatchesGrade(repaired.line2_instruction, roll);
    expect(repaired.line2_instruction).not.toMatch(/sujet/i);
    expect(repaired.line2_instruction).toMatch(/une clé/);
  });

  it("keeps French only when Gemini mixed Remplacez with Rewrite", () => {
    const mixed = drill6Prompt({
      line2_instruction:
        "Rewrite Line 1. Remplacez le sujet et « de l'escalier » par en (elle + en).",
    });
    const repaired = ensureLine2InstructionMatchesGrade(mixed, drill6Roll());
    expect(line2InstructionLanguage(repaired.line2_instruction)).toBe("french");
    expect(line2InstructionLeaksAnswer(repaired.line2_instruction, drill6Roll())).toBe(false);
  });

  it("flags the screenshot copy as a leak-free but incomplete English typo", () => {
    const raw = drill6Prompt().line2_instruction;
    expect(raw).toMatch(/\bRewite\b/);
    expect(line2InstructionLanguage(raw)).toBe("english");
    expect(raw).not.toMatch(/subject/i);
  });

  it("flags fallback-style parenthetical answers as leaks", () => {
    expect(
      line2InstructionLeaksAnswer(
        'Remplacez le sujet et "de l\'escalier" par des pronoms (elle + en).',
        drill6Roll()
      )
    ).toBe(true);
  });
});

describe("Mechanical naturalness chain", () => {
  it("rewrites drill 6 through applyMechanicalNaturalness", () => {
    const roll = drill6Roll();
    const repaired = applyMechanicalNaturalness(drill6Prompt(), roll);
    assertInstructionMatchesGrade(repaired.line2_instruction, roll);
    expect(repaired.line2_instruction).toMatch(/sujet/i);
  });

  it("does not append the indefinite un/une → en mapping after the French rewrite", () => {
    const repaired = applyMechanicalNaturalness(tuClePrompt(), tuCleRoll());
    assertInstructionMatchesGrade(repaired.line2_instruction, tuCleRoll());
    expect(lineContainsIndefiniteCodCue(repaired.line2_instruction)).toBe(false);
    expect(repaired.line2_instruction).not.toMatch(/sujet/i);
  });
});

describe("Fallback renderer", () => {
  it("emits Réécrivez + subject swap for Marie / de l'escalier, without dumping en", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(6),
        forceClauseNodeId: "clause_declarative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_labile_intransitive",
        forceVerbNodeId: "verb_descendre",
        forceNounNodeId: "noun_escalier",
        forceSubjectNodeId: "subj_marie",
        forceAdverbNodeId: "adv_immediatement",
      });
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(rolledSubjectIsNamedNp(roll)).toBe(true);
      expect(canonicalLine2PronominalizesSubject(data, roll)).toBe(true);
      assertInstructionMatchesGrade(data.line2_instruction, roll);
      expect(data.line2_instruction).toMatch(/sujet/i);
      expect(data.line2_instruction.toLowerCase()).toMatch(/de l['’]escalier/);
      expect(data.expected_line2_canonical.toLowerCase()).toMatch(/^elle\b/);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Practice render wiring", () => {
  it("runs ensureLine2InstructionMatchesGrade on generate and keeps the accent bar off mobile", () => {
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    const renderer = fs.readFileSync(RENDERER, "utf8");
    const filter = fs.readFileSync(FILTER, "utf8");
    const generateHelper = fs.readFileSync(path.resolve(process.cwd(), "src/lib/practice-generate.ts"), "utf8");
    expect(generateHelper).toContain("ensureLine2InstructionMatchesGrade");
    expect(renderer).toContain("ensureLine2InstructionMatchesGrade");
    expect(filter).toContain("ensureLine2InstructionMatchesGrade");
    expect(renderer).toContain("French only");
    expect(renderer).toContain("Réécrivez");
    expect(workspace).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(workspace).toContain("hidden md:block");
    expect(workspace).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("hidden md:block");
    expect(workspace).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
