import { describe, expect, it } from "vitest";
import { candidateAdaptiveRuleFromReroll, explainAdaptiveRule } from "@/lib/adaptive-constraints";
import {
  filterAdaptiveBlockedNouns,
  pruneVerbsForFrame,
} from "@/lib/engine/constraints";
import { SEED_NODES } from "@/db/seed-data";
import type { AdaptiveRollRuleRecord, NodeRecord, PromptRenderOutput, RollResult } from "@/lib/types";

function node(id: string): NodeRecord {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function locativeRoll(): RollResult {
  return {
    roll_id: "adaptive-roll",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_core_aux_etre"),
    verb: node("verb_monter"),
    locked_auxiliary: "être",
    locked_preposition: "dans",
    complement_noun: node("noun_cave"),
    determiner_mode: "definite",
    determiner_surface: "la",
    complement_phrase: "dans la cave",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: node("subj_il"),
    active_mechanics: ["aux_eviction", "negation_framing"],
    stage_audits: [],
  };
}

function prompt(): PromptRenderOutput {
  return {
    target_verb_display: "monter — Passé composé • Core Auxiliary Être",
    line1_prompt: "Il ne ______ pas monté dans la cave.",
    line2_instruction: "This drill grades conjugation only.",
    context_hint: "",
    expected_line1_canonical: "Il n'est pas monté dans la cave.",
    expected_line2_canonical: "Il n'est pas monté dans la cave.",
  };
}

describe("adaptive constraints", () => {
  it("derives a locative exact-pair rule from a reroll reason", () => {
    const candidate = candidateAdaptiveRuleFromReroll({
      reason: "Wrong preposition for location.",
      roll: locativeRoll(),
      prompt: prompt(),
    });
    expect(candidate).toMatchObject({
      kind: "block_locative_pair",
      frameCode: "core_aux_etre",
      verbNodeId: "verb_monter",
      nounNodeId: "noun_cave",
      reasonFamily: "locative_pair",
    });
  });

  it("filters blocked nouns before the roll reaches the renderer", () => {
    const roll = locativeRoll();
    const nouns = [node("noun_cave"), node("noun_bibliotheque")];
    const rules: AdaptiveRollRuleRecord[] = [
      {
        rule_key: "block_locative_pair|core_aux_etre|verb_monter|noun_cave",
        kind: "block_locative_pair",
        frame_code: "core_aux_etre",
        verb_node_id: "verb_monter",
        verb: "monter",
        noun_node_id: "noun_cave",
        noun: "cave",
        reason_family: "locative_pair",
        trigger_reason: "wrong preposition for location",
        hit_count: 2,
        active: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
        activated_at: "2026-01-01T00:00:00.000Z",
        last_seen_catalog_key: "x",
        viewer_id: "",
      },
    ];
    const filtered = filterAdaptiveBlockedNouns(
      nouns,
      roll.verb,
      "core_aux_etre",
      rules
    );
    expect(filtered.map((n) => n.node_id)).toEqual(["noun_bibliotheque"]);
    expect(explainAdaptiveRule(rules[0]!)).toMatch(/locative rolls/i);
  });

  it("prunes verbs whose only compatible noun is adaptively blocked", () => {
    const frame = node("frame_core_aux_etre");
    const clause = node("clause_negative");
    const verbs = [node("verb_monter")];
    const nouns = [node("noun_cave")];
    const rules: AdaptiveRollRuleRecord[] = [
      {
        rule_key: "block_locative_pair|core_aux_etre|verb_monter|noun_cave",
        kind: "block_locative_pair",
        frame_code: "core_aux_etre",
        verb_node_id: "verb_monter",
        verb: "monter",
        noun_node_id: "noun_cave",
        noun: "cave",
        reason_family: "locative_pair",
        trigger_reason: "wrong preposition for location",
        hit_count: 2,
        active: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
        activated_at: "2026-01-01T00:00:00.000Z",
        last_seen_catalog_key: "x",
        viewer_id: "",
      },
    ];
    const pruned = pruneVerbsForFrame(verbs, frame, clause, nouns, rules);
    expect(pruned.survivors).toHaveLength(0);
  });
});
