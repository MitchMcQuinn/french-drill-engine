import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  clozeRevealsConjugatedAux,
  clozeRevealsConjugatedPresent,
  clozeRevealsLine1Participle,
  ensureClozeVerbBlanksConsistent,
  line1ClozeBlankPattern,
  line1ParticipleSurface,
  line1PresentVerbSurface,
} from "@/lib/llm/cloze-verb-blanks";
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

function blankCount(text: string): number {
  return (text.match(/_{3,}/g) ?? []).length;
}

/** Novice-test drill 9: n'a pre-filled, two leftover blanks. */
function drill9Roll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-drill9-extra-blank",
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

function drill9Prompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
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

/** Novice-test drill 6: aux-only blank while agreement is in play. */
function drill6Roll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-drill6-aux-only",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_intransitive"),
    verb: node("verb_descendre"),
    locked_auxiliary: "être",
    locked_preposition: "dans",
    complement_noun: node("noun_bibliotheque"),
    determiner_mode: "definite",
    determiner_surface: "la",
    complement_phrase: "dans la bibliothèque",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["y"],
    subject: node("subj_claire_et_sophie"),
    active_mechanics: ["aux_eviction", "fem_plural_agreement", "prep_pronoun_mismatch"],
    stage_audits: [],
    ...overrides,
  };
}

function drill6Prompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "descendre — Passé composé • Labile-Intransitive",
    line1_prompt: "Claire et Sophie ______ descendues dans la bibliothèque pour chercher des livres rares.",
    line2_instruction:
      "Réécrivez la première ligne en remplaçant le sujet par le pronom personnel sujet et le complément adverbial par le pronom « y ».",
    context_hint: "",
    expected_line1_canonical:
      "Claire et Sophie sont descendues dans la bibliothèque pour chercher des livres rares.",
    expected_line2_canonical: "Elles y sont descendues pour chercher des livres rares.",
    ...overrides,
  };
}

describe("line1ClozeBlankPattern", () => {
  it("uses aux_only for aux_eviction without Line 1 agreement (drill 9)", () => {
    expect(line1ClozeBlankPattern(drill9Roll())).toBe("aux_only");
    expect(line1ParticipleSurface(drill9Roll())).toBe("sorti");
  });

  it("uses aux_and_participle when feminine/plural agreement is active (drill 6)", () => {
    expect(line1ClozeBlankPattern(drill6Roll())).toBe("aux_and_participle");
  });

  it("uses aux_only for masculine singular être aux_eviction", () => {
    const roll = drill6Roll({
      subject: node("subj_julien"),
      active_mechanics: ["aux_eviction", "prep_pronoun_mismatch"],
    });
    expect(line1ClozeBlankPattern(roll)).toBe("aux_only");
    expect(line1ParticipleSurface(roll)).toBe("descendu");
  });
});

