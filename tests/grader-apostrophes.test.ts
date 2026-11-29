import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { pinGradeCanonicalSentences } from "@/lib/canonical-sentences";
import {
  analyzeDrillSubmission,
  applyMechanicalGuards,
} from "@/lib/grade-match";
import { unescapeGradeOutput, unescapeGraderApostrophes } from "@/lib/grader-text";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");

/** Novice-test-2 screenshot 15: Gemini feedback printed n\'a and l\'a. */
const SCREENSHOT_FEEDBACK =
  "Line 1 fails due to a missing elision in 'ne a' (should be 'n\\'a'). Line 2 is missing or incorrectly merged into line 1, and lacks the proper clitic pronoun placement ('l\\'a') along with prepositional preservation.";

const SCREENSHOT = {
  canonicalLine1: "Julien n'a pas toujours sorti cette clé de la voiture.",
  canonicalLine2: "Il ne l'a pas toujours sortie de la voiture.",
  userLine1:
    "Julien ne a pas toujours sorti cette clé de la voiture.Il ne la a pas toujours sortie.",
  userLine2: "",
};

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function screenshotRoll(): RollResult {
  return {
    roll_id: "test-escaped-apostrophe-elision",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_sortir"),
    locked_auxiliary: "avoir",
    locked_preposition: "de",
    complement_noun: node("noun_cle"),
    determiner_mode: "definite",
    determiner_surface: "cette",
    complement_phrase: "cette clé de la voiture",
    modifier_adverb: node("adv_toujours"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["la"],
    subject: node("subj_julien"),
    active_mechanics: [
      "aux_eviction",
      "direct_object_agreement",
      "negation_framing",
      "elision_liaison",
    ],
    stage_audits: [],
  };
}

function screenshotPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Labile-Transitive",
    line1_prompt: "Julien ne ______ toujours ______ cette clé de la voiture.",
    line2_instruction:
      "Récrivez la première ligne en remplaçant le sujet et le complément direct par les pronoms appropriés.",
    context_hint: "",
    expected_line1_canonical: SCREENSHOT.canonicalLine1,
    expected_line2_canonical: SCREENSHOT.canonicalLine2,
  };
}

const CANDIDATES = [
  "clause_negative",
  "tense_passe_compose",
  "frame_labile_transitive",
  "verb_sortir",
  "noun_cle",
  "adv_toujours",
  "aux_eviction",
  "direct_object_agreement",
  "negation_framing",
  "elision_liaison",
];

function escapedGeminiGrade(): GradeOutput {
  return {
    is_correct: false,
    line1_correct: false,
    line2_correct: false,
    canonical_correction: `${SCREENSHOT.canonicalLine1}  →  ${SCREENSHOT.canonicalLine2}`,
    canonical_line1: SCREENSHOT.canonicalLine1,
    canonical_line2: SCREENSHOT.canonicalLine2,
    feedback_summary: SCREENSHOT_FEEDBACK,
    error_nodes: ["elision_liaison", "direct_object_agreement"],
    mastered_nodes: CANDIDATES.filter(
      (id) => id !== "elision_liaison" && id !== "direct_object_agreement"
    ),
  };
}

describe("unescapeGraderApostrophes", () => {
  it("turns the screenshot n\\'a / l\\'a into n'a / l'a", () => {
    const cleaned = unescapeGraderApostrophes(SCREENSHOT_FEEDBACK);
    expect(cleaned).toContain("n'a");
    expect(cleaned).toContain("l'a");
    expect(cleaned).not.toMatch(/\\'/);
    expect(cleaned).toBe(
      "Line 1 fails due to a missing elision in 'ne a' (should be 'n'a'). Line 2 is missing or incorrectly merged into line 1, and lacks the proper clitic pronoun placement ('l'a') along with prepositional preservation."
    );
  });

  it("leaves already-correct French elision alone", () => {
    expect(unescapeGraderApostrophes(SCREENSHOT.canonicalLine1)).toBe(SCREENSHOT.canonicalLine1);
    expect(unescapeGraderApostrophes("Il ne l'a pas toujours sortie.")).toBe(
      "Il ne l'a pas toujours sortie."
    );
  });

  it("cleans Gemini JSON that double-escaped apostrophes", () => {
    const geminiJson = '{"feedback_summary":"should be \'n\\\\\'a\'"}';
    const parsed = JSON.parse(geminiJson) as { feedback_summary: string };
    expect(parsed.feedback_summary).toContain("\\'");
    expect(unescapeGraderApostrophes(parsed.feedback_summary)).toBe("should be 'n'a'");
  });
});

describe("Mechanical guards keep elision feedback but drop backslashes", () => {
  it("unescapes Gemini screenshot feedback instead of showing n\\'a", () => {
    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.line2Correct).toBe(false);

    const guarded = applyMechanicalGuards(
      escapedGeminiGrade(),
      analysis,
      CANDIDATES,
      screenshotRoll()
    );

    expect(guarded.feedback_summary).toContain("n'a");
    expect(guarded.feedback_summary).toContain("l'a");
    expect(guarded.feedback_summary).not.toMatch(/\\'/);
    expect(guarded.feedback_summary).toMatch(/elision/i);
  });
});

describe("unescapeGradeOutput", () => {
  it("cleans feedback and canonical fields in one pass", () => {
    const dirty: GradeOutput = {
      ...escapedGeminiGrade(),
      canonical_line1: "Julien n\\'a pas toujours sorti cette clé de la voiture.",
      canonical_line2: "Il ne l\\'a pas toujours sortie de la voiture.",
      canonical_correction:
        "Julien n\\'a pas toujours sorti cette clé de la voiture.  →  Il ne l\\'a pas toujours sortie de la voiture.",
    };
    const cleaned = unescapeGradeOutput(dirty);
    expect(cleaned.feedback_summary).toBe(unescapeGraderApostrophes(SCREENSHOT_FEEDBACK));
    expect(cleaned.canonical_line1).toBe(SCREENSHOT.canonicalLine1);
    expect(cleaned.canonical_line2).toBe(SCREENSHOT.canonicalLine2);
    expect(cleaned.canonical_correction).not.toMatch(/\\'/);
  });

  it("still pins canonical sentences after unescape", () => {
    const pinned = unescapeGradeOutput(
      pinGradeCanonicalSentences(
        {
          ...escapedGeminiGrade(),
          canonical_line1: "Julien n\\'a pas toujours sorti cette clé de la voiture.",
          canonical_line2: "Il ne l\\'a pas toujours sortie de la voiture.",
        },
        screenshotPrompt()
      )
    );
    expect(pinned.canonical_line1).toBe(SCREENSHOT.canonicalLine1);
    expect(pinned.canonical_line2).toBe(SCREENSHOT.canonicalLine2);
    expect(pinned.feedback_summary).not.toMatch(/\\'/);
  });
});

describe("Practice render wiring", () => {
  it("unescapes grader apostrophes in DrillWorkspace and keeps the accent bar hidden on mobile", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("unescapeGraderApostrophes(result.grade.feedback_summary)");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
