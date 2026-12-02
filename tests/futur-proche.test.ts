import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  getTenseCode,
  isCompoundTense,
  isFuturProche,
} from "@/lib/engine/constraints";
import { adverbGoesBetweenAuxAndParticiple } from "@/lib/llm/adverb-position";
import {
  clozeRevealsConjugatedAller,
  clozeRevealsLine1Infinitive,
  ensureClozeVerbBlanksConsistent,
  line1ClozeBlankPattern,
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

describe("Futur proche UI surfaces", () => {
  it("shows the tense in the French instruction and Analytics logs, accent bar still off mobile", () => {
    const workspace = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const analytics = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/BottleneckDashboard.tsx"),
      "utf8"
    );
    const config = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/ConfigPanel.tsx"),
      "utf8"
    );
    expect(workspace).toContain("practiceInputInstruction");
    expect(workspace).toContain("getTenseCode(drill.roll.tense_mood)");
    expect(workspace).not.toContain("Target Structure");
    expect(workspace).toContain("hidden md:block");
    expect(workspace).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(analytics).toContain("att.tense");
    expect(config).toMatch(/futur proche/i);
    expect(config).toContain('"tense_mood"');
  });
});

describe("Futur proche seed + classification", () => {
  it("lists Futur proche next to the other tenses and moods", () => {
    const tense = node("tense_futur_proche");
    expect(tense.category).toBe("tense_mood");
    expect(tense.lemma).toBe("Futur proche");
    expect(tense.metadata.code).toBe("futur_proche");
    expect(tense.metadata.compound).toBe(false);
    expect(tense.metadata.phase).toBe(2);
    expect(String(tense.metadata.example)).toMatch(/Je vais parler/i);
    expect(String(tense.metadata.example)).toMatch(/Elle va descendre/i);
    expect(isFuturProche(getTenseCode(tense))).toBe(true);
    expect(isCompoundTense(getTenseCode(tense))).toBe(false);
    expect(SEED_NODES.filter((n) => n.category === "tense_mood").map((n) => n.node_id)).toContain(
      "tense_futur_proche"
    );
  });
});

describe("Futur proche dice roll", () => {
  it("can force aller + infinitive and does not attach compound-tense mechanics", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(7),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
    });
    expect(getTenseCode(roll.tense_mood)).toBe("futur_proche");
    expect(roll.tense_mood.lemma).toBe("Futur proche");
    expect(roll.active_mechanics).not.toContain("aux_eviction");
    expect(roll.active_mechanics).not.toContain("direct_object_agreement");
    expect(roll.active_mechanics).not.toContain("fem_plural_agreement");
    expect(line1ClozeBlankPattern(roll)).toBe("aller_and_infinitive");
    expect(adverbGoesBetweenAuxAndParticiple(roll)).toBe(false);
  });

  it("is pruned by imperative clauses", () => {
    expect(() =>
      executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(8),
        forceClauseNodeId: "clause_imperative",
        forceTenseNodeId: "tense_futur_proche",
      })
    ).toThrow(/pruned/i);
  });
});

describe("Futur proche fallback generation", () => {
  it("renders elle va descendre and Line 2 clitics before the infinitive", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(9),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
      forceDeterminerMode: "definite",
    });

    const { data, provider } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(provider).toBe("fallback");
    expect(data.target_verb_display).toMatch(/Futur proche/i);
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\bva descendre\b/);
    expect(data.expected_line1_canonical.toLowerCase()).not.toMatch(/\bdescendra(?:s|i[oe][nst]|it|iez)?\b/);
    expect(data.expected_line1_canonical.toLowerCase()).not.toMatch(/\ba descendu/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bva la descendre\b/);
    expect(data.line1_prompt).toMatch(/Marie/);
    expect(clozeRevealsConjugatedAller(data.line1_prompt)).toBe(false);
    expect(clozeRevealsLine1Infinitive(data.line1_prompt, roll)).toBe(false);
    expect(blankCount(data.line1_prompt)).toBeGreaterThanOrEqual(1);
    expect(data.line2_instruction.toLowerCase()).toMatch(/infinitive/);
  });

  it("renders tu vas descendre (near-future aller present)", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(10),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_tu",
      forceDeterminerMode: "definite",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\bvas descendre\b/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bvas la descendre\b/);
  });

  it("wraps negation around aller: elle ne va pas descendre", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(11),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_valise",
      forceSubjectNodeId: "subj_marie",
      forceDeterminerMode: "definite",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\bne va pas descendre\b/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\bne va pas la descendre\b/);
    expect(data.line1_prompt.toLowerCase()).toMatch(/ne _{3,} pas _{3,}/);
    expect(clozeRevealsConjugatedAller(data.line1_prompt)).toBe(false);
  });

  it("elides ne before allons", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(12),
      forceClauseNodeId: "clause_negative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_intransitive",
      forceVerbNodeId: "verb_descendre",
      forceNounNodeId: "noun_escalier",
      forceSubjectNodeId: "subj_nous",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/n['’]allons pas descendre/);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/n['’]allons pas en descendre/);
  });
});

