import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { analyzeDrillSubmission } from "@/lib/grade-match";
import { applyMechanicalNaturalness } from "@/lib/llm/naturalness-filter";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import {
  ensureSubjectGenderVisible,
  lineContainsSubjectGenderCue,
  practicePromptGenderCaption,
  practicePromptGenderChip,
  stripSubjectGenderTags,
  subjectGenderCue,
  subjectParticipleAgreementRequired,
} from "@/lib/llm/visible-subject-gender";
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

/** Novice-test screenshot: Vous [F/pl] hidden in Grammar Breakdown only. */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-vous-hidden-gender",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_standard_intransitive"),
    verb: node("verb_arriver"),
    locked_auxiliary: "être",
    locked_preposition: "dans",
    complement_noun: node("noun_hotel"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "dans l'hôtel",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["y"],
    subject: node("subj_vous"),
    active_mechanics: ["fem_plural_agreement", "negation_framing", "prep_pronoun_mismatch", "elision_liaison"],
    stage_audits: [],
    ...overrides,
  };
}

function screenshotPrompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "arriver — Passé composé • Négative",
    line1_prompt: "Vous ne ______ pas ______ dans l'hôtel.",
    line2_instruction:
      "Réécrivez la phrase en remplaçant le complément circonstanciel par le pronom adverbial approprié.",
    context_hint: "",
    expected_line1_canonical: "Vous n'êtes pas arrivées dans l'hôtel.",
    expected_line2_canonical: "Vous n'y êtes pas arrivées.",
    ...overrides,
  };
}

describe("Hidden gender on Vous (novice-test drill 3)", () => {
  it("requires subject agreement and a [F/pl] cue for Vous + être + arriver", () => {
    const roll = screenshotRoll();
    expect(subjectParticipleAgreementRequired(roll)).toBe(true);
    expect(subjectGenderCue(roll)).toBe("[F/pl]");
    expect(lineContainsSubjectGenderCue("Vous ne ______ pas ______ dans l'hôtel.", roll)).toBe(false);
  });

  it("annotates the screenshot cloze and leaves canonicals untagged", () => {
    const roll = screenshotRoll();
    const repaired = ensureSubjectGenderVisible(screenshotPrompt(), roll);

    expect(repaired.line1_prompt).toBe("Vous [F/pl] ne ______ pas ______ dans l'hôtel.");
    expect(repaired.expected_line1_canonical).toBe("Vous n'êtes pas arrivées dans l'hôtel.");
    expect(repaired.expected_line2_canonical).toBe("Vous n'y êtes pas arrivées.");
    expect(lineContainsSubjectGenderCue(repaired.line1_prompt, roll)).toBe(true);
    expect(practicePromptGenderChip(repaired, roll)).toBe("Vous [F/pl]");
    // Prose caption under the cloze is intentionally omitted — [F/pl] is enough.
    expect(practicePromptGenderCaption(repaired, roll)).toBeNull();
  });

  it("does not double-tag an already annotated cloze", () => {
    const roll = screenshotRoll();
    const already = screenshotPrompt({
      line1_prompt: "Vous [F/pl] ne ______ pas ______ dans l'hôtel.",
    });
    const repaired = ensureSubjectGenderVisible(already, roll);
    expect(repaired.line1_prompt).toBe("Vous [F/pl] ne ______ pas ______ dans l'hôtel.");
  });

  it("treats a named feminine plural NP as already surfaced", () => {
    const roll = screenshotRoll();
    const named = screenshotPrompt({
      line1_prompt: "Les voyageuses ne ______ pas ______ dans l'hôtel.",
      expected_line1_canonical: "Les voyageuses n'êtes pas arrivées dans l'hôtel.",
    });
    const repaired = ensureSubjectGenderVisible(named, roll);
    expect(repaired.line1_prompt).toBe("Les voyageuses ne ______ pas ______ dans l'hôtel.");
    expect(repaired.line1_prompt).not.toMatch(/Vous/i);
    expect(practicePromptGenderChip(repaired, roll)).toBeNull();
  });

  it("treats (féminin pluriel) prose as already surfaced", () => {
    const roll = screenshotRoll();
    const prose = screenshotPrompt({
      line1_prompt: "Vous (féminin pluriel) ne ______ pas ______ dans l'hôtel.",
    });
    expect(lineContainsSubjectGenderCue(prose.line1_prompt, roll)).toBe(true);
    const repaired = ensureSubjectGenderVisible(prose, roll);
    expect(repaired.line1_prompt).toBe(prose.line1_prompt);
  });

  it("does not tag Vous when auxiliary is avoir (no subject agreement)", () => {
    const roll = screenshotRoll({
      syntactic_frame: node("frame_labile_transitive"),
      verb: node("verb_descendre"),
      locked_auxiliary: "avoir",
      locked_preposition: null,
      complement_noun: node("noun_valise"),
      complement_phrase: "sa valise",
      determiner_surface: "sa",
      target_clitics: ["la"],
      active_mechanics: ["aux_eviction"],
    });
    expect(subjectGenderCue(roll)).toBeNull();
    const prompt = screenshotPrompt({
      line1_prompt: "Vous ne ______ pas ______ sa valise.",
      expected_line1_canonical: "Vous n'avez pas descendu sa valise.",
    });
    const repaired = ensureSubjectGenderVisible(prompt, roll);
    expect(repaired.line1_prompt).toBe("Vous ne ______ pas ______ sa valise.");
  });

  it("does not tag a named NP whose gender is already visible", () => {
    const roll = screenshotRoll({ subject: node("subj_claire_et_sophie") });
    expect(subjectGenderCue(roll)).toBeNull();
    const prompt = screenshotPrompt({
      line1_prompt: "Claire et Sophie ne ______ pas ______ dans l'hôtel.",
      expected_line1_canonical: "Claire et Sophie ne sont pas arrivées dans l'hôtel.",
    });
    const repaired = ensureSubjectGenderVisible(prompt, roll);
    expect(repaired.line1_prompt).toBe("Claire et Sophie ne ______ pas ______ dans l'hôtel.");
  });
});

