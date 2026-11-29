import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  formatFrenchComplement,
  getFrameCode,
} from "@/lib/engine/constraints";
import {
  allowsPartitiveDirectObject,
  evaluatePromptNaturalness,
  evaluateRollNaturalness,
  nounAllowsLocativePP,
  repairPromptNaturalness,
  resolveLocativePreposition,
  resolveTransitiveDeterminerMode,
} from "@/lib/engine/naturalness";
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

describe("Lexicon locative tags", () => {
  it("marks marches as COD-only and hôtel as preferring à", () => {
    expect(nounAllowsLocativePP(node("noun_marches"))).toBe(false);
    expect(nounAllowsLocativePP(node("noun_escalier"))).toBe(true);
    expect(nounAllowsLocativePP(node("noun_hotel"))).toBe(true);
    expect(node("noun_hotel").metadata.preferred_locative_prep).toBe("à");
    expect(node("noun_escalier").metadata.preferred_locative_prep).toBe("de");
  });

  it("pairs arriver + hôtel with à, descendre + escalier with de", () => {
    const rng = () => 0.9;
    expect(
      resolveLocativePreposition({
        verb: node("verb_arriver"),
        noun: node("noun_hotel"),
        rng,
      })
    ).toBe("à");
    expect(
      resolveLocativePreposition({
        verb: node("verb_descendre"),
        noun: node("noun_escalier"),
        rng,
      })
    ).toBe("de");
    expect(
      formatFrenchComplement({
        noun: node("noun_hotel"),
        preposition: "à",
        determinerMode: "definite",
      }).complementPhrase
    ).toBe("à l'hôtel");
  });
});

describe("Dice roll natural locatives and definite CODs", () => {
  it("never rolls arriver dans l'hôtel — prefers à l'hôtel", () => {
    const rng = makeSeededRng(21);
    for (let i = 0; i < 20; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng,
        forceClauseNodeId: "clause_declarative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_standard_intransitive",
        forceVerbNodeId: "verb_arriver",
        forceNounNodeId: "noun_hotel",
      });
      expect(roll.locked_preposition).toBe("à");
      expect(roll.complement_phrase).toBe("à l'hôtel");
      expect(roll.complement_phrase).not.toMatch(/dans l['’]hôtel/i);
      expect(roll.target_clitics).toEqual(["y"]);
      expect(evaluateRollNaturalness(roll)).toEqual([]);
    }
  });

  it("never rolls descendre dans les marches", () => {
    const rng = makeSeededRng(22);
    for (let i = 0; i < 30; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng,
        forceClauseNodeId: "clause_declarative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_labile_intransitive",
        forceVerbNodeId: "verb_descendre",
      });
      expect(roll.complement_noun?.lemma).not.toBe("marches");
      expect(roll.complement_phrase).not.toMatch(/dans les marches/i);
      if (roll.complement_noun?.lemma === "escalier") {
        expect(roll.locked_preposition).toBe("de");
        expect(roll.complement_phrase).toBe("de l'escalier");
      }
      expect(evaluateRollNaturalness(roll)).toEqual([]);
    }
  });

  it("uses les marches as a definite COD, not a dans locative", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(23),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_marches",
      forceDeterminerMode: "definite",
    });
    expect(roll.locked_preposition).toBeNull();
    expect(roll.complement_phrase).toBe("les marches");
    expect(roll.target_clitics).toEqual(["les"]);
  });

  it("forced intransitive marches still uses de, never dans", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(24),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_intransitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_marches",
    });
    expect(roll.locked_preposition).toBe("de");
    expect(roll.complement_phrase).toBe("des marches");
    expect(roll.complement_phrase).not.toMatch(/dans les marches/i);
    expect(roll.target_clitics).toEqual(["en"]);
  });

  it("descendre + poubelles is definite les poubelles even when en is requested", () => {
    expect(
      allowsPartitiveDirectObject(
        node("verb_descendre"),
        node("noun_poubelles"),
        "labile_transitive"
      )
    ).toBe(false);
    expect(
      resolveTransitiveDeterminerMode({
        wantEnTrigger: true,
        verb: node("verb_descendre"),
        noun: node("noun_poubelles"),
        frameCode: "labile_transitive",
      })
    ).toBe("definite");

    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(25),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_poubelles",
      forceDeterminerMode: "indefinite_partitive",
    });
    expect(roll.determiner_mode).toBe("definite");
    expect(roll.complement_phrase).toMatch(/^(les|ces|ses|mes|tes) poubelles$/);
    expect(roll.target_clitics).toEqual(["les"]);
    expect(roll.complement_phrase).not.toMatch(/^des poubelles$/);
    expect(evaluateRollNaturalness(roll)).toEqual([]);
  });

  it("still allows attested mass/food partitives (du fromage, des crêpes)", () => {
    expect(
      allowsPartitiveDirectObject(node("verb_acheter"), node("noun_fromage"), "standard_transitive")
    ).toBe(true);
    expect(
      allowsPartitiveDirectObject(node("verb_acheter"), node("noun_crepes"), "standard_transitive")
    ).toBe(true);
    const fromage = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(26),
      forceClauseNodeId: "clause_declarative",
      forceFrameNodeId: "frame_standard_transitive",
      forceVerbNodeId: "verb_acheter",
      forceNounNodeId: "noun_fromage",
      forceDeterminerMode: "indefinite_partitive",
    });
    expect(fromage.complement_phrase).toBe("du fromage");
    const crepes = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(27),
      forceClauseNodeId: "clause_declarative",
      forceFrameNodeId: "frame_standard_transitive",
      forceVerbNodeId: "verb_acheter",
      forceNounNodeId: "noun_crepes",
      forceDeterminerMode: "indefinite_partitive",
    });
    expect(crepes.complement_phrase).toBe("des crêpes");
  });
});

