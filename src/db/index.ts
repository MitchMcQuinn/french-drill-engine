import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { count, eq } from "drizzle-orm";
import * as schema from "./schema";
import { SEED_NODES } from "./seed-data";

const globalForDb = globalThis as unknown as {
  __frenchDrillSqlite?: Database.Database;
  __frenchDrillDb?: ReturnType<typeof drizzle<typeof schema>>;
  __frenchDrillBootstrapped?: boolean;
};

function getDbPath(): string {
  const configured = process.env.DATABASE_URL ?? "./data/french-drill.db";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

function createTables(sqlite: Database.Database) {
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

    CREATE INDEX IF NOT EXISTS idx_nodes_category ON nodes(category);

    CREATE TABLE IF NOT EXISTS engine_config (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'dynamic',
      dynamic_floor_pct REAL NOT NULL DEFAULT 5,
      dynamic_ceiling_pct REAL NOT NULL DEFAULT 40,
      decay_alpha REAL NOT NULL DEFAULT 0.35,
      active_phase INTEGER NOT NULL DEFAULT 3,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drill_attempts (
      id TEXT PRIMARY KEY,
      viewer_id TEXT NOT NULL DEFAULT '',
      roll_json TEXT NOT NULL,
      prompt_json TEXT NOT NULL,
      user_line1 TEXT NOT NULL,
      user_line2 TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      canonical_correction TEXT NOT NULL,
      feedback_summary TEXT NOT NULL,
      feedback_summary_en TEXT NOT NULL DEFAULT '',
      error_nodes_json TEXT NOT NULL,
      mastered_nodes_json TEXT NOT NULL,
      mode_used TEXT NOT NULL,
      counts_for_streak INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS node_weight_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      viewer_id TEXT NOT NULL DEFAULT '',
      node_id TEXT NOT NULL,
      dynamic_weight REAL NOT NULL,
      error_rate REAL NOT NULL,
      event_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_weight_history_node ON node_weight_history(node_id);

    CREATE TABLE IF NOT EXISTS app_users (
      email TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user',
      level_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS levels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS level_nodes (
      level_id TEXT NOT NULL,
      node_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (level_id, node_id)
    );

    CREATE TABLE IF NOT EXISTS access_requests (
      email TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      reviewed_by TEXT
    );

    CREATE TABLE IF NOT EXISTS drill_reports (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      attempt_id TEXT NOT NULL,
      viewer_id TEXT NOT NULL DEFAULT '',
      reporter_email TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      github_issue_url TEXT,
      github_issue_number INTEGER,
      verb TEXT NOT NULL DEFAULT '',
      tense TEXT NOT NULL DEFAULT '',
      frame TEXT NOT NULL DEFAULT '',
      clause_form TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_drill_reports_created ON drill_reports(created_at);
    CREATE INDEX IF NOT EXISTS idx_drill_reports_status ON drill_reports(status, created_at);

    CREATE TABLE IF NOT EXISTS shared_drills (
      catalog_key TEXT PRIMARY KEY,
      roll_json TEXT,
      prompt_json TEXT,
      conjugation_table_json TEXT,
      approved INTEGER NOT NULL DEFAULT 0,
      approved_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS viewer_node_stats (
      viewer_id TEXT NOT NULL,
      node_id TEXT NOT NULL,
      dynamic_weight REAL NOT NULL DEFAULT 50,
      attempts INTEGER NOT NULL DEFAULT 0,
      errors INTEGER NOT NULL DEFAULT 0,
      last_seen TEXT,
      enabled INTEGER,
      static_weight REAL,
      PRIMARY KEY (viewer_id, node_id)
    );

    CREATE TABLE IF NOT EXISTS viewer_engine_config (
      viewer_id TEXT PRIMARY KEY,
      dynamic_floor_pct REAL NOT NULL,
      dynamic_ceiling_pct REAL NOT NULL,
      decay_alpha REAL NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usage_daily (
      viewer_id TEXT NOT NULL,
      day TEXT NOT NULL,
      uncached_generates INTEGER NOT NULL DEFAULT 0,
      grades INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (viewer_id, day)
    );

    CREATE TABLE IF NOT EXISTS gate_rerolls (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      catalog_key TEXT NOT NULL DEFAULT '',
      attempt INTEGER NOT NULL,
      max_attempts INTEGER NOT NULL,
      reason TEXT NOT NULL,
      will_reroll INTEGER NOT NULL,
      verb TEXT NOT NULL DEFAULT '',
      tense TEXT NOT NULL DEFAULT '',
      clause_form TEXT NOT NULL DEFAULT '',
      frame TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      complement TEXT NOT NULL DEFAULT '',
      line1_prompt TEXT NOT NULL DEFAULT '',
      expected_line1 TEXT NOT NULL DEFAULT '',
      expected_line2 TEXT NOT NULL DEFAULT '',
      llm_provider TEXT NOT NULL DEFAULT '',
      roll_json TEXT NOT NULL,
      prompt_json TEXT NOT NULL,
      viewer_id TEXT NOT NULL DEFAULT '',
      ban_applied INTEGER NOT NULL DEFAULT 0,
      ban_kind TEXT,
      ban_id TEXT,
      ban_label TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_gate_rerolls_created ON gate_rerolls(created_at);

    CREATE TABLE IF NOT EXISTS generation_outcomes (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      viewer_id TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT 'approve',
      attempts INTEGER NOT NULL DEFAULT 1,
      reroll_count INTEGER NOT NULL DEFAULT 0,
      llm_provider TEXT NOT NULL DEFAULT '',
      verb TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_generation_outcomes_created ON generation_outcomes(created_at);

    CREATE TABLE IF NOT EXISTS combination_bans (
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
    CREATE INDEX IF NOT EXISTS idx_combination_bans_active ON combination_bans(active, kind);

    CREATE TABLE IF NOT EXISTS adaptive_roll_rules (
      rule_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      frame_code TEXT NOT NULL,
      verb_node_id TEXT NOT NULL,
      verb TEXT NOT NULL DEFAULT '',
      noun_node_id TEXT NOT NULL,
      noun TEXT NOT NULL DEFAULT '',
      reason_family TEXT NOT NULL,
      trigger_reason TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      activated_at TEXT,
      last_seen_catalog_key TEXT NOT NULL DEFAULT '',
      viewer_id TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_adaptive_roll_rules_active ON adaptive_roll_rules(active, updated_at);

    CREATE TABLE IF NOT EXISTS null_exercises (
      catalog_key TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      line1_prompt TEXT NOT NULL DEFAULT '',
      verb TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT ''
    );
  `);
}

/** Drop Coordonnée clause form and every ban / reroll / catalog row that used it. */
export function purgeCoordonneeClauseForm(sqlite: Database.Database): void {
  const tables = (
    sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{
      name: string;
    }>
  ).map((row) => row.name);

  const has = (name: string) => tables.includes(name);

  if (has("nodes")) {
    sqlite.exec(`DELETE FROM nodes WHERE node_id = 'clause_coordinated'`);
  }
  if (has("viewer_node_stats")) {
    sqlite.exec(`DELETE FROM viewer_node_stats WHERE node_id = 'clause_coordinated'`);
  }
  if (has("node_weight_history")) {
    sqlite.exec(`DELETE FROM node_weight_history WHERE node_id = 'clause_coordinated'`);
  }
  if (has("combination_bans")) {
    sqlite.exec(
      `DELETE FROM combination_bans
       WHERE clause_code = 'coordinated'
          OR id LIKE '%coordinated%'
          OR lower(notes) LIKE '%coordonn%'`
    );
  }
  if (has("gate_rerolls")) {
    sqlite.exec(
      `DELETE FROM gate_rerolls
       WHERE lower(clause_form) LIKE '%coordonn%'
          OR catalog_key LIKE 'coordinated|%'
          OR roll_json LIKE '%clause_coordinated%'
          OR roll_json LIKE '%"code":"coordinated"%'
          OR roll_json LIKE '%"code": "coordinated"%'`
    );
  }
  if (has("shared_drills")) {
    sqlite.exec(
      `DELETE FROM shared_drills
       WHERE catalog_key LIKE 'coordinated|%'
          OR roll_json LIKE '%clause_coordinated%'
          OR roll_json LIKE '%"code":"coordinated"%'
          OR roll_json LIKE '%"code": "coordinated"%'`
    );
  }
  if (has("null_exercises")) {
    sqlite.exec(
      `DELETE FROM null_exercises
       WHERE catalog_key LIKE 'coordinated|%'
          OR lower(reason) LIKE '%coordonn%'`
    );
  }
}

/**
 * Gate denials used to persist clause×tense bans from a single bad sentence.
 * Those bans stacked until an enabled clause form had no legal tense left
 * (Déclarative × every tense), so Practice rolled only the surviving form.
 * Structural clause×tense bans stay in code; manual bans are left alone.
 */
export function deactivateGateClauseTenseBans(sqlite: Database.Database): number {
  const tables = (
    sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{
      name: string;
    }>
  ).map((row) => row.name);
  if (!tables.includes("combination_bans")) return 0;
  const result = sqlite
    .prepare(
      `UPDATE combination_bans
       SET active = 0, updated_at = ?
       WHERE active = 1
         AND kind = 'clause_tense'
         AND created_by = 'natural_french_gate'`
    )
    .run(new Date().toISOString());
  return result.changes;
}

function migrateSchema(sqlite: Database.Database) {
  purgeCoordonneeClauseForm(sqlite);
  deactivateGateClauseTenseBans(sqlite);
  const cols = sqlite.pragma("table_info(drill_attempts)") as Array<{ name: string }>;
  if (Array.isArray(cols) && !cols.some((c) => c.name === "viewer_id")) {
    sqlite.exec(`ALTER TABLE drill_attempts ADD COLUMN viewer_id TEXT NOT NULL DEFAULT ''`);
  }
  if (Array.isArray(cols) && !cols.some((c) => c.name === "counts_for_streak")) {
    sqlite.exec(
      `ALTER TABLE drill_attempts ADD COLUMN counts_for_streak INTEGER NOT NULL DEFAULT 1`
    );
  }
  if (Array.isArray(cols) && !cols.some((c) => c.name === "feedback_summary_en")) {
    sqlite.exec(
      `ALTER TABLE drill_attempts ADD COLUMN feedback_summary_en TEXT NOT NULL DEFAULT ''`
    );
  }
  const historyCols = sqlite.pragma("table_info(node_weight_history)") as Array<{ name: string }>;
  if (Array.isArray(historyCols) && !historyCols.some((c) => c.name === "viewer_id")) {
    sqlite.exec(`ALTER TABLE node_weight_history ADD COLUMN viewer_id TEXT NOT NULL DEFAULT ''`);
  }
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_drill_attempts_viewer ON drill_attempts(viewer_id)`);
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_weight_history_viewer ON node_weight_history(viewer_id)`);
  sqlite.exec(`UPDATE engine_config SET mode = 'dynamic' WHERE mode != 'dynamic'`);
  const viewerStatCols = sqlite.pragma("table_info(viewer_node_stats)") as Array<{ name: string }>;
  if (Array.isArray(viewerStatCols) && !viewerStatCols.some((c) => c.name === "enabled")) {
    sqlite.exec(`ALTER TABLE viewer_node_stats ADD COLUMN enabled INTEGER`);
  }
  if (Array.isArray(viewerStatCols) && !viewerStatCols.some((c) => c.name === "static_weight")) {
    sqlite.exec(`ALTER TABLE viewer_node_stats ADD COLUMN static_weight REAL`);
  }
  const gateRerollCols = sqlite.pragma("table_info(gate_rerolls)") as Array<{ name: string }>;
  if (Array.isArray(gateRerollCols) && gateRerollCols.length > 0) {
    if (!gateRerollCols.some((c) => c.name === "catalog_key")) {
      sqlite.exec(`ALTER TABLE gate_rerolls ADD COLUMN catalog_key TEXT NOT NULL DEFAULT ''`);
    }
    if (!gateRerollCols.some((c) => c.name === "ban_applied")) {
      sqlite.exec(`ALTER TABLE gate_rerolls ADD COLUMN ban_applied INTEGER NOT NULL DEFAULT 0`);
    }
    if (!gateRerollCols.some((c) => c.name === "ban_kind")) {
      sqlite.exec(`ALTER TABLE gate_rerolls ADD COLUMN ban_kind TEXT`);
    }
    if (!gateRerollCols.some((c) => c.name === "ban_id")) {
      sqlite.exec(`ALTER TABLE gate_rerolls ADD COLUMN ban_id TEXT`);
    }
    if (!gateRerollCols.some((c) => c.name === "ban_label")) {
      sqlite.exec(`ALTER TABLE gate_rerolls ADD COLUMN ban_label TEXT NOT NULL DEFAULT ''`);
    }
  }
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_gate_rerolls_catalog_key ON gate_rerolls(catalog_key)`);
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_generation_outcomes_created ON generation_outcomes(created_at)`);
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_adaptive_roll_rules_active ON adaptive_roll_rules(active, updated_at)`);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS combination_bans (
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
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_combination_bans_active ON combination_bans(active, kind)`);
  const appUserCols = sqlite.pragma("table_info(app_users)") as Array<{ name: string }>;
  if (Array.isArray(appUserCols) && !appUserCols.some((c) => c.name === "level_id")) {
    sqlite.exec(`ALTER TABLE app_users ADD COLUMN level_id TEXT`);
  }
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS levels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS level_nodes (
      level_id TEXT NOT NULL,
      node_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (level_id, node_id)
    );
  `);
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_level_nodes_level ON level_nodes(level_id)`);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS drill_reports (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      attempt_id TEXT NOT NULL,
      viewer_id TEXT NOT NULL DEFAULT '',
      reporter_email TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      github_issue_url TEXT,
      github_issue_number INTEGER,
      verb TEXT NOT NULL DEFAULT '',
      tense TEXT NOT NULL DEFAULT '',
      frame TEXT NOT NULL DEFAULT '',
      clause_form TEXT NOT NULL DEFAULT ''
    );
  `);
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_drill_reports_created ON drill_reports(created_at)`);
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_drill_reports_status ON drill_reports(status, created_at)`);
  // Catalog only keeps Natural-French-approved drills; drop old conjugation-table stubs.
  sqlite.exec(`DELETE FROM shared_drills WHERE approved = 0`);
}

export function seedDatabaseIfEmpty(db: ReturnType<typeof drizzle<typeof schema>>) {
  const now = new Date().toISOString();

  const existingConfig = db.select({ total: count() }).from(schema.engineConfig).get();
  if (!existingConfig || existingConfig.total === 0) {
    db.insert(schema.engineConfig)
      .values({
        id: "default",
        mode: "dynamic",
        dynamicFloorPct: 5,
        dynamicCeilingPct: 40,
        decayAlpha: 0.35,
        activePhase: 3,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
  }

  const existingNodes = db.select({ total: count() }).from(schema.nodes).get();
  if (!existingNodes || existingNodes.total === 0) {
    for (const node of SEED_NODES) {
      db.insert(schema.nodes)
        .values({
          nodeId: node.node_id,
          category: node.category,
          lemma: node.lemma,
          metadataJson: JSON.stringify(node.metadata),
          enabled: node.config.enabled,
          staticWeight: node.config.static_weight,
          dynamicWeight: node.config.dynamic_weight,
          attempts: node.stats.attempts,
          errors: node.stats.errors,
          lastSeen: node.stats.last_seen,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run();
    }
  } else {
    // Non-destructively backfill new seed metadata fields (like example / description)
    // onto existing persistent DB rows without altering user weights, toggles, or stats.
    const existingRows = db
      .select({ nodeId: schema.nodes.nodeId, metadataJson: schema.nodes.metadataJson })
      .from(schema.nodes)
      .all();
    const existingById = new Map(existingRows.map((r) => [r.nodeId, r.metadataJson]));

    for (const seed of SEED_NODES) {
      if (existingById.has(seed.node_id)) continue;
      db.insert(schema.nodes)
        .values({
          nodeId: seed.node_id,
          category: seed.category,
          lemma: seed.lemma,
          metadataJson: JSON.stringify(seed.metadata),
          enabled: seed.config.enabled,
          staticWeight: seed.config.static_weight,
          dynamicWeight: seed.config.dynamic_weight,
          attempts: seed.stats.attempts,
          errors: seed.stats.errors,
          lastSeen: seed.stats.last_seen,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run();
      existingById.set(seed.node_id, JSON.stringify(seed.metadata));
    }

    for (const seed of SEED_NODES) {
      const rawJson = existingById.get(seed.node_id);
      if (!rawJson) continue;
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        continue;
      }

      let changed = false;
      for (const field of [
        "example",
        "description",
        "gloss",
        "countability",
        "partitive_ok",
        "forbids_partitive_object",
        "forbids_passive",
        "position",
        "locative_ok",
        "locative_prepositions",
        "preferred_locative_prep",
      ] as const) {
        if (seed.metadata[field] !== undefined && parsed[field] === undefined) {
          parsed[field] = seed.metadata[field];
          changed = true;
        }
      }
      if (
        seed.node_id === "adv_immediatement" &&
        parsed.position !== "between_aux_and_pp"
      ) {
        parsed.position = "between_aux_and_pp";
        changed = true;
      }
      if (seed.metadata.locative_ok === false && parsed.locative_ok !== false) {
        parsed.locative_ok = false;
        changed = true;
      }
      if (
        typeof seed.metadata.preferred_locative_prep === "string" &&
        parsed.preferred_locative_prep !== seed.metadata.preferred_locative_prep
      ) {
        parsed.preferred_locative_prep = seed.metadata.preferred_locative_prep;
        changed = true;
      }
      if (
        Array.isArray(seed.metadata.locative_prepositions) &&
        JSON.stringify(parsed.locative_prepositions) !==
          JSON.stringify(seed.metadata.locative_prepositions)
      ) {
        parsed.locative_prepositions = seed.metadata.locative_prepositions;
        changed = true;
      }
      if (
        (seed.node_id === "verb_descendre" ||
          seed.node_id === "verb_monter" ||
          seed.node_id === "verb_tomber") &&
        Array.isArray(seed.metadata.required_location_tags) &&
        JSON.stringify(parsed.required_location_tags) !==
          JSON.stringify(seed.metadata.required_location_tags)
      ) {
        parsed.required_location_tags = seed.metadata.required_location_tags;
        changed = true;
      }

      // Keep collocation tags / valency in sync with seed so production picks up
      // tighter labile COD allowlists without a destructive reseed.
      for (const field of [
        "required_object_tags",
        "required_location_tags",
        "semantic_tags",
        "valency",
        "aux_transitive",
        "forbids_partitive_object",
        "forbids_passive",
      ] as const) {
        if (seed.metadata[field] === undefined) {
          if (parsed[field] !== undefined) {
            delete parsed[field];
            changed = true;
          }
          continue;
        }
        if (JSON.stringify(parsed[field]) !== JSON.stringify(seed.metadata[field])) {
          parsed[field] = seed.metadata[field];
          changed = true;
        }
      }

      if (changed) {
        db.update(schema.nodes)
          .set({ metadataJson: JSON.stringify(parsed) })
          .where(eq(schema.nodes.nodeId, seed.node_id))
          .run();
      }
    }
  }

  ensureFullGrammarCurriculum(db);
  enableIndicatifPresentUnlessUsed(db);
}

/**
 * Core Compound (phase 1) turned off later tenses and clause forms.
 * Promote those DBs to the full grammar graph without re-enabling
 * nodes the learner already had available and chose to disable.
 */
export function ensureFullGrammarCurriculum(
  db: ReturnType<typeof drizzle<typeof schema>>
): boolean {
  const config = db
    .select({
      activePhase: schema.engineConfig.activePhase,
    })
    .from(schema.engineConfig)
    .where(eq(schema.engineConfig.id, "default"))
    .get();

  if (!config || config.activePhase === 3) return false;

  const currentPhase = config.activePhase;
  const rows = db
    .select({
      nodeId: schema.nodes.nodeId,
      category: schema.nodes.category,
      metadataJson: schema.nodes.metadataJson,
      enabled: schema.nodes.enabled,
    })
    .from(schema.nodes)
    .all();

  for (const row of rows) {
    if (row.category !== "clause_form" && row.category !== "tense_mood") continue;
    if (row.enabled) continue;
    let nodePhase = 1;
    try {
      const parsed = JSON.parse(row.metadataJson) as { phase?: unknown };
      nodePhase = Number(parsed.phase ?? 1);
    } catch {
      nodePhase = 1;
    }
    if (!Number.isFinite(nodePhase)) nodePhase = 1;
    if (nodePhase <= currentPhase || nodePhase > 3) continue;
    db.update(schema.nodes)
      .set({ enabled: true })
      .where(eq(schema.nodes.nodeId, row.nodeId))
      .run();
  }

  db.update(schema.engineConfig)
    .set({ activePhase: 3, updatedAt: new Date().toISOString() })
    .where(eq(schema.engineConfig.id, "default"))
    .run();
  return true;
}

/**
 * Turn on présent de l'indicatif for existing DBs that still have it off from
 * an earlier restricted curriculum. Do not override a learner who practiced it
 * and then disabled it (attempts or last_seen set).
 */
export function enableIndicatifPresentUnlessUsed(
  db: ReturnType<typeof drizzle<typeof schema>>
): boolean {
  const row = db
    .select({
      enabled: schema.nodes.enabled,
      attempts: schema.nodes.attempts,
      lastSeen: schema.nodes.lastSeen,
    })
    .from(schema.nodes)
    .where(eq(schema.nodes.nodeId, "tense_indicatif_present"))
    .get();

  if (!row) return false;
  if (row.enabled) return false;
  const used = row.attempts > 0 || Boolean(row.lastSeen);
  if (used) return false;

  db.update(schema.nodes)
    .set({ enabled: true })
    .where(eq(schema.nodes.nodeId, "tense_indicatif_present"))
    .run();
  return true;
}

export function getDb() {
  if (!globalForDb.__frenchDrillDb) {
    const dbPath = getDbPath();
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const sqlite = new Database(dbPath);
    sqlite.pragma("journal_mode = WAL");
    createTables(sqlite);
    migrateSchema(sqlite);

    const db = drizzle(sqlite, { schema });
    seedDatabaseIfEmpty(db);

    globalForDb.__frenchDrillSqlite = sqlite;
    globalForDb.__frenchDrillDb = db;
    globalForDb.__frenchDrillBootstrapped = true;
  }

  return globalForDb.__frenchDrillDb;
}
