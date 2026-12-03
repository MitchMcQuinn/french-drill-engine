import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  frameRequiresLine2,
  getFrameCode,
  isCoreConjugationFrame,
  isVerbCompatibleWithFrame,
} from "@/lib/engine/constraints";
import {
  analyzeDrillSubmission,
  applyMechanicalGuards,
  formatGradeFeedback,
  rewriteLine1OnlyFeedback,
} from "@/lib/grade-match";
import { conjugateSimpleTense } from "@/lib/llm/french-conjugation";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import {
  practiceSubmitEnabled,
  shouldShowPracticeLine2,
} from "@/lib/practice-ux";
import type { EngineConfigRecord, GradeOutput } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-12-01T00:00:00.000Z",
};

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

describe("être / avoir irregular conjugation", () => {
  it("conjugates être in the present", () => {
    expect(conjugateSimpleTense("être", "indicatif_present", 1, "sg")).toBe("suis");
    expect(conjugateSimpleTense("être", "indicatif_present", 3, "sg")).toBe("est");
    expect(conjugateSimpleTense("être", "indicatif_present", 1, "pl")).toBe("sommes");
    expect(conjugateSimpleTense("être", "indicatif_present", 3, "pl")).toBe("sont");
  });

  it("conjugates avoir in the present", () => {
    expect(conjugateSimpleTense("avoir", "indicatif_present", 1, "sg")).toBe("ai");
    expect(conjugateSimpleTense("avoir", "indicatif_present", 3, "sg")).toBe("a");
    expect(conjugateSimpleTense("avoir", "indicatif_present", 1, "pl")).toBe("avons");
    expect(conjugateSimpleTense("avoir", "indicatif_present", 3, "pl")).toBe("ont");
  });

  it("conjugates être and avoir in the imparfait", () => {
    expect(conjugateSimpleTense("être", "imparfait", 3, "sg")).toBe("était");
    expect(conjugateSimpleTense("être", "imparfait", 3, "pl")).toBe("étaient");
    expect(conjugateSimpleTense("avoir", "imparfait", 3, "sg")).toBe("avait");
    expect(conjugateSimpleTense("avoir", "imparfait", 1, "pl")).toBe("avions");
  });
});

