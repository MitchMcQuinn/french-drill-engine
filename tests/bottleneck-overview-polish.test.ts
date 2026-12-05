import { describe, expect, it, vi, afterEach } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  analyzeDrillSubmission,
  applyMechanicalGuards,
} from "@/lib/grade-match";
import { buildBottleneckOverviewPackage } from "@/lib/bottleneck-overview";
import {
  buildBottleneckOverviewPolishPrompt,
  isAcceptablePolishedOverview,
  polishBottleneckOverviewFeedback,
} from "@/lib/llm/bottleneck-overview-polish";
import * as geminiClient from "@/lib/llm/client";
import type { GradeOutput, RollResult } from "@/lib/types";

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function sInteresserRoll(): RollResult {
  return {
    roll_id: "test-polish-s-interesser",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_futur_proche"),
    syntactic_frame: node("frame_reflexive_preposition"),
    verb: node("verb_s_interesser"),
    locked_auxiliary: "être",
    locked_preposition: "à",
    complement_noun: node("noun_bruit"),
    determiner_mode: "definite",
    determiner_surface: "au",
    complement_phrase: "au bruit",
    modifier_adverb: node("adv_deja"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["se", "y"],
    subject: node("subj_on"),
    active_mechanics: ["reflexive_clustering", "y_replacement"],
    stage_audits: [],
  };
}

describe("Bottleneck overview polish grounding", () => {
  it("accepts a tailored locative rephrase that keeps à → y", () => {
    expect(
      isAcceptablePolishedOverview({
        polished:
          "For « au bruit », the transformation needs « y » (à → y). « en » is the wrong locative here because it stands in for de/du/des.",
        issueCodes: ["locative_clitic_y_en"],
      })
    ).toBe(true);
  });

  it("rejects blank-fill / incomplete-answer narration", () => {
    expect(
      isAcceptablePolishedOverview({
        polished: "Your answer looks incomplete because you only filled in the blank.",
        issueCodes: ["conjugation_or_auxiliary"],
      })
    ).toBe(false);
  });

  it("rejects invented compound-adverb advice", () => {
    expect(
      isAcceptablePolishedOverview({
        polished:
          "In compound tenses, a short adverb such as « immédiatement » belongs between the auxiliary and the past participle.",
        issueCodes: ["locative_clitic_y_en"],
      })
    ).toBe(false);
  });

  it("rejects a locative polish that drops y/en entirely", () => {
    expect(
      isAcceptablePolishedOverview({
        polished: "The transformation word order is not quite right.",
        issueCodes: ["locative_clitic_y_en"],
      })
    ).toBe(false);
  });
});

describe("Bottleneck overview polish prompt never includes user input", () => {
  it("builds a prompt from deterministic review + canonical only", () => {
    const roll = sInteresserRoll();
    const canonicalLine1 = "On va s'intéresser au bruit déjà, et on part.";
    const canonicalLine2 = "On va s'y intéresser déjà, et on part.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: "va s'intéresser",
      userLine2: "On va s'en intéresser déjà, et on part.",
    });

    const overview = buildBottleneckOverviewPackage({
      analysis,
      roll,
      line1Correct: analysis.line1Correct,
      line2Correct: analysis.line2Correct,
    });

    const prompt = buildBottleneckOverviewPolishPrompt({
      overview,
      canonicalLine1,
      canonicalLine2,
      roll,
    });

    expect(prompt).toMatch(/deterministic_review/);
    expect(prompt).toMatch(/correct_answer/);
    expect(prompt).toMatch(/au bruit/);
    expect(prompt).toMatch(/On va s'y intéresser/);
    expect(prompt).not.toMatch(/user_submission/);
    expect(prompt).not.toMatch(/userLine/);
    // Learner's wrong clitic form must not appear (canonical has s'y, not s'en).
    expect(prompt).not.toMatch(/s'en/);
    expect(JSON.stringify(overview.issues.map((i) => i.code))).toContain("locative_clitic_y_en");
  });
});

describe("polishBottleneckOverviewFeedback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns polished text when Gemini stays grounded", async () => {
    vi.spyOn(geminiClient, "isGeminiConfigured").mockReturnValue(true);
    vi.spyOn(geminiClient, "generateStructuredJson").mockResolvedValue({
      feedback_summary:
        "The transformation needs « y » for « au bruit » (à → y), not « en » — « en » stands in for de/du/des phrases.",
    });

    const roll = sInteresserRoll();
    const canonicalLine1 = "On va s'intéresser au bruit déjà, et on part.";
    const canonicalLine2 = "On va s'y intéresser déjà, et on part.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: "va s'intéresser",
      userLine2: "On va s'en intéresser déjà, et on part.",
    });
    const overview = buildBottleneckOverviewPackage({
      analysis,
      roll,
      line1Correct: true,
      line2Correct: false,
    });

    const polished = await polishBottleneckOverviewFeedback({
      overview,
      canonicalLine1,
      canonicalLine2,
      roll,
    });

    expect(polished).toMatch(/« y »/);
    expect(polished).toMatch(/au bruit/);
    const prompt = String(vi.mocked(geminiClient.generateStructuredJson).mock.calls[0]?.[0]?.prompt);
    expect(prompt).not.toMatch(/user_submission|s'en intéresser/);
  });

  it("falls back to null when polish invents blank-fill talk", async () => {
    vi.spyOn(geminiClient, "isGeminiConfigured").mockReturnValue(true);
    vi.spyOn(geminiClient, "generateStructuredJson").mockResolvedValue({
      feedback_summary: "Your blank fill omitted the subject, so the answer looks incomplete.",
    });

    const roll = sInteresserRoll();
    const overview = buildBottleneckOverviewPackage({
      analysis: analyzeDrillSubmission({
        roll,
        canonicalLine1: "On va s'intéresser au bruit.",
        canonicalLine2: "On va s'y intéresser.",
        userLine1: "va s'intéresser",
        userLine2: "On va s'en intéresser.",
      }),
      roll,
      line1Correct: true,
      line2Correct: false,
    });

    const polished = await polishBottleneckOverviewFeedback({
      overview,
      canonicalLine1: "On va s'intéresser au bruit.",
      canonicalLine2: "On va s'y intéresser.",
      roll,
    });

    expect(polished).toBeNull();
  });
});

describe("Mechanical guards still supply deterministic overview without Gemini", () => {
  it("keeps the locked locative copy when polishing is unavailable", () => {
    const roll = sInteresserRoll();
    const canonicalLine1 = "On va s'intéresser au bruit déjà, et on part.";
    const canonicalLine2 = "On va s'y intéresser déjà, et on part.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1: "va s'intéresser",
      userLine2: "On va s'en intéresser déjà, et on part.",
    });

    const gemini: GradeOutput = {
      is_correct: false,
      line1_correct: true,
      line2_correct: false,
      canonical_correction: `${canonicalLine1}  →  ${canonicalLine2}`,
      canonical_line1: canonicalLine1,
      canonical_line2: canonicalLine2,
      feedback_summary: "Word order is not quite right.",
      error_nodes: [roll.verb.node_id],
      mastered_nodes: [],
    };

    const guarded = applyMechanicalGuards(gemini, analysis, [roll.verb.node_id], roll);
    expect(guarded.feedback_summary).toMatch(/à → y/);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/word order/);
  });
});
