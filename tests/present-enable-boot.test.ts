import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import {
  enableIndicatifPresentUnlessUsed,
  ensureFullGrammarCurriculum,
  seedDatabaseIfEmpty,
} from "@/db/index";
import * as schema from "@/db/schema";

const TEST_DIR = path.resolve(process.cwd(), "data");
const dbs: string[] = [];

function dbFile(name: string): string {
  const file = path.join(TEST_DIR, name);
  dbs.push(file);
  return file;
}

afterEach(() => {
  for (const file of dbs.splice(0)) {
    for (const suffix of ["", "-wal", "-shm"]) {
      const p = `${file}${suffix}`;
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
});

function openDb(file: string) {
  if (!fs.existsSync(TEST_DIR)) fs.mkdirSync(TEST_DIR, { recursive: true });
  const sqlite = new Database(file);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS nodes (
      node_id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      lemma TEXT NOT NULL,
      metadata_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      static_weight REAL NOT NULL DEFAULT 50,
      dynamic_weight REAL NOT NULL DEFAULT 50,
      attempts INTEGER NOT NULL DEFAULT 0,
      errors INTEGER NOT NULL DEFAULT 0,
      last_seen TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS engine_config (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'dynamic',
      dynamic_floor_pct REAL NOT NULL DEFAULT 5,
      dynamic_ceiling_pct REAL NOT NULL DEFAULT 40,
      decay_alpha REAL NOT NULL DEFAULT 0.35,
      active_phase INTEGER NOT NULL DEFAULT 3,
      updated_at TEXT NOT NULL
    );
  `);
  return drizzle(sqlite, { schema });
}

function insertPresent(
  db: ReturnType<typeof openDb>,
  opts: { enabled: boolean; attempts?: number; lastSeen?: string | null }
) {
  db.insert(schema.nodes)
    .values({
      nodeId: "tense_indicatif_present",
      category: "tense_mood",
      lemma: "Indicatif présent",
      metadataJson: JSON.stringify({ code: "indicatif_present", phase: 2, compound: false }),
      enabled: opts.enabled,
      staticWeight: 45,
      dynamicWeight: 50,
      attempts: opts.attempts ?? 0,
      errors: 0,
      lastSeen: opts.lastSeen ?? null,
      createdAt: "2026-11-28T00:00:00.000Z",
    })
    .run();
}

function presentEnabled(db: ReturnType<typeof openDb>): boolean {
  const row = db
    .select({ enabled: schema.nodes.enabled })
    .from(schema.nodes)
    .where(eq(schema.nodes.nodeId, "tense_indicatif_present"))
    .get();
  return Boolean(row?.enabled);
}

describe("enable Indicatif présent on existing DBs", () => {
  it("turns on an unused disabled présent node", () => {
    const db = openDb(dbFile("test-present-enable-unused.db"));
    insertPresent(db, { enabled: false, attempts: 0, lastSeen: null });
    expect(enableIndicatifPresentUnlessUsed(db)).toBe(true);
    expect(presentEnabled(db)).toBe(true);
  });

  it("leaves présent off when the learner used it then toggled it off", () => {
    const db = openDb(dbFile("test-present-enable-used.db"));
    insertPresent(db, {
      enabled: false,
      attempts: 3,
      lastSeen: "2026-11-30T12:00:00.000Z",
    });
    expect(enableIndicatifPresentUnlessUsed(db)).toBe(false);
    expect(presentEnabled(db)).toBe(false);
  });

  it("does not disable an already-on présent node", () => {
    const db = openDb(dbFile("test-present-enable-already-on.db"));
    insertPresent(db, { enabled: true, attempts: 0, lastSeen: null });
    expect(enableIndicatifPresentUnlessUsed(db)).toBe(false);
    expect(presentEnabled(db)).toBe(true);
  });

  it("seedDatabaseIfEmpty enables unused disabled présent on boot", () => {
    const db = openDb(dbFile("test-present-enable-seed.db"));
    insertPresent(db, { enabled: false, attempts: 0, lastSeen: null });
    seedDatabaseIfEmpty(db);
    expect(presentEnabled(db)).toBe(true);
  });
});

function insertConfig(
  db: ReturnType<typeof openDb>,
  activePhase: number
) {
  db.insert(schema.engineConfig)
    .values({
      id: "default",
      mode: "dynamic",
      dynamicFloorPct: 5,
      dynamicCeilingPct: 40,
      decayAlpha: 0.35,
      activePhase,
      updatedAt: "2026-12-01T00:00:00.000Z",
    })
    .run();
}

function insertClauseOrTense(
  db: ReturnType<typeof openDb>,
  opts: {
    nodeId: string;
    category: "clause_form" | "tense_mood";
    lemma: string;
    phase: number;
    enabled: boolean;
  }
) {
  db.insert(schema.nodes)
    .values({
      nodeId: opts.nodeId,
      category: opts.category,
      lemma: opts.lemma,
      metadataJson: JSON.stringify({ phase: opts.phase }),
      enabled: opts.enabled,
      staticWeight: 50,
      dynamicWeight: 50,
      attempts: 0,
      errors: 0,
      lastSeen: null,
      createdAt: "2026-11-28T00:00:00.000Z",
    })
    .run();
}

function nodeEnabled(db: ReturnType<typeof openDb>, nodeId: string): boolean {
  const row = db
    .select({ enabled: schema.nodes.enabled })
    .from(schema.nodes)
    .where(eq(schema.nodes.nodeId, nodeId))
    .get();
  return Boolean(row?.enabled);
}

function configPhase(db: ReturnType<typeof openDb>): number | undefined {
  return db
    .select({ activePhase: schema.engineConfig.activePhase })
    .from(schema.engineConfig)
    .where(eq(schema.engineConfig.id, "default"))
    .get()?.activePhase;
}

describe("ensure full grammar curriculum on existing DBs", () => {
  it("enables Core Compound lockouts and sets phase 3", () => {
    const db = openDb(dbFile("test-full-grammar-from-phase1.db"));
    insertConfig(db, 1);
    insertClauseOrTense(db, {
      nodeId: "clause_declarative",
      category: "clause_form",
      lemma: "Déclarative",
      phase: 1,
      enabled: true,
    });
    insertClauseOrTense(db, {
      nodeId: "clause_negative",
      category: "clause_form",
      lemma: "Négative",
      phase: 2,
      enabled: false,
    });
    insertPresent(db, { enabled: false, attempts: 0, lastSeen: null });
    insertClauseOrTense(db, {
      nodeId: "tense_passe_compose",
      category: "tense_mood",
      lemma: "Passé composé",
      phase: 1,
      enabled: false,
    });

    expect(ensureFullGrammarCurriculum(db)).toBe(true);
    expect(configPhase(db)).toBe(3);
    expect(nodeEnabled(db, "clause_negative")).toBe(true);
    expect(presentEnabled(db)).toBe(true);
    expect(nodeEnabled(db, "tense_passe_compose")).toBe(false);
  });

  it("does not re-enable nodes when already on full grammar", () => {
    const db = openDb(dbFile("test-full-grammar-already-phase3.db"));
    insertConfig(db, 3);
    insertPresent(db, {
      enabled: false,
      attempts: 4,
      lastSeen: "2026-12-01T12:00:00.000Z",
    });
    expect(ensureFullGrammarCurriculum(db)).toBe(false);
    expect(presentEnabled(db)).toBe(false);
    expect(configPhase(db)).toBe(3);
  });

  it("seedDatabaseIfEmpty promotes a Core Compound config", () => {
    const db = openDb(dbFile("test-full-grammar-seed.db"));
    insertConfig(db, 1);
    insertClauseOrTense(db, {
      nodeId: "clause_interrogative",
      category: "clause_form",
      lemma: "Interrogative",
      phase: 2,
      enabled: false,
    });
    seedDatabaseIfEmpty(db);
    expect(configPhase(db)).toBe(3);
    expect(nodeEnabled(db, "clause_interrogative")).toBe(true);
  });
});

