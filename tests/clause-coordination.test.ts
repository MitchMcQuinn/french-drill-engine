import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  ensureCoordinatedClauses,
  judgeCoordinatedClauseShape,
  promptHasClauseCoordination,
  promptMatchesRolledClauseForm,
  textHasClauseCoordination,
} from "@/lib/engine/clause-coordination";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { getClauseCode } from "@/lib/engine/constraints";
import { generateApprovedDrill } from "@/lib/llm/generate-drill";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import type { EngineConfigRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-12-03T00:00:00.000Z",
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

const SCREENSHOT_ONE_CLAUSE =
  "Marie va ouvrir cette cave.";

describe("Coordonnée clause detection", () => {
  it("rejects the screenshot one-clause sentence", () => {
    expect(textHasClauseCoordination(SCREENSHOT_ONE_CLAUSE)).toBe(false);
    expect(textHasClauseCoordination("Marie ______ cette cave.")).toBe(false);
  });

  it("accepts two finite clauses joined by et / puis / mais", () => {
    expect(textHasClauseCoordination("Marie va ouvrir cette cave, et elle part.")).toBe(true);
    expect(
      textHasClauseCoordination("Marie a descendu les valises, puis elle est partie.")
    ).toBe(true);
    expect(textHasClauseCoordination("Il ouvre la porte, mais il reste.")).toBe(true);
  });

  it("does not treat NP coordination or subject compounds as clause coordination", () => {
    expect(textHasClauseCoordination("Marie ouvre la porte et la fenêtre.")).toBe(false);
    expect(textHasClauseCoordination("Claire et Sophie ouvrent la cave.")).toBe(false);
  });
});

describe("Coordonnée ensure + gate", () => {
  function screenshotRoll(): RollResult {
    return {
      roll_id: "test-coordonnee-ouvrir",
      mode_used: "static",
      clause_form: node("clause_coordinated"),
      tense_mood: node("tense_futur_proche"),
      syntactic_frame: node("frame_core_aux_avoir"),
      verb: node("verb_ouvrir"),
      locked_auxiliary: "avoir",
      locked_preposition: null,
      complement_noun: node("noun_cave"),
      determiner_mode: "definite",
      determiner_surface: "cette",
      complement_phrase: "cette cave",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: [],
      subject: node("subj_marie"),
      active_mechanics: ["elision_liaison"],
      stage_audits: [],
    };
  }

  function oneClausePrompt(): PromptRenderOutput {
    return {
      target_verb_display: "ouvrir — Futur proche • Coordonnée",
      line1_prompt: "Marie ______ cette cave.",
      line2_instruction: "This drill grades conjugation only.",
      context_hint: "",
      expected_line1_canonical: SCREENSHOT_ONE_CLAUSE,
      expected_line2_canonical: SCREENSHOT_ONE_CLAUSE,
    };
  }

  it("denies a Coordonnée roll that shipped a single clause", () => {
    const roll = screenshotRoll();
    const prompt = oneClausePrompt();
    expect(promptMatchesRolledClauseForm(prompt, roll)).toBe(false);
    expect(judgeCoordinatedClauseShape(prompt, roll)?.decision).toBe("deny");
  });

  it("appends a second finite clause instead of relabeling the roll", () => {
    const roll = screenshotRoll();
    const fixed = ensureCoordinatedClauses(oneClausePrompt(), roll);
    expect(getClauseCode(roll.clause_form)).toBe("coordinated");
    expect(promptHasClauseCoordination(fixed)).toBe(true);
    expect(fixed.line1_prompt).toMatch(/,\s*et elle part/i);
    expect(fixed.expected_line1_canonical).toMatch(/,\s*et elle part\./i);
    expect(fixed.expected_line2_canonical).toMatch(/,\s*et elle part\./i);
    expect(judgeCoordinatedClauseShape(fixed, roll)).toBeNull();
  });

  it("leaves non-Coordonnée drills alone", () => {
    const roll = { ...screenshotRoll(), clause_form: node("clause_declarative") };
    const prompt = oneClausePrompt();
    expect(promptMatchesRolledClauseForm(prompt, roll)).toBe(true);
    expect(ensureCoordinatedClauses(prompt, roll)).toEqual(prompt);
    expect(judgeCoordinatedClauseShape(prompt, roll)).toBeNull();
  });
});

describe("Coordonnée generation (offline fallback)", () => {
  it("fallback renderer never ships a one-clause Coordonnée", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(42),
      forceClauseNodeId: "clause_coordinated",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_core_aux_avoir",
      forceVerbNodeId: "verb_ouvrir",
      forceNounNodeId: "noun_cave",
      forceSubjectNodeId: "subj_marie",
    });
    expect(getClauseCode(roll.clause_form)).toBe("coordinated");

    const { data, provider } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(provider).toBe("fallback");
    expect(promptHasClauseCoordination(data)).toBe(true);
    expect(data.line1_prompt).toMatch(/\bet\b|\bou\b|\bmais\b|\bdonc\b|\bor\b|\bni\b|\bcar\b|\bpuis\b/i);
    expect(data.expected_line1_canonical).not.toBe(SCREENSHOT_ONE_CLAUSE);
  });

  it("approved generate path returns a real Coordonnée example", async () => {
    const result = await withoutGemini(() =>
      generateApprovedDrill({
        rng: makeSeededRng(99),
        forceClauseNodeId: "clause_coordinated",
        forceTenseNodeId: "tense_futur_proche",
        forceFrameNodeId: "frame_core_aux_avoir",
        forceVerbNodeId: "verb_ouvrir",
        forceNounNodeId: "noun_cave",
        forceSubjectNodeId: "subj_marie",
      })
    );
    expect(getClauseCode(result.payload.roll.clause_form)).toBe("coordinated");
    expect(promptHasClauseCoordination(result.payload.prompt)).toBe(true);
    expect(result.payload.prompt.line1_prompt.toLowerCase()).toMatch(/et elle part|puis elle/);
  });

  it("wires coordination into the gate and grade catalog approve", () => {
    const generateSrc = fs.readFileSync(
      path.join(process.cwd(), "src/lib/llm/generate-drill.ts"),
      "utf8"
    );
    const gradeSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/drill/grade/route.ts"),
      "utf8"
    );
    const gateSrc = fs.readFileSync(
      path.join(process.cwd(), "src/lib/llm/natural-french-gate.ts"),
      "utf8"
    );
    const rendererSrc = fs.readFileSync(
      path.join(process.cwd(), "src/lib/llm/prompt-renderer.ts"),
      "utf8"
    );
    expect(generateSrc).toContain("judgeCoordinatedClauseShape");
    expect(generateSrc).toContain("ensureCoordinatedClauses");
    expect(gradeSrc).toContain("promptMatchesRolledClauseForm");
    expect(gateSrc).toMatch(/Coordonnée|coordinated/);
    expect(rendererSrc).toContain("coordinated_clause");
    expect(rendererSrc).toMatch(/Two finite clauses/);
  });
});
