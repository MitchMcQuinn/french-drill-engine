import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  getClauseCode,
  getTenseCode,
  pruneTensesForClause,
} from "@/lib/engine/constraints";
import type { ClauseFormMetadata, NodeRecord } from "@/lib/types";

function node(id: string): NodeRecord {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function tenseCodesForClause(clauseId: string): string[] {
  const { survivors } = pruneTensesForClause(
    SEED_NODES.filter((n) => n.category === "tense_mood" && n.config.enabled),
    node(clauseId)
  );
  return survivors.map((t) => getTenseCode(t)).sort();
}

describe("Stage 1 clause × tense pruning", () => {
  it("bans futur proche and infinitif passé under Passive (issue #38)", () => {
    const codes = tenseCodesForClause("clause_passive");
    expect(codes).not.toContain("futur_proche");
    expect(codes).not.toContain("infinitif_passe");
    expect(codes).not.toContain("imperatif_present");
    // Still allows natural passive hosts.
    expect(codes).toContain("passe_compose");
    expect(codes).toContain("indicatif_present");
    expect(codes).toContain("imparfait");
    expect(codes).toContain("plus_que_parfait");
  });

  it("keeps futur proche available for declarative / negative / interrogative", () => {
    for (const clauseId of [
      "clause_declarative",
      "clause_negative",
      "clause_interrogative",
      "clause_emphatic",
      "clause_impersonal",
    ]) {
      expect(tenseCodesForClause(clauseId)).toContain("futur_proche");
    }
  });

  it("restricts infinitif passé to declarative only among finite-ish clause hosts", () => {
    expect(tenseCodesForClause("clause_declarative")).toContain("infinitif_passe");

    const bannedHosts: Array<{ id: string; code: ClauseFormMetadata["code"] }> = [
      { id: "clause_negative", code: "negative" },
      { id: "clause_interrogative", code: "interrogative" },
      { id: "clause_emphatic", code: "emphatic" },
      { id: "clause_impersonal", code: "impersonal" },
      { id: "clause_passive", code: "passive" },
      { id: "clause_coordinated", code: "coordinated" },
      { id: "clause_subordinated", code: "subordinated" },
    ];

    for (const host of bannedHosts) {
      expect(getClauseCode(node(host.id))).toBe(host.code);
      expect(tenseCodesForClause(host.id)).not.toContain("infinitif_passe");
    }
  });

  it("still locks imperative to impératif présent only", () => {
    expect(tenseCodesForClause("clause_imperative")).toEqual(["imperatif_present"]);
  });

  it("records a pruned-reason when Passive drops futur proche", () => {
    const { prunedReasons } = pruneTensesForClause(
      SEED_NODES.filter((n) => n.category === "tense_mood" && n.config.enabled),
      node("clause_passive")
    );
    expect(prunedReasons.some((r) => /futur proche/i.test(r))).toBe(true);
    expect(prunedReasons.some((r) => /infinitif passé/i.test(r))).toBe(true);
  });
});
