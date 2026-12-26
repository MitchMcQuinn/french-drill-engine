import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { deactivateGateClauseTenseBans } from "@/db/index";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import type { CombinationBanRecord, EngineConfigRecord, NodeRecord } from "@/lib/types";

const CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "dynamic",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-12-26T00:00:00.000Z",
};

const DECLARATIVE_TENSES = [
  "passe_compose",
  "plus_que_parfait",
  "infinitif_passe",
  "indicatif_present",
  "imparfait",
  "futur_proche",
];

function onlyDeclarativeAndNegative(nodes: NodeRecord[]): NodeRecord[] {
  return nodes.map((node) =>
    node.category === "clause_form"
      ? {
          ...node,
          config: {
            ...node.config,
            enabled: node.node_id === "clause_declarative" || node.node_id === "clause_negative",
          },
        }
      : node
  );
}

function gateTenseBan(tense: string): CombinationBanRecord {
  return {
    id: `gate-declarative-${tense}`,
    kind: "clause_tense",
    clause_code: "declarative",
    tense_code: tense,
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    notes: "one denied sentence",
    active: true,
    created_by: "natural_french_gate",
    created_at: "2026-12-26T00:00:00.000Z",
    updated_at: "2026-12-26T00:00:00.000Z",
  };
}

describe("declarative stays rollable beside negative", () => {
  it("drops Déclarative when a ban covers every tense it could use", () => {
    const nodes = onlyDeclarativeAndNegative(SEED_NODES);
    const bans = DECLARATIVE_TENSES.map(gateTenseBan);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const roll = executeSixStageRoll(nodes, CONFIG, { combinationBans: bans });
      seen.add(roll.clause_form.node_id);
      expect(roll.stage_audits[0]?.candidate_count).toBe(1);
      expect(roll.stage_audits[0]?.effective_probability).toBe(100);
    }
    expect([...seen]).toEqual(["clause_negative"]);
  });

  it("rolls Déclarative and Négative about equally when both are enabled", () => {
    const nodes = onlyDeclarativeAndNegative(SEED_NODES);
    const counts = { clause_declarative: 0, clause_negative: 0 };
    for (let i = 0; i < 200; i++) {
      const roll = executeSixStageRoll(nodes, CONFIG);
      const id = roll.clause_form.node_id;
      if (id === "clause_declarative" || id === "clause_negative") counts[id] += 1;
      expect(roll.stage_audits[0]?.candidate_count).toBe(2);
      expect(roll.stage_audits[0]?.effective_probability).toBe(50);
    }
    expect(counts.clause_declarative).toBeGreaterThan(60);
    expect(counts.clause_negative).toBeGreaterThan(60);
  });
});

describe("gate clause×tense bans are retired on boot", () => {
  const files: string[] = [];

  afterEach(() => {
    for (const file of files.splice(0)) {
      for (const suffix of ["", "-wal", "-shm"]) {
        try {
          fs.unlinkSync(file + suffix);
        } catch {
          /* ignore */
        }
      }
    }
  });

  it("deactivates gate clause×tense bans and leaves a manual ban active", () => {
    const file = path.join(os.tmpdir(), `clause-tense-retire-${process.pid}-${Date.now()}.db`);
    files.push(file);
    const sqlite = new Database(file);
    sqlite.exec(`
      CREATE TABLE combination_bans (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        clause_code TEXT,
        tense_code TEXT,
        frame_code TEXT,
        verb_node_id TEXT,
        verb TEXT NOT NULL DEFAULT '',
        noun_node_id TEXT,
        noun TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    const insert = sqlite.prepare(
      `INSERT INTO combination_bans
        (id, kind, clause_code, tense_code, active, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
    );
    const now = "2026-12-26T00:00:00.000Z";
    insert.run("gate-1", "clause_tense", "declarative", "passe_compose", "natural_french_gate", now, now);
    insert.run("manual-1", "clause_tense", "declarative", "indicatif_present", "super_admin", now, now);
    insert.run("gate-verb", "clause_verb", "passive", null, "natural_french_gate", now, now);

    expect(deactivateGateClauseTenseBans(sqlite)).toBe(1);
    const rows = sqlite
      .prepare(`SELECT id, active FROM combination_bans ORDER BY id`)
      .all() as Array<{ id: string; active: number }>;
    expect(rows).toEqual([
      { id: "gate-1", active: 0 },
      { id: "gate-verb", active: 1 },
      { id: "manual-1", active: 1 },
    ]);
    sqlite.close();
  });
});
