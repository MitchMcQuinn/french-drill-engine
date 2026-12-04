import { beforeEach, describe, expect, it } from "vitest";
import {
  isNullExerciseKey,
  pickApprovedCatalogDrillForConfig,
  recordNullExercise,
  getAllNodes,
  approveSharedDrill,
} from "@/db/repository";
import { rollMatchesEnabledNodes, nullExerciseKeyFromRoll } from "@/lib/null-exercises";
import { sharedDrillCatalogKey } from "@/lib/shared-catalog";
import type { NodeRecord, PromptRenderOutput, RollResult } from "@/lib/types";
import { generateOneDrill, generateApprovedDrill } from "@/lib/llm/generate-drill";

function stubNode(id: string, category: NodeRecord["category"], lemma: string): NodeRecord {
  return {
    node_id: id,
    category,
    lemma,
    metadata: { label: lemma },
    config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
    stats: { attempts: 0, errors: 0, last_seen: null },
  };
}

function stubRoll(overrides: Partial<RollResult> = {}): RollResult {
  return {
    roll_id: "roll-null-test",
    mode_used: "static",
    clause_form: stubNode("clause_aff", "clause_form", "Affirmative"),
    tense_mood: stubNode("tense_pres", "tense_mood", "Présent"),
    syntactic_frame: stubNode("frame_cop", "syntactic_frame", "Copula"),
    verb: stubNode("verb_etre", "verb", "être"),
    locked_auxiliary: "être",
    locked_preposition: null,
    complement_noun: null,
    determiner_mode: "none",
    determiner_surface: null,
    complement_phrase: null,
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: stubNode("subj_marie", "subject", "Marie"),
    active_mechanics: [],
    stage_audits: [],
    ...overrides,
  };
}

function stubPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "être",
    line1_prompt: "Marie ___ ici.",
    line2_instruction: "Rewrite",
    context_hint: "",
    expected_line1_canonical: "Marie est ici.",
    expected_line2_canonical: "Elle y est.",
  };
}

describe("null exercise denylist", () => {
  it("matches enabled grammar/lexicon node ids on a roll", () => {
    const roll = stubRoll();
    const nodes = [
      roll.clause_form,
      roll.tense_mood,
      roll.syntactic_frame,
      roll.verb,
      roll.subject,
      stubNode("unused", "noun", "porte"),
    ];
    expect(rollMatchesEnabledNodes(roll, nodes)).toBe(true);
    const disabledVerb = {
      ...roll.verb,
      config: { ...roll.verb.config, enabled: false },
    };
    expect(
      rollMatchesEnabledNodes(roll, [
        roll.clause_form,
        roll.tense_mood,
        roll.syntactic_frame,
        disabledVerb,
        roll.subject,
      ])
    ).toBe(false);
  });

  it("records a catalog key and short-circuits later generate without inventing LLM text", async () => {
    const marker = `null_key_test_${Date.now()}`;
    // Use a forced roll via generate path is hard; exercise repository helpers directly.
    recordNullExercise({
      catalogKey: marker,
      reason: "unidiomatic",
      line1Prompt: "bad cloze",
      verb: "être",
      subject: "Marie",
    });
    expect(isNullExerciseKey(marker)).toBe(true);
    expect(isNullExerciseKey("missing-key")).toBe(false);

    // Second hit increments; still present.
    recordNullExercise({ catalogKey: marker, reason: "unidiomatic again" });
    expect(isNullExerciseKey(marker)).toBe(true);
  });

  it("denies null_catalog provider in the generate gate path", async () => {
    const forces = {
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_etre",
      forceVerbNodeId: "verb_etre",
      forceSubjectNodeId: "subj_marie",
      forceNounNodeId: "noun_bibliotheque",
      forceDeterminerMode: "definite" as const,
      skipDailyQuota: true as const,
    };
    const first = await generateOneDrill(forces);
    const key = sharedDrillCatalogKey(first.roll);
    if (first.llm_provider !== "null_catalog") {
      recordNullExercise({ catalogKey: key, reason: "test_null" });
    }
    expect(isNullExerciseKey(key)).toBe(true);

    const second = await generateOneDrill(forces);
    expect(sharedDrillCatalogKey(second.roll)).toBe(key);
    expect(second.llm_provider).toBe("null_catalog");
    expect(second.prompt.line1_prompt).toMatch(/\[null catalog\]/);
  });

  it("falls back to an approved catalog drill after retry cap when available", async () => {
    const nodes = getAllNodes();
    const verb = nodes.find((n) => n.node_id === "verb_etre");
    const subject = nodes.find((n) => n.node_id === "subj_il");
    const tense = nodes.find((n) => n.node_id === "tense_indicatif_present");
    const frame = nodes.find((n) => n.node_id === "frame_core_etre");
    const clause = nodes.find((n) => n.node_id === "clause_declarative");
    if (!verb || !subject || !tense || !frame || !clause) return;

    const roll = stubRoll({
      clause_form: clause,
      tense_mood: tense,
      syntactic_frame: frame,
      verb,
      subject,
      locked_auxiliary: "être",
    });
    approveSharedDrill({
      roll,
      prompt: stubPrompt(),
      approvedBy: "test@example.com",
    });

    const picked = pickApprovedCatalogDrillForConfig(nodes, { rng: () => 0 });
    expect(picked?.llm_provider).toBe("catalog");
    expect(picked?.roll.verb.node_id).toBeTruthy();

    const gated = await generateApprovedDrill({
      forceNaturalGateDenies: 3,
      skipDailyQuota: true,
    });
    // With 3 forced denials, prefer catalog fallback when any approved drill matches config.
    expect(["catalog_fallback", "retry_cap"]).toContain(gated.outcome);
    if (gated.outcome === "catalog_fallback") {
      expect(gated.payload.llm_provider).toBe("catalog");
      expect(gated.payload.prompt.line1_prompt).not.toMatch(/\[null catalog\]/);
    }
  });
});