describe("Drill 9: never pre-fill n'a with two leftover blanks", () => {
  it("strips n'a and keeps a single aux blank with sorti visible", () => {
    const repaired = ensureClozeVerbBlanksConsistent(drill9Prompt(), drill9Roll());

    expect(clozeRevealsConjugatedAux(repaired.line1_prompt)).toBe(false);
    expect(repaired.line1_prompt).not.toMatch(/n['’]a/i);
    expect(repaired.line1_prompt).toMatch(/\bne\b/i);
    expect(blankCount(repaired.line1_prompt)).toBe(1);
    expect(repaired.line1_prompt).toMatch(/ne ______ pas sorti/i);
    expect(repaired.line1_prompt).toContain("sorti");
  });

  it("mechanical chain also moves immédiatement before the visible participle", () => {
    const repaired = applyMechanicalNaturalness(drill9Prompt(), drill9Roll());

    expect(repaired.line1_prompt).toBe("Julien ne ______ pas immédiatement sorti de cartons.");
    expect(repaired.line1_prompt).not.toMatch(/n['’]a/i);
    expect(blankCount(repaired.line1_prompt)).toBe(1);
    expect(repaired.line1_prompt).not.toMatch(/cartons immédiatement/i);
  });

  it("repairs n'a pas ______ (aux given, participle blanked) the same way", () => {
    const repaired = ensureClozeVerbBlanksConsistent(
      drill9Prompt({ line1_prompt: "Julien n'a pas ______ de cartons." }),
      drill9Roll({ modifier_adverb: null })
    );
    expect(repaired.line1_prompt).toMatch(/ne ______ pas sorti/i);
    expect(repaired.line1_prompt).not.toMatch(/n['’]a/i);
    expect(blankCount(repaired.line1_prompt)).toBe(1);
  });
});

describe("Drill 6: agreement drills blank the given participle", () => {
  it("does not leave descendues visible when fem_plural_agreement is active", () => {
    const repaired = ensureClozeVerbBlanksConsistent(drill6Prompt(), drill6Roll());

    expect(clozeRevealsLine1Participle(repaired.line1_prompt, drill6Roll())).toBe(false);
    expect(repaired.line1_prompt).not.toMatch(/descendues/i);
    expect(clozeRevealsConjugatedAux(repaired.line1_prompt)).toBe(false);
    expect(repaired.line1_prompt).toMatch(/Claire et Sophie _{3,}/);
    expect(repaired.line1_prompt).toContain("dans la bibliothèque");
  });

  it("is idempotent on an already-correct two-blank negative cloze", () => {
    const roll = drill6Roll({
      clause_form: node("clause_negative"),
      active_mechanics: [
        "aux_eviction",
        "fem_plural_agreement",
        "prep_pronoun_mismatch",
        "negation_framing",
      ],
    });
    const prompt = drill6Prompt({
      line1_prompt: "Claire et Sophie ne ______ pas ______ dans la bibliothèque.",
    });
    const repaired = ensureClozeVerbBlanksConsistent(prompt, roll);
    expect(repaired.line1_prompt).toBe(prompt.line1_prompt);
    expect(blankCount(repaired.line1_prompt)).toBe(2);
  });
});

describe("Fallback renderer matches the mechanic's blank pattern", () => {
  it("Julien + sortir + négative blanks aux only and shows sorti", async () => {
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
    expect(line1ClozeBlankPattern(roll)).toBe("aux_only");

    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(clozeRevealsConjugatedAux(data.line1_prompt)).toBe(false);
      expect(data.line1_prompt).not.toMatch(/n['’]a/i);
      expect(blankCount(data.line1_prompt)).toBe(1);
      expect(data.line1_prompt.toLowerCase()).toMatch(/ne ______ pas immédiatement sorti/);
      expect(data.line1_prompt).toContain("de cartons");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });

  it("Claire et Sophie + descendre intransitive blanks aux and participle", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(4),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_intransitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_bibliotheque",
      forceSubjectNodeId: "subj_claire_et_sophie",
    });
    expect(line1ClozeBlankPattern(roll)).toBe("aux_and_participle");

    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(clozeRevealsConjugatedAux(data.line1_prompt)).toBe(false);
      expect(clozeRevealsLine1Participle(data.line1_prompt, roll)).toBe(false);
      expect(data.line1_prompt).not.toMatch(/descendues/i);
      expect(blankCount(data.line1_prompt)).toBeGreaterThanOrEqual(1);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Imperative cloze blanks the command form", () => {
  function imperativeRoll(): RollResult {
    return {
      roll_id: "test-imperative-cloze",
      mode_used: "dynamic",
      clause_form: node("clause_imperative"),
      tense_mood: node("tense_imperatif_present"),
      syntactic_frame: node("frame_labile_intransitive"),
      verb: node("verb_rester"),
      locked_auxiliary: "être",
      locked_preposition: "dans",
      complement_noun: node("noun_bibliotheque"),
      determiner_mode: "definite",
      determiner_surface: "la",
      complement_phrase: "dans la bibliothèque",
      modifier_adverb: node("adv_prudemment"),
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["y"],
      subject: node("subj_vous"),
      active_mechanics: ["imperative_clitic_order", "prep_pronoun_mismatch"],
      stage_audits: [],
    };
  }

  function prompt(line1: string): PromptRenderOutput {
    return {
      target_verb_display: "rester — Impératif présent • Impérative",
      line1_prompt: line1,
      line2_instruction: "Rewrite the imperative by replacing « dans la bibliothèque » with the correct pronoun.",
      context_hint: "",
      expected_line1_canonical: "Restez prudemment dans la bibliothèque !",
      expected_line2_canonical: "Restez-y prudemment !",
    };
  }

  it("uses conjugated_verb so Line 1 is a fill-in-the-blank", () => {
    const roll = imperativeRoll();
    expect(line1ClozeBlankPattern(roll)).toBe("conjugated_verb");
    expect(line1PresentVerbSurface(roll)).toBe("restez");
  });

  it("blanks a fully written Restez command with no existing underscores", () => {
    const roll = imperativeRoll();
    const repaired = ensureClozeVerbBlanksConsistent(
      prompt("Restez prudemment dans la bibliothèque !"),
      roll
    );
    expect(repaired.line1_prompt).not.toMatch(/\brestez\b/i);
    expect(repaired.line1_prompt).toMatch(/_{3,}/);
    expect(clozeRevealsConjugatedPresent(repaired.line1_prompt, roll)).toBe(false);
    expect(repaired.line1_prompt).toMatch(/prudemment dans la bibliothèque/i);
  });

  it("also blanks a leaked tu form on a vous roll", () => {
    const roll = imperativeRoll();
    const repaired = ensureClozeVerbBlanksConsistent(
      prompt("Reste prudemment dans la bibliothèque !"),
      roll
    );
    expect(repaired.line1_prompt).not.toMatch(/\breste(?:z|ons)?\b/i);
    expect(repaired.line1_prompt).toMatch(/_{3,}/);
  });

  it("keeps a hyphenated clitic after blanking Restez-y", () => {
    const roll = imperativeRoll();
    const repaired = ensureClozeVerbBlanksConsistent(prompt("Restez-y !"), roll);
    expect(repaired.line1_prompt).not.toMatch(/\brestez\b/i);
    expect(repaired.line1_prompt).toMatch(/_{3,}-y/i);
  });

  it("fallback imperative cloze blanks the command instead of printing it", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(9),
      forceClauseNodeId: "clause_imperative",
      forceTenseNodeId: "tense_imperatif_present",
      forceFrameNodeId: "frame_standard_intransitive",
      forceVerbNodeId: "verb_rester",
      forceNounNodeId: "noun_bibliotheque",
      forceSubjectNodeId: "subj_vous",
    });
    expect(line1ClozeBlankPattern(roll)).toBe("conjugated_verb");
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(clozeRevealsConjugatedPresent(data.line1_prompt, roll)).toBe(false);
      expect(blankCount(data.line1_prompt)).toBeGreaterThanOrEqual(1);
      expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\brestez\b/);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

