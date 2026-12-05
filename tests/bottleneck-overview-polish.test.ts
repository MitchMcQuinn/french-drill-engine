import { describe, expect, it, vi, afterEach } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  analyzeDrillSubmission,
  applyMechanicalGuards,
} from "@/lib/grade-match";
import { buildBottleneckOverviewPackage } from "@/lib/bottleneck-overview";
import {
  buildBottleneckOverviewPolishPrompt,
  buildOverviewDiffHighlights,
  isAcceptablePolishedOverview,
  polishBottleneckOverviewFeedback,
} from "@/lib/llm/bottleneck-overview-polish";
import * as geminiClient from "@/lib/llm/client";
import type { GradeOutput, RollResult } from "@/lib/types";
import {
  bottleneckOverviewToggleLabel,
  hasBottleneckOverviewToggle,
  nextBottleneckOverviewLang,
} from "@/components/BottleneckOverviewText";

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

  it("accepts French locative copy with y/en", () => {
    expect(
      isAcceptablePolishedOverview({
        polished:
          "La transformation demande « y » pour « au bruit » (à → y), et non « en ». « en » remplace les groupes en de/du/des.",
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

describe("Bottleneck overview polish prompt uses diffs, not raw user lines", () => {
  it("includes highlighted differences without a user_submission field", () => {
    const roll = sInteresserRoll();
    const canonicalLine1 = "On va s'intéresser au bruit déjà, et on part.";
    const canonicalLine2 = "On va s'y intéresser déjà, et on part.";
    const userLine1 = "va s'intéresser";
    const userLine2 = "On va s'en intéresser déjà, et on part.";
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1,
      userLine2,
    });

    const overview = buildBottleneckOverviewPackage({
      analysis,
      roll,
      line1Correct: true,
      line2Correct: false,
    });

    const highlightedDifferences = buildOverviewDiffHighlights({
      roll,
      canonicalLine1,
      canonicalLine2,
      userLine1,
      userLine2,
      line1Correct: true,
      line2Correct: false,
    });

    expect(highlightedDifferences.conjugated).toBeNull();
    expect(highlightedDifferences.transformation?.some((t) => t.status === "removed" && /s'en/i.test(t.text))).toBe(
      true
    );
    expect(highlightedDifferences.transformation?.some((t) => t.status === "added" && /s'y/i.test(t.text))).toBe(
      true
    );

    const prompt = buildBottleneckOverviewPolishPrompt({
      overview,
      canonicalLine1,
      canonicalLine2,
      roll,
      highlightedDifferences,
    });

    expect(prompt).toMatch(/deterministic_review/);
    expect(prompt).toMatch(/correct_answer/);
    expect(prompt).toMatch(/highlighted_differences/);
    expect(prompt).toMatch(/au bruit/);
    expect(prompt).toMatch(/On va s'y intéresser/);
    expect(prompt).toMatch(/French and English/i);
    expect(prompt).not.toMatch(/user_submission/);
    expect(prompt).not.toMatch(/userLine/);
    // Mistake may appear only as a structured removed token, not as a raw answer field.
    expect(prompt).toMatch(/"status": "removed"/);
    expect(prompt).toMatch(/s'en/);
    expect(JSON.stringify(overview.issues.map((i) => i.code))).toContain("locative_clitic_y_en");
  });
});

describe("polishBottleneckOverviewFeedback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns FR + EN when Gemini stays grounded", async () => {
    vi.spyOn(geminiClient, "isGeminiConfigured").mockReturnValue(true);
    vi.spyOn(geminiClient, "generateStructuredJson").mockResolvedValue({
      feedback_summary_fr:
        "La transformation demande « y » pour « au bruit » (à → y), et non « en ».",
      feedback_summary_en:
        "The transformation needs « y » for « au bruit » (à → y), not « en ».",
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
      userLine1: "va s'intéresser",
      userLine2: "On va s'en intéresser déjà, et on part.",
      line1Correct: true,
      line2Correct: false,
    });

    expect(polished?.fr).toMatch(/« y »/);
    expect(polished?.en).toMatch(/« y »/);
    expect(polished?.fr).not.toEqual(polished?.en);
    const prompt = String(vi.mocked(geminiClient.generateStructuredJson).mock.calls[0]?.[0]?.prompt);
    expect(prompt).not.toMatch(/user_submission/);
    expect(prompt).toMatch(/highlighted_differences/);
    expect(prompt).toMatch(/"status": "removed"/);
  });

  it("falls back to null when either language invents blank-fill talk", async () => {
    vi.spyOn(geminiClient, "isGeminiConfigured").mockReturnValue(true);
    vi.spyOn(geminiClient, "generateStructuredJson").mockResolvedValue({
      feedback_summary_fr: "La transformation demande « y » pour « au bruit » (à → y).",
      feedback_summary_en: "Your blank fill omitted the subject, so the answer looks incomplete.",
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
      userLine1: "va s'intéresser",
      userLine2: "On va s'en intéresser.",
      line1Correct: true,
      line2Correct: false,
    });

    expect(polished).toBeNull();
  });
});

describe("Bottleneck overview language toggle helpers", () => {
  it("only enables the toggle when English differs from the primary summary", () => {
    expect(hasBottleneckOverviewToggle("Bonjour", "Hello")).toBe(true);
    expect(hasBottleneckOverviewToggle("Same", "Same")).toBe(false);
    expect(hasBottleneckOverviewToggle("Only FR", "")).toBe(false);
    expect(bottleneckOverviewToggleLabel("fr")).toBe("English");
    expect(bottleneckOverviewToggleLabel("en")).toBe("Français");
    expect(nextBottleneckOverviewLang("fr")).toBe("en");
    expect(nextBottleneckOverviewLang("en")).toBe("fr");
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
      feedback_summary_en: "stale twin",
      error_nodes: [roll.verb.node_id],
      mastered_nodes: [],
    };

    const guarded = applyMechanicalGuards(gemini, analysis, [roll.verb.node_id], roll);
    expect(guarded.feedback_summary).toMatch(/à → y/);
    expect(guarded.feedback_summary.toLowerCase()).not.toMatch(/word order/);
    expect(guarded.feedback_summary_en).toBeUndefined();
  });
});
