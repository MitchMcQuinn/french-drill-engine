import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  computeTargetClitics,
  getFrameCode,
  isIndirectObjectFrame,
  isVerbCompatibleWithFrame,
} from "@/lib/engine/constraints";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import { shouldShowPracticeLine2 } from "@/lib/practice-ux";
import type { EngineConfigRecord } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-12-07T00:00:00.000Z",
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

describe("standard_indirect lui/leur frame", () => {
  it("seeds the frame, COI verbs, and person complements", () => {
    const ids = SEED_NODES.map((n) => n.node_id);
    expect(ids).toContain("frame_standard_indirect");
    expect(ids).toContain("verb_telephoner");
    expect(ids).toContain("verb_parler");
    expect(ids).toContain("noun_julien");
    expect(ids).toContain("noun_voisines");
  });

  it("restricts the frame to à + person verbs", () => {
    expect(isVerbCompatibleWithFrame(node("verb_telephoner"), "standard_indirect", "declarative")).toBe(
      true
    );
    expect(isVerbCompatibleWithFrame(node("verb_parler"), "standard_indirect", "declarative")).toBe(
      true
    );
    expect(isVerbCompatibleWithFrame(node("verb_descendre"), "standard_indirect", "declarative")).toBe(
      false
    );
    expect(isVerbCompatibleWithFrame(node("verb_telephoner"), "standard_transitive", "declarative")).toBe(
      false
    );
    expect(isVerbCompatibleWithFrame(node("verb_telephoner"), "standard_indirect", "passive")).toBe(
      false
    );
  });

  it("maps singular person complements to lui and plural to leur", () => {
    expect(
      computeTargetClitics({
        frameCode: "standard_indirect",
        preposition: "à",
        determinerMode: "none",
        noun: node("noun_julien"),
      })
    ).toEqual(["lui"]);
    expect(
      computeTargetClitics({
        frameCode: "standard_indirect",
        preposition: "à",
        determinerMode: "definite",
        noun: node("noun_voisines"),
      })
    ).toEqual(["leur"]);
    expect(
      computeTargetClitics({
        frameCode: "standard_indirect",
        preposition: "à",
        determinerMode: "definite",
        noun: node("noun_julien"),
      })
    ).not.toContain("y");
  });

  it("rolls à + person with lui, never le/la/y", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(11),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_standard_indirect",
      forceVerbNodeId: "verb_telephoner",
      forceNounNodeId: "noun_julien",
      forceSubjectNodeId: "subj_marie",
    });
    expect(isIndirectObjectFrame(getFrameCode(roll.syntactic_frame))).toBe(true);
    expect(roll.locked_preposition).toBe("à");
    expect(roll.locked_auxiliary).toBe("avoir");
    expect(roll.complement_phrase).toBe("à Julien");
    expect(roll.target_clitics).toEqual(["lui"]);
    expect(roll.active_mechanics).toContain("prep_pronoun_mismatch");
    expect(roll.active_mechanics).not.toContain("direct_object_agreement");
    expect(shouldShowPracticeLine2("standard_indirect")).toBe(true);
  });

  it("rolls aux + plural person with leur", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(12),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_standard_indirect",
      forceVerbNodeId: "verb_parler",
      forceNounNodeId: "noun_etudiants_coi",
      forceSubjectNodeId: "subj_marie",
    });
    expect(roll.complement_phrase).toBe("aux étudiants");
    expect(roll.target_clitics).toEqual(["leur"]);
  });

  it("renders Line 2 with lui, not le/la", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(13),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_standard_indirect",
      forceVerbNodeId: "verb_telephoner",
      forceNounNodeId: "noun_julien",
      forceSubjectNodeId: "subj_marie",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line1_canonical).toMatch(/à Julien/i);
    expect(data.expected_line2_canonical.toLowerCase()).toMatch(/\blui\b/);
    expect(data.expected_line2_canonical.toLowerCase()).not.toMatch(/\b(le|la|y)\b/);
    expect(data.line2_instruction).not.toMatch(/\blui\b/i);
  });

  it("keeps the past participle invariable with a feminine COI", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(14),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_standard_indirect",
      forceVerbNodeId: "verb_telephoner",
      forceNounNodeId: "noun_sophie",
      forceSubjectNodeId: "subj_julien",
    });
    const { data } = await withoutGemini(() => renderDrillPrompt(roll));
    expect(data.expected_line2_canonical.toLowerCase()).toContain("lui a téléphoné");
    expect(data.expected_line2_canonical.toLowerCase()).not.toContain("téléphonée");
  });

  it("tags le/la instead of lui as a preposition-to-pronoun mismatch", async () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(15),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_standard_indirect",
      forceVerbNodeId: "verb_telephoner",
      forceNounNodeId: "noun_julien",
      forceSubjectNodeId: "subj_marie",
    });
    const { data: prompt } = await withoutGemini(() => renderDrillPrompt(roll));
    const { data: grade } = await withoutGemini(() =>
      gradeDrillResponse({
        roll,
        prompt,
        userLine1: prompt.expected_line1_canonical,
        userLine2: prompt.expected_line2_canonical.replace(/\blui\b/i, "le"),
      })
    );
    expect(grade.line1_correct).toBe(true);
    expect(grade.line2_correct).toBe(false);
    expect(grade.error_nodes).toContain("prep_pronoun_mismatch");
  });
});
