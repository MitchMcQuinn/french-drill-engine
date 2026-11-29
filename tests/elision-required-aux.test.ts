import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  analyzeAuxiliaryElision,
  analyzeDrillSubmission,
  applyMechanicalGuards,
  formatGradeFeedback,
  stripWrongAuxiliaryElisionAdvice,
} from "@/lib/grade-match";
import { gradeDrillResponse } from "@/lib/llm/grader";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");

/** Novice-test-2 drill 2 screenshot: intransitive sortir / être, learner wrote ne ont. */
const SCREENSHOT_FEEDBACK =
  "Line 1 failed because sortir requires the auxiliary être in this intransitive context, along with feminine plural agreement on the past participle and proper elision (n'ont au lieu de ne ont). Line 2 failed because the prepositional phrase de l'escalier must be replaced with the pronoun 'en' before the auxiliary, and the auxiliary must remain être.";

const SCREENSHOT = {
  canonicalLine1: "Claire et Sophie ne sont pas sorties de l'escalier.",
  canonicalLine2: "Elles en sont sorties.",
  userLine1: "Claire et Sophie ne ont pas sorti de l'escalier.",
  userLine2: "Elles n'y ont pas sorti.",
};

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function drill2Roll(): RollResult {
  return {
    roll_id: "test-elision-wrong-aux",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_intransitive"),
    verb: node("verb_sortir"),
    locked_auxiliary: "être",
    locked_preposition: "de",
    complement_noun: node("noun_escalier"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "de l'escalier",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_claire_et_sophie"),
    active_mechanics: [
      "aux_eviction",
      "fem_plural_agreement",
      "prep_pronoun_mismatch",
      "elision_liaison",
      "negation_framing",
    ],
    stage_audits: [],
  };
}

function drill2Prompt(): PromptRenderOutput {
  return {
    target_verb_display: "sortir — Passé composé • Labile-Intransitive (être)",
    line1_prompt: "Claire et Sophie ne ______ pas ______ de l'escalier.",
    line2_instruction:
      "Récrivez la première phrase en remplaçant le sujet et le complément prépositionnel par les pronoms clitiques appropriés.",
    context_hint: "",
    expected_line1_canonical: SCREENSHOT.canonicalLine1,
    expected_line2_canonical: SCREENSHOT.canonicalLine2,
  };
}

const DRILL2_CANDIDATES = [
  "clause_negative",
  "tense_passe_compose",
  "frame_labile_intransitive",
  "verb_sortir",
  "noun_escalier",
  "aux_eviction",
  "fem_plural_agreement",
  "prep_pronoun_mismatch",
  "elision_liaison",
  "negation_framing",
];

function screenshotGeminiGrade(): GradeOutput {
  return {
    is_correct: false,
    line1_correct: false,
    line2_correct: false,
    canonical_correction: `${SCREENSHOT.canonicalLine1}  →  ${SCREENSHOT.canonicalLine2}`,
    canonical_line1: SCREENSHOT.canonicalLine1,
    canonical_line2: SCREENSHOT.canonicalLine2,
    feedback_summary: SCREENSHOT_FEEDBACK,
    error_nodes: [
      "aux_eviction",
      "fem_plural_agreement",
      "elision_liaison",
      "prep_pronoun_mismatch",
    ],
    mastered_nodes: DRILL2_CANDIDATES.filter(
      (id) =>
        id !== "aux_eviction" &&
        id !== "fem_plural_agreement" &&
        id !== "elision_liaison" &&
        id !== "prep_pronoun_mismatch"
    ),
  };
}

function julienAvoirRoll(): RollResult {
  return {
    roll_id: "test-elision-required-avoir",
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

describe("stripWrongAuxiliaryElisionAdvice", () => {
  it("drops n'ont from the drill-2 screenshot when canonical is être", () => {
    const cleaned = stripWrongAuxiliaryElisionAdvice(SCREENSHOT_FEEDBACK, "être");
    expect(cleaned.toLowerCase()).toContain("être");
    expect(cleaned.toLowerCase()).toContain("en");
    expect(cleaned).not.toMatch(/n'ont/i);
    expect(cleaned).not.toMatch(/ne ont/i);
    expect(cleaned).toMatch(/être in this intransitive context/i);
    expect(cleaned).toMatch(/feminine plural agreement/i);
  });

  it("keeps n'a when the required auxiliary is avoir", () => {
    const text =
      "Line 1 fails due to a missing elision in 'ne a' (should be 'n'a'). Line 2 lacks the clitic ('l'a').";
    const cleaned = stripWrongAuxiliaryElisionAdvice(text, "avoir");
    expect(cleaned).toContain("n'a");
    expect(cleaned).toMatch(/elision/i);
    expect(cleaned).toContain("l'a");
  });

  it("keeps n'est on an être drill that actually used est", () => {
    const text =
      "Line 1 is missing the elision (n'est au lieu de ne est). The auxiliary être is correct.";
    const cleaned = stripWrongAuxiliaryElisionAdvice(text, "être");
    expect(cleaned).toContain("n'est");
    expect(cleaned).not.toMatch(/n'ont/i);
  });
});

describe("analyzeAuxiliaryElision", () => {
  it("treats ne ont on an être drill as the wrong auxiliary, not missing elision", () => {
    const elision = analyzeAuxiliaryElision({
      lockedAuxiliary: "être",
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    expect(elision.requiredFamily).toBe("être");
    expect(elision.usedWrongAuxiliaryFamily).toBe(true);
    expect(elision.missingRequiredElision).toBe(false);
    expect(elision.requiredElidedForms).toEqual([]);
  });

  it("flags ne a as missing elision when avoir is required", () => {
    const elision = analyzeAuxiliaryElision({
      lockedAuxiliary: "avoir",
      userLine1: "Julien ne a pas toujours sorti cette clé.",
      userLine2: "",
    });
    expect(elision.requiredFamily).toBe("avoir");
    expect(elision.usedWrongAuxiliaryFamily).toBe(false);
    expect(elision.missingRequiredElision).toBe(true);
    expect(elision.requiredElidedForms).toContain("n'a");
  });

  it("does not treat à as an avoir auxiliary", () => {
    const elision = analyzeAuxiliaryElision({
      lockedAuxiliary: "être",
      userLine1: "Les étudiants ne sont pas arrivés à la gare.",
      userLine2: "Ils n'y sont pas arrivés.",
    });
    expect(elision.usedWrongAuxiliaryFamily).toBe(false);
    expect(elision.missingRequiredElision).toBe(false);
  });
});

describe("Mechanical guards: elision only for the required auxiliary", () => {
  it("strips n'ont and drops elision_liaison on the drill-2 screenshot grade", () => {
    const analysis = analyzeDrillSubmission({
      roll: drill2Roll(),
      canonicalLine1: SCREENSHOT.canonicalLine1,
      canonicalLine2: SCREENSHOT.canonicalLine2,
      userLine1: SCREENSHOT.userLine1,
      userLine2: SCREENSHOT.userLine2,
    });
    expect(analysis.line1Correct).toBe(false);
    expect(analysis.elision.usedWrongAuxiliaryFamily).toBe(true);

    const guarded = applyMechanicalGuards(
      screenshotGeminiGrade(),
      analysis,
      DRILL2_CANDIDATES,
      drill2Roll()
    );

    expect(guarded.feedback_summary).not.toMatch(/n'ont/i);
    expect(guarded.feedback_summary).not.toMatch(/ne ont/i);
    expect(guarded.feedback_summary.toLowerCase()).toMatch(/être|etre|auxiliary/);
    expect(guarded.error_nodes).not.toContain("elision_liaison");
    expect(guarded.error_nodes).toContain("aux_eviction");
    expect(guarded.line1_correct).toBe(false);
    expect(guarded.line2_correct).toBe(false);
  });

  it("keeps n'a elision feedback and elision_liaison when avoir is required", () => {
    const analysis = analyzeDrillSubmission({
      roll: julienAvoirRoll(),
      canonicalLine1: "Julien n'a pas toujours sorti cette clé de la voiture.",
      canonicalLine2: "Il ne l'a pas toujours sortie de la voiture.",
      userLine1: "Julien ne a pas toujours sorti cette clé de la voiture.",
      userLine2: "Il ne la a pas toujours sortie.",
    });
    expect(analysis.elision.missingRequiredElision).toBe(true);
    expect(analysis.elision.usedWrongAuxiliaryFamily).toBe(false);

    const gemini: GradeOutput = {
      is_correct: false,
      line1_correct: false,
      line2_correct: false,
      canonical_correction:
        "Julien n'a pas toujours sorti cette clé de la voiture.  →  Il ne l'a pas toujours sortie de la voiture.",
      canonical_line1: "Julien n'a pas toujours sorti cette clé de la voiture.",
      canonical_line2: "Il ne l'a pas toujours sortie de la voiture.",
      feedback_summary:
        "Line 1 fails due to a missing elision in 'ne a' (should be 'n'a'). Line 2 lacks the clitic ('l'a').",
      error_nodes: ["elision_liaison", "direct_object_agreement"],
      mastered_nodes: [
        "clause_negative",
        "tense_passe_compose",
        "frame_labile_transitive",
        "verb_sortir",
        "noun_cle",
        "adv_toujours",
        "aux_eviction",
        "negation_framing",
      ],
    };

    const guarded = applyMechanicalGuards(
      gemini,
      analysis,
      [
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
      ],
      julienAvoirRoll()
    );

    expect(guarded.feedback_summary).toContain("n'a");
    expect(guarded.feedback_summary).toMatch(/elision/i);
    expect(guarded.error_nodes).toContain("elision_liaison");
  });
});

describe("formatGradeFeedback", () => {
  it("unescapes apostrophes and strips n'ont on an être drill", () => {
    const cleaned = formatGradeFeedback(
      "proper elision (n\\'ont au lieu de ne ont) and use être",
      "être"
    );
    expect(cleaned).not.toMatch(/\\'/);
    expect(cleaned).not.toMatch(/n'ont/i);
    expect(cleaned.toLowerCase()).toContain("être");
  });
});

describe("Fallback grader (no Gemini key)", () => {
  it("does not tell the learner to write n'ont on the drill-2 être cloze", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { data, provider } = await gradeDrillResponse({
        roll: drill2Roll(),
        prompt: drill2Prompt(),
        userLine1: SCREENSHOT.userLine1,
        userLine2: SCREENSHOT.userLine2,
      });
      expect(provider).toBe("fallback");
      expect(data.line1_correct).toBe(false);
      expect(data.feedback_summary).not.toMatch(/n'ont/i);
      expect(data.feedback_summary).not.toMatch(/ne ont/i);
      expect(data.error_nodes).not.toContain("elision_liaison");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Practice render wiring", () => {
  it("formats grade feedback and keeps the accent bar hidden on mobile", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("formatGradeFeedback");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
