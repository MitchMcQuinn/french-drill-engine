import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  alignDrillToClozePolarity,
  clozeHasNePas,
  promptHasNegativeCloze,
  remapClausePolarityNodeId,
  remapGradeNodesToClausePolarity,
} from "@/lib/engine/clause-polarity";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import type { EngineConfigRecord, PromptRenderOutput, RollResult } from "@/lib/types";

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

/** Novice-test screenshot: Déclarative chip on "Vous ne ______ pas ______ dans l'hôtel." */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-declarative-vs-negative",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_standard_intransitive"),
    verb: node("verb_arriver"),
    locked_auxiliary: "être",
    locked_preposition: "dans",
    complement_noun: node("noun_hotel"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "dans l'hôtel",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["y"],
    subject: node("subj_vous"),
    active_mechanics: ["fem_plural_agreement", "prep_pronoun_mismatch", "elision_liaison"],
    stage_audits: [
      {
        stage: 0,
        name: "Clause Form / Transformation",
        selected_node_id: "clause_declarative",
        selected_label: "Déclarative",
        candidate_count: 2,
        pruned_reasons: [],
        effective_probability: 50,
      },
    ],
    ...overrides,
  };
}

function screenshotPrompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "arriver — Passé composé • Déclarative",
    line1_prompt: "Vous ne ______ pas ______ dans l'hôtel.",
    line2_instruction:
      "Réécrivez la phrase en remplaçant le complément circonstanciel par le pronom adverbial approprié.",
    context_hint: "",
    expected_line1_canonical: "Vous n'êtes pas arrivées dans l'hôtel.",
    expected_line2_canonical: "Vous n'y êtes pas arrivées.",
    ...overrides,
  };
}

describe("ne…pas cloze detection", () => {
  it("matches the novice-test screenshot cloze and n'êtes pas canonical", () => {
    expect(clozeHasNePas("Vous ne ______ pas ______ dans l'hôtel.")).toBe(true);
    expect(clozeHasNePas("Vous n'êtes pas arrivées dans l'hôtel.")).toBe(true);
    expect(clozeHasNePas("Vous n’êtes pas arrivées dans l’hôtel.")).toBe(true);
    expect(clozeHasNePas("Les étudiants n'ont pas descendu le dictionnaire.")).toBe(true);
  });

  it("does not treat an affirmative cloze as negative", () => {
    expect(clozeHasNePas("Vous ______ dans l'hôtel.")).toBe(false);
    expect(clozeHasNePas("Vous êtes arrivées dans l'hôtel.")).toBe(false);
    expect(clozeHasNePas("Claire et Sophie ont passé le test.")).toBe(false);
  });
});

describe("alignDrillToClozePolarity (screenshot: Déclarative chip vs ne…pas)", () => {
  it("rewrites a Déclarative roll to Négative when the cloze has ne…pas", () => {
    const { roll, prompt } = alignDrillToClozePolarity(screenshotRoll(), screenshotPrompt(), SEED_NODES);

    expect(roll.clause_form.node_id).toBe("clause_negative");
    expect(roll.clause_form.lemma).toBe("Négative");
    expect(roll.active_mechanics).toContain("negation_framing");
    expect(roll.stage_audits[0]?.selected_node_id).toBe("clause_negative");
    expect(roll.stage_audits[0]?.selected_label).toBe("Négative");
    expect(prompt.target_verb_display).toBe("arriver — Passé composé • Négative");
    expect(promptHasNegativeCloze(prompt)).toBe(true);
  });

  it("rewrites a Négative roll to Déclarative when the cloze is affirmative", () => {
    const { roll, prompt } = alignDrillToClozePolarity(
      screenshotRoll({
        clause_form: node("clause_negative"),
        active_mechanics: ["fem_plural_agreement", "negation_framing"],
      }),
      screenshotPrompt({
        target_verb_display: "arriver — Passé composé • Négative",
        line1_prompt: "Vous ______ dans l'hôtel.",
        expected_line1_canonical: "Vous êtes arrivées dans l'hôtel.",
        expected_line2_canonical: "Vous y êtes arrivées.",
      }),
      SEED_NODES
    );

    expect(roll.clause_form.node_id).toBe("clause_declarative");
    expect(roll.clause_form.lemma).toBe("Déclarative");
    expect(roll.active_mechanics).not.toContain("negation_framing");
    expect(prompt.target_verb_display).toBe("arriver — Passé composé • Déclarative");
  });

  it("leaves interrogative rolls alone even if they contain ne…pas", () => {
    const { roll } = alignDrillToClozePolarity(
      screenshotRoll({ clause_form: node("clause_interrogative") }),
      screenshotPrompt({
        target_verb_display: "arriver — Passé composé • Interrogative",
        line1_prompt: "Est-ce que vous ne ______ pas ______ dans l'hôtel ?",
        expected_line1_canonical: "Est-ce que vous n'êtes pas arrivées dans l'hôtel ?",
      }),
      SEED_NODES
    );
    expect(roll.clause_form.node_id).toBe("clause_interrogative");
  });

  it("is a no-op when the chip already matches the cloze", () => {
    const original = screenshotRoll({
      clause_form: node("clause_negative"),
      active_mechanics: ["fem_plural_agreement", "negation_framing"],
    });
    const { roll } = alignDrillToClozePolarity(
      original,
      screenshotPrompt({ target_verb_display: "arriver — Passé composé • Négative" }),
      SEED_NODES
    );
    expect(roll.clause_form.node_id).toBe("clause_negative");
    expect(roll.stage_audits[0]?.pruned_reasons).toEqual([]);
  });
});

