import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { analyzeDrillSubmission } from "@/lib/grade-match";
import {
  adverbGoesBetweenAuxAndParticiple,
  clozeHasAdverbBetweenBlanks,
  ensureAdverbPositionLocked,
  getAdverbPosition,
} from "@/lib/llm/adverb-position";
import { applyMechanicalNaturalness } from "@/lib/llm/naturalness-filter";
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

/** Novice-test drill 9: adverb after the object while drill 5 grades aux–pp order. */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-adverb-after-object",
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

function screenshotPrompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Négative",
    line1_prompt: "Julien n'a ______ pas ______ des cartons immédiatement.",
    line2_instruction: "Remplacez le sujet et « des cartons » par des pronoms (il + en).",
    context_hint: "",
    expected_line1_canonical: "Julien n'a pas sorti des cartons immédiatement.",
    expected_line2_canonical: "Il n'en a pas sorti immédiatement.",
    ...overrides,
  };
}

describe("Adverb position metadata", () => {
  it("tags immédiatement as between auxiliary and past participle", () => {
    expect(getAdverbPosition(node("adv_immediatement"))).toBe("between_aux_and_pp");
    expect(getAdverbPosition(node("adv_deja"))).toBe("between_aux_and_pp");
    expect(getAdverbPosition(node("adv_vite"))).toBe("after_verb");
    expect(getAdverbPosition(node("adv_hier"))).toBe("sentence_edge");
  });

  it("places short adverbs between aux and pp in compound tenses only", () => {
    expect(adverbGoesBetweenAuxAndParticiple(screenshotRoll())).toBe(true);
    expect(
      adverbGoesBetweenAuxAndParticiple(screenshotRoll({ modifier_adverb: node("adv_vite") }))
    ).toBe(false);
    expect(
      adverbGoesBetweenAuxAndParticiple(
        screenshotRoll({ tense_mood: node("tense_indicatif_present") })
      )
    ).toBe(false);
    expect(
      adverbGoesBetweenAuxAndParticiple(
        screenshotRoll({ tense_mood: node("tense_futur_proche") })
      )
    ).toBe(false);
  });
});

