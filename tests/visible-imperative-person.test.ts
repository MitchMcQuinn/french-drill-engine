import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { analyzeDrillSubmission } from "@/lib/grade-match";
import { applyMechanicalNaturalness } from "@/lib/llm/naturalness-filter";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import {
  ensureImperativePersonVisible,
  formatImperativePersonCue,
  imperativePersonCue,
  lineContainsImperativePersonCue,
  stripImperativePersonCues,
} from "@/lib/llm/visible-imperative-person";
import type { EngineConfigRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");
const FILTER = path.resolve(process.cwd(), "src/lib/llm/naturalness-filter.ts");
const RENDERER = path.resolve(process.cwd(), "src/lib/llm/prompt-renderer.ts");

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

/** Screenshot: blank command with no tu/nous/vous, graded as rentrons. */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-imperative-nous-hidden",
    mode_used: "dynamic",
    clause_form: node("clause_imperative"),
    tense_mood: node("tense_imperatif_present"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_rentrer"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_ordinateur"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "l'ordinateur",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["le"],
    subject: node("subj_nous"),
    active_mechanics: ["imperative_clitic_order"],
    stage_audits: [],
    ...overrides,
  };
}

function screenshotPrompt(overrides?: Partial<PromptRenderOutput>): PromptRenderOutput {
  return {
    target_verb_display: "rentrer — Impératif présent • Impérative",
    line1_prompt: "______ l'ordinateur à la maison!",
    line2_instruction:
      "Réécrivez l'impératif en remplaçant « l'ordinateur » par le pronom qui convient.",
    context_hint: "",
    expected_line1_canonical: "Rentrons l'ordinateur à la maison !",
    expected_line2_canonical: "Rentrons-le à la maison !",
    ...overrides,
  };
}

describe("Hidden nous on an imperative cloze", () => {
  it("names nous as the command person", () => {
    const roll = screenshotRoll();
    expect(imperativePersonCue(roll)).toBe("nous");
    expect(formatImperativePersonCue("nous")).toBe("(nous)");
    expect(lineContainsImperativePersonCue("______ l'ordinateur à la maison!", roll)).toBe(false);
  });

  it("prefixes the screenshot cloze with (nous) and leaves canonicals untagged", () => {
    const roll = screenshotRoll();
    const repaired = ensureImperativePersonVisible(screenshotPrompt(), roll);
    expect(repaired.line1_prompt).toBe("(nous) ______ l'ordinateur à la maison!");
    expect(repaired.expected_line1_canonical).toBe("Rentrons l'ordinateur à la maison !");
    expect(repaired.expected_line2_canonical).toBe("Rentrons-le à la maison !");
    expect(lineContainsImperativePersonCue(repaired.line1_prompt, roll)).toBe(true);
  });

  it("replaces a wrong person cue", () => {
    const roll = screenshotRoll();
    const repaired = ensureImperativePersonVisible(
      screenshotPrompt({ line1_prompt: "(vous) ______ l'ordinateur à la maison!" }),
      roll
    );
    expect(repaired.line1_prompt).toBe("(nous) ______ l'ordinateur à la maison!");
  });

  it("does not double-prefix an already marked cloze", () => {
    const roll = screenshotRoll();
    const already = screenshotPrompt({
      line1_prompt: "(nous) ______ l'ordinateur à la maison!",
    });
    const repaired = ensureImperativePersonVisible(already, roll);
    expect(repaired.line1_prompt).toBe("(nous) ______ l'ordinateur à la maison!");
  });

  it("strips a leaked (nous) from canonicals", () => {
    const repaired = ensureImperativePersonVisible(
      screenshotPrompt({
        expected_line1_canonical: "(nous) Rentrons l'ordinateur à la maison !",
      }),
      screenshotRoll()
    );
    expect(repaired.expected_line1_canonical).toBe("Rentrons l'ordinateur à la maison !");
  });

  it("does not tag a non-imperative cloze", () => {
    const roll = screenshotRoll({
      clause_form: node("clause_declarative"),
      tense_mood: node("tense_imparfait"),
      subject: node("subj_marie"),
    });
    expect(imperativePersonCue(roll)).toBeNull();
    const prompt = screenshotPrompt({
      line1_prompt: "Marie ______ l'ordinateur à la maison.",
    });
    const repaired = ensureImperativePersonVisible(prompt, roll);
    expect(repaired.line1_prompt).toBe("Marie ______ l'ordinateur à la maison.");
  });
});

describe("Mechanical naturalness pass keeps the (nous) cue", () => {
  it("injects the cue through applyMechanicalNaturalness", () => {
    const repaired = applyMechanicalNaturalness(screenshotPrompt(), screenshotRoll());
    expect(repaired.line1_prompt).toMatch(/^\(nous\)/i);
    expect(repaired.expected_line1_canonical).not.toMatch(/\(nous\)/i);
  });
});

describe("Fallback generation surfaces (vous) on the Practice cloze", () => {
  it("renders the person cue in Line 1 and not in the canonical", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(9),
        forceClauseNodeId: "clause_imperative",
        forceTenseNodeId: "tense_imperatif_present",
        forceFrameNodeId: "frame_standard_intransitive",
        forceVerbNodeId: "verb_rester",
        forceNounNodeId: "noun_bibliotheque",
        forceSubjectNodeId: "subj_vous",
      });
      expect(roll.subject.node_id).toBe("subj_vous");
      expect(imperativePersonCue(roll)).toBe("vous");

      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      expect(data.line1_prompt).toMatch(/^\(vous\)/i);
      expect(data.expected_line1_canonical).not.toMatch(/\(vous\)/i);
      expect(data.expected_line2_canonical).not.toMatch(/\(vous\)/i);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Copying the person cue is not a grading error", () => {
  it("strips (nous) so a copied prompt cue still matches the canonical", () => {
    expect(stripImperativePersonCues("(nous) Rentrons l'ordinateur à la maison !")).toBe(
      "Rentrons l'ordinateur à la maison !"
    );

    const analysis = analyzeDrillSubmission({
      roll: screenshotRoll(),
      canonicalLine1: "Rentrons l'ordinateur à la maison !",
      canonicalLine2: "Rentrons-le à la maison !",
      userLine1: "(nous) Rentrons l'ordinateur à la maison !",
      userLine2: "(nous) Rentrons-le à la maison !",
    });
    expect(analysis.line1Correct).toBe(true);
    expect(analysis.line2Correct).toBe(true);
  });
});

describe("Practice render wiring", () => {
  it("runs ensureImperativePersonVisible on generate and does not show a person chip", () => {
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    const filter = fs.readFileSync(FILTER, "utf8");
    const renderer = fs.readFileSync(RENDERER, "utf8");
    const generateHelper = fs.readFileSync(path.resolve(process.cwd(), "src/lib/practice-generate.ts"), "utf8");
    expect(generateHelper).toContain("ensureImperativePersonVisible");
    expect(workspace).not.toContain("practicePromptImperativePersonChip");
    expect(filter).toContain("ensureImperativePersonVisible");
    expect(renderer).toMatch(/imperative_person_must_be_visible_in_line1_prompt/);
    expect(workspace).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
