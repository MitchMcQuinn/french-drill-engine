import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import {
  enableIndicatifPresentUnlessUsed,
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
