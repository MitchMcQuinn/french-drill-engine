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
  extractObjectArticle,
  inferNounCountability,
  nounAllowsPartitiveReading,
  repairPromptNaturalness,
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

/** Production screenshot: partitive "du dictionnaire" as a labile-transitive COD. */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-du-dictionnaire",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_descendre"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_dictionnaire"),
    determiner_mode: "definite",
    determiner_surface: "le",
    complement_phrase: "le dictionnaire",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["le"],
    subject: node("subj_les_etudiants"),
    active_mechanics: ["aux_eviction", "direct_object_agreement", "negation_framing", "prep_pronoun_mismatch"],
    stage_audits: [],
    ...overrides,
  };
}

function screenshotPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "descendre — Passé composé • Négative",
    line1_prompt: "Les ______ n'ont pas descendu du dictionnaire de la bibliothèque.",
    line2_instruction: "Remplacez le sujet et « du dictionnaire » par des pronoms (ils + en).",
    context_hint: "",
    expected_line1_canonical: "Les étudiants n'ont pas descendu du dictionnaire de la bibliothèque.",
    expected_line2_canonical: "Ils n'en ont pas descendu de la bibliothèque.",
  };
}

describe("Lexicon collocation constraints", () => {
  it("tags dictionnaire as countable and rejects partitive as a COD", () => {
    const dictionnaire = node("noun_dictionnaire");
    const descendre = node("verb_descendre");
    expect(inferNounCountability(dictionnaire)).toBe("countable");
    expect(nounAllowsPartitiveReading(dictionnaire)).toBe(false);
    expect(
      allowsPartitiveDirectObject(descendre, dictionnaire, "labile_transitive")
    ).toBe(false);
  });

  it("still allows attested partitive CODs like acheter du fromage", () => {
    expect(
      allowsPartitiveDirectObject(node("verb_acheter"), node("noun_fromage"), "standard_transitive")
    ).toBe(true);
    expect(
      formatFrenchComplement({
        noun: node("noun_fromage"),
        preposition: null,
        determinerMode: "indefinite_partitive",
      }).complementPhrase
    ).toBe("du fromage");
  });

  it("formats countable indefinite as un/une, never du/de la", () => {
    expect(
      formatFrenchComplement({
        noun: node("noun_dictionnaire"),
        preposition: null,
        determinerMode: "indefinite",
      }).complementPhrase
    ).toBe("un dictionnaire");
    expect(
      formatFrenchComplement({
        noun: node("noun_valise"),
        preposition: null,
        determinerMode: "indefinite",
      }).complementPhrase
    ).toBe("une valise");
    expect(
      formatFrenchComplement({
        noun: node("noun_dictionnaire"),
        preposition: null,
        determinerMode: "definite",
      }).complementPhrase
    ).toBe("le dictionnaire");
  });

  it("coerces a partitive request on descendre + dictionnaire to indefinite un", () => {
    expect(
      resolveTransitiveDeterminerMode({
        wantEnTrigger: true,
        verb: node("verb_descendre"),
        noun: node("noun_dictionnaire"),
        frameCode: "labile_transitive",
      })
    ).toBe("indefinite");
  });
});

describe("Dice roll never emits du dictionnaire as a COD", () => {
  it("forced descendre + dictionnaire + partitive request yields un dictionnaire → en", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(7),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_dictionnaire",
      forceDeterminerMode: "indefinite_partitive",
    });
    expect(roll.complement_phrase).toBe("un dictionnaire");
    expect(roll.determiner_mode).toBe("indefinite");
    expect(roll.target_clitics).toEqual(["en"]);
    expect(roll.complement_phrase).not.toMatch(/\bdu dictionnaire\b/);
    expect(evaluateRollNaturalness(roll)).toEqual([]);
  });

  it("forced descendre + dictionnaire + definite yields le dictionnaire → le", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(8),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_dictionnaire",
      forceDeterminerMode: "definite",
    });
    expect(roll.complement_phrase).toBe("le dictionnaire");
    expect(roll.target_clitics).toEqual(["le"]);
  });

  it("never produces partitive du/de la on countable labile-transitive objects", () => {
    const rng = makeSeededRng(225);
    for (let i = 0; i < 40; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng,
        forceClauseNodeId: "clause_negative",
        forceFrameNodeId: "frame_labile_transitive",
        forceVerbNodeId: "verb_descendre",
      });
      expect(evaluateRollNaturalness(roll)).toEqual([]);
      if (roll.complement_noun?.lemma === "dictionnaire") {
        expect(roll.complement_phrase).not.toMatch(/^du dictionnaire$/);
      }
      if (
        roll.determiner_mode === "indefinite_partitive" &&
        roll.complement_noun &&
        getFrameCode(roll.syntactic_frame) === "labile_transitive"
      ) {
        expect(
          allowsPartitiveDirectObject(roll.verb, roll.complement_noun, "labile_transitive")
        ).toBe(true);
      }
    }
  });
});

