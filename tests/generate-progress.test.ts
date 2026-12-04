import { describe, expect, it, vi } from "vitest";
import {
  decisionsEventFromRoll,
  encodeNdjsonLine,
  readGenerateNdjsonStream,
} from "../src/lib/generate-progress";
import type { NodeRecord, RollResult } from "../src/lib/types";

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

function stubRoll(): RollResult {
  return {
    roll_id: "roll-stream",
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
  };
}

describe("generate progress NDJSON", () => {
  it("encodes decisions from the real roll subject", () => {
    const event = decisionsEventFromRoll(stubRoll());
    expect(event.type).toBe("decisions");
    expect(event.decisions.some((line) => /Marie/.test(line))).toBe(true);
    expect(event.decisions.some((line) => /Julien/.test(line))).toBe(false);
    expect(encodeNdjsonLine(event).endsWith("\n")).toBe(true);
  });

  it("reads decisions then complete from a stream body", async () => {
    const roll = stubRoll();
    const decisions = decisionsEventFromRoll(roll);
    const complete = {
      type: "complete" as const,
      roll,
      prompt: {
        target_verb_display: "être",
        line1_prompt: "Marie ___ ici.",
        line2_instruction: "Rewrite",
        context_hint: "",
        expected_line1_canonical: "Marie est ici.",
        expected_line2_canonical: "Marie est ici.",
      },
      llm_provider: "catalog" as const,
    };
    const body = `${encodeNdjsonLine(decisions)}${encodeNdjsonLine(complete)}`;
    const res = new Response(body, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
    });
    const onDecisions = vi.fn();
    const payload = await readGenerateNdjsonStream(res, onDecisions);
    expect(onDecisions).toHaveBeenCalledTimes(1);
    expect(onDecisions.mock.calls[0]![0].some((line: string) => /Marie/.test(line))).toBe(true);
    expect(payload.roll.subject.lemma).toBe("Marie");
    expect(payload.prompt.line1_prompt).toContain("Marie");
  });
});
