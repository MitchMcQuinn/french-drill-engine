import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import type { RollResult } from "@/lib/types";

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function passerPassiveRoll(): RollResult {
  return {
    roll_id: "gate-ban-roll",
    mode_used: "dynamic",
    clause_form: node("clause_passive"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_passer"),
    locked_auxiliary: "être",
    locked_preposition: null,
    complement_noun: node("noun_vacances"),
    determiner_mode: "definite",
    determiner_surface: "ses",
    complement_phrase: "ses vacances",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["les"],
    subject: node("subj_les_voyageuses"),
    active_mechanics: ["passive_agreement"],
    stage_audits: [],
  };
}

describe("gate permanent pattern bans", () => {
  it("teaches the Natural French gate to recommend permanent bans on deny", () => {
    const gate = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/llm/natural-french-gate.ts"),
      "utf8"
    );
    expect(gate).toContain("permanent_pattern_ban");
    expect(gate).toContain("PERMANENT PATTERN BAN");
    expect(gate).toContain("clause_verb");
    expect(gate).toContain("verb_noun_frame");
    expect(gate).toContain("Do not recommend kind = clause_tense");
    const pipeline = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/llm/generate-drill.ts"),
      "utf8"
    );
    expect(pipeline).toContain("applyPermanentBanFromGateDeny");
    expect(pipeline).toContain("willReroll");
    expect(pipeline).toContain("combinationBanLabel");
    expect(pipeline.indexOf("applyPermanentBanFromGateDeny")).toBeLessThan(
      pipeline.indexOf("recordGateReroll({")
    );
    expect(pipeline).toContain("ban,");
  });

  it("applies a recommended permanent ban before the next generate in the gate loop", async () => {
    const {
      runNaturalFrenchGateLoop,
    } = await import("@/lib/llm/natural-french-gate");
    const applied: string[] = [];
    let generates = 0;

    const result = await runNaturalFrenchGateLoop({
      generate: async () => {
        generates += 1;
        return {
          roll: passerPassiveRoll(),
          prompt: {
            line1_prompt: "Ses vacances ______ ______ par les voyageuses.",
            expected_line1_canonical:
              "Ses vacances ont été passées par les voyageuses.",
            expected_line2_canonical: "Elles les ont passées.",
          },
          llm_provider: "gemini" as const,
          banned_before_generate: [...applied],
        };
      },
      judge: async () =>
        generates === 1
          ? {
              decision: "deny" as const,
              reason: "Passive passer des vacances is unidiomatic",
              permanent_pattern_ban: {
                apply: true,
                kind: "clause_verb" as const,
                rationale: "Passive never hosts transitive passer.",
              },
            }
          : {
              decision: "approve" as const,
              reason: "natural",
              permanent_pattern_ban: null,
            },
      qaDenyPauseMs: 0,
      onDeniedAttempt: ({ verdict, willReroll }) => {
        if (willReroll && verdict.permanent_pattern_ban?.apply) {
          applied.push(verdict.permanent_pattern_ban.kind);
        }
      },
    });

    expect(result.outcome).toBe("approve");
    expect(applied).toEqual(["clause_verb"]);
    expect(result.payload.banned_before_generate).toEqual(["clause_verb"]);
    expect(result.logs[0]?.permanent_pattern_ban?.apply).toBe(true);
  });
});

describe("buildPermanentBanInputFromGateDeny", () => {
  let dbPath = "";

  beforeEach(() => {
    dbPath = path.join(
      os.tmpdir(),
      `french-drill-gate-ban-${process.pid}-${Date.now()}.db`
    );
    process.env.DATABASE_URL = dbPath;
    const g = globalThis as {
      __frenchDrillSqlite?: { close?: () => void };
      __frenchDrillDb?: unknown;
      __frenchDrillBootstrapped?: boolean;
    };
    try {
      g.__frenchDrillSqlite?.close?.();
    } catch {
      /* ignore */
    }
    delete g.__frenchDrillSqlite;
    delete g.__frenchDrillDb;
    delete g.__frenchDrillBootstrapped;
    vi.resetModules();
  });

  afterEach(() => {
    const g = globalThis as {
      __frenchDrillSqlite?: { close?: () => void };
      __frenchDrillDb?: unknown;
      __frenchDrillBootstrapped?: boolean;
    };
    try {
      g.__frenchDrillSqlite?.close?.();
    } catch {
      /* ignore */
    }
    delete g.__frenchDrillSqlite;
    delete g.__frenchDrillDb;
    delete g.__frenchDrillBootstrapped;
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.unlinkSync(dbPath + suffix);
      } catch {
        /* ignore */
      }
    }
  });

  it("creates a clause_verb ban from a Passive × passer deny and dedupes", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const {
      applyPermanentBanFromGateDeny,
      buildPermanentBanInputFromGateDeny,
    } = await import("@/lib/gate-permanent-ban");
    const { listCombinationBans } = await import("@/lib/repo/combination-bans");

    const roll = passerPassiveRoll();
    const input = buildPermanentBanInputFromGateDeny({
      recommendation: {
        apply: true,
        kind: "clause_verb",
        rationale: "Transitive passer does not passivize.",
      },
      roll,
      denyReason: "unidiomatic passive",
    });
    expect(input).toMatchObject({
      kind: "clause_verb",
      clause_code: "passive",
      verb_node_id: "verb_passer",
      verb: "passer",
    });

    const created = applyPermanentBanFromGateDeny({
      recommendation: {
        apply: true,
        kind: "clause_verb",
        rationale: "Transitive passer does not passivize.",
      },
      roll,
      denyReason: "unidiomatic passive",
    });
    expect(created?.kind).toBe("clause_verb");
    expect(listCombinationBans({ activeOnly: true })).toHaveLength(1);

    const again = applyPermanentBanFromGateDeny({
      recommendation: {
        apply: true,
        kind: "clause_verb",
        rationale: "duplicate",
      },
      roll,
      denyReason: "unidiomatic passive",
    });
    expect(again).toBeNull();
    expect(listCombinationBans({ activeOnly: true })).toHaveLength(1);
  });

  it("does not persist a clause_tense ban from one denied sentence", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const {
      applyPermanentBanFromGateDeny,
      buildPermanentBanInputFromGateDeny,
    } = await import("@/lib/gate-permanent-ban");
    const { listCombinationBans } = await import("@/lib/repo/combination-bans");

    const roll = passerPassiveRoll();
    const recommendation = {
      apply: true,
      kind: "clause_tense" as const,
      rationale: "Passé composé cannot host this one sentence.",
    };
    expect(
      buildPermanentBanInputFromGateDeny({
        recommendation,
        roll,
        denyReason: "Je ai is missing elision",
      })
    ).toBeNull();
    expect(
      applyPermanentBanFromGateDeny({
        recommendation,
        roll,
        denyReason: "Je ai is missing elision",
      })
    ).toBeNull();
    expect(listCombinationBans({ activeOnly: true })).toHaveLength(0);
  });

  it("ignores recommendations with apply=false", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const { buildPermanentBanInputFromGateDeny } = await import(
      "@/lib/gate-permanent-ban"
    );
    expect(
      buildPermanentBanInputFromGateDeny({
        recommendation: {
          apply: false,
          kind: "verb_noun_frame",
          rationale: "one-off",
        },
        roll: passerPassiveRoll(),
        denyReason: "awkward",
      })
    ).toBeNull();
  });
});
