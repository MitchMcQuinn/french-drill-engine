import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  getTenseCode,
  isCompoundTense,
  isIndicatifPresent,
} from "@/lib/engine/constraints";
import { adverbGoesBetweenAuxAndParticiple } from "@/lib/llm/adverb-position";
import {
  clozeRevealsConjugatedPresent,
  ensureClozeVerbBlanksConsistent,
  line1ClozeBlankPattern,
  line1PresentVerbSurface,
} from "@/lib/llm/cloze-verb-blanks";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { buildGradedLine2Instruction } from "@/lib/llm/line2-instruction";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import {
  buildPracticeHint,
  hintAuxiliaryLabel,
  hintLeaksEnYEtre,
  practiceHintLearnerText,
} from "@/lib/practice-hint";
import type { EngineConfigRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-11-30T00:00:00.000Z",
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

async function withoutGemini<T>(fn: () => Promise<T>): Promise<T> {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
}

function blankCount(text: string): number {
  return (text.match(/_{3,}/g) ?? []).length;
}

describe("Présent de l'indicatif UI surfaces", () => {
  it("shows the tense in the French instruction and Analytics logs, accent bar still off mobile", () => {
    const workspace = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const practiceLog = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/PracticeLogPanel.tsx"),
      "utf8"
    );
    const config = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/config-ux.ts"),
      "utf8"
    );
    expect(workspace).toContain("practiceInputInstruction");
    expect(workspace).toContain("getTenseCode(drill.roll.tense_mood)");
    expect(workspace).not.toContain("Target Structure");
    expect(workspace).toContain("hidden md:block");
    expect(workspace).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(practiceLog).toContain("att.tense");
    expect(config).toMatch(/présent de l'indicatif/i);
    expect(config).toContain('"tense_mood"');
  });
});

describe("Présent de l'indicatif seed + classification", () => {
  it("lists Indicatif présent next to the other tenses and moods", () => {
    const tense = node("tense_indicatif_present");
    expect(tense.category).toBe("tense_mood");
    expect(tense.lemma).toBe("Indicatif présent");
    expect(tense.metadata.code).toBe("indicatif_present");
    expect(tense.metadata.compound).toBe(false);
    expect(tense.metadata.phase).toBe(2);
    expect(String(tense.metadata.example)).toMatch(/Je parle/i);
    expect(String(tense.metadata.example)).toMatch(/Elle descend/i);
    expect(isIndicatifPresent(getTenseCode(tense))).toBe(true);
    expect(isCompoundTense(getTenseCode(tense))).toBe(false);
    expect(SEED_NODES.filter((n) => n.category === "tense_mood").map((n) => n.node_id)).toContain(
      "tense_indicatif_present"
    );
  });
});

describe("Présent de l'indicatif dice roll", () => {
  it("can force present and does not attach compound-tense mechanics", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(7),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
    });
    expect(getTenseCode(roll.tense_mood)).toBe("indicatif_present");
    expect(roll.tense_mood.lemma).toBe("Indicatif présent");
    expect(roll.active_mechanics).not.toContain("aux_eviction");
    expect(roll.active_mechanics).not.toContain("direct_object_agreement");
    expect(roll.active_mechanics).not.toContain("fem_plural_agreement");
    expect(line1ClozeBlankPattern(roll)).toBe("conjugated_verb");
    expect(adverbGoesBetweenAuxAndParticiple(roll)).toBe(false);
  });

  it("is pruned by imperative clauses", () => {
    expect(() =>
      executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(8),
        forceClauseNodeId: "clause_imperative",
        forceTenseNodeId: "tense_indicatif_present",
      })
    ).toThrow(/pruned/i);
  });
});

describe("Présent de l'indicatif fallback generation", () => {
  it("renders elle descend and Line 2 clitics before the conjugated verb", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(9),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
      forceDeterminerMode: "definite",
    });

    const { data, provider } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(provider).toBe("fallback");
    expect(data.target_verb_display).toMatch(/Indicatif présent/i);
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\bdescend\b/);
    expect(data.expected_line1_canonical.toLowerCase()).not.toMatch(/\bva descendre\b/);
    expect(data.expected_line1_canonical.toLowerCase()).not.toMatch(/\ba descendu/);
    expect(data.expected_line1_canonical.toLowerCase()).not.toMatch(/\bdescendra(?:s|i[oe][nst]|it|iez)?\b/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bla descend\b/);
    expect(data.line1_prompt).toMatch(/Marie/);
    expect(clozeRevealsConjugatedPresent(data.line1_prompt, roll)).toBe(false);
    expect(blankCount(data.line1_prompt)).toBeGreaterThanOrEqual(1);
    expect(data.line2_instruction.toLowerCase()).toMatch(/conjugated verb/);
  });

  it("renders tu descends", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(10),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_tu",
      forceDeterminerMode: "definite",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\bdescends\b/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bla descends\b/);
  });

  it("wraps negation around the conjugated verb: elle ne descend pas", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(11),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
      forceDeterminerMode: "definite",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\bne descend pas\b/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bne la descend pas\b/);
    expect(data.line1_prompt.toLowerCase()).toMatch(/ne _{3,} pas/);
    expect(clozeRevealsConjugatedPresent(data.line1_prompt, roll)).toBe(false);
  });
});