describe("Core conjugation frames", () => {
  it("seeds the four beginner frames plus être and avoir", () => {
    const ids = SEED_NODES.map((n) => n.node_id);
    expect(ids).toContain("frame_core_etre");
    expect(ids).toContain("frame_core_avoir");
    expect(ids).toContain("frame_core_aux_etre");
    expect(ids).toContain("frame_core_aux_avoir");
    expect(ids).toContain("verb_etre");
    expect(ids).toContain("verb_avoir");
  });

  it("restricts core_etre to être and core_avoir to avoir", () => {
    const etre = SEED_NODES.find((n) => n.node_id === "verb_etre")!;
    const avoir = SEED_NODES.find((n) => n.node_id === "verb_avoir")!;
    const descendre = SEED_NODES.find((n) => n.node_id === "verb_descendre")!;
    expect(isVerbCompatibleWithFrame(etre, "core_etre", "declarative")).toBe(true);
    expect(isVerbCompatibleWithFrame(avoir, "core_avoir", "declarative")).toBe(true);
    expect(isVerbCompatibleWithFrame(descendre, "core_etre", "declarative")).toBe(false);
    expect(isVerbCompatibleWithFrame(descendre, "core_avoir", "declarative")).toBe(false);
    expect(isVerbCompatibleWithFrame(etre, "core_aux_etre", "declarative")).toBe(false);
    expect(isVerbCompatibleWithFrame(avoir, "standard_transitive", "declarative")).toBe(false);
  });

  it("rolls core être with a locative complement and no Line 2 clitics", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(11),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_etre",
      forceVerbNodeId: "verb_etre",
      forceSubjectNodeId: "subj_marie",
    });
    expect(getFrameCode(roll.syntactic_frame)).toBe("core_etre");
    expect(roll.verb.lemma).toBe("être");
    expect(roll.target_clitics).toEqual([]);
    expect(roll.locked_preposition).toBeTruthy();
    expect(roll.modifier_adverb).toBeNull();
    expect(frameRequiresLine2("core_etre")).toBe(false);
    expect(shouldShowPracticeLine2("core_etre")).toBe(false);
  });

  it("uses avoir as the auxiliary for être in the passé composé", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(12),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_core_etre",
      forceVerbNodeId: "verb_etre",
      forceSubjectNodeId: "subj_marie",
    });
    expect(roll.locked_auxiliary).toBe("avoir");
    expect(roll.verb.lemma).toBe("être");
  });

  it("rolls core avoir with a direct object and no Line 2 clitics", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(13),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_avoir",
      forceVerbNodeId: "verb_avoir",
      forceNounNodeId: "noun_cle",
      forceSubjectNodeId: "subj_marie",
    });
    expect(getFrameCode(roll.syntactic_frame)).toBe("core_avoir");
    expect(roll.verb.lemma).toBe("avoir");
    expect(roll.target_clitics).toEqual([]);
    expect(roll.locked_preposition).toBeNull();
    expect(roll.complement_phrase).toMatch(/clé/);
  });

  it("rolls core auxiliary être without a pronoun rewrite", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(14),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_core_aux_etre",
      forceVerbNodeId: "verb_descendre",
      forceSubjectNodeId: "subj_les_voyageuses",
    });
    expect(getFrameCode(roll.syntactic_frame)).toBe("core_aux_etre");
    expect(roll.locked_auxiliary).toBe("être");
    expect(roll.target_clitics).toEqual([]);
    expect(isCoreConjugationFrame("core_aux_etre")).toBe(true);
  });

  it("rolls core auxiliary avoir without a pronoun rewrite", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(15),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_core_aux_avoir",
      forceVerbNodeId: "verb_acheter",
      forceSubjectNodeId: "subj_marie",
    });
    expect(getFrameCode(roll.syntactic_frame)).toBe("core_aux_avoir");
    expect(roll.locked_auxiliary).toBe("avoir");
    expect(roll.target_clitics).toEqual([]);
  });

  it("renders Line 1 only for core être (canonical Line 2 copies Line 1)", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(16),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_etre",
      forceVerbNodeId: "verb_etre",
      forceSubjectNodeId: "subj_marie",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\best\b/);
    expect(data.expected_line1_canonical).toMatch(/Marie/);
    expect(data.expected_line2_canonical).toBe(data.expected_line1_canonical);
    expect(data.line2_instruction).toMatch(/conjugation only/i);
    expect(data.line1_prompt).toMatch(/_{3,}/);
  });

  it("renders Line 1 only for core avoir", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(17),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_avoir",
      forceVerbNodeId: "verb_avoir",
      forceNounNodeId: "noun_cle",
      forceSubjectNodeId: "subj_marie",
      forceDeterminerMode: "indefinite",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical.toLowerCase()).toMatch(/\ba\b/);
    expect(data.expected_line1_canonical).toMatch(/clé/);
    expect(data.expected_line2_canonical).toBe(data.expected_line1_canonical);
    expect(data.line2_instruction).toMatch(/conjugation only/i);
  });

  it("enables Check Answer from Line 1 alone on core frames", () => {
    expect(shouldShowPracticeLine2()).toBe(true);
    expect(shouldShowPracticeLine2("labile_intransitive")).toBe(true);
    expect(shouldShowPracticeLine2("core_etre")).toBe(false);
    expect(shouldShowPracticeLine2("core_avoir")).toBe(false);
    expect(practiceSubmitEnabled("Marie est à la gare.", "", false)).toBe(true);
    expect(practiceSubmitEnabled("Marie est à la gare.", "", true)).toBe(false);
    expect(practiceSubmitEnabled("", "", false)).toBe(false);
  });
});

