import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildConfigDataExport,
  CONFIG_DATA_EXPORT_VERSION,
  configDataExportFilename,
} from "@/lib/config-data-export";
import type {
  CombinationBanRecord,
  NodeRecord,
  PromptRenderOutput,
  RollResult,
} from "@/lib/types";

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

function stubRoll(): RollResult {
  return {
    roll_id: "roll_export_1",
    mode_used: "static",
    clause_form: stubNode("clause_declarative", "clause_form", "Déclarative", "declarative"),
    tense_mood: stubNode("tense_indicatif_present", "tense_mood", "Présent", "indicatif_present"),
    syntactic_frame: stubNode("frame_intransitive", "syntactic_frame", "Intransitive", "intransitive"),
    verb: stubNode("verb_aller", "verb", "aller", "aller"),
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
    subject: stubNode("subj_je", "subject", "je", "je"),
    active_mechanics: [],
    stage_audits: [],
  };
}

function stubPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "aller",
    line1_prompt: "Je ______.",
    line2_instruction: "Réécrivez.",
    context_hint: "",
    expected_line1_canonical: "Je vais.",
    expected_line2_canonical: "J'y vais.",
  };
}

describe("config data export helpers", () => {
  it("builds a versioned payload with counts", () => {
    const ban: CombinationBanRecord = {
      id: "ban-1",
      kind: "clause_tense",
      clause_code: "passive",
      tense_code: "futur_proche",
      frame_code: null,
      verb_node_id: null,
      verb: "",
      noun_node_id: null,
      noun: "",
      notes: "system-like",
      active: true,
      created_by: "super@example.com",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const payload = buildConfigDataExport({
      exported_at: "2026-12-05T18:00:00.000Z",
      shared_drills: [
        {
          catalog_key: "key|1",
          approved: true,
          approved_by: "gate",
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-01T00:00:00.000Z",
          roll: stubRoll(),
          prompt: stubPrompt(),
          conjugation_table: null,
        },
      ],
      gate_rerolls: [
        {
          id: "rr_1",
          created_at: "2026-12-02T00:00:00.000Z",
          catalog_key: "key|1",
          attempt: 1,
          max_attempts: 3,
          reason: "unnatural",
          will_reroll: true,
          verb: "aller",
          tense: "Présent",
          clause_form: "Déclarative",
          frame: "Intransitive",
          subject: "je",
          complement: "",
          line1_prompt: "Je ______.",
          expected_line1: "Je vais.",
          expected_line2: "J'y vais.",
          llm_provider: "gemini",
          roll: stubRoll(),
          prompt: stubPrompt(),
          viewer_id: "prod:x",
          ban_applied: false,
          ban_kind: null,
          ban_id: null,
          ban_label: "",
        },
      ],
      combination_bans: [ban],
    });

    expect(payload.version).toBe(CONFIG_DATA_EXPORT_VERSION);
    expect(payload.exported_at).toBe("2026-12-05T18:00:00.000Z");
    expect(payload.counts).toEqual({
      shared_drills: 1,
      gate_rerolls: 1,
      combination_bans: 1,
    });
    expect(payload.shared_drills[0]?.catalog_key).toBe("key|1");
    expect(payload.gate_rerolls[0]?.reason).toBe("unnatural");
    expect(payload.combination_bans[0]?.id).toBe("ban-1");
  });

  it("names download files with a stable prefix", () => {
    expect(configDataExportFilename(new Date("2026-12-05T18:00:00.000Z"))).toBe(
      "encore-config-data-2026-12-05T18-00-00-000Z.json"
    );
  });
});

describe("config data export from repository", () => {
  let dbPath = "";

  beforeEach(() => {
    dbPath = path.join(
      os.tmpdir(),
      `french-drill-export-${process.pid}-${Date.now()}.db`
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

  it("includes shared drills, rerolls, and bans in one export", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const {
      approveSharedDrill,
      getNodeById,
      listGateRerollsForExport,
      listSharedDrillsForExport,
      recordGateReroll,
    } = await import("@/db/repository");
    const { createCombinationBan, listCombinationBansForExport } = await import(
      "@/lib/repo/combination-bans"
    );
    const { buildConfigDataExport } = await import("@/lib/config-data-export");

    const roll = {
      roll_id: "catalog-export-1",
      mode_used: "dynamic" as const,
      clause_form: getNodeById("clause_declarative")!,
      tense_mood: getNodeById("tense_passe_compose")!,
      syntactic_frame: getNodeById("frame_labile_transitive")!,
      verb: getNodeById("verb_descendre")!,
      locked_auxiliary: "avoir" as const,
      locked_preposition: null,
      complement_noun: getNodeById("noun_poubelles"),
      determiner_mode: "definite" as const,
      determiner_surface: "les",
      complement_phrase: "les poubelles",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["les"],
      subject: getNodeById("subj_on")!,
      active_mechanics: [],
      stage_audits: [],
    } as RollResult;
    const prompt: PromptRenderOutput = {
      target_verb_display: "descendre",
      line1_prompt: "On ______ les poubelles.",
      line2_instruction: "Réécrivez.",
      context_hint: "",
      expected_line1_canonical: "On a descendu les poubelles.",
      expected_line2_canonical: "On les a descendues.",
    };

    approveSharedDrill({
      roll,
      prompt,
      approvedBy: "test@example.com",
    });
    recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: "awkward phrasing",
      willReroll: true,
      roll,
      prompt,
      llmProvider: "gemini",
      viewerId: "prod:test",
    });
    createCombinationBan({
      kind: "clause_tense",
      clause_code: "emphatic",
      tense_code: "imparfait",
      notes: "export me",
      created_by: "super@example.com",
    });

    const payload = buildConfigDataExport({
      shared_drills: listSharedDrillsForExport(),
      gate_rerolls: listGateRerollsForExport(),
      combination_bans: listCombinationBansForExport(),
    });

    expect(payload.counts.shared_drills).toBeGreaterThanOrEqual(1);
    expect(payload.counts.gate_rerolls).toBeGreaterThanOrEqual(1);
    expect(payload.counts.combination_bans).toBeGreaterThanOrEqual(1);
    expect(
      payload.shared_drills.some(
        (d) => d.prompt?.expected_line1_canonical === "On a descendu les poubelles."
      )
    ).toBe(true);
    expect(payload.gate_rerolls.some((r) => r.reason === "awkward phrasing")).toBe(true);
    expect(payload.combination_bans.some((b) => b.notes === "export me")).toBe(true);
  });
});
