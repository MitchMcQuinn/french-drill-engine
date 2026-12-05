import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  combinationBanLabel,
  isClauseTenseBanned,
  isClauseVerbBanned,
  isVerbNounFrameBanned,
  SYSTEM_COMBINATION_BANS,
} from "@/lib/combination-bans";
import {
  filterAdaptiveBlockedNouns,
  getTenseCode,
  isVerbCompatibleWithFrame,
  pruneTensesForClause,
  pruneVerbsForFrame,
} from "@/lib/engine/constraints";
import type { CombinationBanRecord, NodeRecord } from "@/lib/types";

function node(id: string): NodeRecord {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function ban(partial: Partial<CombinationBanRecord> & Pick<CombinationBanRecord, "kind">): CombinationBanRecord {
  return {
    id: partial.id ?? "ban-1",
    kind: partial.kind,
    clause_code: partial.clause_code ?? null,
    tense_code: partial.tense_code ?? null,
    frame_code: partial.frame_code ?? null,
    verb_node_id: partial.verb_node_id ?? null,
    verb: partial.verb ?? "",
    noun_node_id: partial.noun_node_id ?? null,
    noun: partial.noun ?? "",
    notes: partial.notes ?? "",
    active: partial.active ?? true,
    created_by: partial.created_by ?? "test@example.com",
    created_at: partial.created_at ?? "2026-01-01T00:00:00.000Z",
    updated_at: partial.updated_at ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("combination ban helpers", () => {
  it("exposes system clause×tense and clause×verb bans", () => {
    expect(
      SYSTEM_COMBINATION_BANS.some(
        (b) => b.clause_code === "passive" && b.tense_code === "futur_proche"
      )
    ).toBe(true);
    expect(
      SYSTEM_COMBINATION_BANS.some(
        (b) =>
          b.kind === "clause_verb" &&
          b.clause_code === "passive" &&
          b.verb_node_id === "verb_passer"
      )
    ).toBe(true);
    expect(combinationBanLabel({
      kind: "clause_tense",
      clause_code: "negative",
      tense_code: "imparfait",
      frame_code: null,
      verb: "",
      noun: "",
    })).toBe("negative × imparfait");
    expect(combinationBanLabel({
      kind: "clause_verb",
      clause_code: "passive",
      tense_code: null,
      frame_code: null,
      verb: "passer",
      noun: "",
    })).toBe("passive × passer");
  });

  it("blocks passer under Passive via forbids_passive (issue #39)", () => {
    expect(
      isVerbCompatibleWithFrame(
        node("verb_passer"),
        "labile_transitive",
        "passive"
      )
    ).toBe(false);
    expect(
      isVerbCompatibleWithFrame(
        node("verb_passer"),
        "labile_transitive",
        "declarative"
      )
    ).toBe(true);
    expect(
      isVerbCompatibleWithFrame(
        node("verb_acheter"),
        "standard_transitive",
        "passive"
      )
    ).toBe(true);

    const pruned = pruneVerbsForFrame(
      [node("verb_passer"), node("verb_acheter")],
      node("frame_labile_transitive"),
      node("clause_passive"),
      SEED_NODES.filter((n) => n.category === "noun" && n.config.enabled)
    );
    expect(pruned.survivors.map((v) => v.node_id)).not.toContain("verb_passer");
  });

  it("applies manual clause×verb bans during verb pruning", () => {
    const bans = [
      ban({
        kind: "clause_verb",
        clause_code: "passive",
        verb_node_id: "verb_acheter",
        verb: "acheter",
      }),
    ];
    expect(isClauseVerbBanned("passive", "verb_acheter", bans)).toBe(true);
    const pruned = pruneVerbsForFrame(
      [node("verb_acheter")],
      node("frame_standard_transitive"),
      node("clause_passive"),
      SEED_NODES.filter((n) => n.category === "noun" && n.config.enabled),
      undefined,
      bans
    );
    expect(pruned.survivors).toHaveLength(0);
  });

  it("applies manual clause×tense bans in Stage 1 pruning", () => {
    const manual = [
      ban({
        kind: "clause_tense",
        clause_code: "declarative",
        tense_code: "futur_proche",
      }),
    ];
    const { survivors, prunedReasons } = pruneTensesForClause(
      SEED_NODES.filter((n) => n.category === "tense_mood" && n.config.enabled),
      node("clause_declarative"),
      manual
    );
    expect(survivors.map((t) => getTenseCode(t))).not.toContain("futur_proche");
    expect(prunedReasons.some((r) => /Manual combination bans/i.test(r))).toBe(true);
    expect(isClauseTenseBanned("declarative", "futur_proche", manual)).toBe(true);
    expect(isClauseTenseBanned("declarative", "futur_proche", [
      { ...manual[0]!, active: false },
    ])).toBe(false);
  });

  it("filters lexicon bans alongside adaptive pair blocks", () => {
    const nouns = [node("noun_cave"), node("noun_bibliotheque")];
    const bans = [
      ban({
        kind: "verb_noun_frame",
        frame_code: "core_aux_etre",
        verb_node_id: "verb_monter",
        verb: "monter",
        noun_node_id: "noun_cave",
        noun: "cave",
      }),
    ];
    expect(
      isVerbNounFrameBanned("core_aux_etre", "verb_monter", "noun_cave", bans)
    ).toBe(true);
    const filtered = filterAdaptiveBlockedNouns(
      nouns,
      node("verb_monter"),
      "core_aux_etre",
      undefined,
      bans
    );
    expect(filtered.map((n) => n.node_id)).toEqual(["noun_bibliotheque"]);
  });

  it("treats empty frame_code as matching any frame", () => {
    const bans = [
      ban({
        kind: "verb_noun_frame",
        frame_code: null,
        verb_node_id: "verb_monter",
        noun_node_id: "noun_cave",
      }),
    ];
    expect(
      isVerbNounFrameBanned("core_aux_etre", "verb_monter", "noun_cave", bans)
    ).toBe(true);
  });
});

describe("combination ban repository CRUD", () => {
  let dbPath = "";

  beforeEach(() => {
    dbPath = path.join(
      os.tmpdir(),
      `french-drill-bans-${process.pid}-${Date.now()}.db`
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

  it("creates, updates, lists, and deletes manual bans", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const {
      createCombinationBan,
      deleteCombinationBan,
      listCombinationBans,
      updateCombinationBan,
    } = await import("@/lib/repo/combination-bans");

    const created = createCombinationBan({
      kind: "clause_tense",
      clause_code: "emphatic",
      tense_code: "imparfait",
      notes: "test ban",
      created_by: "super@example.com",
    });
    expect(created.clause_code).toBe("emphatic");
    expect(listCombinationBans({ activeOnly: true })).toHaveLength(1);

    const updated = updateCombinationBan(created.id, {
      active: false,
      notes: "paused",
    });
    expect(updated?.active).toBe(false);
    expect(updated?.notes).toBe("paused");
    expect(listCombinationBans({ activeOnly: true })).toHaveLength(0);

    expect(deleteCombinationBan(created.id)).toBe(true);
    expect(listCombinationBans()).toHaveLength(0);
  });
});