describe("Lock adverb between cloze blanks", () => {
  it("moves immédiatement off the object and between the blanks on the drill 9 cloze", () => {
    const repaired = ensureAdverbPositionLocked(screenshotPrompt(), screenshotRoll());

    expect(repaired.line1_prompt).toBe("Julien n'a ______ pas immédiatement ______ des cartons.");
    expect(clozeHasAdverbBetweenBlanks(repaired.line1_prompt, "immédiatement")).toBe(true);
    expect(repaired.line1_prompt).not.toMatch(/cartons immédiatement/i);

    expect(repaired.expected_line1_canonical).toBe(
      "Julien n'a pas immédiatement sorti des cartons."
    );
    expect(repaired.expected_line2_canonical).toBe("Il n'en a pas immédiatement sorti.");
  });

  it("splits a single blank around immédiatement", () => {
    const repaired = ensureAdverbPositionLocked(
      screenshotPrompt({
        line1_prompt: "Claire et Sophie _______ les cartons immédiatement.",
        expected_line1_canonical: "Claire et Sophie ont monté les cartons immédiatement.",
        expected_line2_canonical: "Elles les ont montés immédiatement.",
      }),
      screenshotRoll({
        clause_form: node("clause_declarative"),
        syntactic_frame: node("frame_standard_transitive"),
        verb: node("verb_monter"),
        complement_noun: node("noun_cartons"),
        determiner_mode: "definite",
        determiner_surface: "les",
        complement_phrase: "les cartons",
        target_clitics: ["les"],
        subject: node("subj_claire_et_sophie"),
      })
    );

    expect(repaired.line1_prompt).toBe("Claire et Sophie ______ immédiatement ______ les cartons.");
    expect(repaired.expected_line1_canonical).toBe(
      "Claire et Sophie ont immédiatement monté les cartons."
    );
    expect(repaired.expected_line2_canonical).toBe("Elles les ont immédiatement montés.");
  });

  it("is idempotent when the adverb is already between the blanks", () => {
    const locked = screenshotPrompt({
      line1_prompt: "Julien n'a ______ pas immédiatement ______ de cartons.",
      expected_line1_canonical: "Julien n'a pas immédiatement sorti de cartons.",
      expected_line2_canonical: "Il n'en a pas immédiatement sorti.",
    });
    const repaired = ensureAdverbPositionLocked(locked, screenshotRoll());
    expect(repaired.line1_prompt).toBe(locked.line1_prompt);
    expect(repaired.expected_line1_canonical).toBe(locked.expected_line1_canonical);
    expect(repaired.expected_line2_canonical).toBe(locked.expected_line2_canonical);
  });

  it("leaves after_verb adverbs after the object", () => {
    const roll = screenshotRoll({ modifier_adverb: node("adv_vite") });
    const prompt = screenshotPrompt({
      line1_prompt: "Julien n'a ______ pas ______ de cartons vite.",
      expected_line1_canonical: "Julien n'a pas sorti de cartons vite.",
      expected_line2_canonical: "Il n'en a pas sorti vite.",
    });
    const repaired = ensureAdverbPositionLocked(prompt, roll);
    expect(repaired.line1_prompt).toBe(prompt.line1_prompt);
    expect(repaired.expected_line1_canonical).toBe(prompt.expected_line1_canonical);
  });

  it("mechanical naturalness also repairs de/des and then locks the adverb", () => {
    const repaired = applyMechanicalNaturalness(screenshotPrompt(), screenshotRoll());
    expect(repaired.line1_prompt).toBe("Julien ne ______ pas immédiatement sorti de cartons.");
    expect(repaired.line1_prompt).not.toMatch(/\bdes cartons\b/);
    expect(repaired.line1_prompt).not.toMatch(/n['’]a/i);
    expect(repaired.expected_line1_canonical).toBe(
      "Julien n'a pas immédiatement sorti de cartons."
    );
  });
});

describe("Fallback renderer + forced adverb roll", () => {
  it("forces adv_immediatement onto the roll", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(3),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_sortir",
      forceNounNodeId: "noun_cartons",
      forceDeterminerMode: "indefinite",
      forceSubjectNodeId: "subj_julien",
      forceAdverbNodeId: "adv_immediatement",
    });
    expect(roll.modifier_adverb?.node_id).toBe("adv_immediatement");
    expect(adverbGoesBetweenAuxAndParticiple(roll)).toBe(true);
  });

  it("puts immédiatement between the blanks, not after the object", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(3),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_sortir",
      forceNounNodeId: "noun_cartons",
      forceDeterminerMode: "indefinite",
      forceSubjectNodeId: "subj_julien",
      forceAdverbNodeId: "adv_immediatement",
    });
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(data.line1_prompt.toLowerCase()).toMatch(/pas\s+immédiatement\s+sorti/);
      expect(data.line1_prompt).not.toMatch(/n['’]a/i);
      expect(data.line1_prompt).not.toMatch(/cartons\s+immédiatement/i);
      expect(data.expected_line1_canonical.toLowerCase()).toMatch(
        /pas\s+immédiatement\s+sorti/
      );
      expect(data.expected_line1_canonical).not.toMatch(/cartons\s+immédiatement/i);
      expect(data.expected_line2_canonical.toLowerCase()).toMatch(
        /pas\s+immédiatement\s+sorti/
      );
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Grading matches the locked cloze order", () => {
  it("passes the aux–pp order the cloze now models", () => {
    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: "Julien n'a pas immédiatement sorti de cartons.",
      canonicalLine2: "Il n'en a pas immédiatement sorti.",
      userLine1: "Julien n'a pas immédiatement sorti de cartons.",
      userLine2: "Il n'en a pas immédiatement sorti.",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);
  });

  it("rejects the after-object order the old cloze printed", () => {
    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: "Julien n'a pas immédiatement sorti de cartons.",
      canonicalLine2: "Il n'en a pas immédiatement sorti.",
      userLine1: "Julien n'a pas sorti de cartons immédiatement.",
      userLine2: "Il n'en a pas sorti immédiatement.",
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line2Correct).toBe(false);
    expect(analysis.line1.adverbParticipleOrderMismatch).toBe(true);
    expect(analysis.line2.adverbParticipleOrderMismatch).toBe(true);
  });
});
