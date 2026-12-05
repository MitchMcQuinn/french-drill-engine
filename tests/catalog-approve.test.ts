import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  CATALOG_APPROVED_BY_GATE,
  rollHitsActiveCombinationBan,
  shouldApproveGeneratedDrillForCatalog,
} from "@/lib/catalog-approve";
import type {
  CombinationBanRecord,
  GeneratedDrillPayload,
  NodeRecord,
  RollResult,
} from "@/lib/types";

const ROOT = process.cwd();

function stubNode(
  id: string,
  category: NodeRecord["category"],
  lemma: string,
  code: string
): NodeRecord {
  return {
    node_id: id,
    category,
    lemma,
    metadata: { label: lemma, code },
    config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
    stats: { attempts: 0, errors: 0, last_seen: null },
  };
}

function stubRoll(overrides: Partial<RollResult> = {}): RollResult {
  return {
    roll_id: "roll-catalog-approve",
    mode_used: "static",
    clause_form: stubNode("clause_passive", "clause_form", "Passive", "passive"),
    tense_mood: stubNode("tense_pres", "tense_mood", "Présent", "indicatif_present"),
    syntactic_frame: stubNode("frame_cod", "syntactic_frame", "COD", "standard_transitive"),
    verb: stubNode("verb_passer", "verb", "passer", "passer"),
    locked_auxiliary: "être",
    locked_preposition: null,
    complement_noun: stubNode("noun_vacances", "noun", "vacances", "vacances"),
    determiner_mode: "definite",
    determiner_surface: "les",
    complement_phrase: "les vacances",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: stubNode("subj_vacances", "subject", "Ses vacances", "vacances"),
    active_mechanics: [],
    stage_audits: [],
    ...overrides,
  };
}

const samplePayload: GeneratedDrillPayload = {
  roll: stubRoll(),
  prompt: {
    target_verb_display: "passer",
    line1_prompt: "Ses vacances ______ ______.",
    line2_instruction: "Rewrite",
    context_hint: "",
    expected_line1_canonical: "Ses vacances sont passées.",
    expected_line2_canonical: "Elles y sont passées.",
  },
  llm_provider: "gemini",
};

describe("catalog approve at generate time", () => {
  it("detects active clause×verb bans on a roll", () => {
    const bans: CombinationBanRecord[] = [
      {
        id: "ban1",
        kind: "clause_verb",
        clause_code: "passive",
        tense_code: null,
        frame_code: null,
        verb_node_id: "verb_passer",
        verb: "passer",
        noun_node_id: null,
        noun: "",
        notes: "",
        active: true,
        created_at: "",
        updated_at: "",
        created_by: "test",
      },
    ];
    expect(rollHitsActiveCombinationBan(stubRoll(), bans)).toBe(true);
    expect(
      rollHitsActiveCombinationBan(
        stubRoll({
          clause_form: stubNode("clause_decl", "clause_form", "Déclarative", "declarative"),
        }),
        bans
      )
    ).toBe(false);
  });

  it("only catalogs gate-approved, non-catalog, non-banned drills", () => {
    expect(
      shouldApproveGeneratedDrillForCatalog({
        outcome: "approve",
        payload: samplePayload,
      })
    ).toBe(true);

    expect(
      shouldApproveGeneratedDrillForCatalog({
        outcome: "retry_cap",
        payload: samplePayload,
      })
    ).toBe(false);

    expect(
      shouldApproveGeneratedDrillForCatalog({
        outcome: "approve",
        payload: { ...samplePayload, llm_provider: "catalog" },
      })
    ).toBe(false);

    expect(
      shouldApproveGeneratedDrillForCatalog({
        outcome: "approve",
        payload: { ...samplePayload, llm_provider: "null_catalog" },
      })
    ).toBe(false);

    const bans: CombinationBanRecord[] = [
      {
        id: "ban1",
        kind: "clause_verb",
        clause_code: "passive",
        tense_code: null,
        frame_code: null,
        verb_node_id: "verb_passer",
        verb: "passer",
        noun_node_id: null,
        noun: "",
        notes: "",
        active: true,
        created_at: "",
        updated_at: "",
        created_by: "test",
      },
    ];
    expect(
      shouldApproveGeneratedDrillForCatalog(
        { outcome: "approve", payload: samplePayload },
        bans
      )
    ).toBe(false);
  });

  it("wires generateApprovedDrill to approveSharedDrill after a gate pass", () => {
    const generate = fs.readFileSync(
      path.resolve(ROOT, "src/lib/llm/generate-drill.ts"),
      "utf8"
    );
    const blurb = fs.readFileSync(path.resolve(ROOT, "src/lib/catalog-ux.ts"), "utf8");
    expect(generate).toContain("shouldApproveGeneratedDrillForCatalog");
    expect(generate).toContain("approveSharedDrill");
    expect(generate).toContain("CATALOG_APPROVED_BY_GATE");
    expect(CATALOG_APPROVED_BY_GATE).toBe("natural_french_gate");
    expect(blurb).toContain("Natural French gate");
    expect(blurb).not.toContain("graded correct");
  });
});
