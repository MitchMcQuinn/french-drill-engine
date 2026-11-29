import { describe, expect, it } from "vitest";
import {
  analyticsCanonicalFromAttempt,
  formatCanonicalSentences,
  looksLikeFeedbackProse,
  pinGradeCanonicalSentences,
} from "@/lib/canonical-sentences";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { SEED_NODES } from "@/db/seed-data";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

/** Novice-test Analytics screenshot: Canonical box showed grader prose, not sentences. */
const SCREENSHOT = {
  storedCanonical:
    "Line 2 should have past participle agreement with the preceding direct object clitic 'la' (f), resulting in 'Elle l'a sortie de la chambre.'",
  line1: "Marie a sorti sa valise de la chambre.",
  line2: "Elle l'a sortie de la chambre.",
  userLine1: "Marie a sorti sa valise de la chambre.",
  userLine2: "Elle l'a sorti de la chambre.",
};

function screenshotPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Labile-Transitive",
    line1_prompt: "Marie ______ sa valise de la chambre.",
    line2_instruction: "Remplacez le sujet et le COD par des pronoms.",
    context_hint: "",
    expected_line1_canonical: SCREENSHOT.line1,
    expected_line2_canonical: SCREENSHOT.line2,
  };
}

function screenshotRoll(): RollResult {
  return {
    roll_id: "test-analytics-canonical-sortir",
    mode_used: "dynamic",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_sortir"),
    locked_auxiliary: "avoir",
    locked_preposition: "de",
    complement_noun: node("noun_valise"),
    determiner_mode: "definite",
    determiner_surface: "sa",
    complement_phrase: "sa valise de la chambre",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["la"],
    subject: node("subj_marie"),
    active_mechanics: ["aux_eviction", "direct_object_agreement"],
    stage_audits: [],
  };
}

const geminiFeedbackGrade: GradeOutput = {
  is_correct: false,
  line1_correct: true,
  line2_correct: false,
  canonical_correction: SCREENSHOT.storedCanonical,
  canonical_line1: SCREENSHOT.line1,
  canonical_line2: SCREENSHOT.line2,
  feedback_summary: SCREENSHOT.storedCanonical,
  error_nodes: ["direct_object_agreement"],
  mastered_nodes: ["aux_eviction", "verb_sortir"],
};

describe("looksLikeFeedbackProse", () => {
  it("flags the screenshot Analytics Canonical string", () => {
    expect(looksLikeFeedbackProse(SCREENSHOT.storedCanonical)).toBe(true);
  });

  it("does not flag joined canonical sentences", () => {
    expect(
      looksLikeFeedbackProse(formatCanonicalSentences(SCREENSHOT.line1, SCREENSHOT.line2))
    ).toBe(false);
  });
});

describe("pinGradeCanonicalSentences", () => {
  it("replaces Gemini feedback prose with the two canonical sentences", () => {
    const pinned = pinGradeCanonicalSentences(geminiFeedbackGrade, screenshotPrompt());
    expect(pinned.canonical_correction).toBe(
      formatCanonicalSentences(SCREENSHOT.line1, SCREENSHOT.line2)
    );
    expect(pinned.canonical_correction).not.toMatch(/should have/);
    expect(pinned.canonical_line1).toBe(SCREENSHOT.line1);
    expect(pinned.canonical_line2).toBe(SCREENSHOT.line2);
    expect(pinned.feedback_summary).toBe(SCREENSHOT.storedCanonical);
  });

  it("recovers sentences when Gemini also stuffed prose into canonical_line1/2", () => {
    const pinned = pinGradeCanonicalSentences(
      {
        ...geminiFeedbackGrade,
        canonical_line1: SCREENSHOT.storedCanonical,
        canonical_line2: SCREENSHOT.storedCanonical,
      },
      screenshotPrompt()
    );
    expect(pinned.canonical_line1).toBe(SCREENSHOT.line1);
    expect(pinned.canonical_line2).toBe(SCREENSHOT.line2);
    expect(pinned.canonical_correction).toBe(
      formatCanonicalSentences(SCREENSHOT.line1, SCREENSHOT.line2)
    );
  });
});

describe("analyticsCanonicalFromAttempt", () => {
  it("rebuilds Canonical from prompt JSON even when the stored field is feedback", () => {
    const display = analyticsCanonicalFromAttempt({
      storedCanonical: SCREENSHOT.storedCanonical,
      promptJson: JSON.stringify(screenshotPrompt()),
    });
    expect(display).toBe(formatCanonicalSentences(SCREENSHOT.line1, SCREENSHOT.line2));
    expect(display).toContain(SCREENSHOT.line1);
    expect(display).toContain(SCREENSHOT.line2);
    expect(display).not.toMatch(/should have/);
  });

  it("falls back to a quoted French sentence if prompt JSON is missing", () => {
    const display = analyticsCanonicalFromAttempt({
      storedCanonical: SCREENSHOT.storedCanonical,
    });
    expect(display).toBe(SCREENSHOT.line2);
  });
});

describe("Fallback grader canonical_correction", () => {
  it("stores joined canonical sentences, not feedback", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: screenshotRoll(),
        prompt: screenshotPrompt(),
        userLine1: SCREENSHOT.userLine1,
        userLine2: SCREENSHOT.userLine2,
      });
      expect(provider).toBe("fallback");
      expect(data.canonical_correction).toBe(
        formatCanonicalSentences(SCREENSHOT.line1, SCREENSHOT.line2)
      );
      expect(data.canonical_correction).not.toMatch(/should have|agreement/);
      expect(data.feedback_summary.length).toBeGreaterThan(0);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
