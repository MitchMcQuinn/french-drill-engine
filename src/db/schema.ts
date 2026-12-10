import { sqliteTable, text, integer, real, primaryKey } from "drizzle-orm/sqlite-core";

export const nodes = sqliteTable("nodes", {
  nodeId: text("node_id").primaryKey(),
  category: text("category").notNull(),
  lemma: text("lemma").notNull(),
  metadataJson: text("metadata_json").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  staticWeight: real("static_weight").notNull().default(50),
  dynamicWeight: real("dynamic_weight").notNull().default(50),
  attempts: integer("attempts").notNull().default(0),
  errors: integer("errors").notNull().default(0),
  lastSeen: text("last_seen"),
  createdAt: text("created_at").notNull(),
});

export const engineConfig = sqliteTable("engine_config", {
  id: text("id").primaryKey(),
  mode: text("mode").notNull().default("dynamic"),
  dynamicFloorPct: real("dynamic_floor_pct").notNull().default(5),
  dynamicCeilingPct: real("dynamic_ceiling_pct").notNull().default(40),
  decayAlpha: real("decay_alpha").notNull().default(0.35),
  activePhase: integer("active_phase").notNull().default(3),
  updatedAt: text("updated_at").notNull(),
});

export const drillAttempts = sqliteTable("drill_attempts", {
  id: text("id").primaryKey(),
  viewerId: text("viewer_id").notNull().default(""),
  rollJson: text("roll_json").notNull(),
  promptJson: text("prompt_json").notNull(),
  userLine1: text("user_line1").notNull(),
  userLine2: text("user_line2").notNull(),
  isCorrect: integer("is_correct", { mode: "boolean" }).notNull(),
  canonicalCorrection: text("canonical_correction").notNull(),
  feedbackSummary: text("feedback_summary").notNull(),
  /** English twin when bilingual bottleneck polish succeeded; empty otherwise. */
  feedbackSummaryEn: text("feedback_summary_en").notNull().default(""),
  errorNodesJson: text("error_nodes_json").notNull(),
  masteredNodesJson: text("mastered_nodes_json").notNull(),
  modeUsed: text("mode_used").notNull(),
  countsForStreak: integer("counts_for_streak", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const nodeWeightHistory = sqliteTable("node_weight_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  viewerId: text("viewer_id").notNull().default(""),
  nodeId: text("node_id").notNull(),
  dynamicWeight: real("dynamic_weight").notNull(),
  errorRate: real("error_rate").notNull(),
  eventType: text("event_type").notNull(), // "error" | "mastered" | "manual"
  createdAt: text("created_at").notNull(),
});

export const appUsers = sqliteTable("app_users", {
  email: text("email").primaryKey(),
  name: text("name").notNull().default(""),
  role: text("role").notNull().default("user"),
  /** Preset Grammar/Lexicon config; null = learner can customize. */
  levelId: text("level_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Named Grammar + Lexicon presets managed by super admins. */
export const levels = sqliteTable("levels", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Enabled flags for Grammar/Lexicon nodes belonging to a level. */
export const levelNodes = sqliteTable(
  "level_nodes",
  {
    levelId: text("level_id").notNull(),
    nodeId: text("node_id").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.levelId, table.nodeId] }),
  })
);

export const accessRequests = sqliteTable("access_requests", {
  email: text("email").primaryKey(),
  name: text("name").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  reviewedBy: text("reviewed_by"),
});

/** Learner drill issue reports captured without requiring a GitHub login. */
export const drillReports = sqliteTable("drill_reports", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  attemptId: text("attempt_id").notNull(),
  viewerId: text("viewer_id").notNull().default(""),
  reporterEmail: text("reporter_email").notNull().default(""),
  message: text("message").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull().default("open"),
  githubIssueUrl: text("github_issue_url"),
  githubIssueNumber: integer("github_issue_number"),
  verb: text("verb").notNull().default(""),
  tense: text("tense").notNull().default(""),
  frame: text("frame").notNull().default(""),
  clauseForm: text("clause_form").notNull().default(""),
});

export const sharedDrills = sqliteTable("shared_drills", {
  catalogKey: text("catalog_key").primaryKey(),
  rollJson: text("roll_json"),
  promptJson: text("prompt_json"),
  conjugationTableJson: text("conjugation_table_json"),
  approved: integer("approved", { mode: "boolean" }).notNull().default(false),
  approvedBy: text("approved_by"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Natural-French gate denials that caused (or ended) a regenerate. */
export const gateRerolls = sqliteTable("gate_rerolls", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
  catalogKey: text("catalog_key").notNull().default(""),
  attempt: integer("attempt").notNull(),
  maxAttempts: integer("max_attempts").notNull(),
  reason: text("reason").notNull(),
  willReroll: integer("will_reroll", { mode: "boolean" }).notNull(),
  verb: text("verb").notNull().default(""),
  tense: text("tense").notNull().default(""),
  clauseForm: text("clause_form").notNull().default(""),
  frame: text("frame").notNull().default(""),
  subject: text("subject").notNull().default(""),
  complement: text("complement").notNull().default(""),
  line1Prompt: text("line1_prompt").notNull().default(""),
  expectedLine1: text("expected_line1").notNull().default(""),
  expectedLine2: text("expected_line2").notNull().default(""),
  llmProvider: text("llm_provider").notNull().default(""),
  rollJson: text("roll_json").notNull(),
  promptJson: text("prompt_json").notNull(),
  viewerId: text("viewer_id").notNull().default(""),
  banApplied: integer("ban_applied", { mode: "boolean" }).notNull().default(false),
  banKind: text("ban_kind"),
  banId: text("ban_id"),
  banLabel: text("ban_label").notNull().default(""),
});

/** One row per generate call so admin can track reroll/error rate over time. */
export const generationOutcomes = sqliteTable("generation_outcomes", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
  viewerId: text("viewer_id").notNull().default(""),
  outcome: text("outcome").notNull().default("approve"),
  attempts: integer("attempts").notNull().default(1),
  rerollCount: integer("reroll_count").notNull().default(0),
  llmProvider: text("llm_provider").notNull().default(""),
  verb: text("verb").notNull().default(""),
});

/** Super-admin manual bans for clause×tense and verb×noun×frame combinations. */
export const combinationBans = sqliteTable("combination_bans", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  clauseCode: text("clause_code"),
  tenseCode: text("tense_code"),
  frameCode: text("frame_code"),
  verbNodeId: text("verb_node_id"),
  verb: text("verb").notNull().default(""),
  nounNodeId: text("noun_node_id"),
  noun: text("noun").notNull().default(""),
  notes: text("notes").notNull().default(""),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Guarded auto-tightening rules learned from repeated reroll patterns. */
export const adaptiveRollRules = sqliteTable("adaptive_roll_rules", {
  ruleKey: text("rule_key").primaryKey(),
  kind: text("kind").notNull(),
  frameCode: text("frame_code").notNull(),
  verbNodeId: text("verb_node_id").notNull(),
  verb: text("verb").notNull().default(""),
  nounNodeId: text("noun_node_id").notNull(),
  noun: text("noun").notNull().default(""),
  reasonFamily: text("reason_family").notNull(),
  triggerReason: text("trigger_reason").notNull(),
  hitCount: integer("hit_count").notNull().default(1),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  activatedAt: text("activated_at"),
  lastSeenCatalogKey: text("last_seen_catalog_key").notNull().default(""),
  viewerId: text("viewer_id").notNull().default(""),
});

/**
 * Roll catalog keys rejected by the natural-French gate.
 * Future rolls with the same key are denied without another LLM review.
 */
export const nullExercises = sqliteTable("null_exercises", {
  catalogKey: text("catalog_key").primaryKey(),
  reason: text("reason").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  hitCount: integer("hit_count").notNull().default(1),
  line1Prompt: text("line1_prompt").notNull().default(""),
  verb: text("verb").notNull().default(""),
  subject: text("subject").notNull().default(""),
});

export const viewerNodeStats = sqliteTable(
  "viewer_node_stats",
  {
    viewerId: text("viewer_id").notNull(),
    nodeId: text("node_id").notNull(),
    dynamicWeight: real("dynamic_weight").notNull().default(50),
    attempts: integer("attempts").notNull().default(0),
    errors: integer("errors").notNull().default(0),
    lastSeen: text("last_seen"),
    enabled: integer("enabled"),
    staticWeight: real("static_weight"),
  },
  (table) => [primaryKey({ columns: [table.viewerId, table.nodeId] })]
);

export const viewerEngineConfig = sqliteTable("viewer_engine_config", {
  viewerId: text("viewer_id").primaryKey(),
  dynamicFloorPct: real("dynamic_floor_pct").notNull(),
  dynamicCeilingPct: real("dynamic_ceiling_pct").notNull(),
  decayAlpha: real("decay_alpha").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const usageDaily = sqliteTable(
  "usage_daily",
  {
    viewerId: text("viewer_id").notNull(),
    day: text("day").notNull(),
    uncachedGenerates: integer("uncached_generates").notNull().default(0),
    grades: integer("grades").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.viewerId, table.day] })]
);