describe("Naturalness filter (screenshot: du dictionnaire → le/un dictionnaire)", () => {
  it("flags the screenshot canonical as unnatural against a definite roll", () => {
    const issues = evaluatePromptNaturalness(screenshotPrompt(), screenshotRoll());
    expect(issues.some((i) => i.code === "prompt_partitive_cod")).toBe(true);
    expect(issues.some((i) => i.code === "line2_en_for_definite_object")).toBe(true);
  });

  it("repairs screenshot Line 1 to le dictionnaire and Line 2 en → l'", () => {
    const repaired = repairPromptNaturalness(screenshotPrompt(), screenshotRoll());
    expect(repaired.expected_line1_canonical).toBe(
      "Les étudiants n'ont pas descendu le dictionnaire de la bibliothèque."
    );
    expect(repaired.expected_line1_canonical).not.toMatch(/\bdu dictionnaire\b/);
    expect(repaired.line1_prompt).toContain("le dictionnaire");
    expect(repaired.line1_prompt).not.toMatch(/\bdu dictionnaire\b/);
    expect(repaired.expected_line2_canonical).toBe(
      "Ils ne l'ont pas descendu de la bibliothèque."
    );
    expect(repaired.expected_line2_canonical).not.toMatch(/\ben\b/);
    expect(evaluatePromptNaturalness(repaired, screenshotRoll())).toEqual([]);
  });

  it("repairs screenshot partitive to un dictionnaire and keeps en when the roll is indefinite", () => {
    const roll = screenshotRoll({
      determiner_mode: "indefinite",
      determiner_surface: "un",
      complement_phrase: "un dictionnaire",
      target_clitics: ["en"],
      active_mechanics: ["aux_eviction", "en_no_agreement", "negation_framing"],
    });
    const repaired = repairPromptNaturalness(screenshotPrompt(), roll);
    expect(repaired.expected_line1_canonical).toContain("un dictionnaire");
    expect(repaired.expected_line1_canonical).not.toMatch(/\bdu dictionnaire\b/);
    expect(repaired.expected_line2_canonical).toBe(
      "Ils n'en ont pas descendu de la bibliothèque."
    );
  });

  it("does not rewrite intransitive de l'escalier as if it were a partitive COD", () => {
    const roll = screenshotRoll({
      syntactic_frame: node("frame_labile_intransitive"),
      locked_auxiliary: "être",
      locked_preposition: "de",
      complement_noun: node("noun_escalier"),
      determiner_mode: "definite",
      determiner_surface: "l'",
      complement_phrase: "de l'escalier",
      target_clitics: ["en"],
    });
    const prompt: PromptRenderOutput = {
      target_verb_display: "descendre — Passé composé",
      line1_prompt: "Les étudiants ne ______ pas ______ de l'escalier.",
      line2_instruction: "Pronominalisez.",
      context_hint: "",
      expected_line1_canonical: "Les étudiants ne sont pas descendus de l'escalier.",
      expected_line2_canonical: "Ils n'en sont pas descendus.",
    };
    const repaired = applyMechanicalNaturalness(prompt, roll);
    expect(repaired.expected_line1_canonical).toContain("de l'escalier");
    expect(extractObjectArticle("du dictionnaire", node("noun_dictionnaire"))).toBe("du");
  });

  it("fallback renderer for descendre + dictionnaire never surfaces du dictionnaire", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(11),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_dictionnaire",
      forceDeterminerMode: "indefinite_partitive",
    });
    const { data, provider } = await renderDrillPrompt(roll);
    expect(provider).toBe("fallback");
    expect(data.expected_line1_canonical.toLowerCase()).toContain("un dictionnaire");
    expect(data.expected_line1_canonical).not.toMatch(/\bdu dictionnaire\b/i);
    expect(data.line1_prompt).not.toMatch(/\bdu dictionnaire\b/i);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\ben\b/);
    expect(evaluatePromptNaturalness(data, roll)).toEqual([]);
  });
});