describe("Mechanical naturalness pass keeps the Vous [F/pl] cue", () => {
  it("injects the cue through applyMechanicalNaturalness", () => {
    const repaired = applyMechanicalNaturalness(screenshotPrompt(), screenshotRoll());
    expect(repaired.line1_prompt).toContain("Vous [F/pl]");
    expect(repaired.expected_line1_canonical).not.toContain("[F/pl]");
  });
});

describe("Fallback generation surfaces Vous [F/pl] on the Practice cloze", () => {
  it("renders the tag in Line 1 and not in the canonical for forced Vous + arriver", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(3),
        forceClauseNodeId: "clause_negative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_standard_intransitive",
        forceVerbNodeId: "verb_arriver",
        forceNounNodeId: "noun_hotel",
        forceSubjectNodeId: "subj_vous",
      });
      expect(roll.subject.node_id).toBe("subj_vous");
      expect(subjectGenderCue(roll)).toBe("[F/pl]");

      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(data.line1_prompt).toMatch(/Vous \[F\/pl\]/i);
      expect(data.expected_line1_canonical).not.toMatch(/\[F\/pl\]/i);
      expect(data.expected_line2_canonical).not.toMatch(/\[F\/pl\]/i);
      expect(data.expected_line1_canonical.toLowerCase()).toContain("arrivées");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Copying the gender cue is not a grading error", () => {
  it("strips [F/pl] so a copied prompt tag still matches the canonical", () => {
    expect(stripSubjectGenderTags("Vous [F/pl] n'êtes pas arrivées dans l'hôtel.")).toBe(
      "Vous n'êtes pas arrivées dans l'hôtel."
    );

    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: "Vous n'êtes pas arrivées dans l'hôtel.",
      canonicalLine2: "Vous n'y êtes pas arrivées.",
      userLine1: "Vous [F/pl] n'êtes pas arrivées dans l'hôtel.",
      userLine2: "Vous n'y êtes pas arrivées.",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);
  });
});

describe("Practice UI gender cue placement", () => {
  it("keeps the cue in the cloze only — no prose caption or header chip", () => {
    const workspace = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const generateHelper = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/practice-generate.ts"),
      "utf8"
    );
    expect(generateHelper).toContain("ensureSubjectGenderVisible");
    expect(workspace).not.toContain("practicePromptGenderCaption");
    expect(workspace).not.toContain("practicePromptGenderChip");
    expect(workspace).not.toMatch(/agree the past participle/i);
  });
});