describe("Futur proche cloze repair", () => {
  function roll(): RollResult {
    return {
      roll_id: "test-futur-proche-cloze",
      mode_used: "static",
      clause_form: node("clause_declarative"),
      tense_mood: node("tense_futur_proche"),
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
      target_verb_display: "descendre — Futur proche • Déclarative",
      line1_prompt: line1,
      line2_instruction: "Rewrite Line 1.",
      context_hint: "",
      expected_line1_canonical: "Marie va descendre la valise.",
      expected_line2_canonical: "Elle va la descendre.",
    };
  }

  it("blanks a leaked va + visible infinitive", () => {
    const repaired = ensureClozeVerbBlanksConsistent(
      prompt("Marie va ______ la valise."),
      roll()
    );
    expect(clozeRevealsConjugatedAller(repaired.line1_prompt)).toBe(false);
    expect(clozeRevealsLine1Infinitive(repaired.line1_prompt, roll())).toBe(false);
    expect(repaired.line1_prompt).not.toMatch(/\bva\b/i);
    expect(repaired.line1_prompt).not.toMatch(/\bdescendre\b/i);
    expect(blankCount(repaired.line1_prompt)).toBeGreaterThanOrEqual(1);
  });
});

describe("Futur proche hints and Line 2 copy", () => {
  it("teaches aller + infinitive without dumping conjugated answers", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(13),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
      forceSubjectNodeId: "subj_marie",
    });
    const aux = hintAuxiliaryLabel(roll);
    expect(aux).toMatch(/aller/i);
    expect(aux).toMatch(/infinitive/i);
    expect(aux).not.toMatch(/\b(vais|vas|va|allons|allez|vont)\b/i);
    expect(hintLeaksEnYEtre(aux)).toBe(false);

    const hint = buildPracticeHint(roll, "Watch auxiliary eviction on labile-transitive descendre.");
    expect(practiceHintLearnerText(hint)).toMatch(/aller/i);
    expect(hintLeaksEnYEtre(practiceHintLearnerText(hint))).toBe(false);

    const instruction = buildGradedLine2Instruction(
      { expected_line2_canonical: "Elle va la descendre." },
      roll
    );
    expect(instruction.toLowerCase()).toMatch(/infinitive/);
    expect(instruction.toLowerCase()).toMatch(/subject/);
  });
});

describe("Futur proche grading", () => {
  it("passes aller + infinitive and fails futur simple or passé composé", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(14),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_futur_proche",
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
    expect(pass.data.mastered_nodes).toContain("tense_futur_proche");

    const futurSimple = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt,
        userLine1: prompt.expected_line1_canonical.replace(/va descendre/i, "descendra"),
        userLine2: prompt.expected_line2_canonical.replace(/va la descendre/i, "la descendra"),
      })
    );
    expect(futurSimple.data.line1_correct).toBe(false);
    expect(futurSimple.data.error_nodes).toContain("tense_futur_proche");

    const passeCompose = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt,
        userLine1: prompt.expected_line1_canonical.replace(/va descendre/i, "a descendu"),
        userLine2: prompt.expected_line2_canonical.replace(/va la descendre/i, "l'a descendue"),
      })
    );
    expect(passeCompose.data.line1_correct).toBe(false);
    expect(passeCompose.data.error_nodes).toContain("tense_futur_proche");
  });
});
