import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  decisionsFromRoll,
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_COMPOSE,
  ROLL_TREE_WAIT_PENDING,
  rollTreeWaitDecisionAt,
} from "../src/lib/roll-tree-wait";
import type { NodeRecord, RollResult } from "../src/lib/types";

const ROOT = process.cwd();

function stubNode(id: string, category: NodeRecord["category"], lemma: string): NodeRecord {
  return {
    node_id: id,
    category,
    lemma,
    metadata: {},
    config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
    stats: { attempts: 0, errors: 0, last_seen: null },
  };
}

function stubRoll(overrides: Partial<RollResult> = {}): RollResult {
  return {
    roll_id: "roll-test",
    mode_used: "static",
    clause_form: stubNode("clause_neg", "clause_form", "Negative (ne ... pas)"),
    tense_mood: stubNode("tense_pc", "tense_mood", "Passé composé"),
    syntactic_frame: stubNode("frame_cod", "syntactic_frame", "Transitive with COD"),
    verb: stubNode("verb_ouvrir", "verb", "ouvrir"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: stubNode("noun_porte", "noun", "porte"),
    determiner_mode: "definite",
    determiner_surface: "la",
    complement_phrase: "la porte",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: stubNode("subj_julien", "subject", "Julien"),
    active_mechanics: [],
    stage_audits: [],
    ...overrides,
  };
}

describe("roll tree wait animation", () => {
  it("stays generic until a real roll arrives", () => {
    expect(ROLL_TREE_WAIT_PENDING).toBe("Generating new exercise…");
    expect(rollTreeWaitDecisionAt(0, [ROLL_TREE_WAIT_PENDING])).toBe(
      "Generating new exercise…"
    );
  });

  it("builds honest decision lines from the sampled roll", () => {
    const lines = decisionsFromRoll(stubRoll());
    expect(lines[0]).toBe(ROLL_TREE_WAIT_PENDING);
    expect(lines.some((d) => /Julien/.test(d))).toBe(true);
    expect(lines.some((d) => /ouvrir/.test(d))).toBe(true);
    expect(lines.some((d) => /Passé composé/i.test(d))).toBe(true);
    expect(lines.some((d) => /Determining the auxiliary/i.test(d))).toBe(true);
    expect(lines.some((d) => /auxiliary (avoir|être)/i.test(d))).toBe(false);
    expect(lines.at(-1)).toBe(ROLL_TREE_WAIT_COMPOSE);
    expect(nextRollTreeWaitIndex(0, lines.length)).toBe(1);
    expect(nextRollTreeWaitIndex(lines.length - 1, lines.length)).toBe(lines.length - 1);
  });

  it("never invents a subject that was not rolled", () => {
    const lines = decisionsFromRoll(
      stubRoll({
        subject: stubNode("subj_nous", "subject", "nous"),
      })
    );
    expect(lines.some((d) => /Julien|Marie/.test(d))).toBe(false);
    expect(lines.some((d) => /« nous »/.test(d))).toBe(true);
  });

  it("keeps the spinner and puts decision text under it on Practice generate", () => {
    const workspace = fs.readFileSync(
      path.resolve(ROOT, "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const anim = fs.readFileSync(
      path.resolve(ROOT, "src/components/RollTreeWaitAnimation.tsx"),
      "utf8"
    );
    const route = fs.readFileSync(
      path.resolve(ROOT, "src/app/api/drill/generate/route.ts"),
      "utf8"
    );
    expect(workspace).toContain("RollTreeWaitAnimation");
    expect(workspace).toContain("readGenerateResponse");
    expect(workspace).toContain("waitDecisions");
    expect(anim).toContain("LoadingArrows");
    expect(anim).toContain("data-practice-roll-tree-wait");
    expect(anim).toContain("data-roll-tree-insight");
    expect(anim).not.toContain("data-roll-tree-pipeline");
    expect(anim).not.toContain("data-roll-tree-svg");
    expect(route).toContain("onRollSampled");
    expect(route).toContain("decisionsEventFromRoll");
    expect(route).toContain("GENERATE_NDJSON_CONTENT_TYPE");
    expect(route).toContain("gated.payload.prompt");
  });
});