describe("Line-1-only grade copy", () => {
  const SCREENSHOT_FEEDBACK =
    "Great job! Both lines are correctly written in the present indicative tense with the verb être.";

  function coreEtreRoll() {
    return executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(21),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_etre",
      forceVerbNodeId: "verb_etre",
      forceSubjectNodeId: "subj_nous",
    });
  }

  function twoLineRoll() {
    return executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(22),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_standard_transitive",
      forceVerbNodeId: "verb_monter",
      forceSubjectNodeId: "subj_claire_et_sophie",
    });
  }

  it("rewrites Gemini praise that mentions both lines", () => {
    const rewritten = rewriteLine1OnlyFeedback(SCREENSHOT_FEEDBACK, coreEtreRoll());
    expect(rewritten).toBe(
      "Great job! The sentence is correctly written in the present indicative tense with the verb être."
    );
    expect(rewritten).not.toMatch(/both/i);
    expect(rewritten).not.toMatch(/\blines\b/i);
  });

  it("leaves two-line drill copy unchanged", () => {
    expect(rewriteLine1OnlyFeedback(SCREENSHOT_FEEDBACK, twoLineRoll())).toBe(SCREENSHOT_FEEDBACK);
  });

  it("formatGradeFeedback applies the rewrite at Practice render", () => {
    const shown = formatGradeFeedback(SCREENSHOT_FEEDBACK, "être", coreEtreRoll());
    expect(shown).toMatch(/The sentence is correctly written/);
    expect(shown).not.toMatch(/both lines/i);
  });

  it("applyMechanicalGuards rewrites a one-line Gemini PASS", () => {
    const roll = coreEtreRoll();
    const canonical = "Nous sommes à la gare.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: canonical,
      userLine2: "",
    });
    expect(analysis.line2Correct).toBe(true);

    const geminiPass: GradeOutput = {
      is_correct: true,
      line1_correct: true,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary: SCREENSHOT_FEEDBACK,
      error_nodes: [],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.tense_mood.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(geminiPass, analysis, geminiPass.mastered_nodes, roll);
    expect(guarded.is_correct).toBe(true);
    expect(guarded.feedback_summary).not.toMatch(/both lines/i);
    expect(guarded.feedback_summary).toMatch(/The sentence is correctly written/);
  });

  it("credits the verb as an error when Line 1 conjugation is wrong", () => {
    const roll = coreEtreRoll();
    const canonical = "Nous sommes à la gare.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: canonical,
      canonicalLine2: canonical,
      userLine1: "étés",
      userLine2: "étés",
    });
    expect(analysis.line1Correct).toBe(false);

    const geminiTenseOnly: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: true,
      canonical_correction: `${canonical}  →  ${canonical}`,
      canonical_line1: canonical,
      canonical_line2: canonical,
      feedback_summary: "Use the present of être.",
      error_nodes: [roll.tense_mood.node_id],
      mastered_nodes: [
        roll.clause_form.node_id,
        roll.syntactic_frame.node_id,
        roll.verb.node_id,
      ],
    };

    const guarded = applyMechanicalGuards(
      geminiTenseOnly,
      analysis,
      [...geminiTenseOnly.error_nodes, ...geminiTenseOnly.mastered_nodes],
      roll
    );
    expect(guarded.error_nodes).toContain(roll.verb.node_id);
    expect(guarded.mastered_nodes).not.toContain(roll.verb.node_id);
    expect(guarded.error_nodes).toContain(roll.tense_mood.node_id);
  });

  it("fallback grader talks about the conjugated sentence, not Line 2", async () => {
    const roll = coreEtreRoll();
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    const { data: grade, provider } = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt: data,
        userLine1: data.expected_line1_canonical,
        userLine2: "",
      })
    );
    expect(provider).toBe("fallback");
    expect(grade.is_correct).toBe(true);
    expect(grade.feedback_summary).not.toMatch(/both lines|line 2|clitic/i);
    expect(grade.feedback_summary).toMatch(/conjugated form|sentence|exact match/i);
  });

  it("tells the Gemini grader that Line 2 can be omitted", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src/lib/llm/grader.ts"), "utf8");
    expect(src).toContain("line2_required");
    expect(src).toMatch(/this drill has only Line 1/);
    expect(src).toMatch(/conjugated fill is a complete Line 1/);
  });

  it("tells Gemini that learner-facing notes must not narrate blank-fill UI rules", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src/lib/llm/grader.ts"), "utf8");
    expect(src).toMatch(/feedback_summary must discuss only French grammar/);
    expect(src).toMatch(/Never mention fill-in-the-blank, omitting the subject/);
    expect(src).toMatch(/internal grading rules, not tutor copy/);
  });
});