describe("Prompt repair for unnatural locatives and des poubelles", () => {
  it("flags and rewrites the novice-test dans les marches cloze", () => {
    const roll: RollResult = {
      roll_id: "test-dans-les-marches",
      mode_used: "dynamic",
      clause_form: node("clause_declarative"),
      tense_mood: node("tense_passe_compose"),
      syntactic_frame: node("frame_labile_intransitive"),
      verb: node("verb_descendre"),
      locked_auxiliary: "être",
      locked_preposition: "dans",
      complement_noun: node("noun_marches"),
      determiner_mode: "definite",
      determiner_surface: "les",
      complement_phrase: "dans les marches",
      modifier_adverb: node("adv_immediatement"),
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["y"],
      subject: node("subj_les_etudiants"),
      active_mechanics: ["aux_eviction", "prep_pronoun_mismatch"],
      stage_audits: [],
    };
    const prompt: PromptRenderOutput = {
      target_verb_display: "descendre — Passé composé • Labile-Intransitive",
      line1_prompt: "Les étudiants ______ immédiatement ______ dans les marches.",
      line2_instruction: "Remplacez le groupe prépositionnel par y.",
      context_hint: "",
      expected_line1_canonical: "Les étudiants sont immédiatement descendus dans les marches.",
      expected_line2_canonical: "Ils y sont immédiatement descendus.",
    };
    expect(evaluatePromptNaturalness(prompt, roll).some((i) => i.code === "unnatural_locative")).toBe(
      true
    );
    const repaired = repairPromptNaturalness(prompt, roll);
    expect(repaired.line1_prompt).not.toMatch(/dans les marches/i);
    expect(repaired.expected_line1_canonical).not.toMatch(/dans les marches/i);
    expect(repaired.line1_prompt).toMatch(/des marches/);
    expect(repaired.expected_line1_canonical).toMatch(/des marches/);
  });

  it("rewrites arriver dans l'hôtel to à l'hôtel", () => {
    const roll: RollResult = {
      roll_id: "test-dans-hotel",
      mode_used: "dynamic",
      clause_form: node("clause_negative"),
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
      active_mechanics: ["fem_plural_agreement", "prep_pronoun_mismatch"],
      stage_audits: [],
    };
    const prompt: PromptRenderOutput = {
      target_verb_display: "arriver — Passé composé • Négative",
      line1_prompt: "Vous ne ______ pas ______ dans l'hôtel.",
      line2_instruction: "Pronominalisez.",
      context_hint: "",
      expected_line1_canonical: "Vous n'êtes pas arrivées dans l'hôtel.",
      expected_line2_canonical: "Vous n'y êtes pas arrivées.",
    };
    const repaired = applyMechanicalNaturalness(prompt, roll);
    expect(repaired.line1_prompt).toContain("à l'hôtel");
    expect(repaired.line1_prompt).not.toMatch(/dans l['’]hôtel/i);
    expect(repaired.expected_line1_canonical).toContain("à l'hôtel");
  });

  it("rewrites des poubelles to les poubelles on a definite roll", () => {
    const roll: RollResult = {
      roll_id: "test-des-poubelles",
      mode_used: "dynamic",
      clause_form: node("clause_negative"),
      tense_mood: node("tense_passe_compose"),
      syntactic_frame: node("frame_labile_transitive"),
      verb: node("verb_descendre"),
      locked_auxiliary: "avoir",
      locked_preposition: null,
      complement_noun: node("noun_poubelles"),
      determiner_mode: "definite",
      determiner_surface: "les",
      complement_phrase: "les poubelles",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["les"],
      subject: node("subj_les_voyageuses"),
      active_mechanics: ["aux_eviction", "direct_object_agreement"],
      stage_audits: [],
    };
    const prompt: PromptRenderOutput = {
      target_verb_display: "descendre — Passé composé • Négative",
      line1_prompt: "Les voyageuses ne ______ pas ______ des poubelles.",
      line2_instruction: "Remplacez « des poubelles » par en.",
      context_hint: "",
      expected_line1_canonical: "Les voyageuses n'ont pas descendu des poubelles.",
      expected_line2_canonical: "Elles n'en ont pas descendu.",
    };
    expect(evaluatePromptNaturalness(prompt, roll).some((i) => i.code === "prompt_partitive_cod")).toBe(
      true
    );
    const repaired = repairPromptNaturalness(prompt, roll);
    expect(repaired.line1_prompt).toContain("les poubelles");
    expect(repaired.line1_prompt).not.toMatch(/\bdes poubelles\b/);
    expect(repaired.expected_line1_canonical).toContain("les poubelles");
    expect(repaired.expected_line2_canonical.toLowerCase()).toMatch(/\bles\b/);
    expect(repaired.expected_line2_canonical.toLowerCase()).not.toMatch(/\ben\b/);
  });

  it("fallback renderer for arriver + hôtel never surfaces dans l'hôtel", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(28),
        forceClauseNodeId: "clause_negative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_standard_intransitive",
        forceVerbNodeId: "verb_arriver",
        forceNounNodeId: "noun_hotel",
      });
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(data.line1_prompt).toContain("à l'hôtel");
      expect(data.line1_prompt).not.toMatch(/dans l['’]hôtel/i);
      expect(data.expected_line1_canonical).toContain("à l'hôtel");
      expect(evaluatePromptNaturalness(data, roll)).toEqual([]);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });

  it("fallback renderer for descendre + poubelles uses les, not des", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(29),
        forceClauseNodeId: "clause_negative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_labile_transitive",
        forceVerbNodeId: "verb_descendre",
        forceNounNodeId: "noun_poubelles",
        forceDeterminerMode: "indefinite_partitive",
      });
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(getFrameCode(roll.syntactic_frame)).toBe("labile_transitive");
      expect(data.line1_prompt.toLowerCase()).toMatch(/\b(les|ces|ses|mes|tes) poubelles\b/);
      expect(data.line1_prompt).not.toMatch(/\bdes poubelles\b/i);
      expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bles\b/);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
