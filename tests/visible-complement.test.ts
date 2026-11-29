import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import {
  ensureRequiredComplementVisible,
  lineContainsRequiredComplement,
} from "@/lib/llm/visible-complement";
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

/** Production screenshot: sortir labile-transitive, object hidden from the cloze. */
function sortirScreenshotRoll(): RollResult {
  return {
    roll_id: "test-sortir-valise",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_sortir"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_valise"),
    determiner_mode: "definite",
    determiner_surface: "sa",
    complement_phrase: "sa valise",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["la"],
    subject: node("subj_nous"),
    active_mechanics: ["aux_eviction", "direct_object_agreement", "fem_plural_agreement", "negation_framing"],
    stage_audits: [],
  };
}

function sortirBuggyPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Labile-Transitive",
    line1_prompt: "Nous ne ______ pas ______ de la maison.",
    line2_instruction:
      "Réécrivez la phrase en remplaçant le complément par le pronom clitique direct approprié.",
    context_hint: "",
    expected_line1_canonical: "Nous n'avons pas sorti sa valise de la maison.",
    expected_line2_canonical: "Nous ne l'avons pas sortie de la maison.",
  };
}

describe("Visible complement cue in Line 1 cloze", () => {
  it("injects sa valise into the production Gemini cloze that only kept de la maison", () => {
    const repaired = ensureRequiredComplementVisible(sortirBuggyPrompt(), sortirScreenshotRoll());

    expect(lineContainsRequiredComplement("Nous ne ______ pas ______ de la maison.", sortirScreenshotRoll())).toBe(
      false
    );
    expect(repaired.line1_prompt).toBe("Nous ne ______ pas ______ sa valise de la maison.");
    expect(repaired.line1_prompt.toLowerCase()).toContain("sa valise");
    expect(repaired.line1_prompt).toContain("de la maison");
    expect(repaired.expected_line1_canonical).toBe("Nous n'avons pas sorti sa valise de la maison.");
    expect(repaired.expected_line2_canonical).toBe("Nous ne l'avons pas sortie de la maison.");
  });

  it("does not double-insert when the cloze already shows the object NP", () => {
    const alreadyVisible: PromptRenderOutput = {
      ...sortirBuggyPrompt(),
      line1_prompt: "Nous ne ______ pas ______ sa valise de la maison.",
    };
    const repaired = ensureRequiredComplementVisible(alreadyVisible, sortirScreenshotRoll());
    expect(repaired.line1_prompt).toBe("Nous ne ______ pas ______ sa valise de la maison.");
  });

  it("treats a visible noun lemma as an equivalent cue (la valise vs sa valise)", () => {
    const lemmaVisible: PromptRenderOutput = {
      ...sortirBuggyPrompt(),
      line1_prompt: "Nous ne ______ pas ______ la valise de la maison.",
    };
    const repaired = ensureRequiredComplementVisible(lemmaVisible, sortirScreenshotRoll());
    expect(repaired.line1_prompt).toBe("Nous ne ______ pas ______ la valise de la maison.");
    expect(repaired.line1_prompt).not.toContain("sa valise la valise");
  });

  it("repairs a canonical that hid the object before a locative PP", () => {
    const hiddenCanonical: PromptRenderOutput = {
      ...sortirBuggyPrompt(),
      expected_line1_canonical: "Nous n'avons pas sorti de la maison.",
    };
    const repaired = ensureRequiredComplementVisible(hiddenCanonical, sortirScreenshotRoll());
    expect(repaired.expected_line1_canonical).toBe("Nous n'avons pas sorti sa valise de la maison.");
  });

  it("prepends the complement as the passive subject when the cloze starts with a blank", () => {
    const roll: RollResult = {
      ...sortirScreenshotRoll(),
      clause_form: node("clause_passive"),
      locked_auxiliary: "être",
      complement_phrase: "sa valise",
    };
    const repaired = ensureRequiredComplementVisible(
      {
        target_verb_display: "sortir — Passé composé • Labile-Transitive",
        line1_prompt: "_______ par nous.",
        line2_instruction: "Remplacez le sujet passif par le pronom correspondant.",
        context_hint: "",
        expected_line1_canonical: "Sa valise a été sortie par nous.",
        expected_line2_canonical: "Elle a été sortie par nous.",
      },
      roll
    );
    expect(repaired.line1_prompt).toMatch(/^Sa valise/);
    expect(repaired.line1_prompt).toContain("_______ par nous.");
  });

  it("injects an intransitive locative complement when Gemini drops it", () => {
    const roll: RollResult = {
      ...sortirScreenshotRoll(),
      syntactic_frame: node("frame_labile_intransitive"),
      locked_auxiliary: "être",
      locked_preposition: "de",
      complement_noun: node("noun_escalier"),
      complement_phrase: "de l'escalier",
      determiner_surface: "l'",
      target_clitics: ["en"],
    };
    const repaired = ensureRequiredComplementVisible(
      {
        target_verb_display: "sortir — Passé composé • Labile-Intransitive",
        line1_prompt: "Nous ne ______ pas ______.",
        line2_instruction: "Pronominalisez le complément.",
        context_hint: "",
        expected_line1_canonical: "Nous ne sommes pas sortis de l'escalier.",
        expected_line2_canonical: "Nous n'en sommes pas sortis.",
      },
      roll
    );
    expect(repaired.line1_prompt.toLowerCase()).toContain("de l'escalier");
  });

  it("fallback renderer includes the rolled object NP for labile-transitive sortir", async () => {
    const rng = makeSeededRng(5768);
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng,
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_sortir",
    });
    expect(roll.complement_phrase).toBeTruthy();
    expect(roll.complement_noun).toBeTruthy();

    const { data, provider } = await renderDrillPrompt(roll);
    expect(provider).toBe("fallback");
    expect(lineContainsRequiredComplement(data.line1_prompt, roll)).toBe(true);
    expect(lineContainsRequiredComplement(data.expected_line1_canonical, roll)).toBe(true);
    expect(data.line1_prompt.toLowerCase()).toContain(roll.complement_noun!.lemma.toLowerCase());
  });
});