describe("Analytics weight node remap", () => {
  it("maps clause_declarative credit onto clause_negative for a negative cloze", () => {
    const { roll } = alignDrillToClozePolarity(screenshotRoll(), screenshotPrompt(), SEED_NODES);
    expect(remapClausePolarityNodeId("clause_declarative", roll)).toBe("clause_negative");

    const remapped = remapGradeNodesToClausePolarity(
      {
        error_nodes: ["clause_declarative", "aux_eviction"],
        mastered_nodes: ["clause_negative", "verb_arriver"],
      },
      roll
    );
    expect(remapped.error_nodes).toEqual(["clause_negative", "aux_eviction"]);
    expect(remapped.mastered_nodes).not.toContain("clause_declarative");
    expect(remapped.mastered_nodes).not.toContain("clause_negative");
    expect(remapped.mastered_nodes).toContain("verb_arriver");
  });
});

describe("Fallback generation cloze matches the clause chip", () => {
  it("surfaces ne…pas in the Line 1 cloze when the roll is Négative", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(3),
        forceClauseNodeId: "clause_negative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_standard_intransitive",
        forceVerbNodeId: "verb_arriver",
        forceNounNodeId: "noun_hotel",
      });
      const { data, provider } = await renderDrillPrompt(roll);
      const aligned = alignDrillToClozePolarity(roll, data, SEED_NODES);
      expect(provider).toBe("fallback");
      expect(aligned.roll.clause_form.lemma).toBe("Négative");
      expect(clozeHasNePas(aligned.prompt.line1_prompt)).toBe(true);
      expect(clozeHasNePas(aligned.prompt.expected_line1_canonical)).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });

  it("does not insert ne…pas when the roll is Déclarative", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(4),
        forceClauseNodeId: "clause_declarative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_standard_intransitive",
        forceVerbNodeId: "verb_arriver",
        forceNounNodeId: "noun_hotel",
      });
      const { data, provider } = await renderDrillPrompt(roll);
      const aligned = alignDrillToClozePolarity(roll, data, SEED_NODES);
      expect(provider).toBe("fallback");
      expect(aligned.roll.clause_form.lemma).toBe("Déclarative");
      expect(clozeHasNePas(aligned.prompt.line1_prompt)).toBe(false);
      expect(clozeHasNePas(aligned.prompt.expected_line1_canonical)).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Grading a negative cloze never credits clause_declarative", () => {
  it("penalizes/mastered-lists Négative for the screenshot mismatch payload", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: screenshotRoll(),
        prompt: screenshotPrompt(),
        userLine1: "Vous avez arrive dans l'hotel.",
        userLine2: "Vous y avez arrive.",
      });
      expect(provider).toBe("fallback");
      const credited = [...data.error_nodes, ...data.mastered_nodes];
      expect(credited).not.toContain("clause_declarative");
      expect(credited).toContain("clause_negative");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