describe("Présent de l'indicatif cloze repair", () => {
  function roll(): RollResult {
    return {
      roll_id: "test-present-cloze",
      mode_used: "static",
      clause_form: node("clause_declarative"),
      tense_mood: node("tense_indicatif_present"),
      syntactic_frame: node("frame_labile_transitive"),
      verb: node("verb_descendre"),
      locked_auxiliary: "avoir",
      locked_preposition: null,
      complement_noun: node("noun_valise"),
      determiner_mode: "definite",
      determiner_surface: "la",
      complement_phrase: "la valise",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["les"],
      subject: node("subj_marie"),
      active_mechanics: ["prep_pronoun_mismatch"],
      stage_audits: [],
    };
  }

  function prompt(line1: string): PromptRenderOutput {
    return {
      target_verb_display: "descendre — Indicatif présent • Déclarative",
      line1_prompt: line1,
      line2_instruction: "Rewrite Line 1.",
      context_hint: "",
      expected_line1_canonical: "Marie descend la valise.",
      expected_line2_canonical: "Elle la descend.",
    };
  }

  it("blanks a leaked conjugated present form", () => {
    const r = roll();
    expect(line1PresentVerbSurface(r)).toBe("descend");
    const repaired = ensureClozeVerbBlanksConsistent(prompt("Marie descend ______ la valise."), r);
    expect(clozeRevealsConjugatedPresent(repaired.line1_prompt, r)).toBe(false);
    expect(repaired.line1_prompt).not.toMatch(/\bdescend\b/i);
    expect(blankCount(repaired.line1_prompt)).toBeGreaterThanOrEqual(1);
  });

  it("inserts a blank when Gemini writes the full sentence with no underscores", () => {
    const r = roll();
    const repaired = ensureClozeVerbBlanksConsistent(prompt("Marie descend la valise."), r);
    expect(repaired.line1_prompt).not.toMatch(/\bdescend\b/i);
    expect(blankCount(repaired.line1_prompt)).toBeGreaterThanOrEqual(1);
  });
});

describe("Présent de l'indicatif hints and Line 2 copy", () => {
  it("teaches present conjugation without dumping conjugated answers", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(13),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceSubjectNodeId: "subj_marie",
    });
    const aux = hintAuxiliaryLabel(roll);
    expect(aux).toMatch(/present/i);
    expect(aux).toMatch(/conjugate/i);
    expect(aux).not.toMatch(/\b(descend|descends|parle|parles)\b/i);
    expect(hintLeaksEnYEtre(aux)).toBe(false);

    const hint = buildPracticeHint(roll, "Watch auxiliary eviction on labile-transitive descendre.");
    expect(practiceHintLearnerText(hint)).toMatch(/present/i);
    expect(hintLeaksEnYEtre(practiceHintLearnerText(hint))).toBe(false);

    const instruction = buildGradedLine2Instruction(
      { expected_line2_canonical: "Elle la descend." },
      roll
    );
    expect(instruction.toLowerCase()).toMatch(/conjugated verb/);
    expect(instruction.toLowerCase()).toMatch(/subject/);
  });
});

describe("Présent de l'indicatif grading", () => {
  it("passes present and fails futur proche or passé composé", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(14),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
      forceDeterminerMode: "definite",
    });
    const { data: prompt } = await withoutGemini(() => renderDrillPrompt(roll));

    const pass = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt,
        userLine1: prompt.expected_line1_canonical,
        userLine2: prompt.expected_line2_canonical,
      })
    );
    expect(pass.provider).toBe("fallback");
    expect(pass.data.line1_correct).toBe(true);
    expect(pass.data.line2_correct).toBe(true);
    expect(pass.data.mastered_nodes).toContain("tense_indicatif_present");

    const futurProche = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt,
        userLine1: prompt.expected_line1_canonical.replace(/\bdescend\b/i, "va descendre"),
        userLine2: prompt.expected_line2_canonical.replace(/\bla descend\b/i, "va la descendre"),
      })
    );
    expect(futurProche.data.line1_correct).toBe(false);
    expect(futurProche.data.error_nodes).toContain("tense_indicatif_present");

    const passeCompose = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt,
        userLine1: prompt.expected_line1_canonical.replace(/\bdescend\b/i, "a descendu"),
        userLine2: prompt.expected_line2_canonical.replace(/\bla descend\b/i, "l'a descendue"),
      })
    );
    expect(passeCompose.data.line1_correct).toBe(false);
    expect(passeCompose.data.error_nodes).toContain("tense_indicatif_present");
  });
});
